// Dựng icd9_catalog.json.gz từ 2 file Excel của BYT:
//   node tools/build_icd9_catalog.js "<Danh mục ICD 9.xlsx>" "<PL ICD-9 CM final.xlsx>"
// - Danh mục ICD 9.xlsx: MA_DVKT (mã tương đương) | TEN_DVKT | MA_ICD9 | TEN_ICD9
// - PL ICD-9 CM: bảng phân loại ICD-9-CM (cột I = Mã ICD9, cột L = Tên tiếng Việt)
// Đầu ra: { ver, built, icds: [[ma, tenVN]], rows: [[maDVKT, tenDVKT, chỉ số icds]] }
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const X = require('../xlsx.mini.min.js');

const [dmFile, plFile] = process.argv.slice(2);
if (!dmFile || !plFile) { console.error('Thiếu đường dẫn 2 file Excel'); process.exit(1); }
const sheet = (f) => { const wb = X.read(fs.readFileSync(f)); return X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '', raw: false }); };
const s = (v) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim();

const pl = sheet(plFile);
const hIdx = pl.findIndex((r) => r.some((c) => s(c) === 'Mã ICD9'));
const hdr = pl[hIdx].map(s);
const cMa = hdr.indexOf('Mã ICD9');
const cTen = hdr.findIndex((h) => /^Tên tiếng Việt/i.test(h));
const icds = [];
const icdPos = new Map();
for (const r of pl.slice(hIdx + 1)) {
  const ma = s(r[cMa]);
  if (!ma || icdPos.has(ma)) continue;
  icdPos.set(ma, icds.length);
  icds.push([ma, s(r[cTen])]);
}

const dm = sheet(dmFile);
const dh = dm[0].map(s);
const [iMa, iTen, iIcd, iIcdTen] = ['MA_DVKT', 'TEN_DVKT', 'MA_ICD9', 'TEN_ICD9'].map((k) => dh.indexOf(k));
if ([iMa, iTen, iIcd].some((i) => i < 0)) throw new Error('Sai tiêu đề Danh mục ICD 9.xlsx: ' + dh.join('|'));
const rows = [];
const seen = new Set();
let missing = 0;
for (const r of dm.slice(1)) {
  const ma = s(r[iMa]), ten = s(r[iTen]), icd = s(r[iIcd]);
  if (!ten && !ma) continue;
  if (!icdPos.has(icd)) {
    // mã ICD chưa có trong PL -> vẫn giữ, thêm vào danh sách ICD
    missing++;
    icdPos.set(icd, icds.length);
    icds.push([icd, s(r[iIcdTen])]);
  }
  const key = ma + '|' + ten + '|' + icd;
  if (seen.has(key)) continue;
  seen.add(key);
  rows.push([ma, ten, icdPos.get(icd)]);
}
const out = { ver: 'BYT Danh mục ICD 9 + PL ICD-9-CM', built: new Date().toISOString().slice(0, 10), icds, rows };
const target = path.join(__dirname, '..', 'icd9_catalog.json.gz');
fs.writeFileSync(target, zlib.gzipSync(Buffer.from(JSON.stringify(out), 'utf8'), { level: 9 }));
console.log(`ICD9: ${icds.length} mã (thêm ngoài PL: ${missing}); DVKT: ${rows.length} dòng (gốc ${dm.length - 1}), ${new Set(rows.map((r) => r[0]).filter(Boolean)).size} mã DVKT -> ${target}`);
