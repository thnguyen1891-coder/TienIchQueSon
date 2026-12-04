// Chỉ định cận lâm sàng (Xét nghiệm / Chẩn đoán hình ảnh / Thủ thuật - phẫu thuật - VLTL) - trang khambenhnoitru
// Thao tác giống làm tay trên HIS:
//  Chọn phiếu điều trị -> Sửa -> "Chỉ định CLS" -> (Xét nghiệm | Chẩn đoán hình ảnh | Thủ thuật phẩu thuật VLTL)
//  -> chọn Phòng (CĐHA) / Loại (TTPT) -> Thêm (HIS tạo số phiếu) -> tick dịch vụ -> Lưu -> Đóng ... -> Đóng -> Lưu phiếu điều trị
// Danh mục mã DVKT / tên DVKT lấy qua đường HIS dùng để nạp lưới dịch vụ (chỉ đọc, số phiếu giả).
// Lưu ý HIS: Loại TTPT phải chọn TRƯỚC khi Thêm (đổi sau Thêm lưới không nạp lại);
//           Thêm là HIS tạo phiếu ngay -> không tick được dịch vụ nào thì Xóa phiếu rỗng.
(() => {
  'use strict';
  if (window.__bhytClsCd) return;
  window.__bhytClsCd = true;

  const DVTT = '49008';
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const $id = id => document.getElementById(id);
  const norm = s => String(s || '').normalize('NFC').replace(/\s+/g, ' ').trim().toUpperCase();
  const fold = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
  const shown = el => !!el && el.isConnected && !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length)
    && getComputedStyle(el).visibility !== 'hidden' && getComputedStyle(el).display !== 'none';
  const esc = s => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  const money = v => (+v || 0).toLocaleString('vi-VN');
  let running = false, stop = false;

  async function waitFor(fn, timeout, step = 150) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      if (stop) throw new Error('Đã dừng');
      const v = fn();
      if (v) return v;
      await sleep(step);
    }
    return fn() || null;
  }
  function popup() {
    const c = $id('popup_container');
    if (!shown(c)) return null;
    return { text: ($id('popup_message')?.textContent || c.textContent || '').replace(/\s+/g, ' ').trim(), ok: $id('popup_ok'), cancel: $id('popup_cancel') };
  }
  async function closePopup(useOk = true) {
    const p = popup();
    if (!p) return '';
    const b = useOk ? p.ok : (p.cancel || p.ok);
    if (b) b.click();
    await waitFor(() => !popup(), 3000, 100);
    return p.text;
  }
  const setSel = (id, v) => { const s = $id(id); if (s && s.value !== v) { s.value = v; s.dispatchEvent(new Event('change', { bubbles: true })); } };

  // ---- 3 loại CLS: id nút / lưới / cột trên HIS ----
  const TYPES = {
    xn: { label: 'Xét nghiệm', short: 'XN', open: 'xetnghiem_bt', them: 'them_xn', luu: 'luu_xn', xoa: 'xoa_xn', dong: 'dong_xn',
      grids: ['list_xn_bhyt', 'list_xn_yeucau'], phieu: 'list_xn_phieu', chon: 'list_xn_chon', so: 'sophieuxn', grpSel: 'phongxn', soCol: 'SO_PHIEU_XN',
      ma: 'MA_XN', ten: 'TEN_XN', loai: 'TEN_LOAI_XN', gia: 'GIA_XN' },
    cdha: { label: 'Chẩn đoán hình ảnh', short: 'CĐHA', open: 'cdha_bt', them: 'them_cdha', luu: 'luu_cdha', xoa: 'xoa_cdha', dong: 'dong_cdha',
      grids: ['list_cdha_bhyt', 'list_cdha_yeucau'], phieu: 'list_cdha_phieu', chon: 'list_cdha_chon', so: 'sophieucdha', grpSel: 'phongcdha', soCol: 'SO_PHIEU_CDHA',
      ma: 'MA_CDHA', ten: 'TEN_CDHA', loai: 'TEN_LOAI_CDHA', gia: 'GIA_CDHA' },
    tt: { label: 'Thủ thuật - PT - VLTL', short: 'TT', open: 'ttpt_bt', them: 'them_ttpt', luu: 'luu_ttpt', xoa: 'xoa_ttpt', dong: 'dong_ttpt',
      grids: ['list_ttpt_bhyt', 'list_ttpt_yeucau'], phieu: 'list_ttpt_phieu', chon: 'list_ttpt_chon', so: 'sophieuttpt', grpSel: 'loaittpt', soCol: 'SO_PHIEU_DICHVU',
      ma: 'MA_DV', ten: 'TEN_DV', loai: 'TEN_LOAIHINH', gia: 'GIA_DV' }
  };
  const TT_LOAI = ['TT', 'PT', 'VLTL', 'SAN']; // bỏ "KHÔNG SỬ DỤNG", "Thăm dò chức năng (không dùng)"

  // ---- Danh mục DVKT (chỉ đọc) ----
  const conv = a => encodeURIComponent(a.join('```'));
  function ctx() {
    const svv = String($id('sovaovien')?.value || '').trim(), dt = String($id('sovaovien_dt')?.value || '').trim();
    const gs = $id('gioitinh');
    const gt = gs && gs.selectedIndex >= 0 ? gs.options[gs.selectedIndex].text.trim() : '';
    return { svv, dt, gt, name: String($id('hoten')?.value || '').trim() };
  }
  const opts = id => Array.from($id(id)?.options || []).map(o => ({ v: o.value, t: o.text.trim() })).filter(o => o.v);
  async function getJson(u) {
    const r = await fetch(u, { credentials: 'include' });
    const j = JSON.parse(await r.text());
    return Array.isArray(j) ? j : (j && j.rows) || [];
  }
  let catalog = null, catKey = '';
  async function loadCatalog(c) {
    const gt = encodeURIComponent(c.gt || 'Nam');
    const jobs = [];
    for (const o of opts('phongxn')) jobs.push(['xn', o, `noitru_xetnghiem_hienthiluoi_svv?url=${conv(['false', DVTT, 'x', '0', o.v, c.svv, c.dt])}&phan_loai_gioi_tinh=${gt}&nguonngoai=1`]);
    for (const o of opts('phongcdha')) jobs.push(['cdha', o, `noitru_cdha_hienthiluoi_svv?url=${conv(['false', DVTT, 'x', o.v, '0', c.svv, c.dt])}&phan_loai_gioi_tinh=${gt}`]);
    for (const o of opts('loaittpt').filter(o => TT_LOAI.includes(o.v))) jobs.push(['tt', o, `noitru_ttpt_hienthiluoi_svv?url=${conv(['false', DVTT, 'x', o.v, '0', '0', '0', c.svv, c.dt])}&phan_loai_gioi_tinh=${gt}`]);
    const out = [], seen = new Set(), errs = [];
    await Promise.all(jobs.map(async ([t, o, u]) => {
      const T = TYPES[t];
      try {
        for (const r of await getJson(u)) {
          const ma = String(r[T.ma] ?? '').trim();
          if (!ma) continue;
          const k = `${t}|${o.v}|${ma}`;
          if (seen.has(k)) continue;
          seen.add(k);
          const ten = String(r[T.ten] || r.TEN_HIEN_THI || '').trim();
          out.push({ k, t, grp: o.v, grpName: o.t, ma, dmdc: String(r.MA_DICHVU_KYTHUAT_DMDC || r.MABAOCAO || '').trim(),
            ten, loai: String(r[T.loai] || r.TEN_LOAI_DV || '').trim(), gia: +r.GIA_BHYT || +r[T.gia] || 0 });
        }
      } catch (e) { errs.push(`${T.short} ${o.t}: ${e.message}`); }
    }));
    out.forEach(x => { x.f = fold(`${x.dmdc} ${x.ten} ${x.loai}`); });
    out.sort((a, b) => a.t.localeCompare(b.t) || a.ten.localeCompare(b.ten, 'vi'));
    return { items: out, errs };
  }

  // ---- Phiếu điều trị ----
  const parseDmy = s => { const m = /(\d{2})\/(\d{2})\/(\d{4})/.exec(String(s || '')); return m ? new Date(+m[3], +m[2] - 1, +m[1]) : null; };
  const cell = (tr, col) => (tr.querySelector(`td[aria-describedby="list_phieudieutri_${col}"]`)?.textContent || '').trim();
  const pdtRows = () => Array.from(document.querySelectorAll('#list_phieudieutri tr.jqgrow'))
    .map(tr => ({ tr, ngay: cell(tr, 'NGAY_LAP'), stt: cell(tr, 'STT_DIEUTRI') }))
    .filter(x => parseDmy(x.ngay) && x.stt);
  function leftTab(text) {
    const grid = $id('gbox_list_benhnhan');
    for (let box = grid && grid.parentElement, i = 0; box && i < 6; box = box.parentElement, i++) {
      const a = Array.from(box.querySelectorAll('a')).find(x => x.textContent.trim() === text && shown(x));
      if (a) return a;
    }
    return null;
  }
  async function pickPdt(stt) {
    const tab = leftTab('Phiếu điều trị');
    if (tab) { tab.click(); await sleep(500); }
    const x = pdtRows().find(r => r.stt === stt);
    if (!x) throw new Error(`Không thấy phiếu ${stt} trong danh sách phiếu điều trị`);
    if (String($id('solapphieu')?.value || '').trim() === stt && x.tr.getAttribute('aria-selected') === 'true') return;
    const td = Array.from(x.tr.cells).find(shown) || x.tr.cells[0];
    try { x.tr.scrollIntoView({ block: 'center' }); } catch (_) {}
    td.click();
    if (!await waitFor(() => String($id('solapphieu')?.value || '').trim() === stt, 10000, 150)) throw new Error(`Chọn phiếu ${stt} nhưng HIS chưa nạp`);
    await sleep(1200);
  }

  // ---- Lưới trong hộp CLS ----
  const rowsOf = g => Array.from(document.querySelectorAll(`#${g} tr.jqgrow`));
  const gcell = (tr, g, col) => (tr.querySelector(`td[aria-describedby="${g}_${col}"]`)?.textContent || '').trim();
  async function stableRows(g, minMs = 900, timeout = 10000) {
    let n = -1, since = Date.now();
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      if (stop) throw new Error('Đã dừng');
      const k = rowsOf(g).length;
      const loading = shown($id(`load_${g}`));
      if (k !== n || loading) { n = k; since = Date.now(); } else if (Date.now() - since >= minMs) break;
      await sleep(150);
    }
    return rowsOf(g).length;
  }
  // Mã DV đã chỉ định trên các phiếu CLS sẵn có của phiếu điều trị này (bấm từng phiếu -> đọc lưới "đã chọn")
  const soOf = (T, r) => gcell(r, T.phieu, T.soCol);
  // Bấm 1 phiếu CLS trong lưới "Phiếu" -> chờ lưới "đã chọn" nạp nội dung phiếu đó
  async function openPhieu(T, so) {
    const r = rowsOf(T.phieu).find(x => soOf(T, x) === so);
    if (!r) return false;
    (Array.from(r.cells).find(shown) || r.cells[0]).click();
    await sleep(500);
    await stableRows(T.chon, 800, 6000);
    return true;
  }
  async function existingCodes(T) {
    const codes = new Map();
    for (const so of rowsOf(T.phieu).map(r => soOf(T, r))) {
      if (!await openPhieu(T, so)) continue;
      for (const c of rowsOf(T.chon)) codes.set(gcell(c, T.chon, T.ma), so);
    }
    return codes;
  }
  // Chờ Lưu xong: tự bấm Đồng ý các hộp hỏi "bạn có muốn tiếp tục"; báo lỗi nếu HIS cảnh báo rồi không lưu
  async function saveAndWait(T, log) {
    $id(T.luu).click();
    const msgs = [];
    let lastPop = 0;
    const ok = await waitFor(() => {
      const p = popup();
      if (p) { msgs.push(p.text); (p.ok || p.cancel)?.click(); lastPop = Date.now(); return null; }
      if ($id(T.luu).disabled) return 'ok';
      // HIS báo (VD "Chỉ định CLS trái ngày đang bị khóa") rồi không lưu
      return lastPop && Date.now() - lastPop > 3500 ? 'fail' : null;
    }, 20000, 200);
    msgs.forEach(m => log(`      HIS báo: "${m}"`));
    if (ok !== 'ok') throw new Error(`${T.label}: bấm Lưu nhưng HIS chưa lưu (${msgs.join(' | ') || 'quá 20 giây'})`);
  }
  async function deletePhieu(T, so, log) {
    await openPhieu(T, so);
    $id(T.xoa).click();
    const p = await waitFor(() => popup(), 5000, 150);
    if (p && /xóa/i.test(p.text) && p.text.includes(so)) { await closePopup(true); await sleep(600); await closePopup(true); log(`      Đã xóa phiếu rỗng ${so}`); }
    else if (p) { await closePopup(false); log(`      ⚠ Không xóa được phiếu rỗng ${so} - xóa tay`); }
  }

  // 1 nhóm (cùng phòng / cùng loại) -> 1 phiếu CLS
  async function orderGroup(T, grp, items, log) {
    setSel(T.grpSel, grp);
    await sleep(500);
    const soOld = $id(T.so)?.value || '';
    const nOld = rowsOf(T.phieu).length;
    const gSig = () => T.grids.map(g => rowsOf(g).length + ':' + rowsOf(g).slice(0, 3).map(x => gcell(x, g, T.ma)).join(',')).join('|');
    const sigOld = gSig();
    $id(T.them).click();
    const r = await waitFor(() => (popup() && 'popup') || ((($id(T.so)?.value || '') !== soOld || rowsOf(T.phieu).length > nOld) && !$id(T.luu).disabled && 'ok'), 15000, 150);
    if (r === 'popup') throw new Error(`${T.label}: bấm Thêm, HIS báo "${await closePopup(true)}"`);
    if (!r) throw new Error(`${T.label}: bấm Thêm nhưng HIS chưa tạo phiếu`);
    const so = $id(T.so).value;
    await waitFor(() => gSig() !== sigOld, 5000, 150); // lưới DV nạp lại cho phiếu mới
    let g = T.grids[0];
    await stableRows(g, 900, 15000);
    if (!rowsOf(g).length && T.grids[1] && rowsOf(T.grids[1]).length) g = T.grids[1];
    const ticked = [], miss = [];
    for (const it of items) {
      const tr = rowsOf(g).find(x => gcell(x, g, T.ma) === it.ma);
      const cb = tr && tr.querySelector('input[type=checkbox]');
      if (!cb) { miss.push(it); continue; }
      if (!cb.checked) cb.click();
      await sleep(150);
      if (!cb.checked) { miss.push(it); continue; }
      ticked.push(it);
    }
    miss.forEach(it => log(`      ⚠ Không thấy trên lưới HIS: ${it.dmdc} ${it.ten}`));
    if (!ticked.length) { log(`    Phiếu ${so}: không tick được dịch vụ nào`); await deletePhieu(T, so, log); return { ok: [], miss }; }
    await saveAndWait(T, log);
    // Kiểm tra: mở lại đúng phiếu vừa lưu, đọc lưới "đã chọn"
    const want = new Set(ticked.map(x => x.ma));
    await sleep(800);
    await openPhieu(T, so);
    await waitFor(() => rowsOf(T.chon).filter(x => want.has(gcell(x, T.chon, T.ma))).length >= want.size, 6000, 200);
    const got = new Set(rowsOf(T.chon).map(x => gcell(x, T.chon, T.ma)));
    const saved = ticked.filter(x => got.has(x.ma)), lost = ticked.filter(x => !got.has(x.ma));
    if (saved.length) log(`    ✅ Phiếu ${so}: ${saved.map(x => x.ten).join('; ')}`);
    lost.forEach(it => log(`      ⚠ Đã tick nhưng không thấy trong danh sách đã chọn: ${it.ten} - kiểm tra lại`));
    return { ok: saved, miss: [...miss, ...lost] };
  }

  async function orderType(t, items, log) {
    const T = TYPES[t];
    $id(T.open).click();
    if (!await waitFor(() => shown($id(T.them)), 10000, 150)) throw new Error(`Không mở được hộp ${T.label}`);
    await closePopup(true);
    await sleep(600);
    await stableRows(T.phieu, 800, 8000);
    const res = { ok: [], miss: [], dup: [] };
    try {
      const have = await existingCodes(T);
      const todo = items.filter(it => { if (have.has(it.ma)) { res.dup.push(it); log(`    ⏭ Đã có sẵn (phiếu ${have.get(it.ma)}): ${it.ten}`); return false; } return true; });
      const groups = new Map();
      todo.forEach(it => { if (!groups.has(it.grp)) groups.set(it.grp, []); groups.get(it.grp).push(it); });
      for (const [grp, list] of groups) {
        if (stop) throw new Error('Đã dừng');
        log(`  ${T.label} - ${list[0].grpName}: ${list.length} dịch vụ`);
        const r = await orderGroup(T, grp, list, log);
        res.ok.push(...r.ok); res.miss.push(...r.miss);
      }
    } finally {
      await closePopup(true);
      if (shown($id(T.dong))) { $id(T.dong).click(); await sleep(700); }
    }
    return res;
  }

  async function run(stt, items, log) {
    const pt = ctx();
    await pickPdt(stt);
    if ($id('bt_cls')?.disabled) {
      const sua = $id('sua');
      if (!sua || sua.disabled) throw new Error('Nút "Sửa" đang khóa (đang Khám/Sửa phiếu khác? bấm Lưu/Hủy trước)');
      sua.click();
      const ok = await waitFor(() => (popup() && 'popup') || (!$id('bt_cls').disabled && 'ok'), 10000, 150);
      if (ok === 'popup') throw new Error('Sửa: HIS báo "' + await closePopup(true) + '"');
      if (!ok) throw new Error('Bấm Sửa nhưng nút "Chỉ định CLS" chưa sáng');
      log(`Phiếu ${stt}: đã bấm Sửa`);
    }
    if (String($id('solapphieu')?.value || '').trim() !== stt) throw new Error(`HIS đang mở phiếu ${$id('solapphieu')?.value}, không phải ${stt}`);
    $id('bt_cls').click();
    if (!await waitFor(() => shown($id('xetnghiem_bt')), 10000, 150)) throw new Error('Không mở được hộp "Cận lâm sàng"');
    await closePopup(true);
    const sum = { ok: [], miss: [], dup: [] };
    try {
      for (const t of ['xn', 'cdha', 'tt']) {
        const list = items.filter(x => x.t === t);
        if (!list.length) continue;
        if (stop) throw new Error('Đã dừng');
        const r = await orderType(t, list, log);
        sum.ok.push(...r.ok); sum.miss.push(...r.miss); sum.dup.push(...r.dup);
      }
    } finally {
      await closePopup(true);
      if (shown($id('cls_bt_dong'))) { $id('cls_bt_dong').click(); await sleep(700); }
      // Lưu lại phiếu điều trị (thoát chế độ Sửa)
      const luu = $id('luu');
      if (luu && !luu.disabled) {
        luu.click();
        const s = await waitFor(() => { const p = popup(); if (p) return 'popup'; return luu.disabled && 'ok'; }, 15000, 150).catch(() => null);
        if (s === 'popup') log(`Lưu phiếu điều trị: HIS báo "${await closePopup(true)}"`);
        else if (!s) log('⚠ Phiếu điều trị chưa Lưu xong - kiểm tra lại');
        else log(`Phiếu ${stt}: đã Lưu phiếu điều trị`);
      }
    }
    if (norm(ctx().name) !== norm(pt.name)) log('⚠ Họ tên BN trên HIS đã đổi trong lúc chạy - kiểm tra lại');
    return sum;
  }

  // ---- Bộ chỉ định đã lưu (chrome.storage.local) ----
  const SETS_KEY = 'clsChiDinhSets';
  const getSets = () => new Promise(r => { try { chrome.storage.local.get(SETS_KEY, v => r((v && v[SETS_KEY]) || {})); } catch (_) { r({}); } });
  const putSets = s => new Promise(r => { try { chrome.storage.local.set({ [SETS_KEY]: s }, r); } catch (_) { r(); } });

  // ---- Giao diện ----
  function buildUi() {
    if ($id('bhyt-cls-launch')) return;
    const launch = document.createElement('button');
    launch.id = 'bhyt-cls-launch';
    launch.type = 'button';
    launch.textContent = '🧪 Chỉ định CLS';
    launch.title = 'Chọn dịch vụ XN / CĐHA / thủ thuật rồi tự chỉ định vào phiếu điều trị của BN đang chọn';
    document.body.appendChild(launch);

    const panel = document.createElement('div');
    panel.id = 'bhyt-cls-panel';
    panel.innerHTML = `
      <div class="cl-head"><b>Chỉ định cận lâm sàng</b><span class="cl-x" title="Đóng">✕</span></div>
      <div class="cl-pt"><span class="cl-name"></span> <button type="button" class="cl-ref" title="Đọc lại BN đang chọn + danh mục">↻</button><br>
        Phiếu điều trị: <select class="cl-pdt"></select></div>
      <div class="cl-sets">Bộ đã lưu: <select class="cl-setsel"><option value="">-- chọn bộ --</option></select>
        <button type="button" class="cl-setdel" title="Xóa bộ đang chọn">🗑</button>
        <input class="cl-setname" placeholder="Tên bộ mới"><button type="button" class="cl-setsave">Lưu bộ</button></div>
      <div class="cl-search"><input class="cl-q" placeholder="Tìm mã DVKT / tên dịch vụ (không cần dấu)...">
        <select class="cl-type"><option value="">Tất cả</option><option value="xn">XN</option><option value="cdha">CĐHA</option><option value="tt">Thủ thuật</option></select></div>
      <div class="cl-res"></div>
      <div class="cl-sel-h">Đã chọn: <span class="cl-sum"></span> <a href="#" class="cl-clear">Bỏ hết</a></div>
      <div class="cl-sel"></div>
      <div class="cl-actions"><button type="button" class="cl-go">Chỉ định</button><button type="button" class="cl-stop" disabled>Dừng</button></div>
      <div class="cl-log"></div>`;
    document.body.appendChild(panel);
    const $ = s => panel.querySelector(s);

    const picked = new Map(); // k -> item
    let armed = 0;
    const TAG = { xn: 'XN', cdha: 'CĐHA', tt: 'TT' };
    const log = m => { const d = document.createElement('div'); d.textContent = m; $('.cl-log').appendChild(d); $('.cl-log').scrollTop = 1e9; };
    const disarm = () => { armed = 0; $('.cl-go').textContent = 'Chỉ định'; $('.cl-go').classList.remove('armed'); };
    const line = (x, btn) => `<div class="cl-it" data-k="${esc(x.k)}"><span class="cl-tag cl-${x.t}">${TAG[x.t]}</span>` +
      `<span class="cl-ma">${esc(x.dmdc)}</span><span class="cl-ten" title="${esc(x.ten)} | ${esc(x.loai)} | ${esc(x.grpName)}">${esc(x.ten)}</span>` +
      `<span class="cl-gia">${money(x.gia)}</span>${btn}</div>`;
    const renderSel = () => {
      const a = [...picked.values()];
      $('.cl-sel').innerHTML = a.length ? a.map(x => line(x, '<b class="cl-rm" title="Bỏ">✕</b>')).join('') : '<div class="cl-empty">Chưa chọn dịch vụ nào - tìm ở ô trên rồi bấm +</div>';
      $('.cl-sum').textContent = a.length ? `${a.length} DV - ${money(a.reduce((s, x) => s + x.gia, 0))} đ` : '';
      disarm();
    };
    const renderRes = () => {
      const q = fold($('.cl-q').value).trim(), ty = $('.cl-type').value;
      if (!catalog) { $('.cl-res').innerHTML = '<div class="cl-empty">Chưa có danh mục - chọn BN trên HIS rồi bấm ↻</div>'; return; }
      const words = q.split(/\s+/).filter(Boolean);
      const hit = catalog.items.filter(x => (!ty || x.t === ty) && words.every(w => x.f.includes(w)));
      $('.cl-res').innerHTML = !words.length && !ty ? `<div class="cl-empty">Danh mục: ${catalog.items.length} dịch vụ - gõ để tìm</div>` :
        hit.slice(0, 80).map(x => line(x, picked.has(x.k) ? '<b class="cl-ok">✓</b>' : '<b class="cl-add" title="Thêm">+</b>')).join('') +
        (hit.length > 80 ? `<div class="cl-empty">... còn ${hit.length - 80} dịch vụ, gõ thêm để lọc</div>` : hit.length ? '' : '<div class="cl-empty">Không tìm thấy</div>');
    };
    const renderPdt = () => {
      const rows = pdtRows().sort((a, b) => parseDmy(b.ngay) - parseDmy(a.ngay) || +b.stt - +a.stt);
      const cur = String($id('solapphieu')?.value || '').trim();
      const keep = $('.cl-pdt').value;
      $('.cl-pdt').innerHTML = rows.map(r => `<option value="${esc(r.stt)}">Phiếu ${esc(r.stt)} - ngày ${esc(r.ngay)}</option>`).join('') || '<option value="">(chưa có phiếu)</option>';
      const want = [keep, cur].find(v => v && rows.some(r => r.stt === v));
      if (want) $('.cl-pdt').value = want;
    };
    const renderSets = async () => {
      const s = await getSets();
      const cur = $('.cl-setsel').value;
      $('.cl-setsel').innerHTML = '<option value="">-- chọn bộ --</option>' + Object.keys(s).sort().map(n => `<option value="${esc(n)}">${esc(n)} (${s[n].length})</option>`).join('');
      if (s[cur]) $('.cl-setsel').value = cur;
    };
    const refresh = async () => {
      const c = ctx();
      $('.cl-name').textContent = c.name ? `BN: ${c.name}` : 'Chưa chọn bệnh nhân trên HIS';
      renderPdt();
      const key = `${c.svv}|${c.dt}|${c.gt}`;
      if (!c.svv) { catalog = null; catKey = ''; renderRes(); return; }
      if (key !== catKey || !catalog) {
        $('.cl-res').innerHTML = '<div class="cl-empty">Đang tải danh mục dịch vụ...</div>';
        try {
          catalog = await loadCatalog(c); catKey = key;
          catalog.errs.forEach(e => log('⚠ Không tải được danh mục ' + e));
          // Đổi BN: giữ các DV đã chọn nếu có trong danh mục mới
          const idx = new Map(catalog.items.map(x => [x.k, x]));
          for (const k of [...picked.keys()]) { if (idx.has(k)) picked.set(k, idx.get(k)); }
        } catch (e) { catalog = null; log('❌ Tải danh mục: ' + e.message); }
      }
      renderRes(); renderSel();
    };

    launch.addEventListener('click', () => {
      const open = panel.style.display === 'flex';
      panel.style.display = open ? 'none' : 'flex';
      if (!open && !running) { refresh(); renderSets(); setTimeout(() => $('.cl-q').focus(), 50); }
    });
    $('.cl-x').addEventListener('click', () => { panel.style.display = 'none'; });
    $('.cl-ref').addEventListener('click', () => { if (!running) { catKey = ''; refresh(); } });
    $('.cl-q').addEventListener('input', renderRes);
    $('.cl-type').addEventListener('change', renderRes);
    $('.cl-pdt').addEventListener('change', disarm);
    $('.cl-res').addEventListener('click', e => {
      const it = e.target.closest('.cl-it');
      if (!it || !catalog) return;
      const x = catalog.items.find(y => y.k === it.dataset.k);
      if (!x) return;
      if (picked.has(x.k)) picked.delete(x.k); else picked.set(x.k, x);
      renderSel(); renderRes();
    });
    $('.cl-sel').addEventListener('click', e => {
      if (!e.target.classList.contains('cl-rm')) return;
      picked.delete(e.target.closest('.cl-it').dataset.k); renderSel(); renderRes();
    });
    $('.cl-clear').addEventListener('click', e => { e.preventDefault(); picked.clear(); renderSel(); renderRes(); });
    $('.cl-setsel').addEventListener('change', async () => {
      const n = $('.cl-setsel').value;
      if (!n) return;
      const s = await getSets();
      const idx = catalog ? new Map(catalog.items.map(x => [x.k, x])) : new Map();
      let miss = 0;
      (s[n] || []).forEach(x => { const y = idx.get(x.k) || (catalog ? null : x); if (y) picked.set(y.k, y); else miss++; });
      if (miss) log(`⚠ Bộ "${n}": ${miss} dịch vụ không còn trong danh mục`);
      renderSel(); renderRes();
    });
    $('.cl-setsave').addEventListener('click', async () => {
      const n = $('.cl-setname').value.trim();
      if (!n) { $('.cl-setname').focus(); return; }
      if (!picked.size) { log('Chưa chọn dịch vụ nào để lưu bộ'); return; }
      const s = await getSets();
      s[n] = [...picked.values()].map(({ k, t, grp, grpName, ma, dmdc, ten, loai, gia }) => ({ k, t, grp, grpName, ma, dmdc, ten, loai, gia }));
      await putSets(s); $('.cl-setname').value = ''; await renderSets(); $('.cl-setsel').value = n;
      log(`Đã lưu bộ "${n}" (${s[n].length} DV)`);
    });
    $('.cl-setdel').addEventListener('click', async () => {
      const n = $('.cl-setsel').value;
      if (!n) return;
      const s = await getSets(); delete s[n]; await putSets(s); await renderSets(); log(`Đã xóa bộ "${n}"`);
    });
    $('.cl-stop').addEventListener('click', () => { stop = true; log('Đang dừng sau bước hiện tại...'); });

    $('.cl-go').addEventListener('click', async () => {
      if (running) return;
      const stt = $('.cl-pdt').value;
      const items = [...picked.values()];
      if (!stt) { log('Chọn phiếu điều trị'); return; }
      if (!items.length) { log('Chưa chọn dịch vụ nào'); return; }
      const c = ctx();
      if (!c.svv || `${c.svv}|${c.dt}|${c.gt}` !== catKey) { log('BN trên HIS đã đổi - bấm ↻ để nạp lại rồi chọn lại'); return; }
      // Bấm 2 lần để xác nhận (tránh hộp confirm của trình duyệt)
      if (!armed || Date.now() - armed > 8000) {
        armed = Date.now();
        $('.cl-go').textContent = `Bấm lần nữa: chỉ định ${items.length} DV vào phiếu ${stt}`;
        $('.cl-go').classList.add('armed');
        return;
      }
      disarm();
      running = true; stop = false;
      $('.cl-go').disabled = true; $('.cl-stop').disabled = false; $('.cl-log').innerHTML = '';
      log(`${c.name} - phiếu ${stt}: ${items.length} dịch vụ`);
      try {
        const r = await run(stt, items, log);
        log(`—— Kết quả: ✅ ${r.ok.length} đã chỉ định | ⏭ ${r.dup.length} đã có sẵn | ⚠ ${r.miss.length} không làm được`);
        r.miss.forEach(x => log(`  ⚠ ${x.dmdc} ${x.ten}`));
        if (r.ok.length || r.dup.length) { [...r.ok, ...r.dup].forEach(x => picked.delete(x.k)); renderSel(); renderRes(); }
      } catch (e) {
        log('❌ ' + e.message);
        await closePopup(true).catch(() => {});
        log('⚠ Kiểm tra lại hộp Cận lâm sàng / phiếu điều trị trên HIS (có thể đang mở dở).');
      } finally { running = false; $('.cl-go').disabled = false; $('.cl-stop').disabled = true; }
    });
  }

  const style = document.createElement('style');
  style.textContent = `
    #bhyt-cls-launch { position: fixed; left: 440px; bottom: 12px; z-index: 2147483000; padding: 6px 12px; font: bold 12px Arial;
      color: #fff; background: #00695c; border: 1px solid #004d40; border-radius: 4px; cursor: pointer; box-shadow: 0 2px 6px rgba(0,0,0,.3); }
    #bhyt-cls-panel { display: none; flex-direction: column; position: fixed; left: 12px; bottom: 48px; z-index: 2147483000;
      width: 560px; max-width: calc(100vw - 24px); max-height: calc(100vh - 60px); box-sizing: border-box; background: #fff;
      border: 1px solid #00695c; border-radius: 6px; font: 12px Arial; color: #222; box-shadow: 0 4px 16px rgba(0,0,0,.3); }
    #bhyt-cls-panel > * { flex-shrink: 0; }
    #bhyt-cls-panel .cl-head { display: flex; justify-content: space-between; padding: 6px 10px; background: #00695c; color: #fff; border-radius: 5px 5px 0 0; }
    #bhyt-cls-panel .cl-x { cursor: pointer; }
    #bhyt-cls-panel .cl-pt, #bhyt-cls-panel .cl-sets { padding: 5px 10px; line-height: 1.8; border-bottom: 1px solid #ddd; }
    #bhyt-cls-panel .cl-name { font-weight: bold; color: #004d40; }
    #bhyt-cls-panel .cl-pdt { min-width: 220px; font: 12px Arial; }
    #bhyt-cls-panel .cl-setsel { max-width: 180px; font: 12px Arial; }
    #bhyt-cls-panel .cl-setname { width: 110px; font: 12px Arial; }
    #bhyt-cls-panel .cl-search { display: flex; gap: 6px; padding: 6px 10px 4px; }
    #bhyt-cls-panel .cl-q { flex: 1; padding: 3px 6px; font: 13px Arial; }
    #bhyt-cls-panel .cl-res { flex-shrink: 1; overflow: auto; max-height: 30vh; min-height: 60px; margin: 0 10px; border: 1px solid #e0e0e0; }
    #bhyt-cls-panel .cl-sel { flex-shrink: 1; overflow: auto; max-height: 22vh; min-height: 30px; margin: 0 10px; border: 1px solid #b2dfdb; background: #f1f8f7; }
    #bhyt-cls-panel .cl-sel-h { padding: 6px 10px 2px; font-weight: bold; color: #004d40; }
    #bhyt-cls-panel .cl-sum { font-weight: normal; color: #555; }
    #bhyt-cls-panel .cl-it { display: flex; align-items: center; gap: 6px; padding: 2px 6px; border-bottom: 1px solid #f0f0f0; cursor: default; }
    #bhyt-cls-panel .cl-res .cl-it { cursor: pointer; }
    #bhyt-cls-panel .cl-res .cl-it:hover { background: #e0f2f1; }
    #bhyt-cls-panel .cl-tag { flex: none; width: 34px; text-align: center; font-size: 10px; font-weight: bold; color: #fff; border-radius: 3px; padding: 1px 0; }
    #bhyt-cls-panel .cl-xn { background: #1565c0; } #bhyt-cls-panel .cl-cdha { background: #6a1b9a; } #bhyt-cls-panel .cl-tt { background: #e65100; }
    #bhyt-cls-panel .cl-ma { flex: none; width: 92px; color: #666; font-size: 11px; }
    #bhyt-cls-panel .cl-ten { flex: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    #bhyt-cls-panel .cl-gia { flex: none; width: 60px; text-align: right; color: #555; }
    #bhyt-cls-panel .cl-add, #bhyt-cls-panel .cl-ok, #bhyt-cls-panel .cl-rm { flex: none; width: 16px; text-align: center; cursor: pointer; }
    #bhyt-cls-panel .cl-add { color: #00695c; font-size: 15px; } #bhyt-cls-panel .cl-ok { color: #2e7d32; } #bhyt-cls-panel .cl-rm { color: #c62828; }
    #bhyt-cls-panel .cl-empty { padding: 6px; color: #888; }
    #bhyt-cls-panel .cl-actions { display: flex; gap: 6px; padding: 6px 10px; }
    #bhyt-cls-panel button { padding: 3px 8px; font: bold 12px Arial; cursor: pointer; border-radius: 3px; border: 1px solid #999; background: #f5f5f5; }
    #bhyt-cls-panel .cl-go { background: #00695c; color: #fff; border-color: #004d40; }
    #bhyt-cls-panel .cl-go.armed { background: #e65100; border-color: #bf360c; }
    #bhyt-cls-panel .cl-stop { background: #c62828; color: #fff; border-color: #8e0000; }
    #bhyt-cls-panel button:disabled { opacity: .5; cursor: default; }
    #bhyt-cls-panel .cl-log { overflow: auto; min-height: 60px; max-height: 24vh; margin: 0 10px 8px; padding: 6px 8px; white-space: pre-wrap;
      word-break: break-word; font: 12.5px/1.45 Consolas, monospace; background: #f4faf9; border: 1px solid #cfe8e4; border-radius: 4px; }
    #bhyt-cls-panel .cl-log:empty { display: none; }
  `;
  document.documentElement.appendChild(style);

  const init = () => { if ($id('gbox_list_benhnhan') && $id('bt_cls')) buildUi(); };
  init();
  const iv = setInterval(() => { init(); if ($id('bhyt-cls-launch')) clearInterval(iv); }, 1500);
})();
