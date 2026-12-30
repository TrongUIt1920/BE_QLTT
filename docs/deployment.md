# Deploy và vận hành

## Runtime contract

App listen `HOST:PORT`, log JSON ra stdout, production chạy `node dist/server.js` bằng user không phải root. TLS kết thúc tại ingress. Cấu hình `TRUST_PROXY` bằng IP/CIDR của proxy thực tế, không đặt `true`, wildcard hoặc một dải bao trùm Internet. App tạo requestId riêng và trả `x-request-id`; không tin header client.

`NODE_ENV`, `PORT`, `LOG_LEVEL`, `DATABASE_URL`, `AUTH_ISSUER`, `AUTH_AUDIENCE`, `AUTH_JWKS_URL`, `CORS_ALLOWED_ORIGINS` bắt buộc. Các giới hạn và default nằm trong `.env.example`. Secret không đi vào Docker build args hoặc source; inject ở runtime. Production yêu cầu HTTPS cho issuer/JWKS/origins và `DOCS_ENABLED=false`. Nếu bật metrics phải cung cấp `METRICS_TOKEN` ngẫu nhiên ít nhất 32 ký tự và giới hạn truy cập management route tại ingress.

Dùng SQL login, schema `dbo` và cấu hình kết nối `sqlserver://host:1433;database=QLTHUVIEN;user=...;password=...;encrypt=true;trustServerCertificate=false`. Production yêu cầu chứng chỉ hợp lệ. Image SQL Server Developer và tài khoản `sa` của Compose dành cho development. Với DB đã có bảng thư viện, xem hướng dẫn baseline trong README trước khi deploy lần đầu.

Startup probe DB trước listen; app factory không listen. JWKS được tải lazy khi xác thực token đầu tiên, vì vậy cần smoke protected endpoint sau deploy để kiểm tra IdP và network egress. Issuer/audience phải dành cho **access token của API**, không dùng ID token của frontend.

## Release

1. CI chạy trên Node đã pin: npm ci, check, Prisma validate, contract sync, SQL Server integration, image smoke, audit/secret/image scans. CI chưa chạy ở remote trong phiên tạo code.
2. Build runtime và migration image từ cùng revision. Tag bằng commit/image digest; promote cùng artifact qua môi trường. Pin base image và CI actions bằng digest/commit theo policy team nếu cần immutable supply chain.
3. Backup/khôi phục được kiểm chứng trước migration có rủi ro. Một release job chạy migration image với DB principal có DDL; app principal chỉ có quyền DML cần thiết. Đặt migration job trong private network, không public DB port.
4. `prisma migrate deploy` áp dụng migration đã review; không generate client, seed hoặc tự tải CLI latest. Runtime image đã chứa generated client được compile trong dist.
5. Rollout app, kiểm tra readiness, gọi `/users/me` và CRUD bằng identity test. Tăng traffic sau khi error/latency ổn.

Schema thay đổi theo expand → backfill → contract khi nhiều revision cùng chạy. Prisma schema không đại diện đầy đủ custom SQL constraints: cần review migration và kiểm tra drift phù hợp môi trường. Không sửa migration đã áp dụng.

Rollback image không rollback dữ liệu. Migration thất bại cần xác minh trạng thái DB, restore đã kiểm chứng hoặc forward-fix có review; không chạy tự động DDL ngược có thể mất dữ liệu.

## Ngân sách và giới hạn

| Thành phần      | Default                        | Ý nghĩa                                                  |
| --------------- | ------------------------------ | -------------------------------------------------------- |
| Body            | 1 MiB                          | JSON request; override có lý do                          |
| List            | 20, tối đa 100                 | Query limit có allowlist filter                          |
| Pool            | 10 connection/process          | Replicas × pool + jobs/admin phải nằm trong DB budget    |
| DB connect      | 3 giây                         | Thời gian mở connection                                  |
| Statement       | 5 giây                         | `requestTimeout` của driver `mssql`                      |
| Transaction     | maxWait 3 giây, timeout 5 giây | Không gọi upstream bên trong                             |
| HTTP request    | 10 giây                        | Thời gian nhận request, không phải deadline toàn handler |
| HTTP connection | 15 giây                        | Socket inactivity; không phải cancellation DB            |
| Health          | 1,5 giây                       | Deadline readiness; gộp probe còn pending                |
| Shutdown        | 20 giây                        | Phải nhỏ hơn grace platform, ví dụ 25–30 giây            |
| Rate            | 100/IP/phút/process            | Gateway/shared store cần thiết khi nhiều replicas        |

Không retry DB/outbound tự động trong core; retry mù có thể tạo tác dụng lặp. Conflict version phải đọc lại dữ liệu; conflict transaction chỉ retry khi use case đã chứng minh idempotent. Outbound tương lai phải có abort, giới hạn body, allowlist đích mạng và bounded retry có backoff/jitter.

## Quan sát và shutdown

Log có service/environment/requestId/method/route template/status/duration. Không log body, full URL/query hoặc credential; unknown error log tên và stack frames, không raw DB error message/cause. Không đặt identity, email, URL thực hoặc requestId vào metric labels.

Metrics: `http_requests_total`, `http_request_duration_seconds` histogram, `process_resident_memory_bytes`, `nodejs_eventloop_lag_seconds`, `db_pool_total/idle/waiting`. Metrics process-local reset khi restart. Event loop lag là mean từ khi process khởi tạo; chưa phải rolling-window percentile. Xem error rate/latency trên gateway/Prometheus để alert theo triệu chứng. Không có tracing được giả lập sẵn.

SIGTERM/SIGINT đánh dấu readiness false, đóng listener và drain request, disconnect Prisma để adapter đóng pool SQL Server. Deadline buộc process thoát lỗi nếu không hoàn tất. Fatal exception/rejection và pool error kết thúc process để supervisor khởi động lại. Không tiếp tục chạy sau fatal error.

`scripts/smoke.ts` giữ row lock thực, chờ PATCH vào trạng thái blocked tại SQL Server, gửi SIGTERM, thả lock và kiểm tra request hoàn thành + exit code 0. Đây là gate cần chạy trên Docker; unit test không thay thế được chứng cứ này.

## Troubleshooting

- `Invalid configuration: ...`: sửa các **tên biến** được liệt kê; app không in giá trị secret.
- `Startup failed`: kiểm tra DB/network/credentials/migrations từ môi trường vận hành an toàn; không bật log request body để dò lỗi.
- 401: kiểm tra `iss`, `aud`, `exp`, `nbf`, RS256/kid và token có phải access token không. API không lấy key từ `jku`/`x5u` do token cung cấp.
- 503 auth: kiểm tra URL JWKS cố định, egress, TLS và keyset hợp lệ. Cooldown giữ backoff tối thiểu 30 giây; không request-loop.
- 409 update: đọc version mới rồi quyết định merge/retry tại client.
- 429: chờ Retry-After; điều chỉnh quota bằng số đo và không tin IP header từ client.
- Integration lỗi Docker: khởi động Docker Desktop/Engine; hoặc dùng DB test disposable theo README. Không đánh dấu test pass khi thiếu daemon.
- Container API không gọi issuer host: issuer local bind loopback nên Linux bridge có thể không tới được. Chạy API trên host cho development hoặc cung cấp IdP trong mạng container/private DNS.
