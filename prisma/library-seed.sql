-- Development fixtures from 02_du_lieu_mau.sql. Keep existing library data intact.
IF NOT EXISTS (
    SELECT 1 FROM [dbo].THELOAI
    UNION ALL
    SELECT 1 FROM [dbo].TACGIA
    UNION ALL
    SELECT 1 FROM [dbo].SACH
    UNION ALL
    SELECT 1 FROM [dbo].CUONSACH
    UNION ALL
    SELECT 1 FROM [dbo].DOCGIA
    UNION ALL
    SELECT 1 FROM [dbo].NHANVIEN
    UNION ALL
    SELECT 1 FROM [dbo].LICHTRUC
    UNION ALL
    SELECT 1 FROM [dbo].PHIEUMUON
    UNION ALL
    SELECT 1 FROM [dbo].CTPHIEUMUON
)
BEGIN
-- TL08, TL09, TL10 chưa có sách
INSERT INTO [dbo].THELOAI (MATL, TENTL) VALUES
('TL01', N'Văn học Việt Nam'),
('TL02', N'Văn học nước ngoài'),
('TL03', N'Kỹ năng sống'),
('TL04', N'Lịch sử'),
('TL05', N'Công nghệ thông tin'),
('TL06', N'Thiếu nhi'),
('TL07', N'Trinh thám'),
('TL08', N'Kinh tế'),
('TL09', N'Khoa học tự nhiên'),
('TL10', N'Ngoại ngữ');

-- TG12 chưa có sách
INSERT INTO [dbo].TACGIA (MATG, TENTG) VALUES
('TG01', N'Nguyễn Nhật Ánh'),
('TG02', N'Nam Cao'),
('TG03', N'Vũ Trọng Phụng'),
('TG04', N'Tô Hoài'),
('TG05', N'Ngô Tất Tố'),
('TG06', N'Paulo Coelho'),
('TG07', N'Dale Carnegie'),
('TG08', N'Yuval Noah Harari'),
('TG09', N'Haruki Murakami'),
('TG10', N'Robert C. Martin'),
('TG11', N'Arthur Conan Doyle'),
('TG12', N'Thạch Lam');

DECLARE @books TABLE (MASACH CHAR(4), TENSACH NVARCHAR(100), MATL CHAR(4), MATG CHAR(4), NXB NVARCHAR(50), NAMXB INT, GIA DECIMAL(12,0));
INSERT INTO @books VALUES
('S001', N'Mắt biếc',                        'TL01', 'TG01', N'NXB Trẻ',               2019, 110000),
('S002', N'Cho tôi xin một vé đi tuổi thơ',  'TL06', 'TG01', N'NXB Trẻ',               2018,  80000),
('S003', N'Chí Phèo',                        'TL01', 'TG02', N'NXB Văn học',           2017,  65000),
('S004', N'Số đỏ',                           'TL01', 'TG03', N'NXB Văn học',           2018,  75000),
('S005', N'Dế Mèn phiêu lưu ký',             'TL06', 'TG04', N'NXB Kim Đồng',          2020,  60000),
('S006', N'Tắt đèn',                         'TL01', 'TG05', N'NXB Văn học',           2015,  55000),
('S007', N'Nhà giả kim',                     'TL02', 'TG06', N'NXB Hội Nhà văn',       2020,  79000),
('S008', N'Đắc nhân tâm',                    'TL03', 'TG07', N'NXB Tổng hợp TP.HCM',   2021,  86000),
('S009', N'Sapiens: Lược sử loài người',     'TL04', 'TG08', N'NXB Thế Giới',          2021, 209000),
('S010', N'Rừng Na Uy',                      'TL02', 'TG09', N'NXB Hội Nhà văn',       2019, 150000),
('S011', N'Clean Code',                      'TL05', 'TG10', N'Prentice Hall',         2008, 450000),
('S012', N'Sherlock Holmes toàn tập',        'TL07', 'TG11', N'NXB Văn học',           2018, 320000);

INSERT INTO dbo.NXB (TENNXB)
SELECT DISTINCT NXB FROM @books b WHERE NOT EXISTS (SELECT 1 FROM dbo.NXB WHERE TENNXB=b.NXB);
INSERT INTO dbo.SACH (MASACH, TENSACH, MATG, MANXB, NAMXB, GIA)
SELECT b.MASACH,b.TENSACH,b.MATG,n.MANXB,b.NAMXB,b.GIA FROM @books b JOIN dbo.NXB n ON n.TENNXB=b.NXB;
INSERT INTO dbo.SACH_THELOAI (MASACH,MATL) SELECT MASACH,MATL FROM @books;

-- S012 chưa nhập cuốn nào; C007 hư, C005 mất
INSERT INTO [dbo].CUONSACH (MACUON, MASACH, TINHTRANG) VALUES
('C001', 'S001', N'Tốt'),
('C002', 'S001', N'Tốt'),
('C003', 'S001', N'Tốt'),
('C004', 'S002', N'Tốt'),
('C005', 'S002', N'Mất'),
('C006', 'S003', N'Tốt'),
('C007', 'S003', N'Hư'),
('C008', 'S004', N'Tốt'),
('C009', 'S005', N'Tốt'),
('C010', 'S005', N'Tốt'),
('C011', 'S005', N'Tốt'),
('C012', 'S006', N'Tốt'),
('C013', 'S007', N'Tốt'),
('C014', 'S007', N'Tốt'),
('C015', 'S008', N'Tốt'),
('C016', 'S008', N'Tốt'),
('C017', 'S009', N'Tốt'),
('C018', 'S010', N'Tốt'),
('C019', 'S011', N'Tốt'),
('C020', 'S011', N'Tốt');

-- DG011, DG012 chưa mượn lần nào; DG012 chưa khai địa chỉ
INSERT INTO [dbo].DOCGIA (MADG, HOTEN, GIOITINH, NGSINH, DCHI, SODT, NGDK) VALUES
('DG001', N'Trần Minh Khoa',    N'Nam', '2004-03-12', N'Thủ Đức, TP.HCM',     '0900000001', '2025-09-10'),
('DG002', N'Lê Thu Hà',         N'Nữ',  '2003-07-25', N'Quận 1, TP.HCM',      '0900000002', '2025-10-02'),
('DG003', N'Nguyễn Văn Bình',   N'Nam', '1998-11-05', N'Dĩ An, Bình Dương',   '0900000003', '2025-11-15'),
('DG004', N'Võ Ngọc Mai',       N'Nữ',  '2005-01-30', N'Bình Thạnh, TP.HCM',  '0900000004', '2026-01-08'),
('DG005', N'Đỗ Quang Huy',      N'Nam', '2010-06-18', N'Gò Vấp, TP.HCM',      '0900000005', '2026-02-20'),
('DG006', N'Bùi Thanh Tâm',     N'Nữ',  '1995-09-09', N'Biên Hòa, Đồng Nai',  '0900000006', '2026-03-14'),
('DG007', N'Huỳnh Gia Bảo',     N'Nam', '2002-12-21', N'Quận 7, TP.HCM',      '0900000007', '2026-04-05'),
('DG008', N'Trương Mỹ Linh',    N'Nữ',  '2001-04-17', N'Thủ Đức, TP.HCM',     '0900000008', '2026-06-22'),
('DG009', N'Lý Hoàng Nam',      N'Nam', '1989-08-02', N'Tân Bình, TP.HCM',    '0900000009', '2026-08-30'),
('DG010', N'Phan Khánh Vy',     N'Nữ',  '2004-10-11', N'Quận 3, TP.HCM',      '0900000010', '2026-10-19'),
('DG011', N'Cao Đức Anh',       N'Nam', '2000-02-28', N'Phú Nhuận, TP.HCM',   '0900000011', '2026-11-25'),
('DG012', N'Mai Bảo Châu',      N'Nữ',  '2006-05-06', NULL,                   '0900000012', '2026-12-20');

INSERT INTO [dbo].NHANVIEN (MANV, HOTEN, GIOITINH, SODT, NGVL, TENDANGNHAP, [ROLE]) VALUES
('NV01', N'Nguyễn Thị Lan',     N'Nữ',  '0910000001', '2020-03-01', 'admin', 'ADMIN'),
('NV02', N'Trần Văn Hùng',      N'Nam', '0910000002', '2021-06-15', 'nhanvien', 'NHANVIEN'),
('NV03', N'Lê Hoàng Phúc',      N'Nam', '0910000003', '2022-01-10', 'nv03', 'NHANVIEN'),
('NV04', N'Đinh Thị Hoa',       N'Nữ',  '0910000004', '2022-09-05', 'nv04', 'NHANVIEN'),
('NV05', N'Vũ Quốc Việt',       N'Nam', '0910000005', '2023-02-20', 'nv05', 'NHANVIEN'),
('NV06', N'Tạ Kim Ngân',        N'Nữ',  '0910000006', '2023-08-01', 'nv06', 'NHANVIEN'),
('NV07', N'Hồ Tấn Tài',         N'Nam', '0910000007', '2024-04-12', 'nv07', 'NHANVIEN'),
('NV08', N'Dương Mỹ Duyên',     N'Nữ',  '0910000008', '2025-01-06', 'nv08', 'NHANVIEN'),
('NV09', N'Châu Minh Nhật',     N'Nam', '0910000009', '2025-10-13', 'nv09', 'NHANVIEN'),
('NV10', N'Lâm Tuyết Nhi',      N'Nữ',  '0910000010', '2026-12-01', 'nv10', 'NHANVIEN');

-- Có ca 2 người trực (sáng 21/12), có người trực 2 ca trong ngày (NV02 ngày 26/12)
INSERT INTO [dbo].LICHTRUC (MANV, NGTRUC, CA) VALUES
('NV01', '2026-12-21', N'Sáng'),
('NV03', '2026-12-21', N'Sáng'),
('NV04', '2026-12-21', N'Chiều'),
('NV05', '2026-12-21', N'Tối'),
('NV06', '2026-12-22', N'Sáng'),
('NV07', '2026-12-22', N'Chiều'),
('NV08', '2026-12-22', N'Tối'),
('NV09', '2026-12-23', N'Sáng'),
('NV10', '2026-12-23', N'Chiều'),
('NV01', '2026-12-24', N'Sáng'),
('NV03', '2026-12-24', N'Chiều'),
('NV04', '2026-12-25', N'Sáng'),
('NV05', '2026-12-25', N'Chiều'),
('NV02', '2026-12-26', N'Sáng'),
('NV02', '2026-12-26', N'Chiều'),
('NV06', '2026-12-26', N'Tối'),
('NV07', '2026-12-27', N'Sáng'),
('NV10', '2026-12-27', N'Chiều');

-- Thời hạn mượn: 14 ngày
INSERT INTO [dbo].PHIEUMUON (MAPM, MADG, MANV, NGMUON, NGHENTRA) VALUES
('PM001', 'DG001', 'NV01', '2026-09-05', '2026-09-19'),
('PM002', 'DG002', 'NV02', '2026-09-10', '2026-09-24'),
('PM003', 'DG003', 'NV01', '2026-09-21', '2026-10-05'),
('PM004', 'DG001', 'NV03', '2026-10-02', '2026-10-16'),
('PM005', 'DG004', 'NV02', '2026-10-08', '2026-10-22'),
('PM006', 'DG005', 'NV04', '2026-10-15', '2026-10-29'),
('PM007', 'DG006', 'NV03', '2026-10-26', '2026-11-09'),
('PM008', 'DG002', 'NV05', '2026-11-03', '2026-11-17'),
('PM009', 'DG007', 'NV01', '2026-11-10', '2026-11-24'),
('PM010', 'DG008', 'NV04', '2026-11-18', '2026-12-02'),
('PM011', 'DG003', 'NV02', '2026-11-27', '2026-12-11'),
('PM012', 'DG009', 'NV05', '2026-12-07', '2026-12-21'),
('PM013', 'DG001', 'NV01', '2026-12-16', '2026-12-30'),
('PM014', 'DG010', 'NV03', '2026-12-21', '2027-01-04'),
('PM015', 'DG006', 'NV02', '2026-12-26', '2027-01-09');

INSERT INTO [dbo].CTPHIEUMUON (MAPM, MACUON, NGTRA) VALUES
('PM001', 'C001', '2026-09-15'),  -- trả sớm
('PM001', 'C013', '2026-09-19'),  -- trả đúng ngày hẹn
('PM002', 'C015', '2026-09-30'),  -- trễ 6 ngày
('PM003', 'C006', '2026-10-01'),
('PM003', 'C008', '2026-10-12'),  -- cùng phiếu, trả khác ngày, trễ 7 ngày
('PM004', 'C017', '2026-10-14'),
('PM005', 'C019', '2026-10-20'),
('PM006', 'C009', '2026-10-29'),
('PM007', 'C018', '2026-11-25'),  -- trễ 16 ngày
('PM008', 'C001', '2026-11-15'),  -- cuốn C001 được mượn lần 2
('PM009', 'C012', NULL),          -- chưa trả, quá hạn
('PM010', 'C010', '2026-12-02'),
('PM011', 'C004', '2026-12-09'),
('PM011', 'C002', NULL),          -- phiếu mới trả một phần, cuốn này quá hạn
('PM012', 'C013', NULL),          -- chưa trả, quá hạn
('PM013', 'C017', NULL),          -- chưa trả, còn hạn
('PM014', 'C015', '2026-12-24'),
('PM014', 'C019', NULL),          -- C019 và C020 đang được mượn: S011 hết sách
('PM014', 'C020', NULL),
('PM015', 'C009', NULL);          -- chưa trả, còn hạn
END;
