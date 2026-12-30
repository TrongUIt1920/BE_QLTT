# ADR 0001: Nền tảng REST API có thể tái sử dụng

Ngày: 22/10/2026. Trạng thái: implemented, còn các gate môi trường được ghi trong verification.

## Bối cảnh và quyết định

Team nhỏ/vừa cần backend quan hệ, deploy container và mở rộng theo module. Chọn modular monolith với factory wiring; không dùng DI container, CQRS, event bus hoặc BaseRepository khi chưa có nhu cầu.

Chọn Node 24.22.1 LTS theo bản vá security 21/10/2026; TypeScript strict/ESM/NodeNext, build bằng tsc. Fastify 5 cung cấp injection và schema lifecycle. Prisma 7 là ORM duy nhất; generated client dùng output rõ ràng, adapter `@prisma/adapter-mssql`, CLI/client/adapter cùng 7.8.0. Từ ngày 29/12/2026, dùng SQL Server 2022 để tương thích với hai script của nhóm quản lý thư viện. Tách migration của 9 bảng thư viện để có thể ghi nhận một database đã chạy script tạo bảng trước khi triển khai bảng API.

Authentication là bearer access token từ IdP, RS256. `fast-jwt` thực hiện chữ ký và registered claims; adapter tải public JWKS chỉ từ URL cấu hình, giới hạn 64 KiB/20 keys, 3 giây, cache 5 phút, refresh cooldown 30 giây và gộp concurrent fetch. Unknown key có thể bị từ chối trong cooldown sau rotation: client/provider cần chính sách retry phù hợp. Không dùng email làm identity key; unique `(issuer, subject)` map sang UUID user nội bộ. Hai cột dùng collation nhị phân để phân biệt hoa thường. Khóa có tối đa 850 đơn vị UTF-16, chia 340 cho issuer và 510 cho subject. JWT từ chối `sub` kết thúc bằng dấu cách để tránh việc SQL Server so sánh như cùng một định danh.

Business service không biết HTTP hay generated Prisma models. Repository contract dùng application types; adapter thực thi query và map lỗi DB. Scope ownership ở repository, principal truyền explicit. Transaction runner tạo các repository dùng cùng client transaction. Cursor keyset giảm lỗi pagination khi cursor row bị xóa, có thứ tự `createdAt DESC, id DESC`, ràng buộc owner/filter. Cursor là dữ liệu public có validation, không phải credential.

## Điều chỉnh triển khai so với plan

- TypeBox type provider được khai báo trực tiếp bằng interface Fastify (6 dòng), tránh một dependency chỉ để suy luận cùng schema.
- JSON body dùng Ajv riêng với `coerceTypes: false`; query dùng Ajv coerce số. Cách này giữ đúng semantics của `null`, integer và strict input.
- Integration tạo SQL Server container tạm bằng Docker CLI thay Testcontainers. Vẫn dùng DB engine thật, cổng ngẫu nhiên, cleanup và lỗi rõ khi thiếu Docker; không fallback SQLite.
- OpenAPI được export và phục vụ dạng JSON. Swagger UI 5.33.1 chạy ở Compose profile `docs`, bind loopback và không bundle vào API; tắt external validator và persistence của credential. Container UI chưa được chạy trong môi trường tạo code.
- Metrics và IP rate limit dùng implementation nhỏ trong core, không cần Prometheus client/Redis. Có histogram, process memory, lag, pool gauges; giới hạn route/method labels và bộ nhớ bucket. Shared quotas/tracing là extension.
- Package pin/lock dựa trên các stable artifacts khả dụng trong môi trường offline. Đây không phải tuyên bố mọi package là patch mới nhất; CI audit online và dependency update phải pass trước release.

## Hệ quả

Runtime tối giản và dễ lần theo luồng. Developer cần tuân thủ conventions khi thêm module; ESLint enforce ranh giới. IdP là thành phần bên ngoài, không có endpoint login/password ở app. Chạy integration/image smoke cần Docker; chạy app cần SQL Server. Chưa có xác nhận independent developer review hoặc vận hành production.

Nguồn: [Node security release](https://nodejs.org/en/blog/vulnerability/october-2026-security-releases), [Fastify validation](https://fastify.dev/docs/latest/Reference/Validation-and-Serialization/), [type providers](https://fastify.dev/docs/latest/Reference/Type-Providers/), [Prisma 7 upgrade](https://www.prisma.io/docs/guides/upgrade-prisma-orm/v7), [fast-jwt](https://github.com/nearform/fast-jwt), [Prisma SQL Server](https://www.prisma.io/docs/orm/v7/core-concepts/supported-databases/sql-server).
