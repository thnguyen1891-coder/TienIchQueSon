// Trang web_his/map-dich-vu-theo-icd9 (MAIN world): thêm cột "Mã tương đương" (xx.xxxx.xxxx) sau cột "Mã DV"
// của bảng jqxGrid #grid-dich-vu. Dữ liệu do icd9_map.js (ISOLATED) đọc từ danh mục HIS rồi gửi sang
// qua postMessage (__imapTd). Chỉ hiển thị, không ghi gì lên HIS.
(function () {
  'use strict';
  if (window.top !== window || window.__imapTdCol) return;
  window.__imapTdCol = true;

  const FIELD = 'MA_TD_IMAP';
  const maps = {};      // loai -> { MA_DV: 'a;b' }
  const pending = {};   // loai -> true khi đang chờ
  const errs = {};      // loai -> thông báo lỗi

  const loaiNow = () => {
    const s = document.getElementById('loaiDichVu');
    return (s && s.value) || 'XN';
  };
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function need(loai) {
    // Không tự hỏi lại khi đã lỗi (tránh vòng lặp refresh -> lỗi); hỏi lại nếu sau 40 s chưa có trả lời.
    if (maps[loai] || errs[loai] || (pending[loai] && new Date().getTime() - pending[loai] < 40000)) return;
    pending[loai] = new Date().getTime();
    window.postMessage({ __imapTd: 'need', loai }, '*');
  }

  function render(row, field, value, html, props, rowdata) {
    const loai = loaiNow();
    const box = (t, title, color) =>
      '<div style="padding:6px 4px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;' + (color ? 'color:' + color + ';' : '') +
      '" title="' + esc(title) + '">' + esc(t) + '</div>';
    const map = maps[loai];
    if (!map) {
      need(loai);
      return errs[loai] ? box('lỗi', errs[loai], '#c00') : box('…', 'Đang đọc danh mục', '#999');
    }
    const ma = rowdata && rowdata.MA_DV != null ? String(rowdata.MA_DV) : '';
    const v = map[ma];
    if (!v) return box('', 'Chưa khai báo mã tương đương');
    const a = v.split(';');
    return box(a[0] + (a.length > 1 ? ' (+' + (a.length - 1) + ')' : ''), a.join('\n'));
  }

  function grid() {
    const $ = window.jQuery;
    const el = document.getElementById('grid-dich-vu');
    if (!$ || !el) return null;
    const d = $.data(el, 'jqxGrid');
    return d && d.instance ? { $g: $(el), inst: d.instance } : null;
  }

  function ensureColumn() {
    const g = grid();
    if (!g || !Array.isArray(g.inst._columns)) return;
    const cols = g.inst._columns;
    if (cols.some((c) => c && c.datafield === FIELD)) return;
    const i = cols.findIndex((c) => c && c.datafield === 'MA_DV');
    if (i < 0) return;
    const next = cols.slice();
    // Mã DV là số ngắn -> thu hẹp lại để chừa chỗ cho cột mới.
    if (!next[i].width || next[i].width > 70) next[i] = Object.assign({}, next[i], { width: 60 });
    next.splice(i + 1, 0, {
      text: 'Mã tương đương', datafield: FIELD, width: 112, align: 'center', cellsalign: 'left',
      sortable: false, filterable: false, editable: false, cellsrenderer: render,
    });
    try { g.$g.jqxGrid({ columns: next }); } catch (e) { /* grid đang dựng lại, thử lần sau */ }
  }

  function refresh() {
    const g = grid();
    if (!g) return;
    try { g.$g.jqxGrid('refresh'); } catch (e) { try { g.$g.jqxGrid('render'); } catch (e2) { /* bỏ qua */ } }
  }

  window.addEventListener('message', (ev) => {
    const m = ev.data;
    if (ev.source !== window || !m || m.__imapTd !== 'data' || !m.loai) return;
    pending[m.loai] = 0;
    if (m.map) { maps[m.loai] = m.map; delete errs[m.loai]; } else errs[m.loai] = m.error || 'không đọc được';
    if (m.loai === loaiNow()) refresh();
  });

  setInterval(ensureColumn, 1000);
  ensureColumn();
})();
