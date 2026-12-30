import { parse } from 'csv-parse/sync';
import { Ajv } from 'ajv';
import addFormats from 'ajv-formats';
import type { Static } from '@sinclair/typebox';
import { readerFields, readers } from './people.js';
import { type Db, today } from './common.js';
import type { Route } from './router.js';
import * as s from './schema.js';

const headers = ['MADG', 'HOTEN', 'GIOITINH', 'NGSINH', 'DCHI', 'SODT', 'NGDK'];
const keys = ['id', 'name', 'gender', 'birth', 'address', 'phone', 'registered'] as const;
export function csv(rows: (string | number)[][]) {
  return (
    '\uFEFF' +
    rows
      .map((row) =>
        row
          .map((value) => {
            const text = String(value);
            const safe = /^\s*[=+\-@]/.test(text) ? "'" + text : text;
            return '"' + safe.replaceAll('"', '""') + '"';
          })
          .join(','),
      )
      .join('\r\n')
  );
}
type Result = Static<typeof s.importResult>;
type RecordLine = { record: string[]; info: { lines: number } };
const validator = new Ajv({ allErrors: true });
addFormats.default(validator);
const validate = validator.compile<s.Reader>(s.reader);

export async function importReaders(db: Db, body: Static<typeof s.csvInput>): Promise<Result> {
  const result: Result = { valid: false, imported: 0, rows: 0, errors: [] };
  const fail = (line: number, field: string, message: string) => {
    result.errors.push({ line, field, message });
    return result;
  };
  if (Buffer.byteLength(body.csv) > 2000000) return fail(1, 'csv', 'Tệp vượt quá 2 MB.');
  let rows: RecordLine[];
  try {
    // csv-parse's default overload omits metadata when info=true.
    rows = parse(body.csv, {
      bom: true,
      info: true,
      trim: true,
      relax_column_count: true,
      skip_empty_lines: true,
      max_record_size: 8192,
    }) as unknown as RecordLine[];
  } catch (error) {
    const line = error instanceof Error && 'lines' in error ? Number(error.lines) : 1;
    return fail(line, 'csv', 'Cấu trúc CSV không hợp lệ, kiểm tra dấu ngoặc kép và độ dài dòng.');
  }
  const header = rows.shift();
  result.rows = rows.length;
  if (
    !header ||
    header.record.length !== headers.length ||
    headers.some((k, i) => k !== header.record[i])
  )
    return fail(1, 'csv', 'Cần tiêu đề ' + headers.join(','));
  if (!rows.length) return fail(1, 'csv', 'Tệp chưa có dữ liệu độc giả.');
  const seen = new Set<string>();
  const valid: { row: s.Reader; line: number }[] = [];
  const day = today();
  for (const {
    record,
    info: { lines: line },
  } of rows) {
    if (record.length !== keys.length) {
      fail(line, 'csv', 'Cần đúng 7 cột.');
      continue;
    }
    const row = Object.fromEntries(keys.map((k, i) => [k, record[i]!.trim()]));
    if (!validate(row)) {
      for (const issue of validate.errors ?? [])
        fail(line, issue.instancePath.slice(1), 'Giá trị không hợp lệ.');
      continue;
    }
    if (row.name.length > 50) fail(line, 'name', 'Họ tên quá dài.');
    if (row.address.length > 100) fail(line, 'address', 'Địa chỉ quá dài.');
    if (row.birth >= row.registered) fail(line, 'birth', 'Ngày sinh phải trước ngày đăng ký.');
    if (row.registered > day) fail(line, 'registered', 'Ngày đăng ký ở tương lai.');
    if (seen.has(row.id)) fail(line, 'id', 'Mã trùng trong tệp.');
    seen.add(row.id);
    valid.push({ row, line });
  }
  return db.$transaction(
    async (tx) => {
      for (let i = 0; i < valid.length; i += 500) {
        const batch = valid.slice(i, i + 500);
        const existing = await tx.docGia.findMany({
          where: { maDocGia: { in: batch.map((x) => x.row.id) } },
          select: { maDocGia: true },
        });
        const ids = new Set(existing.map((r) => r.maDocGia));
        for (const { row, line } of batch)
          if (ids.has(row.id)) fail(line, 'id', 'Mã đã tồn tại trong thư viện.');
      }
      if (result.errors.length) {
        result.errors.sort((a, b) => a.line - b.line);
        return result;
      }
      result.valid = true;
      if (!body.dryRun) {
        for (let i = 0; i < valid.length; i += 200) {
          const data = valid
            .slice(i, i + 200)
            .map(({ row }) => ({ maDocGia: row.id, ...readerFields(row) }));
          await tx.docGia.createMany({ data });
        }
        result.imported = valid.length;
      }
      return result;
    },
    { isolationLevel: 'Serializable', timeout: 30000 },
  );
}
const tag = 'SCR08 · Dữ liệu';
export function registerCsv(route: Route) {
  route(
    'POST',
    '/readers/import',
    'admin',
    tag,
    'importReaders',
    'Kiểm tra hoặc nhập CSV độc giả',
    {
      body: s.csvInput,
      bodyLimit: 12001000,
      result: s.envelope(s.importResult),
      description:
        'Gửi JSON có csv là nội dung UTF-8 tối đa 2 MB. Cột ' +
        headers.join(',') +
        '. dryRun=true để kiểm tra. Nếu có lỗi, valid=false và không lưu bất kỳ dòng nào.',
    },
    async ({ db, body }) => ({ data: await importReaders(db, body) }),
  );
  route(
    'GET',
    '/readers/export',
    'admin',
    tag,
    'exportReaders',
    'Tải CSV độc giả theo từ khóa',
    {
      query: s.object(s.search),
      result: s.T.String(),
      csv: 'readers',
    },
    async ({ db, query }) =>
      csv([headers, ...(await readers(db, query.q)).map((r) => keys.map((k) => r[k]))]),
  );
}
