import type { Static } from '@sinclair/typebox';
import type { Db } from './common.js';
import { checkLength, conflict, found, invalid, matches, page, today } from './common.js';
import * as s from './schema.js';
import type { Route } from './router.js';

type BookInput = Static<typeof s.bookInput>;
type BookRow = Omit<s.Book, 'publisherId' | 'genreIds' | 'genres'> & {
  publisherId: number;
  genreJson: string;
  matches: number;
};
const publisherId = (id: number) => `NXB${String(id).padStart(3, '0')}`;
export function publisherNumber(id: string) {
  const value = Number(id.slice(3));
  if (!Number.isInteger(value) || value < 1 || value > 2147483647 || publisherId(value) !== id)
    invalid('Mã NXB không hợp lệ.');
  return value;
}
export async function books(db: Db, query: Static<typeof s.bookQuery>, id?: string, all = false) {
  const { page: current = 1, pageSize = 25 } = query;
  const q = query.q?.trim() ?? '';
  const read = (offset: number, take: number) => db.$queryRaw<BookRow[]>`EXEC dbo.SearchBooks
    ${q},${query.genreId ?? null},${query.authorId ?? null},${id ?? null},${query.available ?? null},${offset},${take},${query.publisherId ? publisherNumber(query.publisherId) : null}`;
  const rows = await read((current - 1) * pageSize, all ? 2147483647 : pageSize);
  const total = rows[0]?.matches ?? (current > 1 ? ((await read(0, 1))[0]?.matches ?? 0) : 0);
  const data: s.Book[] = rows.map(({ genreJson, publisherId: key, ...fields }) => {
    const genres = JSON.parse(genreJson) as { id: string; name: string }[];
    return {
      id: fields.id,
      title: fields.title,
      authorId: fields.authorId,
      author: fields.author,
      publisher: fields.publisher,
      year: fields.year,
      price: fields.price,
      total: fields.total,
      available: fields.available,
      publisherId: publisherId(key),
      genreIds: genres.map((g) => g.id),
      genres: genres.map((g) => g.name),
    };
  });
  return {
    data,
    meta: { page: current, pageSize, total, totalPages: Math.ceil(total / pageSize) },
  };
}
const bookById = async (db: Db, id: string) => found((await books(db, {}, id)).data[0]);

export async function names(db: Db, kind: 'genres' | 'authors') {
  return kind === 'genres'
    ? (await db.theLoai.findMany({ orderBy: { maTheLoai: 'asc' } })).map((g) => ({
        id: g.maTheLoai,
        name: g.tenTheLoai,
      }))
    : (await db.tacGia.findMany({ orderBy: { maTacGia: 'asc' } })).map((a) => ({
        id: a.maTacGia,
        name: a.tenTacGia,
      }));
}
export async function publishers(db: Db) {
  return (await db.nhaXuatBan.findMany({ orderBy: { tenNxb: 'asc' } })).map((n) => ({
    id: publisherId(n.maNxb),
    name: n.tenNxb,
  }));
}
async function saveBook(db: Db, input: BookInput, create: boolean) {
  if (input.year > Number(today().slice(0, 4))) invalid('Năm xuất bản nằm trong tương lai.');
  const name = checkLength(input.publisher, 50);
  await db.$transaction(
    async (tx) => {
      const publisher = await tx.nhaXuatBan.upsert({
        where: { tenNxb: name },
        update: {},
        create: { tenNxb: name },
      });
      const fields = {
        tenSach: checkLength(input.title, 100),
        maNxb: publisher.maNxb,
        maTacGia: input.authorId,
        namXuatBan: input.year,
        gia: input.price,
      };
      const where = { maSach: input.id };
      if (create) await tx.sach.create({ data: { ...where, ...fields } });
      else {
        await tx.sach.update({ where, data: fields });
        await tx.sachTheLoai.deleteMany({ where });
      }
      await tx.sachTheLoai.createMany({
        data: input.genreIds.map((maTheLoai) => ({ ...where, maTheLoai })),
      });
    },
    { isolationLevel: 'Serializable' },
  );
  return bookById(db, input.id);
}
export async function copies(db: Db, query: Static<typeof s.copyQuery> = {}, id?: string) {
  const rows = await db.cuonSach.findMany({
    where: {
      ...(id ? { maCuon: id } : {}),
      ...(query.bookId ? { maSach: query.bookId } : {}),
      ...(query.condition ? { tinhTrang: query.condition } : {}),
    },
    orderBy: { maCuon: 'asc' },
    include: {
      sach: { select: { tenSach: true } },
      _count: { select: { chiTietPhieuMuon: { where: { ngayTra: null } } } },
    },
  });
  return rows
    .filter((r) => matches(query.q, r.maCuon, r.maSach, r.sach.tenSach))
    .map((r) => {
      const borrowed = r._count.chiTietPhieuMuon > 0;
      return {
        id: r.maCuon,
        bookId: r.maSach,
        condition: r.tinhTrang as Static<typeof s.condition>,
        borrowed,
        available: r.tinhTrang === 'Tốt' && !borrowed,
      };
    })
    .filter((c) => query.available === undefined || c.available === query.available);
}
const copyById = async (db: Db, id: string) => found((await copies(db, {}, id))[0]);
const tag = 'SCR03 · Kho sách';
const home = 'SCR01 · Tra cứu';
const removed = { params: s.params, status: 204, result: s.T.Null() } as const;

export function registerInventory(route: Route) {
  route(
    'GET',
    '/catalog',
    'public',
    home,
    'catalog',
    'Tra cứu theo tên sách, tác giả hoặc mã',
    {
      query: s.bookQuery,
      result: s.object({ data: s.catalog, meta: s.meta }),
    },
    async ({ db, query }) => {
      const [result, genres, imprints] = await Promise.all([
        books(db, query),
        names(db, 'genres'),
        publishers(db),
      ]);
      return { data: { books: result.data, genres, publishers: imprints }, meta: result.meta };
    },
  );
  route(
    'GET',
    '/catalog/:id',
    'public',
    home,
    'catalogDetail',
    'Chi tiết đầu sách và số cuốn có thể mượn',
    { params: s.params, result: s.envelope(s.book) },
    async ({ db, params }) => ({ data: await bookById(db, params.id) }),
  );
  route(
    'GET',
    '/books',
    'staff',
    tag,
    'listBooks',
    'Lọc đầu sách',
    { query: s.bookQuery, result: s.list(s.book) },
    ({ db, query }) => books(db, query),
  );
  route(
    'GET',
    '/books/:id',
    'staff',
    tag,
    'getBook',
    'Xem đầu sách',
    { params: s.params, result: s.envelope(s.book) },
    async ({ db, params }) => ({ data: await bookById(db, params.id) }),
  );
  route(
    'POST',
    '/books',
    'staff',
    tag,
    'createBook',
    'Thêm đầu sách và tạo nhà xuất bản nếu cần',
    { body: s.bookInput, result: s.envelope(s.book), status: 201 },
    async ({ db, body }) => ({ data: await saveBook(db, body, true) }),
  );
  route(
    'PATCH',
    '/books/:id',
    'staff',
    tag,
    'updateBook',
    'Cập nhật đầu sách, thay trọn danh sách thể loại nếu gửi genreIds',
    { params: s.params, body: s.partial(s.object(s.bookFields)), result: s.envelope(s.book) },
    async ({ db, body, params }) => ({
      data: await saveBook(db, { ...(await bookById(db, params.id)), ...body }, false),
    }),
  );
  route(
    'DELETE',
    '/books/:id',
    'staff',
    tag,
    'deleteBook',
    'Xóa đầu sách chưa có cuốn',
    removed,
    async ({ db, params }) => {
      await db.sach.delete({ where: { maSach: params.id } });
      return null;
    },
  );
  route(
    'GET',
    '/publishers',
    'staff',
    tag,
    'listPublishers',
    'Gợi ý nhà xuất bản',
    { query: s.listQuery, result: s.list(s.publisher) },
    async ({ db, query }) =>
      page(
        (await publishers(db)).filter((n) => matches(query.q, n.id, n.name)),
        query,
      ),
  );
  const params = s.object({ id: s.publisherKey });
  const view = (row: { maNxb: number; tenNxb: string }) => ({
    data: { id: publisherId(row.maNxb), name: row.tenNxb },
  });
  route(
    'POST',
    '/publishers',
    'staff',
    tag,
    'createPublisher',
    'Thêm NXB',
    { body: s.nameEdit, status: 201, result: s.envelope(s.publisher) },
    async ({ db, body }) =>
      view(await db.nhaXuatBan.create({ data: { tenNxb: checkLength(body.name, 50) } })),
  );
  route(
    'GET',
    '/publishers/:id',
    'staff',
    tag,
    'getPublisher',
    'Xem NXB',
    { params, result: s.envelope(s.publisher) },
    async ({ db, params }) =>
      view(found(await db.nhaXuatBan.findUnique({ where: { maNxb: publisherNumber(params.id) } }))),
  );
  route(
    'PATCH',
    '/publishers/:id',
    'staff',
    tag,
    'updatePublisher',
    'Sửa NXB',
    { params, body: s.nameEdit, result: s.envelope(s.publisher) },
    async ({ db, params, body }) =>
      view(
        await db.nhaXuatBan.update({
          where: { maNxb: publisherNumber(params.id) },
          data: { tenNxb: checkLength(body.name, 50) },
        }),
      ),
  );
  route(
    'DELETE',
    '/publishers/:id',
    'staff',
    tag,
    'deletePublisher',
    'Xóa NXB chưa tham chiếu',
    { ...removed, params },
    async ({ db, params }) => {
      await db.nhaXuatBan.delete({ where: { maNxb: publisherNumber(params.id) } });
      return null;
    },
  );
  for (const [kind, label, suffix] of [
    ['authors', 'tác giả', 'Author'],
    ['genres', 'thể loại', 'Genre'],
  ] as const) {
    const path = '/' + kind;
    route(
      'GET',
      path,
      'staff',
      tag,
      'list' + suffix + 's',
      'Tìm ' + label,
      { query: s.listQuery, result: s.list(s.named) },
      async ({ db, query }) =>
        page(
          (await names(db, kind)).filter((n) => matches(query.q, n.id, n.name)),
          query,
        ),
    );
    route(
      'GET',
      path + '/:id',
      'staff',
      tag,
      'get' + suffix,
      'Xem ' + label,
      { params: s.params, result: s.envelope(s.named) },
      async ({ db, params }) => ({
        data: found((await names(db, kind)).find((n) => n.id === params.id)),
      }),
    );
    const save = async (db: Db, id: string, value: string, create: boolean) => {
      const name = checkLength(value, 50);
      if (kind === 'authors') {
        if (create) await db.tacGia.create({ data: { maTacGia: id, tenTacGia: name } });
        else await db.tacGia.update({ where: { maTacGia: id }, data: { tenTacGia: name } });
      } else {
        if (create) await db.theLoai.create({ data: { maTheLoai: id, tenTheLoai: name } });
        else await db.theLoai.update({ where: { maTheLoai: id }, data: { tenTheLoai: name } });
      }
      return { data: { id, name } };
    };
    route(
      'POST',
      path,
      'staff',
      tag,
      'create' + suffix,
      'Thêm ' + label,
      { body: s.named, result: s.envelope(s.named), status: 201 },
      ({ db, body }) => save(db, body.id, body.name, true),
    );
    route(
      'PATCH',
      path + '/:id',
      'staff',
      tag,
      'update' + suffix,
      'Sửa ' + label,
      { params: s.params, body: s.nameEdit, result: s.envelope(s.named) },
      ({ db, body, params }) => save(db, params.id, body.name, false),
    );
    route(
      'DELETE',
      path + '/:id',
      'staff',
      tag,
      'delete' + suffix,
      'Xóa ' + label + ' chưa được tham chiếu',
      removed,
      async ({ db, params }) => {
        if (kind === 'authors') await db.tacGia.delete({ where: { maTacGia: params.id } });
        else await db.theLoai.delete({ where: { maTheLoai: params.id } });
        return null;
      },
    );
  }
  route(
    'GET',
    '/copies',
    'staff',
    tag,
    'listCopies',
    'Tra cứu cuốn theo mã, đầu sách, tình trạng và khả năng mượn',
    { query: s.copyQuery, result: s.list(s.copy) },
    async ({ db, query }) => page(await copies(db, query), query),
  );
  route(
    'GET',
    '/copies/:id',
    'staff',
    tag,
    'getCopy',
    'Xem cuốn sách',
    { params: s.params, result: s.envelope(s.copy) },
    async ({ db, params }) => ({ data: await copyById(db, params.id) }),
  );
  route(
    'POST',
    '/copies',
    'staff',
    tag,
    'createCopy',
    'Nhập cuốn sách',
    { body: s.copyInput, result: s.envelope(s.copy), status: 201 },
    async ({ db, body }) => {
      await db.cuonSach.create({
        data: { maCuon: body.id, maSach: body.bookId, tinhTrang: body.condition },
      });
      return { data: await copyById(db, body.id) };
    },
  );
  route(
    'PATCH',
    '/copies/:id',
    'staff',
    tag,
    'updateCopy',
    'Đổi tình trạng hoặc đầu sách của cuốn chưa có lịch sử',
    { params: s.params, body: s.partial(s.object(s.copyFields)), result: s.envelope(s.copy) },
    async ({ db, body, params }) => {
      const where = { maCuon: params.id };
      await db.$transaction(
        async (tx) => {
          const old = found(
            await tx.cuonSach.findUnique({
              where,
              include: { _count: { select: { chiTietPhieuMuon: true } } },
            }),
          );
          if (body.bookId && body.bookId !== old.maSach && old._count.chiTietPhieuMuon)
            conflict('Cuốn đã có lịch sử mượn.');
          await tx.cuonSach.update({
            where,
            data: { maSach: body.bookId ?? old.maSach, tinhTrang: body.condition ?? old.tinhTrang },
          });
        },
        { isolationLevel: 'Serializable' },
      );
      return { data: await copyById(db, params.id) };
    },
  );
  route(
    'DELETE',
    '/copies/:id',
    'staff',
    tag,
    'deleteCopy',
    'Xóa cuốn chưa có lịch sử',
    removed,
    async ({ db, params }) => {
      await db.cuonSach.delete({ where: { maCuon: params.id } });
      return null;
    },
  );
}
