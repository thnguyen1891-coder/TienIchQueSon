// Nút "Xuất Excel NV active" trên trang Thông tin nhân viên (/web_his/nhanvien).
// Chỉ xuất nhân viên đang active (ENABLED = 1), không phụ thuộc ô "Chỉ hiển thị nhân viên active".
(function () {
  if (window.__bhytNvExportLoaded) return;
  window.__bhytNvExportLoaded = true;

  function requestRows() {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { window.removeEventListener('bhyt-nv-rows', onRows); reject(new Error('Không đọc được dữ liệu lưới (hết thời gian chờ).')); }, 5000);
      function onRows(e) {
        clearTimeout(timer);
        window.removeEventListener('bhyt-nv-rows', onRows);
        try {
          const p = JSON.parse(e.detail);
          if (p.error) reject(new Error(p.error)); else resolve(p.rows || []);
        } catch (err) { reject(err); }
      }
      window.addEventListener('bhyt-nv-rows', onRows);
      window.dispatchEvent(new CustomEvent('bhyt-nv-request'));
    });
  }

  function phongBanMap() {
    const map = {};
    const sel = document.getElementById('phongban_jqxComboBox');
    if (sel) Array.from(sel.options).forEach(o => { map[o.value] = o.text.trim(); });
    return map;
  }

  const txt = v => (v == null ? '' : String(v).trim());

  function exportXlsx(rows) {
    const X = window.XLSX || (typeof XLSX !== 'undefined' ? XLSX : null);
    if (!X || !X.utils) { alert('Không tải được thư viện Excel.'); return; }
    const pb = phongBanMap();
    const head = ['STT', 'Mã NV', 'Họ tên', 'Ngày sinh', 'Giới tính', 'Số CMT/CCCD', 'Số ĐT', 'Địa chỉ',
      'Phòng ban', 'Trình độ', 'Chức danh', 'Chức vụ', 'Chứng chỉ hành nghề', 'Số BHXH'];
    const aoa = [head];
    rows.forEach((r, i) => aoa.push([
      i + 1, txt(r.MA_NHANVIEN), txt(r.TEN_NHANVIEN), txt(r.NGAY_SINH),
      r.GIOITINH_NHANVIEN === true || r.GIOITINH_NHANVIEN === 1 || r.GIOITINH_NHANVIEN === '1' || r.GIOITINH_NHANVIEN === 'true' ? 'Nam' : 'Nữ',
      txt(r.SOCMT_NHANVIEN), txt(r.SODIENTHOAI_NHANVIEN), txt(r.DIACHI_NHANVIEN),
      pb[txt(r.MA_PHONGBAN)] || txt(r.MA_PHONGBAN), txt(r.TRINHDO_NHANVIEN), txt(r.TEN_CHUCDANH),
      txt(r.TEN_CHUCVU), txt(r.CHUNGCHI_HANHNGHE), txt(r.MA_SO_BHXH)
    ]));
    const ws = X.utils.aoa_to_sheet(aoa);
    ws['!cols'] = [6, 10, 28, 12, 9, 16, 13, 40, 30, 20, 20, 16, 22, 14].map(wch => ({ wch }));
    ws['!autofilter'] = { ref: X.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: aoa.length - 1, c: head.length - 1 } }) };
    const wb = X.utils.book_new();
    X.utils.book_append_sheet(wb, ws, 'NhanVienActive');
    const d = new Date();
    const pad = n => String(n).padStart(2, '0');
    const name = `DanhSachNhanVien_Active_${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}.xlsx`;
    const out = X.write(wb, { bookType: 'xlsx', type: 'array' });
    const url = URL.createObjectURL(new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    const a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click();
    setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 1000);
  }

  async function onClick(btn) {
    if (btn.disabled) return;
    btn.disabled = true;
    const label = btn.textContent;
    btn.textContent = 'Đang xuất…';
    try {
      const all = await requestRows();
      const active = all.filter(r => String(r.ENABLED) === '1' || r.ENABLED === true);
      if (!active.length) { alert('Không có nhân viên active trong danh sách (bấm Reload rồi thử lại).'); return; }
      exportXlsx(active);
    } catch (err) {
      console.error('[BHYT NV Export]', err);
      alert('Lỗi xuất Excel: ' + err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = label;
    }
  }

  function ensureButton() {
    if (!document.getElementById('list_nhanvien') || document.getElementById('bhyt-nv-export')) return;
    const anchor = document.getElementById('indanhsachnhanvien');
    if (!anchor) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'bhyt-nv-export';
    btn.textContent = 'Xuất Excel NV active';
    let ver = '?'; try { ver = chrome.runtime.getManifest().version; } catch (_) {}
    btn.title = `Xuất danh sách nhân viên đang active ra file Excel (tiện ích v${ver})`;
    btn.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); onClick(btn); });
    anchor.after(btn);
  }

  setInterval(ensureButton, 1000);
  ensureButton();

  const style = document.createElement('style');
  style.textContent =
    '#bhyt-nv-export { margin-left: 6px; padding: 4px 10px; font-size: 12px; font-weight: bold; cursor: pointer; color: #fff;' +
    ' background: #1d6f42; border: 1px solid #145a32; border-radius: 3px; vertical-align: middle; }' +
    '#bhyt-nv-export:hover:not(:disabled) { background: #145a32; }' +
    '#bhyt-nv-export:disabled { opacity: .7; cursor: wait; }';
  (document.head || document.documentElement).appendChild(style);
})();
