import { randomBytes, randomUUID } from 'node:crypto';
import { createSigner, createVerifier } from 'fast-jwt';
import type { Static } from '@sinclair/typebox';
import type { NhanVien } from '../../generated/prisma/client.js';
import { AppError } from '../../shared/errors.js';
import { type Db, ymd, invalid, conflict, found, notFuture, checkLength } from './common.js';
import type { Staff, staffInput, login } from './schema.js';
import { hashPassword, verifyPassword } from './password.js';

export function profile(n: NhanVien): Staff {
  if (n.role !== 'ADMIN' && n.role !== 'STAFF') throw new Error('Invalid staff role');
  return {
    id: n.maNhanVien,
    name: n.hoTen,
    gender: n.gioiTinh === 'Nam' ? 'Nam' : 'Nữ',
    started: ymd(n.ngayVaoLam),
    phone: n.soDienThoai,
    username: n.tenDangNhap,
    role: n.role,
    hasAccount: !!n.matKhau,
  };
}

// One instance. A fresh signing key invalidates every previous JWT on restart.
const key = randomBytes(32).toString('hex');
const sign = createSigner({ key, algorithm: 'HS256' });
const verify = createVerifier({
  key,
  algorithms: ['HS256'],
  requiredClaims: ['sub', 'jti', 'exp'],
});
const revoked = new Map<string, number>();
const versions = new Map<string, number>();
export function revoke({ jti, exp }: { jti: string; exp: number }) {
  for (const [id, end] of revoked) if (end * 1000 <= Date.now()) revoked.delete(id);
  revoked.set(jti, exp);
}
function unauthorized(): never {
  throw new AppError('UNAUTHORIZED', 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.');
}
export async function authenticate(db: Db, header: string | undefined) {
  const token = header?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) unauthorized();
  let claims: { sub: string; jti: string; exp: number; version: number };
  try {
    claims = verify(token);
  } catch {
    unauthorized();
  }
  const { sub, jti, exp, version } = claims;
  if (revoked.has(jti) || version !== (versions.get(sub) ?? 0)) unauthorized();
  const employee = await db.nhanVien.findUnique({ where: { maNhanVien: sub } });
  if (!employee?.matKhau || version !== (versions.get(sub) ?? 0)) unauthorized();
  return { jti, exp, staff: profile(employee) };
}
export async function signIn(db: Db, input: Static<typeof login>) {
  const employee = await db.nhanVien.findUnique({
    where: { tenDangNhap: input.username.toLowerCase() },
  });
  if (!(await verifyPassword(input.password, employee?.matKhau)) || !employee)
    throw new AppError('UNAUTHORIZED', 'Sai tên đăng nhập hoặc mật khẩu.');

  const sub = employee.maNhanVien;
  const version = versions.get(sub) ?? 0;
  const current = await db.nhanVien.findUnique({ where: { maNhanVien: sub } });
  if (
    !current ||
    current.matKhau !== employee.matKhau ||
    current.tenDangNhap !== employee.tenDangNhap
  )
    unauthorized();
  const exp = Math.floor(Date.now() / 1000) + 8 * 3600;
  const accessToken = sign({ sub, jti: randomUUID(), exp, version });
  return { accessToken, expiresAt: new Date(exp * 1000).toISOString(), staff: profile(current) };
}

type StaffInput = Static<typeof staffInput>;
export async function saveStaff(
  db: Db,
  actor: Staff,
  id: string,
  changes: Partial<StaffInput>,
  create = false,
) {
  if (actor.id === id && changes.role && changes.role !== actor.role)
    invalid('Không thể tự đổi quyền.');
  const hash = changes.password ? await hashPassword(changes.password) : undefined;
  const saved = await db.$transaction(
    async (tx) => {
      const prior = create
        ? null
        : profile(found(await tx.nhanVien.findUnique({ where: { maNhanVien: id } })));
      const data = { ...prior, ...changes };
      if (
        !data.name ||
        !data.phone ||
        !data.username ||
        !data.gender ||
        !data.started ||
        !data.role
      )
        invalid('Thiếu thông tin nhân viên.');
      notFuture(data.started);
      if (
        prior &&
        data.started !== prior.started &&
        (await tx.phieuMuon.findFirst({
          where: { maNhanVien: id, ngayMuon: { lt: new Date(data.started) } },
        }))
      )
        conflict('Ngày vào làm sau ngày lập phiếu.');
      const username = data.username.toLowerCase();
      const fields = {
        hoTen: checkLength(data.name, 50),
        gioiTinh: data.gender,
        soDienThoai: data.phone,
        ngayVaoLam: new Date(data.started),
        tenDangNhap: username,
        role: data.role,
        ...(hash ? { matKhau: hash } : {}),
      };
      const result = create
        ? await tx.nhanVien.create({ data: { maNhanVien: id, ...fields } })
        : await tx.nhanVien.update({ where: { maNhanVien: id }, data: fields });
      return {
        staff: profile(result),
        changed: prior && (hash || prior.role !== data.role || prior.username !== username),
      };
    },
    { isolationLevel: 'Serializable' },
  );
  if (saved.changed) versions.set(id, (versions.get(id) ?? 0) + 1);
  return saved.staff;
}
