import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import assert from 'node:assert/strict';
import sql from 'mssql';

const exec = promisify(execFile);
const project = `backend-smoke-${randomUUID().slice(0, 8)}`;
const password = `Smoke_${randomUUID()}!`;
const compose = (...args: string[]) =>
  exec(
    'docker',
    ['compose', '--project-name', project, '-f', 'tests/smoke/compose.yaml', ...args],
    {
      timeout: 300000,
      maxBuffer: 8 * 1024 * 1024,
      env: { ...process.env, SMOKE_DB_PASSWORD: password },
    },
  );

const port = async (service: string, number: number) =>
  (await compose('port', service, String(number))).stdout.trim().split(':').at(-1)!;
let pool: sql.ConnectionPool | undefined;
let lock: sql.Transaction | undefined;
let primaryError: unknown;
let cleanupError: unknown;
try {
  await exec('docker', ['info'], { timeout: 10000 });
} catch {
  throw new Error('Image smoke requires a running Docker daemon.');
}
try {
  console.log('Building runtime and migration images…');
  await compose('build', 'api', 'migrate', 'issuer');
  console.log('Starting SQL Server and the test issuer…');
  await compose('up', '--detach', '--wait', 'db', 'issuer');
  console.log('Applying migrations and starting the API…');
  await compose('run', '-T', '--rm', 'migrate');
  await compose('up', '--detach', '--wait', 'api');
  const base = `http://127.0.0.1:${await port('api', 3000)}`;
  const issuer = `http://127.0.0.1:${await port('issuer', 8081)}`;
  assert.equal((await fetch(`${base}/health/live`)).status, 200);
  assert.equal((await fetch(`${base}/health/ready`)).status, 200);
  const credential = (await (await fetch(`${issuer}/token`)).json()) as { token: string };
  const headers = {
    authorization: `Bearer ${credential.token}`,
    'content-type': 'application/json',
  };
  assert.equal((await fetch(`${base}/api/v1/users/me`, { headers })).status, 200);
  const created = await fetch(`${base}/api/v1/tasks`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ title: 'Smoke task' }),
  });
  assert.equal(created.status, 201);
  const body = (await created.json()) as { data: { id: string } };
  // Hold a real row lock until the image has an in-flight PATCH, then terminate it.
  pool = await new sql.ConnectionPool({
    server: 'localhost',
    port: Number(await port('db', 1433)),
    database: 'app_test',
    user: 'sa',
    password,
    options: { encrypt: true, trustServerCertificate: true },
  }).connect();
  lock = await pool.transaction().begin();
  const locked = await lock
    .request()
    .input('id', sql.UniqueIdentifier, body.data.id)
    .query<{ sessionId: number }>(
      'SELECT @@SPID AS sessionId FROM dbo.tasks WITH (UPDLOCK, ROWLOCK) WHERE id = @id',
    );
  const session = locked.recordset[0];
  assert.ok(session);
  const update = fetch(`${base}/api/v1/tasks/${body.data.id}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ expectedVersion: 1, title: 'Drained before shutdown' }),
    signal: AbortSignal.timeout(15000),
  });
  const deadline = Date.now() + 5000;
  for (;;) {
    const waiting = await pool.request().input('blocker', sql.Int, session.sessionId).query(`
      SELECT 1 AS blocked FROM sys.dm_exec_requests r
      INNER JOIN sys.dm_exec_sessions s ON s.session_id = r.session_id
      WHERE r.blocking_session_id = @blocker AND s.program_name = 'backend-api'
    `);
    if (waiting.recordset.length) break;
    if (Date.now() > deadline) throw new Error('No in-flight update reached SQL Server.');
    await delay(25);
  }
  const container = (await compose('ps', '-q', 'api')).stdout.trim();
  await compose('kill', '--signal', 'SIGTERM', 'api');
  await lock.commit();
  lock = undefined;
  assert.equal((await update).status, 200);
  const stopped = await exec('docker', ['wait', container], { timeout: 25000 });
  assert.equal(stopped.stdout.trim(), '0');
  console.log('PASS: image startup, migration, health, protected CRUD and SIGTERM drain.');
} catch (error) {
  primaryError = error;
  try {
    console.error((await compose('logs', '--no-color', '--tail', '80')).stdout);
  } catch {
    /* Docker itself may be unavailable. */
  }
} finally {
  await lock?.rollback().catch(() => {});
  await pool?.close().catch(() => {});
  try {
    await compose('down', '--volumes', '--remove-orphans');
  } catch (error) {
    cleanupError = error;
    console.error('Smoke cleanup could not complete; inspect the Docker project:', project);
  }
}
if (primaryError) throw primaryError;
if (cleanupError) throw cleanupError;
