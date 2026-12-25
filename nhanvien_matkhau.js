// Trang Thông tin nhân viên (/web_his/nhanvien): thêm nút 🔑 trên mỗi dòng để ĐỔI MẬT KHẨU NHANH.
// Không cần đăng nhập tài khoản đó, không cần mật khẩu cũ:
//   - "Reset về His@2016": gọi reset_matkhau (API sẵn có của HIS, giống nút Reset trên trang).
//   - "Đổi sang mật khẩu này": reset về His@2016 trước (để có mật khẩu cũ đã biết) rồi gọi
//     doimatkhauthanhvien đổi His@2016 -> mật khẩu mới (dùng md5 như trang doimatkhau của HIS).
// Chạy trong MAIN world để đọc jqxGrid #list_nhanvien (lấy mã NV / phòng ban từng dòng).
(function () {
  'use strict';
  if (window.__bhytNvMkLoaded) return;
  window.__bhytNvMkLoaded = true;

  const MK_MACDINH = 'His@2016';
  // Ràng buộc mật khẩu: giống hệt trang /web_his/doimatkhau của HIS
  const MK_RULES = [
    ['Số', p => /[0-9]/.test(p)],
    ['Ký tự thường', p => /[a-z]/.test(p)],
    ['Ký tự in hoa', p => /[A-Z]/.test(p)],
    ['Ký tự đặc biệt', p => /[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/.test(p)],
    ['Tối thiểu 8 ký tự', p => p.length >= 8],
  ];
  const mkThieu = p => MK_RULES.filter(r => !r[1](p)).map(r => r[0]);

  // ---- md5 (blueimp JavaScript-MD5, nhánh hex như $.md5 của HIS) ----
  function md5(s) {
    function safeAdd(x, y) { const l = (x & 0xFFFF) + (y & 0xFFFF); return (((x >> 16) + (y >> 16) + (l >> 16)) << 16) | (l & 0xFFFF); }
    function rol(n, c) { return (n << c) | (n >>> (32 - c)); }
    function cmn(q, a, b, x, s, t) { return safeAdd(rol(safeAdd(safeAdd(a, q), safeAdd(x, t)), s), b); }
    function ff(a, b, c, d, x, s, t) { return cmn((b & c) | (~b & d), a, b, x, s, t); }
    function gg(a, b, c, d, x, s, t) { return cmn((b & d) | (c & ~d), a, b, x, s, t); }
    function hh(a, b, c, d, x, s, t) { return cmn(b ^ c ^ d, a, b, x, s, t); }
    function ii(a, b, c, d, x, s, t) { return cmn(c ^ (b | ~d), a, b, x, s, t); }
    function cycle(x, k) {
      let a = x[0], b = x[1], c = x[2], d = x[3];
      a = ff(a, b, c, d, k[0], 7, -680876936); d = ff(d, a, b, c, k[1], 12, -389564586); c = ff(c, d, a, b, k[2], 17, 606105819); b = ff(b, c, d, a, k[3], 22, -1044525330);
      a = ff(a, b, c, d, k[4], 7, -176418897); d = ff(d, a, b, c, k[5], 12, 1200080426); c = ff(c, d, a, b, k[6], 17, -1473231341); b = ff(b, c, d, a, k[7], 22, -45705983);
      a = ff(a, b, c, d, k[8], 7, 1770035416); d = ff(d, a, b, c, k[9], 12, -1958414417); c = ff(c, d, a, b, k[10], 17, -42063); b = ff(b, c, d, a, k[11], 22, -1990404162);
      a = ff(a, b, c, d, k[12], 7, 1804603682); d = ff(d, a, b, c, k[13], 12, -40341101); c = ff(c, d, a, b, k[14], 17, -1502002290); b = ff(b, c, d, a, k[15], 22, 1236535329);
      a = gg(a, b, c, d, k[1], 5, -165796510); d = gg(d, a, b, c, k[6], 9, -1069501632); c = gg(c, d, a, b, k[11], 14, 643717713); b = gg(b, c, d, a, k[0], 20, -373897302);
      a = gg(a, b, c, d, k[5], 5, -701558691); d = gg(d, a, b, c, k[10], 9, 38016083); c = gg(c, d, a, b, k[15], 14, -660478335); b = gg(b, c, d, a, k[4], 20, -405537848);
      a = gg(a, b, c, d, k[9], 5, 568446438); d = gg(d, a, b, c, k[14], 9, -1019803690); c = gg(c, d, a, b, k[3], 14, -187363961); b = gg(b, c, d, a, k[8], 20, 1163531501);
      a = gg(a, b, c, d, k[13], 5, -1444681467); d = gg(d, a, b, c, k[2], 9, -51403784); c = gg(c, d, a, b, k[7], 14, 1735328473); b = gg(b, c, d, a, k[12], 20, -1926607734);
      a = hh(a, b, c, d, k[5], 4, -378558); d = hh(d, a, b, c, k[8], 11, -2022574463); c = hh(c, d, a, b, k[11], 16, 1839030562); b = hh(b, c, d, a, k[14], 23, -35309556);
      a = hh(a, b, c, d, k[1], 4, -1530992060); d = hh(d, a, b, c, k[4], 11, 1272893353); c = hh(c, d, a, b, k[7], 16, -155497632); b = hh(b, c, d, a, k[10], 23, -1094730640);
      a = hh(a, b, c, d, k[13], 4, 681279174); d = hh(d, a, b, c, k[0], 11, -358537222); c = hh(c, d, a, b, k[3], 16, -722521979); b = hh(b, c, d, a, k[6], 23, 76029189);
      a = hh(a, b, c, d, k[9], 4, -640364487); d = hh(d, a, b, c, k[12], 11, -421815835); c = hh(c, d, a, b, k[15], 16, 530742520); b = hh(b, c, d, a, k[2], 23, -995338651);
      a = ii(a, b, c, d, k[0], 6, -198630844); d = ii(d, a, b, c, k[7], 10, 1126891415); c = ii(c, d, a, b, k[14], 15, -1416354905); b = ii(b, c, d, a, k[5], 21, -57434055);
      a = ii(a, b, c, d, k[12], 6, 1700485571); d = ii(d, a, b, c, k[3], 10, -1894986606); c = ii(c, d, a, b, k[10], 15, -1051523); b = ii(b, c, d, a, k[1], 21, -2054922799);
      a = ii(a, b, c, d, k[8], 6, 1873313359); d = ii(d, a, b, c, k[15], 10, -30611744); c = ii(c, d, a, b, k[6], 15, -1560198380); b = ii(b, c, d, a, k[13], 21, 1309151649);
      a = ii(a, b, c, d, k[4], 6, -145523070); d = ii(d, a, b, c, k[11], 10, -1120210379); c = ii(c, d, a, b, k[2], 15, 718787259); b = ii(b, c, d, a, k[9], 21, -343485551);
      x[0] = safeAdd(a, x[0]); x[1] = safeAdd(b, x[1]); x[2] = safeAdd(c, x[2]); x[3] = safeAdd(d, x[3]);
    }
    function md5blk(str) { const md5blks = []; for (let i = 0; i < 64; i += 4) md5blks[i >> 2] = str.charCodeAt(i) + (str.charCodeAt(i + 1) << 8) + (str.charCodeAt(i + 2) << 16) + (str.charCodeAt(i + 3) << 24); return md5blks; }
    function md51(str) {
      const n = str.length, state = [1732584193, -271733879, -1732584194, 271733878];
      let i;
      for (i = 64; i <= n; i += 64) cycle(state, md5blk(str.substring(i - 64, i)));
      str = str.substring(i - 64);
      const tail = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
      for (i = 0; i < str.length; i += 1) tail[i >> 2] |= str.charCodeAt(i) << ((i % 4) << 3);
      tail[i >> 2] |= 0x80 << ((i % 4) << 3);
      if (i > 55) { cycle(state, tail); for (i = 0; i < 16; i += 1) tail[i] = 0; }
      tail[14] = n * 8; cycle(state, tail); return state;
    }
    function rhex(n) { const hc = '0123456789abcdef'; let s = ''; for (let j = 0; j < 4; j += 1) s += hc.charAt((n >> (j * 8 + 4)) & 0x0F) + hc.charAt((n >> (j * 8)) & 0x0F); return s; }
    function hex(x) { for (let i = 0; i < x.length; i += 1) x[i] = rhex(x[i]); return x.join(''); }
    function utf8(str) { return unescape(encodeURIComponent(str)); }
    return hex(md51(utf8(s)));
  }

  const GRID = '#list_nhanvien';
  const $ = () => window.jQuery;

  function rowData(idN) {
    try { return window.jQuery(GRID).jqxGrid('getrowdata', +idN); } catch (_) { return null; }
  }

  // ---- Gọi API HIS ----
  function get(url) { return fetch(url, { credentials: 'include' }).then(r => r.text()); }
  function post(url, data) {
    const body = Object.keys(data).map(k => encodeURIComponent(k) + '=' + encodeURIComponent(data[k])).join('&');
    return fetch(url, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', 'X-Requested-With': 'XMLHttpRequest' }, body }).then(r => r.text());
  }
  // Reset về His@2016 (API reset_matkhau của HIS)
  function resetDefault(manv, mapb) {
    return get('reset_matkhau?manv=' + encodeURIComponent(manv) + '&maphongban=' + encodeURIComponent(mapb));
  }
  // Đổi His@2016 -> mật khẩu mới (doimatkhauthanhvien, trả "0" nếu thành công)
  function changePw(tendn, oldPw, newPw) {
    return post('/web_his/doimatkhauthanhvien', { tendn, matkhaucu: md5(oldPw), matkhaumoi: md5(newPw) })
      .then(t => String(t).trim());
  }

  // ---- Popup ----
  let overlay = null;
  function closePopup() { if (overlay) { overlay.remove(); overlay = null; } }
  function openPopup(d) {
    closePopup();
    const ma = d.MA_NHANVIEN, mapb = d.MA_PHONGBAN, ten = d.TEN_NHANVIEN || '';
    // Tên đăng nhập HIS = cột "Số CMT" của nhân viên
    const tendn = String(d.SOCMT_NHANVIEN == null ? '' : d.SOCMT_NHANVIEN).trim();
    const ver = String(document.documentElement.dataset.bhytVer || '?').replace(/[^\d.]/g, '') || '?';
    overlay = document.createElement('div');
    overlay.id = 'bhyt-mk-overlay';
    overlay.innerHTML =
      '<div id="bhyt-mk-dialog">' +
      '  <div class="bmk-h">🔑 Đổi mật khẩu nhanh <small>v' + ver + '</small><span class="bmk-x" title="Đóng">✕</span></div>' +
      '  <div class="bmk-b">' +
      '    <div class="bmk-info"><b>' + esc(ten) + '</b><br>Mã NV: ' + esc(ma) + ' · Phòng ban: ' + esc(mapb) + '</div>' +
      '    <label>Tên đăng nhập <input type="text" class="bmk-user" value="' + esc(tendn) + '"></label>' +
      '    <div class="bmk-note">' + (tendn ? 'Lấy từ cột "Số CMT". Sai thì sửa lại ô này.' : 'Nhân viên chưa có "Số CMT" - nhập tên đăng nhập.') + '</div>' +
      '    <label>Mật khẩu mới <input type="text" class="bmk-new" placeholder="để trống nếu chỉ reset về ' + MK_MACDINH + '"></label>' +
      '    <div class="bmk-rules"><b>Mật khẩu bắt buộc phải chứa:</b>' +
      MK_RULES.map(r => '<div class="bmk-rule"><i></i>' + esc(r[0]) + '</div>').join('') + '</div>' +
      '    <div class="bmk-act">' +
      '      <button type="button" class="bmk-reset">Reset về ' + MK_MACDINH + '</button>' +
      '      <button type="button" class="bmk-change">Đổi sang mật khẩu này</button>' +
      '    </div>' +
      '    <div class="bmk-log"></div>' +
      '  </div>' +
      '</div>';
    document.body.appendChild(overlay);
    const q = s => overlay.querySelector(s);
    const log = (m, cls) => { const el = q('.bmk-log'); el.innerHTML = '<span class="' + (cls || '') + '">' + esc(m) + '</span>'; };
    // Đang reset/đổi thì không cho đóng: đóng giữa chừng sẽ dừng sau bước reset (mật khẩu kẹt ở mặc định)
    overlay.addEventListener('mousedown', e => { if (e.target === overlay && !isBusy) closePopup(); });
    q('.bmk-x').addEventListener('click', () => { if (!isBusy) closePopup(); });

    q('.bmk-reset').addEventListener('click', async () => {
      if (!confirm('Khôi phục mật khẩu của "' + ten + '" (mã ' + ma + ') về mặc định ' + MK_MACDINH + '?')) return;
      busy(true); log('Đang reset...');
      try { await resetDefault(ma, mapb); log('✅ Đã reset về ' + MK_MACDINH, 'ok'); }
      catch (e) { log('❌ Lỗi reset: ' + e.message, 'err'); }
      busy(false);
    });

    q('.bmk-change').addEventListener('click', async () => {
      const user = q('.bmk-user').value.trim();
      const np = q('.bmk-new').value;
      if (!user) { log('Chưa có tên đăng nhập', 'err'); return; }
      if (!np) { log('Chưa nhập mật khẩu mới (muốn về mặc định thì bấm "Reset về ' + MK_MACDINH + '")', 'err'); return; }
      const thieu = mkThieu(np);
      if (thieu.length) { log('Mật khẩu mới chưa đạt, còn thiếu: ' + thieu.join(', '), 'err'); return; }
      if (!confirm('Đổi mật khẩu của "' + ten + '" (đăng nhập: ' + user + ') sang:\n\n' + np +
        '\n\nTiện ích sẽ reset về ' + MK_MACDINH + ' trước rồi đổi sang mật khẩu trên. Tiếp tục?')) return;
      busy(true);
      try {
        log('B1: reset về ' + MK_MACDINH + '...');
        await resetDefault(ma, mapb);
        log('B2: đổi sang mật khẩu mới...');
        const r = await changePw(user, MK_MACDINH, np);
        if (r === '0') log('✅ Đã đổi mật khẩu thành công cho ' + user, 'ok');
        else log('⚠ Đã reset về ' + MK_MACDINH + ' nhưng đổi sang mật khẩu mới KHÔNG thành công (kiểm tra lại "Tên đăng nhập" / Số CMT). Sửa rồi thử lại.', 'err');
      } catch (e) { log('❌ Lỗi: ' + e.message + ' (mật khẩu có thể đang ở ' + MK_MACDINH + ')', 'err'); }
      busy(false);
    });

    // Tô ✔ / ✖ từng ràng buộc khi gõ; chưa đạt đủ thì khóa nút Đổi (nút Reset vẫn dùng được)
    let isBusy = false;
    function syncRules() {
      const np = q('.bmk-new').value;
      overlay.querySelectorAll('.bmk-rule').forEach((el, i) => {
        const ok = MK_RULES[i][1](np);
        el.classList.toggle('ok', ok);
        el.firstElementChild.textContent = ok ? '✔' : '✖';
      });
      const bt = q('.bmk-change');
      bt.disabled = isBusy || mkThieu(np).length > 0;
      bt.title = isBusy || !bt.disabled ? '' : 'Mật khẩu mới chưa đạt đủ ràng buộc';
    }
    function busy(on) { isBusy = on; if (!overlay) return; q('.bmk-reset').disabled = on; q('.bmk-new').disabled = on; syncRules(); }
    q('.bmk-new').addEventListener('input', syncRules);
    syncRules();
    q('.bmk-new').focus();
  }

  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // ---- Chèn nút 🔑 vào từng dòng lưới (đặt bên TRÁI để luôn thấy, không phụ thuộc bề ngang màn hình) ----
  const firstCell = rowEl => Array.from(rowEl.querySelectorAll('[role="gridcell"]')).find(c => getComputedStyle(c).display !== 'none');
  function injectRow(rowEl) {
    const m = rowEl.id && rowEl.id.match(/^row(\d+)list_nhanvien$/);
    if (!m) return;
    const d = rowData(m[1]);
    // bỏ qua dòng gốc đơn vị / dòng không phải nhân viên cá nhân (không có mã số)
    if (!d || !/^\d+$/.test(String(d.MA_NHANVIEN))) { const old = rowEl.querySelector('.bhyt-mk-btn'); if (old) old.remove(); return; }
    let btn = rowEl.querySelector('.bhyt-mk-btn');
    if (!btn) {
      btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'bhyt-mk-btn';
      btn.textContent = '🔑';
      btn.title = 'Đổi mật khẩu nhanh / reset về ' + MK_MACDINH;
      rowEl.appendChild(btn);
      btn.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); const dd = rowData(btn.dataset.idn); if (dd) openPopup(dd); });
    }
    btn.dataset.idn = m[1];
    // đẩy nội dung ô đầu tiên (Họ tên) sang phải để nút không che chữ
    const c = firstCell(rowEl);
    const inner = c && c.querySelector('div');
    if (inner && !inner.dataset.bhytPad) { inner.dataset.bhytPad = '1'; inner.style.paddingLeft = '26px'; }
  }
  function injectAll() {
    const rows = document.querySelectorAll(GRID + ' [role="row"][id^="row"]');
    rows.forEach(injectRow);
    shiftHeader();
  }
  // Đẩy tiêu đề cột đầu tiên sang phải + đặt nhãn 🔑 cho khớp phần chừa chỗ nút
  function shiftHeader() {
    const hdr = Array.from(document.querySelectorAll(GRID + ' [role="columnheader"]')).find(h => getComputedStyle(h).display !== 'none');
    if (!hdr || hdr.dataset.bhytPad) return;
    hdr.dataset.bhytPad = '1';
    const lbl = hdr.querySelector('span') || hdr.querySelector('div > div') || hdr.firstElementChild;
    if (lbl) lbl.style.paddingLeft = '26px';
    const tag = document.createElement('span');
    tag.className = 'bhyt-mk-hdr';
    tag.textContent = '🔑';
    tag.title = 'Cột đổi mật khẩu nhanh';
    hdr.appendChild(tag);
  }

  function start() {
    if (!window.jQuery || !document.getElementById('list_nhanvien')) return false;
    const cont = document.querySelector(GRID + ' .jqx-grid-content');
    if (!cont) return false;
    injectAll();
    const mo = new MutationObserver(() => injectAll());
    mo.observe(cont, { childList: true, subtree: true });
    // phòng khi lưới nạp lại dữ liệu mà không thay DOM cha
    try { window.jQuery(GRID).on('bindingcomplete pagechanged sort filter', () => setTimeout(injectAll, 50)); } catch (_) {}
    return true;
  }

  const iv = setInterval(() => { if (start()) clearInterval(iv); }, 1000);
  start();

  const style = document.createElement('style');
  style.textContent =
    // z-index phải cao hơn ô lưới jqxGrid (~800) nếu không nút bị ô đè mất
    '.bhyt-mk-btn { position: absolute; left: 2px; top: 3px; z-index: 1500; padding: 0 3px; height: 21px; line-height: 19px;' +
    ' font-size: 13px; cursor: pointer; background: #fff; border: 1px solid #1d6f42; border-radius: 3px; opacity: .9; }' +
    '.bhyt-mk-btn:hover { opacity: 1; background: #e8f5e9; }' +
    '.bhyt-mk-hdr { position: absolute; left: 4px; top: 50%; transform: translateY(-50%); font-size: 12px; z-index: 5; }' +
    '#bhyt-mk-overlay { position: fixed; inset: 0; z-index: 2147483000; background: rgba(0,0,0,.35); display: flex; align-items: center; justify-content: center; }' +
    '#bhyt-mk-dialog { width: 380px; max-width: 92vw; background: #fff; border-radius: 6px; font: 13px Arial; box-shadow: 0 6px 24px rgba(0,0,0,.4); overflow: hidden; }' +
    '#bhyt-mk-dialog .bmk-h { background: #1d6f42; color: #fff; padding: 8px 12px; font-weight: bold; position: relative; }' +
    '#bhyt-mk-dialog .bmk-h small { font-weight: normal; opacity: .8; }' +
    '#bhyt-mk-dialog .bmk-x { position: absolute; right: 10px; top: 7px; cursor: pointer; }' +
    '#bhyt-mk-dialog .bmk-b { padding: 12px; }' +
    '#bhyt-mk-dialog .bmk-info { margin-bottom: 10px; }' +
    '#bhyt-mk-dialog label { display: block; margin: 8px 0 2px; font-weight: bold; }' +
    '#bhyt-mk-dialog input { width: 100%; box-sizing: border-box; padding: 5px 7px; border: 1px solid #aaa; border-radius: 3px; font-size: 13px; }' +
    '#bhyt-mk-dialog .bmk-note { color: #777; font-size: 11px; margin: 2px 0 4px; }' +
    '#bhyt-mk-dialog .bmk-act { margin-top: 12px; display: flex; gap: 8px; }' +
    '#bhyt-mk-dialog .bmk-act button { flex: 1; padding: 7px 6px; font-weight: bold; border-radius: 4px; cursor: pointer; border: 1px solid #145a32; }' +
    '#bhyt-mk-dialog .bmk-reset { background: #f3e5f5; border-color: #6a1b9a; color: #4a148c; }' +
    '#bhyt-mk-dialog .bmk-change { background: #1d6f42; color: #fff; }' +
    '#bhyt-mk-dialog .bmk-act button:disabled { opacity: .5; cursor: not-allowed; }' +
    '#bhyt-mk-dialog .bmk-rules { margin-top: 8px; padding: 8px 10px; background: #f1f1f1; border-radius: 3px; font-size: 12px; }' +
    '#bhyt-mk-dialog .bmk-rule { margin-top: 4px; color: #c62828; }' +
    '#bhyt-mk-dialog .bmk-rule.ok { color: #1d6f42; }' +
    '#bhyt-mk-dialog .bmk-rule i { display: inline-block; width: 22px; font-style: normal; }' +
    '#bhyt-mk-dialog .bmk-log { margin-top: 10px; min-height: 18px; font-size: 12px; }' +
    '#bhyt-mk-dialog .bmk-log .ok { color: #1d6f42; font-weight: bold; }' +
    '#bhyt-mk-dialog .bmk-log .err { color: #c62828; font-weight: bold; }';
  (document.head || document.documentElement).appendChild(style);
})();
