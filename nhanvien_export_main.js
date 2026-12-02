// Chạy trong MAIN world trang /web_his/nhanvien: đọc dữ liệu jqxGrid #list_nhanvien
// rồi trả về cho nhanvien_export.js (isolated world) qua CustomEvent.
(function () {
  if (window.__bhytNvMainLoaded) return;
  window.__bhytNvMainLoaded = true;

  window.addEventListener('bhyt-nv-request', () => {
    let payload;
    try {
      const $ = window.jQuery;
      if (!$ || !document.getElementById('list_nhanvien')) throw new Error('Không tìm thấy lưới danh sách nhân viên.');
      const rows = $('#list_nhanvien').jqxGrid('getrows') || [];
      payload = { rows: rows.map(r => ({
        MA_NHANVIEN: r.MA_NHANVIEN, MA_PHONGBAN: r.MA_PHONGBAN, TEN_NHANVIEN: r.TEN_NHANVIEN,
        NGAY_SINH: r.NGAY_SINH, SOCMT_NHANVIEN: r.SOCMT_NHANVIEN, SODIENTHOAI_NHANVIEN: r.SODIENTHOAI_NHANVIEN,
        DIACHI_NHANVIEN: r.DIACHI_NHANVIEN, GIOITINH_NHANVIEN: r.GIOITINH_NHANVIEN, TRINHDO_NHANVIEN: r.TRINHDO_NHANVIEN,
        TEN_CHUCDANH: r.TEN_CHUCDANH, TEN_CHUCVU: r.TEN_CHUCVU, CHUNGCHI_HANHNGHE: r.CHUNGCHI_HANHNGHE,
        MA_SO_BHXH: r.MA_SO_BHXH, ENABLED: r.ENABLED
      })) };
    } catch (e) {
      payload = { error: e.message };
    }
    window.dispatchEvent(new CustomEvent('bhyt-nv-rows', { detail: JSON.stringify(payload) }));
  });
})();
