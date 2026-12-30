import { randomUUID } from 'node:crypto';
import sql from 'mssql';
import type { Config } from '../../config/env.js';
import { AppError } from '../../shared/errors.js';
import { found, invalid } from './common.js';
import type { Route } from './router.js';
import { T, object, envelope, count } from './schema.js';

const filename = T.String({ pattern: '^IE103_[a-f0-9]{32}\\.bak$' });
const backup = object({ name: filename, createdAt: T.String(), bytes: count });
type Backup = { name: string; createdAt: string; bytes: number };
type Pool = sql.ConnectionPool;
const tag = 'SCR08 · Sao lưu và khôi phục';
const id = () => randomUUID().replaceAll('-', '');
const tables = [
  'THELOAI',
  'TACGIA',
  'NXB',
  'SACH',
  'CUONSACH',
  'DOCGIA',
  'NHANVIEN',
  'PHIEUMUON',
  'SACH_THELOAI',
  'CTPHIEUMUON',
];
export function fileIn(dir: string, name: string) {
  if (!dir || !/^IE103_[a-f0-9]{32}\.bak$/.test(name)) invalid('Tên bản sao lưu không hợp lệ.');
  return dir.replace(/[\\/]$/, '') + (dir.includes('\\') ? '\\' : '/') + name;
}
async function list(pool: Pool, dir: string) {
  const result = await pool.request().query<{
    path: string;
    createdAt: string;
    bytes: number;
    guid: string;
  }>(`
 SELECT m.physical_device_name AS path,CONVERT(varchar(23),b.backup_finish_date,126) AS createdAt,
 CAST(b.compressed_backup_size AS float) AS bytes,CONVERT(varchar(36),b.backup_set_uuid) AS guid
 FROM msdb.dbo.backupset b JOIN msdb.dbo.backupmediafamily m ON b.media_set_id=m.media_set_id
 JOIN sys.database_recovery_status d ON d.database_id=DB_ID() AND d.family_guid=b.family_guid
 WHERE b.database_name=DB_NAME() AND b.type='D' AND b.is_copy_only=1 AND b.has_backup_checksums=1
 AND b.backup_finish_date IS NOT NULL AND m.device_type=2 AND m.physical_device_name LIKE '%IE103[_]%.bak'
 ORDER BY b.backup_finish_date DESC`);
  const items = [];
  for (const row of result.recordset) {
    const name = row.path.split(/[\\/]/).pop()!;
    if (!/^IE103_[a-f0-9]{32}\.bak$/.test(name) || row.path !== fileIn(dir, name)) continue;
    const exists = await pool
      .request()
      .input('path', row.path)
      .query<{ file_exists: number }>('SELECT file_exists FROM sys.dm_os_file_exists(@path)');
    if (exists.recordset[0]?.file_exists)
      items.push({ name, createdAt: row.createdAt, bytes: row.bytes, guid: row.guid });
  }
  return items;
}
async function withPool<R>(config: Config, work: (pool: Pool, dir: string) => Promise<R>) {
  const pool = new sql.ConnectionPool({
    ...config.database,
    pool: { max: 1, min: 0, idleTimeoutMillis: 30000 },
    requestTimeout: 0,
  });
  try {
    await pool.connect();
    const info = await pool
      .request()
      .query<{ dir: string; dbid: number }>(
        "SELECT DB_ID() AS dbid,CONVERT(nvarchar(4000),SERVERPROPERTY('InstanceDefaultBackupPath')) AS dir",
      );
    const row = info.recordset[0];
    if (!row?.dir || row.dbid <= 4)
      throw new AppError('UNAVAILABLE', 'Chưa có thư mục backup hoặc DB thư viện hợp lệ.');
    return await work(pool, row.dir);
  } catch (e) {
    if (e instanceof AppError) throw e;
    throw new AppError(
      'UNAVAILABLE',
      'SQL Server không hoàn thành thao tác. Kiểm tra quyền, file và thư mục mặc định.',
    );
  } finally {
    await pool.close();
  }
}
async function compare(pool: Pool, target: string) {
  // The only interpolated identifiers are constants and a server-generated database name.
  const rows = await pool
    .request()
    .query<{ tableName: string; current: number; restored: number }>(
      tables
        .map(
          (t) =>
            `SELECT '${t}' AS tableName,(SELECT COUNT(*) FROM dbo.[${t}]) AS [current],(SELECT COUNT(*) FROM [${target}].dbo.[${t}]) AS restored`,
        )
        .join(' UNION ALL '),
    );
  return rows.recordset;
}
export function registerBackup(route: Route, config: Config) {
  route(
    'GET',
    '/backups',
    'admin',
    tag,
    'listBackups',
    'Các bản sao lưu của DB hiện tại',
    { result: envelope(T.Array(backup)) },
    async () => withPool(config, async (pool, dir) => ({ data: await list(pool, dir) })),
  );
  route(
    'POST',
    '/backups',
    'admin',
    tag,
    'createBackup',
    'Sao lưu và kiểm tra checksum',
    { status: 201, result: envelope(backup) },
    async () =>
      withPool(config, async (pool, dir) => {
        const name = 'IE103_' + id() + '.bak';
        await pool.request().input('file', fileIn(dir, name)).query(`
 DECLARE @source sysname=DB_NAME();
 IF EXISTS(SELECT 1 FROM sys.dm_os_file_exists(@file) WHERE file_exists=1) THROW 51020,'File exists',1;
 BACKUP DATABASE @source TO DISK=@file WITH COPY_ONLY,CHECKSUM;
 RESTORE VERIFYONLY FROM DISK=@file WITH CHECKSUM;`);
        const data: Backup = found((await list(pool, dir)).find((b) => b.name === name));
        return { data };
      }),
  );
  route(
    'POST',
    '/backups/restore',
    'admin',
    tag,
    'restoreBackup',
    'Khôi phục vào DB thử nghiệm mới',
    {
      body: object({ name: filename, confirm: T.Unsafe<true>({ type: 'boolean', enum: [true] }) }),
      result: envelope(
        object({
          database: T.String(),
          counts: T.Array(object({ tableName: T.String(), current: count, restored: count })),
        }),
      ),
    },
    async ({ body }) =>
      withPool(config, async (pool, dir) => {
        const selected = found((await list(pool, dir)).find((b) => b.name === body.name));
        const file = fileIn(dir, selected.name);
        const header = await pool
          .request()
          .input('file', file)
          .query<{ BackupSetGUID: string }>('RESTORE HEADERONLY FROM DISK=@file');
        if (
          header.recordset.length !== 1 ||
          header.recordset[0]?.BackupSetGUID?.toLowerCase() !== selected.guid.toLowerCase()
        )
          invalid('Bản sao lưu đã thay đổi.');
        const target = 'IE103_' + id() + '_test';
        await pool
          .request()
          .input('file', file)
          .input('target', target)
          .input('guid', sql.UniqueIdentifier, selected.guid).query(`
 RESTORE VERIFYONLY FROM DISK=@file WITH CHECKSUM;
 DECLARE @data nvarchar(4000)=CONVERT(nvarchar(4000),SERVERPROPERTY('InstanceDefaultDataPath')),
 @log nvarchar(4000)=CONVERT(nvarchar(4000),SERVERPROPERTY('InstanceDefaultLogPath')), @moves nvarchar(max);
 IF DB_ID(@target) IS NOT NULL OR @data IS NULL OR @log IS NULL THROW 51021,'Unsafe target',1;
 IF EXISTS(SELECT 1 FROM msdb.dbo.backupfile f JOIN msdb.dbo.backupset b ON f.backup_set_id=b.backup_set_id
 WHERE b.backup_set_uuid=@guid AND (f.file_type NOT IN ('D','L') OR f.logical_name IS NULL))
 THROW 51023,'Unsupported file group',1;
 SELECT @moves=STRING_AGG(CAST(N'MOVE '+QUOTENAME(f.logical_name,'''')+N' TO N'''+
 REPLACE(CASE f.file_type WHEN 'L' THEN @log ELSE @data END,'''','''''')+
 @target+N'_'+CONVERT(nvarchar(12),f.file_number)+CASE f.file_type WHEN 'L' THEN '.ldf' WHEN 'D' THEN '.mdf' END+N'''' AS nvarchar(max)),N',')
 FROM msdb.dbo.backupfile f JOIN msdb.dbo.backupset b ON f.backup_set_id=b.backup_set_id WHERE b.backup_set_uuid=@guid;
 IF @moves IS NULL THROW 51022,'Missing files',1;
 DECLARE @cmd nvarchar(max)=N'RESTORE DATABASE '+QUOTENAME(@target)+N' FROM DISK=@bak WITH CHECKSUM, RECOVERY, '+@moves;
 EXEC sys.sp_executesql @cmd,N'@bak nvarchar(4000)',@bak=@file;`);
        return { data: { database: target, counts: await compare(pool, target) } };
      }),
  );
}
