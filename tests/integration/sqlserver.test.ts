import { beforeAll, afterAll, beforeEach, describe, expect, it } from 'vitest';
import { parseEnv } from '../../src/config/env.js';
import { buildApp } from '../../src/app.js';
import { createDatabase } from '../../src/platform/db/client.js';
import { createRepositories, createUnitOfWork } from '../../src/platform/db/unit-of-work.js';
import { createTaskService } from '../../src/modules/tasks/index.js';
import { createUserService } from '../../src/modules/users/index.js';
import { bearer, testAuthenticator } from '../helpers/auth.js';
import { testConfig, validEnv } from '../helpers/config.js';
import { startSqlServer, prisma, type TestSqlServer } from '../helpers/sqlserver.js';

let server: TestSqlServer | undefined;
let db: ReturnType<typeof createDatabase>;
let app: Awaited<ReturnType<typeof buildApp>> | undefined;

beforeAll(async () => {
  server = await startSqlServer();
  await prisma(server.url, 'migrate', 'deploy');
  const config = parseEnv({ ...validEnv, DATABASE_URL: server.url });
  db = createDatabase(config);
  const [target] = await db.client.$queryRaw<{ name: string }[]>`SELECT DB_NAME() AS name`;
  if (target?.name !== config.database.database || !target.name.endsWith('_test'))
    throw new Error('Unexpected integration database.');
  const repos = createRepositories(db.client);
  app = await buildApp({
    config,
    database: { client:db.client,probe: () => db.probe(), close: async () => {} },
    auth: testAuthenticator(),
    tasks: createTaskService(repos.tasks, createUnitOfWork(db.client)),
    users: createUserService(repos.users),
  });
}, 300000);
afterAll(async () => {
  await app?.close();
  if (db) await db.close();
  await server?.stop();
});
beforeEach(async () => {
  await db.client.task.deleteMany();
  await db.client.user.deleteMany();
});

describe('real SQL Server invariants and API', () => {
  it('keeps the deployed schema aligned with all Prisma models', async () => {
    await prisma(
      server!.url,
      'migrate',
      'diff',
      '--from-config-datasource',
      '--to-schema',
      'prisma/schema.prisma',
      '--exit-code',
    );
  });
  it('creates, filters, updates and deletes through the real repository/HTTP stack', async () => {
    const headers = bearer();
    const created = await app!.inject({
      method: 'POST',
      url: '/api/v1/tasks',
      headers,
      payload: { title: 'Đọc sách 📚', description: 'Persisted' },
    });
    expect(created.statusCode).toBe(201);
    const task = created.json().data;
    expect(task.title).toBe('Đọc sách 📚');
    const updated = await app!.inject({
      method: 'PATCH',
      url: `/api/v1/tasks/${task.id}`,
      headers,
      payload: { expectedVersion: 1, status: 'DONE' },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json().data.version).toBe(2);
    expect(
      (await app!.inject({ url: '/api/v1/tasks?status=DONE&limit=1', headers })).json().data,
    ).toHaveLength(1);
    expect(
      (await app!.inject({ method: 'DELETE', url: `/api/v1/tasks/${task.id}`, headers }))
        .statusCode,
    ).toBe(204);
    expect(await db.client.task.count()).toBe(0);
  });
  it('returns identical 404s to another owner for read/write/delete and excludes their list', async () => {
    const a = await app!.inject({
      method: 'POST',
      url: '/api/v1/tasks',
      headers: bearer('a'),
      payload: { title: 'Private' },
    });
    const url = `/api/v1/tasks/${a.json().data.id}`;
    for (const method of ['GET', 'PATCH', 'DELETE'] as const) {
      const result = await app!.inject({
        method,
        url,
        headers: bearer('b'),
        ...(method === 'PATCH' ? { payload: { expectedVersion: 1, title: 'Attack' } } : {}),
      });
      expect(result.statusCode).toBe(404);
    }
    expect((await app!.inject({ url: '/api/v1/tasks', headers: bearer('b') })).json().data).toEqual(
      [],
    );
    expect(
      (await db.client.task.findUniqueOrThrow({ where: { id: a.json().data.id } })).title,
    ).toBe('Private');
  });
  it('allows exactly one concurrent update with the same expected version', async () => {
    const created = await app!.inject({
      method: 'POST',
      url: '/api/v1/tasks',
      headers: bearer(),
      payload: { title: 'Before' },
    });
    const url = `/api/v1/tasks/${created.json().data.id}`;
    const results = await Promise.all(
      ['First', 'Second'].map((title) =>
        app!.inject({
          method: 'PATCH',
          url,
          headers: bearer(),
          payload: { title, expectedVersion: 1 },
        }),
      ),
    );
    expect(results.map((result) => result.statusCode).sort()).toEqual([200, 409]);
    expect(
      (await db.client.task.findUniqueOrThrow({ where: { id: created.json().data.id } })).version,
    ).toBe(2);
  });
  it('enforces unique issuer+subject under concurrent creation', async () => {
    const users = createRepositories(db.client).users;
    const identities = await Promise.all(
      Array.from({ length: 5 }, () =>
        users.resolveIdentity({ issuer: 'https://idp.test', subject: 'stable-subject' }),
      ),
    );
    expect(new Set(identities.map((user) => user.id)).size).toBe(1);
    expect(await db.client.user.count()).toBe(1);
    await expect(
      db.client.user.create({ data: { issuer: 'https://idp.test', subject: 'stable-subject' } }),
    ).rejects.toMatchObject({ code: 'P2002' });
  });
  it('keeps identities with different case distinct', async () => {
    const users = createRepositories(db.client).users;
    const identity = { issuer: 'https://idp.test', subject: 'Reader' };
    const first = await users.resolveIdentity(identity);
    const second = await users.resolveIdentity({ ...identity, subject: 'reader' });
    expect(first.id).not.toEqual(second.id);
  });
  it('rolls back every repository in the transaction when a later step fails', async () => {
    await expect(
      createUnitOfWork(db.client).run(async ({ users, tasks }) => {
        const user = await users.resolveIdentity({
          issuer: 'https://idp.test',
          subject: 'rollback',
        });
        await tasks.createOwned(user.id, { title: 'Should disappear' });
        throw new Error('Later step failed');
      }),
    ).rejects.toThrow('Later step failed');
    expect(await db.client.user.count()).toBe(0);
    expect(await db.client.task.count()).toBe(0);
  });
  it('paginates timestamp ties deterministically and rejects a cursor from another scope', async () => {
    const repos = createRepositories(db.client);
    const user = await repos.users.resolveIdentity({
      issuer: testConfig().authIssuer,
      subject: 'user-a',
    });
    await db.client.task.createMany({
      data: Array.from({ length: 5 }, (_, i) => ({
        ownerId: user.id,
        title: `Tie ${i}`,
        createdAt: new Date('2026-01-01T00:00:00Z'),
      })),
    });
    const seen = new Set<string>();
    let cursor: string | null = null;
    do {
      const requestUrl: string = `/api/v1/tasks?limit=2${cursor ? `&cursor=${cursor}` : ''}`;
      const page = await app!.inject({ url: requestUrl, headers: bearer() });
      expect(page.statusCode).toBe(200);
      const body = page.json<{ data: { id: string }[]; page: { nextCursor: string | null } }>();
      for (const task of body.data) {
        expect(seen.has(task.id)).toBe(false);
        seen.add(task.id);
      }
      cursor = body.page.nextCursor;
    } while (cursor);
    expect(seen.size).toBe(5);
  });
  it('rejects invalid data directly at database constraints', async () => {
    const user = await db.client.user.create({
      data: { issuer: 'https://idp.test', subject: 'constraints' },
    });
    await expect(
      db.client.task.create({ data: { ownerId: user.id, title: '  ' } }),
    ).rejects.toThrow();
    await expect(
      db.client.task.create({ data: { ownerId: user.id, title: 'Bad status', status: 'done' } }),
    ).rejects.toThrow();
    await expect(
      db.client.task.create({
        data: { ownerId: '00000000-0000-0000-0000-000000000001', title: 'Orphan' },
      }),
    ).rejects.toMatchObject({ code: 'P2003' });
  });
  it('redeploys migrations without data loss and seeds the library only once', async () => {
    await db.client.user.create({ data: { issuer: 'https://idp.test', subject: 'preserved' } });
    await prisma(server!.url, 'migrate', 'deploy');
    await prisma(server!.url, 'db', 'seed');
    await prisma(server!.url, 'db', 'seed');
    expect(await db.client.user.count({ where: { subject: 'preserved' } })).toBe(1);
    expect(await db.client.task.count()).toBe(1);
    const book = await db.client.sach.findUniqueOrThrow({
      where: { maSach: 'S001' },
      include: { tacGia: true, theLoai: {include: {theLoai:true}} },
    });
    expect(book).toMatchObject({
      tenSach: 'Mắt biếc',
      tacGia: { tenTacGia: 'Nguyễn Nhật Ánh' },
      theLoai: [{theLoai: { tenTheLoai: 'Văn học Việt Nam' }}],
    });
    expect(await db.client.chiTietPhieuMuon.count()).toBe(20);
    await db.probe();
    expect(db.poolStats().total).toBeGreaterThan(0);
  }, 60000);
});
