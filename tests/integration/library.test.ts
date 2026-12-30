import { afterAll, beforeAll, expect, it } from 'vitest';
import { parseEnv } from '../../src/config/env.js';
import { createDatabase } from '../../src/platform/db/client.js';
import { createTestApp } from '../helpers/app.js';
import { validEnv } from '../helpers/config.js';
import { startSqlServer, prisma, type TestSqlServer } from '../helpers/sqlserver.js';
import type { FastifyInstance } from 'fastify';

let server: TestSqlServer | undefined;
let app: FastifyInstance;
let admin: string, staff: string;
const api = async (
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  path: string,
  token?: string,
  payload?: object,
  expected = 200,
) => {
  const response = await app.inject({
    method,
    url: '/api/v1' + path,
    headers: token ? { authorization: 'Bearer ' + token } : {},
    ...(payload ? { payload } : {}),
  });
  expect(response.statusCode, path + ' ' + (response.statusCode >= 400 ? response.body : '')).toBe(
    expected,
  );
  if (expected === 204) return null;
  if (response.headers['content-type']?.startsWith('text/csv')) return response.body;
  return response.json();
};
async function login(username: string, password: string) {
  const { data } = await api('POST', '/auth/login', undefined, { username, password });
  expect(data.staff).not.toHaveProperty('password');
  return data.accessToken as string;
}
beforeAll(async () => {
  server = await startSqlServer();
  await prisma(server.url, 'migrate', 'deploy');
  await prisma(server.url, 'db', 'seed');
  const config = parseEnv({ ...validEnv, DATABASE_URL: server.url, RATE_LIMIT_MAX: '500' });
  const db = createDatabase(config);
  app = (await createTestApp({ database: db, config })).app;
  admin = await login('admin', validEnv.LIBRARY_ADMIN_PASSWORD);
  staff = await login('nhanvien', validEnv.LIBRARY_STAFF_PASSWORD);
}, 300000);
afterAll(async () => {
  await app?.close();
  await server?.stop();
});
it('SCR01 public catalog contains no patron data and supports filters', async () => {
  const result = await api('GET', '/catalog?q=mat%20biec&genreId=TL01');
  expect(result.meta.total).toBe(1);
  expect(result.data.books[0]).toMatchObject({
    id: 'S001',
    title: 'Mắt biếc',
    available: 2,
    total: 3,
    author: 'Nguyễn Nhật Ánh',
  });
  expect(result.data).not.toHaveProperty('readers');
  expect((await api('GET', '/catalog/S012')).data.available).toBe(0);
  expect((await api('GET', '/catalog?q=nguyen%20nhat%20anh')).meta.total).toBe(2);
  expect(
    (await api('GET', '/catalog?available=false')).data.books.some(
      (b: { id: string }) => b.id === 'S012',
    ),
  ).toBe(true);
});
it('SCR02 signs out one session and enforces authentication', async () => {
  await api('GET', '/books', undefined, undefined, 401);
  await api(
    'POST',
    '/auth/login',
    undefined,
    { username: 'admin', password: 'not-the-password' },
    401,
  );
  const token = await login('admin', validEnv.LIBRARY_ADMIN_PASSWORD);
  expect((await api('GET', '/auth/me', token)).data.role).toBe('ADMIN');
  await api('POST', '/auth/logout', token, undefined, 204);
  await api('GET', '/auth/me', token, undefined, 401);
});
it('SCR03 edits a book with multiple genres and enforces references', async () => {
  await api('POST', '/genres', staff, { id: 'TL98', name: 'Kiểm thử' }, 201);
  await api('POST', '/authors', staff, { id: 'TG98', name: 'Tác giả mới' }, 201);
  const book = {
    id: 'S098',
    title: 'Sách thử',
    genreIds: ['TL98', 'TL01'],
    authorId: 'TG98',
    publisher: 'Thư viện',
    year: 2024,
    price: 90000,
  };
  expect((await api('POST', '/books', staff, book, 201)).data.genreIds).toEqual(['TL01', 'TL98']);
  await api('PATCH', '/books/S098', staff, { price: 100000 });
  await api('DELETE', '/genres/TL98', staff, undefined, 409);
  await api('POST', '/copies', staff, { id: 'C098', condition: 'Tốt', bookId: 'S098' }, 201);
  await api('DELETE', '/books/S098', staff, undefined, 409);
  await api('PATCH', '/copies/C098', staff, { condition: 'Mất' });
  expect((await api('GET', '/catalog/S098')).data.available).toBe(0);
  await api('PATCH', '/copies/C001', staff, { bookId: 'S098' }, 409);
  for (const path of ['copies/C098', 'books/S098', 'authors/TG98', 'genres/TL98'])
    await api('DELETE', '/' + path, staff, undefined, 204);
});

it('SCR05 loans are atomic, prevent concurrent double lending and support both returns', async () => {
  const request = {
    readerId: 'DG001',
    copyIds: ['C003', 'C006'],
    borrowed: '2026-12-29',
    due: '2027-01-12',
  };
  await api('POST', '/loans', staff, { ...request, copyIds: ['C003', 'C005'] }, 409);
  await api('POST', '/loans', staff, { ...request, copyIds: ['C007'] }, 409);
  await api('POST', '/loans', staff, { ...request, copyIds: ['C002'] }, 409);
  await api(
    'POST',
    '/loans',
    staff,
    { ...request, readerId: 'DG012', copyIds: ['C003'], borrowed: '2026-03-01' },
    400,
  );
  await api('POST', '/loans', staff, { ...request, copyIds: ['C003', 'C003'] }, 400);
  const results = await Promise.all(
    [1, 2].map(() =>
      app.inject({
        method: 'POST',
        url: '/api/v1/loans',
        headers: { authorization: 'Bearer ' + staff },
        payload: request,
      }),
    ),
  );
  expect(results.map((r) => r.statusCode).sort(), results.map((r) => r.body).join(' ')).toEqual([
    201, 409,
  ]);
  const loan = results.find((r) => r.statusCode === 201)!.json().data;
  expect(loan).toMatchObject({ staffId: 'NV02', status: 'open' });
  const path = '/loans/' + loan.id;
  await api('POST', path + '/returns', staff, { copyIds: ['C003', 'C007'] }, 409);
  await api('POST', path + '/returns', staff, { all: true, returned: '2026-12-28' }, 400);
  expect((await api('GET', path, staff)).data.status).toBe('open');
  expect((await api('POST', path + '/returns', staff, { copyIds: ['C003'] })).data.status).toBe(
    'partial',
  );
  expect(
    (await api('GET', '/readers/DG001/current', staff)).data.some(
      (r: { copyId: string }) => r.copyId === 'C006',
    ),
  ).toBe(true);
  expect((await api('POST', path + '/returns', staff, { all: true })).data.status).toBe('closed');
  await api('POST', path + '/returns', staff, { all: true }, 409);
  expect((await api('GET', '/readers/DG001/loans', staff)).data[0].id).toBe(loan.id);
});

it('SCR04 edits and searches readers without losing history', async () => {
  const data = {
    id: 'DG099',
    name: 'Trần Bảo',
    phone: '0901234567',
    gender: 'Nam',
    birth: '2001-04-05',
    registered: '2026-01-01',
    address: '',
  };
  await api('POST', '/readers', staff, data, 201);
  await api('POST', '/readers', staff, data, 409);
  await api('PATCH', '/readers/DG099', staff, { birth: '2027-01-01' }, 400);
  expect((await api('GET', '/readers?q=0901234567', staff)).data[0]).toEqual(data);
  await api('PATCH', '/readers/DG099', staff, { address: 'Hà Nội' });
  await api('PATCH', '/readers/DG001', staff, { registered: '2026-12-10' }, 409);
  const desk = (await api('GET', '/desk', staff)).data;
  expect(desk.staff).toEqual([]);
  expect(Object.keys(desk.issuers[0]).sort()).toEqual(['id', 'name']);
});
it('SCR07 protects accounts, hashes passwords and revokes tokens on role or credential changes', async () => {
  const data = {
    id: 'NV99',
    name: 'Bảo',
    phone: '0901234567',
    gender: 'Nam',
    started: '2025-01-01',
    username: 'nv99',
    role: 'STAFF',
  };
  await api('GET', '/staff', staff, undefined, 403);
  await api('POST', '/staff', admin, data, 201);
  await api('PATCH', '/staff/NV01', admin, { role: 'STAFF' }, 400);
  await api('PATCH', '/staff/NV99', admin, { password: 'Password99' });
  const token = await login('nv99', 'Password99');
  await api('PATCH', '/staff/NV99', admin, { role: 'ADMIN' });
  await api('GET', '/auth/me', token, undefined, 401);
  const newToken = await login('nv99', 'Password99');
  await api('GET', '/staff', newToken);
  await api('PATCH', '/staff/NV99', admin, { password: 'Changed99' });
  await api('GET', '/auth/me', newToken, undefined, 401);
  await api('POST', '/auth/login', undefined, { username: 'nv99', password: 'Password99' }, 401);
});

it('SCR06 filters all five reports and restricts CSV downloads to admins', async () => {
  const inventory = await api('GET', '/reports/inventory?q=S001', staff);
  expect(inventory.data).toMatchObject([{ id: 'S001', available: 2, borrowed: 1, total: 3 }]);
  const readers = await api('GET', '/reports/readers?q=DG003', staff);
  expect(readers.data).toMatchObject([{ id: 'DG003', holding: 1, overdue: 1 }]);
  const late = await api('GET', '/reports/late?q=PM009', staff);
  expect(late.data[0]).toMatchObject({ loanId: 'PM009', copyId: 'C012' });
  expect(late.data[0].lateDays).toBeGreaterThan(0);
  for (const key of ['inventory', 'readers', 'late', 'circulation', 'popular']) {
    const path = '/reports/' + key + '/export';
    await api('GET', path, staff, undefined, 403);
    expect(await api('GET', path, admin)).toContain('\r\n');
  }
});
it('SCR08 reports CSV errors per line and imports all or none', async () => {
  const csv =
    'MADG,HOTEN,GIOITINH,NGSINH,DCHI,SODT,NGDK\r\nDG091,"Ngô, Hà",Nữ,2001-10-01,"Quận 5, HCM",0909876543,2026-10-10';
  const bad =
    csv +
    '\r\nDG001,An,Nam,2000-01-01,,0901234567,2026-02-01\r\nDG092,Hi,Nam,2026-02-31,,wrong,2026-02-01';
  await api('POST', '/readers/import', staff, { csv }, 403);
  await api('GET', '/readers/export', staff, undefined, 403);
  const checked = await api('POST', '/readers/import', admin, { csv: bad });
  expect(checked.data.imported).toBe(0);
  expect(checked.data.errors.map((e: { line: number }) => e.line)).toEqual([3, 4, 4]);
  expect((await api('POST', '/readers/import', admin, { csv, dryRun: true })).data).toMatchObject({
    valid: true,
    imported: 0,
  });
  await api('GET', '/readers/DG091', staff, undefined, 404);
  expect((await api('POST', '/readers/import', admin, { csv })).data.imported).toBe(1);
  expect(await api('GET', '/readers/export?q=DG091', admin)).toContain('"Ngô, Hà"');
  expect((await api('POST', '/readers/import', admin, { csv })).data.valid).toBe(false);
});
it('SCR03 filters by publisher and protects referenced publishers', async () => {
  const book = (await api('GET', '/catalog/S001')).data;
  const result = await api('GET', '/catalog?publisherId=' + book.publisherId);
  expect(result.data.books.map((b: { id: string }) => b.id)).toContain('S001');
  await api('DELETE', '/publishers/' + book.publisherId, staff, undefined, 409);
  const created = await api('POST', '/publishers', staff, { name: 'NXB kiểm thử' }, 201);
  const path = '/publishers/' + created.data.id;
  await api('PATCH', path, staff, { name: 'NXB đã sửa' });
  expect((await api('GET', path, staff)).data.name).toBe('NXB đã sửa');
  await api('DELETE', path, staff, undefined, 204);
});
it('BR05 accepts same day loans and permits a damaged copy to return', async () => {
  const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
  const loan = (
    await api(
      'POST',
      '/loans',
      staff,
      { readerId: 'DG001', borrowed: day, due: day, copyIds: ['C003'] },
      201,
    )
  ).data;
  expect(loan.overdue).toBe(false);
  await api('PATCH', '/copies/C003', staff, { condition: 'Hư' });
  expect(
    (await api('POST', '/loans/' + loan.id + '/returns', staff, { all: true })).data.status,
  ).toBe('closed');
});
it('SCR06 includes both day boundaries and computes totals before pagination', async () => {
  const one = '?from=2026-09-05&to=2026-09-05';
  const result = await api('GET', '/reports/circulation' + one, staff);
  expect(result.summary.loans).toBe(1);
  expect(result.summary.borrowed).toBe(result.summary.returned + result.summary.holding);
  const top = await api('GET', '/reports/popular?top=2&pageSize=1', staff);
  expect(top.meta.total).toBe(2);
  expect(top.data).toHaveLength(1);
  await api('GET', '/reports/readers?from=2026-12-31&to=2026-01-01', staff, undefined, 400);
});
it('SCR08 guards backup operations and restores only into a fresh test database', async () => {
  await api('GET', '/backups', staff, undefined, 403);
  await api('POST', '/backups', staff, undefined, 403);
  await api('POST', '/backups/restore', staff, {}, 403);
  await api('POST', '/backups/restore', admin, { name: '../unsafe.bak', confirm: true }, 400);
  if (process.env.TEST_DATABASE_URL)
    throw new Error('Restore tests require a disposable container');
  const { name } = (await api('POST', '/backups', admin, undefined, 201)).data;
  expect((await api('GET', '/backups', admin)).data).toContainEqual(
    expect.objectContaining({ name }),
  );
  await api('POST', '/backups/restore', admin, { name, confirm: false }, 400);
  const result = (await api('POST', '/backups/restore', admin, { name, confirm: true })).data;
  expect(result.database).toMatch(/^IE103_[a-f0-9]{32}_test$/);
  expect(result.counts).toHaveLength(10);
  for (const row of result.counts) expect(row.restored).toBe(row.current);
}, 120000);

it('keeps report filters consistent across JSON and exports', async () => {
  const book = (await api('GET', '/catalog/S001')).data;
  const filter =
    '?genreId=TL01&publisherId=' + book.publisherId + '&condition=' + encodeURIComponent('Tốt');
  const inventory = await api('GET', '/reports/inventory' + filter, staff);
  expect(inventory.data.find((row: { id: string }) => row.id === 'S001')).toMatchObject({
    damaged: 0,
    lost: 0,
  });
  const exported = await api('GET', '/reports/inventory/export' + filter, admin);
  expect(exported.split('\r\n').length).toBe(inventory.meta.total + 1);
  const readers = await api(
    'GET',
    '/reports/readers?readerId=DG001&from=2026-09-05&to=2026-09-05',
    staff,
  );
  expect(readers.meta.total).toBe(1);
  expect(readers.summary).toMatchObject({ loans: 1, holding: 0 });
  const late = await api('GET', '/reports/late?readerId=DG003&minLateDays=1', staff);
  expect(late.data[0]).toMatchObject({ readerId: 'DG003', borrowed: expect.any(String) });
  const ranked = await api('GET', '/reports/popular?genreId=TL01&top=1', staff);
  expect(ranked.data).toHaveLength(1);
  expect(ranked.summary.borrowed).toBe(ranked.data[0].borrowed);
});
