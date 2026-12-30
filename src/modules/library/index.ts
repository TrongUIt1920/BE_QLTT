import { registerBackup } from './backup.js';
import type { Config } from '../../config/env.js';
import { registerCsv } from './csv.js';
import { registerReports } from './reports.js';
import { employees, readers, registerPeople } from './people.js';
import { loans, registerLoans } from './loans.js';
import type { FastifyInstance } from 'fastify';
import { AppError } from '../../shared/errors.js';
import { type Db } from './common.js';
import { router } from './router.js';
import { books, copies, names, publishers, registerInventory } from './catalog.js';
import { signIn, revoke } from './auth.js';
import * as s from './schema.js';

export function registerLibrary(app: FastifyInstance, client: Db | undefined, config: Config) {
  const route = router(app, () => {
    if (!client) throw new AppError('UNAVAILABLE', 'Chưa kết nối cơ sở dữ liệu.');
    return client;
  });
  const auth = 'SCR02 · Đăng nhập';
  route(
    'POST',
    '/auth/login',
    'public',
    auth,
    'login',
    'Đăng nhập nội bộ',
    {
      body: s.login,
      result: s.envelope(s.session),
      description: 'Lưu accessToken trong bộ nhớ. Phiên có hiệu lực 8 giờ.',
    },
    async ({ db, body }) => ({ data: await signIn(db, body) }),
  );
  route(
    'GET',
    '/auth/me',
    'staff',
    auth,
    'session',
    'Xem nhân viên và vai trò của phiên',
    { result: s.envelope(s.staff) },
    async ({ session }) => ({ data: session().staff }),
  );
  route(
    'POST',
    '/auth/logout',
    'staff',
    auth,
    'logout',
    'Thu hồi phiên hiện tại',
    { status: 204, result: s.T.Null() },
    async ({ session }) => {
      revoke(session());
      return null;
    },
  );
  registerInventory(route);
  registerLoans(route);
  registerPeople(route);
  registerCsv(route);
  registerBackup(route, config);
  registerReports(route);
  route(
    'GET',
    '/desk',
    'staff',
    'SCR03 · Kho sách',
    'desk',
    'Tải dữ liệu cho giao diện quầy hiện tại',
    {
      result: s.envelope(s.desk),
      description:
        'Dùng cho bộ dữ liệu nhỏ của đồ án. Nhân viên chỉ nhận id và name ở issuers, mảng staff trống.',
    },
    async ({ db, session }) => {
      const [titles, genres, authors, imprints, stock, patrons, history, staff] = await Promise.all(
        [
          books(db, {}, undefined, true),
          names(db, 'genres'),
          names(db, 'authors'),
          publishers(db),
          copies(db),
          readers(db),
          loans(db),
          employees(db),
        ],
      );
      return {
        data: {
          books: titles.data,
          genres,
          authors,
          publishers: imprints,
          copies: stock,
          readers: patrons,
          loans: history,
          staff: session().staff.role === 'ADMIN' ? staff : [],
          issuers: staff.map(({ id, name }) => ({ id, name })),
        },
      };
    },
  );
}
