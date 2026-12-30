# ERD và migration SQL Server

[Schema Prisma](../../prisma/schema.prisma) là mô hình đích. [Migration IE103](../../prisma/migrations/202612300003_ie103/migration.sql) nối tiếp bốn migration cũ. Prisma lưu lịch sử riêng trong `_prisma_migrations`, ngoài 10 bảng ứng dụng.

| Bảng         | PK            | Quan hệ                                                       |
| ------------ | ------------- | ------------------------------------------------------------- |
| THELOAI      | MATL          | Qua SACH_THELOAI                                              |
| TACGIA       | MATG          | Một tác giả có nhiều đầu sách                                 |
| NXB          | MANXB         | Số tự tăng, API định dạng NXB001                              |
| SACH         | MASACH        | MATG, MANXB                                                   |
| SACH_THELOAI | MASACH + MATL | Hai khóa ngoại, mỗi sách ít nhất một thể loại khi lưu qua API |
| CUONSACH     | MACUON        | MASACH, tình trạng vật lý độc lập với việc mượn               |
| DOCGIA       | MADG          | Hồ sơ tại quầy                                                |
| NHANVIEN     | MANV          | TENDANGNHAP duy nhất, MATKHAU băm scrypt, ROLE                |
| PHIEUMUON    | MAPM          | MADG, MANV                                                    |
| CTPHIEUMUON  | MAPM + MACUON | Hai khóa ngoại, NGTRA nullable theo cuốn                      |

## Trước khi áp dụng trên DB có dữ liệu

Migration xóa `tasks`, `users`, `staff_sessions`, `LICHTRUC` cùng dữ liệu bên trong, chuyển giá trị vai trò NHANVIEN sang STAFF, cập nhật CHECK ngày hẹn và sửa SearchBooks, OverdueBooks. Không có thao tác tự sao chép bốn bảng sang nơi khác. Không chỉnh lịch sử migration cũ.

- Xác nhận đúng instance, DB, phiên bản migration và các phụ thuộc ngoài ứng dụng. Không áp dụng thẳng lên DB chín bảng chưa được đối chiếu lịch sử.
- Khi được cấp quyền, lưu bản sao đầy đủ và kiểm tra khôi phục trên hệ thống tách biệt. Lưu riêng dữ liệu cần giữ từ bốn bảng. Diễn tập nâng cấp trên bản sao trước khi xin duyệt triển khai.
- Đối chiếu bản ghi nghiệp vụ, kiểm tra tài khoản Admin đã có mật khẩu, 10 bảng và đối tượng SQL. Dừng nếu có sai lệch. Phục hồi dữ liệu cần phê duyệt riêng, không thể tái tạo dữ liệu đã xóa bằng cách tạo lại bảng trống.

## Đối tượng SQL

| Yêu cầu  | Đối tượng                                                                                 |
| -------- | ----------------------------------------------------------------------------------------- |
| SP01–05  | SearchBooks, RegisterReader, BorrowBooks, ReturnBooks, OverdueBooks                       |
| TR01–05  | tr_NoDoubleLoan, tr_GoodCopy, tr_ReturnDate, tr_RegistrationDate, tr_EmploymentDate       |
| FN01–03  | fn_Available, fn_Holding, fn_DaysLate                                                     |
| CUR01–02 | patrons cho RP03, books cho RP01 trong [reports.ts](../../src/modules/library/reports.ts) |

Hai cursor chạy trong batch báo cáo. Unique filtered index `UX_CTPM_open` giới hạn một chi tiết chưa trả trên mỗi mã cuốn.

## Sao lưu và khôi phục

Chức năng yêu cầu ADMIN và quyền SQL thích hợp trên DB, lịch sử backup trong msdb, thông tin tệp, kiểm tra và khôi phục vào DB mới. Tài khoản dịch vụ SQL Server cần quyền đọc/ghi thư mục mặc định. Kiểm thử chạy trên instance tạm có quyền quản trị. Cần xác minh riêng quyền tối thiểu tại môi trường đích.

Server tạo tên ngẫu nhiên, dùng COPY_ONLY, CHECKSUM và RESTORE VERIFYONLY. Danh sách chỉ lấy file còn tồn tại của đúng DB và họ bản sao lưu trong thư mục backup mặc định. Khi restore, server kiểm tra GUID, chuyển các file dữ liệu và log sang tên mới, không dùng REPLACE. Chỉ hỗ trợ file dữ liệu và log thông thường. DB thử nghiệm mới vẫn tồn tại sau restore trên máy chủ thông thường. Mỗi lần khôi phục cần thêm dung lượng. Việc dọn DB cần phê duyệt riêng.

So sánh số dòng của từng bảng với DB nguồn tại lúc kiểm tra. Nếu có giao dịch sau sao lưu thì số dòng có thể khác. Số dòng bằng nhau không chứng minh mọi giá trị đều giống nhau.
