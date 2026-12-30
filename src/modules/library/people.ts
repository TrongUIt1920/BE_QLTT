import type { DocGia } from '../../generated/prisma/client.js';
import type { Route } from './router.js';
import { profile, saveStaff } from './auth.js';
import * as s from './schema.js';
import {
  type Db,
  found,
  checkLength,
  page,
  ymd,
  notFuture,
  invalid,
  conflict,
  matches,
} from './common.js';

export function readerFields(r: s.Reader) {
  if (r.birth >= r.registered) invalid('Ngày sinh phải trước ngày đăng ký.');
  notFuture(r.registered);
  return {
    hoTen: checkLength(r.name, 50),
    gioiTinh: r.gender,
    ngaySinh: new Date(r.birth),
    diaChi: checkLength(r.address, 100) || null,
    soDienThoai: r.phone,
    ngayDangKy: new Date(r.registered),
  };
}
function toReader(r: DocGia): s.Reader {
  return {
    id: r.maDocGia,
    name: r.hoTen,
    gender: r.gioiTinh === 'Nam' ? 'Nam' : 'Nữ',
    birth: ymd(r.ngaySinh),
    address: r.diaChi ?? '',
    phone: r.soDienThoai,
    registered: ymd(r.ngayDangKy),
  };
}
export async function readers(db: Db, q?: string) {
  return (await db.docGia.findMany({ orderBy: { maDocGia: 'asc' } }))
    .map(toReader)
    .filter((r) => matches(q, r.id, r.name, r.phone));
}
async function getReader(db: Db, id: string) {
  return toReader(found(await db.docGia.findUnique({ where: { maDocGia: id } })));
}
export async function employees(db: Db) {
  return (await db.nhanVien.findMany({ orderBy: { maNhanVien: 'asc' } })).map(profile);
}
const tag = 'SCR04 · Độc giả';
const admin = 'SCR07 · Nhân viên và tài khoản';
export function registerPeople(route: Route) {
  route(
    'GET',
    '/readers',
    'staff',
    tag,
    'listReaders',
    'Tìm theo mã, tên hoặc số điện thoại',
    { query: s.listQuery, result: s.list(s.reader) },
    async ({ db, query }) => page(await readers(db, query.q), query),
  );
  route(
    'GET',
    '/readers/:id',
    'staff',
    tag,
    'getReader',
    'Hồ sơ độc giả',
    { params: s.longParams, result: s.envelope(s.reader) },
    async ({ db, params }) => ({ data: await getReader(db, params.id) }),
  );
  route(
    'POST',
    '/readers',
    'staff',
    tag,
    'createReader',
    'Đăng ký hồ sơ tại quầy',
    { body: s.reader, result: s.envelope(s.reader), status: 201 },
    async ({ db, body }) => {
      const r = readerFields(body);
      await db.$executeRaw`EXEC dbo.RegisterReader ${body.id},${r.hoTen},${r.gioiTinh},${body.birth},${r.diaChi},${r.soDienThoai},${body.registered}`;
      return { data: await getReader(db, body.id) };
    },
  );
  route(
    'PATCH',
    '/readers/:id',
    'staff',
    tag,
    'updateReader',
    'Cập nhật hồ sơ độc giả',
    {
      params: s.longParams,
      body: s.partial(s.object(s.readerFields)),
      result: s.envelope(s.reader),
    },
    async ({ db, params, body }) => {
      const where = { maDocGia: params.id };
      const data = await db.$transaction(
        async (tx) => {
          const fields = readerFields({
            ...toReader(found(await tx.docGia.findUnique({ where }))),
            ...body,
          });
          if (
            await tx.phieuMuon.findFirst({
              where: { ...where, ngayMuon: { lt: fields.ngayDangKy } },
            })
          )
            conflict('Ngày đăng ký sau ngày lập phiếu.');
          return toReader(await tx.docGia.update({ where, data: fields }));
        },
        { isolationLevel: 'Serializable' },
      );
      return { data };
    },
  );
  route(
    'GET',
    '/staff',
    'admin',
    admin,
    'listStaff',
    'Tìm nhân viên theo mã, tên, điện thoại hoặc tài khoản',
    { query: s.object({ ...s.paging, role: s.T.Optional(s.role) }), result: s.list(s.staff) },
    async ({ db, query }) =>
      page(
        (await employees(db)).filter(
          (n) =>
            (!query.role || n.role === query.role) &&
            matches(query.q, n.id, n.name, n.phone, n.username),
        ),
        query,
      ),
  );
  route(
    'GET',
    '/staff/:id',
    'admin',
    admin,
    'getStaff',
    'Xem hồ sơ nhân viên',
    { params: s.params, result: s.envelope(s.staff) },
    async ({ db, params }) => ({
      data: profile(found(await db.nhanVien.findUnique({ where: { maNhanVien: params.id } }))),
    }),
  );
  route(
    'POST',
    '/staff',
    'admin',
    admin,
    'createStaff',
    'Thêm nhân viên, cấp tài khoản khi có mật khẩu',
    { body: s.staffInput, result: s.envelope(s.staff), status: 201 },
    async ({ db, session, body }) => ({
      data: await saveStaff(db, session().staff, body.id, body, true),
    }),
  );
  route(
    'PATCH',
    '/staff/:id',
    'admin',
    admin,
    'updateStaff',
    'Sửa hồ sơ, cấp tài khoản, đặt lại mật khẩu hoặc phân quyền',
    {
      params: s.params,
      body: s.partial(s.object({ ...s.staffFields, password: s.password })),
      result: s.envelope(s.staff),
      description:
        'Bỏ qua password nếu không đổi. Đổi username, role hoặc password sẽ thu hồi mọi phiên của nhân viên. Không tự đổi quyền.',
    },
    async ({ db, session, params, body }) => ({
      data: await saveStaff(db, session().staff, params.id, body),
    }),
  );
}
