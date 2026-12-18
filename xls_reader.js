// Bộ đọc .xls (BIFF8 trong Compound File) dùng chung: globalThis.bhytReadXls(arrayBuffer)
// -> mảng dòng của sheet đầu tiên (chuỗi/số). Dùng cho icd9_map.js (ISOLATED) và dichvu_tenhienthi.js (MAIN).
(function () {
  if (typeof globalThis.bhytReadXls === 'function') return;
  globalThis.bhytReadXls = function readXls(buf) {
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
  };
})();
