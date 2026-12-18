// Trang Danh mục dịch vụ (/web_his/dich_vu): đồng bộ "Tên hiển thị" = "Tên dịch vụ" cho các dịch vụ bị lệch.
// Chạy ở MAIN world (dùng jQuery + nút "Cập nhật" #capnhat_cdha của HIS).
// Không tin form tự điền của HIS: load_cdha bỏ sót chuyên khoa / chi tiết chuyên khoa (ô chọn), cờ Thông tư 37,
// DV cộng thêm và so sánh các cờ BHYT chi/không tính công khám/khám DV/có CLS với 'Yes' (luôn false).
// Vì vậy script tự điền form đúng giá trị đang lưu của dịch vụ (lấy từ API danh sách), chỉ đổi ô Tên hiển thị,
// rồi bấm "Cập nhật" của HIS; sau khi lưu đọc lại danh sách và so sánh mọi trường để phát hiện thay đổi ngoài ý muốn.
(function () {
  if (window.top !== window || !/\/web_his\/dich_vu\/?$/i.test(location.pathname) || window.__bhytDvTht) return;
  window.__bhytDvTht = true;

  const $ = () => window.jQuery;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const now = () => performance.now();
  const norm = (s) => String(s == null ? '' : s).normalize('NFC').replace(/\s+/g, ' ').trim();
  const ca = (a) => encodeURIComponent(a.map((x) => (x == null ? '' : String(x))).join('```'));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const truthy = (v) => v === true || /^(1|true|yes)$/i.test(String(v == null ? '' : v).trim());
  // Các trường chỉ phản ánh cách đọc danh sách, không phải dữ liệu lưu
  const IGNORE = new Set(['TEN_HIEN_THI', '__t', '__loai', '__kq', '__conf', '__plan', '__target']);
  // HIS (suadichvu) trả "0" khi Tên hiển thị mới đã là tên hiển thị của dịch vụ khác (mọi loại, kể cả DV ngừng).
  // Khi trùng: lưu Tên DV + "." (vẫn trùng thì "..", ... tối đa MAX_DOT) - cách người dùng chọn để phân biệt.
  const key = (s) => norm(s).toLowerCase();
  const MAX_DOT = 5;
  // Tên hiển thị = Tên DV, hoặc Tên DV + dấu chấm ở cuối, đều coi là đã khớp
  const base = (s) => key(s).replace(/\.+$/, '').trim();
  const nameFor = (r, d) => String(r.TEN_DV || '').trim() + '.'.repeat(d);

  const S = { loai: [], rows: [], sel: new Set(), running: false, stop: false, armed: 0, block: false, filter: '', ht: new Map(), imp: null, impName: '' };

  function htAdd(r) {
    const k = key(r.TEN_HIEN_THI);
    if (!k) return;
    if (!S.ht.has(k)) S.ht.set(k, new Map());
    S.ht.get(k).set(String(r.MA_DV), r);
  }
  function htDel(r) {
    const k = key(r.TEN_HIEN_THI);
    if (k && S.ht.has(k)) S.ht.get(k).delete(String(r.MA_DV));
  }
  // Các dịch vụ khác đang dùng tên đích làm tên hiển thị
  function conflicts(r, name) {
    const m = S.ht.get(key(name == null ? r.TEN_DV : name));
    return m ? [...m.values()].filter((x) => String(x.MA_DV) !== String(r.MA_DV)) : [];
  }
  // Số dấu chấm nhỏ nhất (từ `from`) để tên không trùng; -1 nếu hết cách
  function planDots(r, from) {
    for (let d = from || 0; d <= MAX_DOT; d++) if (!conflicts(r, nameFor(r, d)).length) return d;
    return -1;
  }
  const planText = (d) => (d > 0 ? `Sẽ lưu thêm ${d} dấu chấm (tên gốc trùng)` : '');
  const confText = (c) => 'Trùng tên hiển thị: ' + c.map((x) => x.MA_DV + ' (' + x.__loai + (String(x.TRANGTHAI) !== '1' ? ', ngừng' : '') + ')').join(', ');

  async function getJson(url) {
    const r = await fetch(url, { credentials: 'include', cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return JSON.parse(await r.text());
  }

  // Một dịch vụ chỉ nằm trong đúng 1 danh sách theo tham số ttbhyt của load_ds_dichvu: 4 = Thông tư 37, 1 = BHYT, 0 = khác.
  async function loadLoai(maLoai) {
    const m = new Map();
    for (const t of [4, 1, 0]) {
      for (const hd of [1, 0]) {
        const a = await getJson('danhsachloaidv_chitiet?url=' + ca([maLoai, '', '', t, hd]));
        for (const r of a || []) if (!m.has(String(r.MA_DV))) m.set(String(r.MA_DV), Object.assign({ __t: t, __loai: maLoai }, r));
      }
    }
    return m;
  }

  // ---------------------------------------------------------------- điền form như load_cdha (đã sửa)
  function setSel(id, v) {
    const el = document.getElementById(id);
    if (!el) return;
    const val = v == null ? '' : String(v);
    if (el.tagName === 'SELECT') {
      el.querySelectorAll('option[data-bhyt-tmp]').forEach((o) => o.remove());
      if (val !== '' && ![...el.options].some((o) => o.value === val)) {
        const o = document.createElement('option');
        o.value = val; o.text = val; o.setAttribute('data-bhyt-tmp', '1');
        el.appendChild(o);
      }
      el.value = val;
      if (val === '' && el.value !== '') el.selectedIndex = -1;
    } else el.value = val;
  }
  const setChk = (id, on) => { const el = document.getElementById(id); if (el) el.checked = !!on; };

  function fillForm(r) {
    setSel('maloai_cdha', r.LOAI_DV || r.__loai);
    setSel('sqd_spl_m_cm', r.MA_BAOCAO_QD_PL_M_CM);
    setSel('gioi_han_chi_dinh', r.GIOI_HAN_CHI_DINH);
    setSel('loai_baohiem_bhyt_pvi', r.TRANGTHAI_BHYT_PVI == null ? 0 : r.TRANGTHAI_BHYT_PVI);
    setSel('ma_mayttpt_md', r.STT_MA_MAYTTPT);
    setSel('ma_nhom_goi_thau', r.MA_GOI_THAU_VT);
    setSel('ma_nhom_nhom_thau', r.MA_NHOM_THAU_VT);
    setSel('so_cv_gui_bhxh', r.SO_CV_GUI_BHXH);
    setSel('loaimau', r.LOAI_MAU);
    setSel('ma_CDHA1', r.MA_DV);
    setSel('ten_cdha1', r.TEN_DV);
    setSel('ten_dichvu_6556', r.TEN_NOIDUNG_6556);
    setSel('gia_cdha1', r.GIA_DV);
    setSel('ten_hthi', r.TEN_HIEN_THI);
    setSel('manhomdv', r.MA_NHOM_DV);
    setSel('chuyen_khoa', r.CHUYENKHOA == null || r.CHUYENKHOA === '' ? '0' : r.CHUYENKHOA);
    setSel('chitiet_chuyenkhoa', r.CHITIETCHUYENKHOA == null || r.CHITIETCHUYENKHOA === '' ? '0' : r.CHITIETCHUYENKHOA);
    setSel('MaBaoCao1', r.MABAOCAO);
    setSel('sttbaocao', r.MABAOCAO_BYT);
    setSel('giachenhlech', r.GIA_CHENHLECH_BHYT);
    setSel('MaBaoCao5084', r.MABAOCAO_5084);
    setSel('kyhieudichvu', r.KYHIEUDV);
    setChk('hoatdong1', String(r.TRANGTHAI) === '1');
    setChk('trangthai_bhyt1', truthy(r.TT_BHYT_CHI));
    setChk('tinh_congkham2', truthy(r.KHONGTINHCONGKHAM));
    setChk('khamdv', truthy(r.KHAM_DV));
    setChk('cocls', truthy(r.COCANLAMSANG));
    setChk('thongtu37', r.__t === 4);
    setChk('dichvucongthem', truthy(r.DV_CD_THEM));
    setSel('ma_dvkt_dmdc', r.MA_DICHVU_KYTHUAT_DMDC);
    setSel('ma_tt4350_dmdc', r.MA_THONGTU_43_50_DMDC);
    setSel('ma_tt37_dmdc', r.MA_THONGTU_37_DMDC);
    setSel('tien_ngoai_bhyt', r.TIEN_NGOAI_BHYT);
    setSel('gia208_3_bh', r.GIA_THANG10);
    setSel('gia208_3_kbh', r.GIA_THANG10_KOBAOHIEM);
    setSel('solan_cdha', r.SOLANTHUCHIEN);
    setChk('kythuatcao', String(r.DICHVU_KY_THUAT_CAO) === '1');
    setSel('tylethanhtoan', r.PHANTRAM_BHXH_TT);
    setSel('giacobh_tt22', r.GIACOBH_TT22);
    setSel('giakobh_tt21', r.GIAKOBH_TT21);
    setSel('ma_tt15', r.MA_TT15);
    setSel('ten_tt15', r.TEN_TT15);
    setChk('dichvu_tt37', String(r.DICHVU_TT37) === '1');
    setChk('sudung_tt37', String(r.SUDUNG_TT37) === '1');
    setSel('phan_theo_gioi_tinh', r.PHAN_THEO_GIOI_TINH == null ? '-1' : r.PHAN_THEO_GIOI_TINH);
    setSel('giabaohiem_tt39', r.GIABAOHIEM_TT39);
    setSel('giakhongbh_tt39', r.GIAKHONGBH_TT39);
    setSel('giabaohiem_tt37_tt39', r.GIACOBH_TT37_TT39);
    setSel('giakhongbh_tt37_tt39', r.GIAKBH_TT37_TT39);
    setSel('ma_cv7603', r.MA_DV_CV7603);
    setSel('ngayapdung', r.NGAY_AP_DUNG_7603);
    setSel('giakhongbh_tt14', r.GIAKOBH_TT14_TT39);
    setSel('giabaohiem_tt13', r.GIACOBH_TT13_TT39);
    setSel('ten_dichvu_TT1314', r.TEN_DV_TT13_14);
    setSel('ma_nhom9324', r.MA_NHOM_9324);
    setSel('ngay_capnhat_manhom9324', r.NGAY_HL_NHOM9234);
    setChk('vetThuongTaiPhat', String(r.VET_THUONG_TP) === '1');
    setSel('don_vi_do', r.DON_VI_DO);
    setSel('ma_chi_so_dmdc', r.MA_CHI_SO_DMDC);
    setSel('ten_chi_so_dmdc', r.TEN_CHI_SO_DMDC);
  }

  // ---------------------------------------------------------------- lưu 1 dịch vụ
  let lastSave = null;
  function hookAjax() {
    const jq = $();
    if (!jq || jq.__bhytDvThtHook) return;
    jq.__bhytDvThtHook = true;
    // Trong lúc chạy chặn lệnh tải lại lưới (HIS tải lại ~1.600 dòng sau mỗi lần lưu)
    jq.ajaxPrefilter((opt, _o, xhr) => {
      if (S.block && /danhsachloaidv_chitiet/.test(opt.url || '')) xhr.abort();
    });
    jq(document).ajaxComplete((_e, xhr, opt) => {
      if (/(^|\/)suadichvu\?/.test(opt.url || '')) {
        lastSave = { text: String(xhr.responseText || '').trim(), status: xhr.status };
      }
    });
  }

  function closePopup() {
    const msg = document.getElementById('popup_message');
    const t = msg ? msg.textContent.trim() : '';
    const ok = document.getElementById('popup_ok');
    if (ok) ok.click();
    else if ($().alerts && $().alerts._hide) $().alerts._hide();
    return t;
  }

  async function saveOne(r, ten) {
    fillForm(r);
    if (!String(r.TEN_DV || '').trim()) throw new Error('Tên dịch vụ trống');
    setSel('ten_hthi', ten);
    lastSave = null;
    const t0 = now();
    document.getElementById('capnhat_cdha').click();
    while (!lastSave && now() - t0 < 20000) {
      await sleep(150);
      const m = document.getElementById('popup_message');
      if (!lastSave && m && /không được trống|không đúng/i.test(m.textContent)) throw new Error('HIS báo: ' + closePopup());
    }
    if (!lastSave) throw new Error('Không thấy phản hồi lưu sau 20 giây');
    await sleep(200);
    closePopup();
    if (lastSave.text !== '1') {
      const e = new Error('HIS từ chối tên "' + ten + '" (trả "' + lastSave.text.slice(0, 60) + '")');
      e.rejected = true;
      throw e;
    }
    htDel(r);
    htAdd({ MA_DV: r.MA_DV, TEN_HIEN_THI: ten, __loai: r.__loai, TRANGTHAI: r.TRANGTHAI });
  }

  // Lưu bằng nút Cập nhật thì HIS luôn tự đặt lại các trường ngày áp dụng và đổi ô trống thành " "
  // (MA_TT15, TEN_TT15, MA_DV_CV7603) - giống khi sửa tay, không phải lỗi của script.
  const HIS_SIDE = /^(NGAY_?AP_?DUNG|NGAYAPDUNG)/;
  function diffRow(a, b) {
    const bad = [], his = [];
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const k of keys) {
      if (IGNORE.has(k)) continue;
      const x = a[k] == null ? '' : String(a[k]);
      const y = b[k] == null ? '' : String(b[k]);
      if (x === y) continue;
      const s = k + ': "' + x + '" → "' + y + '"';
      if (HIS_SIDE.test(k) || x.trim() === y.trim()) his.push(s); else bad.push(s);
    }
    return { bad, his };
  }

  // ---------------------------------------------------------------- giao diện
  let box, logEl, listEl, infoEl;
  function log(msg, kind) {
    if (!logEl) return;
    const d = document.createElement('div');
    d.style.color = kind === 'err' ? '#c62828' : kind === 'ok' ? '#2e7d32' : kind === 'warn' ? '#b26a00' : '#333';
    d.textContent = msg;
    logEl.appendChild(d);
    logEl.scrollTop = logEl.scrollHeight;
  }

  function visibleRows() {
    const f = norm(S.filter).toLowerCase();
    return S.rows.filter((r) => !f || (r.MA_DV + ' ' + r.TEN_DV + ' ' + (r.TEN_HIEN_THI || '')).toLowerCase().includes(f));
  }

  function render() {
    const rows = visibleRows();
    const shown = rows.slice(0, 500);
    infoEl.textContent = `Lệch: ${S.rows.length} - đang chọn: ${S.sel.size}` + (rows.length > shown.length ? ` (hiện ${shown.length}/${rows.length})` : '');
    listEl.innerHTML = '<table style="border-collapse:collapse;width:100%;font-size:12px"><tr style="background:#e3eaf5;position:sticky;top:0">' +
      '<th><input type="checkbox" data-all></th><th>Loại</th><th>Mã</th><th>Tên dịch vụ</th><th>Tên hiển thị hiện tại</th><th>KQ</th></tr>' +
      shown.map((r) => `<tr data-id="${esc(r.MA_DV)}" style="border-top:1px solid #eee${String(r.TRANGTHAI) !== '1' ? ';color:#999' : ''}">` +
        `<td><input type="checkbox" data-id="${esc(r.MA_DV)}" ${S.sel.has(String(r.MA_DV)) ? 'checked' : ''}></td>` +
        `<td>${esc(r.__loai)}</td><td>${esc(r.MA_DV)}</td><td>${esc(r.TEN_DV)}</td>` +
        `<td style="color:#b26a00">${r.TEN_HIEN_THI == null || r.TEN_HIEN_THI === '' ? '<i>(trống)</i>' : esc(r.TEN_HIEN_THI)}</td>` +
        `<td data-kq>${esc(r.__kq || '')}</td></tr>`).join('') + '</table>';
  }

  async function scan() {
    if (S.running) return;
    const picked = [...box.querySelectorAll('[data-loai]:checked')].map((c) => c.getAttribute('data-loai'));
    const incOff = box.querySelector('[data-off]').checked;
    if (!picked.length && !S.imp) return log('Chọn ít nhất 1 loại dịch vụ.', 'warn');
    S.running = true;
    try {
      S.rows = []; S.sel.clear(); S.ht.clear();
      const byLoai = new Map();
      // Đọc mọi loại để dò trùng tên hiển thị trên toàn danh mục
      const all = [...new Set([...picked, ...S.loai.map((l) => l.MA_LOAI_DICH_VU)])];
      for (const l of all) {
        log('Đang đọc loại ' + l + '...');
        try { byLoai.set(l, await loadLoai(l)); } catch (e) { log('Không đọc được loại ' + l + ': ' + e.message, 'warn'); }
      }
      for (const m of byLoai.values()) for (const r of m.values()) htAdd(r);
      if (S.imp) { scanImported(byLoai, incOff); render(); S.running = false; return; }
      for (const l of picked) {
        const m = byLoai.get(l) || new Map();
        let n = 0, nc = 0;
        for (const r of m.values()) {
          if (!incOff && String(r.TRANGTHAI) !== '1') continue;
          if (base(r.TEN_DV) === base(r.TEN_HIEN_THI) || !norm(r.TEN_DV)) continue;
          const d = planDots(r, 0);
          r.__plan = d;
          r.__kq = d < 0 ? confText(conflicts(r)) + ` (kể cả thêm ${MAX_DOT} dấu chấm)` : planText(d);
          S.rows.push(r); n++;
          if (d > 0) nc++;
          if (d >= 0) S.sel.add(String(r.MA_DV));
        }
        log(`Loại ${l}: ${m.size} dịch vụ, ${n} lệch tên, trong đó ${nc} trùng tên với dịch vụ khác -> sẽ lưu Tên DV + dấu chấm.`, nc ? 'warn' : '');
      }
      render();
    } catch (e) { log('Lỗi đọc danh sách: ' + e.message, 'err'); }
    S.running = false;
  }

  // ---------------------------------------------------------------- nhập danh sách từ Excel
  // File cần cột MA_DV; có cột TEN_MUON_SUA thì đối chiếu với Tên DV trên HIS (khác thì không chọn).
  function scanImported(byLoai, incOff) {
    const his = new Map();
    for (const m of byLoai.values()) for (const [k, r] of m) if (!his.has(k)) his.set(k, r);
    let notFound = [], okCnt = 0, off = 0, diffName = 0, nc = 0;
    for (const [ma, want] of S.imp) {
      const r = his.get(ma);
      if (!r) { notFound.push(ma); continue; }
      if (!incOff && String(r.TRANGTHAI) !== '1') { off++; continue; }
      if (base(r.TEN_DV) === base(r.TEN_HIEN_THI)) { okCnt++; continue; }
      const d = planDots(r, 0);
      r.__plan = d;
      S.rows.push(r);
      if (want && base(want) !== base(r.TEN_DV)) {
        diffName++;
        r.__kq = 'Tên trong file khác Tên DV trên HIS: ' + want;
        continue;
      }
      r.__kq = d < 0 ? confText(conflicts(r)) + ` (kể cả thêm ${MAX_DOT} dấu chấm)` : planText(d);
      if (d > 0) nc++;
      if (d >= 0) S.sel.add(String(r.MA_DV));
    }
    log(`File ${S.impName}: ${S.imp.size} mã. Đã đúng: ${okCnt}. Cần sửa: ${S.rows.length} (${nc} sẽ thêm dấu chấm).` +
      (diffName ? ` Tên trong file khác Tên DV: ${diffName} (không chọn).` : '') +
      (off ? ` Đang ngừng (bỏ qua): ${off}.` : '') +
      (notFound.length ? ` Không thấy trên HIS: ${notFound.slice(0, 20).join(', ')}${notFound.length > 20 ? '...' : ''}.` : ''),
      notFound.length || diffName ? 'warn' : 'ok');
  }

  function readSheet(buf) {
    const u = new Uint8Array(buf);
    // Dòng trống trong .xls là "lỗ" của mảng -> Array.from để thành []
    if (u[0] === 0xd0 && u[1] === 0xcf) return Array.from(globalThis.bhytReadXls(buf), (r) => r || []);
    if (u[0] === 0x50 && u[1] === 0x4b && window.XLSX) {
      const wb = window.XLSX.read(u, { type: 'array' });
      return window.XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: '' });
    }
    // CSV / văn bản
    return new TextDecoder('utf-8').decode(u).split(/\r?\n/).map((l) => l.split(/[,;\t]/));
  }

  async function importFile(file) {
    if (S.running) return;
    try {
      const rows = readSheet(await file.arrayBuffer());
      const cell = (v) => (v == null ? '' : typeof v === 'number' ? String(Math.round(v)) : String(v).trim());
      const hi = rows.findIndex((r) => r.some((c) => /^MA_?DV$/i.test(cell(c))));
      if (hi < 0) throw new Error('không thấy cột MA_DV');
      const H = rows[hi].map((c) => cell(c).toUpperCase());
      const cMa = H.findIndex((h) => /^MA_?DV$/.test(h));
      const cTen = H.findIndex((h) => /^TEN_MUON_SUA$|^TEN_MOI$|^TEN_HIEN_THI_MOI$/.test(h));
      const imp = new Map();
      for (const r of rows.slice(hi + 1)) {
        const ma = cell(r[cMa]);
        if (!/^\d+$/.test(ma)) continue;
        imp.set(ma, cTen >= 0 ? cell(r[cTen]) : '');
      }
      if (!imp.size) throw new Error('file không có mã dịch vụ nào');
      S.imp = imp; S.impName = file.name;
      box.querySelector('[data-impinfo]').textContent = `Đang dùng: ${file.name} (${imp.size} mã)`;
      box.querySelector('[data-impclr]').style.display = '';
      log(`Đã nhập ${imp.size} mã từ ${file.name}` + (cTen >= 0 ? ' (có cột tên muốn sửa)' : '') + '. Đang quét...');
      await scan();
    } catch (e) { log('Không đọc được file: ' + e.message, 'err'); }
  }

  function markRow(r, kq) {
    r.__kq = kq;
    const td = listEl.querySelector(`tr[data-id="${CSS.escape(String(r.MA_DV))}"] [data-kq]`);
    if (td) td.textContent = kq;
  }

  async function run(onlyOne) {
    if (S.running) return;
    const todo = S.rows.filter((r) => S.sel.has(String(r.MA_DV)) && r.__kq !== 'OK');
    if (!todo.length) return log('Không có dịch vụ nào được chọn.', 'warn');
    if (!onlyOne) {
      if (now() - S.armed > 10000) { S.armed = now(); return log(`Bấm "Chạy tất cả" lần nữa trong 10 giây để lưu ${todo.length} dịch vụ.`, 'warn'); }
      S.armed = 0;
    }
    const list = onlyOne ? todo.slice(0, 1) : todo;
    S.running = true; S.stop = false; S.block = true; hookAjax();
    const keep = ['thongtu37', 'trangthai_bhyt1', 'hoatdong1'].map((id) => [id, document.getElementById(id) && document.getElementById(id).checked]);
    let ok = 0, fail = 0, skip = 0;
    const done = [];
    try {
      for (const r of list) {
        if (S.stop) { log('Đã dừng.', 'warn'); break; }
        // Tên gốc trùng thì thêm dấu chấm; HIS vẫn từ chối (trùng tên mà danh sách không thấy) thì thêm tiếp
        let d = planDots(r, 0), saved = false, err = null;
        while (d >= 0) {
          const ten = nameFor(r, d);
          try {
            await saveOne(r, ten);
            r.__target = ten; saved = true;
            break;
          } catch (e) {
            err = e;
            if (!e.rejected) break;
            htAdd({ MA_DV: '?' + d, TEN_HIEN_THI: ten, __loai: 'HIS báo trùng', TRANGTHAI: '1' });
            d = planDots(r, d + 1);
          }
        }
        if (saved) {
          ok++; done.push(r); markRow(r, d > 0 ? `Đã lưu (+${d} dấu chấm)` : 'Đã lưu');
          log(`✓ ${r.MA_DV} ${r.__target}`, 'ok');
        } else if (!err) {
          skip++; markRow(r, confText(conflicts(r)));
          log(`- Bỏ qua ${r.MA_DV} ${r.TEN_DV}: trùng cả khi thêm ${MAX_DOT} dấu chấm`, 'warn');
        } else {
          fail++; markRow(r, 'Lỗi'); log(`✗ ${r.MA_DV} ${r.TEN_DV}: ${err.message}`, 'err');
        }
        await sleep(250);
      }
      // Đọc lại để xác nhận: tên hiển thị đã đúng và các trường khác không đổi
      S.block = false;
      if (done.length) {
        log('Đang đọc lại danh sách để kiểm tra...');
        const after = new Map();
        for (const l of [...new Set(done.map((r) => r.__loai))]) for (const [k, v] of await loadLoai(l)) after.set(k, v);
        let good = 0;
        for (const r of done) {
          const b = after.get(String(r.MA_DV));
          if (!b) { markRow(r, 'Không thấy'); log(`? ${r.MA_DV}: không thấy trong danh sách sau khi lưu`, 'warn'); continue; }
          const d = diffRow(r, b);
          const nameOk = norm(b.TEN_HIEN_THI) === norm(r.__target);
          if (d.his.length) log(`  ${r.MA_DV} HIS tự đặt khi lưu: ${d.his.join('; ')}`);
          if (nameOk && !d.bad.length) { good++; markRow(r, 'OK'); continue; }
          markRow(r, nameOk ? 'OK tên, đổi trường khác' : 'Tên chưa đúng');
          if (!nameOk) log(`! ${r.MA_DV}: tên hiển thị sau lưu = "${b.TEN_HIEN_THI}"`, 'err');
          if (d.bad.length) log(`! ${r.MA_DV} các trường khác bị đổi: ${d.bad.join('; ')}`, 'err');
        }
        log(`Kiểm tra: ${good}/${done.length} đúng hoàn toàn.`, good === done.length ? 'ok' : 'warn');
      }
    } finally {
      S.block = false; S.running = false;
      keep.forEach(([id, v]) => setChk(id, v));
      ['chuyen_khoa', 'chitiet_chuyenkhoa'].forEach((id) => setSel(id, '0'));
      log(`Xong: lưu ${ok}, lỗi ${fail}, bỏ qua ${skip}.`);
      try { const jq = $(); if (typeof window.load_ds_dichvu === 'function') window.load_ds_dichvu(); else jq('#list_dichvu').jqGrid('setGridParam', { datatype: 'json' }).trigger('reloadGrid'); } catch (_) { /* bỏ qua */ }
    }
  }

  async function buildUi() {
    for (let i = 0; i < 60 && !($() && document.getElementById('capnhat_cdha') && document.getElementById('list_dichvu')); i++) await sleep(500);
    if (!document.getElementById('capnhat_cdha')) return;
    try { S.loai = await getJson('danhsachloaidv'); } catch (_) { S.loai = []; }
    const btn = document.createElement('button');
    btn.textContent = '🔤 Đồng bộ tên hiển thị';
    btn.title = 'Tiện ích: sửa Tên hiển thị = Tên dịch vụ cho các dịch vụ bị lệch';
    btn.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:99998;padding:8px 12px;background:#1565c0;color:#fff;border:0;border-radius:6px;font-weight:bold;cursor:pointer;box-shadow:0 2px 6px rgba(0,0,0,.3)';
    document.body.appendChild(btn);

    box = document.createElement('div');
    box.style.cssText = 'display:none;position:fixed;right:16px;bottom:60px;z-index:99999;width:min(980px,calc(100vw - 32px));max-height:80vh;background:#fff;border:1px solid #1565c0;border-radius:8px;box-shadow:0 4px 16px rgba(0,0,0,.3);font:13px Arial,sans-serif;flex-direction:column';
    const def = new Set(['TT', 'PT']);
    box.innerHTML =
      '<div style="background:#1565c0;color:#fff;padding:6px 10px;font-weight:bold;display:flex;justify-content:space-between">Đồng bộ Tên hiển thị = Tên dịch vụ<span data-x style="cursor:pointer">✕</span></div>' +
      '<div style="padding:6px 10px;display:flex;flex-wrap:wrap;gap:8px;align-items:center">' +
      S.loai.map((l) => `<label><input type="checkbox" data-loai="${esc(l.MA_LOAI_DICH_VU)}" ${def.has(l.MA_LOAI_DICH_VU) ? 'checked' : ''}> ${esc(l.TEN_LOAI_DICH_VU)}</label>`).join('') +
      '<label style="margin-left:8px"><input type="checkbox" data-off> Gồm DV ngừng hoạt động</label>' +
      '<button data-scan>Quét</button></div>' +
      '<div style="padding:0 10px 6px;display:flex;gap:8px;align-items:center;flex-wrap:wrap">' +
      '<button data-imp title="File .xls/.xlsx/.csv có cột MA_DV (tùy chọn TEN_MUON_SUA): chỉ xử lý các mã trong file, bỏ qua ô chọn loại">📥 Nhập Excel</button>' +
      '<input type="file" data-impfile accept=".xls,.xlsx,.csv" style="display:none">' +
      '<span data-impinfo style="color:#555">Chưa nhập file - quét theo loại đã chọn</span>' +
      '<button data-impclr style="display:none">✕ Bỏ file</button></div>' +
      '<div style="padding:0 10px 6px;display:flex;gap:8px;align-items:center;flex-wrap:wrap"><input data-f placeholder="Lọc theo mã / tên" style="flex:1;min-width:160px">' +
      '<span data-info style="color:#555"></span><button data-one>Chạy thử 1</button><button data-all-run>Chạy tất cả đã chọn</button><button data-stop>Dừng</button></div>' +
      '<div data-list style="overflow:auto;max-height:42vh;border-top:1px solid #ddd;border-bottom:1px solid #ddd"></div>' +
      '<div data-log style="height:110px;overflow:auto;padding:4px 10px;font-size:12px;background:#fafafa"></div>';
    document.body.appendChild(box);
    logEl = box.querySelector('[data-log]'); listEl = box.querySelector('[data-list]'); infoEl = box.querySelector('[data-info]');
    btn.onclick = () => { box.style.display = box.style.display === 'none' ? 'flex' : 'none'; };
    box.querySelector('[data-x]').onclick = () => { box.style.display = 'none'; };
    box.querySelector('[data-scan]').onclick = scan;
    const fi = box.querySelector('[data-impfile]');
    box.querySelector('[data-imp]').onclick = () => fi.click();
    fi.onchange = () => { const f = fi.files && fi.files[0]; fi.value = ''; if (f) importFile(f); };
    box.querySelector('[data-impclr]').onclick = () => {
      if (S.running) return;
      S.imp = null; S.impName = '';
      box.querySelector('[data-impinfo]').textContent = 'Chưa nhập file - quét theo loại đã chọn';
      box.querySelector('[data-impclr]').style.display = 'none';
      S.rows = []; S.sel.clear(); render();
      log('Đã bỏ danh sách từ file.');
    };
    box.querySelector('[data-one]').onclick = () => run(true);
    box.querySelector('[data-all-run]').onclick = () => run(false);
    box.querySelector('[data-stop]').onclick = () => { S.stop = true; };
    box.querySelector('[data-f]').oninput = (e) => { S.filter = e.target.value; render(); };
    listEl.addEventListener('change', (e) => {
      const c = e.target;
      if (c.hasAttribute('data-all')) { visibleRows().forEach((r) => (c.checked ? S.sel.add(String(r.MA_DV)) : S.sel.delete(String(r.MA_DV)))); render(); return; }
      const id = c.getAttribute('data-id');
      if (id) { c.checked ? S.sel.add(id) : S.sel.delete(id); infoEl.textContent = `Lệch: ${S.rows.length} - đang chọn: ${S.sel.size}`; }
    });
    render();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', buildUi); else buildUi();
})();
