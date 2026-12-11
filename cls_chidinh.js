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
  // số phiên bản tiện ích hiện cạnh tiêu đề bảng
  const verTag = () => { let v = ''; try { v = chrome.runtime.getManifest().version; } catch (_) { v = document.documentElement.dataset.bhytVer || '?'; } return `<small style="font-weight:normal;opacity:.75">v${String(v).replace(/[^\d.]/g, '')}</small>`; };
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
  // Hộp thông báo HIS: jAlert/jConfirm (#popup_container) hoặc hộp SmartCA (#smartca-alert, VD "Bệnh nhân có phiếu đã được ký số")
  function popup() {
    const c = $id('popup_container');
    if (shown(c)) {
      const cancel = $id('popup_cancel');
      return { text: ($id('popup_message')?.textContent || c.textContent || '').replace(/\s+/g, ' ').trim(), ok: $id('popup_ok'), cancel: shown(cancel) ? cancel : null };
    }
    const s = $id('smartca-alert');
    if (shown(s)) {
      const cancel = Array.from(s.querySelectorAll('.smartca-alert-button')).find(b => shown(b) && !b.classList.contains('smartca-alert-button-confirm'));
      return { text: (s.querySelector('.smartca-alert-content')?.textContent || s.textContent || '').replace(/\s+/g, ' ').trim(),
        ok: s.querySelector('.smartca-alert-button-confirm'), cancel: cancel || null };
    }
    return null;
  }
  let setStatus = () => {};
  // policy 'wait': hộp HỎI (có nút Hủy - VD "đã chỉ định trong cùng ngày", "còn thời hạn", "vượt quá số lần") -> chờ bạn tự bấm trên HIS
  //        'ok'  : tự bấm Tiếp tục. Hộp chỉ có 1 nút (thông báo) -> luôn tự bấm.
  async function settle(p, log, policy) {
    log(`      HIS ${p.cancel ? 'hỏi' : 'báo'}: "${p.text}"`);
    if (p.cancel && policy === 'wait') {
      log('      ⏸ Đang chờ bạn chọn Tiếp tục / Hủy trên HIS...');
      setStatus('⏸ HIS đang hỏi - bấm Tiếp tục hoặc Hủy trên hộp thông báo của HIS');
      const gone = await waitFor(() => !popup(), 180000, 300);
      setStatus('');
      if (!gone) throw new Error('Quá 3 phút chưa trả lời hộp hỏi của HIS -> dừng');
      return;
    }
    p.ok?.click();
    await waitFor(() => !popup(), 3000, 100);
  }
  // Chờ cond() đúng, xử lý hộp thông báo dọc đường. Sau hộp thông báo mà quá 3,5 giây cond vẫn sai -> 'fail' (HIS chặn)
  // pre(p) === 'ok': hộp hỏi do chính thao tác của mình (VD xác nhận Xóa) -> bấm Đồng ý luôn
  async function waitDone(cond, timeout, log, policy, pre) {
    let t0 = Date.now(), lastPop = 0;
    const msgs = [];
    while (Date.now() - t0 < timeout) {
      if (stop) throw new Error('Đã dừng');
      const p = popup();
      if (p) {
        msgs.push(p.text);
        if (pre && pre(p) === 'ok') { p.ok?.click(); await waitFor(() => !popup(), 3000, 100); }
        else await settle(p, log, policy);
        lastPop = t0 = Date.now();
        continue;
      }
      const v = cond();
      if (v) return { v, msgs };
      if (lastPop && Date.now() - lastPop > 3500) return { v: null, msgs };
      await sleep(150);
    }
    return { v: cond() || null, msgs };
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
      grids: ['list_xn_bhyt', 'list_xn_yeucau'], phieu: 'list_xn_phieu', chon: 'list_xn_chon', so: 'sophieuxn', grpSel: 'phongxn', soCol: 'SO_PHIEU_XN', grpCol: 'MA_PHONG_XN', gio: 'giochidinhxn',
      ma: 'MA_XN', ten: 'TEN_XN', loai: 'TEN_LOAI_XN', gia: 'GIA_XN' },
    cdha: { label: 'Chẩn đoán hình ảnh', short: 'CĐHA', open: 'cdha_bt', them: 'them_cdha', luu: 'luu_cdha', xoa: 'xoa_cdha', dong: 'dong_cdha',
      grids: ['list_cdha_bhyt', 'list_cdha_yeucau'], phieu: 'list_cdha_phieu', chon: 'list_cdha_chon', so: 'sophieucdha', grpSel: 'phongcdha', soCol: 'SO_PHIEU_CDHA', grpCol: 'MA_PHONG_CDHA', gio: 'giocdha',
      ma: 'MA_CDHA', ten: 'TEN_CDHA', loai: 'TEN_LOAI_CDHA', gia: 'GIA_CDHA' },
    tt: { label: 'Thủ thuật - PT - VLTL', short: 'TT', open: 'ttpt_bt', them: 'them_ttpt', luu: 'luu_ttpt', xoa: 'xoa_ttpt', dong: 'dong_ttpt',
      grids: ['list_ttpt_bhyt', 'list_ttpt_yeucau'], phieu: 'list_ttpt_phieu', chon: 'list_ttpt_chon', so: 'sophieuttpt', grpSel: 'loaittpt', soCol: 'SO_PHIEU_DICHVU', grpCol: 'MA_LOAI_DICHVU', gio: 'giochidinhttpt',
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

  // ---- Giờ chỉ định: 1 bác sĩ không chỉ định trùng giờ:phút cho 1 BN ----
  // Đọc giờ của MỌI phiếu CLS (XN/CĐHA/TTPT) trên các phiếu điều trị CÙNG NGÀY của BN (chỉ đọc) -> tránh trùng phút
  const toMin = hm => { const m = /^(\d{1,2}):(\d{2})/.exec(String(hm || '')); return m ? +m[1] * 60 + +m[2] : null; };
  const fmtMin = n => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
  function patientKeys() {
    const name = norm($id('hoten')?.value);
    const grid = $id('gbox_list_benhnhan');
    const row = grid && Array.from(grid.querySelectorAll('tr.jqgrow')).find(r => {
      const sb = r.querySelector('td[aria-describedby="list_benhnhan_STT_BENHAN"]');
      return sb && Array.from(r.cells).some(td => norm(td.textContent) === name);
    });
    const hid = c => (row?.querySelector(`td[aria-describedby="list_benhnhan_${c}"]`)?.textContent || '').trim();
    return { sttBenhan: hid('STT_BENHAN'), sttDot: hid('STT_DOTDIEUTRI') || '1' };
  }
  const tdtTime = stt => { const x = pdtRows().find(r => r.stt === stt); return x ? (cell(x.tr, 'NGAYGIOLAP_TDT').match(/\d{2}:\d{2}/) || [''])[0] : ''; };
  const ngayOf = stt => (pdtRows().find(r => r.stt === stt) || {}).ngay || '';
  // Bác sĩ đang đăng nhập (HIS lấy người đăng nhập làm người chỉ định CLS). Tiêu đề trang: "49205937-Tên"
  function currentDoctor() {
    const a = Array.from(document.querySelectorAll('a.mau')).map(x => x.textContent.trim()).find(t => /^\d+-\S/.test(t));
    if (a) { const m = /^(\d+)-(.+)$/.exec(a); return { ma: m[1], ten: m[2].trim() }; }
    const s = Array.from(document.scripts).map(x => x.textContent).join('\n');
    const m = /\$\("#bacsidieutri"\)\.val\(\)\s*:\s*"(\d+)"/.exec(s);
    return { ma: m ? m[1] : '', ten: '' };
  }
  const sameDoctor = (x, bs) => (x.NGUOI_CHI_DINH != null && String(x.NGUOI_CHI_DINH) !== '')
    ? String(x.NGUOI_CHI_DINH) === bs.ma : (!!bs.ten && norm(x.TEN_NHANVIEN) === norm(bs.ten));
  // Tất cả khoa của viện (ô chọn khoa trên trang) + khoa đang xem. HIS không lọc theo `maphong` nên chỉ cần mã khoa
  function allKhoa() {
    const set = new Map();
    for (const id of ['danhmuc_phongban', 'khoabs']) for (const o of Array.from($id(id)?.options || [])) if (/^\d+$/.test(o.value)) set.set(o.value, o.text.trim());
    const u = performance.getEntriesByType('resource').map(e => e.name).filter(n => /noitru_danhsachbenhnhantheokhoa/.test(n)).pop();
    if (u) { try { const pb = new URL(u).searchParams.get('phongban'); if (pb && !set.has(pb)) set.set(pb, 'khoa đang xem'); } catch (_) {} }
    return [...set.keys()];
  }
  const P_ALL = '&_search=false&rows=1000000&page=1&sidx=&sord=asc';
  const CLS_EPS = ['noitru_xetnghiem_ds_phieuxetnghiem_svv', 'noitru_cdha_ds_phieu_svv', 'noitru_ttpt_ds_phieu_svv'];
  async function pool(tasks, n) {
    const out = []; let i = 0;
    await Promise.all(Array.from({ length: n }, async () => { while (i < tasks.length) { const k = i++; out[k] = await tasks[k](); } }));
    return out;
  }
  const ymdOf = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  // Phiếu CLS của 1 BN trên các phiếu điều trị ngày `ngay` (chỉ đọc)
  async function clsOfPatient(b, sttList, ymd) {
    const jobs = [];
    for (const stt of sttList) for (const ep of CLS_EPS)
      jobs.push(() => getJson(`${ep}?url=${conv([stt, b.sttBenhan, b.sttDot, DVTT, ymd, b.svv, b.dt])}${P_ALL}`).catch(() => []));
    return (await pool(jobs, 6)).flat();
  }
  // Các BN KHÁC của MỌI khoa (mới vào, có giường, không giường, đã chuyển): phiếu CLS ngày `ngay` của cùng bác sĩ
  // (Danh sách BN của HIS không có BN đã ra viện -> không quét được BN đã ra viện)
  async function otherPatientsTimes(ngay, self, bs) {
    const d = parseDmy(ngay), khoas = allKhoa();
    if (!d || !khoas.length) return { list: [], err: 'không đọc được danh sách khoa' };
    const ymd = ymdOf(d);
    const bns = new Map();
    const lists = await pool(khoas.flatMap(pb => ['0', '1', '2', '8'].map(tt => () =>
      getJson(`noitru_danhsachbenhnhantheokhoa?phongban=${encodeURIComponent(pb)}&tt=${tt}&dvtt=${DVTT}&maphong=0${P_ALL}`).catch(() => []))), 6);
    for (const rows of lists) {
      for (const b of rows) {
        const key = `${b.STT_BENHAN}|${b.STT_DOTDIEUTRI}`;
        if (b.STT_BENHAN && key !== self) bns.set(key, { sttBenhan: b.STT_BENHAN, sttDot: b.STT_DOTDIEUTRI || '1', svv: b.SOVAOVIEN, dt: b.SOVAOVIEN_DT, ma: b.MA_BENH_NHAN || b.MABENHNHAN || '', ten: b.TEN_BENH_NHAN || b.TEN_BENH_NHAN_HT || '' });
      }
    }
    const pdts = await pool([...bns.values()].map(b => async () => {
      const rows = await getJson(`noitru_ds_dotdieutri?stt_benhan=${encodeURIComponent(b.sttBenhan)}&stt_dotdieutri=${encodeURIComponent(b.sttDot)}&dvtt=${DVTT}${P_ALL}`).catch(() => []);
      const ngayRows = rows.filter(r => String(r.NGAY_LAP || '').includes(ngay));
      // tờ điều trị do chính bác sĩ này lập -> thuốc/vật tư kê trên tờ đó là y lệnh của bác sĩ này
      const cuaBs = ngayRows.filter(r => bs.ma && String(r.TDT_NGUOILAP ?? r.NHANVIEN_TAOPHIEU ?? '') === bs.ma).map(r => String(r.STT_DIEUTRI));
      return { b, stts: ngayRows.map(r => String(r.STT_DIEUTRI)), cuaBs, ma: b.ma || (ngayRows[0] && ngayRows[0].MABENHNHAN) || '' };
    }), 6);
    const list = [];
    let nThuoc = 0;
    for (const { b, stts } of pdts.filter(x => x.stts.length)) {
      for (const x of await clsOfPatient(b, stts, ymd)) if (sameDoctor(x, bs)) list.push({ x, ten: b.ten });
    }
    // Thời gian kê thuốc/vật tư (Hồ sơ bệnh án > Thuốc > "Ngày thực hiện y lệnh"; chỉ đọc)
    const thuocs = await pool(pdts.filter(x => x.cuaBs.length && x.ma).map(({ b, cuaBs, ma }) => async () => {
      const rows = await getJson(`hsba_laytt_toathuoc_yl?dvtt=${DVTT}&sttbenhan=${encodeURIComponent(b.sttBenhan)}&mabenhnhan=${encodeURIComponent(ma)}&nghiepvu=0`).catch(() => []);
      return rows.filter(r => cuaBs.includes(String(r.STT_DIEUTRI)) && String(r.STT_DOTDIEUTRI || b.sttDot) === String(b.sttDot) && String(r.NGAY_GIO_KE_THUCTE || '').startsWith(ngay))
        .map(r => ({ x: { GIO_CHI_DINH: String(r.NGAY_GIO_KE_THUCTE).slice(11), SO_PHIEU_DICHVU: `thuốc ${r.TEN_VAT_TU || ''}`.trim() }, ten: b.ten }));
    }), 6);
    for (const t of thuocs.flat()) { list.push(t); nThuoc++; }
    return { list, nBn: bns.size, nKhoa: khoas.length, nThuoc };
  }
  // Bộ nhớ tạm cho bảng (đổi phiếu / mở lại bảng không quét lại liên tục); lúc bấm Chỉ định luôn quét mới
  const otherCache = new Map();
  async function otherTimesCached(ngay, self, bs, fresh) {
    const key = `${ngay}|${self}|${bs.ma}`;
    const c = otherCache.get(key);
    if (!fresh && c && Date.now() - c.t < 180000) return c.v;
    const v = await otherPatientsTimes(ngay, self, bs);
    otherCache.set(key, { t: Date.now(), v });
    return v;
  }
  // -> Map phút -> mô tả. BN này: tránh MỌI phiếu CLS; BN khác: tránh phiếu của CÙNG bác sĩ đang đăng nhập
  async function usedTimes(ngay, fresh = false, withOthers = true) {
    const c = ctx(), k = patientKeys();
    const d = parseDmy(ngay);
    const used = new Map();
    used.info = '';
    if (!d || !k.sttBenhan || !c.svv) return used;
    const ymd = ymdOf(d);
    const put = (x, who) => {
      const m = toMin(x.GIO_CHI_DINH);
      if (m == null || used.has(m)) return;
      const so = x.SO_PHIEU_XN || x.SO_PHIEU_CDHA || x.SO_PHIEU_DICHVU || '';
      used.set(m, `${who}${so} (${String(x.GIO_CHI_DINH).slice(0, 5)}${x.TEN_NHANVIEN ? ' - ' + x.TEN_NHANVIEN : ''})`);
    };
    const me = { ...k, svv: c.svv, dt: c.dt };
    for (const x of await clsOfPatient(me, pdtRows().filter(r => r.ngay === ngay).map(r => r.stt), ymd)) put(x, '');
    used.self = used.size;
    if (withOthers) {
      const bs = currentDoctor();
      if (!bs.ma && !bs.ten) used.info = 'không xác định được bác sĩ đăng nhập -> chỉ tránh trùng trong BN này';
      else {
        try {
          const o = await otherTimesCached(ngay, `${k.sttBenhan}|${k.sttDot}`, bs, fresh);
          if (o.err) used.info = o.err + ' -> chỉ tránh trùng trong BN này';
          else { o.list.forEach(({ x, ten }) => put(x, `BN ${ten}: `)); used.info = `đã quét ${o.nBn} BN khác của ${o.nKhoa} khoa (CLS + giờ kê thuốc/vật tư${o.nThuoc ? ': ' + o.nThuoc + ' dòng thuốc' : ''}), BS ${bs.ten || bs.ma}; không gồm BN đã ra viện`; }
        } catch (e) { used.info = 'lỗi quét BN khác: ' + e.message; }
      }
    }
    return used;
  }
  // ---- Liên kết công cụ "Chốt thủ thuật" (cấu hình chung trên máy: chrome.storage 'chotTtptCfg') ----
  // - Bác sĩ có "từ giờ" làm thủ thuật: ra y lệnh (chỉ định) sau giờ đó dễ rơi vào lúc đang làm thủ thuật
  //   cho BN khác -> CHECKXML R-XML-CROSS-PT-004
  // - Giờ chỉ định thủ thuật quá muộn: không còn đủ giờ hành chính để làm (BĐ >= chỉ định + N phút, KT <= hết giờ chiều)
  let chotCfg = null;
  const loadChotCfg = () => new Promise(res => {
    try { chrome.storage.local.get('chotTtptCfg', r => { chotCfg = (r && r.chotTtptCfg) || null; res(chotCfg); }); } catch (_) { res(null); }
  });
  try { chrome.storage.onChanged.addListener((ch, area) => { if (area === 'local' && ch.chotTtptCfg) chotCfg = ch.chotTtptCfg.newValue || null; }); } catch (_) {}
  loadChotCfg();
  function chotWarns(m, hasTT) {
    const out = [];
    if (m == null) return out;
    const c = chotCfg || {};
    const bs = currentDoctor();
    const tg = toMin((c.tuGio || {})[bs.ma]);
    if (tg != null && m >= tg) out.push(`BS ${bs.ten || bs.ma} làm thủ thuật từ ${fmtMin(tg)}: chỉ định lúc ${fmtMin(m)} có thể trùng lúc đang làm thủ thuật cho BN khác (CHECKXML PT-004) - nên chỉ định trước ${fmtMin(tg)}`);
    if (hasTT) {
      const end = toMin((c.chieu || [])[1]) ?? 1020, sau = Math.max(1, +c.sauChiDinh || 8);
      const last = end - sau - 15; // dịch vụ ngắn nhất 15 phút
      if (m > last) out.push(`Giờ chỉ định thủ thuật ${fmtMin(m)} muộn: sau ${fmtMin(last)} không còn đủ giờ hành chính để làm (BĐ ≥ chỉ định + ${sau}p, KT trước ${fmtMin(end)})`);
    }
    return out;
  }
  // Phút trống đầu tiên >= from
  const freeFrom = (from, used) => { let m = from; while (used.has(m) && m < 1439) m++; return used.has(m) ? null : m; };
  // Gợi ý: giờ lập tờ điều trị + 5 phút, lùi tới phút chưa dùng
  const suggestTime = (stt, used) => { const b = toMin(tdtTime(stt)); return b == null ? null : freeFrom(Math.min(b + 5, 1439), used); };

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
  // Các phiếu CLS sẵn có của phiếu điều trị: số phiếu, phòng/loại, khóa (đã có kết quả / đã thanh toán), mã DV đã chỉ định
  async function existingPhieu(T) {
    const list = [];
    for (const r of rowsOf(T.phieu)) {
      list.push({ so: soOf(T, r), grp: gcell(r, T.phieu, T.grpCol),
        locked: gcell(r, T.phieu, 'TRANG_THAI_XET_NGHIEM') === '1' || gcell(r, T.phieu, 'DA_THANH_TOAN') === '1', codes: [] });
    }
    for (const p of list) {
      if (!await openPhieu(T, p.so)) continue;
      p.codes = rowsOf(T.chon).map(c => gcell(c, T.chon, T.ma));
    }
    return list;
  }
  // Bấm Lưu và chờ xong; hộp hỏi xử lý theo `policy`. Trả về false nếu HIS không lưu (bạn bấm Hủy / HIS chặn)
  async function saveAndWait(T, log, policy) {
    $id(T.luu).click();
    const { v, msgs } = await waitDone(() => $id(T.luu).disabled && 'ok', 20000, log, policy);
    if (v) return true;
    log(`      ⚠ ${T.label}: HIS chưa lưu${msgs.length ? '' : ' (quá 20 giây)'}`);
    return false;
  }
  async function deletePhieu(T, so, log) {
    await openPhieu(T, so);
    $id(T.xoa).click();
    const p = await waitFor(() => popup(), 5000, 150);
    if (p && /xóa/i.test(p.text) && p.text.includes(so)) { await closePopup(true); await sleep(600); await closePopup(true); log(`      Đã xóa phiếu rỗng ${so}`); }
    else if (p) { await closePopup(false); log(`      ⚠ Không xóa được phiếu rỗng ${so} - xóa tay`); }
  }
  const gSigOf = T => T.grids.map(g => rowsOf(g).length + ':' + rowsOf(g).slice(0, 3).map(x => gcell(x, g, T.ma)).join(',')).join('|');
  const gridOf = T => (!rowsOf(T.grids[0]).length && T.grids[1] && rowsOf(T.grids[1]).length) ? T.grids[1] : T.grids[0];

  // Phòng đăng nhập (thiết lập phòng, VD "BUỒNG BỆNH YHCT"): HIS ghi trong script trang `var Sess_Phong = "970843"`
  let sessPhongCache = null;
  function sessPhong() {
    if (sessPhongCache != null) return sessPhongCache;
    for (const s of document.scripts) {
      const m = /\bSess_Phong\s*=\s*["'](\d+)["']/.exec(s.textContent || '');
      if (m) return (sessPhongCache = m[1]);
    }
    return '';
  }
  // Phòng thực hiện thủ thuật người dùng chọn trên bảng ('' = phòng đăng nhập)
  let phongTtPref = '';
  const phongTt = () => phongTtPref || sessPhong();
  // Thủ thuật: ô "Phòng chỉ định" (phongttpt) mặc định là phòng đầu danh sách -> chọn phòng đã chọn / phòng đăng nhập
  function setPhongCd(T, log) {
    if (T !== TYPES.tt) return;
    const s = $id('phongttpt'), ph = phongTt();
    if (!s || !ph) return;
    if (!Array.from(s.options).some(o => o.value === ph)) { if (log) log(`    ⚠ Ô Phòng chỉ định không có phòng mã ${ph} - giữ ${s.options[s.selectedIndex]?.text.trim() || '?'}`); return; }
    if (s.value !== ph) {
      setSel('phongttpt', ph);
      if (log) log(`    Phòng chỉ định: ${s.options[s.selectedIndex].text.trim()}`);
    }
  }

  // 1 phiếu CLS: tạo mới (Thêm) hoặc thêm vào phiếu sẵn có `target` -> tick -> Lưu -> kiểm tra
  async function orderGroup(T, grp, items, log, policy, target, alloc) {
    let so, isNew = false, gio = '';
    if (target) {
      // Bấm phiếu cũ: HIS nạp lại lưới DV (DV cũ đã tick sẵn). Phải chờ nạp xong mới tick, nếu không lưới nạp lại sẽ xóa dấu tick
      so = target;
      const sigOld = gSigOf(T);
      if (!await openPhieu(T, so)) throw new Error(`Không thấy phiếu ${so}`);
      await waitFor(() => gSigOf(T) !== sigOld, 3000, 150);
      await stableRows(gridOf(T), 1000, 15000);
      const nChon = rowsOf(T.chon).length;
      await waitFor(() => document.querySelectorAll(`#${gridOf(T)} input[type=checkbox]:checked`).length >= nChon, 4000, 150);
      await sleep(300);
      if ($id(T.luu).disabled) throw new Error(`Phiếu ${so}: HIS không cho sửa (nút Lưu khóa)`);
    } else {
      setSel(T.grpSel, grp);
      await sleep(500);
      setPhongCd(T, log);
      const soOld = $id(T.so)?.value || '';
      const nOld = rowsOf(T.phieu).length;
      const sigOld = gSigOf(T);
      $id(T.them).click();
      // Có thể có hộp SmartCA "Bệnh nhân có phiếu đã được ký số..." -> Xác nhận rồi HIS vẫn tạo phiếu
      const { v, msgs } = await waitDone(() => (($id(T.so)?.value || '') !== soOld || rowsOf(T.phieu).length > nOld) && !$id(T.luu).disabled && 'ok', 15000, log, policy);
      if (!v) throw new Error(`${T.label}: bấm Thêm nhưng HIS chưa tạo phiếu${msgs.length ? ` (${msgs.join(' | ')})` : ''}`);
      so = $id(T.so).value; isNew = true;
      await waitFor(() => gSigOf(T) !== sigOld, 5000, 150); // lưới DV nạp lại cho phiếu mới
      await stableRows(gridOf(T), 900, 15000);
      setPhongCd(T); // HIS có thể đặt lại ô phòng sau Thêm
      // HIS tự điền giờ hiện tại khi Thêm; Lưu sẽ cập nhật giờ theo ô này -> điền giờ đã chọn (không trùng phút)
      if (alloc) {
        const gi = $id(T.gio);
        gio = alloc();
        if (gi && gio) { gi.value = gio + ':00'; gi.dispatchEvent(new Event('change', { bubbles: true })); }
      }
    }
    const g = gridOf(T);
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
    const empty = async () => { if (isNew) { await openPhieu(T, so); if (!rowsOf(T.chon).length) await deletePhieu(T, so, log); } };
    if (!ticked.length) { log(`    Phiếu ${so}: không tick được dịch vụ nào`); await empty(); return { ok: [], miss }; }
    if (!await saveAndWait(T, log, policy)) { await empty(); return { ok: [], miss: [...miss, ...ticked] }; }
    // Kiểm tra: mở lại đúng phiếu vừa lưu, đọc lưới "đã chọn"
    const want = new Set(ticked.map(x => x.ma));
    await sleep(800);
    await openPhieu(T, so);
    await waitFor(() => rowsOf(T.chon).filter(x => want.has(gcell(x, T.chon, T.ma))).length >= want.size, 6000, 200);
    const got = new Set(rowsOf(T.chon).map(x => gcell(x, T.chon, T.ma)));
    const saved = ticked.filter(x => got.has(x.ma)), lost = ticked.filter(x => !got.has(x.ma));
    const pr = rowsOf(T.phieu).find(x => soOf(T, x) === so);
    const gioHis = pr ? gcell(pr, T.phieu, 'GIO_CHI_DINH').slice(0, 5) : '';
    if (saved.length) log(`    ✅ Phiếu ${so}${isNew ? ' (mới)' : ' (thêm vào)'}${gioHis ? ` - giờ ${gioHis}` : ''}: ${saved.map(x => x.ten).join('; ')}`);
    if (gio && gioHis && gioHis !== gio) log(`      ⚠ Giờ chỉ định trên HIS là ${gioHis}, không phải ${gio} - kiểm tra lại`);
    lost.forEach(it => log(`      ⚠ Đã tick nhưng không thấy trong danh sách đã chọn: ${it.ten} - kiểm tra lại`));
    return { ok: saved, miss: [...miss, ...lost] };
  }

  // opt.mode: 'chung' (mỗi phòng/loại 1 phiếu) | 'rieng' (mỗi DV 1 phiếu); item.rieng = tách riêng DV đó
  // opt.gop: chế độ chung -> thêm vào phiếu CLS sẵn có cùng phòng/loại (chưa có kết quả) thay vì tạo phiếu mới
  async function orderType(t, items, log, opt) {
    const T = TYPES[t];
    $id(T.open).click();
    if (!await waitFor(() => shown($id(T.them)), 10000, 150)) throw new Error(`Không mở được hộp ${T.label}`);
    await closePopup(true);
    await sleep(600);
    await stableRows(T.phieu, 800, 8000);
    const res = { ok: [], miss: [], dup: [] };
    try {
      const have = await existingPhieu(T);
      const where = ma => have.find(p => p.codes.includes(ma));
      const todo = items.filter(it => { const p = where(it.ma); if (p) { res.dup.push(it); log(`    ⏭ Đã có sẵn (phiếu ${p.so}): ${it.ten}`); return false; } return true; });
      // Chia phiếu
      const jobs = [], byGrp = new Map();
      for (const it of todo) {
        if (opt.mode === 'rieng' || it.rieng) { jobs.push({ grp: it.grp, list: [it] }); continue; }
        if (!byGrp.has(it.grp)) { const j = { grp: it.grp, list: [] }; byGrp.set(it.grp, j); jobs.push(j); }
        byGrp.get(it.grp).list.push(it);
      }
      for (const j of jobs) {
        if (stop) throw new Error('Đã dừng');
        const shared = j.list.length > 1 || !(opt.mode === 'rieng' || j.list[0].rieng);
        const tg = shared && opt.gop ? have.filter(p => p.grp === j.grp && !p.locked).pop() : null;
        log(`  ${T.label} - ${j.list[0].grpName}: ${j.list.length} DV -> ${tg ? `thêm vào phiếu ${tg.so}` : 'phiếu mới'}`);
        let r;
        try { r = await orderGroup(T, j.grp, j.list, log, opt.policy, tg && tg.so, opt.alloc); }
        catch (e) {
          if (e.message === 'Đã dừng' || !tg) throw e;
          log(`      ⚠ ${e.message} -> tạo phiếu mới`);
          r = await orderGroup(T, j.grp, j.list, log, opt.policy, null, opt.alloc);
        }
        res.ok.push(...r.ok); res.miss.push(...r.miss);
      }
    } finally {
      await closePopup(true);
      if (shown($id(T.dong))) { $id(T.dong).click(); await sleep(700); }
    }
    return res;
  }

  async function run(stt, items, log, opt) {
    const pt = ctx();
    // Giờ chỉ định cho các phiếu CLS MỚI: bắt đầu từ giờ bạn nhập (trống -> gợi ý), mỗi phiếu sau +1 phút, bỏ qua phút đã dùng
    const ngay = ngayOf(stt);
    setStatus('Đang quét giờ chỉ định của bác sĩ trên các khoa...');
    const used = await usedTimes(ngay, true);
    setStatus('');
    if (used.size) log(`Giờ đã dùng ngày ${ngay} (BN này + BN khác cùng bác sĩ): ${[...used.keys()].sort((a, b) => a - b).map(fmtMin).join(', ')}`);
    if (used.info) log(`  (${used.info})`);
    let next = toMin(opt.gio);
    if (next == null) { next = suggestTime(stt, used); if (next != null) log(`Giờ chỉ định gợi ý: ${fmtMin(next)} (giờ lập tờ điều trị ${tdtTime(stt)} + 5 phút)`); }
    else if (used.has(next)) log(`⚠ ${fmtMin(next)} đã có phiếu ${used.get(next)} -> lùi sang phút trống kế tiếp`);
    if (next == null) { const d = new Date(); next = d.getHours() * 60 + d.getMinutes(); }
    // giờ chung: mọi phiếu mới của lần chỉ định này dùng 1 giờ (phút trống đầu tiên); cách 1 phút: mỗi phiếu sau +1 phút
    let chungM = null;
    opt.alloc = () => {
      if (opt.gioMode === 'chung' && chungM != null) return fmtMin(chungM);
      const m = freeFrom(next, used);
      if (m == null) throw new Error('Hết phút trống trong ngày để chỉ định');
      used.set(m, 'phiếu vừa tạo');
      next = Math.min(m + 1, 1439);
      if (opt.gioMode === 'chung') chungM = m;
      return fmtMin(m);
    };
    // tiến độ: mở hộp CLS (1) + từng dịch vụ + Lưu phiếu điều trị (1)
    const tong = items.length + 2;
    const pg = (a, lb) => opt.prog && opt.prog(a, tong, lb);
    pg(0, 'Mở hộp CLS');
    await openCls(stt, log);
    pg(1, 'Chỉ định');
    const sum = { ok: [], miss: [], dup: [] };
    let xong = 0;
    try {
      for (const t of ['xn', 'cdha', 'tt']) {
        const list = items.filter(x => x.t === t);
        if (!list.length) continue;
        if (stop) throw new Error('Đã dừng');
        const r = await orderType(t, list, log, opt);
        sum.ok.push(...r.ok); sum.miss.push(...r.miss); sum.dup.push(...r.dup);
        xong += list.length; pg(1 + xong, 'Chỉ định');
      }
    } finally { pg(1 + xong, 'Lưu phiếu điều trị'); await closeCls(stt, log); }
    if (norm(ctx().name) !== norm(pt.name)) log('⚠ Họ tên BN trên HIS đã đổi trong lúc chạy - kiểm tra lại');
    return sum;
  }

  // Chọn phiếu điều trị -> Sửa -> mở hộp "Cận lâm sàng"
  async function openCls(stt, log) {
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
  }
  // Đóng hộp "Cận lâm sàng" -> Lưu phiếu điều trị (thoát chế độ Sửa)
  async function closeCls(stt, log) {
    await closePopup(true);
    if (shown($id('cls_bt_dong'))) { $id('cls_bt_dong').click(); await sleep(700); }
    const luu = $id('luu');
    if (luu && !luu.disabled) {
      luu.click();
      const s = await waitFor(() => { const p = popup(); if (p) return 'popup'; return luu.disabled && 'ok'; }, 15000, 150).catch(() => null);
      if (s === 'popup') log(`Lưu phiếu điều trị: HIS báo "${await closePopup(true)}"`);
      else if (!s) log('⚠ Phiếu điều trị chưa Lưu xong - kiểm tra lại');
      else log(`Phiếu ${stt}: đã Lưu phiếu điều trị`);
    }
  }

  // ---- Phiếu CLS đã có trên 1 phiếu điều trị (chỉ đọc) ----
  const DACHON = { xn: 'noitru_laydanhsach_xetnghiem_dachon', cdha: 'noitru_laydanhsach_cdha_dachon', tt: 'noitru_laydanhsach_ttpt_dachon' };
  async function listPhieuCls(stt) {
    const c = ctx(), k = patientKeys(), d = parseDmy(ngayOf(stt));
    if (!d || !k.sttBenhan || !c.svv) return [];
    const ymd = ymdOf(d);
    const out = [];
    await Promise.all(['xn', 'cdha', 'tt'].map(async (t, i) => {
      const rows = await getJson(`${CLS_EPS[i]}?url=${conv([stt, k.sttBenhan, k.sttDot, DVTT, ymd, c.svv, c.dt])}${P_ALL}`).catch(() => []);
      const T = TYPES[t];
      for (const x of rows) {
        const so = String(x[T.soCol] || '');
        if (!so) continue;
        const bh = String(x.CO_BHYT ?? x.BHYT_CHI ?? 'Yes') === 'Yes' || String(x.CO_BHYT ?? x.BHYT_CHI) === '1' ? 'false' : 'true';
        const arr = t === 'tt' ? [bh, DVTT, so, x.MA_LOAI_DICHVU || '', x.CHUYEN_KHOA ?? '0', x.CHI_TIET_CHUYEN_KHOA ?? '0'] : [bh, DVTT, so];
        const dv = await getJson(`${DACHON[t]}?url=${conv(arr)}${P_ALL}`).catch(() => null);
        out.push({ t, so, gio: String(x.GIO_CHI_DINH || '').slice(0, 5), nguoi: x.TEN_NHANVIEN || '',
          locked: String(x.TRANG_THAI_XET_NGHIEM) === '1' || String(x.DA_THANH_TOAN) === '1',
          dvs: dv ? dv.map(r => String(r[T.ten] || '').trim()).filter(Boolean) : null });
      }
    }));
    return out.sort((a, b) => a.t.localeCompare(b.t) || a.so.localeCompare(b.so, undefined, { numeric: true }));
  }

  // ---- Xóa phiếu CLS: Sửa -> Chỉ định CLS -> hộp từng loại -> bấm phiếu -> Xóa -> HIS hỏi "Bạn có muốn xóa ... phiếu X" -> Đồng ý ----
  async function deleteRun(stt, list, log, policy, prog) {
    const res = { ok: [], fail: [] };
    const tong = list.length + 2;
    const pg = lb => prog && prog(Math.min(tong - 1, 1 + res.ok.length + res.fail.length), tong, lb);
    prog && prog(0, tong, 'Mở hộp CLS');
    await openCls(stt, log);
    pg('Xóa phiếu');
    try {
      for (const t of ['xn', 'cdha', 'tt']) {
        const mine = list.filter(x => x.t === t);
        if (!mine.length) continue;
        const T = TYPES[t];
        $id(T.open).click();
        if (!await waitFor(() => shown($id(T.xoa)), 10000, 150)) throw new Error(`Không mở được hộp ${T.label}`);
        await closePopup(true);
        await sleep(600);
        await stableRows(T.phieu, 800, 8000);
        try {
          for (const p of mine) {
            if (stop) throw new Error('Đã dừng');
            if (!await openPhieu(T, p.so)) { log(`  ⚠ Không thấy phiếu ${p.so} trong hộp ${T.label} (đã xóa?)`); res.fail.push(p); continue; }
            $id(T.xoa).click();
            let asked = false;
            const { v } = await waitDone(() => !rowsOf(T.phieu).some(r => soOf(T, r) === p.so) && 'ok', 15000, log, policy,
              pp => { if (!asked && /xóa/i.test(pp.text) && pp.text.includes(p.so)) { asked = true; return 'ok'; } return null; });
            if (v) { log(`  🗑 Đã xóa ${T.short} ${p.so}${p.dvs && p.dvs.length ? ': ' + p.dvs.join('; ') : ''}`); res.ok.push(p); }
            else { log(`  ⚠ Chưa xóa được ${p.so}`); res.fail.push(p); }
            pg('Xóa phiếu');
            await sleep(500);
          }
        } finally {
          await closePopup(true);
          if (shown($id(T.dong))) { $id(T.dong).click(); await sleep(700); }
        }
      }
    } finally { pg('Lưu phiếu điều trị'); await closeCls(stt, log); }
    return res;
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
      <div class="cl-head"><b>Chỉ định cận lâm sàng ${verTag()}</b><span class="cl-x" title="Đóng">✕</span></div>
      <div class="cl-pt"><span class="cl-name"></span> <button type="button" class="cl-ref" title="Đọc lại BN đang chọn + danh mục">↻</button><br>
        Phiếu điều trị: <select class="cl-pdt"></select></div>
      <div class="cl-have">
        <div class="cl-have-h">Phiếu CLS đã có: <span class="cl-have-n"></span>
          <button type="button" class="cl-have-ref" title="Đọc lại danh sách phiếu CLS">↻</button>
          <button type="button" class="cl-del" title="Xóa các phiếu CLS đang tick (Sửa -> Chỉ định CLS -> bấm phiếu -> Xóa)">🗑 Xóa phiếu đã chọn</button></div>
        <div class="cl-have-list"></div></div>
      <div class="cl-sets">Bộ đã lưu: <select class="cl-setsel"><option value="">-- chọn bộ --</option></select>
        <button type="button" class="cl-setdel" title="Xóa bộ đang chọn">🗑</button>
        <input class="cl-setname" placeholder="Tên bộ mới"><button type="button" class="cl-setsave">Lưu bộ</button></div>
      <div class="cl-search"><input class="cl-q" placeholder="Tìm mã DVKT / tên dịch vụ (không cần dấu)...">
        <select class="cl-type"><option value="">Tất cả</option><option value="xn">XN</option><option value="cdha">CĐHA</option><option value="tt">Thủ thuật</option></select></div>
      <div class="cl-res"></div>
      <div class="cl-sel-h">Đã chọn: <span class="cl-sum"></span> <a href="#" class="cl-clear">Bỏ hết</a></div>
      <div class="cl-sel"></div>
      <div class="cl-opt">
        Phiếu CLS: <label><input type="radio" name="cl-mode" value="chung" checked> <b>Chung phiếu</b></label>
        <label><input type="radio" name="cl-mode" value="rieng"> <b>Mỗi DV 1 phiếu riêng</b></label>
        <span class="cl-hint">(chung: mỗi phòng/loại 1 phiếu - HIS bắt buộc tách XN / Siêu âm / X quang / TT / PT...; tick "riêng" ở từng DV để tách)</span><br>
        <label class="cl-gopl"><input type="checkbox" class="cl-gop"> Thêm vào phiếu CLS đã có của phiếu điều trị (cùng phòng/loại, chưa có kết quả) thay vì tạo phiếu mới</label><br>
        Giờ chỉ định: <input type="time" class="cl-gio" step="60"> <button type="button" class="cl-sug" title="Gợi ý: giờ lập tờ điều trị + 5 phút, tránh phút đã có phiếu CLS">Gợi ý</button>
        <select class="cl-giomode" title="Giờ chỉ định của các phiếu CLS mới tạo trong 1 lần bấm Chỉ định">
          <option value="cach">Mỗi phiếu cách nhau 1 phút</option><option value="chung">Các phiếu chung 1 giờ</option></select>
        <span class="cl-hint">tự né phút đã có CLS của BN này và phút bác sĩ đang đăng nhập đã chỉ định cho BN khác ở mọi khoa; thêm vào phiếu cũ giữ giờ cũ</span><br>
        <span class="cl-used"></span>
        Phòng thực hiện thủ thuật: <select class="cl-phongtt" title="Ô &quot;Phòng chỉ định&quot; của phiếu thủ thuật mới tạo (và khi mở hộp Thủ thuật làm tay)"><option value="">Phòng đăng nhập</option></select><br>
        Khi HIS hỏi (đã chỉ định trong ngày, còn thời hạn, vượt số lần...): <select class="cl-pol">
          <option value="wait">Dừng chờ tôi chọn trên HIS</option><option value="ok">Tự bấm Tiếp tục</option></select>
      </div>
      <div class="cl-actions"><button type="button" class="cl-go">Chỉ định</button><button type="button" class="cl-stop" disabled>Dừng</button></div>
      <div class="cl-status"></div>
      <div class="cl-prog" style="display:none"><div class="cl-prog-bar"></div><span class="cl-prog-txt"></span></div>
      <div class="cl-log"></div>`;
    document.body.appendChild(panel);
    const $ = s => panel.querySelector(s);

    const picked = new Map(); // k -> item
    const riengSet = new Set(); // k của DV muốn tách phiếu riêng (chế độ chung phiếu)
    let armed = 0;
    setStatus = m => { $('.cl-status').textContent = m; };
    const mode = () => (panel.querySelector('input[name="cl-mode"]:checked') || {}).value || 'chung';
    const OPT_KEY = 'clsChiDinhOpt';
    const saveOpt = () => {
      const ps = $('.cl-phongtt');
      try { chrome.storage.local.set({ [OPT_KEY]: { mode: mode(), gop: $('.cl-gop').checked, pol: $('.cl-pol').value, gioMode: $('.cl-giomode').value,
        phongTt: phongTtPref, phongTtTen: phongTtPref ? (ps.options[ps.selectedIndex]?.text || '') : '' } }); } catch (_) {}
    };
    // Ô chọn phòng thủ thuật: lấy danh sách từ ô "Phòng chỉ định" (phongttpt) của HIS
    let phongTtTen = '';
    function fillPhongTt() {
      const ps = $('.cl-phongtt'), src = $id('phongttpt');
      const ds = Array.from(src?.options || []).filter(o => o.value && o.value !== '0' && o.value !== '-1').map(o => [o.value, o.text.trim()]);
      if (phongTtPref && !ds.some(d => d[0] === phongTtPref)) ds.push([phongTtPref, phongTtTen || ('mã ' + phongTtPref)]);
      const sp = sessPhong(), spTen = ds.find(d => d[0] === sp)?.[1];
      ps.innerHTML = `<option value="">Phòng đăng nhập${spTen ? ' (' + esc(spTen) + ')' : ''}</option>` + ds.map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join('');
      ps.value = phongTtPref;
    }
    $('.cl-phongtt').addEventListener('mousedown', () => { if ($('.cl-phongtt').options.length <= 1) fillPhongTt(); });
    $('.cl-phongtt').addEventListener('change', () => { phongTtPref = $('.cl-phongtt').value; saveOpt(); });
    fillPhongTt();
    try {
      chrome.storage.local.get(OPT_KEY, v => {
        const o = v && v[OPT_KEY];
        if (!o) return;
        if (o.phongTt) { phongTtPref = String(o.phongTt); phongTtTen = o.phongTtTen || ''; fillPhongTt(); }
        const r = panel.querySelector(`input[name="cl-mode"][value="${o.mode}"]`); if (r) r.checked = true;
        $('.cl-gop').checked = !!o.gop;
        if (o.pol) $('.cl-pol').value = o.pol;
        if (o.gioMode) $('.cl-giomode').value = o.gioMode;
        syncMode();
      });
    } catch (_) {}
    function syncMode() { $('.cl-gopl').style.opacity = mode() === 'chung' ? 1 : 0.45; $('.cl-gop').disabled = mode() !== 'chung'; renderSel(); }
    const TAG = { xn: 'XN', cdha: 'CĐHA', tt: 'TT' };
    // Ghi log + cuộn khung log và cả bảng xuống cuối (bảng cao hơn màn hình thì log nằm dưới cùng)
    const log = m => {
      const box = $('.cl-log'); const d = document.createElement('div'); d.textContent = m; box.appendChild(d); box.scrollTop = 1e9;
      const pn = box.closest('#bhyt-cls-panel'); if (pn) pn.scrollTop = pn.scrollHeight;
    };
    // Thanh tiến độ ngay trên LOG
    let progTimer = null;
    const prog = (a, b, label = '') => {
      const box = $('.cl-prog'); clearTimeout(progTimer);
      const pct = b > 0 ? Math.max(0, Math.min(100, Math.round(a * 100 / b))) : 0;
      box.style.display = ''; box.classList.remove('done');
      $('.cl-prog-bar').style.width = pct + '%';
      $('.cl-prog-txt').textContent = `${label ? label + ' · ' : ''}${pct}%`;
    };
    const progEnd = (msg = 'Hoàn thành') => {
      const box = $('.cl-prog'); if (box.style.display === 'none') return;
      $('.cl-prog-bar').style.width = '100%'; $('.cl-prog-txt').textContent = `${msg} · 100%`; box.classList.add('done');
      clearTimeout(progTimer); progTimer = setTimeout(() => { box.style.display = 'none'; }, 5000);
    };
    const disarm = () => { armed = 0; $('.cl-go').textContent = 'Chỉ định'; $('.cl-go').classList.remove('armed'); };
    const line = (x, btn) => `<div class="cl-it" data-k="${esc(x.k)}"><span class="cl-tag cl-${x.t}">${TAG[x.t]}</span>` +
      `<span class="cl-ma">${esc(x.dmdc)}</span><span class="cl-ten" title="${esc(x.ten)} | ${esc(x.loai)} | ${esc(x.grpName)}">${esc(x.ten)}</span>` +
      `<span class="cl-gia">${money(x.gia)}</span>${btn}</div>`;
    const renderSel = () => {
      try { showUsed(); } catch (_) {} // cập nhật cảnh báo giờ (có/không có thủ thuật); lúc khởi tạo showUsed chưa có
      const a = [...picked.values()];
      const rg = x => mode() === 'chung'
        ? `<label class="cl-rg" title="Tạo phiếu riêng cho dịch vụ này"><input type="checkbox" class="cl-rgc"${riengSet.has(x.k) ? ' checked' : ''}>riêng</label>` : '';
      $('.cl-sel').innerHTML = a.length ? a.map(x => line(x, rg(x) + '<b class="cl-rm" title="Bỏ">✕</b>')).join('') : '<div class="cl-empty">Chưa chọn dịch vụ nào - tìm ở ô trên rồi bấm +</div>';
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
    // ---- Phiếu CLS đã có + Xóa ----
    let haveList = [], haveSeq = 0, delArmed = 0;
    const delDisarm = () => { delArmed = 0; $('.cl-del').textContent = '🗑 Xóa phiếu đã chọn'; $('.cl-del').classList.remove('armed'); };
    const renderHave = () => {
      $('.cl-have-n').textContent = haveList.length ? `${haveList.length} phiếu` : '';
      $('.cl-have-list').innerHTML = haveList.length ? haveList.map((p, i) =>
        `<label class="cl-hv${p.locked ? ' locked' : ''}" title="${esc((p.dvs || []).join('\n'))}"><input type="checkbox" data-i="${i}"${p.locked ? ' disabled' : ''}>` +
        `<span class="cl-tag cl-${p.t}">${TAG[p.t]}</span><span class="cl-so">${esc(p.so)}</span><span class="cl-hg">${esc(p.gio)}</span>` +
        `<span class="cl-hd">${p.locked ? '🔒 có KQ/đã TT - ' : ''}${p.dvs ? (p.dvs.length ? esc(p.dvs.join('; ')) : '<i>(phiếu rỗng)</i>') : '?'}</span></label>`).join('')
        : '<div class="cl-empty">Chưa có phiếu CLS nào</div>';
      delDisarm();
    };
    const loadHave = async () => {
      const stt = $('.cl-pdt').value;
      const seq = ++haveSeq;
      if (!stt) { haveList = []; renderHave(); return; }
      $('.cl-have-list').innerHTML = '<div class="cl-empty">Đang đọc...</div>';
      let l = [];
      try { l = await listPhieuCls(stt); } catch (_) {}
      if (seq !== haveSeq) return;
      haveList = l; renderHave();
    };
    $('.cl-have-ref').addEventListener('click', () => { if (!running) loadHave(); });
    $('.cl-have-list').addEventListener('change', delDisarm);
    $('.cl-del').addEventListener('click', async () => {
      if (running) return;
      const stt = $('.cl-pdt').value;
      const list = Array.from(panel.querySelectorAll('.cl-have-list input:checked')).map(c => haveList[+c.dataset.i]).filter(Boolean);
      if (!list.length) { log('Tick phiếu CLS cần xóa ở mục "Phiếu CLS đã có"'); return; }
      const c = ctx();
      if (!c.svv || `${c.svv}|${c.dt}|${c.gt}` !== catKey) { log('BN trên HIS đã đổi - bấm ↻ để nạp lại'); return; }
      if (!delArmed || Date.now() - delArmed > 8000) {
        delArmed = Date.now();
        $('.cl-del').textContent = `Bấm lần nữa: XÓA ${list.length} phiếu (${list.map(p => p.so.replace(/^.*\./, '')).join(', ')})`;
        $('.cl-del').classList.add('armed');
        return;
      }
      delDisarm();
      running = true; stop = false;
      $('.cl-go').disabled = $('.cl-del').disabled = true; $('.cl-stop').disabled = false; $('.cl-log').innerHTML = '';
      log(`${c.name} - phiếu ${stt}: xóa ${list.length} phiếu CLS`);
      try {
        const r = await deleteRun(stt, list, log, $('.cl-pol').value, prog);
        log(`—— Kết quả: 🗑 ${r.ok.length} đã xóa | ⚠ ${r.fail.length} chưa xóa được`);
        progEnd(`Xóa xong ${r.ok.length}/${list.length}`);
      } catch (e) {
        progEnd('Dừng vì lỗi');
        log('❌ ' + e.message);
        await closePopup(true).catch(() => {});
        log('⚠ Kiểm tra lại hộp Cận lâm sàng / phiếu điều trị trên HIS (có thể đang mở dở).');
      } finally {
        running = false; setStatus(''); $('.cl-go').disabled = $('.cl-del').disabled = false; $('.cl-stop').disabled = true;
        loadHave(); fillSuggest();
      }
    });

    let usedNow = new Map();
    const showUsed = () => {
      const stt = $('.cl-pdt').value;
      const m = toMin($('.cl-gio').value);
      const ks = [...usedNow.keys()].sort((a, b) => a - b);
      const self = ks.filter(k => !/^BN /.test(usedNow.get(k))), oth = ks.filter(k => /^BN /.test(usedNow.get(k)));
      const clash = (m != null && usedNow.has(m) ? ` <b style="color:#c62828">⚠ ${fmtMin(m)} trùng ${esc(usedNow.get(m))} - khi chạy sẽ lùi sang phút trống</b>` : '') +
        chotWarns(m, [...picked.values()].some(x => x.t === 'tt')).map(w => `<br><b style="color:#e65100">⚠ ${esc(w)}</b>`).join('');
      $('.cl-used').innerHTML = stt ? `Giờ lập tờ điều trị: <b>${esc(tdtTime(stt) || '?')}</b> | CLS của BN này: ${self.length ? esc(self.map(fmtMin).join(', ')) : 'chưa có'}` +
        ` | BS này với BN khác: <span title="${esc(oth.map(k => usedNow.get(k)).join('\n'))}">${oth.length ? esc(oth.map(fmtMin).join(', ')) : 'chưa có'}</span>` +
        (usedNow.info ? ` <span class="cl-hint">(${esc(usedNow.info)})</span>` : '') + `${clash}<br>` : '';
    };
    let sugSeq = 0;
    const fillSuggest = async fresh => {
      const stt = $('.cl-pdt').value;
      if (!stt) { usedNow = new Map(); showUsed(); return; }
      const seq = ++sugSeq;
      $('.cl-used').innerHTML = 'Đang quét giờ chỉ định của bác sĩ trên các khoa...<br>';
      let u;
      try { u = await usedTimes(ngayOf(stt), fresh === true); } catch (_) { u = new Map(); }
      if (seq !== sugSeq) return; // đã đổi phiếu trong lúc quét
      usedNow = u;
      const m = suggestTime(stt, usedNow);
      if (m != null) $('.cl-gio').value = fmtMin(m);
      showUsed();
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
      fillSuggest();
      loadHave();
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
      if (!open && !running) { refresh(); renderSets(); fillPhongTt(); setTimeout(() => $('.cl-q').focus(), 50); }
    });
    $('.cl-x').addEventListener('click', () => { panel.style.display = 'none'; });
    $('.cl-ref').addEventListener('click', () => { if (!running) { catKey = ''; refresh(); } });
    $('.cl-q').addEventListener('input', renderRes);
    $('.cl-type').addEventListener('change', renderRes);
    $('.cl-pdt').addEventListener('change', () => { disarm(); fillSuggest(); loadHave(); });
    $('.cl-sug').addEventListener('click', () => fillSuggest(true));
    $('.cl-gio').addEventListener('input', () => { disarm(); showUsed(); });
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
      const k = e.target.closest('.cl-it').dataset.k;
      picked.delete(k); riengSet.delete(k); renderSel(); renderRes();
    });
    $('.cl-sel').addEventListener('change', e => {
      if (!e.target.classList.contains('cl-rgc')) return;
      const k = e.target.closest('.cl-it').dataset.k;
      if (e.target.checked) riengSet.add(k); else riengSet.delete(k);
      disarm();
    });
    panel.querySelectorAll('input[name="cl-mode"]').forEach(r => r.addEventListener('change', () => { syncMode(); saveOpt(); }));
    $('.cl-gop').addEventListener('change', () => { saveOpt(); disarm(); });
    $('.cl-pol').addEventListener('change', saveOpt);
    $('.cl-giomode').addEventListener('change', () => { saveOpt(); disarm(); });
    $('.cl-clear').addEventListener('click', e => { e.preventDefault(); picked.clear(); riengSet.clear(); renderSel(); renderRes(); });
    $('.cl-setsel').addEventListener('change', async () => {
      const n = $('.cl-setsel').value;
      if (!n) return;
      const s = await getSets();
      const idx = catalog ? new Map(catalog.items.map(x => [x.k, x])) : new Map();
      let miss = 0;
      (s[n] || []).forEach(x => {
        const y = idx.get(x.k) || (catalog ? null : x);
        if (!y) { miss++; return; }
        picked.set(y.k, y);
        if (x.rieng) riengSet.add(y.k); else riengSet.delete(y.k);
      });
      if (miss) log(`⚠ Bộ "${n}": ${miss} dịch vụ không còn trong danh mục`);
      renderSel(); renderRes();
    });
    $('.cl-setsave').addEventListener('click', async () => {
      const n = $('.cl-setname').value.trim();
      if (!n) { $('.cl-setname').focus(); return; }
      if (!picked.size) { log('Chưa chọn dịch vụ nào để lưu bộ'); return; }
      const s = await getSets();
      s[n] = [...picked.values()].map(({ k, t, grp, grpName, ma, dmdc, ten, loai, gia }) => ({ k, t, grp, grpName, ma, dmdc, ten, loai, gia, rieng: riengSet.has(k) }));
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
      const opt = { mode: mode(), gop: mode() === 'chung' && $('.cl-gop').checked, policy: $('.cl-pol').value, gio: $('.cl-gio').value, gioMode: $('.cl-giomode').value };
      const items = [...picked.values()].map(x => ({ ...x, rieng: opt.mode === 'chung' && riengSet.has(x.k) }));
      if (!stt) { log('Chọn phiếu điều trị'); return; }
      if (!items.length) { log('Chưa chọn dịch vụ nào'); return; }
      const c = ctx();
      if (!c.svv || `${c.svv}|${c.dt}|${c.gt}` !== catKey) { log('BN trên HIS đã đổi - bấm ↻ để nạp lại rồi chọn lại'); return; }
      // Bấm 2 lần để xác nhận (tránh hộp confirm của trình duyệt)
      if (!armed || Date.now() - armed > 8000) {
        armed = Date.now();
        $('.cl-go').textContent = `Bấm lần nữa: chỉ định ${items.length} DV vào phiếu ${stt}${opt.gio ? ` từ ${opt.gio}` : ''}`;
        $('.cl-go').classList.add('armed');
        await loadChotCfg();
        chotWarns(toMin(opt.gio), items.some(x => x.t === 'tt')).forEach(w => log('⚠ ' + w));
        return;
      }
      disarm();
      running = true; stop = false;
      $('.cl-go').disabled = $('.cl-del').disabled = true; $('.cl-stop').disabled = false; $('.cl-log').innerHTML = '';
      log(`${c.name} - phiếu ${stt}: ${items.length} dịch vụ - ${opt.mode === 'rieng' ? 'mỗi DV 1 phiếu' : `chung phiếu${opt.gop ? ', thêm vào phiếu sẵn có' : ''}`}` +
        ` - giờ: ${opt.gioMode === 'chung' ? 'các phiếu chung 1 giờ' : 'mỗi phiếu cách 1 phút'}` +
        ` - HIS hỏi: ${opt.policy === 'wait' ? 'chờ bạn chọn' : 'tự Tiếp tục'}`);
      try {
        opt.prog = prog;
        const r = await run(stt, items, log, opt);
        log(`—— Kết quả: ✅ ${r.ok.length} đã chỉ định | ⏭ ${r.dup.length} đã có sẵn | ⚠ ${r.miss.length} không làm được`);
        progEnd(`Chỉ định xong ${r.ok.length}/${items.length}`);
        r.miss.forEach(x => log(`  ⚠ ${x.dmdc} ${x.ten}`));
        if (r.ok.length || r.dup.length) { [...r.ok, ...r.dup].forEach(x => { picked.delete(x.k); riengSet.delete(x.k); }); renderSel(); renderRes(); }
      } catch (e) {
        progEnd(e.message === 'Đã dừng' ? 'Đã dừng' : 'Dừng vì lỗi');
        log('❌ ' + e.message);
        await closePopup(true).catch(() => {});
        log('⚠ Kiểm tra lại hộp Cận lâm sàng / phiếu điều trị trên HIS (có thể đang mở dở).');
      } finally { running = false; setStatus(''); $('.cl-go').disabled = $('.cl-del').disabled = false; $('.cl-stop').disabled = true; fillSuggest(); loadHave(); }
    });
  }

  const style = document.createElement('style');
  style.textContent = `
    #bhyt-cls-launch { position: fixed; left: 440px; bottom: 12px; z-index: 2147483000; padding: 6px 12px; font: bold 12px Arial;
      color: #fff; background: #00695c; border: 1px solid #004d40; border-radius: 4px; cursor: pointer; box-shadow: 0 2px 6px rgba(0,0,0,.3); }
    #bhyt-cls-panel { display: none; flex-direction: column; position: fixed; left: 12px; bottom: 48px; z-index: 2147483000;
      width: 560px; max-width: calc(100vw - 24px); max-height: calc(100vh - 60px); box-sizing: border-box; background: #fff;
      overflow-y: auto; overscroll-behavior: contain;
      border: 1px solid #00695c; border-radius: 6px; font: 12px Arial; color: #222; box-shadow: 0 4px 16px rgba(0,0,0,.3); }
    #bhyt-cls-panel .cl-head { position: sticky; top: 0; z-index: 2; }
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
    #bhyt-cls-panel .cl-res { flex-shrink: 0; overflow: auto; max-height: 30vh; min-height: 90px; margin: 0 10px; border: 1px solid #e0e0e0; }
    #bhyt-cls-panel .cl-sel { flex-shrink: 0; overflow: auto; max-height: 22vh; min-height: 30px; margin: 0 10px; border: 1px solid #b2dfdb; background: #f1f8f7; }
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
    #bhyt-cls-panel .cl-have { border-bottom: 1px solid #ddd; padding: 4px 10px; }
    #bhyt-cls-panel .cl-have-h { display: flex; align-items: center; gap: 6px; font-weight: bold; color: #004d40; }
    #bhyt-cls-panel .cl-have-n { flex: 1; font-weight: normal; color: #555; }
    #bhyt-cls-panel .cl-have-list { max-height: 16vh; overflow: auto; margin-top: 3px; }
    #bhyt-cls-panel .cl-hv { display: flex; align-items: center; gap: 6px; padding: 1px 2px; cursor: pointer; white-space: nowrap; }
    #bhyt-cls-panel .cl-hv.locked { color: #999; cursor: default; }
    #bhyt-cls-panel .cl-so { flex: none; width: 150px; color: #444; font-size: 11px; overflow: hidden; text-overflow: ellipsis; }
    #bhyt-cls-panel .cl-hg { flex: none; width: 38px; color: #00695c; }
    #bhyt-cls-panel .cl-hd { flex: 1; overflow: hidden; text-overflow: ellipsis; }
    #bhyt-cls-panel .cl-del { background: #fff3f3; color: #c62828; border-color: #e57373; }
    #bhyt-cls-panel .cl-del.armed { background: #c62828; color: #fff; border-color: #8e0000; }
    #bhyt-cls-panel .cl-rg { flex: none; font-size: 11px; color: #555; cursor: pointer; white-space: nowrap; }
    #bhyt-cls-panel .cl-rg input { margin: 0 2px 0 0; vertical-align: -2px; }
    #bhyt-cls-panel .cl-opt { padding: 6px 10px 2px; line-height: 1.7; color: #004d40; }
    #bhyt-cls-panel .cl-opt label { margin-right: 8px; cursor: pointer; }
    #bhyt-cls-panel .cl-hint { color: #777; font-size: 11px; }
    #bhyt-cls-panel .cl-pol { font: 12px Arial; }
    #bhyt-cls-panel .cl-status { padding: 4px 10px; font-weight: bold; color: #bf360c; }
    #bhyt-cls-panel .cl-status:empty { display: none; }
    #bhyt-cls-panel .cl-actions { display: flex; gap: 6px; padding: 6px 10px; }
    #bhyt-cls-panel button { padding: 3px 8px; font: bold 12px Arial; cursor: pointer; border-radius: 3px; border: 1px solid #999; background: #f5f5f5; }
    #bhyt-cls-panel .cl-go { background: #00695c; color: #fff; border-color: #004d40; }
    #bhyt-cls-panel .cl-go.armed { background: #e65100; border-color: #bf360c; }
    #bhyt-cls-panel .cl-stop { background: #c62828; color: #fff; border-color: #8e0000; }
    #bhyt-cls-panel button:disabled { opacity: .5; cursor: default; }
    #bhyt-cls-panel .cl-log { flex-shrink: 0; overflow: auto; min-height: 60px; max-height: 35vh; margin: 0 10px 8px; padding: 6px 8px; white-space: pre-wrap;
      word-break: break-word; font: 12.5px/1.45 Consolas, monospace; background: #f4faf9; border: 1px solid #cfe8e4; border-radius: 4px; }
    #bhyt-cls-panel .cl-log:empty { display: none; }
    #bhyt-cls-panel .cl-prog { position: relative; flex-shrink: 0; height: 18px; margin: 2px 10px 4px; background: #e0f2f1; border: 1px solid #80cbc4; border-radius: 9px; overflow: hidden; }
    #bhyt-cls-panel .cl-prog-bar { height: 100%; width: 0; background: linear-gradient(90deg, #26a69a, #00897b); transition: width .3s; }
    #bhyt-cls-panel .cl-prog.done .cl-prog-bar { background: #43a047; }
    #bhyt-cls-panel .cl-prog-txt { position: absolute; inset: 0; text-align: center; font: bold 11px/18px Arial; color: #004d40; text-shadow: 0 0 3px #fff; }
  `;
  document.documentElement.appendChild(style);

  const init = () => { if ($id('gbox_list_benhnhan') && $id('bt_cls')) buildUi(); };
  init();
  const iv = setInterval(() => { init(); if ($id('bhyt-cls-launch')) clearInterval(iv); }, 1500);

  // Làm tay: mở hộp Thủ thuật / Gói dịch vụ -> ô "Phòng chỉ định" chọn sẵn phòng đã chọn trên bảng / phòng đăng nhập (người dùng vẫn đổi được)
  const PHONG_DLG = [['ttpt_modal', 'phongttpt'], ['goidv_modal', 'phongttpt_goidichvu']];
  const wasOpen = {};
  setInterval(() => {
    for (const [dlg, sel] of PHONG_DLG) {
      const open = shown($id(dlg));
      if (open && !wasOpen[dlg]) {
        const ph = phongTt();
        [300, 1200].forEach(ms => setTimeout(() => {
          const s = $id(sel);
          if (s && ph && s.value !== ph && Array.from(s.options).some(o => o.value === ph) && !s.dataset.bhytTouched) setSel(sel, ph);
        }, ms));
        const s = $id(sel);
        if (s && !s.dataset.bhytHook) { s.dataset.bhytHook = '1'; s.addEventListener('mousedown', () => { s.dataset.bhytTouched = '1'; }); }
      }
      if (!open && wasOpen[dlg]) { const s = $id(sel); if (s) delete s.dataset.bhytTouched; }
      wasOpen[dlg] = open;
    }
  }, 500);
})();
