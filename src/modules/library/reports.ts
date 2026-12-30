import type { Static, TSchema } from '@sinclair/typebox';
import type { Route } from './router.js';
import { publisherNumber } from './catalog.js';
import { invalid, type Db, today, matches, page } from './common.js';
import { csv } from './csv.js';
import * as s from './schema.js';

const { T } = s;
const period = { from: T.Optional(s.date), to: T.Optional(s.date) };
const genreId = T.Optional(s.id),
  readerId = T.Optional(s.longId);
const stock = {
  genreId,
  publisherId: T.Optional(s.publisherKey),
  condition: T.Optional(s.condition),
};
const rankings = {
  ...period,
  genreId,
  top: T.Optional(T.Integer({ minimum: 1, maximum: 2147483647 })),
};
const delays = { readerId, minLateDays: T.Optional(s.count) };
export const filters = s.object({ ...period, ...stock, ...rankings, ...delays, ...s.search });
type Filters = Static<typeof filters>;

// The two coursework cursors run entirely inside SQL Server, one round trip per report.
const inventory = (db: Db, f: Filters) => db.$queryRaw<Static<typeof s.inventoryReport>[]>`
  DECLARE @rows TABLE(id CHAR(4),title NVARCHAR(100),total INT,borrowed INT,damaged INT,lost INT,available INT);
  DECLARE @id CHAR(4),@title NVARCHAR(100);
  DECLARE @genre CHAR(4)=${f.genreId ?? null}, @publisher INT=${f.publisherId ? publisherNumber(f.publisherId) : null}, @condition NVARCHAR(10)=${f.condition ?? null};
  DECLARE books CURSOR LOCAL FAST_FORWARD FOR SELECT MASACH,TENSACH FROM dbo.SACH b
    WHERE (@genre IS NULL OR EXISTS(SELECT 1 FROM dbo.SACH_THELOAI g WHERE g.MASACH=b.MASACH AND g.MATL=@genre))
      AND (@publisher IS NULL OR b.MANXB=@publisher);
  OPEN books;
  FETCH NEXT FROM books INTO @id,@title;
  WHILE @@FETCH_STATUS=0
  BEGIN
    INSERT INTO @rows
      SELECT @id,@title,COUNT(*),COUNT(d.MAPM),
        COUNT(CASE WHEN c.TINHTRANG=N'Hư' THEN 1 END),
        COUNT(CASE WHEN c.TINHTRANG=N'Mất' THEN 1 END),CASE WHEN @condition IS NULL OR @condition=N'Tốt' THEN dbo.fn_Available(@id) ELSE 0 END
      FROM dbo.CUONSACH c LEFT JOIN dbo.CTPHIEUMUON d ON d.MACUON=c.MACUON AND d.NGTRA IS NULL
      WHERE c.MASACH=@id AND (@condition IS NULL OR c.TINHTRANG=@condition) HAVING @condition IS NULL OR COUNT(*)>0;
    FETCH NEXT FROM books INTO @id,@title;
  END;
  CLOSE books;
  DEALLOCATE books;
  SELECT * FROM @rows ORDER BY id;
`;
const readerStats = (db: Db, f: Filters) => db.$queryRaw<Static<typeof s.readersReport>[]>`
  DECLARE @rows TABLE(id CHAR(5),name NVARCHAR(50),loans INT,borrowed INT,returned INT,holding INT,overdue INT);
  DECLARE @id CHAR(5),@name NVARCHAR(50),@day DATE=${today()};
  DECLARE @start DATE=${f.from ?? null},@end DATE=${f.to ?? null},@reader CHAR(5)=${f.readerId ?? null};
  DECLARE patrons CURSOR LOCAL FAST_FORWARD FOR SELECT MADG,HOTEN FROM dbo.DOCGIA WHERE @reader IS NULL OR MADG=@reader;
  OPEN patrons;
  FETCH NEXT FROM patrons INTO @id,@name;
  WHILE @@FETCH_STATUS=0
  BEGIN
    INSERT INTO @rows
      SELECT @id,@name,COUNT(DISTINCT p.MAPM),COUNT(d.MACUON),COUNT(d.NGTRA),CASE WHEN @start IS NULL AND @end IS NULL THEN dbo.fn_Holding(@id) ELSE COUNT(*)-COUNT(d.NGTRA) END,
        COUNT(CASE WHEN d.NGTRA IS NULL AND p.NGHENTRA<@day THEN 1 END)
      FROM dbo.PHIEUMUON p JOIN dbo.CTPHIEUMUON d ON d.MAPM=p.MAPM WHERE p.MADG=@id AND (@start IS NULL OR p.NGMUON>=@start) AND (@end IS NULL OR p.NGMUON<=@end);
    FETCH NEXT FROM patrons INTO @id,@name;
  END;
  CLOSE patrons;
  DEALLOCATE patrons;
  SELECT * FROM @rows ORDER BY id;
`;
const late = (db: Db) =>
  db.$queryRaw<Static<typeof s.lateReport>[]>`EXEC dbo.OverdueBooks ${today()}`;

const traffic = s.object({
  day: s.date,
  loans: s.count,
  borrowed: s.count,
  returned: s.count,
  holding: s.count,
});
const popular = s.object({ id: s.id, title: s.text(100), borrowed: s.count });
const byDay = (db: Db, f: Filters) => db.$queryRaw<Static<typeof traffic>[]>`
 DECLARE @start DATE=${f.from ?? null},@end DATE=${f.to ?? null};
 SELECT CONVERT(CHAR(10),p.NGMUON,23) AS [day],COUNT(DISTINCT p.MAPM) AS loans,
 COUNT(*) AS borrowed,COUNT(d.NGTRA) AS returned,COUNT(*)-COUNT(d.NGTRA) AS holding
 FROM dbo.PHIEUMUON p JOIN dbo.CTPHIEUMUON d ON p.MAPM=d.MAPM
 WHERE (@start IS NULL OR p.NGMUON>=@start) AND (@end IS NULL OR p.NGMUON<=@end)
 GROUP BY p.NGMUON ORDER BY p.NGMUON`;
const mostBorrowed = (db: Db, f: Filters) => db.$queryRaw<Static<typeof popular>[]>`
 DECLARE @start DATE=${f.from ?? null},@end DATE=${f.to ?? null},@genre CHAR(4)=${f.genreId ?? null};
 SELECT b.MASACH AS id,b.TENSACH AS title,COUNT(*) AS borrowed
 FROM dbo.PHIEUMUON p JOIN dbo.CTPHIEUMUON d ON p.MAPM=d.MAPM
 JOIN dbo.CUONSACH c ON c.MACUON=d.MACUON JOIN dbo.SACH b ON b.MASACH=c.MASACH
 WHERE (@start IS NULL OR p.NGMUON>=@start) AND (@end IS NULL OR p.NGMUON<=@end)
 AND (@genre IS NULL OR EXISTS(SELECT 1 FROM dbo.SACH_THELOAI g WHERE g.MASACH=b.MASACH AND g.MATL=@genre))
 GROUP BY b.MASACH,b.TENSACH ORDER BY borrowed DESC,b.MASACH`;

export function selectRows<R extends Record<string, string | number>>(rows: R[], f: Filters) {
  return rows.filter((r) => matches(f.q, ...Object.values(r))).slice(0, f.top);
}
export function totals(rows: Record<string, string | number>[], keys: string[]) {
  return Object.fromEntries(keys.map((k) => [k, rows.reduce((sum, r) => sum + Number(r[k]), 0)]));
}
const tag = 'SCR06 · Báo cáo';
function report<R extends Record<string, string | number>>(
  route: Route,
  key: string,
  label: string,
  schema: TSchema,
  fields: Record<string, TSchema>,
  get: (db: Db, f: Filters) => Promise<R[]>,
  columns: [keyof R & string, string][],
  sums: (keyof R & string)[],
) {
  const rows = async (db: Db, f: Filters) => {
    if (f.from && f.to && f.from > f.to) invalid('Từ ngày phải trước hoặc bằng đến ngày.');
    return selectRows(await get(db, f), f);
  };
  const path = '/reports/' + key;
  const summary = s.object(Object.fromEntries(sums.map((k) => [k, s.count])));
  route(
    'GET',
    path,
    'staff',
    tag,
    key + 'Report',
    'Xem báo cáo ' + label,
    {
      query: s.object({ ...fields, ...s.paging }),
      result: s.object({ data: T.Array(schema), meta: s.meta, summary }),
    },
    async ({ db, query }) => {
      const data = await rows(db, query);
      return { ...page(data, query), summary: totals(data, sums) };
    },
  );
  route(
    'GET',
    path + '/export',
    'admin',
    tag,
    'export_' + key,
    'Tải CSV báo cáo ' + label,
    {
      query: s.object({ ...fields, ...s.search }),
      result: T.String(),
      csv: key,
    },
    async ({ db, query }) =>
      csv([
        columns.map(([, header]) => header),
        ...(await rows(db, query)).map((r) => columns.map(([column]) => r[column]!)),
      ]),
  );
}
export function registerReports(route: Route) {
  report(
    route,
    'inventory',
    'tồn kho',
    s.inventoryReport,
    stock,
    inventory,
    [
      ['id', 'Mã'],
      ['title', 'Đầu sách'],
      ['total', 'Tổng cuốn'],
      ['borrowed', 'Đang mượn'],
      ['damaged', 'Hư'],
      ['lost', 'Mất'],
      ['available', 'Có thể mượn'],
    ],
    ['total', 'borrowed', 'damaged', 'lost', 'available'],
  );
  report(
    route,
    'circulation',
    'mượn trả theo ngày',
    traffic,
    period,
    byDay,
    [
      ['day', 'Ngày mượn'],
      ['loans', 'Số phiếu'],
      ['borrowed', 'Đã mượn'],
      ['returned', 'Đã trả'],
      ['holding', 'Chưa trả'],
    ],
    ['loans', 'borrowed', 'returned', 'holding'],
  );
  report(
    route,
    'readers',
    'mượn theo độc giả',
    s.readersReport,
    { ...period, readerId },
    readerStats,
    [
      ['id', 'Mã'],
      ['name', 'Họ tên'],
      ['loans', 'Số phiếu'],
      ['borrowed', 'Lượt mượn (cuốn)'],
      ['returned', 'Đã trả'],
      ['holding', 'Đang giữ'],
      ['overdue', 'Quá hạn'],
    ],
    ['loans', 'borrowed', 'returned', 'holding', 'overdue'],
  );
  report(
    route,
    'late',
    'sách quá hạn',
    s.lateReport,
    delays,
    async (db, f) =>
      (await late(db)).filter(
        (r) => (!f.readerId || r.readerId === f.readerId) && r.lateDays >= (f.minLateDays ?? 0),
      ),
    [
      ['loanId', 'Phiếu'],
      ['readerId', 'Mã độc giả'],
      ['reader', 'Độc giả'],
      ['copyId', 'Mã cuốn'],
      ['title', 'Tên sách'],
      ['borrowed', 'Ngày mượn'],
      ['due', 'Hạn trả'],
      ['lateDays', 'Ngày trễ'],
    ],
    ['lateDays'],
  );
  report(
    route,
    'popular',
    'sách mượn nhiều nhất',
    popular,
    rankings,
    mostBorrowed,
    [
      ['id', 'Mã'],
      ['title', 'Đầu sách'],
      ['borrowed', 'Lượt mượn'],
    ],
    ['borrowed'],
  );
}
