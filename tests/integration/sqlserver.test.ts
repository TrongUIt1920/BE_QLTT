import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import { parseEnv } from '../../src/config/env.js';
import { createDatabase } from '../../src/platform/db/client.js';
import { validEnv } from '../helpers/config.js';
import { startSqlServer, prisma, type TestSqlServer } from '../helpers/sqlserver.js';

let server: TestSqlServer | undefined;
let db: ReturnType<typeof createDatabase>;

beforeAll(async () => {
  server = await startSqlServer();
  await prisma(server.url, 'migrate', 'deploy');
  const config = parseEnv({ ...validEnv, DATABASE_URL: server.url });
  db = createDatabase(config);
  const [target] = await db.client.$queryRaw<{ name: string }[]>`SELECT DB_NAME() AS name`;
  if (target?.name !== config.database.database || !target.name.endsWith('_test'))
    throw new Error('Unexpected integration database.');
}, 300000);
afterAll(async () => {
  await db?.close();
  await server?.stop();
});
describe('SQL Server IE103', () => {
  it('has ten application tables and the required SQL objects', async () => {
    const counts = (await db.client
      .$queryRaw`SELECT type, COUNT(*) AS n FROM sys.objects WHERE schema_id=SCHEMA_ID('dbo') AND type IN ('U','P','TR','FN') AND name <> '_prisma_migrations' GROUP BY type`) as {
      type: string;
      n: number;
    }[];
    expect(Object.fromEntries(counts.map((r) => [r.type.trim(), r.n]))).toEqual({
      U: 10,
      P: 5,
      TR: 5,
      FN: 3,
    });
  });
  it('seeds only once', async () => {
    await prisma(server!.url, 'db', 'seed');
    await prisma(server!.url, 'db', 'seed');
    const book = await db.client.sach.findUniqueOrThrow({
      where: { maSach: 'S001' },
      include: { tacGia: true, theLoai: { include: { theLoai: true } } },
    });
    expect(book).toMatchObject({
      tenSach: 'Mắt biếc',
      tacGia: { tenTacGia: 'Nguyễn Nhật Ánh' },
      theLoai: [{ theLoai: { tenTheLoai: 'Văn học Việt Nam' } }],
    });
    expect(await db.client.chiTietPhieuMuon.count()).toBe(20);
    await db.probe();
    expect(db.poolStats().total).toBeGreaterThan(0);
  }, 60000);
});
