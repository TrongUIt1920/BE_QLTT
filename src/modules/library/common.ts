import { AppError, type ErrorCode } from '../../shared/errors.js';
import type { Paging } from './schema.js';
import type { PrismaClient } from '../../generated/prisma/client.js';
export type Db = PrismaClient;
export const today = () =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
export const ymd = (value: Date) => value.toISOString().slice(0, 10);
export const daysLate = (due: string, end: string) =>
  Math.max(0, (Date.parse(end) - Date.parse(due)) / 86400000);
export function invalid(message: string): never {
  throw new AppError('VALIDATION_ERROR', message);
}
export function conflict(message: string): never {
  throw new AppError('CONFLICT', message);
}
export function found<T>(item: T | null | undefined): T {
  if (item == null) throw new AppError('NOT_FOUND', 'Không tìm thấy dữ liệu.');
  return item;
}
export function notFuture(date: string) {
  if (date > today()) invalid('Ngày ghi nhận không được ở tương lai.');
}
const normalize = (str: string) =>
  str.trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replaceAll('đ', 'd');
export function matches(q: string | undefined, ...fields: (string | number)[]) {
  return !q || normalize(fields.join(' ')).includes(normalize(q));
}
export function page<T>(rows: T[], query: Paging) {
  const { page = 1, pageSize = 25 } = query;
  const start = (page - 1) * pageSize;
  return {
    data: rows.slice(start, start + pageSize),
    meta: { page, pageSize, total: rows.length, totalPages: Math.ceil(rows.length / pageSize) },
  };
}
export function checkLength(value: string, limit: number) {
  if (value.length > limit) invalid(`Vượt quá độ dài tối đa ${limit}.`);
  return value.trim();
}
const dbErrors: Record<string, [ErrorCode, string]> = {
  LIB_DUPLICATE: ['CONFLICT', 'Mã độc giả đã tồn tại.'],
  LIB_BUSY: ['CONFLICT', 'Cuốn đã được mượn hoặc trùng khoảng thời gian mượn.'],
  LIB_CONDITION: ['CONFLICT', 'Chỉ có thể mượn cuốn tình trạng Tốt.'],
  LIB_RETURN_DATE: ['VALIDATION_ERROR', 'Ngày trả phải từ ngày mượn.'],
  LIB_READER_DATE: ['VALIDATION_ERROR', 'Ngày mượn trước ngày đăng ký độc giả.'],
  LIB_STAFF_DATE: ['VALIDATION_ERROR', 'Ngày mượn trước ngày vào làm.'],
  LIB_FULL: ['CONFLICT', 'Đã hết mã phiếu PM gồm 3 chữ số.'],
  LIB_READER: ['NOT_FOUND', 'Không tìm thấy độc giả.'],
  LIB_COPY: ['NOT_FOUND', 'Không tìm thấy cuốn sách.'],
  LIB_LOAN: ['NOT_FOUND', 'Không tìm thấy phiếu mượn.'],
  LIB_RETURN: ['CONFLICT', 'Cuốn không thuộc phiếu hoặc đã trả.'],
};
export function libraryError(error: unknown): never {
  if (error instanceof AppError) throw error;
  if (error instanceof Error) {
    const code = 'code' in error ? error.code : undefined;
    if (code === 'P2002' || code === 'P2034')
      conflict('Dữ liệu bị trùng hoặc có thay đổi đồng thời.');
    if (code === 'P2003' || code === 'P2014')
      conflict('Không thể thực hiện vì có dữ liệu tham chiếu.');
    if (code === 'P2025') throw new AppError('NOT_FOUND', 'Không tìm thấy dữ liệu.');
    if (code === 'P2010') {
      const message = error.message;
      const match = message.match(/\bLIB_[A-Z_]+\b/)?.[0];
      const mapped = match && dbErrors[match];
      if (mapped) throw new AppError(...mapped);
      if (/2627|2601|1205|UX_CTPM_open/.test(message)) conflict('Trùng mã hoặc xung đột dữ liệu.');
    }
  }
  throw error;
}
