// =====================================================================
// QLVBĐH Đà Nẵng – LƯU KẾT THÚC HÀNG LOẠT văn bản cũ trong mục "Chưa xử lý"
// - Chạy trên trang qlvbdh.danang.gov.vn (mục Xử lý công việc), dùng phiên đăng nhập sẵn có.
// - Lọc văn bản có ngày nhận (ngayGui) cũ hơn N ngày (mặc định 30), xem trước rồi mới lưu.
// - Gọi đúng API của nút "Lưu kết thúc nhiều" trên web: POST /major/xuly/luuketthucnhieu
//   { noiDung, mapXuLyId:{xuLyId:loaiCongViec}, mapXuLyIdHSCV:{xuLyId:''}, loaiDanhSach, mapXuLyIdVersion:[{xuLyId,version}] }
//   Lỗi cả lô -> thử từng văn bản bằng /major/xuly/luuketthuc (API của nút Lưu kết thúc 1 văn bản).
// - Luôn "Thử 1 văn bản" trước; nút lưu tất cả phải bấm 2 lần trong 10 giây. Có nút Dừng.
// - Không mở chi tiết văn bản (mở chi tiết sẽ đánh dấu đã đọc).
// =====================================================================
(() => {
  if (window.__qlvbKetThuc) return;
  window.__qlvbKetThuc = true;

  const H = { 'Content-Type': 'application/json', 'Accept': 'application/json', 'X-Working-Index': '0' };
  const LO = 20;              // số văn bản mỗi lô
  const LDS_CHUA = '10';      // loaiDanhSach của timkiem cho mục Chưa xử lý
  const LDS_LUU = '1';        // loaiDanhSach gửi kèm khi lưu kết thúc (giống tiện ích Telegram)
  const KEY = 'qlvbKetThucCfg';
  const ND_MAC_DINH = 'Đã nắm thông tin và thực hiện!'; // nội dung bắt buộc của web, điền sẵn

  let items = [];             // văn bản đủ điều kiện sau khi quét
  let running = false, stopReq = false, armAt = 0;

  // ---------- tiện ích ----------
  const pad = n => String(n).padStart(2, '0');
  const fmt = d => pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + '/' + d.getFullYear();
  function parseNgay(s) { // "dd/MM/yyyy HH:mm:ss" hoặc "yyyy-MM-dd HH:mm:ss"
    s = String(s || '').trim();
    let m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
    if (m) return new Date(+m[3], +m[2] - 1, +m[1], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
    m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/);
    if (m) return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
    return null;
  }
  const one = s => String(s || '').replace(/\s+/g, ' ').trim();
  const esc = s => one(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  async function api(path, body) {
    const res = await fetch(path, { method: 'POST', credentials: 'include', headers: H, body: JSON.stringify(body) });
    const text = await res.text();
    let j = null;
    try { j = JSON.parse(text); } catch (_) { }
    if (res.status === 401 || (j && j.errorCode === 401) || (!j && /<html|đăng nhập|login/i.test(text))) throw new Error('Hết phiên đăng nhập QLVBĐH – đăng nhập lại rồi quét lại');
    if (!j) throw new Error('HTTP ' + res.status + ': ' + one(text).slice(0, 120));
    return j;
  }
  async function listPage(page, toDate) {
    const j = await api('/major/xuly/timkiem', {
      page, pageSize: 200, loaiDanhSach: LDS_CHUA, ngayXuLyFrom: '01/01/2000', ngayXuLyTo: toDate,
      loaiCongViec: -1, loaiSapXep: 0, kieuSapXep: 0, treHan: false, timGanDung: true, isXuLyGap: 0, isVanBanQD28: 0, laHoSoKyGiay: -1
    });
    if (j.errorCode !== 0) throw new Error('Đọc danh sách lỗi: ' + (j.errorMessage || j.errorCode));
    return j.result || {};
  }
  // Lấy toàn bộ văn bản Chưa xử lý có ngày nhận trước mốc
  async function fetchOld(days, onProg) {
    const cut = new Date(); cut.setHours(0, 0, 0, 0); cut.setDate(cut.getDate() - days);
    const toDate = fmt(cut); // máy chủ lọc theo ngày nhận (tính cả ngày toDate), lọc lại chính xác ở dưới
    const first = await listPage(1, toDate);
    const total = (first.pagination && first.pagination.total) || 0;
    let all = first.data || [];
    const pages = Math.ceil(total / 200);
    for (let p = 2; p <= pages; p++) {
      if (stopReq) break;
      onProg && onProg('Đang đọc danh sách: trang ' + p + '/' + pages + '…');
      all = all.concat((await listPage(p, toDate)).data || []);
    }
    const seen = new Set();
    return all.filter(x => {
      const id = x.xuLyId || x.id;
      if (!id || seen.has(id)) return false;
      seen.add(id);
      const d = parseNgay(x.ngayGui) || parseNgay(x.ngayDen);
      return d && d < cut && !x.isLuuKetThuc;
    });
  }
  async function luuNhieu(batch, noiDung) {
    const mapXuLyId = {}, mapXuLyIdHSCV = {};
    batch.forEach(x => { mapXuLyId[x.xuLyId] = x.loaiCongViec != null ? x.loaiCongViec : 0; mapXuLyIdHSCV[x.xuLyId] = ''; });
    return api('/major/xuly/luuketthucnhieu', {
      noiDung, mapXuLyId, mapXuLyIdHSCV, loaiDanhSach: LDS_LUU,
      mapXuLyIdVersion: batch.map(x => ({ xuLyId: x.xuLyId, version: x.version || 0 }))
    });
  }
  async function luuMot(x, noiDung) {
    return api('/major/xuly/luuketthuc', {
      noiDung, xuLyId: x.xuLyId, loaiCongViec: x.loaiCongViec || 0,
      hoSoCongViecIdCur: '', hoSoCongViecVBTLId: '', loaiDanhSach: LDS_LUU, version: x.version
    });
  }

  // ---------- giao diện ----------
  const css = `
  #qkt-btn{position:fixed;right:18px;bottom:18px;z-index:99999;background:#0b6e4f;color:#fff;border:0;border-radius:22px;padding:9px 15px;font:600 13px Arial;box-shadow:0 2px 8px rgba(0,0,0,.3);cursor:pointer}
  #qkt-panel{position:fixed;right:18px;bottom:64px;z-index:99999;width:520px;max-height:76vh;display:none;flex-direction:column;background:#fff;border:1px solid #9bb;border-radius:8px;box-shadow:0 4px 18px rgba(0,0,0,.3);font:13px Arial;color:#222}
  #qkt-panel .h{background:#0b6e4f;color:#fff;padding:8px 12px;font-weight:700;border-radius:8px 8px 0 0;display:flex;justify-content:space-between}
  #qkt-panel .h span{cursor:pointer}
  #qkt-panel .b{padding:10px 12px;overflow:auto}
  #qkt-panel label{display:block;margin:4px 0}
  #qkt-panel input[type=number]{width:60px}
  #qkt-panel textarea{width:100%;box-sizing:border-box;height:46px}
  #qkt-panel button{margin:6px 6px 0 0;padding:5px 10px;border:1px solid #888;border-radius:4px;background:#f4f4f4;cursor:pointer}
  #qkt-panel button.go{background:#c0392b;color:#fff;border-color:#a00}
  #qkt-panel button.arm{background:#ff9800;color:#000}
  #qkt-panel button:disabled{opacity:.5;cursor:default}
  #qkt-msg{margin-top:8px;padding:6px;background:#f6f8f8;border-radius:4px;white-space:pre-wrap}
  #qkt-list{margin-top:6px;max-height:34vh;overflow:auto;border-top:1px solid #ddd}
  #qkt-list div{padding:3px 0;border-bottom:1px dotted #ddd;font-size:12px}
  #qkt-list b{color:#0b6e4f}`;
  function build() {
    if (document.getElementById('qkt-btn')) return;
    const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
    const btn = document.createElement('button'); btn.id = 'qkt-btn'; btn.textContent = '🗂 Kết thúc VB cũ';
    const pn = document.createElement('div'); pn.id = 'qkt-panel';
    pn.innerHTML = `<div class="h">Lưu kết thúc văn bản cũ (Chưa xử lý)<span id="qkt-x">✖</span></div>
      <div class="b">
        <label>Văn bản nhận cách đây hơn <input id="qkt-days" type="number" min="1" value="30"> ngày</label>
        <label>Nội dung lưu kết thúc:<textarea id="qkt-nd"></textarea></label>
        <button id="qkt-scan">🔍 Quét</button><button id="qkt-test" disabled>Thử 1 văn bản</button><button id="qkt-all" class="go" disabled>Lưu kết thúc tất cả</button><button id="qkt-stop" disabled>⏹ Dừng</button>
        <div id="qkt-msg">Bấm Quét để xem danh sách (chỉ đọc, chưa lưu gì).</div>
        <div id="qkt-list"></div>
      </div>`;
    document.body.appendChild(btn); document.body.appendChild(pn);
    const $ = id => document.getElementById(id);
    btn.onclick = () => { pn.style.display = pn.style.display === 'flex' ? 'none' : 'flex'; };
    $('qkt-x').onclick = () => { pn.style.display = 'none'; };
    chrome.storage.local.get(KEY).then(o => {
      const c = o[KEY] || {};
      $('qkt-days').value = c.days || 30;
      $('qkt-nd').value = (c.noiDung && c.noiDung !== 'Đã xem, lưu để biết.') ? c.noiDung : ND_MAC_DINH;
    }).catch(() => { $('qkt-nd').value = ND_MAC_DINH; });
    const save = () => chrome.storage.local.set({ [KEY]: { days: +$('qkt-days').value || 30, noiDung: $('qkt-nd').value } }).catch(() => { });
    $('qkt-days').onchange = () => { save(); items = []; refresh(); };
    $('qkt-nd').onchange = save;

    const msg = t => { $('qkt-msg').textContent = t; };
    function refresh() {
      $('qkt-scan').disabled = running;
      $('qkt-test').disabled = running || !items.length;
      $('qkt-all').disabled = running || !items.length;
      $('qkt-stop').disabled = !running;
      $('qkt-all').textContent = 'Lưu kết thúc tất cả (' + items.length + ')';
      $('qkt-all').classList.remove('arm');
    }
    function showList() {
      const max = 300;
      $('qkt-list').innerHTML = items.slice(0, max).map((x, i) =>
        `<div>${i + 1}. <b>${esc(x.soKyHieu || '')}</b> ${esc(x.ngayGui)} – ${esc(x.tenCoQuanBanHanh || x.tenNguoiChuyen || '')}<br>${esc(x.trichYeu || x.tenXuLy).slice(0, 160)}</div>`).join('') +
        (items.length > max ? `<div>… và ${items.length - max} văn bản nữa</div>` : '');
    }
    const noiDung = () => { if (!one($('qkt-nd').value)) $('qkt-nd').value = ND_MAC_DINH; return one($('qkt-nd').value).slice(0, 2000); };

    $('qkt-scan').onclick = async () => {
      running = true; stopReq = false; refresh(); msg('Đang đọc danh sách…');
      try {
        const days = Math.max(1, +$('qkt-days').value || 30);
        items = await fetchOld(days, msg);
        // cũ nhất trước
        items.sort((a, b) => (parseNgay(a.ngayGui) || 0) - (parseNgay(b.ngayGui) || 0));
        showList();
        msg(items.length
          ? `Có ${items.length} văn bản nhận trước ${days} ngày (từ ${one(items[0].ngayGui).slice(0, 10)} đến ${one(items[items.length - 1].ngayGui).slice(0, 10)}): ` +
            `${items.filter(x => +x.loaiCongViec === 1).length} văn bản, ${items.filter(x => +x.loaiCongViec !== 1).length} công việc (tự lưu riêng từng loại).\nNên bấm "Thử 1 văn bản" trước, kiểm tra trên web, rồi mới lưu tất cả.`
          : 'Không có văn bản nào nhận trước ' + days + ' ngày.');
      } catch (e) { msg('Lỗi: ' + (e.message || e)); }
      running = false; refresh();
    };

    async function run(list) {
      const nd = noiDung();
      if (!nd) { msg('Nhập nội dung lưu kết thúc trước.'); return; }
      save();
      running = true; stopReq = false; refresh();
      let ok = 0, fail = 0; const errs = [];
      const done = new Set();
      // Web chỉ cho lưu kết thúc nhiều khi cùng loại (cùng loaiCongViec) -> chia lô theo từng loại
      const groups = {};
      list.forEach(x => { const k = String(x.loaiCongViec != null ? x.loaiCongViec : 0); (groups[k] = groups[k] || []).push(x); });
      const batches = [];
      Object.values(groups).forEach(g => { for (let i = 0; i < g.length; i += LO) batches.push(g.slice(i, i + LO)); });
      let sent = 0;
      for (const batch of batches) {
        if (stopReq) break;
        sent += batch.length;
        msg(`Đang lưu kết thúc ${sent}/${list.length}… (thành công ${ok}, lỗi ${fail})`);
        let j = null;
        try { j = await luuNhieu(batch, nd); } catch (e) { if (/Hết phiên/.test(e.message)) { errs.push(e.message); break; } j = { errorCode: -1, errorMessage: e.message }; }
        if (j.errorCode === 0) { ok += batch.length; batch.forEach(x => done.add(x.xuLyId)); }
        else {
          // cả lô lỗi -> thử từng văn bản
          for (const x of batch) {
            if (stopReq) break;
            try {
              const r = await luuMot(x, nd);
              if (r.errorCode === 0) { ok++; done.add(x.xuLyId); }
              else { fail++; errs.push((x.soKyHieu || x.xuLyId) + ': ' + (r.errorMessage || r.errorCode)); }
            } catch (e) { fail++; errs.push((x.soKyHieu || x.xuLyId) + ': ' + e.message); if (/Hết phiên/.test(e.message)) { stopReq = true; } }
          }
        }
        await sleep(300);
      }
      items = items.filter(x => !done.has(x.xuLyId));
      showList();
      // đọc lại để xác nhận
      let left = '';
      try {
        const days = Math.max(1, +$('qkt-days').value || 30);
        const again = await fetchOld(days);
        const still = list.filter(x => done.has(x.xuLyId) && again.some(y => y.xuLyId === x.xuLyId)).length;
        left = `\nĐọc lại: còn ${again.length} văn bản cũ trong Chưa xử lý` + (still ? ` (⚠ ${still} văn bản báo thành công nhưng vẫn còn)` : '') + '.';
        items = again; showList();
      } catch (e) { left = '\nKhông đọc lại được: ' + e.message; }
      msg(`${stopReq ? 'Đã dừng. ' : 'Xong. '}Lưu kết thúc thành công ${ok}, lỗi ${fail}.${left}` + (errs.length ? '\nLỗi:\n' + errs.slice(0, 10).join('\n') : ''));
      running = false; refresh();
    }

    $('qkt-test').onclick = () => { if (items.length) run(items.slice(0, 1)); };
    $('qkt-all').onclick = () => {
      const now = performance.now();
      if (now - armAt > 10000) {
        armAt = now; $('qkt-all').classList.add('arm');
        $('qkt-all').textContent = `Bấm lần nữa để lưu kết thúc ${items.length} văn bản`;
        setTimeout(() => { if (!running && performance.now() - armAt >= 10000) refresh(); }, 10100);
        return;
      }
      armAt = 0; run(items.slice());
    };
    $('qkt-stop').onclick = () => { stopReq = true; msg('Đang dừng sau lô hiện tại…'); };
    refresh();
  }

  // Trang là SPA: chỉ hiện nút ở mục Xử lý công việc
  function tick() {
    const show = /xu-ly-cong-viec|XU_LY_CONG_VIEC/i.test(location.pathname);
    if (show && document.body) build();
    const b = document.getElementById('qkt-btn');
    if (b) b.style.display = show ? '' : 'none';
    if (!show) { const p = document.getElementById('qkt-panel'); if (p) p.style.display = 'none'; }
  }
  tick();
  setInterval(tick, 1500);
})();
