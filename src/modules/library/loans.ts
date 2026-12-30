import type { Static } from '@sinclair/typebox';
import type { Route } from './router.js';
import * as s from './schema.js';
import {
  type Db,
  daysLate,
  found,
  invalid,
  matches,
  notFuture,
  page,
  today,
  ymd,
} from './common.js';

export async function loans(db: Db, query: Static<typeof s.loansQuery> = {}, id?: string) {
  const day = today();
  const rows = await db.phieuMuon.findMany({
    where: {
      ...(id ? { maPhieuMuon: id } : {}),
      ...(query.readerId ? { maDocGia: query.readerId } : {}),
      ...(query.staffId ? { maNhanVien: query.staffId } : {}),
    },
    orderBy: [{ ngayMuon: 'desc' }, { maPhieuMuon: 'desc' }],
    include: {
      docGia: { select: { hoTen: true } },
      nhanVien: { select: { hoTen: true } },
      chiTietPhieuMuon: {
        orderBy: { maCuon: 'asc' },
        include: { cuonSach: { select: { sach: { select: { tenSach: true } } } } },
      },
    },
  });
  return rows
    .map((p): s.Loan => {
      const due = ymd(p.ngayHenTra);
      const items = p.chiTietPhieuMuon.map((d) => {
        const returned = d.ngayTra ? ymd(d.ngayTra) : null;
        return {
          copyId: d.maCuon,
          title: d.cuonSach.sach.tenSach,
          returned,
          lateDays: daysLate(due, returned ?? day),
        };
      });
      const pending = items.filter((i) => !i.returned).length;
      return {
        id: p.maPhieuMuon,
        readerId: p.maDocGia,
        readerName: p.docGia.hoTen,
        staffId: p.maNhanVien,
        staffName: p.nhanVien.hoTen,
        borrowed: ymd(p.ngayMuon),
        due,
        items,
        status: pending === 0 ? 'closed' : pending === items.length ? 'open' : 'partial',
        overdue: pending > 0 && due < day,
        lateDays: Math.max(0, ...items.map((i) => i.lateDays)),
      };
    })
    .filter(
      (l) =>
        (query.current === undefined || query.current === (l.status !== 'closed')) &&
        (!query.status || query.status === l.status || (query.status === 'overdue' && l.overdue)) &&
        matches(
          query.q,
          l.id,
          l.readerId,
          l.readerName,
          l.staffName,
          l.staffId,
          ...l.items.flatMap((i) => [i.copyId, i.title]),
        ),
    );
}
const detail = async (db: Db, id: string) => found((await loans(db, {}, id))[0]);
const tag = 'SCR05 · Mượn trả';
const historyTag = 'SCR04 · Độc giả';
const currentItem = s.object({
  loanId: s.longId,
  copyId: s.id,
  title: s.text(100),
  borrowed: s.date,
  due: s.date,
  lateDays: s.count,
});
export function registerLoans(route: Route) {
  route(
    'GET',
    '/loans',
    'staff',
    tag,
    'listLoans',
    'Tìm phiếu mượn và lọc trạng thái',
    {
      query: s.loansQuery,
      result: s.list(s.loan),
      description:
        'open chưa trả, partial trả một phần, closed trả đủ. Lọc overdue lấy cả open và partial có cuốn đang trễ hạn.',
    },
    async ({ db, query }) => page(await loans(db, query), query),
  );
  route(
    'GET',
    '/loans/:id',
    'staff',
    tag,
    'getLoan',
    'Chi tiết phiếu, ngày trả và số ngày trễ từng cuốn',
    { params: s.longParams, result: s.envelope(s.loan) },
    async ({ db, params }) => ({ data: await detail(db, params.id) }),
  );
  route(
    'POST',
    '/loans',
    'staff',
    tag,
    'borrow',
    'Lập phiếu mượn nhiều cuốn',
    {
      body: s.borrow,
      result: s.envelope(s.loan),
      status: 201,
      description:
        'Server cấp mã PM và lấy nhân viên từ phiên. Tất cả cuốn phải mượn được. Ngày hẹn trả từ ngày mượn.',
    },
    async ({ db, body, session }) => {
      notFuture(body.borrowed);
      if (body.due < body.borrowed) invalid('Ngày hẹn trả không trước ngày mượn.');
      const [issued] = await db.$queryRaw<
        { id: string }[]
      >`EXEC dbo.BorrowBooks ${body.readerId},${session().staff.id},${body.borrowed},${body.due},${JSON.stringify(body.copyIds)}`;
      return { data: await detail(db, found(issued).id) };
    },
  );
  route(
    'POST',
    '/loans/:id/returns',
    'staff',
    tag,
    'returnBooks',
    'Trả một số cuốn hoặc trả toàn bộ',
    {
      params: s.longParams,
      body: s.giveBack,
      result: s.envelope(s.loan),
      description:
        'Gửi copyIds hoặc all=true. Ngày returned mặc định là hôm nay tại Việt Nam. Nếu một cuốn không hợp lệ thì không ghi nhận cuốn nào.',
    },
    async ({ db, params, body }) => {
      const day = body.returned ?? today();
      notFuture(day);
      await db.$executeRaw`EXEC dbo.ReturnBooks ${params.id},${day},${'all' in body ? null : JSON.stringify(body.copyIds)}`;
      return { data: await detail(db, params.id) };
    },
  );
  route(
    'GET',
    '/readers/:id/loans',
    'staff',
    historyTag,
    'readerHistory',
    'Lịch sử mượn trả của độc giả',
    { params: s.longParams, query: s.listQuery, result: s.list(s.loan) },
    async ({ db, params, query }) => {
      found(await db.docGia.findUnique({ where: { maDocGia: params.id } }));
      return page(await loans(db, { ...query, readerId: params.id }), query);
    },
  );
  route(
    'GET',
    '/readers/:id/current',
    'staff',
    historyTag,
    'currentCopies',
    'Các cuốn đang giữ của độc giả',
    { params: s.longParams, query: s.listQuery, result: s.list(currentItem) },
    async ({ db, params, query }) => {
      found(await db.docGia.findUnique({ where: { maDocGia: params.id } }));
      const open = await loans(db, { readerId: params.id, current: true });
      return page(
        open.flatMap((l) =>
          l.items
            .filter((i) => !i.returned && matches(query.q, l.id, i.copyId, i.title))
            .map((i) => ({
              loanId: l.id,
              borrowed: l.borrowed,
              due: l.due,
              copyId: i.copyId,
              title: i.title,
              lateDays: i.lateDays,
            })),
        ),
        query,
      );
    },
  );
}
