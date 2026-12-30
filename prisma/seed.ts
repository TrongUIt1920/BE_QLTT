import 'dotenv/config';
import { hashPassword } from '../src/modules/library/password.js';
import { readFile } from 'node:fs/promises';
import { parseEnv } from '../src/config/env.js';
import { createDatabase } from '../src/platform/db/client.js';

const config = parseEnv();
if (config.environment === 'production') throw new Error('Seeding is disabled in production.');
const db = createDatabase(config);
try {
  // Only execute the static, checked-in SQL batch. No input is interpolated.
  const library = await readFile(new URL('./library-seed.sql', import.meta.url), 'utf8');
  await db.client.$transaction([db.client.$executeRawUnsafe(library)]);
  // Explicit local credentials only. Re-seeding must not reset an issued account.
  for (const [id, username, role, password] of [
    ['NV01', 'admin', 'ADMIN', process.env.LIBRARY_ADMIN_PASSWORD],
    ['NV02', 'nhanvien', 'STAFF', process.env.LIBRARY_STAFF_PASSWORD],
  ] as const) {
    if (!password) continue;
    if (password.length < 8 || password.length > 128)
      throw new Error('Invalid seed password length.');
    await db.client.nhanVien.updateMany({
      where: { maNhanVien: id, matKhau: null, tenDangNhap: { in: [id.toLowerCase(), username] } },
      data: { tenDangNhap: username, role, matKhau: await hashPassword(password) },
    });
  }
  console.log('Development seed completed.');
} finally {
  await db.close();
}
