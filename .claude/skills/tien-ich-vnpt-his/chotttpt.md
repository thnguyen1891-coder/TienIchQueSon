# Chốt thủ thuật hàng loạt (`chotttpt.js` + `chotttpt_main.js`)

Trang HIS: `web_his/capnhatttpt` ("Cập nhật kết quả thủ thuật phẫu thuật"). Panel "Chốt thủ thuật hàng loạt".

## Giao diện (class trong DOM, dùng khi chạy thử)

| Phần tử | Class |
|---|---|
| Ngày / Khoa / Tải DS / Cấu hình | `.ct-day` `.ct-khoa` `.ct-load` `.ct-cfgbtn` (panel `.ct-cfg`) |
| Thanh nhóm người làm (tick = làm hôm nay, ô "từ giờ" cho bác sĩ, chọn người trực sắc thuốc) | `.ct-staff` (`input[data-p]`, `.ct-tg`, `.ct-truc`) |
| Chọn tất cả / Hiện ca đã chốt / Lọc tên BN-dịch vụ / đếm | `.ct-all` `.ct-showdone` `.ct-find` `.ct-count` |
| Bảng dịch vụ (dòng đã chốt có class `ct-done`, lỗi có `bad`) | `.ct-list tr` |
| Xếp lịch / Chốt (bấm 2 lần trong 10 s) / Dừng | `.ct-plan` `.ct-go` `.ct-stop` |
| Xuất Excel / Máy rảnh / Kiểm tra ngày / Hủy đã chốt (2 lần) | `.ct-xls` `.ct-mayb` `.ct-check` `.ct-huy` |
| Trạng thái / tiến độ / nhật ký | `.ct-status` `.ct-prog-txt` `.ct-log` |
| Cấu hình: Học từ lịch sử / Học mẫu / Xem mẫu / JSON / Mặc định | `.cf-learn` `.cf-mlearn` `.cf-mview` `.cf-json` `.cf-reset` |

## Luồng chính

1. **Tải DS** (`loadDay`): đọc mọi BN có thủ thuật trong ngày (cả viện, worker song song) -> `day.items` (chưa chốt) và `day.done` (đã chốt, LUÔN đọc `ketQua` để lấy giờ/người/máy/trình tự). Đọc giờ y lệnh của bác sĩ (`ylenhTimes`) để không xếp đè. Nhóm người làm trống -> tự `learn()` (2.4.70). Ghi nhật ký các **ca đã chốt cần sửa** (`caCanSua`).
2. **Xếp lịch** (`schedule`, kiểm `validate`): chỉ trên giao diện, không ghi HIS.
3. **Chốt** (`.ct-go`, 2 lần): mỗi dịch vụ tick -> `ghiDaThucHien` (cột Kết quả) **trước** -> `chotOne` (chọn BN, lưu máy, mở hộp kết quả, điền giờ BĐ/KT, Bác sĩ TTPT, trình tự từ mẫu, `datLaiGio` ngay trước Lưu) -> `luuNgayThPhieu`. Không tick gì + có ca đã chốt lỗi -> **sửa ca đã chốt** (`suaCaDaChot` -> `suaKq`, đọc lại `kiemTraKq`, thử 2 lần). Ô Lọc có chữ -> chỉ xử lý ca khớp.

## Quy tắc xếp lịch (cấu hình `chotTtptCfg`, mặc định `DEFAULT_CFG`)

- BĐ ≥ giờ chỉ định + `sau` phút (8); 2 DV cùng BN cách ≥ 1 phút; giờ làm 07:00-11:30, 13:30-17:00.
- Thời lượng/nghỉ theo `rules` (regex tên DV): điện xung/siêu âm/vận động 15' nghỉ 1 (nhóm B, máy dx/btl); châm/xoa bóp/hào châm 25' nghỉ 5 (nhóm A, từ 07:30); điện châm cần máy châm; cấy chỉ 30' (C); hồng ngoại đi theo người làm châm; **sắc thuốc** 120', nhóm D, `chung` (1 người trực đứng tên mọi mẻ), máy sắc, mẻ cố định `07:52, 09:53, 11:54, 13:55` (16 BN/mẻ).
- Một người không 2 ca chồng giờ (+nghỉ), trừ sắc; một máy không quá `cap` BN; cùng BN không chồng giờ và **không trùng phút BĐ/KT** (CHECKXML R-DUP-DVKT-001); không đè giờ y lệnh của người đó; `tuGio` bác sĩ.
- `mayCuaNguoi`: máy quen của từng người (ưu tiên khi xếp và khi chọn ca để đổi).
- Nhóm người làm (`groups[].staff`) học bằng `learn()`: 3 ngày gần nhất có ≥10 ca đã chốt (lùi tối đa 10 ngày), ai ≥2 ca trong nhóm thì được thêm -> có thể thêm cả bác sĩ từng đứng tên; người dùng tự bỏ (✕ trong Cấu hình) hoặc bỏ tick trong ngày. Người trực sắc thuốc phải chọn tay.

## Sửa ca đã chốt (`caCanSua`) - các lỗi phát hiện

| Lỗi | Cách sửa |
|---|---|
| Giờ BĐ sai (HIS đặt = lúc ghi Kết quả, `gioSai`) | BĐ = KT - thời lượng |
| Cột Kết quả "Đã+thực hiện" (bản 2.4.51) | ghi lại "Đã thực hiện" |
| HIS chỉ lưu tên, thiếu mã người làm (`thieuMa`) | lưu lại mã theo tên (`idTheoTen`) |
| 1 người 2 ca chồng giờ | đổi ca không ở máy quen (hoặc chỉ định sau) sang người cùng nhóm rảnh; không ai đủ nghỉ thì nhận người không trùng giờ (2.4.67); thứ tự duyệt cố định (2.4.66) |
| Cùng BN trùng phút BĐ/KT | dời ca không phải sắc ±1..5 phút |
| Thiếu máy (sắc thuốc hay gặp nhất) | gán máy sắc / máy cùng loại còn rảnh |
| Ô trình tự trống mà có mẫu (2.4.68) | điền mẫu, đọc lại |

Chỉ lấy ca của khoa đang chọn (2.4.65).

## Hành vi HIS (đã kiểm chứng)

- `ttpt_update_ketqua_chitiet` (ghi cột Kết quả) **đặt lại giờ BĐ = giờ hiện tại** -> phải ghi Kết quả TRƯỚC khi chốt giờ.
- Lúc trang bận, init của hộp kết quả có thể ghi đè ô giờ sau khi tiện ích đã điền -> `datLaiGio` ngay trước `luu_tt`, rồi `kiemTraKq` kiểm cả ngày.
- Phiếu chưa "Lưu thông tin" vẫn nằm trong DS chưa chốt dù dịch vụ đã có kết quả -> luôn đọc `pttt_select_ketqua_svv`.
- Trường hữu ích: `ttpt_hienthi_chitiet_svv` (KET_QUA, NGUOI_THUC_HIEN, MA_BS_PTTP, STT_MAMAY, NGAY_GIO_CHI_DINH); `pttt_select_ketqua_svv` (NGAYPTTT_1, GIOPTTT_1, NGAYPTTT_KT1, GIOPTTT_KT1, BACSI_PTTT "tên: ...", MA_BS_PTTP, STT_MAMAY, TRINHTU_TT_PT).
- Hộp kết quả `#dialog_capnhatketquattpt`: `ngaypttt/giopttt/thoigiankt/giokt`, `ma_bacsipttt/bacsipttt`, Lưu `luu_tt`, Đóng `bt_ttpt_dong`, lưu máy `sttMayTTPT` + `luuMayTTPT`.
- Ô trình tự là CKEditor `trinhtupttt` -> chỉ sửa được từ MAIN world (`chotttpt_main.js`: `setTrinhTu`/`getTrinhTu`). Editor có thể còn nội dung DV trước hoặc nạp chậm rồi xóa -> điền mẫu trước, kiểm lại trước khi Lưu (Lưu khi ô trống sẽ XÓA trình tự).
- Ô **"Mẫu trình tự thủ thuật phẫu thuật"** (`#maupttt`, combogrid `select_maupttt_theodvtt`) chỉ dùng để chép nội dung mẫu xuống ô trình tự; HIS **không lưu** ô này -> mở lại ca nào cũng trống, không phải lỗi.
- Phiếu điều trị đã ký số thì không sửa được ca -> người dùng phải hủy ký trước.
- Chạy sửa hàng loạt lâu, trang HIS có thể treo -> mở lại trang, Tải DS, chạy tiếp (đã sửa thì không còn trong danh sách).
- Ca sắc thuốc 11:55 thiếu máy cứ phát sinh thêm: dấu hiệu có máy trạm khác chốt bằng bản cũ.

## Treo khi chốt hàng loạt (2.4.76 - 2.4.84)

- `luuNguoiDocKetQua()` (sau Lưu kết quả / Lưu thông tin) = `$.ajax` **async:false** tới `update-thong-tin-theo-benh-nhan` -> khóa cả trang khi máy chủ chậm. Lúc tiện ích chạy, `chotttpt_main.js` chuyển sang chạy nền (timeout 20s).
- `gridComplete` của `list_benhnhan` gọi `jqGrid('getRowData')` (cả lưới) nhiều lần MỖI dòng -> O(n²), 88 BN ~5s, máy yếu 30s+ mỗi lần "Làm mới". `chotttpt_main.js` cache getRowData trong gridComplete (màu tô y hệt).
- Tab ẩn / thu nhỏ / bị che kín: Chrome cho trang ngủ -> giữ Web Lock lúc chạy; vẫn nên để cửa sổ HIS hiện.
- Hạn 4 phút / dịch vụ (không tính lúc trang ngủ); nhịp tim hiện bước + giây; bảng hiện số phiên bản.
- Lịch đã xếp lưu `chrome.storage.local.chotTtptLich[iso]["SO_PHIEU|MA_DV"]` -> Tải DS lại thì dịch vụ chưa chốt lấy lại đúng giờ cũ (tick sẵn), Xếp lịch giữ nguyên các dòng đó.
- Phiếu "treo" = mọi dịch vụ có kết quả nhưng phiếu vẫn ở DS chưa thực hiện (chưa Lưu thông tin) -> `day.treo`, dòng đỏ; bấm Chốt -> `luuNgayThPhieu` với giờ BĐ sớm nhất đã lưu. Cuối đợt có mục "📋 CẦN CHẠY LẠI".
