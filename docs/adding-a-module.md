# Thêm module nghiệp vụ

Ví dụ thêm `projects`: bắt đầu bằng một đường đi create/list được test, sau đó bổ sung update/delete khi cần. Module Tasks là ví dụ đang chạy để đối chiếu, không dùng generic BaseRepository.

1. Viết acceptance criteria: ai được tạo, ai được xem/sửa/xóa, invariant DB, input giới hạn và expected responses. Nếu resource có owner, mọi operation phải nhận principal và scope bằng owner.
2. Thêm model trong `prisma/schema.prisma`, FK/unique/index theo query. Tạo migration với `npm run db:migrate:create -- --name add_projects`, review SQL trước khi apply. Custom CHECK constraints phải được giữ trong migration; schema Prisma không mô tả đầy đủ chúng.
3. Tạo `project.repository.ts`: application types và các operation cần cho use case. Không export Prisma input/model types hay HTTP status.
4. Viết test service trước. Service nhận repository và principal, không nhận Fastify request/reply. Gọi transaction runner khi nhiều bước cần commit cùng nhau.
5. Tạo `project.prisma-repository.ts`: select rõ cột, parameterized query, scope bằng `id + ownerId`. Cập nhật cạnh tranh dùng `expectedVersion` trong WHERE và increment nguyên tử. Không tự mở transaction bên trong repository.
6. Tạo `project.schema.ts` bằng TypeBox. Input `additionalProperties: false`; JSON body không coerce kiểu. Phân biệt `null` và bỏ field; PATCH phải có thay đổi. Output DTO không chứa field nội bộ. Reuse `errorResponses`, `envelope`, `Id`, `Timestamp`.
7. Tạo `project.routes.ts`: operationId ổn định, schema input/output theo status, security bearer. Route chỉ chuyển HTTP thành lời gọi service và map output. POST có Location; DELETE 204 không body.
8. Export public API trong `index.ts`. Module khác chỉ import qua index; thêm tên module vào rule ESLint cùng các module hiện có.
9. Wire repository tại `platform/db/unit-of-work.ts`, service tại `server.ts`, routes trong plugin `/api/v1` đã có auth ở `app.ts`. Nếu transaction cần module này, mở rộng scope contract và tạo repository từ **cùng** transaction client.
10. Test route/input errors, A không thấy/sửa/xóa B, field server-controlled, uniqueness, rollback và concurrent update bằng SQL Server thật. Export OpenAPI và kiểm tra ảnh hưởng client trước merge.

```ts
// Application contract: không biết Fastify hoặc Prisma.
interface ProjectRepository {
  findOwned(ownerId: string, id: string): Promise<Project | null>;
}

// Scope nằm trong query, không lấy resource bằng id rồi quên kiểm tra owner.
db.project.findFirst({ where: { id, ownerId }, select: publicFields });
```

Đối với admin action, định nghĩa policy riêng và thêm negative test; không bỏ ownership check bằng điều kiện role nằm rải rác. Profile user và quyền business cần mở rộng theo nhu cầu, không tin role/owner do client gửi.

Nếu business cần gọi email/payment/queue cùng thay đổi DB, không giữ transaction trong lúc gọi mạng. Thiết kế outbox, retry có giới hạn và consumer deduplication; API có tác vụ cần retry an toàn có thể cần idempotency key.
