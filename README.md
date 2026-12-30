# Node.js Backend Boilerplate

Backend quản lý thư viện dùng **Node.js 24, TypeScript, Fastify 5, Prisma 7 và Microsoft SQL Server 2022**. Prisma ánh xạ 9 bảng của `QLTHUVIEN` và 2 bảng `users`, `tasks` cho API mẫu. API nghiệp vụ thư viện chưa được triển khai.

Phù hợp backend web/mobile dùng database quan hệ và triển khai container. Các phần đăng nhập, MFA, reset password do OIDC Identity Provider của dự án đảm nhiệm; API này xác minh access token và thực thi quyền dữ liệu.

## Chạy local

Dùng Node **24.22.1** và npm 10+. Nếu có nvm, chạy `nvm install && nvm use`. Cài dependencies và tạo cấu hình nếu chưa có.

```sh
npm ci
test -f .env || cp .env.example .env
npm run db:generate
```

### Tạo database mới với Docker

Docker Compose chạy SQL Server 2022 Developer trên `localhost:1433`, lưu dữ liệu vào volume `sqlserver-data`. Trên Apple Silicon, Docker Desktop cần chạy được image `linux/amd64`. Mật khẩu trong `.env.example` chỉ dành cho máy local. Nếu đổi trước lần đầu chạy Docker, sửa cả `MSSQL_SA_PASSWORD` và mật khẩu trong `DATABASE_URL`.

```sh
docker compose up -d --wait db
npm run db:migrate:deploy
npm run db:seed
```

Prisma tạo `QLTHUVIEN` nếu tài khoản có quyền tạo database. Migration đầu giữ khóa và các ràng buộc CHECK của `01_tao_bang.sql`. Migration thứ hai tạo hai bảng cho API mẫu. Seed nạp 129 dòng từ `02_du_lieu_mau.sql` khi cả 9 bảng thư viện đều trống và tạo user cùng task demo. Các bản SQL trong repo đã bỏ `USE` và `GO` để chỉ tác động đến database được cấu hình. Hai file gốc không cần chạy thêm.

### Kết nối SQL Server có sẵn

Đặt `DATABASE_URL` trong `.env` theo máy chủ thực tế. Ví dụ với chứng chỉ tự ký ở môi trường local

```dotenv
DATABASE_URL="sqlserver://localhost:1433;database=QLTHUVIEN;user=your_login;password=your_password;encrypt=true;trustServerCertificate=true"
```

API dùng SQL login và schema `dbo`. Với mật khẩu có dấu chấm phẩy, dùng `password={p;ass}`. Production yêu cầu mã hóa, xác minh chứng chỉ và tài khoản ứng dụng có quyền giới hạn.

- **Đã chạy `01_tao_bang.sql`** và có đủ 9 bảng đúng cấu trúc, chưa dùng Prisma Migrate trên DB này. Sao lưu, kiểm tra đúng database rồi chạy hai lệnh dưới đây. Lệnh đầu chỉ ghi nhận migration thư viện đã có, cần chạy một lần duy nhất.

  ```sh
  npm run db:baseline:library
  npm run db:migrate:deploy
  ```

- **Database trống hoặc đã quản lý bằng các migration này**. Chỉ chạy `npm run db:migrate:deploy`.
- **Đã chạy `02_du_lieu_mau.sql`**. Có thể bỏ qua seed. Nếu muốn thêm dữ liệu demo cho API, chạy `npm run db:seed` ở development. Seed giữ nguyên các bảng thư viện đã có dữ liệu.

Prisma dùng tên TypeScript như `db.client.sach.findMany({ include: { tacGia: true, theLoai: true } })`. Tên bảng và cột gốc trong SQL Server vẫn là `SACH`, `MASACH`, `TENSACH`...

### Khởi động API

Mở terminal thứ hai tại thư mục dự án

```sh
npm run auth:dev
```

Terminal đầu:

```sh
npm run dev
```

Terminal thứ ba:

```sh
npm run --silent auth:token
```

Lệnh cuối in một bearer token cho `demo-user`, hết hạn sau một giờ. Copy token vào ví dụ sau hoặc `examples/api.http`:

```sh
curl http://localhost:3000/health/ready

curl http://localhost:3000/api/v1/users/me \
  -H 'Authorization: Bearer REPLACE_WITH_TOKEN'

curl -i http://localhost:3000/api/v1/tasks \
  -H 'Authorization: Bearer REPLACE_WITH_TOKEN' \
  -H 'Content-Type: application/json' \
  -d '{"title":"Build a feature"}'
```

Issuer local chỉ cung cấp JWKS, tạo khóa ngẫu nhiên trong `.local/` và bind loopback. Chạy lại issuer sẽ thay khóa; restart API nếu cần bỏ cache JWKS ngay. `npm run auth:token -- another-user` giúp thử quyền giữa hai user. Không có bypass xác thực trong app.

## API có sẵn

| Method | Endpoint                                        | Hành vi                                             |
| ------ | ----------------------------------------------- | --------------------------------------------------- |
| GET    | `/api/v1/users/me`                              | Profile của identity đã xác minh                    |
| POST   | `/api/v1/tasks`                                 | Tạo task; `201` và `Location`                       |
| GET    | `/api/v1/tasks?limit=20&status=TODO&cursor=...` | Cursor pagination; tối đa 100                       |
| GET    | `/api/v1/tasks/{id}`                            | Chỉ đọc task thuộc người gọi                        |
| PATCH  | `/api/v1/tasks/{id}`                            | Cập nhật một phần với `expectedVersion`             |
| DELETE | `/api/v1/tasks/{id}`                            | Xóa; `204` không body                               |
| GET    | `/health/live`                                  | Liveness, không gọi database                        |
| GET    | `/health/ready`                                 | Readiness có deadline và DB probe                   |
| GET    | `/metrics`                                      | Prometheus text, yêu cầu bearer metrics token riêng |
| GET    | `/documentation/json`                           | OpenAPI khi bật docs; bị cấm trong production       |

Response đơn: `{"data": {...}}`. Response list thêm `page.nextCursor` và `page.hasNextPage`. Lỗi dùng RFC 9457 `application/problem+json`, có `code` và `requestId`. Task của người khác và task không tồn tại đều trả `404`.

```json
{ "expectedVersion": 1, "status": "DONE", "description": null }
```

PATCH trên tăng version lên 2. Gửi lại version 1 trả `409`; client cần đọc lại dữ liệu trước khi quyết định retry. `description: null` xóa mô tả; không gửi field thì giữ nguyên. Field dư, `ownerId`, `role`, chuỗi trắng và PATCH không có thay đổi đều bị từ chối.

`docs/openapi.json` là contract được export từ route schema. Chạy `npm run openapi:export` sau khi sửa route; `npm run openapi:check` kiểm tra file đã đồng bộ. Có thể import file này vào Postman/Insomnia. Swagger UI development chạy riêng, không thêm assets vào runtime API:

```sh
docker compose --profile docs up -d docs
```

Mở `http://localhost:8082`, chọn **Authorize** và dán access token để thử API. App cần chạy và bật `DOCS_ENABLED=true`; origin `http://localhost:8082` đã có trong `.env.example`. UI không lưu token sau refresh và không gửi contract tới validator bên ngoài. Profile này chỉ dùng local.

## Cấu trúc

| Đường dẫn                         | Trách nhiệm                                                   |
| --------------------------------- | ------------------------------------------------------------- |
| `src/app.ts`                      | App factory, plugin/route composition; không listen           |
| `src/server.ts`                   | Config, DB, listen, signal, shutdown                          |
| `src/config/env.ts`               | Validate env một lần, lỗi không in secret                     |
| `src/modules/{users,tasks}`       | Schema → route → service → repository contract/Prisma adapter |
| `src/platform/db`                 | Pool, Prisma lifecycle, transaction scope, map lỗi DB         |
| `src/platform/http`               | Validation, bearer auth, security, Problem Details            |
| `src/platform/observability`      | Metrics và giới hạn cardinality                               |
| `src/shared`                      | Principal, application errors, transaction contract           |
| `prisma/migrations`               | SQL có version; constraints và index đã mô tả                 |
| `tests/unit`, `tests/contract`    | Không cần database hoặc Docker                                |
| `tests/integration`               | SQL Server thật, migration/rollback/race/ownership            |
| `tests/smoke`, `scripts/smoke.ts` | Image thật qua TCP và SIGTERM drain                           |

## Kiểm tra

```sh
npm run check
npm run db:validate
npm run openapi:check
npm run test:integration
npm run test:smoke
```

`check` gồm format, ESLint, typecheck, unit/HTTP, contract và build. Integration tự tạo/xóa SQL Server container tạm; không dùng SQLite hay tự bỏ qua khi Docker thiếu. Smoke build runtime/migration image, chạy issuer test và DB riêng, rồi kiểm tra protected API và request đang xử lý khi SIGTERM.

Có thể dùng DB test riêng thay Docker bằng `TEST_DATABASE_URL`; tên DB phải kết thúc `_test` và phải đặt `ALLOW_TEST_DATABASE_RESET=true`. **Bộ test xóa dữ liệu users và tasks, chạy migration và nạp dữ liệu mẫu trong DB này.** Không dùng database có dữ liệu cần giữ.

Load smoke chạy 100 request, concurrency 5. Đặt `LOAD_BASE_URL`, `LOAD_TOKEN` cho môi trường test và quota lớn hơn workload rồi chạy `npm run test:load`. Kết quả là số đo thô, không phải benchmark bảo đảm throughput.

## Migration và container

Khi **thay schema** ở development:

```sh
npm run db:migrate:create -- --name describe_change
# Review prisma/migrations/.../migration.sql
npm run db:migrate:dev
npm run db:generate
```

Quickstart dùng `migrate deploy` để áp dụng đúng các migration đã review. Development tạo migration mới bằng `migrate dev`; release chỉ chạy `migrate deploy`, không chạy `db push` và không seed production.

Khi dùng database do Compose quản lý, có thể chạy API trong container sau khi issuer host đã chạy. Profile này kết nối đến service `db` trong mạng Compose.

```sh
docker compose run --rm --build migrate
docker compose --profile api up -d --build api
```

Trên Linux, issuer host phải có thể được container truy cập qua host gateway; cách đơn giản cho development là chạy API trên host với `npm run dev`. Xem `docs/deployment.md` để triển khai với IdP thực tế.

```sh
docker build --target runtime -t backend-api:local .
docker build --target migration -t backend-api-migration:local .
```

Runtime image chạy user `node`, JavaScript trong `dist`, không có Prisma CLI, seed, `.env` hoặc development issuer. Migration image là release job riêng, dùng CLI đã lock.

Reset local chỉ khi chấp nhận mất toàn bộ DB development: dừng app, chạy `docker compose down --volumes`, rồi làm lại quickstart. Không dùng lệnh này trên môi trường có dữ liệu cần giữ.

## Dùng làm nền dự án mới

1. Đổi tên package, service, OpenAPI title, CORS origins và URI Problem Details nếu có domain riêng.
2. Cấu hình issuer/audience/JWKS của IdP; app hỗ trợ access token ký **RS256**, bắt buộc `sub`, `iss`, `aud`, `exp`.
3. Giữ module Tasks làm ví dụ đến khi đã thêm module nghiệp vụ đầu tiên theo `docs/adding-a-module.md`.
4. Đặt secrets bằng cơ chế runtime; production yêu cầu HTTPS cho identity endpoints/CORS, tắt docs và dùng metrics token đủ dài nếu bật metrics.
5. Chạy toàn bộ CI trên Node đã pin, SQL Server/image thật và audit online trước release.

Rate limiter hiện dùng IP và memory mỗi process, có giới hạn số bucket. Khi tăng replicas, cấu hình quota tại gateway hoặc bổ sung shared store. Chưa bật tracing, multi-tenant, tài khoản/password nội bộ, Redis, queue, upload hoặc payment; đây là các extension cần thiết kế theo dự án.

Các quyết định, cấu hình vận hành và giới hạn kiểm chứng nằm trong `docs/adr/0001-foundation.md`, `docs/deployment.md`, `docs/dependencies.md`, `docs/verification.md`.
