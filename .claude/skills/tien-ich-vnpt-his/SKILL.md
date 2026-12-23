---
name: tien-ich-vnpt-his
description: Bản đồ và quy tắc làm việc của tiện ích Chrome "Tiện ích thông minh - TTYTKV Quế Sơn" (VNPT HIS yte-quangnam, Cổng BHXH, EMR, ký số, chốt thủ thuật...). Đọc trước khi sửa bất kỳ file nào trong repo này, khi chạy thử trên HIS bằng Claude in Chrome, hoặc khi người dùng hỏi một chức năng nằm ở đâu / hoạt động thế nào.
---

# Tiện ích thông minh - TTYTKV Quế Sơn (Chrome MV3)

Thư mục gốc: `C:\APP\KiemTraTheBHYT_VNPT_HIS` (máy chủ/master, có `.git`). Người dùng nói tiếng Việt -> trả lời tiếng Việt.
HIS: `https://yte-quangnam.vnpthis.vn/web_his/<trang>` (đơn vị dvtt 49008).

## 1. Quy tắc bắt buộc khi sửa code

1. **Tăng version mỗi phiên có sửa file của tiện ích**: sửa CẢ `version` và `version_name` trong `manifest.json` (dùng Edit tool, KHÔNG dùng PowerShell Set-Content vì thêm BOM). Một lần/phiên là đủ, nhưng nếu đã commit rồi lại sửa tiếp thì tăng tiếp.
2. **Commit trên máy, KHÔNG push** (người dùng tự Push bằng GitHub Desktop). git không có trong PATH:
   ```powershell
   $git=(Get-ChildItem "$env:LOCALAPPDATA\GitHubDesktop\app-*\resources\app\git\cmd\git.exe" | Sort-Object LastWriteTime | Select-Object -Last 1).FullName
   & $git add <files>; & $git commit -q -m "2.4.xx: mô tả"
   ```
3. **Repo GitHub công khai** (TienIchQueSon, máy trạm tự cập nhật 30 phút/lần khi version trên GitHub cao hơn). Không bao giờ commit dữ liệu bệnh nhân thật (tên, số thẻ BHYT, CCCD), token, mật khẩu - kể cả trong comment.
4. Kiểm tra trước khi commit: `node --check <file>.js`; JSON parse được; giữ UTF-8 (tiếng Việt có dấu).
5. Sau khi commit: báo người dùng số version mới, nhờ **tải lại tiện ích** (↻ ở chrome://extensions); họ trả lời "Đã tải lại". Tự-reload 1 phút/lần (`bhytSelfUpdate` trong background.js) đôi khi không chạy.
6. Không sửa dữ liệu bệnh nhân thật trên HIS khi chưa được người dùng đồng ý rõ ràng cho đúng phạm vi đó. "Sửa thử" = chỉ 1 ca; muốn chạy hàng loạt phải hỏi lại.
7. Không bao giờ ký số, không nhập mật khẩu/PIN/TOTP.

## 2. Chạy thử trên HIS bằng Claude in Chrome

- Mở tab mới (tabs_create / navigate), đóng tab của mình khi xong. Không chạy song song khi người dùng đang tự chạy cùng chức năng.
- Mỗi lệnh `javascript_exec` giữ **≤ ~35 giây** chờ; chờ lâu hơn thì dùng `computer wait` 10s trong `browser_batch` rồi đọc ngắn. Trang HIS nặng có thể treo renderer (CDP timeout 45s) - khi đó đợi, hoặc navigate lại trang (`force: true`) rồi chạy tiếp; các tác vụ của tiện ích được thiết kế chạy lại được.
- Kết quả trả về bị lọc ký tự `? = &` -> thêm `.replace(/[?=&]/g,'_')` vào chuỗi xuất.
- Tránh bấm thứ gây `alert/confirm` gốc (chặn mọi lệnh). Nút nguy hiểm của tiện ích dùng "bấm 2 lần trong 10 giây".
- Script nội dung (ISOLATED world) không truy cập được từ javascript_tool -> đọc trạng thái qua DOM của panel tiện ích (class `ct-*`, `cl-*`, ...).
- Trang HIS ghi đè `Date.now()` (trả về Date) -> trong MAIN world dùng `new Date().getTime()` / `performance.now()`.

## 3. Bản đồ module (manifest.json -> content_scripts)

| File | Trang / nơi chạy | Chức năng |
|---|---|---|
| `background.js` | service worker | Gọi Cổng BHXH (egw: `/api/token/take`, `KQNhanLichSuKCB2024`), tự cập nhật, cầu nối EMR, nạp `qlvbdh_watch.js` |
| `popup.html/js/css` | nút tiện ích | Tra thẻ, tab Cài đặt (tài khoản cổng, Telegram QLVBĐH...) |
| `bg_timer.js` | mọi trang HIS/cổng, cả 2 world, document_start | Hẹn giờ không bị Chrome hãm khi tab ẩn (Web Worker) |
| `interceptor.js` | HIS (MAIN, document_start) | Chặn popup lỗi cổng BHXH / check trùng của HIS ở trang tiếp nhận |
| `content.js` (+`dm_cskcb.js`, `xlsx.mini.min.js`, `content.css`) | HIS (trừ vài trang) | Tiếp nhận BN: QR CCCD, tra thẻ BHYT, tự điền; file rất lớn (~27k dòng) |
| `lichsukham_export.js` | HIS tiếp nhận | Xuất Excel "Lịch sử khám bệnh" |
| `his_menu.js/.css` | HIS | Gắn biểu tượng menu |
| `nhanvien_export(_main).js` | `nhanvien` | Xuất Excel nhân viên active |
| `phanquyen_main.js` | `phanquyen` | Ẩn tài khoản không active khỏi cây phân quyền |
| `dichvu_tenhienthi.js` | `dich_vu` (MAIN) | Nút "🔤 Đồng bộ tên hiển thị": quét loại DV (mặc định TT, PT) tìm Tên hiển thị ≠ Tên DV, tự điền form theo dữ liệu API (load_cdha của HIS bỏ sót chuyên khoa/TT37/DV cộng thêm và cờ so 'Yes' luôn false), bấm `#capnhat_cdha` (`suadichvu`), đọc lại so sánh mọi trường. DS chia theo tham số ttbhyt: 4 = TT37 (cờ thongtu37), 1, 0. **HIS trả "0" khi tên hiển thị mới đã là tên hiển thị của DV khác** (kể cả lưu lại tên cũ nếu tên cũ đang trùng) -> script đọc mọi loại để dò trùng; ca trùng lưu Tên DV + "." (vẫn trùng thì "..", tối đa 5, HIS từ chối thì thêm tiếp) theo yêu cầu người dùng; tên hiển thị = Tên DV + dấu chấm coi là đã khớp. Chỉ sửa đúng mã đang xử lý, không đổi tên mã khác để nhường tên. Nút "📥 Nhập Excel" (.xls/.xlsx/.csv, cột MA_DV, tùy chọn TEN_MUON_SUA): chỉ xử lý mã trong file, tên trong file khác Tên DV trên HIS thì không chọn |
| `xls_reader.js` | dùng chung (nạp trước icd9_map.js, dichvu_tenhienthi.js) | `globalThis.bhytReadXls(buf)`: đọc .xls BIFF8 sheet đầu; dòng trống là lỗ mảng -> dùng `Array.from` |
| `smartca_batch.js` | `smartca-cau-hinh` | Cấu hình SmartCA hàng loạt từ Excel (luôn chạy thử 1 người trước) |
| `medicine_quickselect.js` | `tool-Medicine-Client-CV130` | Kéo/Shift chọn nhanh dòng jqGrid |
| `kyso_hangloat.js` + `kyso_main.js` | `kiemtrabangke*`, `khambenhnoitru` | Ký số hàng loạt XML CT03/04/07 và phiếu điều trị; vị trí chữ ký lấy theo CHỮ trong PDF (không tin cấu hình vị trí của HIS). Giấy ra viện nội trú (`GIAYRAVIEN_NOITRU`, mã GRV, 2.4.72): 2 vai trò chọn được - Trưởng khoa dưới "Người hành nghề khám bệnh, chữa bệnh", Giám đốc dưới "Đại diện đơn vị", Con dấu (vai trò "C1. CON DẤU", mẫu chữ ký = hình dấu, 2.4.73) : 2.4.74 đổi cỡ khung cho tròn (`resizeSignature` trong kyso_main.js: cỡ `#smartcav2-plugin-signature-resize-<id>` + `signatureInCanvas[].width/height`) rồi đè 1/3 trái chữ ký Giám đốc. HIS dùng 1 ảnh mẫu cho MỌI chữ ký trong 1 lượt -> Giám đốc (chữ ký tay) và Con dấu ký bằng 2 tài khoản; 2.4.75 chọn mẫu theo loại ảnh (`tplKind`: dấu = mực đỏ, chữ ký tay, ảnh trắng) và chặn ký chung 1 lượt; HIS tự thêm khung "C2. Giám Đốc" nhưng đặt giữa trang |
| `giuong_map.js` | `khambenhnoitru` (MAIN) | Sơ đồ giường, gợi ý/ghép giường theo luật CHECKXML |
| `taophieu_dt.js` | `khambenhnoitru` | Tạo phiếu điều trị ngày kế tiếp, chép y lệnh/toa cũ, chọn kho theo khoa (`KHO_KEY`) |
| `cls_chidinh.js` | `khambenhnoitru` | Chỉ định CLS (XN/CĐHA/TTPT-VLTL) hàng loạt; đọc cấu hình chốt TTPT (`chotTtptCfg`) |
| `chotttpt.js` + `chotttpt_main.js` | `capnhatttpt` | **Chốt thủ thuật hàng loạt** - xem [chotttpt.md](chotttpt.md) |
| `vienphi_qr.js` | viện phí | VietQR thanh toán (sinh trên máy) |
| `emr_keepdate.js`, `emr_batch.js`, `emr_bridge.js`, `emr_token.js` | `sync-send-xml-emr*`, emr.vncare.vn | Đẩy EMR nhiều khoa (10 BN/đợt), cấp số lưu trữ |
| `resync_checkxml.js` -> `resync_gd.js` -> HIS, `resync_bridge.js` | checkxml, gdbhyt | Đồng bộ lại hồ sơ: lấy DS chờ đẩy -> xóa hồ sơ cũ trên cổng (chỉ khi khớp đúng 1) |
| `loi130_gd.js`, `loi130_his.js` | gdbhyt, `xemlog_congbaohiemxh_130` | Quét hồ sơ gửi lỗi QĐ130 + ghép tên từ log HIS (chỉ đọc) |
| `ksk_admin.js`, `ksk_csdlyte(_main).js` | admin.csdlksk.vn, csdlyte.danang | Ký lại / đẩy lại hồ sơ khám sức khỏe (không bao giờ tự đồng ý hộp Xóa). Phiếu kẹt "Đang thực hiện" trên Cổng = lúc đẩy thiếu CKS_NGUOI_KET_LUAN/CKS_BENH_VIEN (Nhật ký vẫn ghi "Thành công"); phiếu Liên thông không ký được trên Cổng, đẩy lại mà chưa xóa bị báo "đã tồn tại". 2.4.135: trước khi bấm Liên thông, `checkSigs` đọc `/records/<id>/print` phải có chữ ký người kết luận + con dấu kèm "Số CTS" (csdlyte hiện "đã ký" cả khi con dấu không có chứng thư); thiếu thì không đẩy, 2 hồ sơ liên tiếp thì dừng hẳn |
| `qlvbdh_watch.js`, `qlvbdh_popup.js` | background + popup | Báo văn bản mới QLVBĐH qua Telegram (tắt sẵn, token nhập trên máy) |
| `qlvbdh_ketthuc.js` | qlvbdh.danang.gov.vn (mục Xử lý công việc) | Nút "🗂 Kết thúc VB cũ": lưu kết thúc hàng loạt văn bản Chưa xử lý nhận trước N ngày (lọc theo `ngayGui`), API `/major/xuly/luuketthucnhieu` lô 20 (web bắt cùng `loaiCongViec` trong 1 lô: 1 = văn bản, 0 = công việc), nội dung mặc định "Đã nắm thông tin và thực hiện!", lỗi thì thử từng cái `/luuketthuc`; thử 1 văn bản trước, bấm 2 lần mới lưu tất cả |

## 4. Mẫu kỹ thuật dùng chung

- **Hai world**: script cần jQuery/jqGrid/CKEditor/biến của HIS chạy `world: MAIN`; script cần `chrome.*` chạy ISOLATED. Nối nhau bằng `window.postMessage` với khóa riêng (`__chotTtpt`, `__bhytEmrRes`, `__bhytRsRes`...).
- **Gọi API HIS**: GET `web_his/<tên_hàm>?url=<tham số>`; tham số ghép giống hàm `convertArray` của trang: nối bằng "```", thay "&", rồi `encodeURIComponent` (helper `ca([...])` trong chotttpt.js). Không tự thay khoảng trắng thành "+".
- **Lưu trữ**: `chrome.storage.local` (có quyền `unlimitedStorage` từ 2.4.69 - trước đó đầy 10 MB làm lưu cấu hình thất bại im lặng). Khóa chính: `chotTtptCfg`, `chotTtptKhoa`, mẫu trình tự (`MAU_KEY`), `bhytResyncQueue`, `kskQueue/kskRun`, `emrToken`, `qlvbWatch`.
- **Thao tác như làm tay**: các chức năng ghi dữ liệu bấm đúng nút/hộp thoại của HIS để HIS tự kiểm tra; sau khi lưu luôn đọc lại qua API để xác nhận.

## 5. Hành vi HIS cần nhớ

- Giường (`khambenhnoitru`): HIS tự tách dòng giường theo ngày y lệnh; DS giường trống không bao giờ có giường đang có người; "Cấp giường" không lưu ngày rời (phải "Cập nhật").
- Ký số: vai trò lấy theo tên chức vụ của HIS, vị trí đặt chữ ký theo chữ trên PDF.
- Chốt TTPT: xem mục "Hành vi HIS" trong [chotttpt.md](chotttpt.md).
