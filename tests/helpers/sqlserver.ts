import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import sql from 'mssql';
import { parseSqlServerUrl } from '../../src/config/sql-server.js';
import { validEnv } from './config.js';

const exec = promisify(execFile);
export interface TestSqlServer {
  url: string;
  stop(): Promise<void>;
}

export async function startSqlServer(): Promise<TestSqlServer> {
  const supplied = process.env.TEST_DATABASE_URL;
  if (supplied) {
    const parsed = parseSqlServerUrl(supplied);
    if (
      !parsed ||
      !/^[A-Za-z0-9_]+_test$/.test(parsed.database) ||
      process.env.ALLOW_TEST_DATABASE_RESET !== 'true'
    )
      throw new Error(
        'External integration DB must end in _test and set ALLOW_TEST_DATABASE_RESET=true.',
      );
    return { url: supplied, stop: async () => {} };
  }

  const name = `backend-test-${randomUUID()}`;
  const password = `SqlTest_${randomUUID()}!`;
  await exec(
    'docker',
    [
      'run',
      '--detach',
      '--rm',
      '--name',
      name,
      '--platform',
      'linux/amd64',
      '-e',
      'ACCEPT_EULA=Y',
      '-e',
      'MSSQL_PID=Developer',
      '-e',
      'MSSQL_SA_PASSWORD',
      '-p',
      '127.0.0.1::1433',
      process.env.MSSQL_IMAGE ?? 'mcr.microsoft.com/mssql/server:2022-latest',
    ],
    { timeout: 180000, env: { ...process.env, MSSQL_SA_PASSWORD: password } },
  );

  const stop = async () => {
    await exec('docker', ['rm', '--force', name]);
  };
  try {
    const { stdout } = await exec('docker', ['port', name, '1433/tcp']);
    const port = Number(stdout.trim().split(':').at(-1));
    const url = `sqlserver://localhost:${port};database=app_test;user=sa;password=${password};encrypt=true;trustServerCertificate=true`;
    const target = parseSqlServerUrl(url);
    if (!target) throw new Error('Docker did not publish a valid SQL Server port.');
    const deadline = Date.now() + 90000;
    for (;;) {
      const pool = new sql.ConnectionPool({
        ...target,
        database: 'master',
        connectionTimeout: 2000,
      });
      try {
        await pool.connect();
        await pool.query('SELECT 1 AS ok');
        return { url, stop };
      } catch {
        if (Date.now() > deadline) throw new Error('Test SQL Server did not become ready.');
      } finally {
        await pool.close();
      }
      await delay(500);
    }
  } catch (error) {
    await stop();
    throw error;
  }
}

export function prisma(url: string, ...args: string[]) {
  return exec(process.execPath, ['node_modules/prisma/build/index.js', ...args], {
    env: { ...process.env, ...validEnv, DATABASE_URL: url },
    timeout: 60000,
  });
}
