# IE103 · Backend quản lý thư viện

API Fastify 5 dùng TypeScript, Prisma 7 và SQL Server 2022. Thư viện có 10 bảng nghiệp vụ, hai vai trò STAFF và ADMIN. Guest chỉ tra cứu công khai. Giao diện chưa nối API.

- [Kế hoạch và phạm vi BE](docs/ie103/BACKEND_PLAN.md)
- [Database và cảnh báo migration](docs/ie103/DATABASE.md)
- [Quy tắc nghiệp vụ](docs/ie103/BUSINESS_RULES.md)
- [OpenAPI 3.0.3](docs/openapi.json) và [hướng dẫn tích hợp](docs/ie103/API_INTEGRATION.md)
- [Bàn giao FE](docs/ie103/FE_HANDOFF.md)
- [Kết quả kiểm thử](docs/ie103/TEST_REPORT.md)

## Dùng lại Docker Compose local

Môi trường `ie103-local` dùng [Compose](compose.yaml) và cấu hình riêng trong `.env`. Đã khởi tạo DB mới `QLTHUVIEN` trên volume `ie103-local_sqlserver-data`. Từ thư mục BE, bật OrbStack rồi chạy lệnh dưới để mở lại cả ba dịch vụ khi cần. Lệnh này không chạy lại migration hoặc seed.

```sh
docker compose -p ie103-local up -d --wait db api docs
docker compose -p ie103-local ps
```

- [Swagger UI](http://localhost:8082) dùng [OpenAPI local](http://localhost:3001/documentation/json). [Tra cứu công khai](http://localhost:3001/api/v1/catalog) không yêu cầu đăng nhập.
- Dùng `POST /api/v1/auth/login` với `admin` hoặc `nhanvien`. Mật khẩu tương ứng ở `LIBRARY_ADMIN_PASSWORD` và `LIBRARY_STAFF_PASSWORD` trong `.env` cục bộ. Chỉ dán giá trị `data.accessToken` vào Authorize của Swagger. Không chia sẻ file hoặc token.
- SQL Server lắng nghe tại `127.0.0.1,1433`, database `QLTHUVIEN`, tài khoản `sa`, mật khẩu ở `MSSQL_SA_PASSWORD`. Chỉ dùng cho thử nghiệm local, bật Trust Server Certificate khi dùng chứng chỉ tự ký của container.
- Giữ volume để lưu dữ liệu. Không dùng `down -v`. Sau khi thay đổi source BE, dùng `docker compose -p ie103-local up -d --build --wait api` để cập nhật image. Bản local này độc lập với DB có sẵn. Không chạy đồng thời `npm run dev` trên cổng API đang dùng.

## Cài đặt và kiểm tra

Dùng Node.js 24.22.1 theo `.node-version`, npm từ 10. Chạy từ thư mục gốc BE.

```sh
npm ci
npm run check
npm run db:validate
npm run openapi:check
```

Các lệnh trên không cần kết nối database. `npm run test:integration` cần Docker và tự tạo SQL Server tạm, áp dụng migration, nạp dữ liệu kiểm thử rồi dọn container. Không cấu hình `TEST_DATABASE_URL`. `npm run test:smoke` kiểm tra image và dừng tiến trình khi đang xử lý request trong một dự án Compose tạm.

## Chạy với SQL Server riêng

**Migration 202612300003_ie103 sẽ xóa bốn bảng nếu áp dụng. Không chạy migration hoặc seed trên DB đang dùng khi chưa có phê duyệt riêng.**

1. Tạo file `.env` cục bộ từ `.env.example` nếu chưa có. Dùng thông tin đăng nhập riêng và xác minh máy chủ, cổng, tên DB trong `DATABASE_URL`. Không đưa file này vào Git.
2. Đặt `CORS_ALLOWED_ORIGINS` đúng origin FE, gồm giao thức và cổng. Nếu bỏ cấu hình OIDC mẫu thì bỏ cả ba biến `AUTH_ISSUER`, `AUTH_AUDIENCE`, `AUTH_JWKS_URL`. Thư viện tự ký JWT trong tiến trình.
3. Chỉ với **DB phát triển mới, trống, đã được cho phép**, dùng `npm run db:migrate:deploy`. Nếu được phép nạp mẫu, đặt `LIBRARY_ADMIN_PASSWORD` và `LIBRARY_STAFF_PASSWORD` riêng, dài 8–128 ký tự rồi chạy `npm run db:seed`. Hai tên đăng nhập mẫu là `admin` và `nhanvien`. Seed không đặt lại mật khẩu đã cấp.
4. Chạy `npm run dev`. Kiểm tra `GET /health/live` và `GET /health/ready`. Khi bật `DOCS_ENABLED` ở môi trường phát triển, đọc `GET /documentation/json`. Dùng `npm run build` và `npm start` khi môi trường chạy đã cung cấp cấu hình.

`src/modules/library` chứa nghiệp vụ và route. `src/platform` cung cấp kết nối DB, HTTP và quan sát hệ thống. Các module mẫu Users/Tasks còn dùng trong kiểm thử bộ khung bằng bộ nhớ, không đăng ký trên server thư viện. Các tài liệu mẫu cũ trong `docs/` không định nghĩa API IE103.
