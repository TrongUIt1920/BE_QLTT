# Phạm vi BE IE103

Mục tiêu là phục vụ SCR01–SCR08 theo ERD đã chốt. Một tiến trình Fastify xử lý HTTP và phiên. Prisma truy cập SQL Server. SQL xử lý tranh chấp mượn trả, ràng buộc và tổng hợp báo cáo. FE giữ dữ liệu mẫu đến phiên tích hợp riêng.

| Hạng mục     | Kết quả trong repo                                       | Kiểm tra                                                 |
| ------------ | -------------------------------------------------------- | -------------------------------------------------------- |
| BE-01, BE-02 | Sửa schema TypeBox, OpenAPI, Prisma và migration 10 bảng | Typecheck, build, truy vấn sys.objects trên DB tạm       |
| BE-03        | JWT, Guest, STAFF, ADMIN                                 | Đăng nhập, đăng xuất, đổi quyền, thu hồi phiên           |
| BE-04        | Tra cứu và quản lý năm danh mục                          | Lọc NXB, nhiều thể loại, xóa có tham chiếu               |
| BE-05, BE-06 | Hồ sơ, lịch sử, lập phiếu và trả                         | Ngày biên, transaction, hai yêu cầu cùng cuốn            |
| BE-07        | RP01–RP05, tổng hợp, CSV                                 | Kỳ một ngày, Top N, phân trang, quyền xuất               |
| BE-08, BE-09 | Nhân viên, tài khoản, nhập và xuất độc giả               | Đổi mật khẩu, lỗi từng dòng, không nhập một phần         |
| BE-10        | Sao lưu, kiểm tra, restore sang DB mới                   | Từ chối đường dẫn ngoài, đối chiếu 10 bảng               |
| BE-11, BE-12 | Kiểm thử và bàn giao                                     | [Kết quả](TEST_REPORT.md), [hướng dẫn FE](FE_HANDOFF.md) |

Chưa triển khai lên môi trường đang dùng. Để chuyển sang dữ liệu thật cần duyệt kế hoạch lưu trữ bốn bảng bị loại, môi trường SQL, quyền backup và thời điểm áp dụng migration. Kiểm thử bằng DB trống không thay thế diễn tập nâng cấp bản sao DB hiện tại.
