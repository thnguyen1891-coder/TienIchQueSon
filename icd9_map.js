// Map dịch vụ (XN / CĐHA / TT-PT) với mã ICD-9-CM - trang web_his/map-dich-vu-theo-icd9
// Chạy ở ISOLATED world. Gọi thẳng API của trang:
//   get-danh-sach-dich-vu?loaiDV&nhomDV   -> danh sách DV + cờ DA_MAP
//   get-danh-sach-icd-9?pagenum&pagesize  -> danh mục ICD9 của HIS (MA_ICD, ICD_CM_VNI, HOAT_DONG)
//   luu-map-dv-icd (POST maDV, loaiDV, maIcd9List, tenICD9List) -> lưu (ghi đè toàn bộ ICD của DV)
//   get-danh-sach-map-dv-icd?maDV&loaiDV  -> đọc lại để xác nhận
// Nguồn đối chiếu:
//   1) icd9_catalog.json.gz: tên DVKT (BYT) -> mã ICD-9-CM, kèm 3.882 mã ICD-9-CM chính thức
//   2) Tên/mã theo TT43-50 lấy từ danh mục XN/CĐHA/DV của HIS (chuẩn hơn tên nội bộ)
//   3) Luật ICD-9-CM cho xét nghiệm (90.xx-91.xx: bệnh phẩm + loại xét nghiệm)
(function () {
  'use strict';
  if (window.__icd9MapLoaded) return;
  window.__icd9MapLoaded = true;
  if (!/\/web_his\/map-dich-vu-theo-icd9/i.test(location.pathname)) return;
  if (window.top !== window) return;

  const LOAI = [
    { key: 'XN', name: 'Xét nghiệm' },
    { key: 'CDHA', name: 'CĐHA' },
    { key: 'DV', name: 'TT/PT' },
  ];
  const ST = {
    CODE: 'Khớp mã tương đương',
    EXACT: 'Khớp tên BYT',
    MULTI: 'Nhiều mã - cần chọn',
    RULE: 'Luật XN',
    FUZZY: 'Gợi ý (gần đúng)',
    NONE: 'Không tìm thấy',
    MAPPED_OK: 'Đã map - khớp',
    MAPPED_DIFF: 'Đã map - khác đề xuất',
    MAPPED: 'Đã map',
  };

  // ---------------------------------------------------------------- chuẩn hóa
  const stripMarks = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D');
  function baseNorm(s) {
    let t = String(s || '').normalize('NFC').toLowerCase();
    t = t.replace(/\[\s*(viện phí|vp|bhyt|dịch vụ|dv|yêu cầu|yc|không bhyt|kbhyt)[^\]]*\]/g, ' ');
    t = t.replace(/\(\s*(viện phí|vp|bhyt|dịch vụ|yêu cầu|tên khác|tên khạc|bao gồm|đã bao gồm|chưa bao gồm|chưa gồm|không gồm|giá)[^)]*\)/g, ' ');
    t = t.replace(/x\s*-?\s*quang/g, 'xquang');
    t = t.replace(/c[ộo]ng h[ưu][ởo]ng t[ừu]/g, 'cộng hưởng từ');
    return t;
  }
  const clean = (t) => t.replace(/[.,;:/\\\-–—_+*"'`~!?()[\]{}<>≤≥=%]/g, ' ').replace(/\s+/g, ' ').trim();
  const keyFull = (s) => clean(baseNorm(s));
  const keyStrip = (s) => clean(baseNorm(s).replace(/\([^)]*\)/g, ' ').replace(/\[[^\]]*\]/g, ' '));
  const keyAscii = (s) => stripMarks(keyStrip(s));
  function normCode(c) {
    const m = String(c || '').trim().match(/^(\d+)(?:\.(\d+))?$/);
    if (!m) return String(c || '').trim();
    return String(parseInt(m[1], 10)) + '.' + (m[2] || '');
  }
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // ---------------------------------------------------------------- API HIS
  async function getJson(url) {
    const r = await fetch(url, { credentials: 'same-origin', headers: { 'X-Requested-With': 'XMLHttpRequest' } });
    if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + url.split('?')[0]);
    const t = await r.text();
    try { return JSON.parse(t); } catch (e) { throw new Error('Phản hồi không phải JSON: ' + url.split('?')[0]); }
  }
  const qs = (o) => Object.entries(o).map(([k, v]) => k + '=' + encodeURIComponent(v)).join('&');
  const ca = (arr) => encodeURIComponent(arr.join('```'));

  function getDvtt() {
    const h = document.documentElement.innerHTML;
    const m = h.match(/dvtt["']?\s*[:=]\s*["']?(\d{5})/i) || h.match(/(\d{5})\d{3}-[^<\s]*\s*đăng nhập/i);
    return m ? m[1] : '49008';
  }

  async function loadHisIcd() {
    const j = await getJson('get-danh-sach-icd-9?' + qs({ pagenum: 0, pagesize: 10000 }));
    const list = Array.isArray(j) ? j : j.data || j.DATA || [];
    if (!list.length) throw new Error('Không đọc được danh mục ICD9 của HIS (phiên đăng nhập hết hạn?)');
    if (j.totalRecords && list.length < j.totalRecords) throw new Error('Danh mục ICD9 HIS chỉ trả ' + list.length + '/' + j.totalRecords + ' mã, dừng để tránh báo sai "mã không có".');
    const byNorm = new Map();
    for (const r of list) {
      const k = normCode(r.MA_ICD);
      const old = byNorm.get(k);
      if (!old || (old.HOAT_DONG != 1 && r.HOAT_DONG == 1)) byNorm.set(k, r);
    }
    return { list, byNorm };
  }

  // Chi tiết danh mục (mã tương đương, tên & mã TT43/50) theo MA_DV.
  // Nguồn 1: file xuất danh mục của HIS (kgg_xuatdanhmuc_all, .xls đủ mọi DV); nguồn 2: API danh mục (bổ sung).
  const XLS_LOAI = { DV: 1, CDHA: 2, XN: 3 };
  async function loadDetails(loai, dvtt, log) {
    const map = new Map();
    const add = (id, r) => {
      if (id == null || id === '') return;
      const k = String(id).replace(/\.0+$/, '');
      const o = map.get(k) || {};
      for (const [f, v] of Object.entries(r)) {
        const sv = v == null ? '' : String(v).trim();
        if (sv && sv !== '0' && sv !== 'null') o[f] = sv;
        else if (!(f in o)) o[f] = sv;
      }
      map.set(k, o);
    };
    try {
      const r = await fetch('kgg_xuatdanhmuc_all?' + qs({ loai: XLS_LOAI[loai] }), { credentials: 'same-origin' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const rows = readXls(await r.arrayBuffer());
      const h = (rows[0] || []).map((x) => String(x || '').trim());
      const idCol = ['MA_DV', 'MA_XETNGHIEM', 'MA_CDHA'].map((k) => h.indexOf(k)).find((i) => i >= 0);
      if (idCol == null) throw new Error('không thấy cột mã DV');
      for (const row of rows.slice(1)) {
        if (!row) continue;
        const o = {};
        h.forEach((k, i) => { if (k && row[i] != null && row[i] !== '') o[k] = typeof row[i] === 'number' ? String(row[i]) : String(row[i]).trim(); });
        add(row[idCol] != null ? (typeof row[idCol] === 'number' ? String(row[idCol]) : row[idCol]) : null, o);
      }
    } catch (e) {
      log('Không đọc được file xuất danh mục ' + loai + ' (' + e.message + '), dùng API danh mục.', 'warn');
    }
    try {
      if (loai === 'XN') {
        for (const r of await getJson('danhsachxetnghiemkhaibao?' + qs({ dvtt }))) add(r.MA_XETNGHIEM, r);
      } else if (loai === 'CDHA') {
        for (const r of await getJson('danhsachcdhakhaibao?' + qs({ dvtt }))) add(r.MA_CDHA, r);
      } else {
        const loaiDv = await getJson('danhsachloaidv');
        for (const l of loaiDv) {
          for (const hd of [1, 0]) {
            try {
              const a = await getJson('danhsachloaidv_chitiet?url=' + ca([l.MA_LOAI_DICH_VU, '', '', false, hd]));
              for (const r of a) add(r.MA_DV, r);
            } catch (e) { /* bỏ qua loại lỗi */ }
          }
        }
      }
    } catch (e) {
      log('Không đọc được API danh mục ' + loai + ': ' + e.message, 'warn');
    }
    return map;
  }

  // Đọc .xls (BIFF8 trong Compound File) -> mảng dòng của sheet đầu tiên (chuỗi/số).
  function readXls(buf) {
    const u = new Uint8Array(buf);
    const dv = new DataView(u.buffer, u.byteOffset, u.byteLength);
    const u16 = (o) => dv.getUint16(o, true), i32 = (o) => dv.getInt32(o, true), u32 = (o) => dv.getUint32(o, true);
    if (u32(0) !== 0xe011cfd0) throw new Error('không phải file .xls');
    const ss = 1 << u16(30), mss = 1 << u16(32);
    const nFat = u32(44), dirStart = i32(48), miniCut = u32(56), miniFatStart = i32(60), nMiniFat = u32(64);
    let difStart = i32(68);
    const secOff = (s) => (s + 1) * ss;
    const fatSecs = [];
    for (let i = 0; i < 109 && fatSecs.length < nFat; i++) fatSecs.push(i32(76 + i * 4));
    while (fatSecs.length < nFat && difStart >= 0) {
      const o = secOff(difStart);
      for (let i = 0; i < ss / 4 - 1 && fatSecs.length < nFat; i++) fatSecs.push(i32(o + i * 4));
      difStart = i32(o + ss - 4);
    }
    const fat = new Int32Array(fatSecs.length * ss / 4);
    fatSecs.forEach((s, k) => { const o = secOff(s); for (let i = 0; i < ss / 4; i++) fat[k * ss / 4 + i] = i32(o + i * 4); });
    const chain = (start, f) => { const out = []; let s = start, g = 0; while (s >= 0 && g++ < 1e7) { out.push(s); s = f[s]; } return out; };
    const readChain = (start, size) => {
      const secs = chain(start, fat);
      const out = new Uint8Array(secs.length * ss);
      secs.forEach((s, k) => out.set(u.subarray(secOff(s), secOff(s) + ss), k * ss));
      return size != null ? out.subarray(0, size) : out;
    };
    const dir = readChain(dirStart);
    const ddv = new DataView(dir.buffer, dir.byteOffset, dir.byteLength);
    const ents = [];
    for (let o = 0; o + 128 <= dir.length; o += 128) {
      const nl = ddv.getUint16(o + 64, true);
      let name = '';
      for (let i = 0; i < nl / 2 - 1; i++) name += String.fromCharCode(ddv.getUint16(o + i * 2, true));
      ents.push({ name, start: ddv.getInt32(o + 116, true), size: ddv.getUint32(o + 120, true) });
    }
    const wbE = ents.find((e) => /^(Workbook|Book)$/i.test(e.name));
    if (!wbE) throw new Error('không thấy luồng Workbook');
    let wb;
    if (wbE.size >= miniCut) wb = readChain(wbE.start, wbE.size);
    else {
      const ministream = readChain(ents[0].start);
      const mfRaw = readChain(miniFatStart);
      const mf = new Int32Array(mfRaw.buffer.slice(mfRaw.byteOffset, mfRaw.byteOffset + nMiniFat * ss));
      const secs = chain(wbE.start, mf);
      wb = new Uint8Array(secs.length * mss);
      secs.forEach((s, k) => wb.set(ministream.subarray(s * mss, s * mss + mss), k * mss));
      wb = wb.subarray(0, wbE.size);
    }
    const w = new DataView(wb.buffer, wb.byteOffset, wb.byteLength);
    const recs = [];
    for (let o = 0; o + 4 <= wb.length;) {
      const type = w.getUint16(o, true), len = w.getUint16(o + 2, true);
      const data = wb.subarray(o + 4, o + 4 + len);
      if (type === 0x003c && recs.length) recs[recs.length - 1].parts.push(data);
      else recs.push({ type, parts: [data] });
      o += 4 + len;
    }
    const sst = [];
    const rkVal = (v) => {
      let n;
      if (v & 2) n = v >> 2;
      else { const b = new DataView(new ArrayBuffer(8)); b.setInt32(4, v & 0xfffffffc, true); n = b.getFloat64(0, true); }
      return (v & 1) ? n / 100 : n;
    };
    function parseSst(parts) {
      let pi = 0, p = parts[0], o = 8;
      const total = new DataView(p.buffer, p.byteOffset, p.byteLength).getUint32(4, true);
      const next = () => { if (o >= p.length && pi + 1 < parts.length) { pi++; p = parts[pi]; o = 0; } };
      const rd8 = () => { next(); return p[o++]; };
      const rd16 = () => { next(); const v = p[o] | (p[o + 1] << 8); o += 2; return v; };
      for (let k = 0; k < total; k++) {
        if (o >= p.length) { if (pi + 1 >= parts.length) break; pi++; p = parts[pi]; o = 0; }
        let cch = rd16(), fl = rd8();
        const rich = fl & 8 ? rd16() : 0;
        const ext = fl & 4 ? rd16() + rd16() * 65536 : 0;
        let s = '';
        while (cch > 0) {
          if (o >= p.length) { if (pi + 1 >= parts.length) break; pi++; p = parts[pi]; o = 0; fl = p[o++]; }
          const wide = fl & 1;
          const n = Math.min(cch, wide ? Math.floor((p.length - o) / 2) : p.length - o);
          if (wide) { for (let i = 0; i < n; i++) s += String.fromCharCode(p[o + 2 * i] | (p[o + 2 * i + 1] << 8)); o += 2 * n; }
          else { for (let i = 0; i < n; i++) s += String.fromCharCode(p[o + i]); o += n; }
          cch -= n;
        }
        let skip = rich * 4 + ext;
        while (skip > 0) { if (o >= p.length) { if (pi + 1 >= parts.length) break; pi++; p = parts[pi]; o = 0; } const n = Math.min(skip, p.length - o); o += n; skip -= n; }
        sst.push(s);
      }
    }
    const rows = [];
    const set = (r, c, v) => { (rows[r] || (rows[r] = []))[c] = v; };
    let sheetNo = -1;
    for (const rec of recs) {
      const d = rec.parts[0];
      const dd = new DataView(d.buffer, d.byteOffset, d.byteLength);
      if (rec.type === 0x0809) { sheetNo++; continue; }
      if (rec.type === 0x00fc) { parseSst(rec.parts); continue; }
      if (sheetNo !== 1) { if (sheetNo > 1) break; continue; }
      if (rec.type === 0x00fd) set(dd.getUint16(0, true), dd.getUint16(2, true), sst[dd.getUint32(6, true)]);
      else if (rec.type === 0x0203) set(dd.getUint16(0, true), dd.getUint16(2, true), dd.getFloat64(6, true));
      else if (rec.type === 0x027e) set(dd.getUint16(0, true), dd.getUint16(2, true), rkVal(dd.getInt32(6, true)));
      else if (rec.type === 0x00bd) {
        const r = dd.getUint16(0, true), c0 = dd.getUint16(2, true), n = (d.length - 6) / 6;
        for (let i = 0; i < n; i++) set(r, c0 + i, rkVal(dd.getInt32(4 + i * 6 + 2, true)));
      } else if (rec.type === 0x0204) {
        const r = dd.getUint16(0, true), c = dd.getUint16(2, true), cch = dd.getUint16(6, true), wide = d[8] & 1;
        let s = '';
        for (let i = 0; i < cch; i++) s += String.fromCharCode(wide ? dd.getUint16(9 + 2 * i, true) : d[9 + i]);
        set(r, c, s);
      }
    }
    return rows;
  }

  // ---------------------------------------------------------------- danh mục ICD9 offline
  let CATALOG = null;
  async function loadCatalog() {
    if (CATALOG) return CATALOG;
    const r = await fetch(chrome.runtime.getURL('icd9_catalog.json.gz'));
    const stream = r.body.pipeThrough(new DecompressionStream('gzip'));
    const raw = JSON.parse(await new Response(stream).text());
    const icds = raw.icds.map((p) => ({ code: String(p[0]).trim(), name: String(p[1]).trim() }));
    const idx = { full: new Map(), strip: new Map(), ascii: new Map(), off: new Map(), offAscii: new Map(), ma: new Map(), ma7: new Map() };
    const put = (m, k, code, name) => {
      if (!k) return;
      if (!m.has(k)) m.set(k, new Map());
      m.get(k).set(code, name);
    };
    const rows = [];
    for (const [ma, ten, i] of raw.rows) {
      const ic = icds[i];
      if (!ic) continue;
      const row = { ma: String(ma || '').trim(), ten: String(ten).trim(), code: ic.code };
      rows.push(row);
      if (/^\d{2}\.\d{4}\.\d{4}$/.test(row.ma)) {
        put(idx.ma, row.ma, ic.code, row.ten);
        put(idx.ma7, row.ma.slice(0, 7), ic.code, row.ten);
      }
      put(idx.full, keyFull(row.ten), ic.code, row.ten);
      put(idx.strip, keyStrip(row.ten), ic.code, row.ten);
      put(idx.ascii, keyAscii(row.ten), ic.code, row.ten);
    }
    for (const ic of icds) {
      put(idx.off, keyStrip(ic.name), ic.code, ic.name);
      put(idx.offAscii, keyAscii(ic.name), ic.code, ic.name);
    }
    // chỉ mục từ cho tìm gần đúng
    const tokIdx = new Map();
    rows.forEach((row, n) => {
      row.ascii = keyAscii(row.ten);
      row.toks = new Set(row.ascii.split(' ').filter((w) => w.length >= 2));
      for (const t of row.toks) {
        if (!tokIdx.has(t)) tokIdx.set(t, []);
        tokIdx.get(t).push(n);
      }
    });
    CATALOG = { icds, idx, rows, tokIdx };
    return CATALOG;
  }

  // ---------------------------------------------------------------- khớp
  const ANAT = ['cot song co', 'cot song nguc', 'cot song that lung', 'cot song cung cut', 'xuong dui', 'cang chan', 'canh tay', 'cang tay',
    'xuong chau', 'xuong suon', 'xuong don', 'xuong uc', 'banh che', 'khop vai', 'khuyu', 'co tay', 'khop hang', 'khop goi', 'co chan',
    'ban tay', 'ban chan', 'tien liet tuyen', 'tuyen giap', 'tui mat', 'duong mat', 'da day', 'ta trang', 'dai trang', 'truc trang',
    'hau mon', 'thuc quan', 'thanh quan', 'khi quan', 'phe quan', 'bang quang', 'tu cung', 'phan phu', 'ham mat', 'mach vanh', 'mach canh',
    'so nao', 'xoang', 'phoi', 'tim', 'bung', 'gan', 'tuy', 'lach', 'than', 'vu', 'mat', 'tai', 'mui', 'hong', 'nguc', 'co', 'rang', 'ham'];
  const MODAL = ['sieu am', 'xquang', 'cat lop vi tinh', 'clvt', 'cong huong tu', 'noi soi', 'dien tim', 'dien nao', 'dien co', 'sinh thiet',
    'choc hut', 'phau thuat', 'thu thuat', 'laser', 'cay chi', 'dien cham', 'thuy cham', 'cham', 'xoa bop', 'keo gian', 'hong ngoai', 'song ngan',
    'chup', 'doppler'];
  const QUAL = ['khong tiem thuoc can quang', 'co tiem thuoc can quang', 'can quang', 'gay me', 'gay te', 'hai ben', 'mot ben', 'trai', 'phai',
    'thang', 'nghieng', 'tre em', 'nguoi lon'];
  const tokSet = (a, list) => { const p = ' ' + a + ' '; return list.filter((w) => p.includes(' ' + w + ' ')).sort().join('|'); };
  const conflict = (a, b) => tokSet(a, ANAT) !== tokSet(b, ANAT) || tokSet(a, MODAL) !== tokSet(b, MODAL) || tokSet(a, QUAL) !== tokSet(b, QUAL);
  function bigrams(s) { const o = new Map(); for (let i = 0; i < s.length - 1; i++) { const g = s.slice(i, i + 2); o.set(g, (o.get(g) || 0) + 1); } return o; }
  function dice(a, b) {
    if (!a || !b) return 0;
    if (a === b) return 1;
    const A = bigrams(a), B = bigrams(b);
    let hit = 0, na = 0, nb = 0;
    for (const v of A.values()) na += v;
    for (const [g, v] of B) { nb += v; hit += Math.min(v, A.get(g) || 0); }
    return (2 * hit) / (na + nb || 1);
  }

  // Khớp theo mã kỹ thuật: mã tương đương XX.YYYY.ZZZZ (chính xác), rồi XX.YYYY (chương + STT), rồi mã TT43/50 "XX.Y"
  function codeLookup(tds, ma4350) {
    const { idx } = CATALOG;
    for (const td of tds) {
      const hit = idx.ma.get(td);
      if (hit && hit.size) return { codes: [...hit.keys()], src: [...hit.values()][0], how: 'Mã tương đương ' + td, tier: 'ma' };
    }
    const k7s = tds.map((t) => t.slice(0, 7));
    const m = String(ma4350 || '').match(/^(\d{1,2})\.(\d{1,4})$/);
    if (m) k7s.push(m[1].padStart(2, '0') + '.' + m[2].padStart(4, '0'));
    for (const k7 of k7s) {
      const hit = idx.ma7.get(k7);
      if (hit && hit.size === 1) return { codes: [...hit.keys()], src: [...hit.values()][0], how: 'Mã kỹ thuật ' + k7 + ' (chương.STT)', tier: 'ma7' };
    }
    return null;
  }

  function exactLookup(names) {
    const { idx } = CATALOG;
    const tiers = [['full', keyFull, 'tên đầy đủ'], ['strip', keyStrip, 'bỏ ngoặc'], ['ascii', keyAscii, 'không dấu']];
    for (const [t, fn, label] of tiers) {
      for (const nm of names) {
        const hit = idx[t].get(fn(nm.v));
        if (hit && hit.size) return { codes: [...hit.keys()], src: [...hit.values()][0], how: 'DM BYT (' + label + ', ' + nm.from + ')', tier: t };
      }
    }
    for (const nm of names) {
      const hit = idx.off.get(keyStrip(nm.v)) || idx.offAscii.get(keyAscii(nm.v));
      if (hit && hit.size) return { codes: [...hit.keys()], src: [...hit.values()][0], how: 'Tên ICD-9-CM (' + nm.from + ')', tier: 'off' };
    }
    return null;
  }

  function fuzzyLookup(names) {
    const { rows, tokIdx } = CATALOG;
    const best = new Map(); // code -> {score, ten}
    for (const nm of names) {
      const a = keyAscii(nm.v);
      const toks = new Set(a.split(' ').filter((w) => w.length >= 2));
      if (!toks.size) continue;
      const cnt = new Map();
      for (const t of toks) for (const n of tokIdx.get(t) || []) cnt.set(n, (cnt.get(n) || 0) + 1);
      const pool = [...cnt.entries()].sort((x, y) => y[1] - x[1]).slice(0, 300);
      for (const [n, shared] of pool) {
        const row = rows[n];
        const union = toks.size + row.toks.size - shared;
        let s = 0.5 * dice(a, row.ascii) + 0.5 * (shared / (union || 1));
        if (conflict(a, row.ascii)) s *= 0.55;
        const o = best.get(row.code);
        if (!o || o.score < s) best.set(row.code, { code: row.code, score: s, ten: row.ten });
      }
    }
    return [...best.values()].sort((x, y) => y.score - x.score).slice(0, 5);
  }

  // Luật ICD-9-CM cho xét nghiệm: [bệnh phẩm 90.0..91.9] + [loại: 1 phết/nhuộm, 2 cấy, 3 cấy+KSĐ, 4 KST, 5 độc chất, 6 tế bào học/Pap, 9 khác]
  function xnRule(names) {
    const t = names.map((n) => String(n.v || '').normalize('NFC').toLowerCase()).join(' | ');
    const has = (re) => re.test(t);
    let sp = '90.5', spName = 'máu';
    const SP = [
      [/dịch não tủy|não tủy|pandy/, '90.0', 'dịch não tủy'],
      [/covid|sars|cúm|influenza|ngoáy họng|dịch họng|tỵ hầu|dịch mũi/, '90.3', 'tai mũi họng'],
      [/đờm|(^|[^a-zà-ỹ])đàm([^a-zà-ỹ]|$)|(^|[^a-z])bk([^a-z]|$)|afb|ziehl|phế quản|màng phổi|dịch phổi|(^|\s)lao(\s|$)/, '90.4', 'đờm/hô hấp dưới'],
      [/tủy xương|tuỷ xương/, '90.6', 'tủy xương'],
      [/(^|\s)hạch(\s|$)/, '90.7', 'hạch'],
      [/dịch dạ dày|dịch vị|chất nôn/, '90.8', 'dạ dày'],
      [/phân|giun|(^|\s)sán(\s|$)|rotavirus|helicobacter[^|]*\bag\b/, '90.9', 'phân'],
      [/màng bụng|ổ bụng|cổ trướng/, '91.1', 'dịch ổ bụng'],
      [/nước tiểu|niệu đạo|cặn lắng/, '91.3', 'nước tiểu'],
      [/cổ tử cung|âm đạo|khí hư|sinh dục|thinprep|(^|[^a-z])pap([^a-z]|$)|chlamydia|gonorrh|(^|\s)lậu(\s|$)|trichomonas/, '91.4', 'sinh dục nữ'],
      [/dịch khớp/, '91.5', 'dịch khớp'],
      [/vết thương|vết mổ|(^|\s)mủ(\s|$)/, '91.7', 'vết thương'],
      [/nấm da|vảy da|(^|\s)móng(\s|$)/, '91.6', 'da'],
    ];
    for (const [re, c, n] of SP) if (has(re)) { sp = c; spName = n; break; }
    let k = '9', kName = 'xét nghiệm khác';
    if (has(/kháng sinh đồ/)) { k = '3'; kName = 'cấy + kháng sinh đồ'; }
    else if (has(/nuôi cấy|(^|\s)cấy(\s|$)/)) { k = '2'; kName = 'nuôi cấy'; }
    else if (has(/ký sinh trùng|kstsr|sốt rét|plasmodium|giun|(^|\s)sán(\s|$)|amip|trichomonas/)) { k = '4'; kName = 'ký sinh trùng'; }
    else if (has(/morphin|ma túy|heroin|amphetamin|độc chất|nồng độ cồn|ethanol|paraquat/)) { k = '5'; kName = 'độc chất'; }
    else if (has(/thinprep|(^|[^a-z])pap([^a-z]|$)|tế bào học|cell block|phiến đồ tế bào/)) { k = '6'; kName = 'tế bào học'; }
    else if (has(/nhuộm|ziehl|afb|(^|[^a-z])bk([^a-z]|$)|gram/)) { k = '1'; kName = 'phết/nhuộm soi'; }
    return { code: sp + k, how: 'Luật XN: ' + spName + ' / ' + kName };
  }

  // ---------------------------------------------------------------- trạng thái
  const S = { items: [], his: null, running: false, stop: false, filter: 'ALL', search: '', show: 300, armed: 0 };

  function nameVariants(dv, det) {
    const out = [];
    const push = (v, from) => {
      v = String(v || '').trim();
      if (!v || v === '0' || out.some((o) => keyFull(o.v) === keyFull(v))) return;
      out.push({ v, from });
    };
    if (det) push(det.TEN_TT_4350, 'tên TT43/50');
    push(dv.TEN_DV, 'tên DV');
    if (det) {
      push(det.TEN_TT_37, 'tên TT37');
      push(det.TEN_DICH_VU_KBHYT, 'tên KBHYT');
      push(det.TEN_TRUOC_MAP, 'tên trước map');
      push(det.TEN_HIEN_THI, 'tên hiển thị');
      push(det.TEN_XETNGHIEM || det.TEN_CDHA, 'tên DM');
    }
    return out;
  }

  function validCodes(codes) {
    const ok = [], bad = [];
    for (const c of codes) {
      const r = S.his.byNorm.get(normCode(c));
      if (r && r.HOAT_DONG == 1) ok.push(r); else bad.push(c);
    }
    return { ok, bad };
  }

  function setCodes(it, codes) {
    it.codes = [...new Set(codes.map((c) => String(c).trim()).filter(Boolean))];
    const v = validCodes(it.codes);
    it.icd = v.ok;
    it.bad = v.bad;
  }

  async function scan(loaiKeys, onlyUnmapped, log, progress) {
    await loadCatalog();
    if (!S.his) S.his = await loadHisIcd();
    log('Danh mục ICD9 HIS: ' + S.his.list.length + ' mã; danh mục đối chiếu BYT: ' + CATALOG.rows.length + ' tên DVKT.');
    const dvtt = getDvtt();
    const items = [];
    for (const loai of loaiKeys) {
      const lname = LOAI.find((l) => l.key === loai).name;
      progress('Đọc danh sách ' + lname + '...');
      const dvs = await getJson('get-danh-sach-dich-vu?' + qs({ loaiDV: loai, nhomDV: '-1' }));
      const det = await loadDetails(loai, dvtt, log);
      log(lname + ': ' + dvs.length + ' dịch vụ (' + dvs.filter((d) => d.DA_MAP).length + ' đã map), có chi tiết TT43/50: ' + dvs.filter((d) => det.has(String(d.MA_DV))).length + '.');
      for (const dv of dvs) {
        const d = det.get(String(dv.MA_DV));
        const it = {
          loai, loaiName: lname, maDV: dv.MA_DV, ten: dv.TEN_DV, daMap: !!dv.DA_MAP,
          ma4350: d && d.MA_THONGTU_43_50_DMDC && d.MA_THONGTU_43_50_DMDC !== '0' ? String(d.MA_THONGTU_43_50_DMDC) : '',
          tds: [...new Set(((d && [d.MA_DICHVU_KYTHUAT_DMDC, d.MALIENTHONG_DMDC].join(' ')) || '').match(/\d{2}\.\d{4}\.\d{4}/g) || [])],
          ten4350: d && d.TEN_TT_4350 && d.TEN_TT_4350 !== '0' ? d.TEN_TT_4350 : '',
          names: nameVariants(dv, d), status: '', how: '', cands: [], codes: [], icd: [], bad: [], sel: false, result: '', current: null,
        };
        it.maTD = it.tds.join(', ');
        const ex = codeLookup(it.tds, it.ma4350) || exactLookup(it.names);
        if (ex) {
          setCodes(it, ex.codes);
          it.how = ex.how + (ex.src && keyFull(ex.src) !== keyFull(it.ten) ? ' ← "' + ex.src + '"' : '');
          it.status = ex.codes.length > 1 ? ST.MULTI : (ex.tier === 'ma' || ex.tier === 'ma7') ? ST.CODE : ST.EXACT;
          if (ex.codes.length > 1) it.how += ' [DM BYT có ' + ex.codes.length + ' mã khác nhau cho tên này - chọn 1]';
          it.cands = ex.codes.map((c) => ({ code: c, score: 1, ten: (CATALOG.icds.find((x) => x.code === c) || {}).name }));
          if (it.status === ST.MULTI) setCodes(it, []);
          // Khớp theo mã nhưng tên HIS lệch hẳn tên BYT -> có thể đơn vị khai sai mã tương đương: cảnh báo, không tự chọn
          if (it.status === ST.CODE && ex.src) {
            const sim = Math.max(...it.names.map((n) => dice(keyAscii(n.v), keyAscii(ex.src))));
            if (sim < 0.35) { it.warn = true; it.how = '⚠ Tên lệch DM BYT (' + Math.round(sim * 100) + '%), kiểm tra mã tương đương | ' + it.how; }
          }
        }
        items.push(it);
      }
    }
    // Lan truyền theo mã TT43/50 / mã tương đương: DV cùng mã kỹ thuật dùng chung ICD9
    const byCode = new Map();
    for (const it of items) {
      for (const k of [it.tds[0] && 'TD:' + it.tds[0], it.ma4350 && it.loai + ':' + it.ma4350]) {
        if (!k || (it.status !== ST.EXACT && it.status !== ST.CODE)) continue;
        const key = it.codes.slice().sort().join(';');
        if (!byCode.has(k)) byCode.set(k, new Map());
        byCode.get(k).set(key, it);
      }
    }
    for (const it of items) {
      if (it.status) continue;
      for (const k of [it.tds[0] && 'TD:' + it.tds[0], it.ma4350 && it.loai + ':' + it.ma4350]) {
        const m = k && byCode.get(k);
        if (m && m.size === 1) {
          const src = [...m.values()][0];
          setCodes(it, src.codes);
          it.status = ST.EXACT;
          it.how = 'Cùng mã kỹ thuật ' + k.replace(/^[A-Z]+:/, '') + ' với DV ' + src.maDV;
          it.cands = src.cands;
          break;
        }
      }
    }
    // XN theo luật, còn lại gợi ý gần đúng
    for (const it of items) {
      if (it.status) continue;
      if (it.loai === 'XN') {
        const r = xnRule(it.names);
        setCodes(it, [r.code]);
        it.status = ST.RULE;
        it.how = r.how;
        it.cands = [{ code: r.code, score: 1 }];
        continue;
      }
      const fz = fuzzyLookup(it.names);
      it.cands = fz.map((f) => ({ code: f.code, score: f.score, ten: f.ten }));
      if (fz.length && fz[0].score >= 0.55) {
        setCodes(it, [fz[0].code]);
        it.status = ST.FUZZY;
        it.how = Math.round(fz[0].score * 100) + '% ← "' + fz[0].ten + '"';
      } else {
        it.status = ST.NONE;
        it.how = fz.length ? 'Gần nhất ' + Math.round(fz[0].score * 100) + '%: "' + fz[0].ten + '"' : '';
      }
    }
    // DV đã map: đọc mã hiện tại để đối chiếu
    const mapped = items.filter((it) => it.daMap);
    let n = 0;
    for (const it of mapped) {
      if (S.stop) break;
      progress('Đọc ICD đã map ' + ++n + '/' + mapped.length);
      try { it.current = await readMapped(it); } catch (e) { it.current = null; }
      const cur = (it.current || []).map(normCode).sort().join(';');
      const prop = it.codes.map(normCode).sort().join(';');
      it.propStatus = it.status;
      it.propHow = it.how;
      it.how = 'Hiện tại: ' + (it.current || []).join(';') + (it.status ? ' | Đề xuất (' + it.status + '): ' + it.codes.join(';') : '');
      it.status = !prop || it.bad.length ? ST.MAPPED : cur === prop ? ST.MAPPED_OK : ST.MAPPED_DIFF;
    }
    for (const it of items) {
      // Luật XN và DV tên lệch không tự chọn: người dùng duyệt rồi "Chọn cả nhóm đang lọc"
      it.sel = !it.daMap && !it.warn && !it.bad.length && it.icd.length > 0 && (it.status === ST.CODE || it.status === ST.EXACT);
      if (onlyUnmapped && it.daMap) it.sel = false;
    }
    return items;
  }

  async function readMapped(it) {
    const j = await getJson('get-danh-sach-map-dv-icd?' + qs({ maDV: it.maDV, loaiDV: it.loai }));
    const data = (j && (j.DATA || j.data)) || (Array.isArray(j) ? j : []);
    const codes = [];
    const isCode = (v) => /^\d{1,2}(\.\d{1,2})?$/.test(v);
    for (const d of data) {
      if (d == null) continue;
      if (typeof d !== 'object') { String(d).split(';').map((x) => x.trim()).filter(isCode).forEach((x) => codes.push(x)); continue; }
      const keys = Object.keys(d);
      const k = keys.find((x) => /^MA_?ICD/i.test(x)) || keys.find((x) => /ICD/i.test(x) && String(d[x]).split(';').every((v) => isCode(v.trim())));
      if (k && d[k] != null) String(d[k]).split(';').map((x) => x.trim()).filter(Boolean).forEach((x) => codes.push(x));
    }
    return [...new Set(codes)];
  }

  // Xóa toàn bộ ICD9 đã map của 1 DV (HIS xóa từng mã), rồi đọc lại để xác nhận đã trống
  async function deleteOne(it) {
    const before = await readMapped(it);
    if (!before.length) { it.daMap = false; it.current = []; return before; }
    for (const code of before) {
      const body = new URLSearchParams();
      body.set('maDV', it.maDV);
      body.set('maIcd', code);
      body.set('loaiDV', it.loai);
      const r = await fetch('xoa-icd-da-map', {
        method: 'POST', credentials: 'same-origin', body,
        headers: { 'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json, text/javascript, */*; q=0.01' },
      });
      const t = await r.text();
      let j = null;
      try { j = JSON.parse(t); } catch (e) { /* */ }
      if (r.ok && !j) throw new Error('Phản hồi xóa không phải JSON (phiên đăng nhập hết hạn?)');
      if (!r.ok || !j || j.STATUS !== 'SUCCESS') throw new Error('Xóa ' + code + ': ' + ((j && j.MESSAGE) || 'HTTP ' + r.status));
    }
    const after = await readMapped(it);
    if (after.length) throw new Error('Đã xóa nhưng đọc lại vẫn còn "' + after.join(';') + '"');
    it.daMap = false;
    it.current = [];
    return before;
  }

  async function saveOne(it) {
    const v = validCodes(it.codes);
    if (!v.ok.length || v.bad.length) throw new Error('Mã không có trong DM ICD9 của HIS: ' + (v.bad.join(';') || '(trống)'));
    const body = new URLSearchParams();
    body.set('maDV', it.maDV);
    body.set('loaiDV', it.loai);
    body.set('maIcd9List', v.ok.map((r) => r.MA_ICD).join(';'));
    body.set('tenICD9List', v.ok.map((r) => '(' + r.MA_ICD + ')' + (r.ICD_CM_VNI || '')).join(';'));
    const r = await fetch('luu-map-dv-icd', {
      method: 'POST', credentials: 'same-origin', body,
      headers: { 'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json, text/javascript, */*; q=0.01' },
    });
    const t = await r.text();
    let j = null;
    try { j = JSON.parse(t); } catch (e) { /* */ }
    if (r.ok && !j) throw new Error('Phản hồi lưu không phải JSON (phiên đăng nhập hết hạn?)');
    if (!r.ok || !j || j.STATUS !== 'SUCCESS') throw new Error((j && j.MESSAGE) || 'Lưu lỗi HTTP ' + r.status);
    const after = await readMapped(it);
    const want = v.ok.map((x) => normCode(x.MA_ICD)).sort().join(';');
    const got = after.map(normCode).sort().join(';');
    if (want !== got) throw new Error('Đã lưu nhưng đọc lại thấy "' + after.join(';') + '"');
    it.current = after;
    it.daMap = true;
    return after;
  }

  // ---------------------------------------------------------------- giao diện
  const CSS = `
  #imap-btn{position:fixed;left:14px;bottom:14px;z-index:99998;background:#0b6e4f;color:#fff;border:0;border-radius:20px;padding:8px 14px;font:600 13px Arial;box-shadow:0 2px 8px rgba(0,0,0,.3);cursor:pointer}
  #imap{position:fixed;inset:30px 20px 20px 20px;z-index:99999;background:#fff;border:1px solid #0b6e4f;border-radius:8px;box-shadow:0 6px 30px rgba(0,0,0,.35);display:none;flex-direction:column;font:13px Arial;color:#222}
  #imap .h{background:#0b6e4f;color:#fff;padding:8px 12px;display:flex;align-items:center;gap:10px;border-radius:7px 7px 0 0}
  #imap .h b{font-size:14px;flex:1}
  #imap .bar{padding:6px 10px;display:flex;flex-wrap:wrap;gap:8px;align-items:center;border-bottom:1px solid #ddd}
  #imap button{border:1px solid #0b6e4f;background:#fff;color:#0b6e4f;border-radius:4px;padding:4px 10px;cursor:pointer;font:600 12px Arial}
  #imap button.p{background:#0b6e4f;color:#fff}
  #imap button.w{border-color:#c0392b;color:#c0392b}
  #imap button.w.armed{background:#c0392b;color:#fff}
  #imap button:disabled{opacity:.5;cursor:default}
  #imap .sum span{display:inline-block;margin-right:6px;padding:2px 7px;border-radius:10px;background:#eee;cursor:pointer}
  #imap .sum span.on{outline:2px solid #0b6e4f}
  #imap .body{flex:1;overflow:auto}
  #imap table{border-collapse:collapse;width:100%}
  #imap th{position:sticky;top:0;background:#e8f3ee;z-index:1}
  #imap td,#imap th{border:1px solid #e3e3e3;padding:3px 5px;vertical-align:top;text-align:left}
  #imap td input.c{width:110px;font:12px monospace}
  #imap td input.c.bad{background:#fde2e2}
  #imap .nm{color:#555;font-size:11px}
  #imap .st-EX{color:#0b6e4f;font-weight:600}#imap .st-RU{color:#1f6fb2;font-weight:600}#imap .st-FU{color:#b9770e;font-weight:600}
  #imap .st-NO{color:#c0392b;font-weight:600}#imap .st-MU{color:#8e44ad;font-weight:600}#imap .st-DM{color:#777}
  #imap .ok{color:#0b6e4f}#imap .er{color:#c0392b}
  #imap .log{height:90px;overflow:auto;border-top:1px solid #ddd;padding:4px 10px;font:11px monospace;background:#fafafa}
  #imap .log .warn{color:#b9770e}#imap .log .err{color:#c0392b}#imap .log .ok{color:#0b6e4f}
  #imap select.cd{max-width:260px;font-size:11px}
  `;

  function stClass(s) {
    if (s === ST.EXACT || s === ST.CODE) return 'st-EX';
    if (s === ST.RULE) return 'st-RU';
    if (s === ST.FUZZY) return 'st-FU';
    if (s === ST.NONE) return 'st-NO';
    if (s === ST.MULTI) return 'st-MU';
    return 'st-DM';
  }

  function build() {
    const st = document.createElement('style');
    st.textContent = CSS;
    document.head.appendChild(st);
    const btn = document.createElement('button');
    btn.id = 'imap-btn';
    btn.textContent = '🧬 Tự map ICD9';
    document.body.appendChild(btn);
    const p = document.createElement('div');
    p.id = 'imap';
    p.innerHTML = `
      <div class="h"><b>Tự map dịch vụ ↔ ICD-9-CM (đối chiếu danh mục BYT + TT43/50)</b><button data-a="close" style="background:#fff">Đóng</button></div>
      <div class="bar">
        <label><input type="checkbox" data-l="XN" checked> Xét nghiệm</label>
        <label><input type="checkbox" data-l="CDHA" checked> CĐHA</label>
        <label><input type="checkbox" data-l="DV" checked> TT/PT</label>
        <label title="DV đã map vẫn được đọc và đối chiếu, nhưng không tự chọn để ghi đè"><input type="checkbox" data-o="unmapped" checked> Không ghi đè DV đã map</label>
        <button class="p" data-a="scan">1. Quét & đối chiếu (chỉ đọc)</button>
        <button data-a="one" disabled>2. Lưu thử 1 dòng</button>
        <button class="w" data-a="all" disabled>3. Lưu tất cả đã chọn</button>
        <button class="w" data-a="del" disabled title="Xóa toàn bộ ICD9 đã map của các DV đang tick (chỉ DV đã map). Bấm 2 lần trong 10 giây.">Xóa map đã chọn</button>
        <button data-a="stop" disabled>Dừng</button>
        <button data-a="xls" disabled>Xuất Excel</button>
        <span class="prog"></span>
      </div>
      <div class="bar sum"></div>
      <div class="bar">
        Tìm: <input data-a="search" style="width:220px" placeholder="tên / mã DV / mã ICD">
        <button data-a="selgrp">Chọn cả nhóm đang lọc</button>
        <button data-a="unselgrp">Bỏ chọn nhóm đang lọc</button>
        <span class="nm">Mã ICD9 sửa trực tiếp ở ô (nhiều mã cách nhau bằng ;). Chỉ dòng được tick mới lưu.</span>
      </div>
      <div class="body"><table><thead><tr><th><input type="checkbox" data-a="selall"></th><th>Loại</th><th>Mã DV</th><th>Tên dịch vụ / tên TT43-50</th><th>Trạng thái</th><th>Mã ICD9</th><th>Tên ICD9 (HIS)</th><th>Căn cứ</th><th>Kết quả</th></tr></thead><tbody></tbody></table></div>
      <div class="log"></div>`;
    document.body.appendChild(p);
    btn.onclick = () => { p.style.display = 'flex'; };
    return p;
  }

  function init() {
    const P = build();
    const $ = (sel) => P.querySelector(sel);
    const tbody = $('tbody');
    const log = (msg, cls) => {
      const d = document.createElement('div');
      d.className = cls || '';
      d.textContent = new Date().toLocaleTimeString('vi-VN') + '  ' + msg;
      $('.log').appendChild(d);
      $('.log').scrollTop = 1e9;
    };
    const progress = (t) => { $('.prog').textContent = t || ''; };
    const btns = (running) => {
      $('[data-a=scan]').disabled = running;
      $('[data-a=one]').disabled = running || !S.items.length;
      $('[data-a=all]').disabled = running || !S.items.length;
      $('[data-a=del]').disabled = running || !S.items.length;
      $('[data-a=stop]').disabled = !running;
      $('[data-a=xls]').disabled = running || !S.items.length;
    };

    const visible = () => {
      const q = S.search ? keyAscii(S.search) : '';
      return S.items.filter((it) => {
        if (S.filter === 'SEL' && !it.sel) return false;
        if (S.filter === 'ERR' && !/^✗/.test(it.result)) return false;
        if (S.filter === 'DAMAP' && !it.daMap) return false;
        if (!['ALL', 'SEL', 'ERR', 'DAMAP'].includes(S.filter) && it.status !== S.filter) return false;
        if (q && !keyAscii(it.ten + ' ' + it.maDV + ' ' + it.codes.join(' ') + ' ' + it.ten4350).includes(q)) return false;
        return true;
      });
    };

    function summary() {
      const cnt = {};
      for (const it of S.items) cnt[it.status] = (cnt[it.status] || 0) + 1;
      const sel = S.items.filter((x) => x.sel).length;
      const err = S.items.filter((x) => /^✗/.test(x.result)).length;
      const parts = [['ALL', 'Tất cả', S.items.length], ['SEL', 'Đang chọn', sel]];
      for (const s of Object.values(ST)) if (cnt[s]) parts.push([s, s, cnt[s]]);
      const dm = S.items.filter((x) => x.daMap).length;
      if (dm) parts.push(['DAMAP', 'Đang có map trên HIS', dm]);
      if (err) parts.push(['ERR', 'Lỗi', err]);
      $('.sum').innerHTML = parts.map(([k, l, n]) => `<span data-f="${esc(k)}" class="${S.filter === k ? 'on' : ''}">${esc(l)}: <b>${n}</b></span>`).join('');
      const noOw = $('[data-o=unmapped]').checked;
      $('[data-a=all]').textContent = '3. Lưu tất cả đã chọn (' + S.items.filter((x) => x.sel && !x.savedOk && x.icd.length > 0 && !x.bad.length && !(noOw && x.daMap)).length + ')';
      $('[data-a=del]').textContent = 'Xóa map đã chọn (' + S.items.filter((x) => x.sel && x.daMap).length + ')';
    }

    function rowHtml(it, i) {
      const icdNames = it.icd.map((r) => `<div>${esc(r.MA_ICD)} - ${esc(r.ICD_CM_VNI)}</div>`).join('') + (it.bad.length ? `<div class="er">Không có/không hoạt động: ${esc(it.bad.join(';'))}</div>` : '');
      const opts = it.cands.length > 1 || it.status === ST.FUZZY || it.status === ST.NONE
        ? `<br><select class="cd" data-i="${i}"><option value="">-- ứng viên --</option>${it.cands.map((c) => `<option value="${esc(c.code)}">${esc(c.code)} (${Math.round(c.score * 100)}%) ${esc(c.ten || '')}</option>`).join('')}</select>`
        : '';
      return `<tr data-i="${i}">
        <td><input type="checkbox" data-s="${i}" ${it.sel ? 'checked' : ''}></td>
        <td>${esc(it.loaiName)}</td><td>${esc(it.maDV)}</td>
        <td>${esc(it.ten)}${it.ten4350 && keyFull(it.ten4350) !== keyFull(it.ten) ? `<div class="nm">TT43/50: ${esc(it.ten4350)}</div>` : ''}${it.maTD ? `<div class="nm">Mã TĐ: ${esc(it.maTD)}</div>` : ''}</td>
        <td class="${stClass(it.status)}">${esc(it.status)}</td>
        <td><input class="c ${it.bad.length ? 'bad' : ''}" data-c="${i}" value="${esc(it.codes.join(';'))}">${opts}</td>
        <td>${icdNames}</td><td class="nm">${esc(it.how)}</td>
        <td class="${/^✓/.test(it.result) ? 'ok' : 'er'}">${esc(it.result)}</td></tr>`;
    }

    function render() {
      summary();
      const v = visible();
      const idxOf = new Map(S.items.map((x, i) => [x, i]));
      let h = v.slice(0, S.show).map((it) => rowHtml(it, idxOf.get(it))).join('');
      if (v.length > S.show) h += `<tr><td colspan="9"><button data-a="more">Hiện thêm (${v.length - S.show} dòng nữa)</button></td></tr>`;
      tbody.innerHTML = h || '<tr><td colspan="9" class="nm">Không có dòng nào.</td></tr>';
    }
    function rerenderRow(i) {
      const tr = tbody.querySelector(`tr[data-i="${i}"]`);
      if (tr) tr.outerHTML = rowHtml(S.items[i], i);
      summary();
    }

    // Dòng chọn được: có mã hợp lệ để lưu, hoặc đã map (để xóa)
    const selectable = (it) => it.daMap || (it.icd.length > 0 && !it.bad.length);
    // Nút nguy hiểm: bấm 2 lần trong 10 giây
    function armed(btn, key, msg) {
      const now = performance.now();
      if (S.armKey !== key || now - S.armed > 10000) {
        S.armKey = key;
        S.armed = now;
        P.querySelectorAll('button.armed').forEach((b) => b.classList.remove('armed'));
        btn.classList.add('armed');
        log(msg, 'warn');
        setTimeout(() => btn.classList.remove('armed'), 10000);
        return false;
      }
      S.armKey = '';
      S.armed = 0;
      btn.classList.remove('armed');
      return true;
    }

    P.addEventListener('click', async (e) => {
      const f = e.target.closest('[data-f]');
      if (f) { S.filter = f.dataset.f; S.show = 300; render(); return; }
      const a = e.target.dataset.a;
      if (!a) return;
      if (a === 'close') P.style.display = 'none';
      else if (a === 'more') { S.show += 500; render(); }
      else if (a === 'selgrp' || a === 'unselgrp') {
        for (const it of visible()) it.sel = a === 'selgrp' && selectable(it);
        render();
      } else if (a === 'del') {
        const queue = S.items.filter((x) => x.sel && x.daMap);
        if (!queue.length) { log('Chưa tick DV nào ĐÃ MAP để xóa (lọc nhóm "Đã map..." rồi tick).', 'warn'); return; }
        if (!armed(e.target, 'del', 'Bấm "Xóa map đã chọn" lần nữa trong 10 giây để XÓA toàn bộ ICD9 đã map của ' + queue.length + ' DV trên HIS.')) return;
        S.running = true; S.stop = false; btns(true);
        let ok = 0, fail = 0, failRun = 0;
        for (let k = 0; k < queue.length; k++) {
          if (S.stop) { log('Đã dừng.', 'warn'); break; }
          const it = queue[k];
          progress(`Xóa ${k + 1}/${queue.length}: [${it.maDV}] ${it.ten}`);
          try {
            const before = await deleteOne(it);
            it.result = '✓ Đã xóa map' + (before.length ? ' (trước: ' + before.join(';') + ')' : ' (vốn đã trống)');
            it.savedOk = false;
            it.sel = false;
            it.status = it.propStatus || ST.NONE;
            it.how = it.propHow != null ? it.propHow : it.how;
            ok++;
            failRun = 0;
          } catch (err) {
            it.result = '✗ ' + err.message;
            fail++;
            log(`✗ Xóa [${it.maDV}] ${it.ten}: ${err.message}`, 'err');
            if (/HTTP 40[13]|đăng nhập|login|JSON/i.test(err.message) || ++failRun >= 5) {
              log('Dừng xóa: ' + (failRun >= 5 ? '5 dòng lỗi liên tiếp' : 'phiên đăng nhập HIS có vấn đề') + '.', 'err');
              rerenderRow(S.items.indexOf(it));
              break;
            }
          }
          rerenderRow(S.items.indexOf(it));
          await sleep(120);
        }
        log(`Kết thúc xóa: thành công ${ok}, lỗi ${fail}.`, fail ? 'warn' : 'ok');
        S.running = false; progress(''); btns(false); render();
      } else if (a === 'stop') { S.stop = true; log('Đang dừng sau dòng hiện tại...', 'warn'); }
      else if (a === 'scan') {
        const loai = [...P.querySelectorAll('[data-l]:checked')].map((x) => x.dataset.l);
        if (!loai.length) return;
        S.running = true; S.stop = false; btns(true);
        try {
          S.items = await scan(loai, $('[data-o=unmapped]').checked, log, progress);
          const c = (s) => S.items.filter((x) => x.status === s).length;
          log(`Xong: ${S.items.length} DV | khớp mã tương đương ${c(ST.CODE)}, khớp tên BYT ${c(ST.EXACT)}, luật XN ${c(ST.RULE)}, nhiều mã ${c(ST.MULTI)}, gợi ý ${c(ST.FUZZY)}, không tìm thấy ${c(ST.NONE)}, đã map ${S.items.filter((x) => x.daMap).length}. Tự chọn sẵn: ${S.items.filter((x) => x.sel).length}.`, 'ok');
          log('Tự chọn sẵn chỉ gồm DV khớp mã tương đương / đúng tên BYT. Nhóm "Luật XN", "Gợi ý", "Nhiều mã" và dòng ⚠ phải duyệt rồi tự chọn. Bấm "Lưu thử 1 dòng" trước.', 'warn');
        } catch (err) { log('Lỗi quét: ' + err.message, 'err'); }
        S.running = false; progress(''); btns(false); render();
      } else if (a === 'one' || a === 'all') {
        const noOverwrite = $('[data-o=unmapped]').checked;
        const canSave = (x) => x.sel && !x.savedOk && x.icd.length > 0 && !x.bad.length && !(noOverwrite && x.daMap);
        const skipped = S.items.filter((x) => x.sel && noOverwrite && x.daMap && !x.savedOk).length;
        if (skipped) log(skipped + ' DV đã map đang tick sẽ KHÔNG lưu đè (bỏ tick "Không ghi đè DV đã map" nếu muốn ghi đè).', 'warn');
        if (a === 'all' && !armed(e.target, 'all', 'Bấm "Lưu tất cả" lần nữa trong 10 giây để lưu ' + S.items.filter(canSave).length + ' dòng lên HIS.')) return;
        let queue = S.items.filter(canSave);
        if (a === 'one') queue = queue.slice(0, 1);
        if (!queue.length) { log('Không có dòng nào được chọn.', 'warn'); return; }
        S.running = true; S.stop = false; btns(true);
        let ok = 0, fail = 0, failRun = 0;
        for (let k = 0; k < queue.length; k++) {
          if (S.stop) { log('Đã dừng.', 'warn'); break; }
          const it = queue[k];
          progress(`Lưu ${k + 1}/${queue.length}: [${it.maDV}] ${it.ten}`);
          try {
            const got = await saveOne(it);
            it.result = '✓ Đã lưu, đọc lại: ' + got.join(';');
            it.savedOk = true;
            it.sel = false;
            ok++;
            failRun = 0;
            if (a === 'one') log(`✓ [${it.loaiName} ${it.maDV}] ${it.ten} → ${got.join(';')}. Mở lại DV trên lưới HIS để xem, rồi bấm "Lưu tất cả".`, 'ok');
          } catch (err) {
            it.result = '✗ ' + err.message;
            fail++;
            log(`✗ [${it.maDV}] ${it.ten}: ${err.message}`, 'err');
            if (/HTTP 40[13]|đăng nhập|login|JSON/i.test(err.message) || ++failRun >= 5) {
              log('Dừng: ' + (failRun >= 5 ? '5 dòng lỗi liên tiếp' : 'phiên đăng nhập HIS có vấn đề') + '. Kiểm tra rồi bấm Lưu lại (dòng đã ✓ sẽ bỏ qua).', 'err');
              rerenderRow(S.items.indexOf(it));
              break;
            }
          }
          rerenderRow(S.items.indexOf(it));
          await sleep(120);
        }
        log(`Kết thúc lưu: thành công ${ok}, lỗi ${fail}.`, fail ? 'warn' : 'ok');
        S.running = false; progress(''); btns(false); render();
      } else if (a === 'xls') exportXls();
    });

    P.addEventListener('change', (e) => {
      const t = e.target;
      if (t.dataset.s != null) { S.items[+t.dataset.s].sel = t.checked; summary(); }
      else if (t.dataset.o != null) { if (S.items.length) summary(); }
      else if (t.dataset.a === 'selall') { for (const it of visible().slice(0, S.show)) it.sel = t.checked && selectable(it); render(); }
      else if (t.dataset.c != null) {
        const it = S.items[+t.dataset.c];
        setCodes(it, t.value.split(/[;,\s]+/));
        it.how = (it.how.startsWith('Sửa tay') ? '' : 'Sửa tay | ') + it.how;
        it.sel = it.icd.length > 0 && !it.bad.length;
        rerenderRow(+t.dataset.c);
      } else if (t.classList.contains('cd') && t.value) {
        const i = +t.dataset.i;
        const it = S.items[i];
        setCodes(it, [t.value]);
        it.sel = it.icd.length > 0 && !it.bad.length;
        rerenderRow(i);
      }
    });
    P.addEventListener('input', (e) => {
      if (e.target.dataset.a === 'search') {
        S.search = e.target.value.trim();
        clearTimeout(S._st);
        S._st = setTimeout(() => { S.show = 300; render(); }, 250);
      }
    });

    function exportXls() {
      const rows = [['Loại', 'Mã DV', 'Tên dịch vụ', 'Tên TT43/50', 'Mã TT43/50', 'Mã tương đương', 'Trạng thái', 'Mã ICD9', 'Tên ICD9', 'Căn cứ', 'Kết quả']];
      for (const it of S.items) {
        rows.push([it.loaiName, it.maDV, it.ten, it.ten4350, it.ma4350, it.maTD, it.status, it.codes.join(';'),
          it.icd.map((r) => r.ICD_CM_VNI).join(';'), it.how, it.result]);
      }
      const stamp = new Date().toISOString().slice(0, 10);
      if (typeof XLSX !== 'undefined') {
        const wb = XLSX.utils.book_new();
        const ws = XLSX.utils.aoa_to_sheet(rows);
        ws['!cols'] = [8, 8, 50, 50, 10, 16, 18, 12, 50, 50, 30].map((w) => ({ wch: w }));
        XLSX.utils.book_append_sheet(wb, ws, 'MapICD9');
        XLSX.writeFile(wb, 'map_icd9_' + stamp + '.xlsx');
      } else {
        const csv = rows.map((r) => r.map((v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"').join(',')).join('\r\n');
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }));
        a.download = 'map_icd9_' + stamp + '.csv';
        a.click();
      }
    }

    log('Sẵn sàng. Bấm "1. Quét & đối chiếu" (chỉ đọc, chưa ghi gì lên HIS).');
  }

  // Cột "Mã tương đương" trên bảng Danh mục dịch vụ của HIS: icd9_grid_main.js (MAIN) xin dữ liệu theo loại DV,
  // ở đây đọc danh mục (chỉ đọc) rồi gửi lại { MA_DV: 'xx.xxxx.xxxx;...' }.
  const tdCache = {};
  function tdMap(loai) {
    if (!tdCache[loai]) {
      tdCache[loai] = loadDetails(loai, getDvtt(), () => {}).then((det) => {
        const out = {};
        for (const [k, d] of det) {
          const tds = [...new Set(([d.MA_DICHVU_KYTHUAT_DMDC, d.MALIENTHONG_DMDC].join(' ').match(/\d{2}\.\d{4}\.\d{4}/g) || []))];
          if (tds.length) out[k] = tds.join(';');
        }
        return out;
      }).catch((e) => { delete tdCache[loai]; throw e; });
    }
    return tdCache[loai];
  }
  window.addEventListener('message', (ev) => {
    const m = ev.data;
    if (ev.source !== window || !m || m.__imapTd !== 'need' || !XLS_LOAI[m.loai]) return;
    tdMap(m.loai).then(
      (map) => window.postMessage({ __imapTd: 'data', loai: m.loai, map }, '*'),
      (e) => window.postMessage({ __imapTd: 'data', loai: m.loai, error: String(e && e.message || e) }, '*')
    );
  });

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
