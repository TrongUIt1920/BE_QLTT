import type {Static,TSchema} from '@sinclair/typebox';
import type {Route} from './router.js';
import {type Db,today,matches,page} from './common.js';
import {csv} from './csv.js';
import * as s from './schema.js';

// The two coursework cursors run entirely inside SQL Server, one round trip per report.
const inventory=(db:Db)=>db.$queryRaw<Static<typeof s.inventoryReport>[]>`
  DECLARE @rows TABLE(id CHAR(4),title NVARCHAR(100),total INT,borrowed INT,damaged INT,lost INT,available INT);
  DECLARE @id CHAR(4),@title NVARCHAR(100);
  DECLARE books CURSOR LOCAL FAST_FORWARD FOR SELECT MASACH,TENSACH FROM dbo.SACH;
  OPEN books;
  FETCH NEXT FROM books INTO @id,@title;
  WHILE @@FETCH_STATUS=0
  BEGIN
    INSERT INTO @rows
      SELECT @id,@title,COUNT(*),COUNT(d.MAPM),
        COUNT(CASE WHEN c.TINHTRANG=N'Hư' THEN 1 END),
        COUNT(CASE WHEN c.TINHTRANG=N'Mất' THEN 1 END),dbo.fn_Available(@id)
      FROM dbo.CUONSACH c LEFT JOIN dbo.CTPHIEUMUON d ON d.MACUON=c.MACUON AND d.NGTRA IS NULL
      WHERE c.MASACH=@id;
    FETCH NEXT FROM books INTO @id,@title;
  END;
  CLOSE books;
  DEALLOCATE books;
  SELECT * FROM @rows ORDER BY id;
`;
const readerStats=(db:Db)=>db.$queryRaw<Static<typeof s.readersReport>[]>`
  DECLARE @rows TABLE(id CHAR(5),name NVARCHAR(50),loans INT,borrowed INT,holding INT,overdue INT);
  DECLARE @id CHAR(5),@name NVARCHAR(50),@day DATE=${today()};
  DECLARE patrons CURSOR LOCAL FAST_FORWARD FOR SELECT MADG,HOTEN FROM dbo.DOCGIA;
  OPEN patrons;
  FETCH NEXT FROM patrons INTO @id,@name;
  WHILE @@FETCH_STATUS=0
  BEGIN
    INSERT INTO @rows
      SELECT @id,@name,COUNT(DISTINCT p.MAPM),COUNT(d.MACUON),dbo.fn_Holding(@id),
        COUNT(CASE WHEN d.NGTRA IS NULL AND p.NGHENTRA<@day THEN 1 END)
      FROM dbo.PHIEUMUON p JOIN dbo.CTPHIEUMUON d ON d.MAPM=p.MAPM WHERE p.MADG=@id;
    FETCH NEXT FROM patrons INTO @id,@name;
  END;
  CLOSE patrons;
  DEALLOCATE patrons;
  SELECT * FROM @rows ORDER BY id;
`;
const late=(db:Db)=>db.$queryRaw<Static<typeof s.lateReport>[]>`EXEC dbo.OverdueBooks ${today()}`;

const tag='SCR06 · Báo cáo';
function report<R extends Record<string,string|number>>(route:Route,key:string,label:string,schema:TSchema,
  get:(db:Db)=>Promise<R[]>,columns:[keyof R,string][]) {
  const rows=async(db:Db,q?:string)=>(await get(db)).filter(row=>matches(q,...Object.values(row)));
  const path='/reports/'+key;
  route('GET',path,'staff',tag,key+'Report','Xem báo cáo '+label,{query:s.listQuery,result:s.list(schema)},
    async({db,query})=>page(await rows(db,query.q),query));
  route('GET',path+'/export','admin',tag,'export_'+key,'Tải CSV báo cáo '+label,{
    query:s.object(s.search),result:s.T.String(),csv:key,
  },async({db,query})=>csv([columns.map(([,header])=>header),...(await rows(db,query.q)).map(r=>columns.map(([column])=>r[column]))]));
}
export function registerReports(route:Route){
  report(route,'inventory','tồn kho',s.inventoryReport,inventory,[
    ['id','Mã'],['title','Đầu sách'],['total','Tổng cuốn'],['borrowed','Đang mượn'],['damaged','Hư'],['lost','Mất'],['available','Có thể mượn']]);
  report(route,'readers','mượn theo độc giả',s.readersReport,readerStats,[
    ['id','Mã'],['name','Họ tên'],['loans','Số phiếu'],['borrowed','Lượt mượn (cuốn)'],['holding','Đang giữ'],['overdue','Quá hạn']]);
  report(route,'late','sách quá hạn',s.lateReport,late,[
    ['loanId','Phiếu'],['readerId','Mã độc giả'],['reader','Độc giả'],['copyId','Mã cuốn'],['title','Tên sách'],['due','Hạn trả'],['lateDays','Ngày trễ']]);
}
