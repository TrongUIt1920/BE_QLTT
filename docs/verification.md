# Kiểm chứng SQL Server cho QLTHUVIEN

Ngày 29/12/2026, chạy trên macOS Apple Silicon với Node 24.22.1, Prisma 7.8.0 và SQL Server 2022 Developer trong Docker Desktop.

## Kiểm tra trên database tạm

| Kiểm tra                                                                | Kết quả                                                                                                                                         |
| ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run db:validate` và `npm run db:generate`                          | Prisma chấp nhận 11 model và sinh client SQL Server                                                                                             |
| `npm run check`                                                         | Format, lint, TypeScript, 59 test unit/HTTP, 2 test contract và build                                                                           |
| `npm run openapi:check`                                                 | API mẫu giữ nguyên hợp đồng OpenAPI                                                                                                             |
| `npm run test:integration`                                              | 10 test trên SQL Server, gồm triển khai migration từ đầu, kiểm tra schema, seed hai lần, Unicode, phân quyền, phân trang, đồng thời và rollback |
| `npm run test:smoke`                                                    | Build image, chạy migration, kiểm tra health, xác thực, tạo task, gửi SIGTERM khi PATCH bị khóa, thả khóa và xác nhận HTTP 200 cùng exit code 0 |
| `docker compose --profile api --profile tools --profile docs config -q` | Các profile dùng cấu hình local hợp lệ                                                                                                          |

## Đối chiếu với hai file của nhóm

1. Chạy `01_tao_bang.sql` và `02_du_lieu_mau.sql` trên database tạm. Dùng `prisma db pull` để lấy quan hệ và kiểu dữ liệu của 9 bảng thư viện.
2. Với bản sao đã có 9 bảng, chạy `npm run db:baseline:library`, `npm run db:migrate:deploy` và `npm run db:seed`. Chỉ migration API tạo bảng mới.
3. Với database trống, chạy cả hai migration và seed. Đối chiếu bằng `EXCEPT` theo hai chiều trên từng bảng thư viện. Cả 129 dòng khớp bản chạy script của nhóm.
4. `prisma migrate diff` giữa database và schema không phát sinh thay đổi. Các ràng buộc CHECK được giữ trong SQL migration và cần được xem lại khi thay đổi bảng.

Các lần kiểm thử chỉ sử dụng database tạm. Không chuyển dữ liệu từ hệ quản trị cũ. Chưa xác minh môi trường production, CI từ xa, kiểm thử tải hay các endpoint nghiệp vụ thư viện.
