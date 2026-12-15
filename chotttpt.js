// Chốt thủ thuật hàng loạt - trang "Cập nhật kết quả thủ thuật phẫu thuật" (capnhatttpt)
// 1. Tải DS dịch vụ thủ thuật CHƯA chốt của 1 ngày + các dịch vụ ĐÃ chốt (để biết người/máy/BN đang bận giờ nào)
// 2. Xếp lịch: mỗi dịch vụ -> người làm (theo nhóm dịch vụ), máy, giờ BĐ-KT sao cho
//    - BĐ > giờ chỉ định + N phút; nằm trong giờ hoạt động (sáng/chiều); KT = BĐ + số phút của dịch vụ
//    - 1 người không làm 2 ca chồng giờ (trừ sắc thuốc); 1 máy không quá số BN tối đa (theo MÃ máy);
//      1 BN không làm 2 dịch vụ chồng giờ (CHECKXML: trùng người thực hiện / trùng máy / thời gian DVKT)
// 3. Chốt: thao tác như làm tay - chọn BN -> chọn dịch vụ -> Lưu máy -> mở kết quả -> điền giờ BĐ/KT,
//    Bác sĩ TTPT (= người làm) -> Lưu. HIS tự kiểm tra lại các điều kiện của nó.
(() => {
  'use strict';
  if (window.__bhytChotTtpt) return;
  window.__bhytChotTtpt = true;

  // Canh giờ khi chốt: mỗi dịch vụ có hạn (hanChot); quá hạn thì sleep/waitFor ném lỗi -> bỏ qua dịch vụ đó, chạy tiếp
  // (trước đây HIS chậm / Chrome làm chậm tab ẩn -> treo hàng chục phút). buoc = bước đang làm, để ghi log.
  let hanChot = 0, buoc = '';
  const B = s => { buoc = s; };
  const quaHan = () => hanChot && Date.now() > hanChot;
  const loiQuaHan = () => new Error(`Quá thời gian ở bước "${buoc || '?'}" (HIS phản hồi chậm) - bỏ qua dịch vụ này, kiểm tra tay`);
  const sleep = ms => new Promise((r, j) => setTimeout(() => quaHan() ? j(loiQuaHan()) : r(), ms));
  const $id = id => document.getElementById(id);
  const low = s => String(s || '').normalize('NFC').toLowerCase();
  const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  const shown = el => !!el && el.isConnected && !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length)
    && getComputedStyle(el).visibility !== 'hidden' && getComputedStyle(el).display !== 'none';
  let running = false, stop = false;

  async function waitFor(fn, timeout, step = 150) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      if (stop) throw new Error('Đã dừng');
      if (quaHan()) throw loiQuaHan();
      const v = fn();
      if (v) return v;
      await sleep(step);
    }
    return fn() || null;
  }

  // ---- Ngày giờ: phút tính từ 00:00 của ngày đang chốt ----
  const pad = n => String(n).padStart(2, '0');
  const hm = m => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
  const toMin = s => { const m = /^(\d{1,2}):(\d{2})/.exec(String(s || '').trim()); return m ? +m[1] * 60 + +m[2] : null; };
  const isoToDmy = iso => { const [y, m, d] = iso.split('-'); return `${d}/${m}/${y}`; };
  // "dd/mm/yyyy HH:mm[:ss]" -> phút so với ngày dmy (ngày trước -> âm); trả về số thực (giây lẻ)
  function relMin(s, dmy) {
    const m = /(\d{2})\/(\d{2})\/(\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(String(s || ''));
    if (!m) return null;
    const [d0, m0, y0] = dmy.split('/').map(Number);
    const days = Math.round((new Date(+m[3], +m[2] - 1, +m[1]) - new Date(y0, m0 - 1, d0)) / 864e5);
    return days * 1440 + +m[4] * 60 + +m[5] + (+m[6] || 0) / 60;
  }

  // ---- API của HIS (cùng tên miền, dùng cookie đăng nhập) ----
  const ca = arr => encodeURIComponent(arr.map(x => (x == null ? '' : String(x)).replace('```', '').replace('&', '+')).join('```'));
  // Máy chủ HIS / mạng chập chờn: yêu cầu có thể treo mãi -> giới hạn 20 giây, thử lại tối đa 2 lần
  async function getJson(u) {
    let err = null;
    for (let lan = 1; lan <= 3; lan++) {
      const ac = new AbortController();
      const t = setTimeout(() => ac.abort(), 20000);
      try {
        const r = await fetch(u, { credentials: 'include', signal: ac.signal });
        if (!r.ok) throw new Error(`HTTP ${r.status}: ${u.split('?')[0]}`);
        const j = await r.json();
        return Array.isArray(j) ? j : (j && j.rows) || [];
      } catch (e) {
        err = e.name === 'AbortError' ? new Error(`HIS không trả lời sau 20 giây: ${u.split('?')[0]}`) : e;
        if (/^HTTP 4/.test(err.message)) break;
        if (lan < 3) await sleep(1500);
      } finally { clearTimeout(t); }
    }
    throw err;
  }
  const inline = () => Array.from(document.scripts).filter(s => !s.src).map(s => s.textContent).join('\n');
  let PHONG = '';
  function phong() {
    if (!PHONG) { const m = /var\s+phong\s*=\s*"(\d+)"/.exec(inline()); PHONG = m ? m[1] : ''; }
    return PHONG;
  }
  const DVTT = '49008';
  const dsBenhNhan = (iso, daxn) => getJson(`ttpt_ds_benhnhan_cothamso?url=${ca([DVTT, iso, phong(), daxn, '-1', '-1', '-1'])}`);
  const dsDichVu = (r, da) => getJson(`ttpt_hienthi_chitiet_svv?url=${ca([r.NOITRU, r.SO_PHIEU, r.STT_BENHAN, r.STT_DOTDIEUTRI, r.STT_DIEUTRI, DVTT, r.SOVAOVIEN, r.SOVAOVIEN_NOI, r.SOVAOVIEN_DT_NOI, da])}`);
  const ketQua = async (r, madv) => (await getJson(`pttt_select_ketqua_svv?url=${ca([r.SO_PHIEU, r.NOITRU, r.STT_BENHAN, r.STT_DOTDIEUTRI, r.STT_DIEUTRI, r.MA_KHAM_BENH, madv, DVTT, '0', r.SOVAOVIEN, r.SOVAOVIEN_NOI, r.SOVAOVIEN_DT_NOI])}`))[0] || null;
  // Nhân viên: DM nhân viên (trang nhanvien) - chỉ người ĐANG HOẠT ĐỘNG (ENABLED=1);
  // tên kèm chức danh viết tắt ("YS. ...", "BSYHCT. ...") lấy từ DS bác sĩ của HIS để ghi vào ô Bác sĩ TTPT giống làm tay
  let staffCache = null, staffAll = null;
  async function staffList() {
    if (!staffCache) {
      const [nv, hc] = await Promise.all([
        getJson('danhsachnhanvien?dvtt=49008&&khoa=-1').catch(() => []),
        getJson('noitru_hoichan_timkiem_bacsi?url=49008&searchTerm=&sidx=TEN_NHANVIEN&sord=asc&page=1&rows=1000').catch(() => [])
      ]);
      const titled = new Map(hc.map(x => [String(x.MA_NHANVIEN), String(x.TEN_NHANVIEN || '').trim()]));
      staffAll = nv.map(x => ({
        id: String(x.MA_NHANVIEN), ten: titled.get(String(x.MA_NHANVIEN)) || String(x.TEN_NHANVIEN || '').trim(), ten0: String(x.TEN_NHANVIEN || '').trim(),
        khoa: String(x.MA_PHONGBAN || ''), cd: String(x.TEN_CHUCDANH || '').trim(), on: String(x.ENABLED) === '1',
        bs: /bác sĩ/i.test(String(x.TEN_CHUCDANH || ''))
      })).filter(x => x.id && x.ten);
      if (!staffAll.length) staffAll = [...titled].map(([id, ten]) => ({ id, ten, khoa: '', cd: '', on: true, bs: /^BS/i.test(ten) }));
      staffCache = staffAll.filter(x => x.on);
    }
    return staffCache;
  }
  const staffOf = id => (staffAll || []).find(s => s.id === String(id));
  const isActive = id => !staffAll || !!staffOf(id)?.on;
  const staffName = id => staffOf(id)?.ten || String(id || '');
  // Người chọn được làm "DC vòng ngoài": người trong các nhóm + người đang hoạt động cùng khoa với họ (VD điều dưỡng khoa)
  const dcCands = () => {
    const ids = new Set(cfg.groups.flatMap(g => g.staff || []).map(String));
    const khoas = new Set([...ids].map(id => staffOf(id)?.khoa).filter(Boolean));
    return (staffCache || []).filter(s => ids.has(s.id) || khoas.has(s.khoa))
      .sort((a, b) => boCdTen(a).localeCompare(boCdTen(b), 'vi'));
  };
  const boCdTen = s => String(s.ten0 || s.ten || '').replace(/^[^.]*\.\s*/, '');
  // Mã nhân viên theo tên lưu trên HIS ("KTVVLTL. Nguyễn Thị Tú Yên" hoặc "Nguyễn Thị Tú Yên"); không chắc -> ''
  const boCd = s => String(s || '').replace(/^[^.]*\.\s*/, '').normalize('NFC').replace(/\s+/g, ' ').trim().toUpperCase();
  const idTheoTen = ten => {
    const k = boCd(ten);
    if (!k) return '';
    const hit = (staffAll || []).filter(s => boCd(s.ten) === k || boCd(s.ten0) === k);
    const on = hit.filter(s => s.on);
    return (on.length === 1 ? on[0] : hit.length === 1 ? hit[0] : null)?.id || '';
  };
  const shortName = id => { const t = staffName(id).replace(/^[^.]*\.\s*/, '').trim().split(/\s+/); return t.slice(-2).join(' '); };

  // ---- Máy: lấy từ ô "Máy TPTT" của trang; công suất theo MÃ máy (2 máy HIS trùng mã = 1 máy trên XML) ----
  function mayList() {
    const sel = $id('sttMayTTPT');
    if (!sel) return [];
    return Array.from(sel.options).filter(o => o.value && o.value !== '0').map(o => {
      const t = o.text.trim();
      const code = (/^\(([^)]+)\)/.exec(t) || [])[1] || o.value;
      const ten = t.replace(/^\([^)]*\)/, '').replace(/\(Hoạt động\)/i, '').trim();
      const l = low(t);
      const type = /sắc thuốc|mxt\./.test(l) ? 'sac' : /btl|kết hợp siêu âm/.test(l) ? 'btl' : /điện xung|mđx\./.test(l) ? 'dx'
        : /châm cứu|mđc\./.test(l) ? 'cham' : /khí dung|xkd\./.test(l) ? 'kd' : /hồng ngoại|đèn|đhn\./.test(l) ? 'den' : 'khac';
      return { id: o.value, code, ten, type, cap: type === 'sac' ? 16 : 1 };
    });
  }

  // ---- Cấu hình (lưu trên máy) ----
  const CFG_KEY = 'chotTtptCfg';
  // Mẻ sắc thuốc cố định: mẻ 2 giờ + nghỉ 1 phút
  const ME_MAC_DINH = '07:52, 09:53, 11:54, 13:55';
  // "07:52, 09:53" -> [472, 593] (phút, tăng dần); trống -> [] (xếp mẻ tự động theo giờ chỉ định như cũ)
  const meSlots = r => [...new Set(String((r && r.meCoDinh) || '').split(/[,;\s]+/).map(toMin).filter(x => x != null))].sort((a, b) => a - b);
  const DEFAULT_CFG = {
    sauChiDinh: 8,      // BĐ sớm nhất = giờ chỉ định + N phút
    cachBN: 1,          // 2 dịch vụ của cùng 1 BN cách nhau ít nhất N phút
    sang: ['07:00', '11:30'], chieu: ['13:30', '17:00'],
    groups: [
      { id: 'A', ten: 'Châm - xoa bóp - đèn', staff: [] },
      { id: 'B', ten: 'Điện xung - siêu âm - vận động', staff: [] },
      { id: 'C', ten: 'Cấy chỉ', staff: [] },
      { id: 'D', ten: 'Sắc thuốc', staff: [] }
    ],
    // Thứ tự quan trọng: dòng đầu tiên khớp tên dịch vụ được dùng. prio: cùng BN làm dịch vụ prio nhỏ trước
    rules: [
      // Sắc thuốc: người TRỰC sắc theo mẻ, mỗi mẻ 120 phút tối đa 16 BN; chia cả NGOÀI giờ hành chính;
      // gán luôn máy sắc thuốc (MXT.) khi xếp lịch - mỗi máy tối đa 16 BN/mẻ
      // lịch sử: các mẻ nối nhau 07:52 -> 09:53 -> 11:55 -> 13:56 (nghỉ 1-2 phút giữa 2 mẻ)
      // meCoDinh: giờ BĐ các mẻ cố định; meCach: ca vào mẻ sớm nhất bắt đầu sau giờ y lệnh >= meCach phút (y lệnh 07:00-07:48 -> mẻ 07:52)
      { re: 'sắc thuốc', dur: 120, nghi: 1, group: 'D', may: ['sac'], chung: true, me: 16, ngoaiGio: true, tu: '07:00', prio: 0, meCoDinh: ME_MAC_DINH, meCach: 4 },
      { re: 'điện xung', dur: 15, nghi: 1, group: 'B', may: ['dx', 'btl'], prio: 1 },
      { re: 'siêu âm', dur: 15, nghi: 1, group: 'B', may: ['btl'], prio: 1 },
      { re: 'vận động|kéo giãn|kéo nắn|parafin', dur: 15, nghi: 1, group: 'B', may: [], prio: 1 },
      // lịch sử: hồng ngoại do CHÍNH người làm hào châm làm tiếp ngay sau (nghỉ 5 phút)
      // máy: Đèn hồng ngoại TNE DIMMER 1, 2 (ĐHN., thêm trên HIS 12/2026) - mỗi đèn 1 BN 1 lúc
      // mayTuyChon: 2 đèn đều bận thì vẫn chốt đúng giờ, KHÔNG mã máy (không lùi giờ chờ đèn)
      { re: 'hồng ngoại|chiếu đèn', dur: 15, nghi: 1, group: 'A', may: ['den'], mayTuyChon: true, theo: 'châm', prio: 3.5 },
      // dcNgoai: chọn thêm người "DC vòng ngoài" (dụng cụ vòng ngoài) khi xếp lịch, điền vào ô đó lúc chốt
      { re: 'cấy chỉ', dur: 30, nghi: 5, group: 'C', may: [], prio: 4, dcNgoai: true },
      { re: 'điện châm|điện mãng châm|điện nhĩ châm', dur: 25, nghi: 5, group: 'A', may: ['cham'], tu: '07:30', prio: 3 },
      // Hào châm (08.0002.0224): lịch sử chốt 25 phút, không máy, y sĩ nhóm châm
      { re: 'hào châm', dur: 25, nghi: 5, group: 'A', may: [], tu: '07:30', prio: 3 },
      { re: 'châm|xoa bóp|bấm huyệt|giác hơi|cứu', dur: 25, nghi: 5, group: 'A', may: [], tu: '07:30', prio: 3 }
    ],
    // { maNV: { loaiMay: idMay } } - máy quen dùng của từng người (lịch sử tháng 11: mỗi người 1 máy cố định)
    mayCuaNguoi: {
      49183853: { dx: '8960' }, 49186913: { dx: '8961' }, 49191353: { dx: '8962' },   // Yên, Thuận, BS Thao
      49187173: { cham: '8952' }, 49008029: { cham: '8953' }, 49183873: { cham: '8954' }, // Thịnh, Sĩ, Hạ My
      49008031: { cham: '8955' }, 49008030: { cham: '8956' }, 49198933: { cham: '8958' }  // Hiền, Hồng Vân, BS Trâm
    },
    off: [],            // người vắng hôm nay (bỏ tick)
    truc: '',           // người trực (sắc thuốc) - nhóm có dịch vụ làm theo mẻ
    tuGio: {},          // { maNV: 'HH:MM' } - giờ bắt đầu làm thủ thuật (bác sĩ khám ngoài phòng khám trước)
    ver: 2
  };
  let cfg = JSON.parse(JSON.stringify(DEFAULT_CFG));
  const saveCfg = () => {
    try {
      chrome.storage.local.set({ [CFG_KEY]: cfg }, () => {
        const er = chrome.runtime.lastError;
        if (er) { const s = document.querySelector('.ct-status'); if (s) s.textContent = '⚠ Không lưu được cấu hình: ' + er.message; }
      });
    } catch (e) { const s = document.querySelector('.ct-status'); if (s) s.textContent = '⚠ Không lưu được cấu hình: ' + e.message; }
  };
  const loadCfg = () => new Promise(res => {
    try {
      chrome.storage.local.get(CFG_KEY, r => {
        const c = r && r[CFG_KEY];
        if (c && c.groups && c.rules) cfg = Object.assign(JSON.parse(JSON.stringify(DEFAULT_CFG)), c);
        // cấu hình lưu từ bản cũ: sắc thuốc theo mẻ, ngoài giờ, không bắt buộc máy
        // (xét theo nội dung rule: rule sắc thuốc chưa có cờ ngoaiGio = cấu hình kiểu cũ)
        let mig = false;
        cfg.rules.forEach(r => { if (/sắc thuốc/.test(r.re) && r.ngoaiGio == null) { Object.assign(r, { me: 16, ngoaiGio: true, may: [] }); mig = true; } });
        // thêm quy tắc Hào châm riêng (đặt trước quy tắc chung "châm|xoa bóp...")
        if (!cfg.rules.some(r => /hào châm/.test(r.re))) {
          const i = cfg.rules.findIndex(r => /^châm\|/.test(r.re));
          cfg.rules.splice(i < 0 ? cfg.rules.length : i, 0, { re: 'hào châm', dur: 25, nghi: 5, group: 'A', may: [], tu: '07:30', prio: 3 });
          mig = true;
        }
        // cấy chỉ: thêm chọn DC vòng ngoài (1 lần cho cấu hình đã lưu)
        if (!cfg.dcMig) {
          cfg.rules.forEach(r => { if (/cấy chỉ/.test(r.re) && r.dcNgoai == null) r.dcNgoai = true; });
          cfg.dcMig = 1; mig = true;
        }
        // sắc thuốc: chọn luôn máy sắc thuốc khi xếp lịch (1 lần cho cấu hình đã lưu)
        if (!cfg.sacMay) {
          cfg.rules.forEach(r => { if (/sắc thuốc/.test(r.re) && !(r.may || []).length) r.may = ['sac']; });
          cfg.sacMay = 1; mig = true;
        }
        cfg.tuGio = cfg.tuGio || {};
        // sắc thuốc: chuyển sang mẻ cố định (1 lần cho cấu hình đã lưu)
        if (!cfg.meCoDinhV) {
          cfg.rules.forEach(r => { if (r.me && r.meCoDinh == null) { r.meCoDinh = ME_MAC_DINH; r.meCach = 4; } });
          cfg.meCoDinhV = 1; mig = true;
        }
        // học từ lịch sử tháng 11 (1 lần): hồng ngoại đi kèm châm, mẻ sắc nối tiếp, máy cố định từng người
        if (!cfg.hoc11) {
          cfg.rules.forEach(r => {
            if (/hồng ngoại/.test(r.re) && r.theo == null) Object.assign(r, { may: [], theo: 'châm', prio: 3.5 });
            if (r.me && !r.nghi) r.nghi = 1;
            if (r.me && !r.tu) r.tu = '07:00';
          });
          cfg.mayCuaNguoi = cfg.mayCuaNguoi || {};
          for (const [id, f] of Object.entries(DEFAULT_CFG.mayCuaNguoi)) cfg.mayCuaNguoi[id] = Object.assign({}, f, cfg.mayCuaNguoi[id] || {});
          cfg.hoc11 = 1; mig = true;
        }
        // hồng ngoại: HIS đã có 2 đèn hồng ngoại (ĐHN.) -> gán máy đèn khi xếp lịch (1 lần cho cấu hình đã lưu)
        if (!cfg.denMay) {
          cfg.rules.forEach(r => { if (/hồng ngoại/.test(r.re) && !(r.may || []).length) r.may = ['den']; });
          cfg.denMay = 1; mig = true;
        }
        // hết đèn rảnh -> vẫn chốt không mã máy
        if (!cfg.denTuyChon) {
          cfg.rules.forEach(r => { if (/hồng ngoại/.test(r.re)) r.mayTuyChon = true; });
          cfg.denTuyChon = 1; mig = true;
        }
        if (mig) saveCfg();
        res(cfg);
      });
    } catch (_) { res(cfg); }
  });
  const ruleOf = ten => { const l = low(ten); return cfg.rules.find(r => { try { return new RegExp(r.re, 'i').test(l); } catch (_) { return false; } }) || null; };
  const groupOf = id => cfg.groups.find(g => g.id === id);
  // Người trực (sắc thuốc): chọn ở ô "người trực", không chọn -> người đầu tiên của nhóm làm theo mẻ
  const trucPid = () => {
    if (cfg.truc && isActive(cfg.truc)) return cfg.truc;
    const r = cfg.rules.find(x => x.me); const g = r && groupOf(r.group);
    return (g ? g.staff : []).find(id => isActive(id) && !(cfg.off || []).includes(id)) || '';
  };
  const isWeekend = iso => { const [y, m, d] = iso.split('-').map(Number); const w = new Date(y, m - 1, d).getDay(); return w === 0 || w === 6; };

  // ---- Tải dữ liệu 1 ngày ----
  // items: dịch vụ chưa chốt; done: dịch vụ đã chốt (có giờ) - cả hai kèm thông tin BN để thao tác
  async function loadDay(iso, khoaRe, onProg) {
    const dmy = isoToDmy(iso);
    const [ds0, ds1] = await Promise.all([dsBenhNhan(iso, '0'), dsBenhNhan(iso, '1')]);
    const keep = r => !khoaRe || khoaRe.test(r.TENKHOA || '');
    const jobs = [...ds0.filter(keep).map(r => [r, 0]), ...ds1.filter(keep).map(r => [r, 1])];
    const items = [], done = [], seen = new Set();
    let k = 0, n = 0;
    const worker = async () => {
      while (k < jobs.length) {
        const [r, da] = jobs[k++];
        let svs = [];
        try { svs = await dsDichVu(r, da); } catch (_) {}
        for (const d of svs) {
          const key = `${r.SO_PHIEU}|${d.MA_DV}`;
          if (seen.has(key)) continue;
          seen.add(key);
          const base = { bn: r, madv: String(d.MA_DV), ten: d.TEN_DV || d.TEN_DV_HT || '', cd: relMin(d.NGAY_GIO_CHI_DINH || r.NGAY_CHI_DINH, dmy), cdTxt: d.NGAY_GIO_CHI_DINH || r.NGAY_CHI_DINH || '', mayHis: String(d.STT_MAMAY || 0), kqDv: String(d.KET_QUA || '').trim() };
          // Đã chốt = đã lưu giờ KT. LUÔN đọc kết quả: phiếu chưa "Lưu thông tin" vẫn nằm ở DS chưa thực hiện và cột
          // KET_QUA có thể trống dù dịch vụ đã chốt -> trước đây bị coi là CHƯA chốt, xếp BN mới đè giờ người/máy của ca đó
          let kq = null;
          try { kq = await ketQua(r, d.MA_DV); } catch (_) {}
          if (kq && kq.NGAYPTTT_KT1 && kq.GIOPTTT_KT1) {
            const bd = relMin(`${kq.NGAYPTTT_1} ${kq.GIOPTTT_1}`, dmy), kt = relMin(`${kq.NGAYPTTT_KT1} ${kq.GIOPTTT_KT1}`, dmy);
            // HIS đôi khi lưu TÊN thủ thuật viên nhưng để trống MÃ -> lấy mã theo tên (không thì không biết người đó đang bận)
            const ma = kq.MA_BS_PTTP ? String(kq.MA_BS_PTTP) : idTheoTen(tenLuu(kq));
            done.push(Object.assign(base, { p: ma, thieuMa: !kq.MA_BS_PTTP && !!ma, may: String(kq.STT_MAMAY || d.STT_MAMAY || 0), bd, kt, kq }));
          } else items.push(base);
        }
        onProg && onProg(++n, jobs.length);
      }
    };
    await Promise.all(Array.from({ length: 6 }, worker));
    const byCd = (a, b) => (a.cd ?? 0) - (b.cd ?? 0) || String(a.bn.TENBENHNHAN).localeCompare(String(b.bn.TENBENHNHAN));
    items.sort(byCd); done.sort(byCd);
    // Phiếu "treo": mọi dịch vụ đã có kết quả (giờ KT) nhưng phiếu vẫn ở DS CHƯA thực hiện = chưa "Lưu thông tin"
    // (lần chạy trước bị ngắt / lỗi đúng bước đó) -> HIS chưa coi là đã làm. Sửa = Lưu thông tin với giờ BĐ sớm nhất ĐÃ LƯU.
    const sp1 = new Set(ds1.map(r => r.SO_PHIEU));
    const treo = [...new Set(ds0.filter(keep).map(r => r.SO_PHIEU))]
      .filter(sp => !sp1.has(sp) && !items.some(i => i.bn.SO_PHIEU === sp) && done.some(d => d.bn.SO_PHIEU === sp && d.bd != null));
    return { iso, dmy, items, done, treo };
  }

  // ---- Giờ Y LỆNH của bác sĩ (CHECKXML R-XML-CROSS-PT-004: đang làm thủ thuật cho BN A thì không được
  //      ra y lệnh cho BN khác) = giờ lập tờ điều trị + giờ chỉ định CLS (XN/CĐHA/TTPT), BN nội trú của khoa ----
  const P_ALL = '&_search=false&rows=1000000&page=1&sidx=&sord=asc';
  const nameKey = s => String(s || '').normalize('NFC').replace(/\s+/g, ' ').trim().toUpperCase();
  async function pool(tasks, n) {
    const out = []; let i = 0;
    await Promise.all(Array.from({ length: n }, async () => { while (i < tasks.length) { const k = i++; out[k] = await tasks[k](); } }));
    return out;
  }
  // -> Map maNV -> [{ m (phút), bn (STT_BENHAN), what }]
  async function ylenhTimes(iso, dmy, khoa, ids, onProg) {
    const res = new Map();
    if (!khoa || !ids.length) return res;
    const idSet = new Set(ids.map(String));
    const byName = new Map(ids.map(id => [nameKey(staffOf(id)?.ten0), String(id)]).filter(([k]) => k));
    const add = (id, m, bn, what) => { if (m == null) return; if (!res.has(id)) res.set(id, []); res.get(id).push({ m, bn: String(bn), what }); };
    const lists = await pool(['0', '1', '2', '8'].map(tt => () =>
      getJson(`noitru_danhsachbenhnhantheokhoa?phongban=${encodeURIComponent(khoa)}&tt=${tt}&dvtt=${DVTT}&maphong=0${P_ALL}`).catch(() => [])), 4);
    const bns = new Map();
    lists.flat().forEach(b => { if (b.STT_BENHAN) bns.set(`${b.STT_BENHAN}|${b.STT_DOTDIEUTRI}`, b); });
    let n = 0;
    await pool([...bns.values()].map(b => async () => {
      const pdts = (await getJson(`noitru_ds_dotdieutri?stt_benhan=${encodeURIComponent(b.STT_BENHAN)}&stt_dotdieutri=${encodeURIComponent(b.STT_DOTDIEUTRI || 1)}&dvtt=${DVTT}${P_ALL}`).catch(() => []))
        .filter(r => String(r.NGAY_LAP || '').includes(dmy));
      for (const p of pdts) {
        const nl = String(p.TDT_NGUOILAP || '');
        if (idSet.has(nl)) add(nl, relMin(String(p.NGAYGIOLAP_TDT || '').replace(/(\d{4})-(\d{2})-(\d{2})/, '$3/$2/$1'), dmy), b.STT_BENHAN, `lập tờ ĐT ${b.TEN_BENH_NHAN || ''}`);
        for (const ep of ['noitru_xetnghiem_ds_phieuxetnghiem_svv', 'noitru_cdha_ds_phieu_svv', 'noitru_ttpt_ds_phieu_svv']) {
          const rows = await getJson(`${ep}?url=${ca([p.STT_DIEUTRI, b.STT_BENHAN, b.STT_DOTDIEUTRI || 1, DVTT, iso, b.SOVAOVIEN, b.SOVAOVIEN_DT])}${P_ALL}`).catch(() => []);
          for (const x of rows) {
            const id = x.NGUOI_CHI_DINH != null && idSet.has(String(x.NGUOI_CHI_DINH)) ? String(x.NGUOI_CHI_DINH) : byName.get(nameKey(x.TEN_NHANVIEN));
            if (id) add(id, relMin(`${x.NGAY_CHI_DINH || dmy} ${x.GIO_CHI_DINH}`, dmy), b.STT_BENHAN, `chỉ định CLS ${b.TEN_BENH_NHAN || ''}`);
          }
        }
      }
      onProg && onProg(++n, bns.size);
    }), 6);
    return res;
  }
  // Y lệnh của người `pid` cho BN KHÁC rơi vào [s, e] -> phút để nhảy tới (sau y lệnh cuối cùng trong khoảng); không có -> null
  const ylJump = (yl, pid, s, e, bnKey) => {
    const hit = ((yl && yl.get(String(pid))) || []).filter(y => y.bn !== String(bnKey) && y.m >= s && y.m <= e);
    return hit.length ? Math.floor(Math.max(...hit.map(y => y.m))) + 1 : null;
  };

  // ---- Lịch bận ----
  class Busy {
    constructor() { this.p = new Map(); this.m = new Map(); this.b = new Map(); this.cnt = new Map(); this.mk = new Map(); }
    // Mốc phút BĐ/KT của mọi dịch vụ trên 1 BN (kể cả sắc thuốc): không được trùng nhau - CHECKXML R-DUP-DVKT-001
    marks(bnKey) { if (!this.mk.has(bnKey)) this.mk.set(bnKey, new Set()); return this.mk.get(bnKey); }
    hitMark(bnKey, s, e) { const m = this.mk.get(bnKey); return !!m && (m.has(Math.floor(s)) || m.has(Math.floor(e))); }
    static add(map, k, iv) { if (!k) return; if (!map.has(k)) map.set(k, []); map.get(k).push(iv); }
    addJob(j, rule, mays) {
      if (j.bd == null || j.kt == null) return;
      const shared = rule && rule.chung;
      if (j.p && !shared) Busy.add(this.p, j.p, [j.bd, j.kt + (rule ? rule.nghi : 0)]);
      if (j.p) this.cnt.set(j.p, (this.cnt.get(j.p) || 0) + 1);
      const mc = mays.find(m => m.id === j.may);
      // Máy bận tới hết phút KT: ca sau trên cùng máy bắt đầu từ KT + 1 phút (VD ca trước KT 10:21 -> ca sau BĐ 10:22)
      if (mc) Busy.add(this.m, mc.code, [j.bd, j.kt + 1]);
      if (!shared) Busy.add(this.b, j.bn.MABENHNHAN, [j.bd, j.kt]);
      const mk = this.marks(j.bn.MABENHNHAN); mk.add(Math.floor(j.bd)); mk.add(Math.floor(j.kt));
    }
  }
  // Khoảng [s,e) đụng khoảng nào trong list -> trả về điểm kết thúc lớn nhất của khoảng đụng (để nhảy tới)
  const clash = (list, s, e, gap = 0) => { let to = null; for (const [a, b] of list || []) if (s < b + gap && a - gap < e) to = Math.max(to ?? -1e9, b + gap); return to; };
  // Máy: số khoảng đang chạy tại mọi thời điểm trong [s,e) phải < cap
  function mayFree(list, s, e, cap) {
    const ov = (list || []).filter(([a, b]) => s < b && a < e);
    if (ov.length < cap) return null;
    const pts = [s, ...ov.map(([a]) => a).filter(a => a > s)];
    for (const t of pts) if (ov.filter(([a, b]) => a <= t && t < b).length >= cap) return Math.min(...ov.filter(([a, b]) => a <= t && t < b).map(([, b]) => b));
    return null;
  }

  // ---- Xếp lịch ----
  function schedule(day, picked) {
    const mays = mayList();
    const busy = new Busy();
    day.done.forEach(j => busy.addJob(j, ruleOf(j.ten), mays));
    const S = [toMin(cfg.sang[0]), toMin(cfg.sang[1])], C = [toMin(cfg.chieu[0]), toMin(cfg.chieu[1])];
    const fitSession = (t, dur) => {
      for (const [a, b] of [S, C]) { if (t < a) t = a; if (t + dur <= b) return t; if (t < b) t = b; }
      return null;
    };
    const off = new Set(cfg.off || []);
    // Người trực sắc thuốc không làm thủ thuật trong ngày (lịch sử tháng 11: người trực 0 ca thủ thuật)
    const truc = trucPid();
    // Gom theo BN (giờ chỉ định sớm nhất của BN), trong 1 BN: dịch vụ prio nhỏ trước
    // (các dịch vụ của 1 lần chỉ định lệch nhau vài giây -> không sắp theo giờ chỉ định từng dịch vụ)
    const bnStart = new Map();
    picked.forEach(j => { const k = j.bn.MABENHNHAN; bnStart.set(k, Math.min(bnStart.get(k) ?? 1e9, j.cd ?? -1e9)); });
    const order = picked.slice().sort((x, y) => bnStart.get(x.bn.MABENHNHAN) - bnStart.get(y.bn.MABENHNHAN)
      || String(x.bn.MABENHNHAN).localeCompare(String(y.bn.MABENHNHAN))
      || ((ruleOf(x.ten) || {}).prio ?? 9) - ((ruleOf(y.ten) || {}).prio ?? 9) || (x.cd ?? 0) - (y.cd ?? 0));
    const out = [], batches = {};
    for (const j of order) {
      const r = ruleOf(j.ten);
      const res = { j, rule: r, p: '', may: '0', bd: null, kt: null, err: '' };
      out.push(res);
      if (!r) { res.err = 'Chưa có quy tắc cho dịch vụ này (thêm ở ⚙ Cấu hình)'; continue; }
      if (r.me) { (batches[r.re] = batches[r.re] || []).push(res); continue; }
      const g = groupOf(r.group);
      const all = (g ? g.staff : []).filter(id => !off.has(id) && isActive(id));
      const people = all.filter(id => id !== truc).length ? all.filter(id => id !== truc) : all;
      if (!people.length) { res.err = `Nhóm "${g ? g.ten : r.group}" chưa có người làm hôm nay`; continue; }
      const cand = mays.filter(m => (r.may || []).includes(m.type));
      // BĐ phải SAU giờ chỉ định (HIS so cả giây) -> làm tròn xuống phút rồi cộng N (>= 1)
      let earliest = Math.max(Math.floor((j.cd ?? -1e9) + 1e-9) + Math.max(1, +cfg.sauChiDinh || 1), toMin(r.tu || cfg.sang[0]));
      // Dịch vụ đi kèm (hồng ngoại sau hào châm): cùng người, làm ngay sau ca đó
      let lead = null;
      if (r.theo) {
        let re = null; try { re = new RegExp(r.theo, 'i'); } catch (_) {}
        lead = re && out.filter(o => o !== res && o.j.bn.MABENHNHAN === j.bn.MABENHNHAN && o.p && o.kt != null && o.rule && !o.rule.theo && re.test(low(o.j.ten)))
          .sort((a, b) => b.kt - a.kt)[0];
      }
      const tryPeople = lead ? [[lead.p], people] : [people];
      let best = null;
      for (const grp of tryPeople) {
      if (best) break;
      const e0 = lead && grp[0] === lead.p && grp.length === 1 ? Math.max(earliest, lead.kt + (lead.rule.nghi || 0)) : earliest;
      for (const pid of grp) {
        const earliest = e0;
        // bác sĩ: chỉ làm thủ thuật từ giờ đã nhập (trước đó khám ở phòng khám)
        let t = Math.max(earliest, toMin((cfg.tuGio || {})[pid]) ?? -1e9), guard = 0, may = '0';
        while (guard++ < 400) {
          t = fitSession(t, r.dur);
          if (t == null) break;
          const e = t + r.dur;
          let nx = null;
          if (!r.chung) {
            nx = clash(busy.p.get(pid), t, e + r.nghi);
            const nb = clash(busy.b.get(j.bn.MABENHNHAN), t, e, +cfg.cachBN || 0);
            if (nb != null) nx = Math.max(nx ?? -1e9, nb);
            const ny = ylJump(day.yl, pid, t, e, j.bn.STT_BENHAN); // không làm đè lúc chính người này ra y lệnh cho BN khác
            if (ny != null) nx = Math.max(nx ?? -1e9, ny);
          }
          // BĐ/KT không trùng phút BĐ/KT của dịch vụ khác trên cùng BN (kể cả sắc thuốc)
          if (busy.hitMark(j.bn.MABENHNHAN, t, e)) nx = Math.max(nx ?? -1e9, t + 1);
          if (nx == null && cand.length) {
            // ưu tiên máy quen của người này, rồi các máy cùng loại
            const fav = (cfg.mayCuaNguoi[pid] || {});
            const list = cand.slice().sort((a, b) => (r.may.some(tp => fav[tp] === b.id) ? 1 : 0) - (r.may.some(tp => fav[tp] === a.id) ? 1 : 0));
            let wait = null;
            may = '0';
            for (const m of list) {
              const w = mayFree(busy.m.get(m.code), t, e, m.cap);
              if (w == null) { may = m.id; break; }
              wait = wait == null ? w : Math.min(wait, w);
            }
            // máy tùy chọn (đèn hồng ngoại): hết máy rảnh thì vẫn làm đúng giờ, không gán máy (không lùi giờ chờ máy)
            if (may === '0' && !r.mayTuyChon) nx = wait;
          }
          if (nx == null) break;
          t = Math.max(Math.ceil(nx), t + 1);
        }
        if (t == null || guard >= 400) continue;
        const score = t * 1000 + (busy.cnt.get(pid) || 0);
        if (!best || score < best.score) best = { pid, t, may, score };
      }
      }
      if (!best) { res.err = 'Hết giờ hoạt động / không còn người hoặc máy rảnh'; continue; }
      Object.assign(res, { p: best.pid, may: best.may, bd: best.t, kt: best.t + r.dur });
      if (r.may && r.may.length && best.may === '0') res.warn = !cand.length ? `Không có máy loại ${r.may.join('/')} trong DS máy HIS -> để trống`
        : r.mayTuyChon ? `Các máy ${r.may.join('/')} đều bận lúc ${hm(best.t)} -> chốt không mã máy` : '';
      busy.addJob({ bn: j.bn, p: res.p, may: res.may, bd: res.bd, kt: res.kt }, r, mays);
    }
    // ---- Dịch vụ làm theo MẺ (sắc thuốc): người trực; máy rảnh thì sắc các thang đã sẵn sàng (tối đa r.me BN/mẻ) ----
    for (const list of Object.values(batches)) {
      const r = list[0].rule;
      const g = groupOf(r.group);
      const active = (g ? g.staff : []).filter(id => !off.has(id) && isActive(id));
      // người trực chọn ở ô "người trực" (không phụ thuộc tick vắng mặt ở nhóm khác)
      const pid = truc || active[0];
      if (!pid) { list.forEach(x => { x.err = `Chưa chọn người trực nhóm "${g ? g.ten : r.group}"`; }); continue; }
      const cand = mays.filter(m => (r.may || []).includes(m.type));
      const fav = (cfg.mayCuaNguoi[pid] || {});
      const may = cand.find(m => r.may.some(tp => fav[tp] === m.id)) || cand[0] || null;
      // ngoài giờ: không chặn bởi giờ hành chính, chỉ cần sau giờ chỉ định
      const ready = x => Math.max(Math.floor((x.j.cd ?? -1e9) + 1e-9) + Math.max(1, +cfg.sauChiDinh || 1), r.ngoaiGio ? (toMin(r.tu) ?? 0) : toMin(r.tu || cfg.sang[0]));
      const pend = list.slice().sort((a, b) => ready(a) - ready(b));
      const cap = may ? may.cap : r.me;
      // chỗ trống trên máy trong [s, s+dur) (ca sắc đã chốt trước đó cũng chiếm máy)
      const roomAt = s => Math.min(r.me, cap - (may ? (busy.m.get(may.code) || []).filter(([a, b]) => s < b && a < s + r.dur).length : 0));
      // ---- MẺ CỐ ĐỊNH: giờ các mẻ cài sẵn (VD 07:52, 09:53...). Ca vào mẻ sớm nhất bắt đầu sau giờ y lệnh >= r.meCach phút,
      // mỗi mẻ tối đa r.me ca (tính cả ca đã chốt), đầy thì sang mẻ sau. Đủ hay chưa đủ ca, mẻ vẫn chạy đúng khung giờ.
      const slots = meSlots(r);
      if (slots.length) {
        const cach = Math.max(1, +r.meCach || 4);
        const used = new Map();
        for (const s of slots) used.set(s, day.done.filter(d => d.bd != null && Math.floor(d.bd) === s && ruleOf(d.ten) === r).length);
        for (const x of pend) {
          const cd = Math.floor((x.j.cd ?? -1e9) + 1e-9);
          const s = slots.find(s => s >= cd + cach && used.get(s) < r.me && (!may || roomAt(s) > 0) && !busy.hitMark(x.j.bn.MABENHNHAN, s, s + r.dur));
          if (s == null) {
            x.err = slots.some(s => s >= cd + cach) ? `Các mẻ sau giờ y lệnh ${hm(cd)} đã đủ ${r.me} ca` : `Y lệnh ${hm(cd)} sau mẻ cuối (${hm(slots[slots.length - 1])}) - thêm mẻ ở ⚙ Cấu hình`;
            continue;
          }
          used.set(s, used.get(s) + 1);
          Object.assign(x, { p: pid, may: may ? may.id : '0', bd: s, kt: s + r.dur, warn: may || !(r.may || []).length ? '' : `Không có máy loại ${r.may.join('/')} -> để trống` });
          busy.addJob({ bn: x.j.bn, p: pid, may: x.may, bd: s, kt: s + r.dur }, r, mays);
        }
        continue;
      }
      // Giả lập: các mẻ nối tiếp từ giờ s trong 1 buổi (đến end); mẻ nào cũng lấy các thang đã sẵn sàng
      const simulate = (s, end, rest) => {
        const left = rest.slice(), plan = [];
        while (left.length && s + r.dur <= end) {
          const room = roomAt(s);
          // BN có dịch vụ khác BĐ/KT đúng phút đầu/cuối mẻ -> để mẻ sau (R-DUP-DVKT-001)
          const mem = room > 0 ? left.filter(x => ready(x) <= s && !busy.hitMark(x.j.bn.MABENHNHAN, s, s + r.dur)).slice(0, room) : [];
          if (mem.length) { plan.push([s, mem]); mem.forEach(x => left.splice(left.indexOf(x), 1)); s += r.dur + (r.nghi || 0); }
          else { const nx = left.find(x => ready(x) > s); if (room > 0 && nx) s = ready(nx); else s += 5; }
        }
        return plan;
      };
      // Mỗi buổi: thử các giờ bắt đầu mẻ đầu (giờ đầu buổi, giờ từng thang sẵn sàng),
      // chọn giờ sắc được NHIỀU thang nhất trong buổi (bằng nhau -> sớm hơn). Tránh mẻ đầu chỉ 1-2 thang.
      const wins = r.ngoaiGio ? [[0, 1439]] : [[toMin(cfg.sang[0]), toMin(cfg.sang[1])], [toMin(cfg.chieu[0]), toMin(cfg.chieu[1])]];
      for (const [a, b] of wins) {
        if (!pend.length) break;
        const tries = [...new Set([a, ...pend.map(ready)])].filter(s => s >= a && s + r.dur <= b).sort((x, y) => x - y);
        let best = null;
        for (const s of tries) {
          const pl = simulate(s, b, pend);
          const n = pl.reduce((k, [, m]) => k + m.length, 0);
          // nhiều thang nhất; bằng nhau -> ít mẻ hơn (mẻ đầy); bằng nữa -> sớm hơn
          if (!best || n > best.n || (n === best.n && pl.length < best.pl.length)) best = { n, pl };
        }
        if (!best) continue;
        for (const [s, mem] of best.pl) mem.forEach(x => {
          Object.assign(x, { p: pid, may: may ? may.id : '0', bd: s, kt: s + r.dur, warn: may || !(r.may || []).length ? '' : `Không có máy loại ${r.may.join('/')} -> để trống` });
          pend.splice(pend.indexOf(x), 1);
          busy.addJob({ bn: x.j.bn, p: pid, may: x.may, bd: s, kt: s + r.dur }, r, mays);
        });
      }
      pend.forEach(x => { x.err = 'Hết giờ hoạt động - không còn mẻ nào trong ngày'; });
    }
    return out;
  }

  // ---- Kiểm tra (dùng cho bảng xếp lịch đã sửa tay và cho các ca đã chốt) ----
  const inHours = (s, e) => [[cfg.sang[0], cfg.sang[1]], [cfg.chieu[0], cfg.chieu[1]]].some(([a, b]) => s >= toMin(a) && e <= toMin(b));
  function validate(rows, day) {
    const mays = mayList();
    const all = [...day.done.map(j => ({ j, p: j.p, may: j.may, bd: j.bd, kt: j.kt, rule: ruleOf(j.ten), old: true })), ...rows.filter(x => x.bd != null)];
    const issues = new Map(); // row -> [msg]
    const add = (x, m) => { if (!issues.has(x)) issues.set(x, []); issues.get(x).push(m); };
    for (const x of all) {
      const r = x.rule;
      if (x.bd == null || x.kt == null) { add(x, 'thiếu giờ BĐ/KT'); continue; }
      if (x.j.cd != null && x.bd <= x.j.cd) add(x, 'BĐ không sau giờ chỉ định');
      if (x.kt <= x.bd) add(x, 'KT phải sau BĐ');
      if (r && x.kt - x.bd < r.dur) add(x, `chỉ ${x.kt - x.bd}p < ${r.dur}p`);
      if (r && !r.ngoaiGio && !inHours(x.bd, x.kt)) add(x, 'ngoài giờ hành chính');
      if (x.p && !(r && r.chung)) {
        const hit = ((day.yl && day.yl.get(String(x.p))) || []).filter(y => y.bn !== String(x.j.bn.STT_BENHAN) && y.m > x.bd && y.m < x.kt);
        if (hit.length) add(x, `${shortName(x.p)} ra y lệnh ${hit.length} lần lúc ${[...new Set(hit.map(y => Math.floor(y.m)))].sort((a, b) => a - b).map(hm).join(', ')} (vd: ${hit[0].what.trim()}) trong lúc làm - CHECKXML PT-004`);
      }
      const tg = toMin((cfg.tuGio || {})[x.p]);
      if (!x.old && tg != null && x.bd < tg && !(r && r.chung)) add(x, `${shortName(x.p)} làm thủ thuật từ ${hm(tg)}`);
      if (r && r.may && r.may.length && !r.mayTuyChon && (!x.may || x.may === '0') && mays.some(m => r.may.includes(m.type))) add(x, 'thiếu mã máy');
      if (!x.p) add(x, 'chưa có người làm');
    }
    for (let i = 0; i < all.length; i++) for (let k = i + 1; k < all.length; k++) {
      const a = all[i], b = all[k];
      if (a.bd == null || b.bd == null || a.kt == null || b.kt == null) continue;
      // cùng BN: mốc BĐ/KT không được trùng phút (kể cả sắc thuốc) - CHECKXML R-DUP-DVKT-001
      if (a.j.bn.MABENHNHAN === b.j.bn.MABENHNHAN) {
        const ma = [a.bd, a.kt].map(Math.floor), mb = [b.bd, b.kt].map(Math.floor);
        const same = ma.filter(m => mb.includes(m));
        if (same.length) {
          const t = [...new Set(same)].map(hm).join(', ');
          add(a, `BN trùng phút ${t} với ${b.j.ten} - CHECKXML R-DUP-DVKT-001`); add(b, `BN trùng phút ${t} với ${a.j.ten} - CHECKXML R-DUP-DVKT-001`);
        }
      }
      // Cùng 1 máy (1 BN/lúc): ca sau phải bắt đầu SAU phút kết thúc ca trước (KT 10:21 -> BĐ từ 10:22)
      {
        const ma = mays.find(m => m.id === a.may), mb = mays.find(m => m.id === b.may);
        const [as, ae, bs, be] = [a.bd, a.kt, b.bd, b.kt].map(Math.floor);
        if (ma && mb && ma.code === mb.code && ma.cap <= 1 && as <= be && bs <= ae) {
          const cham = !(a.bd < b.kt && b.bd < a.kt); // chỉ chạm phút (KT ca này = BĐ ca kia)
          add(a, `máy ${ma.ten} ${cham ? 'nối liền phút ' + hm(as === be ? as : ae) : 'trùng giờ'} với ${b.j.bn.TENBENHNHAN}`);
          add(b, `máy ${mb.ten} ${cham ? 'nối liền phút ' + hm(as === be ? as : ae) : 'trùng giờ'} với ${a.j.bn.TENBENHNHAN}`);
        }
      }
      if (!(a.bd < b.kt && b.bd < a.kt)) continue;
      const sh = (a.rule && a.rule.chung) || (b.rule && b.rule.chung);
      if (a.p && a.p === b.p && !sh) { add(a, `${shortName(a.p)} trùng giờ với ${b.j.bn.TENBENHNHAN}`); add(b, `${shortName(b.p)} trùng giờ với ${a.j.bn.TENBENHNHAN}`); }
      if (!sh && a.j.bn.MABENHNHAN === b.j.bn.MABENHNHAN) { add(a, `BN trùng giờ với ${b.j.ten}`); add(b, `BN trùng giờ với ${a.j.ten}`); }
    }
    return issues;
  }

  // ---- Học từ lịch sử: ai làm nhóm dịch vụ nào, dùng máy nào ----
  async function learn(khoaRe, log) {
    const mays = mayList();
    const cnt = {}, mc = {};
    let days = 0;
    for (let back = 1; back <= 10 && days < 3; back++) {
      if (stop) throw new Error('Đã dừng');
      const d = new Date(); d.setDate(d.getDate() - back);
      const iso = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      const day = await loadDay(iso, khoaRe, (a, b) => log(`  ${isoToDmy(iso)}: ${a}/${b} BN`, true));
      if (day.done.length < 10) continue;
      days++;
      log(`  ${isoToDmy(iso)}: ${day.done.length} ca đã chốt`);
      for (const j of day.done) {
        const r = ruleOf(j.ten);
        if (!r || !j.p) continue;
        const k = `${r.group}|${j.p}`;
        cnt[k] = (cnt[k] || 0) + 1;
        const m = mays.find(x => x.id === j.may);
        if (m) { const mk = `${j.p}|${m.type}`; (mc[mk] = mc[mk] || {})[m.id] = (mc[mk][m.id] || 0) + 1; }
      }
    }
    if (!days) throw new Error('Không tìm thấy ngày nào có dữ liệu đã chốt trong 10 ngày qua');
    for (const g of cfg.groups) {
      const add = Object.keys(cnt).filter(k => k.startsWith(g.id + '|') && cnt[k] >= 2).map(k => k.split('|')[1]);
      g.staff = Array.from(new Set([...g.staff, ...add]));
    }
    for (const [k, v] of Object.entries(mc)) {
      const [pid, type] = k.split('|');
      const top = Object.entries(v).sort((a, b) => b[1] - a[1])[0][0];
      (cfg.mayCuaNguoi[pid] = cfg.mayCuaNguoi[pid] || {})[type] = top;
    }
    saveCfg();
    return days;
  }

  // ---- Hộp thông báo HIS ----
  function popup() {
    const c = $id('popup_container');
    if (!shown(c)) return null;
    return { text: ($id('popup_message')?.textContent || c.textContent || '').replace(/\s+/g, ' ').trim(), ok: $id('popup_ok'), cancel: $id('popup_cancel') };
  }
  async function closePopup() {
    const p = popup();
    if (!p) return '';
    (p.ok || p.cancel)?.click();
    await waitFor(() => !popup(), 3000, 100);
    return p.text;
  }
  // Đợi các thông báo sau khi bấm; trả về danh sách text (dừng khi gặp text khớp okRe hoặc hết giờ)
  async function collectPopups(okRe, timeout) {
    const msgs = [];
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      const p = popup();
      if (p) { msgs.push(p.text); await closePopup(); if (okRe.test(p.text)) break; continue; }
      await sleep(150);
    }
    return msgs;
  }

  // ---- Thao tác trên trang ----
  const cell = (tr, grid, col) => (tr.querySelector(`td[aria-describedby="${grid}_${col}"]`)?.textContent || '').trim();
  const gridRows = grid => Array.from(document.querySelectorAll(`#${grid} tr.jqgrow`));
  const clickRow = tr => { const td = tr.querySelector('td:not([aria-describedby$="_cb"])') || tr.cells[0]; td.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); td.click(); };
  const setVal = (id, v) => { const e = $id(id); if (!e) return; e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); };
  const gridLoading = grid => shown($id(`load_${grid}`));

  async function ensureList(dmy, da = false) {
    if (($id('ngaythuchien')?.value || '') !== dmy || !!$id('daxetnghiem')?.checked !== da) {
      setVal('ngaythuchien', dmy);
      if (!!$id('daxetnghiem')?.checked !== da) $id('daxetnghiem').click();
      await sleep(300);
      $id('lammoi')?.click();
      await sleep(600);
      await waitFor(() => !gridLoading('list_benhnhan'), 15000);
    }
  }
  async function openBn(j, dmy) {
    const find = () => gridRows('list_benhnhan').find(tr => cell(tr, 'list_benhnhan', 'SO_PHIEU') === j.bn.SO_PHIEU);
    await ensureList(dmy);
    let tr = find();
    if (!tr) { $id('lammoi')?.click(); await sleep(600); await waitFor(() => !gridLoading('list_benhnhan') && find(), 15000); tr = find(); }
    if (!tr) throw new Error('Không thấy BN trong DS "chưa thực hiện" của ngày (đã chốt rồi?)');
    // luôn chọn lại BN (sau khi Lưu HIS tải lại DS, lưới dịch vụ có thể đã cũ)
    setVal('sophieu', '');
    clickRow(tr);
    if (!await waitFor(() => ($id('sophieu')?.value || '') === j.bn.SO_PHIEU, 8000)) throw new Error('Không chọn được BN');
    await sleep(400);
    await waitFor(() => !gridLoading('list_xn_bhyt'), 10000);
    const sv = await waitFor(() => gridRows('list_xn_bhyt').find(t => cell(t, 'list_xn_bhyt', 'MA_DV') === j.madv), 8000);
    if (!sv) throw new Error('Không thấy dịch vụ trong lưới');
    return sv;
  }

  // ---- Mẫu "Trình tự thủ thuật phẫu thuật" theo từng dịch vụ (học từ các ca đã chốt) ----
  // Lưu trên máy: { MA_DV: { ten, html, n (số ca dùng đúng mẫu này), total (số ca đã chốt), empty, tu, den } }
  const MAU_KEY = 'chotTtptMau';
  let mauCache = {};
  const loadMau = () => new Promise(res => { try { chrome.storage.local.get(MAU_KEY, r => { mauCache = (r && r[MAU_KEY]) || {}; res(mauCache); }); } catch (_) { res(mauCache); } });
  const saveMau = () => { try { chrome.storage.local.set({ [MAU_KEY]: mauCache }); } catch (_) {} };
  try { chrome.storage.onChanged.addListener((ch, area) => { if (area === 'local' && ch[MAU_KEY]) mauCache = ch[MAU_KEY].newValue || {}; }); } catch (_) {}
  loadMau();
  // Xem mẫu trong bảng: bỏ script / thuộc tính sự kiện / javascript: (chỉ để hiển thị; khi điền vẫn dùng nguyên mẫu)
  const safeHtml = h => String(h || '').replace(/<\s*(script|iframe|object|embed|style)[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/<\s*(script|iframe|object|embed)[^>]*>/gi, '').replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '').replace(/javascript:/gi, '');
  const plainLen = h => String(h || '').replace(/<[^>]*>|&nbsp;|\s/g, '').length;
  // Đọc các ca ĐÃ chốt từ ngày `tu` đến `den` (cả viện), mỗi dịch vụ lấy nội dung trình tự dùng NHIỀU NHẤT (giữ nguyên định dạng)
  async function learnMau(tu, den, log, prog) {
    const by = {};
    const days = [];
    for (let d = new Date(tu + 'T00:00:00'); d <= new Date(den + 'T00:00:00'); d.setDate(d.getDate() + 1))
      days.push(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`);
    let n = 0;
    for (let di = 0; di < days.length; di++) {
      if (stop) break;
      const iso = days[di];
      const bns = await dsBenhNhan(iso, '1').catch(() => []);
      const seen = new Set();
      await pool(bns.map(r => async () => {
        const svs = await dsDichVu(r, 1).catch(() => []);
        for (const s of svs) {
          const key = `${r.SO_PHIEU}|${s.MA_DV}`;
          if (seen.has(key)) continue; seen.add(key);
          const kq = await ketQua(r, s.MA_DV).catch(() => null);
          if (!kq || !kq.GIOPTTT_KT1) continue;
          n++;
          const md = String(s.MA_DV);
          const o = by[md] = by[md] || { ten: s.TEN_DV || s.TEN_DV_HT || '', total: 0, empty: 0, txt: {} };
          o.total++;
          const t = String(kq.TRINHTU_TT_PT || '').trim();
          if (!plainLen(t)) { o.empty++; continue; }
          o.txt[t] = (o.txt[t] || 0) + 1;
        }
      }), 6);
      prog && prog(di + 1, days.length, n);
    }
    let k = 0;
    for (const [md, o] of Object.entries(by)) {
      const top = Object.entries(o.txt).sort((a, b) => b[1] - a[1])[0];
      if (!top) continue;
      mauCache[md] = { ten: o.ten, html: top[0], n: top[1], total: o.total, empty: o.empty, kieu: Object.keys(o.txt).length, tu, den };
      k++;
    }
    saveMau();
    return { n, k, by };
  }
  // Cầu nối sang chotttpt_main.js (MAIN world) để đọc/ghi CKEditor "trinhtupttt"
  let mainSeq = 0;
  const mainCall = (cmd, extra = {}, timeout = 5000) => new Promise((res, rej) => {
    const id = `ct${++mainSeq}_${Date.now()}`;
    const on = e => {
      if (e.source !== window || !e.data || e.data.__chotTtptRe !== id) return;
      window.removeEventListener('message', on); clearTimeout(t); res(e.data);
    };
    // Đếm giờ theo nhịp 250ms, KHÔNG tính khoảng trang bị HIS khóa (nhịp trễ > 1 giây): trước đây trang đứng 19 giây
    // -> hết 5 giây ngay khi trang chạy lại, báo "Không gọi được ô soạn thảo" dù câu trả lời (đã điền) đến cùng lúc.
    let waited = 0, last = Date.now(), t = 0;
    const tick = () => {
      const now = Date.now(), gap = now - last; last = now;
      if (gap < 1000) waited += gap;
      if (waited >= timeout) { window.removeEventListener('message', on); rej(new Error('Không gọi được ô soạn thảo trình tự (tải lại trang)')); return; }
      t = setTimeout(tick, 250);
    };
    t = setTimeout(tick, 250);
    window.addEventListener('message', on);
    window.postMessage(Object.assign({ __chotTtpt: cmd, id }, extra), '*');
  });

  async function chotOne(x, dmy, log) {
    const j = x.j;
    B('chọn BN / dịch vụ');
    let sv = await openBn(j, dmy);
    clickRow(sv);
    if (!await waitFor(() => ($id('madv')?.value || '') === j.madv, 5000)) throw new Error('Không chọn được dịch vụ');
    // 1. Máy
    if (x.may && x.may !== '0' && cell(sv, 'list_xn_bhyt', 'STT_MAMAY') !== x.may) {
      setVal('sttMayTTPT', x.may);
      $id('luuMayTTPT').click();
      const m = await collectPopups(/thành công/i, 6000);
      if (!m.some(t => /thành công/i.test(t))) throw new Error(`Lưu máy: ${m.join(' | ') || 'không thấy phản hồi'}`);
      sv = await openBn(j, dmy);
    }
    // 2. Kết quả
    B('mở hộp kết quả');
    const dlg = $id('dialog_capnhatketquattpt');
    sv.querySelector('td:not([aria-describedby$="_cb"])').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    if (!await waitFor(() => shown(dlg) && ($id('ngaychidinh_ct')?.value || ''), 8000)) throw new Error('Không mở được hộp kết quả');
    await waitFor(() => ($id('phuongphappttt')?.value || '').trim(), 3000);
    // chờ HIS nạp xong kết quả cũ (ô tên thủ thuật viên được điền) rồi mới điền đè
    await waitFor(() => ($id('bacsipttt')?.value || '').trim(), 3000);
    await sleep(500);
    const nth = ($id('nguoithuchien')?.value || '').trim();
    if (nth && nth !== '0') { $id('bt_ttpt_dong')?.click(); throw new Error('Dịch vụ đã có kết quả của người khác'); }
    setVal('ngaypttt', dmy); setVal('giopttt', `${hm(x.bd)}:00`);
    setVal('thoigiankt', dmy); setVal('giokt', `${hm(x.kt)}:00`);
    setVal('ma_bacsipttt', x.p); setVal('bacsipttt', staffName(x.p));
    datDc(x);
    // Trình tự thủ thuật: dịch vụ CHƯA lưu trình tự trên HIS + có mẫu -> điền nguyên mẫu.
    // Không dựa vào ô soạn thảo lúc mở hộp: HIS có thể còn để nội dung của dịch vụ vừa chốt trước / nạp chậm rồi ghi đè.
    let filled = false;
    let mau = cfg.dienTrinhTu !== false && mauCache[j.madv];
    const okMau = h => plainLen(h) >= Math.max(1, Math.floor(plainLen(mau.html) * 0.8));
    const kq0 = await ketQua(j.bn, j.madv).catch(() => null);
    if ((mau && mau.html) || (kq0 && plainLen(kq0.TRINHTU_TT_PT))) {
      try {
        if (kq0 && plainLen(kq0.TRINHTU_TT_PT)) {
          // Giữ trình tự đang có - nhưng phải chắc ô soạn thảo đang chứa nó, trống thì Lưu sẽ xóa mất
          const cu = String(kq0.TRINHTU_TT_PT);
          const okCu = h => plainLen(h) >= Math.max(1, Math.floor(plainLen(cu) * 0.8));
          let co = false;
          for (let k = 0; k < 6 && !(co = okCu((await mainCall('getTrinhTu')).html)); k++) await sleep(500);
          for (let k = 0; k < 3 && !co; k++) { await mainCall('setTrinhTu', { html: cu }); await sleep(600); co = okCu((await mainCall('getTrinhTu')).html); }
          if (co) { filled = true; mau = { html: cu }; log('  ℹ Dịch vụ đã có trình tự trên HIS - giữ nguyên'); }
          else log('  ⚠ Ô trình tự trống, không nạp lại được trình tự cũ - kiểm tra tay');
        } else {
          for (let k = 0; k < 3 && !filled; k++) {
            const r = await mainCall('setTrinhTu', { html: mau.html });
            if (!r.ok) { log(`  ⚠ Không điền được trình tự: ${r.err || '?'}`); break; }
            await sleep(700);
            filled = okMau((await mainCall('getTrinhTu')).html);
          }
          if (!filled) log('  ⚠ Điền trình tự nhưng ô soạn thảo không giữ nội dung - kiểm tra tay');
        }
      } catch (e) { log(`  ⚠ Không điền được trình tự: ${e.message}`); }
    } else if (cfg.dienTrinhTu !== false) log('  ℹ Chưa có mẫu trình tự cho dịch vụ này (Cấu hình -> Học mẫu)');
    await sleep(200);
    // ngay trước khi Lưu: HIS nạp chậm có thể đã xóa ô -> điền lại
    if (filled) {
      try { if (!okMau((await mainCall('getTrinhTu')).html)) { await mainCall('setTrinhTu', { html: mau.html }); await sleep(500); } } catch (_) {}
    }
    // HIS nạp kết quả (pttt_select_ketqua) chạy nền, về chậm thì ghi đè ô TÊN thủ thuật viên bằng user đăng nhập (mã giữ nguyên)
    // -> điền lại mã + tên ngay trước khi Lưu
    const tenTtv = staffName(x.p);
    if (($id('bacsipttt')?.value || '') !== tenTtv || ($id('ma_bacsipttt')?.value || '') !== x.p) {
      setVal('ma_bacsipttt', x.p); setVal('bacsipttt', tenTtv); await sleep(200);
    }
    if (datDc(x)) await sleep(200);
    await datLaiGio(x, dmy);
    B('Lưu kết quả');
    $id('luu_tt').click();
    const msgs = await collectPopups(/cập nhật thành công/i, 10000);
    await sleep(300);
    if (shown(dlg)) $id('bt_ttpt_dong')?.click();
    await waitFor(() => !shown(dlg), 3000);
    if (!msgs.some(t => /cập nhật thành công/i.test(t))) throw new Error(msgs.join(' | ') || 'HIS không báo lưu thành công');
    B('kiểm tra lại kết quả');
    // 3. Kiểm tra lại trên HIS; sai thì mở lại, sửa đúng, Lưu lại (tối đa 2 lần)
    const want = { tenTtv, mau: filled ? mau.html : '', dc: x.dc || '' };
    // Phòng hờ: tên lưu chưa đúng -> mở lại và Lưu lần 2
    // (nguyên nhân chính đổi tên là nút "Lưu thông tin" phiếu - xử lý trong luuNgayThPhieu)
    {
      const k1 = await ketQua(j.bn, j.madv).catch(() => null);
      const ten1 = k1 ? String(k1.BACSI_PTTT || '').split(':')[0].trim() : '';
      if (ten1 !== tenTtv) {
        log(`  🔧 Lần lưu đầu HIS ghi tên "${ten1 || '?'}" -> mở lại, lưu lần 2 với tên "${tenTtv}"`);
        try { await suaKq(x, dmy, want, log); } catch (e) { log(`  ⚠ Lưu lần 2 lỗi: ${e.message}`); }
      }
    }
    for (let lan = 1; ; lan++) {
      const sai = await kiemTraKq(x, want, dmy);
      if (!sai.length) { log(lan === 1 ? '  ✔ Kiểm tra lại: đúng giờ, người làm, máy' + (want.mau ? ', trình tự' : '') : `  ✔ Đã sửa xong (lần ${lan - 1}), kiểm tra lại đúng`); break; }
      if (lan > 2) { log(`  ⚠ Sửa 2 lần vẫn sai: ${sai.join('; ')} - kiểm tra tay`); break; }
      log(`  🔧 Kiểm tra lại thấy sai: ${sai.join('; ')} -> sửa lần ${lan}`);
      try { await suaKq(x, dmy, want, log); } catch (e) { log(`  ⚠ Sửa lần ${lan} lỗi: ${e.message}`); }
    }
    return msgs.filter(t => !/cập nhật thành công/i.test(t));
  }

  // HIS mở hộp kết quả chậm (máy bận) có thể đặt lại ngày/giờ BĐ = giờ hiện tại SAU khi đã điền
  // -> ngay trước khi Lưu: ô ngày/giờ khác lịch thì điền lại
  // DC vòng ngoài (dịch vụ có rule.dcNgoai, VD cấy chỉ): điền mã + tên; trả true nếu vừa điền lại
  function datDc(x) {
    if (!x.dc) return false;
    const ten = staffName(x.dc);
    if (($id('ma_dcvongngoai')?.value || '') === String(x.dc) && ($id('dcvongngoai')?.value || '') === ten) return false;
    setVal('ma_dcvongngoai', String(x.dc)); setVal('dcvongngoai', ten);
    return true;
  }

  async function datLaiGio(x, dmy) {
    const want = { ngaypttt: dmy, giopttt: `${hm(x.bd)}:00`, thoigiankt: dmy, giokt: `${hm(x.kt)}:00` };
    let doi = false;
    for (const [id, v] of Object.entries(want)) if (($id(id)?.value || '') !== v) { setVal(id, v); doi = true; }
    if (doi) await sleep(300);
  }

  // Đọc kết quả đã lưu trên HIS, trả danh sách chỗ sai so với lịch
  async function kiemTraKq(x, want, dmy) {
    const j = x.j;
    const kq = await ketQua(j.bn, j.madv).catch(() => null);
    if (!kq) return ['không đọc được kết quả'];
    const sai = [];
    if (dmy && (kq.NGAYPTTT_1 !== dmy || kq.NGAYPTTT_KT1 !== dmy))
      sai.push(`ngày ${kq.NGAYPTTT_1 || '?'} - ${kq.NGAYPTTT_KT1 || '?'} (đúng: ${dmy})`);
    if (!kq.GIOPTTT_1 || kq.GIOPTTT_1.slice(0, 5) !== hm(x.bd) || !kq.GIOPTTT_KT1 || kq.GIOPTTT_KT1.slice(0, 5) !== hm(x.kt))
      sai.push(`giờ ${kq.GIOPTTT_1 || '?'}-${kq.GIOPTTT_KT1 || '?'} (đúng: ${hm(x.bd)}-${hm(x.kt)})`);
    const tenLuu = String(kq.BACSI_PTTT || '').split(':')[0].trim();
    if (String(kq.MA_BS_PTTP || '') !== x.p) sai.push(`mã người làm ${kq.MA_BS_PTTP || '?'} (đúng: ${x.p})`);
    if (tenLuu !== want.tenTtv) sai.push(`tên người làm "${tenLuu}" (đúng: "${want.tenTtv}")`);
    if (want.mau && !plainLen(kq.TRINHTU_TT_PT)) sai.push('trình tự trống');
    if (x.dc && String(kq.MA_BS_DC_VONGNGOAI || '') !== String(x.dc)) sai.push(`DC vòng ngoài ${kq.MA_BS_DC_VONGNGOAI || 'trống'} (đúng: ${shortName(x.dc)})`);
    if (x.may && x.may !== '0') {
      const svs = await dsDichVu(j.bn, 0).catch(() => []).then(a => a.length ? a : dsDichVu(j.bn, 1).catch(() => []));
      const d = svs.find(s => String(s.MA_DV) === j.madv);
      const m = String((d && d.STT_MAMAY) || kq.STT_MAMAY || '');
      if (m && m !== x.may) sai.push(`máy ${m} (đúng: ${x.may})`);
    }
    return sai;
  }

  // Chọn đúng phiếu + dịch vụ ở DS chưa/đã thực hiện (phiếu chốt hết thì HIS chuyển sang "đã thực hiện")
  // daFirst: phiếu đã chốt hết (vừa "Lưu thông tin") -> nằm ở DS "đã thực hiện", tìm ở đó trước cho nhanh
  async function chonDv(j, dmy, daFirst = false) {
    const svRow = () => gridRows('list_xn_bhyt').find(t => cell(t, 'list_xn_bhyt', 'MA_DV') === j.madv);
    // Nhanh: phiếu đang được chọn sẵn trên trang (VD ngay sau "Lưu thông tin") -> chọn dịch vụ luôn, không tải lại DS
    if (($id('sophieu')?.value || '') === j.bn.SO_PHIEU && !gridLoading('list_xn_bhyt') && svRow()) {
      const sv = svRow();
      clickRow(sv);
      if (await waitFor(() => ($id('madv')?.value || '') === j.madv, 3000)) return sv;
    }
    const find = () => gridRows('list_benhnhan').find(tr => cell(tr, 'list_benhnhan', 'SO_PHIEU') === j.bn.SO_PHIEU);
    let tr = null;
    const order = daFirst ? [true, false] : [false, true];
    for (const [k, da] of order.entries()) {
      await ensureList(dmy, da);
      tr = find();
      // DS ưu tiên chưa thấy -> làm mới chờ ngắn rồi sang DS kia; DS cuối -> chờ lâu hơn
      if (!tr) { $id('lammoi')?.click(); await sleep(600); await waitFor(() => !gridLoading('list_benhnhan') && find(), k ? 8000 : 3000); tr = find(); }
      if (tr) break;
    }
    if (!tr) throw new Error('Không thấy phiếu trong danh sách');
    setVal('sophieu', '');
    clickRow(tr);
    if (!await waitFor(() => ($id('sophieu')?.value || '') === j.bn.SO_PHIEU, 8000)) throw new Error('Không chọn được phiếu');
    await sleep(400);
    await waitFor(() => !gridLoading('list_xn_bhyt'), 10000);
    const sv = await waitFor(() => gridRows('list_xn_bhyt').find(t => cell(t, 'list_xn_bhyt', 'MA_DV') === j.madv), 8000);
    if (!sv) throw new Error('Không thấy dịch vụ trong lưới');
    clickRow(sv);
    if (!await waitFor(() => ($id('madv')?.value || '') === j.madv, 5000)) throw new Error('Không chọn được dịch vụ');
    return sv;
  }

  // Mở lại kết quả, điền lại giờ / người làm / máy / trình tự theo lịch rồi Lưu
  async function suaKq(x, dmy, want, log) {
    const j = x.j;
    // Trình tự phải GIỮ khi lưu lại: lấy từ kết quả đang lưu trên HIS, không có thì dùng mẫu
    const kq0 = await ketQua(j.bn, j.madv).catch(() => null);
    const trinh = plainLen(kq0 && kq0.TRINHTU_TT_PT) ? String(kq0.TRINHTU_TT_PT)
      : (want.mau || (cfg.dienTrinhTu !== false && mauCache[j.madv] && mauCache[j.madv].html) || '');
    let sv = await chonDv(j, dmy, !!want.daFirst);
    if (x.may && x.may !== '0' && cell(sv, 'list_xn_bhyt', 'STT_MAMAY') !== x.may) {
      setVal('sttMayTTPT', x.may);
      $id('luuMayTTPT').click();
      const m = await collectPopups(/thành công/i, 6000);
      if (!m.some(t => /thành công/i.test(t))) log(`    ⚠ Lưu máy: ${m.join(' | ') || 'không thấy phản hồi'}`);
      sv = await chonDv(j, dmy, !!want.daFirst);
    }
    const dlg = $id('dialog_capnhatketquattpt');
    sv.querySelector('td:not([aria-describedby$="_cb"])').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    if (!await waitFor(() => shown(dlg) && ($id('ngaychidinh_ct')?.value || ''), 8000)) throw new Error('Không mở được hộp kết quả');
    await waitFor(() => ($id('phuongphappttt')?.value || '').trim(), 3000);
    await waitFor(() => ($id('bacsipttt')?.value || '').trim(), 3000);
    await sleep(800);
    setVal('ngaypttt', dmy); setVal('giopttt', `${hm(x.bd)}:00`);
    setVal('thoigiankt', dmy); setVal('giokt', `${hm(x.kt)}:00`);
    if (trinh) {
      // HIS nạp trình tự cũ vào ô soạn thảo chậm -> chờ; vẫn trống thì tự điền lại (nếu không, Lưu sẽ XÓA trình tự)
      const coTT = async () => { try { return plainLen((await mainCall('getTrinhTu')).html) > 0; } catch (_) { return false; } };
      let co = false;
      // HIS chưa lưu trình tự: ô soạn thảo có thể còn nội dung dịch vụ khác -> điền mẫu luôn
      if (!plainLen(kq0 && kq0.TRINHTU_TT_PT)) { try { await mainCall('setTrinhTu', { html: trinh }); } catch (_) {} await sleep(600); }
      for (let k = 0; k < 6 && !(co = await coTT()); k++) await sleep(500);
      for (let k = 0; k < 3 && !co; k++) {
        try { await mainCall('setTrinhTu', { html: trinh }); } catch (_) {}
        await sleep(600);
        co = await coTT();
      }
      if (!co) { $id('bt_ttpt_dong')?.click(); throw new Error('Ô trình tự trống, không điền lại được - không Lưu để khỏi mất trình tự'); }
    }
    setVal('ma_bacsipttt', x.p); setVal('bacsipttt', want.tenTtv);
    datDc(x);
    await sleep(300);
    await datLaiGio(x, dmy);
    $id('luu_tt').click();
    const msgs = await collectPopups(/cập nhật thành công/i, 10000);
    await sleep(300);
    if (shown(dlg)) $id('bt_ttpt_dong')?.click();
    await waitFor(() => !shown(dlg), 3000);
    if (!msgs.some(t => /cập nhật thành công/i.test(t))) throw new Error(msgs.join(' | ') || 'HIS không báo lưu thành công');
  }

  // Cột "Kết quả" của dịch vụ (lưới Yêu cầu dịch vụ) = "Đã thực hiện" - giống người dùng gõ vào ô rồi Enter:
  // HIS gửi ttpt_update_ketqua_chitiet (afterSaveCell). Ô đã có chữ thì giữ nguyên.
  const KQ_TEXT = 'Đã thực hiện';
  async function ghiDaThucHien(j, log) {
    const r = j.bn;
    const find = async () => {
      for (const da of [1, 0]) {
        const d = (await dsDichVu(r, da).catch(() => [])).find(s => String(s.MA_DV) === j.madv);
        if (d) return d;
      }
      return null;
    };
    const d0 = await find();
    const cu = String((d0 && d0.KET_QUA) || '').trim();
    // đã có (VD "Đã thực hiện" hoặc người dùng tự ghi) -> giữ; riêng "Đã+thực hiện" (lỗi mã hóa bản 2.4.51) thì ghi lại
    if (cu && cu.replace(/\+/g, ' ') !== KQ_TEXT) return;
    if (cu === KQ_TEXT) return;
    const body = new URLSearchParams({ url: ca([r.SO_PHIEU, j.madv, KQ_TEXT, DVTT, r.NOITRU, r.MA_KHAM_BENH, r.STT_BENHAN, r.STT_DOTDIEUTRI, r.STT_DIEUTRI, '0']) });
    const ac = new AbortController(); const t = setTimeout(() => ac.abort(), 20000);
    try {
      const res = await fetch('ttpt_update_ketqua_chitiet', { method: 'POST', credentials: 'include', body, signal: ac.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
    } catch (e) { log(`  ⚠ Chưa ghi được "${KQ_TEXT}" vào cột Kết quả: ${e.name === 'AbortError' ? 'HIS không trả lời' : e.message}`); return; }
    finally { clearTimeout(t); }
    const d1 = await find();
    if (d1 && String(d1.KET_QUA || '').trim() === KQ_TEXT) log(`  ✅ Cột Kết quả: ${KQ_TEXT}`);
    else log(`  ⚠ Đã ghi "${KQ_TEXT}" nhưng đọc lại cột Kết quả là "${(d1 && d1.KET_QUA) || ''}" - kiểm tra tay`);
  }

  // HIS: "Lưu thông tin" (ttpt_update_trangthai_svv) gửi mã USER ĐĂNG NHẬP -> ghi đè TÊN thủ thuật viên của MỌI dịch vụ trong phiếu
  // thành tên user đăng nhập (mã MA_BS_PTTP giữ nguyên). Lưu lại kết quả từng dịch vụ sau đó thì tên đúng, Ngày thực hiện ngoài phiếu không đổi.
  async function luuNgayThPhieu(j, day, log) {
    let saved, err = null;
    try { saved = await luuNgayNgoai(j, day, log); } catch (e) { err = e; saved = !/Không thấy phiếu|Không chọn được phiếu|Không thấy ô/.test(e.message); }
    if (saved) await suaTenSauLuuPhieu(j, day, log);
    if (err) throw err;
  }
  async function suaTenSauLuuPhieu(j, day, log) {
    const sp = j.bn.SO_PHIEU;
    for (const d of day.done.filter(d => d.bn.SO_PHIEU === sp && d.bd != null && d.p)) {
      const tenTtv = staffName(d.p);
      const kq = await ketQua(d.bn, d.madv).catch(() => null);
      const ten = kq ? String(kq.BACSI_PTTT || '').split(':')[0].trim() : '';
      if (!kq || ten === tenTtv) continue;
      const x = { j: d, p: d.p, may: d.may, bd: d.bd, kt: d.kt };
      const nhan = d.ten ? `${d.ten}: ` : '';
      log(`  🔧 ${nhan}Lưu thông tin phiếu làm HIS đổi tên thủ thuật viên thành "${ten}" -> lưu lại tên "${tenTtv}"`);
      B('lưu lại tên thủ thuật viên');
      let ok = false;
      for (let lan = 1; lan <= 2 && !ok; lan++) {
        try { await suaKq(x, day.dmy, { tenTtv, mau: '', daFirst: true }, log); } catch (e) { log(`  ⚠ Lưu lại tên lỗi: ${e.message}`); }
        const k2 = await ketQua(d.bn, d.madv).catch(() => null);
        ok = !!k2 && String(k2.BACSI_PTTT || '').split(':')[0].trim() === tenTtv;
      }
      log(ok ? `  ✔ Tên thủ thuật viên đúng: ${tenTtv}` : `  ⚠ Tên thủ thuật viên vẫn sai - kiểm tra tay`);
    }
  }

  // User đăng nhập (dòng "49191353-Đoàn Thao đăng nhập vào..." trên đầu trang)
  const userDn = () => {
    const m = /(\d{6,})\s*-\s*([^\n]+?)\s+đăng nhập/i.exec(document.body.innerText || '');
    return m ? { ma: m[1], ten: m[2].trim() } : null;
  };
  // Ca đã chốt bị lỗi HIS "Lưu thông tin" (VD lần chạy trước bị ngắt giữa chừng): mã là người khác
  // nhưng tên = tên user đăng nhập -> cần lưu lại tên đúng
  const tenLuu = kq => String((kq && kq.BACSI_PTTT) || '').split(':')[0].trim();
  function saiTenList(day) {
    const u = userDn();
    if (!u || !day) return [];
    const bo = s => s.replace(/^[^.]*\.\s*/, '').trim();
    return day.done.filter(d => d.p && d.kq && d.p !== u.ma && staffOf(d.p) && tenLuu(d.kq) !== staffName(d.p) && bo(tenLuu(d.kq)) === bo(u.ten) && !gioSai(d));
  }
  // Ca đã chốt mà ngày/giờ BĐ-KT lưu trên HIS nằm ngoài ngày đang xem (VD HIS tự đặt giờ BĐ = lúc bấm Lưu)
  const gioSai = d => d.bd == null || d.kt == null || d.bd < 0 || d.kt > 1440 || d.bd >= d.kt;
  const gioTxt = d => d.kq ? `${d.kq.NGAYPTTT_1 || '?'} ${d.kq.GIOPTTT_1 || '?'} → ${d.kq.NGAYPTTT_KT1 || '?'} ${d.kq.GIOPTTT_KT1 || '?'}` : '?';
  // bản 2.4.51 ghi nhầm "Đã+thực hiện" vào cột Kết quả
  const kqLoi = d => !!d.kqDv && d.kqDv !== KQ_TEXT && d.kqDv.replace(/\+/g, ' ') === KQ_TEXT;
  const ktOk = d => d.kt != null && d.kt > 0 && d.kt <= 1440;
  // Sửa ca đã chốt: cột Kết quả "Đã+thực hiện" -> "Đã thực hiện"; giờ BĐ bị HIS đổi thành lúc ghi Kết quả
  // -> giờ BĐ = giờ KT (vẫn đúng) - thời lượng dịch vụ; lưu lại giờ + tên, kiểm tra lại
  // Danh sách ca ĐÃ CHỐT cần sửa + cách sửa: { d, ly: [lý do], p, may, bd }
  //  - giờ BĐ bị HIS đổi thành lúc ghi Kết quả -> BĐ = KT - thời lượng
  //  - cột Kết quả "Đã+thực hiện"; thiếu MÃ người làm (chỉ có tên); thiếu máy (sắc thuốc / máy cùng loại còn rảnh)
  //  - 1 người 2 ca chồng giờ (do lần xếp trước không thấy ca đã chốt) -> đổi 1 ca sang người cùng nhóm đang rảnh
  function caCanSua(day, loc, khoa) {
    const mays = mayList(), off = new Set(cfg.off || []), truc = trucPid();
    // thứ tự cố định (DS tải song song nên day.done mỗi lần một thứ tự -> đề xuất đổi người khác nhau)
    const all = [...day.done].sort((a, b) => (a.bd ?? 1e9) - (b.bd ?? 1e9) || (a.cd ?? 0) - (b.cd ?? 0)
      || String(a.bn.MABENHNHAN).localeCompare(String(b.bn.MABENHNHAN)) || String(a.madv).localeCompare(String(b.madv)));
    const done = all.filter(d => !gioSai(d) && d.p);
    const ivP = new Map(), ivM = new Map();
    const addIv = (map, k, iv) => { if (!k) return; if (!map.has(k)) map.set(k, []); map.get(k).push(iv); };
    for (const d of done) {
      const r = ruleOf(d.ten);
      if (!(r && r.chung)) addIv(ivP, d.p, [d.bd, d.kt + (r ? r.nghi || 0 : 0), d]);
      // máy bận tới hết phút KT (ca sau trên cùng máy từ KT + 1)
      const m = mays.find(m => m.id === d.may); if (m) addIv(ivM, m.code, [d.bd, d.kt + 1, d]);
    }
    const ent = new Map();
    const get = d => { if (!ent.has(d)) ent.set(d, { d, ly: [], p: d.p, may: d.may, bd: d.bd, kt: d.kt }); return ent.get(d); };
    for (const d of all) {
      const r = ruleOf(d.ten);
      if (gioSai(d)) { const e = get(d); e.ly.push(`giờ đã lưu ${gioTxt(d)}`); e.bd = ktOk(d) && r && r.dur ? d.kt - r.dur : null; }
      if (kqLoi(d)) get(d).ly.push(`cột Kết quả "${d.kqDv}"`);
      if (d.thieuMa) get(d).ly.push(`HIS chỉ lưu tên "${tenLuu(d.kq)}", thiếu mã người làm`);
      // ô "Trình tự thủ thuật phẫu thuật" trống trên HIS + có mẫu -> điền mẫu
      const mau = cfg.dienTrinhTu !== false && mauCache[d.madv];
      if (d.kq && mau && plainLen(mau.html) && !plainLen(d.kq.TRINHTU_TT_PT)) { const e = get(d); e.tt = mau.html; e.ly.push('thiếu trình tự thủ thuật -> điền mẫu'); }
    }
    // 1 người 2 ca chồng giờ
    for (const [p, list] of ivP) {
      list.sort((a, b) => a[0] - b[0]);
      for (let i = 0; i < list.length; i++) for (let k = i + 1; k < list.length; k++) {
        const A = list[i][2], B = list[k][2];
        if (!(A.bd < B.kt && B.bd < A.kt)) continue;
        const ea = ent.get(A), eb = ent.get(B);
        if ((ea && ea.p !== p) || (eb && eb.p !== p)) continue; // đã đổi 1 ca của cặp này
        const r = ruleOf(B.ten) || ruleOf(A.ten);
        const fav = Object.values(cfg.mayCuaNguoi[p] || {});
        // đổi ca KHÔNG nằm ở máy quen của người này (thường là ca bị xếp đè); bằng nhau -> ca chỉ định sau
        const v = !fav.includes(B.may) && fav.includes(A.may) ? B : !fav.includes(A.may) && fav.includes(B.may) ? A : (B.cd ?? 0) >= (A.cd ?? 0) ? B : A;
        const rv = ruleOf(v.ten) || r;
        const g = rv && groupOf(rv.group);
        const ok0 = id => ylJump(day.yl, id, v.bd, v.kt, v.bn.STT_BENHAN) == null && !((toMin((cfg.tuGio || {})[id]) ?? -1e9) > v.bd);
        const free = id => !clash(ivP.get(id), v.bd, v.kt + (rv ? rv.nghi || 0 : 0)) && ok0(id);
        // ca đã chốt nên giờ cố định: không ai đủ thời gian nghỉ thì nhận người KHÔNG trùng giờ (chỉ thiếu phút nghỉ giữa ca)
        const freeNgan = id => !(ivP.get(id) || []).some(iv => v.bd < iv[2].kt && iv[2].bd < v.kt) && ok0(id);
        const cands = ((g && g.staff) || []).filter(id => id !== p && id !== truc && !off.has(id) && isActive(id))
          .sort((a, b) => (ivP.get(a) || []).length - (ivP.get(b) || []).length);
        let alt = cands.find(free), ngan = false;
        if (!alt) { alt = cands.find(freeNgan); ngan = !!alt; }
        const e = get(v);
        if (alt) {
          e.ly.push(`${shortName(p)} trùng giờ với ${(v === A ? B : A).bn.TENBENHNHAN}${ngan ? ` (${shortName(alt)} nghỉ giữa ca ngắn hơn cấu hình)` : ''}`);
          e.p = alt;
          ivP.set(p, (ivP.get(p) || []).filter(iv => iv[2] !== v));
          addIv(ivP, alt, [v.bd, v.kt + (rv ? rv.nghi || 0 : 0), v]);
        } else e.ly.push(`${shortName(p)} trùng giờ với ${(v === A ? B : A).bn.TENBENHNHAN} - không còn ai cùng nhóm rảnh lúc ${hm(v.bd)}`);
      }
    }
    // Cùng máy: ca sau bắt đầu trùng/trước phút KT ca trước (VD KT 10:21, BĐ 10:21) -> dời ca sau 1-5 phút
    // (vẫn sau giờ chỉ định; người làm, BN, máy rảnh). Không áp dụng máy chạy theo mẻ (sắc thuốc).
    const posOf = o => { const eo = ent.get(o); return eo && eo.bd != null ? [eo.bd, eo.kt] : [o.bd, o.kt]; };
    const bnBad = (d, b, dur) => done.some(o => {
      if (o === d || o.bn.MABENHNHAN !== d.bn.MABENHNHAN) return false;
      const [ob, ok] = posOf(o), ro = ruleOf(o.ten);
      if ([ob, ok].map(Math.floor).some(m => m === Math.floor(b) || m === Math.floor(b + dur))) return true; // R-DUP-DVKT-001
      return !(ro && ro.chung) && b < ok && ob < b + dur;
    });
    for (const [code, list] of ivM) {
      const m = mays.find(x => x.code === code);
      if (!m) continue;
      const items = list.filter(iv => { const r = ruleOf(iv[2].ten); return !(r && r.chung); }).sort((a, b) => a[0] - b[0]);
      for (const [idx, iv] of items.entries()) {
        const d = iv[2], r = ruleOf(d.ten);
        const truoc = items.slice(0, idx); // các ca xếp trước ca này trên máy (theo giờ BĐ)
        if (mayFree(truoc, iv[0], iv[1], m.cap) == null) continue;
        const prev = truoc.filter(o => iv[0] < o[1]).sort((a, b) => b[1] - a[1])[0];
        const dur = d.kt - d.bd, p = (ent.get(d) && ent.get(d).p) || d.p;
        const pIv = (ivP.get(p) || []).find(x => x[2] === d);
        const okAt = b => b > (d.cd ?? -1e9) && !bnBad(d, b, dur)
          && !clash((ivP.get(p) || []).filter(x => x[2] !== d), b, b + dur + (r ? r.nghi || 0 : 0))
          && mayFree(items.filter(o => o !== iv), b, b + dur + 1, m.cap) == null;
        const b = [1, 2, 3, 4, 5].map(s => iv[0] + s).find(okAt);
        const e = get(d);
        const voi = prev ? ` với ${prev[2].bn.TENBENHNHAN} (KT ${hm(Math.floor(prev[1] - 1))})` : '';
        if (b != null) {
          e.ly.push(`máy ${m.ten} nối liền/trùng giờ${voi} -> ${hm(b)}-${hm(b + dur)}`);
          e.bd = b; e.kt = b + dur; iv[0] = b; iv[1] = b + dur + 1;
          if (pIv) { pIv[0] = b; pIv[1] = b + dur + (r ? r.nghi || 0 : 0); }
        } else e.ly.push(`máy ${m.ten} nối liền/trùng giờ${voi} - không tự dời được`);
      }
    }
    // cùng BN: mốc BĐ/KT trùng phút (R-DUP-DVKT-001) -> lùi ca KHÔNG phải sắc thuốc 1-5 phút (vẫn sau giờ chỉ định, người/máy rảnh)
    const byBn = new Map();
    for (const d of done) addIv(byBn, d.bn.MABENHNHAN, d);
    for (const list of byBn.values()) for (const d of list) {
      const r = ruleOf(d.ten);
      if (!r || r.chung) continue;
      const e0 = ent.get(d), bd0 = e0 && e0.bd != null ? e0.bd : d.bd, dur = d.kt - d.bd;
      const marks = o => { const eo = ent.get(o), b = eo && eo.bd != null ? eo.bd : o.bd; return [b, b + (o.kt - o.bd)].map(Math.floor); };
      const hit = b => list.some(o => o !== d && marks(o).some(m => m === Math.floor(b) || m === Math.floor(b + dur)));
      if (!hit(bd0)) continue;
      const p = (e0 && e0.p) || d.p, m = mays.find(m => m.id === ((e0 && e0.may) || d.may));
      const ok = b => b > (d.cd ?? -1e9) && !hit(b)
        && !clash((ivP.get(p) || []).filter(iv => iv[2] !== d), b, b + dur + (r.nghi || 0))
        && (!m || mayFree((ivM.get(m.code) || []).filter(iv => iv[2] !== d), b, b + dur + 1, m.cap) == null);
      const b = [-1, 1, -2, 2, -3, 3, -5, 5].map(s => bd0 + s).find(ok);
      const e = get(d);
      if (b != null) { e.ly.push(`BN trùng phút BĐ/KT với dịch vụ khác -> ${hm(b)}-${hm(b + dur)}`); e.bd = b; e.kt = b + dur; }
      else e.ly.push('BN trùng phút BĐ/KT với dịch vụ khác - không tự lùi được');
    }
    // thiếu máy
    for (const d of done) {
      const r = ruleOf(d.ten);
      if (!r || !(r.may || []).length || (d.may && d.may !== '0')) continue;
      // đèn hồng ngoại mới có trên HIS từ 12/2026: ca hồng ngoại đã chốt trước đó không có máy là đúng -> không tự thêm đèn
      if (r.may.every(t => t === 'den')) continue;
      const e0 = ent.get(d);
      const p = (e0 && e0.p) || d.p;
      const fav = cfg.mayCuaNguoi[p] || {};
      const cand = mays.filter(m => r.may.includes(m.type)).sort((a, b) => (r.may.some(t => fav[t] === b.id) ? 1 : 0) - (r.may.some(t => fav[t] === a.id) ? 1 : 0));
      if (!cand.length) continue;
      const m = r.chung ? cand[0] : cand.find(m => mayFree(ivM.get(m.code), d.bd, d.kt + 1, m.cap) == null);
      const e = get(d);
      if (m) { e.may = m.id; e.ly.push(`thiếu máy -> ${m.ten}`); if (!r.chung) addIv(ivM, m.code, [d.bd, d.kt + 1, d]); }
      else e.ly.push('thiếu máy - không còn máy cùng loại rảnh');
    }
    const l = low(loc || '').trim();
    return [...ent.values()].filter(e => (!khoa || e.d.bn.TENKHOA === khoa) && (!l || low(`${e.d.bn.TENBENHNHAN} ${e.d.ten}`).includes(l)));
  }
  async function suaCaDaChot(day, list, log, onEach) {
    let ok = 0;
    for (const [k, e] of list.entries()) {
      if (stop) break;
      onEach && onEach(k);
      const d = e.d;
      log(`🔧 ${d.bn.TENBENHNHAN} · ${d.ten}: ${e.ly.join('; ')}`);
      const doi = e.p !== d.p || e.may !== d.may || e.bd !== d.bd || e.kt !== d.kt || kqLoi(d) || d.thieuMa || !!e.tt;
      if (e.bd == null || e.bd < 0 || !e.p || !doi) {
        log('  ⚠ Không tự sửa được - đổi tay (Hủy đã chốt ca này rồi Xếp lịch + Chốt lại)'); continue;
      }
      const tenTtv = staffName(e.p);
      if (kqLoi(d)) await ghiDaThucHien(d, log).catch(err => log('  ⚠ Cột Kết quả: ' + err.message));
      const x = { j: d, p: e.p, may: e.may, bd: e.bd, kt: e.kt };
      const want = { tenTtv, mau: e.tt || '', daFirst: true };
      const mayTen = (mayList().find(m => m.id === e.may) || {}).ten;
      log(`  -> lưu lại ${day.dmy} ${hm(e.bd)}-${hm(e.kt)} · ${tenTtv}${mayTen ? ' · ' + mayTen : ''}`);
      for (let lan = 1; lan <= 2; lan++) {
        try { await suaKq(x, day.dmy, want, log); } catch (err) { log(`  ⚠ Lưu lại lỗi: ${err.message}`); }
        const sai = await kiemTraKq(x, want, day.dmy);
        if (!sai.length) {
          ok++; Object.assign(d, { p: e.p, may: e.may, bd: e.bd, kt: e.kt, kqDv: KQ_TEXT, thieuMa: false });
          d.kq = await ketQua(d.bn, d.madv).catch(() => d.kq); log('  ✔ Đã sửa, kiểm tra lại đúng'); break;
        }
        log(`  ⚠ Kiểm tra lại còn sai: ${sai.join('; ')}${lan < 2 ? ' -> thử lại' : ' - kiểm tra tay'}`);
      }
    }
    return ok;
  }
  async function suaTenDaChot(day, list, log, onEach) {
    let ok = 0;
    for (const [k, d] of list.entries()) {
      if (stop) break;
      onEach && onEach(k);
      const tenTtv = staffName(d.p);
      log(`🔧 ${d.bn.TENBENHNHAN} · ${d.ten}: tên thủ thuật viên đang là "${tenLuu(d.kq)}" -> lưu lại "${tenTtv}"`);
      if (gioSai(d)) { log(`  ⚠ Giờ đã lưu sai (${gioTxt(d)}) - không lưu lại tên; bấm "Hủy đã chốt" ca này rồi chốt lại`); continue; }
      const x = { j: d, p: d.p, may: d.may, bd: d.bd, kt: d.kt };
      let k2 = null;
      for (let lan = 1; lan <= 2; lan++) {
        try { await suaKq(x, day.dmy, { tenTtv, mau: '', daFirst: true }, log); } catch (e) { log(`  ⚠ Lưu lại tên lỗi: ${e.message}`); }
        k2 = await ketQua(d.bn, d.madv).catch(() => null);
        if (tenLuu(k2) === tenTtv) break;
      }
      if (tenLuu(k2) === tenTtv) { ok++; d.kq = k2; log(`  ✔ Tên thủ thuật viên đúng: ${tenTtv}`); }
      else log('  ⚠ Tên thủ thuật viên vẫn sai - kiểm tra tay');
    }
    return ok;
  }

  // Phiếu đã chốt hết dịch vụ -> "Ngày thực hiện" ngoài phiếu = ngày + giờ bắt đầu sớm nhất, bấm "Lưu thông tin"
  async function luuNgayNgoai(j, day, log) {
    const sp = j.bn.SO_PHIEU;
    const done = day.done.filter(d => d.bn.SO_PHIEU === sp && d.bd != null);
    const con = day.items.filter(i => i.bn.SO_PHIEU === sp && !done.some(d => d.madv === i.madv));
    if (con.length) { log(`  ℹ Phiếu còn ${con.length} dịch vụ chưa chốt - chưa lưu Ngày thực hiện ngoài phiếu`); return false; }
    if (!done.length) return false;
    B('lưu Ngày thực hiện phiếu');
    const bd = Math.max(0, Math.floor(Math.min(...done.map(d => d.bd))));
    // Chốt hết dịch vụ -> HIS tự chuyển phiếu sang DS "đã thực hiện" (Ngày thực hiện = giờ bấm Lưu) -> chọn phiếu ở DS đó
    const find = () => gridRows('list_benhnhan').find(tr => cell(tr, 'list_benhnhan', 'SO_PHIEU') === sp);
    const chon = async () => {
      let tr = null;
      for (const da of [true, false]) {
        await ensureList(day.dmy, da);
        tr = find();
        if (!tr) { $id('lammoi')?.click(); await sleep(600); await waitFor(() => !gridLoading('list_benhnhan') && find(), 8000); tr = find(); }
        if (tr) break;
      }
      if (!tr) throw new Error('Không thấy phiếu để lưu Ngày thực hiện');
      setVal('sophieu', '');
      clickRow(tr);
      if (!await waitFor(() => ($id('sophieu')?.value || '') === sp, 8000)) throw new Error('Không chọn được phiếu để lưu Ngày thực hiện');
      await sleep(800);
      if (!$id('ngaythuchien_cls') || !$id('giothuchien_cls') || !$id('luuthongtin')) throw new Error('Không thấy ô Ngày thực hiện / nút Lưu thông tin');
    };
    const dung = () => ($id('ngaythuchien_cls').value || '') === day.dmy && ($id('giothuchien_cls').value || '').slice(0, 5) === hm(bd);
    // Lưu -> chọn lại phiếu (HIS nạp lại từ máy chủ) -> kiểm tra; sai thì Lưu lại (tối đa 3 lần)
    for (let lan = 1; lan <= 3; lan++) {
      await chon();
      if (lan > 1 && dung()) { log(`  ✅ Ngày thực hiện phiếu: ${day.dmy} ${hm(bd)} (kiểm tra lại đúng${lan > 2 ? `, đã sửa ${lan - 2} lần` : ''})`); return true; }
      if (lan > 1) log(`  🔧 Ngày thực hiện đang là ${$id('ngaythuchien_cls').value} ${$id('giothuchien_cls').value} -> lưu lại`);
      setVal('ngaythuchien_cls', day.dmy); setVal('giothuchien_cls', `${hm(bd)}:00`);
      $id('luuthongtin').click();
      // HIS có thể không hiện chữ "thành công" -> chỉ báo lỗi khi HIS báo chặn (VD đã thanh toán viện phí)
      const m = await collectPopups(/thành công/i, 5000);
      const bad = m.filter(t => t && !/thành công/i.test(t));
      if (bad.length) throw new Error(`Lưu Ngày thực hiện: HIS báo "${bad.join(' | ')}"`);
      await sleep(800);
    }
    await chon();
    if (dung()) { log(`  ✅ Ngày thực hiện phiếu: ${day.dmy} ${hm(bd)} (đã sửa 2 lần)`); return true; }
    throw new Error(`Ngày thực hiện vẫn là ${$id('ngaythuchien_cls').value} ${$id('giothuchien_cls').value}, không phải ${day.dmy} ${hm(bd)} - kiểm tra tay`);
  }

  // Hủy kết quả 1 phiếu: giống thao tác tay - chọn phiếu ở DS -> chuột phải "Hủy kết quả" -> Đồng ý (HIS hủy CẢ phiếu, ghi lịch sử)
  async function huyPhieu(sp, dmy) {
    const find = () => gridRows('list_benhnhan').find(tr => cell(tr, 'list_benhnhan', 'SO_PHIEU') === sp);
    let tr = null;
    for (const da of [true, false]) {
      await ensureList(dmy, da);
      tr = find();
      if (!tr) { $id('lammoi')?.click(); await sleep(600); await waitFor(() => !gridLoading('list_benhnhan') && find(), 8000); tr = find(); }
      if (tr) break;
    }
    if (!tr) throw new Error('Không thấy phiếu trong danh sách');
    setVal('sophieu', '');
    clickRow(tr);
    if (!await waitFor(() => ($id('sophieu')?.value || '') === sp, 8000)) throw new Error('Không chọn được phiếu');
    await sleep(400);
    const td = Array.from(tr.cells).find(shown) || tr.cells[0];
    try { tr.scrollIntoView({ block: 'center' }); } catch (_) {}
    const r = td.getBoundingClientRect();
    const opt = { bubbles: true, cancelable: true, view: window, button: 2, buttons: 2, clientX: r.left + 5, clientY: r.top + 5 };
    ['mousedown', 'mouseup', 'contextmenu'].forEach(t => td.dispatchEvent(new MouseEvent(t, opt)));
    const item = await waitFor(() => Array.from(document.querySelectorAll('.context-menu-item, .context-menu-list li'))
      .find(e => e.textContent.trim() === 'Hủy kết quả' && shown(e)), 3000, 100);
    if (!item) throw new Error('Không mở được menu chuột phải "Hủy kết quả"');
    ['mouseenter', 'mouseover', 'mousedown', 'mouseup'].forEach(t => item.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, view: window, button: 0 })));
    if (shown(item)) item.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window, button: 0 }));
    const p = await waitFor(() => popup(), 5000, 100);
    if (!p) throw new Error('HIS không hỏi xác nhận hủy');
    if (!/xác nhận hủy/i.test(p.text)) { await closePopup(); throw new Error(`HIS báo: ${p.text}`); }
    p.ok.click();
    await waitFor(() => !popup(), 3000, 100);
    await sleep(1500);
    await waitFor(() => !gridLoading('list_benhnhan'), 10000);
    const more = await collectPopups(/^$/, 1500);
    if (more.length) throw new Error(`HIS báo: ${more.join(' | ')}`);
  }

  // ---- Giao diện ----
  function buildUi() {
    if ($id('bhyt-ttpt-launch')) return;
    const launch = document.createElement('button');
    launch.id = 'bhyt-ttpt-launch'; launch.type = 'button';
    launch.textContent = '⏱ Chốt thủ thuật';
    launch.title = 'Xếp giờ BĐ/KT, người làm, máy cho các dịch vụ thủ thuật chưa chốt rồi chốt hàng loạt';
    document.body.appendChild(launch);

    const panel = document.createElement('div');
    panel.id = 'bhyt-ttpt-panel';
    panel.innerHTML = `
      <div class="ct-head"><b>Chốt thủ thuật hàng loạt <small style="font-weight:normal;opacity:.75">v${(() => { try { return esc(chrome.runtime.getManifest().version); } catch (_) { return '?'; } })()}</small></b><span class="ct-x" title="Đóng">✕</span></div>
      <div class="ct-opt">Ngày <input type="date" class="ct-day"> Khoa <select class="ct-khoa"><option value="">(tất cả)</option></select>
        <button type="button" class="ct-load">Tải DS</button> <button type="button" class="ct-cfgbtn" title="Nhóm người làm, số phút, máy">⚙ Cấu hình</button>
        <div class="ct-staff"></div></div>
      <div class="ct-cfg"></div>
      <div class="ct-bar"><label><input type="checkbox" class="ct-all"> Chọn tất cả</label> <label title="Hiện các ca ĐÃ chốt trong ngày (chỉ xem, không sửa) - ca có lỗi hiện dòng đỏ"><input type="checkbox" class="ct-showdone"> Hiện ca đã chốt</label> <input class="ct-find" placeholder="Lọc tên BN / dịch vụ"><span class="ct-count"></span></div>
      <div class="ct-list"></div>
      <div class="ct-mayrpt"></div>
      <div class="ct-actions">
        <button type="button" class="ct-plan" title="Xếp giờ/người/máy cho các dịch vụ đã chọn - CHƯA lưu">Xếp lịch</button>
        <button type="button" class="ct-go">Chốt</button>
        <button type="button" class="ct-stop" disabled>Dừng</button>
        <button type="button" class="ct-xls" disabled title="Xuất lịch đã xếp (người làm, máy, giờ BĐ-KT) ra file Excel">📥 Xuất Excel</button>
        <button type="button" class="ct-mayb" title="Báo cáo từng máy trong ngày: đã dùng bao nhiêu, còn trống những khoảng nào (tính cả ca đã chốt và lịch đang xếp)">🔌 Máy rảnh</button>
        <button type="button" class="ct-check" title="Soát các ca ĐÃ chốt trong ngày: trùng người/máy/BN, thiếu máy, thiếu phút">Kiểm tra ngày</button>
        <button type="button" class="ct-huy" title="Hủy kết quả các ca đã chốt đang tick (Hiện ca đã chốt -> tick). HIS hủy CẢ phiếu chứa dịch vụ đó">🗑 Hủy đã chốt</button>
      </div>
      <div class="ct-status"></div>
      <div class="ct-prog" style="display:none"><div class="ct-prog-bar"></div><span class="ct-prog-txt"></span></div>
      <div class="ct-log"></div>`;
    document.body.appendChild(panel);
    const $ = s => panel.querySelector(s);
    const now = new Date();
    $('.ct-day').value = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;

    let day = null, plan = [];
    const log = (m, tmp) => {
      const box = $('.ct-log');
      if (tmp) { let t = box.querySelector('.tmp'); if (!t) { t = document.createElement('div'); t.className = 'tmp'; box.appendChild(t); } t.textContent = m; }
      else { box.querySelector('.tmp')?.remove(); const d = document.createElement('div'); d.textContent = m; box.appendChild(d); }
      box.scrollTop = 1e9;
    };
    const status = m => { $('.ct-status').textContent = m; };
    // Thanh tiến độ ngay trên LOG: prog(đã xong, tổng, 'Chốt') -> "Chốt 3/10 · 30%"; progEnd() -> 100% rồi tự ẩn
    let progTimer = null;
    const prog = (a, b, label = '') => {
      const box = $('.ct-prog'); clearTimeout(progTimer);
      const pct = b > 0 ? Math.max(0, Math.min(100, Math.round(a * 100 / b))) : 0;
      box.style.display = ''; box.classList.remove('done');
      $('.ct-prog-bar').style.width = pct + '%';
      $('.ct-prog-txt').textContent = `${label ? label + ' ' : ''}${a}/${b} · ${pct}%`;
    };
    const progEnd = (msg = 'Hoàn thành') => {
      const box = $('.ct-prog'); if (box.style.display === 'none') return;
      $('.ct-prog-bar').style.width = '100%'; $('.ct-prog-txt').textContent = `${msg} · 100%`; box.classList.add('done');
      clearTimeout(progTimer); progTimer = setTimeout(() => { box.style.display = 'none'; }, 5000);
    };
    // Thông báo khi xong 1 thao tác: hộp nổi giữa màn hình (xanh = thành công, cam = có lỗi), bấm để đóng / tự ẩn
    const notify = (msg, ok = true) => {
      document.getElementById('bhyt-ttpt-toast')?.remove();
      const t = document.createElement('div');
      t.id = 'bhyt-ttpt-toast';
      t.className = ok ? 'ok' : 'warn';
      t.textContent = (ok ? '✅ ' : '⚠ ') + msg;
      t.title = 'Bấm để đóng';
      t.addEventListener('click', () => t.remove());
      document.body.appendChild(t);
      setTimeout(() => t.remove(), ok ? 5000 : 10000);
    };
    // Lịch đã xếp (người/máy/giờ) của từng dịch vụ, lưu trên máy theo ngày: lần chạy bị ngắt / dịch vụ lỗi ->
    // "Tải DS" lại thì các dịch vụ còn chưa chốt lấy lại ĐÚNG giờ đã xếp ban đầu (không xếp lại giờ mới).
    const LICH_KEY = 'chotTtptLich';
    const lichKey = j => `${j.bn.SO_PHIEU}|${j.madv}`;
    const docLich = iso => new Promise(res => { try { chrome.storage.local.get(LICH_KEY, r => res(((r && r[LICH_KEY]) || {})[iso] || {})); } catch (_) { res({}); } });
    const luuLich = () => {
      if (!day) return;
      const m = {};
      for (const x of plan) if (x.bd != null && x.p && !x.err) m[lichKey(x.j)] = { p: x.p, may: x.may, bd: x.bd, kt: x.kt, dc: x.dc || '' };
      try {
        chrome.storage.local.get(LICH_KEY, r => {
          const all = (r && r[LICH_KEY]) || {};
          all[day.iso] = Object.assign(all[day.iso] || {}, m);
          Object.keys(all).sort().slice(0, -10).forEach(k => delete all[k]); // giữ 10 ngày gần nhất
          chrome.storage.local.set({ [LICH_KEY]: all });
        });
      } catch (_) {}
    };
    let armed = 0;
    const disarm = () => { if (!armed) return; armed = 0; $('.ct-go').textContent = 'Chốt'; $('.ct-go').classList.remove('armed'); status(''); };
    const huyPick = new Set(); // SO_PHIEU các ca đã chốt đang tick để hủy
    let huyArmed = 0;
    const busyUi = on => {
      ['.ct-go', '.ct-plan', '.ct-load', '.ct-check', '.ct-huy'].forEach(s => { $(s).disabled = on; }); $('.ct-stop').disabled = !on;
      // đang chạy: chặn hộp thông báo của trình duyệt do HIS gọi (làm đứng trang) - xem chotttpt_main.js
      window.postMessage({ __chotTtpt: 'guard', on: !!on }, '*');
    };
    // HIS gọi alert/confirm trong lúc chạy -> ghi log thay vì để trang đứng chờ bấm OK
    window.addEventListener('message', e => {
      const d = e.source === window && e.data && e.data.__chotTtptDlg;
      if (!d) return;
      log(`  ⚠ HIS hiện hộp ${d.k === 'confirm' ? 'xác nhận (đã chọn Hủy)' : 'thông báo'}: "${d.m}" - đã bỏ qua để không đứng trang`);
    });

    // <option> nhân viên đang hoạt động; người cùng khoa với các nhóm đứng trước
    // khoa chính = khoa của đa số người trong các nhóm (Khoa YHCT-PHCN)
    const mainKhoa = () => {
      const kc = {};
      cfg.groups.forEach(g => g.staff.forEach(id => { const k = staffOf(id)?.khoa; if (k) kc[k] = (kc[k] || 0) + 1; }));
      return Object.entries(kc).sort((a, b) => b[1] - a[1])[0]?.[0];
    };
    const staffOptions = (sel, onlyMain) => {
      const mainK = mainKhoa();
      return (staffCache || []).filter(s => !onlyMain || !mainK || s.khoa === mainK).sort((a, b) => (b.khoa === mainK) - (a.khoa === mainK) || a.ten.localeCompare(b.ten, 'vi'))
        .map(s => `<option value="${esc(s.id)}"${s.id === sel ? ' selected' : ''}>${esc(s.ten)}${s.cd ? ' - ' + esc(s.cd) : ''}</option>`).join('');
    };
    // Người làm hôm nay (tick/bỏ tick)
    const renderStaff = () => {
      const off = new Set(cfg.off || []);
      const isMe = g => cfg.rules.some(r => r.me && r.group === g.id);
      const truc = trucPid();
      $('.ct-staff').innerHTML = cfg.groups.map(g => {
        // nhóm làm theo mẻ (sắc thuốc): chọn NGƯỜI TRỰC trong toàn bộ nhân viên đang hoạt động
        if (isMe(g)) {
          // chỉ nhân viên đang hoạt động của khoa (YHCT-PHCN)
          const truc = cfg.truc && isActive(cfg.truc) ? cfg.truc : (g.staff.find(isActive) || '');
          return `<div><i>${esc(g.ten)} - người trực:</i> <select class="ct-truc" title="Ai trực hôm nay thì người đó đứng tên sắc thuốc (nhân viên của khoa)">
            <option value="">-- chọn người trực --</option>${staffOptions(truc, true)}</select></div>`;
        }
        return `<div><i>${esc(g.ten)}:</i> ${g.staff.length ? g.staff.map(id => !isActive(id) ? `<s class="ct-muted" title="${esc(staffName(id))} - không còn hoạt động trong DM nhân viên, không được xếp">${esc(shortName(id))}</s>`
          : id === truc ? `<span class="ct-muted" title="${esc(staffName(id))} trực sắc thuốc hôm nay - không xếp thủ thuật">${esc(shortName(id))} (trực)</span>`
          : `<label title="${esc(staffName(id))}"><input type="checkbox" data-p="${esc(id)}"${off.has(id) ? '' : ' checked'}>${esc(shortName(id))}</label>` +
            (staffOf(id)?.bs ? `<input class="ct-tg" data-tg="${esc(id)}" value="${esc((cfg.tuGio || {})[id] || '')}" placeholder="từ giờ" title="Bác sĩ bắt đầu làm thủ thuật từ giờ này (trước đó khám ở phòng khám). Để trống = từ đầu giờ hành chính">` : '')).join(' ')
          : '<span class="ct-muted">(chưa có - bấm ⚙ Cấu hình)</span>'}</div>`;
      }).join('');
    };
    $('.ct-staff').addEventListener('change', e => {
      if (e.target.classList.contains('ct-truc')) { cfg.truc = e.target.value; saveCfg(); renderStaff(); disarm(); return; }
      if (e.target.dataset.tg) {
        const v = e.target.value.trim().replace(/^(\d{1,2})[h:.]?(\d{2})?$/, (_, h, m) => `${pad(h)}:${m || '00'}`);
        const id = e.target.dataset.tg;
        cfg.tuGio = cfg.tuGio || {};
        if (!v) delete cfg.tuGio[id]; else if (toMin(v) != null) cfg.tuGio[id] = v; else { e.target.value = cfg.tuGio[id] || ''; return; }
        panel.querySelectorAll(`.ct-staff input[data-tg="${CSS.escape(id)}"]`).forEach(c => { c.value = cfg.tuGio[id] || ''; });
        saveCfg(); disarm(); return;
      }
      const id = e.target.dataset.p; if (!id) return;
      const off = new Set(cfg.off || []);
      if (e.target.checked) off.delete(id); else off.add(id);
      cfg.off = [...off]; saveCfg();
      panel.querySelectorAll(`.ct-staff input[data-p="${CSS.escape(id)}"]`).forEach(c => { c.checked = e.target.checked; });
      disarm();
    });

    // Cấu hình
    const renderCfg = () => {
      const box = $('.ct-cfg');
      const st = staffCache || [];
      const mays = mayList();
      const opts = staffOptions('');
      box.innerHTML = `
        <div>BĐ sớm nhất = giờ chỉ định + <input type="number" class="cf-sau" min="1" max="120" value="${esc(cfg.sauChiDinh)}"> phút ·
          2 DV cùng BN cách <input type="number" class="cf-bn" min="0" max="30" value="${esc(cfg.cachBN)}"> phút ·
          Sáng <input class="cf-t" data-k="sang0" value="${esc(cfg.sang[0])}">-<input class="cf-t" data-k="sang1" value="${esc(cfg.sang[1])}">
          Chiều <input class="cf-t" data-k="chieu0" value="${esc(cfg.chieu[0])}">-<input class="cf-t" data-k="chieu1" value="${esc(cfg.chieu[1])}"></div>
        ${cfg.groups.map(g => `<div class="cf-g"><b>${esc(g.ten)}</b> ${g.staff.map(id => {
          const fav = cfg.mayCuaNguoi[id] || {};
          const mt = Object.entries(fav).map(([t, m]) => (mays.find(x => x.id === m) || {}).ten || m).join(', ');
          return `<span class="cf-p" title="${esc(staffName(id))}${mt ? ' - máy quen: ' + esc(mt) : ''}">${esc(shortName(id))}${mt ? ' 🔌' : ''} <a data-g="${g.id}" data-rm="${esc(id)}">✕</a></span>`;
        }).join(' ')}
          <select data-add="${g.id}"><option value="">+ thêm người</option>${opts}</select></div>`).join('')}
        <table class="cf-rules"><tr><th>Dịch vụ (tên chứa)</th><th>Phút</th><th>Nghỉ</th><th>Nhóm</th><th>Từ giờ</th></tr>
        ${cfg.rules.map((r, i) => `<tr><td title="Loại máy: ${esc((r.may || []).join(', ') || 'không cần')}${r.chung ? ' · 1 người làm nhiều BN cùng lúc' : ''}">${esc(r.re)}</td>
          <td><input type="number" data-r="${i}" data-f="dur" value="${r.dur}"></td><td><input type="number" data-r="${i}" data-f="nghi" value="${r.nghi}"></td>
          <td><select data-r="${i}" data-f="group">${cfg.groups.map(g => `<option value="${g.id}"${g.id === r.group ? ' selected' : ''}>${esc(g.ten)}</option>`).join('')}</select></td>
          <td><input data-r="${i}" data-f="tu" value="${esc(r.tu || '')}" placeholder="${esc(cfg.sang[0])}"></td></tr>`).join('')}</table>
        ${cfg.rules.map((r, i) => r.me ? `<div class="cf-me"><b>🫕 Mẻ ${esc(r.re)} cố định</b> (tối đa ${r.me} ca/mẻ, tính cả ca đã chốt):
          giờ bắt đầu các mẻ <input class="cf-meslots" data-r="${i}" data-f="meCoDinh" value="${esc(r.meCoDinh || '')}" placeholder="để trống = tự xếp theo giờ chỉ định" style="width:220px"
            title="Cách nhau dấu phẩy. VD: 07:52, 09:53, 11:54, 13:55. Đủ hay chưa đủ ${r.me} ca, mẻ vẫn chạy đúng giờ này">
          · vào mẻ bắt đầu sau giờ y lệnh ít nhất <input type="number" data-r="${i}" data-f="meCach" min="1" max="60" value="${esc(r.meCach || 4)}"> phút
          <div style="color:#555">${meSlots(r).length ? meSlots(r).map((s, k, a) => `Mẻ ${k + 1}: ${hm(s)}-${hm(s + r.dur)} nhận y lệnh ${k ? `${hm(a[k - 1] - (+r.meCach || 4) + 1)}` : 'đến'} ${k ? '-' : ''} ${hm(s - (+r.meCach || 4))}`).join(' · ') : 'Đang tự xếp mẻ theo giờ chỉ định'}</div></div>` : '').join('')}
        <div class="cf-mau"><b>📝 Trình tự thủ thuật:</b>
          <label title="Khi chốt: ô 'Trình tự thủ thuật phẫu thuật' đang trống thì điền nguyên mẫu của dịch vụ đó"><input type="checkbox" class="cf-dientt"${cfg.dienTrinhTu !== false ? ' checked' : ''}> Tự điền khi chốt</label>
          · học từ <input type="date" class="cf-mtu" value="2026-11-01"> đến <input type="date" class="cf-mden" value="${(() => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; })()}">
          <button type="button" class="cf-mlearn" title="Đọc các ca đã chốt trong khoảng ngày, mỗi dịch vụ lấy nội dung trình tự dùng nhiều nhất">Học mẫu</button>
          <button type="button" class="cf-mview">Xem mẫu (${Object.keys(mauCache).length})</button></div>
        <div class="cf-mlist" style="display:none"></div>
        <div class="cf-btns"><button type="button" class="cf-learn" title="Đọc các ca đã chốt 3 ngày gần nhất: ai làm nhóm nào, dùng máy nào">📚 Học từ lịch sử</button>
          <button type="button" class="cf-json">Nâng cao (JSON)</button> <button type="button" class="cf-reset">Mặc định</button></div>
        <textarea class="cf-jtxt" style="display:none"></textarea>`;
    };
    $('.ct-cfgbtn').addEventListener('click', async () => {
      const box = $('.ct-cfg');
      if (box.style.display === 'block') { box.style.display = 'none'; return; }
      await staffList().catch(() => {});
      renderCfg(); box.style.display = 'block';
    });
    $('.ct-cfg').addEventListener('change', e => {
      const t = e.target;
      if (t.classList.contains('cf-sau')) cfg.sauChiDinh = Math.max(1, +t.value || 8);
      else if (t.classList.contains('cf-bn')) cfg.cachBN = Math.max(0, +t.value || 0);
      else if (t.classList.contains('cf-dientt')) cfg.dienTrinhTu = t.checked;
      else if (t.classList.contains('cf-mtu') || t.classList.contains('cf-mden')) return;
      else if (t.classList.contains('cf-t')) {
        if (toMin(t.value) == null) { t.value = ''; return; }
        const k = t.dataset.k; (k.startsWith('sang') ? cfg.sang : cfg.chieu)[+k.slice(-1)] = t.value.trim();
      } else if (t.dataset.add) {
        const g = groupOf(t.dataset.add);
        if (t.value && g && !g.staff.includes(t.value)) g.staff.push(t.value);
        renderCfg();
      } else if (t.dataset.r != null) {
        const r = cfg.rules[+t.dataset.r]; const f = t.dataset.f;
        if (f === 'meCoDinh') { r.meCoDinh = meSlots({ meCoDinh: t.value }).map(hm).join(', '); renderCfg(); }
        else if (f === 'meCach') { r.meCach = Math.min(60, Math.max(1, +t.value || 4)); renderCfg(); }
        else r[f] = f === 'dur' || f === 'nghi' ? Math.max(0, +t.value || 0) : f === 'tu' ? (toMin(t.value) == null ? undefined : t.value.trim()) : t.value;
      } else if (t.classList.contains('cf-jtxt')) {
        try { const c = JSON.parse(t.value); if (!c.groups || !c.rules) throw new Error('thiếu groups/rules'); cfg = Object.assign(JSON.parse(JSON.stringify(DEFAULT_CFG)), c); renderCfg(); status('Đã áp dụng cấu hình JSON'); }
        catch (err) { status('JSON lỗi: ' + err.message); return; }
      }
      saveCfg(); renderStaff(); disarm();
    });
    $('.ct-cfg').addEventListener('click', async e => {
      const t = e.target;
      if (t.dataset.rm) { const g = groupOf(t.dataset.g); if (g) g.staff = g.staff.filter(x => x !== t.dataset.rm); saveCfg(); renderCfg(); renderStaff(); }
      else if (t.classList.contains('cf-mview')) {
        const box = $('.cf-mlist');
        if (box.style.display === 'block') { box.style.display = 'none'; return; }
        const list = Object.entries(mauCache).sort((a, b) => b[1].total - a[1].total);
        box.innerHTML = list.length ? list.map(([md, m]) => `<details><summary><b>${esc(m.ten)}</b> <small>(mã ${esc(md)} · mẫu dùng ${m.n}/${m.total} ca${m.kieu > 1 ? `, có ${m.kieu} kiểu nội dung` : ''}${m.empty ? `, ${m.empty} ca để trống` : ''})</small></summary><div class="cf-mhtml">${safeHtml(m.html)}</div></details>`).join('')
          : '<i>Chưa có mẫu - bấm "Học mẫu".</i>';
        box.style.display = 'block';
      } else if (t.classList.contains('cf-mlearn')) {
        if (running) return;
        const tu = $('.cf-mtu').value, den = $('.cf-mden').value;
        if (!tu || !den || tu > den) { status('Chọn khoảng ngày học mẫu (từ <= đến).'); return; }
        running = true; stop = false; busyUi(true); t.disabled = true;
        try {
          log(`📝 Học mẫu trình tự thủ thuật ${tu} -> ${den} (cả viện)...`);
          prog(0, 1, 'Học mẫu');
          const r = await learnMau(tu, den, log, (a, b, n) => { status(`Đang đọc ngày ${a}/${b} - ${n} ca đã chốt...`); prog(a, b, 'Học mẫu - ngày'); });
          progEnd('Học mẫu xong');
          const noTxt = Object.values(r.by).filter(o => !Object.keys(o.txt).length).map(o => o.ten);
          log(`✅ Đọc ${r.n} ca đã chốt: có mẫu cho ${r.k} dịch vụ.${noTxt.length ? ` Dịch vụ chưa từng ghi trình tự: ${noTxt.join(', ')}.` : ''}`);
          notify(`Học mẫu thành công: ${r.k} dịch vụ`);
          status(''); renderCfg();
        } catch (err) { log('❌ ' + err.message); } finally { running = false; busyUi(false); t.disabled = false; }
      } else if (t.classList.contains('cf-json')) { const a = $('.cf-jtxt'); a.style.display = a.style.display === 'none' ? 'block' : 'none'; a.value = JSON.stringify(cfg, null, 1); }
      else if (t.classList.contains('cf-reset')) {
        if (!t.dataset.armed) { t.dataset.armed = '1'; t.textContent = 'Bấm lại để về mặc định'; setTimeout(() => { delete t.dataset.armed; t.textContent = 'Mặc định'; }, 5000); return; }
        cfg = JSON.parse(JSON.stringify(DEFAULT_CFG)); saveCfg(); renderCfg(); renderStaff();
      } else if (t.classList.contains('cf-learn')) {
        if (running) return;
        running = true; stop = false; busyUi(true); t.disabled = true;
        try { log('📚 Học từ các ca đã chốt...'); const n = await learn(null, log); log(`✅ Đã học từ ${n} ngày. Kiểm tra lại nhóm người làm bên dưới.`); notify(`Học từ lịch sử thành công (${n} ngày)`); renderCfg(); renderStaff(); }
        catch (err) { log('❌ ' + err.message); } finally { running = false; busyUi(false); t.disabled = false; }
      }
    });

    // Danh sách dịch vụ
    const fmtRow = (x, i) => {
      const j = x.j || x;
      const r = x.rule || ruleOf(j.ten);
      const mays = mayList();
      const ppl = r ? (groupOf(r.group)?.staff || []).filter(isActive) : [];
      const pOpts = [...new Set([...ppl, ...(x.p && !ppl.includes(x.p) ? [x.p] : [])])].map(id => `<option value="${esc(id)}"${id === x.p ? ' selected' : ''}>${esc(shortName(id))}</option>`).join('');
      const mOpts = `<option value="0">-</option>` + mays.filter(m => !r || !(r.may || []).length || r.may.includes(m.type) || m.id === x.may)
        .map(m => `<option value="${m.id}"${m.id === x.may ? ' selected' : ''}>${esc(m.ten)}</option>`).join('');
      const planned = x.bd != null || x.err;
      // DC vòng ngoài (cấy chỉ): mặc định người chọn lần trước
      let dcSel = '';
      if (r && r.dcNgoai && x.bd != null) {
        if (x.dc == null) x.dc = cfg.dcNgoaiMd || '';
        const ds = dcCands();
        if (x.dc && !ds.some(s => s.id === x.dc)) ds.push({ id: x.dc, ten: staffName(x.dc) });
        dcSel = `<br><select class="ct-dc" title="DC vòng ngoài (ghi vào ô &quot;DC vòng ngoài&quot; của kết quả)"><option value="">DC ngoài: -</option>${ds.map(s => `<option value="${esc(s.id)}"${s.id === x.dc ? ' selected' : ''}>DC: ${esc(shortName(s.id))}</option>`).join('')}</select>`;
      }
      return `<tr data-i="${i}"><td><input type="checkbox" class="ct-ck"${x.ck ? ' checked' : ''}></td>
        <td class="ct-bn" title="${esc(j.bn.MABENHNHAN)} · ${esc(j.bn.TENKHOA)}">${esc(j.bn.TENBENHNHAN)}</td>
        <td title="${esc(r ? `${r.dur} phút` : 'chưa có quy tắc')}">${esc(j.ten)}</td><td class="ct-cd">${esc(String(j.cdTxt).slice(11, 16))}</td>
        ${planned ? `<td><select class="ct-p">${pOpts || '<option value="">?</option>'}</select>${dcSel}</td><td><select class="ct-m">${mOpts}</select></td>
        <td><input class="ct-bd" value="${x.bd != null ? hm(x.bd) : ''}"> ${x.kt != null ? hm(x.kt) : ''}</td>` : '<td colspan="3"></td>'}
        </tr><tr class="ct-msg" data-m="${i}"><td></td><td colspan="6"></td></tr>`;
    };
    const inKhoa = x => { const k = $('.ct-khoa').value; return !k || x.j.bn.TENKHOA === k; };
    const filtered = () => { const q = low($('.ct-find').value.trim()); return plan.map((x, i) => [x, i]).filter(([x]) => inKhoa(x) && (!q || low(x.j.bn.TENBENHNHAN + ' ' + x.j.ten).includes(q))); };
    // Ca ĐÃ chốt (chỉ xem): lọc theo khoa + ô tìm, sắp theo giờ BĐ
    const showDone = () => $('.ct-showdone').checked;
    const doneList = () => {
      if (!day || !showDone()) return [];
      const q = low($('.ct-find').value.trim());
      return day.done.map((j, k) => [j, k]).filter(([j]) => inKhoa({ j }) && (!q || low(j.bn.TENBENHNHAN + ' ' + j.ten).includes(q)))
        .sort((a, b) => (a[0].bd ?? 1e9) - (b[0].bd ?? 1e9) || String(a[0].bn.TENBENHNHAN).localeCompare(String(b[0].bn.TENBENHNHAN), 'vi'));
    };
    const mayTen = id => (id && id !== '0') ? ((mayList().find(m => m.id === String(id)) || {}).ten || String(id)) : '-';
    const fmtDone = (j, k) => `<tr class="ct-done" data-d="${k}"><td title="Đã chốt - tick để Hủy kết quả (HIS hủy cả phiếu)"><input type="checkbox" class="ct-dck"${huyPick.has(j.bn.SO_PHIEU) ? ' checked' : ''}></td>
        <td class="ct-bn" title="${esc(j.bn.MABENHNHAN)} · ${esc(j.bn.TENKHOA)}">${esc(j.bn.TENBENHNHAN)}</td><td>${esc(j.ten)}</td>
        <td class="ct-cd">${esc(String(j.cdTxt).slice(11, 16))}</td><td title="${esc(staffName(j.p))}">${esc(j.p ? shortName(j.p) : '?')}</td>
        <td>${esc(mayTen(j.may))}</td><td>${j.bd != null ? hm(Math.floor(j.bd)) : '?'} - ${j.kt != null ? hm(Math.floor(j.kt)) : '?'}</td>
        </tr><tr class="ct-msg" data-dm="${k}"><td></td><td colspan="6"></td></tr>`;
    // lỗi của ca đã chốt (validate tạo đối tượng riêng cho ca cũ -> tra theo dịch vụ j)
    const doneIssues = iss => { const m = new Map(); for (const [x, v] of iss) if (x.old) m.set(x.j, v); return m; };
    const renderList = () => {
      if (!day) { $('.ct-list').innerHTML = '<div class="ct-muted">Chọn ngày rồi bấm "Tải DS".</div>'; return; }
      const rows = filtered(), dn = doneList();
      const nTreo = (day.treo || []).filter(sp => { const d = day.done.find(x => x.bn.SO_PHIEU === sp); return d && inKhoa({ j: d }); }).length;
      const treoTr = nTreo ? `<tr class="ct-sec" style="background:#fdecea;color:#b71c1c"><td colspan="7">⚠ ${nTreo} phiếu đã chốt hết dịch vụ nhưng chưa "Lưu thông tin" (HIS vẫn để ở DS chưa thực hiện) - bấm "Chốt" để lưu lại, giữ giờ đã chốt${showDone() ? '' : '. Tick "Hiện ca đã chốt" để xem'}</td></tr>` : '';
      $('.ct-list').innerHTML = rows.length || dn.length || nTreo ? `<table class="ct-tb"><tr><th></th><th>Bệnh nhân</th><th>Dịch vụ</th><th>Chỉ định</th><th>Người làm</th><th>Máy</th><th>BĐ - KT</th></tr>${treoTr}
        ${rows.length ? rows.map(([x, i]) => fmtRow(x, i)).join('') : '<tr><td></td><td colspan="6" class="ct-muted">Không có dịch vụ chưa chốt.</td></tr>'}
        ${dn.length ? `<tr class="ct-sec"><td colspan="7">✔ Đã chốt: ${dn.length} dịch vụ (tick ô đầu dòng để Hủy kết quả)</td></tr>${dn.map(([j, k]) => fmtDone(j, k)).join('')}` : ''}</table>`
        : `<div class="ct-muted">Không có dịch vụ chưa chốt.${day.done.length && !showDone() ? ' Tick "Hiện ca đã chốt" để xem lại ' + day.done.length + ' ca đã chốt.' : ''}</div>`;
      showIssues(); count();
      $('.ct-xls').disabled = !plan.some(x => x.ck && (x.bd != null || x.err)) && !dn.length;
    };
    const showIssues = () => {
      if (!day) return;
      const iss = validate(plan.filter(x => x.ck && x.bd != null), day);
      const di = doneIssues(iss);
      panel.querySelectorAll('.ct-msg').forEach(tr => {
        if (tr.dataset.dm != null) {
          const dd = day.done[+tr.dataset.dm];
          const m = [...new Set(di.get(dd) || [])];
          if ((day.treo || []).includes(dd.bn.SO_PHIEU)) m.unshift('Phiếu chưa "Lưu thông tin" - HIS vẫn để ở DS chưa thực hiện -> bấm "Chốt" để lưu lại (giữ giờ đã chốt)');
          tr.cells[1].textContent = m.join(' · ');
          tr.style.display = m.length ? '' : 'none';
          tr.previousElementSibling.classList.toggle('bad', !!m.length);
          return;
        }
        const x = plan[+tr.dataset.m]; const m = [x.err, x.warn, ...(iss.get(x) || [])].filter(Boolean);
        tr.cells[1].textContent = m.join(' · ');
        tr.style.display = m.length ? '' : 'none';
        tr.previousElementSibling.classList.toggle('bad', !!(x.err || iss.get(x)));
      });
      return iss;
    };
    const count = () => { const c = plan.filter(x => x.ck).length; $('.ct-count').textContent = day ? `${c}/${plan.length} dịch vụ chưa chốt · ${day.done.length} đã chốt` : ''; };
    $('.ct-find').addEventListener('input', renderList);
    $('.ct-showdone').addEventListener('change', renderList);
    // Chọn tất cả: BỎ QUA dòng Xếp lịch không xếp được (x.err - dòng đỏ, VD hết mẻ / chưa chọn người trực) -> Chốt không bị chặn
    $('.ct-all').addEventListener('change', e => {
      const on = e.target.checked, vis = new Set(filtered().map(([, i]) => i));
      let bo = 0;
      plan.forEach((x, i) => { if (!vis.has(i)) return; x.ck = on && !x.err; if (on && x.err) bo++; });
      renderList(); disarm();
      if (bo) status(`Đã bỏ chọn ${bo} dịch vụ không xếp lịch được (dòng đỏ) - sửa giờ/người tay rồi tick lại nếu cần.`);
    });
    $('.ct-list').addEventListener('change', e => {
      if (e.target.classList.contains('ct-dck')) {
        const j = day.done[+e.target.closest('tr[data-d]').dataset.d];
        if (e.target.checked) huyPick.add(j.bn.SO_PHIEU); else huyPick.delete(j.bn.SO_PHIEU);
        huyArmed = 0; $('.ct-huy').textContent = '🗑 Hủy đã chốt'; $('.ct-huy').classList.remove('armed');
        renderList(); return;
      }
      const tr = e.target.closest('tr[data-i]'); if (!tr) return;
      const x = plan[+tr.dataset.i];
      if (e.target.classList.contains('ct-ck')) x.ck = e.target.checked;
      else if (e.target.classList.contains('ct-p')) x.p = e.target.value;
      else if (e.target.classList.contains('ct-dc')) {
        x.dc = e.target.value;
        if (x.dc) { cfg.dcNgoaiMd = x.dc; saveCfg(); }
        // các ca cấy chỉ khác chưa chọn DC -> lấy luôn người này
        plan.forEach(y => { if (y !== x && y.rule && y.rule.dcNgoai && y.bd != null && !y.dc && x.dc) y.dc = x.dc; });
        renderList();
      }
      else if (e.target.classList.contains('ct-m')) x.may = e.target.value;
      else if (e.target.classList.contains('ct-bd')) {
        const m = toMin(e.target.value);
        if (m == null) { e.target.value = x.bd != null ? hm(x.bd) : ''; return; }
        x.bd = m; x.kt = m + (x.rule ? x.rule.dur : 15); x.err = '';
        e.target.nextSibling.textContent = ' ' + hm(x.kt);
      }
      if (!e.target.classList.contains('ct-ck')) luuLich(); // sửa tay người/máy/giờ -> nhớ lịch mới
      showIssues(); count(); disarm();
    });

    const load = async ev => { // ev: bấm nút Tải DS (gọi nội bộ sau Hủy / Kiểm tra thì không thông báo)
      if (running) return;
      running = true; stop = false; busyUi(true); disarm();
      $('.ct-log').innerHTML = '';
      try {
        await staffList().catch(() => {});
        const iso = $('.ct-day').value;
        if (!iso) throw new Error('Chọn ngày');
        status('Đang tải...');
        // tải cả viện: người/máy dùng chung giữa các khoa -> lịch bận phải tính đủ; khoa chỉ để lọc hiển thị
        prog(0, 1, 'Tải DS');
        day = await loadDay(iso, null, (a, b) => { status(`Đang tải ${a}/${b} BN...`); prog(a, b, 'Tải DS - BN'); });
        // giờ y lệnh của các BÁC SĨ có trong nhóm làm thủ thuật (BN nội trú của khoa)
        const docs = [...new Set(cfg.groups.flatMap(g => g.staff))].filter(id => staffOf(id)?.bs);
        day.yl = new Map();
        if (docs.length) {
          try {
            day.yl = await ylenhTimes(iso, day.dmy, mainKhoa(), docs, (a, b) => { status(`Đang đọc giờ y lệnh của bác sĩ ${a}/${b} BN nội trú...`); prog(a, b, 'Đọc giờ y lệnh - BN'); });
            const nyl = [...day.yl.values()].reduce((k, a) => k + a.length, 0);
            log(`Giờ y lệnh của ${docs.length} bác sĩ (lập tờ ĐT + chỉ định CLS, BN nội trú của khoa): ${nyl} lần - không xếp thủ thuật đè lên.`);
          } catch (e) { log('⚠ Không đọc được giờ y lệnh của bác sĩ: ' + e.message); }
        }
        // Nhóm người làm trống (lần đầu / cấu hình mất) -> tự học từ các ngày gần nhất có ca đã chốt (thiếu ngày thì lùi tiếp, tối đa 10 ngày)
        if (!cfg.groups.some(g => g.staff.length)) {
          try { log('📚 Nhóm người làm đang trống - tự học từ các ca đã chốt gần đây...'); const n = await learn(null, log); log(`✅ Đã học từ ${n} ngày - kiểm tra nhóm người làm và chọn người trực.`); }
          catch (e) { log('⚠ Tự học từ lịch sử: ' + e.message); }
        }
        plan = day.items.map(j => ({ j, rule: ruleOf(j.ten), p: '', may: j.mayHis, bd: null, kt: null, ck: false }));
        // dịch vụ đã xếp lịch ở lần chạy trước mà chưa chốt được (bị ngắt / lỗi) -> lấy lại đúng người/máy/giờ đã xếp
        {
          const cu = await docLich(iso);
          const lai = [];
          for (const x of plan) {
            const s = cu[lichKey(x.j)];
            if (s && s.bd != null && s.p) { Object.assign(x, { p: s.p, may: s.may || x.may, bd: s.bd, kt: s.kt, ck: true, luu: true }, s.dc ? { dc: s.dc } : {}); lai.push(x); }
          }
          if (lai.length) {
            log(`↺ ${lai.length} dịch vụ đã xếp lịch ở lần chạy trước nhưng CHƯA chốt được - giữ nguyên giờ đã xếp, đã tick sẵn (bấm "Chốt" để chốt lại):`);
            lai.forEach(x => log(`   · ${x.j.bn.TENBENHNHAN} · ${x.j.ten} · ${hm(x.bd)}-${hm(x.kt)} · ${shortName(x.p)}`));
          }
        }
        if (day.treo.length) {
          log(`⚠ ${day.treo.length} phiếu đã chốt HẾT dịch vụ nhưng chưa "Lưu thông tin" (HIS vẫn để ở DS chưa thực hiện) - bấm "Chốt" để lưu lại với giờ đã chốt:`);
          day.treo.forEach(sp => { const ds = day.done.filter(d => d.bn.SO_PHIEU === sp); log(`   · ${ds[0].bn.TENBENHNHAN} (phiếu ${sp}): ${ds.map(d => `${d.ten} ${hm(Math.floor(d.bd))}`).join(', ')}`); });
        }
        const kh = new Set([...day.items, ...day.done].map(j => j.bn.TENKHOA).filter(Boolean));
        const cur = $('.ct-khoa').value || khoaSaved || ([...kh].find(k => /y học cổ truyền/i.test(k)) || '');
        $('.ct-khoa').innerHTML = '<option value="">(tất cả)</option>' + [...kh].sort().map(k => `<option value="${esc(k)}"${k === cur ? ' selected' : ''}>${esc(k)}</option>`).join('');
        log(`Ngày ${day.dmy}: ${day.items.length} dịch vụ chưa chốt, ${day.done.length} đã chốt (cả viện).`);
        const st = saiTenList(day);
        if (st.length) log(`⚠ ${st.length} ca đã chốt bị HIS ghi tên thủ thuật viên = user đăng nhập (${st.map(d => `${d.bn.TENBENHNHAN} · ${d.ten}`).join('; ')}) - bấm "Chốt" để lưu lại tên đúng.`);
        const cs = caCanSua(day, '', $('.ct-khoa').value);
        if (cs.length) {
          log(`⚠ ${cs.length} ca ĐÃ CHỐT cần sửa - bấm "Chốt" (không tick dịch vụ nào) để tự sửa; gõ tên BN vào ô Lọc để chỉ sửa BN đó:`);
          cs.forEach(e => log(`   · ${e.d.bn.TENBENHNHAN} · ${e.d.ten} (${hm(e.d.bd ?? 0)}): ${e.ly.join('; ')}${e.p !== e.d.p ? ` -> đổi sang ${shortName(e.p)}` : ''}`));
        }
        if (ev instanceof Event) notify(`Tải DS ngày ${day.dmy} xong: ${day.items.length} chưa chốt, ${day.done.length} đã chốt`);
        if (isWeekend(iso)) log('⚠ Thứ 7/Chủ nhật: theo lịch sử, khoa chỉ sắc thuốc, không làm thủ thuật - các thủ thuật xếp hôm nay sẽ có cảnh báo.');
        renderStaff();
        renderList(); status(''); progEnd('Tải DS xong');
      } catch (e) { status('❌ ' + e.message); progEnd('Tải DS lỗi'); } finally { running = false; busyUi(false); }
    };
    $('.ct-load').addEventListener('click', load);
    $('.ct-day').addEventListener('change', () => { day = null; plan = []; renderList(); disarm(); });
    let khoaSaved = '';
    try { chrome.storage.local.get('chotTtptKhoa', r => { khoaSaved = (r && r.chotTtptKhoa) || ''; }); } catch (_) {}
    $('.ct-khoa').addEventListener('change', () => {
      khoaSaved = $('.ct-khoa').value;
      try { chrome.storage.local.set({ chotTtptKhoa: khoaSaved }); } catch (_) {}
      plan.forEach(x => { if (!inKhoa(x)) x.ck = false; });
      renderList(); disarm();
    });

    $('.ct-plan').addEventListener('click', () => {
      if (!day) { status('Bấm "Tải DS" trước.'); return; }
      const picked = plan.filter(x => x.ck);
      if (!picked.length) { status('Tick chọn dịch vụ cần chốt.'); return; }
      // dịch vụ lấy lại lịch của lần chạy trước (x.luu) GIỮ NGUYÊN giờ: coi như ca đã có để xếp các dịch vụ khác tránh ra
      const giu = picked.filter(x => x.luu && x.bd != null && x.p);
      const moi = picked.filter(x => !giu.includes(x));
      const dayX = giu.length ? Object.assign({}, day, { done: [...day.done, ...giu.map(x => Object.assign({}, x.j, { p: x.p, may: x.may, bd: x.bd, kt: x.kt }))] }) : day;
      const res = moi.length ? schedule(dayX, moi.map(x => x.j)) : [];
      const we = isWeekend(day.iso);
      for (const r of res) {
        const x = plan.find(y => y.j === r.j);
        const warn = [r.warn, we && r.rule && !r.rule.me && !r.err ? 'Cuối tuần khoa thường không làm thủ thuật (chỉ sắc thuốc)' : ''].filter(Boolean).join(' · ');
        Object.assign(x, { p: r.p, may: r.may !== '0' ? r.may : x.may, bd: r.bd, kt: r.kt, err: r.err, warn });
      }
      renderList(); disarm();
      // Số ca từng mẻ sắc cố định (đã chốt + vừa xếp)
      for (const rr of cfg.rules.filter(r => r.me && meSlots(r).length)) {
        const all = [...day.done.filter(d => ruleOf(d.ten) === rr), ...plan.filter(x => x.ck && x.bd != null && ruleOf(x.j.ten) === rr)];
        if (!all.length) continue;
        log(`🫕 Mẻ ${rr.re} ngày ${day.dmy}: ` + meSlots(rr).map(s => {
          const c = day.done.filter(d => ruleOf(d.ten) === rr && d.bd != null && Math.floor(d.bd) === s).length;
          const n = plan.filter(x => x.ck && x.bd === s && ruleOf(x.j.ten) === rr).length;
          return `${hm(s)}-${hm(s + rr.dur)}: ${c + n}/${rr.me}${n ? ` (xếp mới ${n})` : ''}`;
        }).join(' · '));
      }
      luuLich();
      const bad = res.filter(r => r.err).length;
      status(`Đã xếp ${res.length - bad}/${res.length} dịch vụ${bad ? ` · ${bad} không xếp được (dòng đỏ)` : ''}${giu.length ? ` · giữ nguyên giờ ${giu.length} dịch vụ đã xếp ở lần chạy trước` : ''}. Xem lại, sửa nếu cần rồi bấm "Chốt".`);
      notify(bad ? `Xếp lịch: ${res.length - bad}/${res.length} dịch vụ, ${bad} không xếp được (dòng đỏ)` : `Xếp lịch thành công ${res.length} dịch vụ`, !bad);
    });

    // ---- Báo cáo máy: thời gian đã dùng / còn trống trong giờ hành chính (ca đã chốt + lịch đang xếp) ----
    const renderMay = () => {
      const box = $('.ct-mayrpt');
      if (!day) { box.innerHTML = '<div class="ct-muted">Bấm "Tải DS" trước.</div>'; return; }
      const mays = mayList();
      const S = [[toMin(cfg.sang[0]), toMin(cfg.sang[1])], [toMin(cfg.chieu[0]), toMin(cfg.chieu[1])]];
      const work = S.reduce((k, [a, b]) => k + b - a, 0);
      const now = new Date();
      const today = day.iso === `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
      const nowM = now.getHours() * 60 + now.getMinutes();
      const jobs = [
        ...day.done.map(j => ({ may: j.may, bd: j.bd, kt: j.kt, plan: 0 })),
        ...plan.filter(x => x.ck && x.bd != null && x.kt != null).map(x => ({ may: x.may, bd: x.bd, kt: x.kt, plan: 1 }))
      ].filter(j => j.may && j.may !== '0' && j.bd != null && j.kt != null);
      // gom theo MÃ máy (2 máy HIS trùng mã = 1 máy)
      const byCode = new Map();
      for (const m of mays) { if (!byCode.has(m.code)) byCode.set(m.code, { code: m.code, ids: [], ten: [], type: m.type, cap: m.cap }); const g = byCode.get(m.code); g.ids.push(m.id); if (!g.ten.includes(m.ten)) g.ten.push(m.ten); }
      const rows = [...byCode.values()].map(g => {
        const js = jobs.filter(j => g.ids.includes(j.may));
        const use = new Uint8Array(1440);
        // máy bận cả phút KT (ca sau trên cùng máy từ KT + 1)
        js.forEach(j => { for (let t = Math.max(0, Math.floor(j.bd)); t < Math.min(1440, Math.floor(j.kt) + 1); t++) use[t]++; });
        const free = [], from = today ? nowM : 0;
        let used = 0, freeAll = 0, freeLeft = 0;
        for (const [a, b] of S) {
          let s = null;
          for (let t = a; t <= b; t++) {
            const f = t < b && use[t] < g.cap;
            if (t < b) { if (f) { freeAll++; if (t >= from) freeLeft++; } else used++; }
            if (f && s == null) s = t;
            if (!f && s != null) { if (t - s >= 5) free.push([s, t]); s = null; }
          }
        }
        return { g, n: js.length, np: js.filter(j => j.plan).length, used, freeAll, freeLeft, free, big: Math.max(0, ...free.map(([a, b]) => b - a)) };
      }).sort((a, b) => a.g.type.localeCompare(b.g.type) || a.g.code.localeCompare(b.g.code, undefined, { numeric: true }));
      const typeTen = { cham: 'Châm cứu', dx: 'Điện xung', btl: 'Siêu âm/BTL', sac: 'Sắc thuốc', kd: 'Khí dung', den: 'Đèn', khac: 'Khác' };
      box.innerHTML = `<div class="ct-mayhead"><b>Máy ngày ${esc(day.dmy)}</b> · giờ hành chính ${esc(cfg.sang.join('-'))}, ${esc(cfg.chieu.join('-'))} (${work} phút)${today ? ` · bây giờ ${hm(nowM)}` : ''} · tính ca đã chốt + lịch đang xếp (chưa lưu)
          <span class="ct-mayx" title="Đóng">✕</span></div>
        <table class="ct-tb"><tr><th>Máy</th><th>Loại</th><th>Số ca</th><th>Đã dùng</th><th>${today ? 'Còn trống từ giờ' : 'Còn trống'}</th><th>Khoảng trống (≥5 phút)</th></tr>
        ${rows.map(r => `<tr${r.n ? '' : ' class="ct-muted"'}><td title="${esc(r.g.ten.join(' / '))}">${esc(r.g.ten[0])} <small>(${esc(r.g.code)})</small>${r.g.cap > 1 ? ` <small>${r.g.cap} BN/lượt</small>` : ''}</td>
          <td>${esc(typeTen[r.g.type] || r.g.type)}</td><td>${r.n}${r.np ? ` <small>(${r.np} đang xếp)</small>` : ''}</td>
          <td>${r.used}p · ${Math.round(r.used * 100 / work)}%</td><td><b>${today ? r.freeLeft : r.freeAll}p</b></td>
          <td class="ct-free">${r.free.filter(([, b]) => !today || b > nowM).map(([a, b]) => `${hm(today ? Math.max(a, nowM) : a)}-${hm(b)}`).join(', ') || '<i>hết</i>'}</td></tr>`).join('')}</table>`;
      box.style.display = 'block';
    };
    $('.ct-mayb').addEventListener('click', () => { const box = $('.ct-mayrpt'); if (box.style.display === 'block') { box.style.display = 'none'; return; } renderMay(); });
    $('.ct-mayrpt').addEventListener('click', e => { if (e.target.classList.contains('ct-mayx')) $('.ct-mayrpt').style.display = 'none'; });
    const mayRefresh = () => { if ($('.ct-mayrpt').style.display === 'block') renderMay(); };
    $('.ct-list').addEventListener('change', mayRefresh);
    $('.ct-plan').addEventListener('click', mayRefresh);
    $('.ct-load').addEventListener('click', () => { $('.ct-mayrpt').style.display = 'none'; });

    // Hủy kết quả các phiếu đã tick (bấm 2 lần trong 10 giây)
    $('.ct-huy').addEventListener('click', async () => {
      if (running) return;
      const btn = $('.ct-huy');
      if (!day || !huyPick.size) { status('Tick "Hiện ca đã chốt", tick ô đầu dòng các ca cần hủy rồi bấm "Hủy đã chốt".'); return; }
      const sps = [...huyPick];
      const svs = day.done.filter(j => huyPick.has(j.bn.SO_PHIEU));
      if (!huyArmed || Date.now() - huyArmed > 10000) {
        huyArmed = Date.now();
        btn.textContent = `Bấm lần nữa: hủy ${sps.length} phiếu`; btn.classList.add('armed');
        status(`HỦY KẾT QUẢ ${sps.length} phiếu (${svs.length} dịch vụ, HIS hủy cả phiếu):\n` +
          svs.map(j => `· ${j.bn.TENBENHNHAN} - ${j.ten}`).join('\n') + '\nBấm lại nút trong 10 giây để hủy.');
        return;
      }
      huyArmed = 0; btn.textContent = '🗑 Hủy đã chốt'; btn.classList.remove('armed');
      running = true; stop = false; busyUi(true); $('.ct-log').innerHTML = '';
      const lines = [];
      const lg = m => { lines.push(m); log(m); };
      const sum = { ok: 0, err: 0 };
      try {
        for (let i = 0; i < sps.length; i++) {
          if (stop) { lg('⛔ Đã dừng.'); break; }
          const sp = sps[i];
          const js = svs.filter(j => j.bn.SO_PHIEU === sp);
          status(`Đang hủy ${i + 1}/${sps.length}: ${js[0].bn.TENBENHNHAN}`);
          prog(i, sps.length, 'Hủy - phiếu');
          lg(`${i + 1}. ${js[0].bn.TENBENHNHAN} · ${js.map(j => j.ten).join(', ')}`);
          try {
            await huyPhieu(sp, day.dmy);
            // đọc lại: HIS hủy = đưa phiếu về DS "chưa thực hiện" + xóa cột kết quả của dịch vụ
            // (giờ BĐ/KT cũ vẫn còn trong chi tiết kết quả nên không dùng để kiểm tra)
            const [ds1, ds0] = await Promise.all([dsBenhNhan(day.iso, '1').catch(() => null), dsBenhNhan(day.iso, '0').catch(() => null)]);
            if (!ds1 || !ds0) throw new Error('Không đọc lại được danh sách để kiểm tra');
            if (ds1.some(r => r.SO_PHIEU === sp)) throw new Error('HIS chưa hủy: phiếu vẫn ở DS "đã thực hiện"');
            const r0 = ds0.find(r => r.SO_PHIEU === sp);
            if (!r0) throw new Error('Không thấy phiếu ở DS "chưa thực hiện" sau khi hủy - kiểm tra tay');
            const svs = await dsDichVu(r0, 0).catch(() => []);
            const left = js.filter(j => String((svs.find(s => String(s.MA_DV) === j.madv) || {}).KET_QUA || '').trim()).map(j => j.ten);
            if (left.length) throw new Error(`HIS chưa hủy: ${left.join(', ')} vẫn còn kết quả`);
            lg('  ✅ Đã hủy kết quả'); sum.ok++; huyPick.delete(sp);
          } catch (e) { sum.err++; lg('  ❌ ' + e.message); await closePopup().catch(() => {}); }
        }
        lg(`—— Hủy: ✅ ${sum.ok} | ❌ ${sum.err}`);
        progEnd(stop ? 'Đã dừng' : `Hủy xong ${sum.ok}/${sps.length}`);
        notify(sum.err ? `Hủy xong: ${sum.ok} thành công, ${sum.err} lỗi - xem nhật ký` : `Hủy thành công ${sum.ok} phiếu`, !sum.err && !stop);
      } finally { running = false; busyUi(false); status(''); }
      await ensureList(day.dmy, false).catch(() => {});
      await load();
      lines.forEach(m => log(m));
    });

    $('.ct-check').addEventListener('click', async () => {
      if (!day) await load();
      if (!day) return;
      $('.ct-log').innerHTML = '';
      const k = $('.ct-khoa').value;
      const iss = new Map([...validate([], day)].filter(([x]) => !k || x.j.bn.TENKHOA === k));
      log(`Kiểm tra ${day.done.filter(j => !k || j.bn.TENKHOA === k).length} ca đã chốt ngày ${day.dmy}${k ? ' - ' + k : ''}:`);
      if (!iss.size) { log('✅ Không thấy lỗi trùng người/máy/BN, thiếu máy, thiếu phút.'); return; }
      for (const [x, m] of iss) log(`❌ ${x.j.bn.TENBENHNHAN} · ${x.j.ten} · ${x.bd != null ? hm(x.bd) : '?'}-${x.kt != null ? hm(x.kt) : '?'} · ${shortName(x.p)}: ${[...new Set(m)].join('; ')}`);
      log(`—— ${iss.size} ca có vấn đề`);
    });

    // Xuất lịch đã xếp ra Excel: sheet "Lịch" theo giờ BĐ, sheet "Theo người" để phát cho từng người
    $('.ct-xls').addEventListener('click', () => {
      // lịch đang xếp + (nếu tick "Hiện ca đã chốt") các ca đã chốt
      const list = [...plan.filter(x => x.ck && (x.bd != null || x.err)),
        ...doneList().map(([j]) => ({ j, p: j.p, may: j.may, bd: j.bd != null ? Math.floor(j.bd) : null, kt: j.kt != null ? Math.floor(j.kt) : null, done: true }))];
      if (!list.length) { status('Bấm "Xếp lịch" trước (hoặc tick "Hiện ca đã chốt").'); return; }
      const iss = showIssues() || new Map();
      const di = doneIssues(iss);
      const mays = mayList();
      const row = x => {
        const j = x.j;
        const note = [x.err, x.warn, ...new Set((x.done ? di.get(j) : iss.get(x)) || [])].filter(Boolean).join('; ');
        return [x.done ? 'Đã chốt' : 'Đang xếp', j.bn.MABENHNHAN || '', j.bn.TENBENHNHAN || '', j.bn.TENKHOA || '', j.ten || '', String(j.cdTxt || '').slice(11, 16),
          x.p ? staffName(x.p) : '', (x.may && x.may !== '0') ? ((mays.find(m => m.id === String(x.may)) || {}).ten || x.may) : '',
          x.bd != null ? hm(x.bd) : '', x.kt != null ? hm(x.kt) : '', x.bd != null && x.kt != null ? x.kt - x.bd : '', note];
      };
      const head = ['STT', 'Trạng thái', 'Mã BN', 'Bệnh nhân', 'Khoa', 'Dịch vụ', 'Giờ chỉ định', 'Người làm', 'Máy', 'Bắt đầu', 'Kết thúc', 'Số phút', 'Ghi chú'];
      const byTime = [...list].sort((a, b) => (a.bd ?? 1e9) - (b.bd ?? 1e9) || String(a.j.bn.TENBENHNHAN).localeCompare(String(b.j.bn.TENBENHNHAN), 'vi'));
      const byPerson = [...list].sort((a, b) => (!a.p - !b.p) || String(a.p ? staffName(a.p) : '').localeCompare(String(b.p ? staffName(b.p) : ''), 'vi') || (a.bd ?? 1e9) - (b.bd ?? 1e9));
      const aoa = arr => [[`LỊCH THỦ THUẬT NGÀY ${day.dmy}`], [], head, ...arr.map((x, i) => [i + 1, ...row(x)])];
      const fname = `Lich_thu_thuat_${day.iso}.xlsx`;
      const lib = typeof XLSX !== 'undefined' ? XLSX : window.XLSX;
      const dl = (blob, name) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500); };
      if (lib && lib.utils && lib.write) {
        const wb = lib.utils.book_new();
        const cols = [5, 10, 12, 24, 22, 34, 9, 24, 18, 8, 8, 7, 50].map(wch => ({ wch }));
        for (const [name, arr] of [['Lịch', byTime], ['Theo người', byPerson]]) {
          const ws = lib.utils.aoa_to_sheet(aoa(arr));
          ws['!cols'] = cols; ws['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: head.length - 1 } }];
          ws['!autofilter'] = { ref: lib.utils.encode_range({ s: { r: 2, c: 0 }, e: { r: 2 + arr.length, c: head.length - 1 } }) };
          lib.utils.book_append_sheet(wb, ws, name);
        }
        dl(new Blob([lib.write(wb, { bookType: 'xlsx', type: 'array' })], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), fname);
      } else {
        const csv = aoa(byTime).map(r => r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
        dl(new Blob([String.fromCharCode(0xFEFF) + csv], { type: 'text/csv;charset=utf-8' }), fname.replace(/xlsx$/, 'csv'));
      }
      status(`Đã xuất ${list.length} dịch vụ ra ${fname}.`);
    });

    $('.ct-stop').addEventListener('click', () => { stop = true; status('Đang dừng sau dịch vụ hiện tại...'); });

    $('.ct-go').addEventListener('click', async () => {
      if (running || !day) { if (!day) status('Bấm "Tải DS" trước.'); return; }
      const list = plan.filter(x => x.ck);
      // Ca ĐÃ CHỐT cần sửa (xem caCanSua) - chỉ khi KHÔNG tick dịch vụ nào để chốt (sửa xong mới Xếp lịch ca mới).
      // Có chữ trong ô "Lọc" thì chỉ sửa ca khớp.
      const loc = low($('.ct-find').value || '').trim();
      const suaCa = list.length ? [] : caCanSua(day, loc, $('.ct-khoa').value);
      const saiTen = saiTenList(day).filter(d => !suaCa.some(e => e.d === d));
      // phiếu đã chốt hết dịch vụ nhưng chưa "Lưu thông tin" (vẫn ở DS chưa thực hiện) -> lưu lại với giờ đã chốt
      const kh0 = $('.ct-khoa').value;
      const treo = (day.treo || []).map(sp => day.done.find(d => d.bn.SO_PHIEU === sp)).filter(d => d && (!kh0 || d.bn.TENKHOA === kh0) && (!loc || low(d.bn.TENBENHNHAN).includes(loc)));
      if (!list.length && !saiTen.length && !suaCa.length && !treo.length) { status('Tick chọn dịch vụ cần chốt.'); return; }
      if (list.some(x => x.bd == null)) { status('Có dịch vụ chưa xếp giờ - bấm "Xếp lịch" trước.'); return; }
      const iss = showIssues();
      const bad = list.filter(x => x.err || iss.get(x) || !x.p);
      if (bad.length) { status(`Còn ${bad.length} dịch vụ lỗi (dòng đỏ) - sửa hoặc bỏ tick rồi chốt lại.`); return; }
      if (!armed || Date.now() - armed > 10000) {
        armed = Date.now();
        $('.ct-go').textContent = list.length ? `Bấm lần nữa: chốt ${list.length} dịch vụ${treo.length ? ` + ${treo.length} phiếu chưa Lưu thông tin` : ''}`
          : `Bấm lần nữa: sửa ${saiTen.length + suaCa.length + treo.length} ca/phiếu đã chốt`;
        $('.ct-go').classList.add('armed');
        status(`Chốt ${list.length} dịch vụ ngày ${day.dmy}: mỗi dịch vụ chọn BN -> Lưu máy -> mở kết quả -> điền giờ BĐ/KT + Bác sĩ TTPT -> Lưu; chốt hết phiếu thì lưu Ngày thực hiện ngoài = giờ BĐ sớm nhất.\nBấm lại nút trong 10 giây để bắt đầu.`);
        return;
      }
      disarm();
      running = true; stop = false; busyUi(true); $('.ct-log').innerHTML = '';
      const sum = { ok: 0, err: 0 };
      const canLai = []; // dịch vụ / phiếu lỗi trong lần chạy này -> tổng kết cuối để người dùng chạy lại
      // Nhịp tim mỗi giây: hiện bước + số giây đang chờ; khoảng cách 2 nhịp > 15 giây = trang/Chrome bị dừng
      // (tab bị ẩn/thu nhỏ -> Chrome làm chậm, hoặc HIS khóa trang) -> ghi log để biết nguyên nhân treo
      const HAN_MS = 4 * 60000;
      let t0Dv = Date.now(), nhip = Date.now(), daBaoAn = false, dangChot = '', anLuc = document.hidden ? Date.now() : 0;
      // nhớ lúc tab bị ẩn: quay lại tab thì nhịp đầu tiên thấy tab đang hiện -> trước đây ghi nhầm "HIS/máy bận"
      const onVis = () => { if (document.hidden) anLuc = Date.now(); };
      document.addEventListener('visibilitychange', onVis);
      const hb = setInterval(() => {
        const now = Date.now(), gap = now - nhip, truoc = nhip; nhip = now;
        // thời gian trang bị dừng không tính vào hạn 4 phút của dịch vụ
        if (gap > 2000 && hanChot) hanChot += gap;
        const an = document.hidden || anLuc >= truoc;
        if (gap > 15000) log(`  ⏸ Trang bị dừng ${Math.round(gap / 1000)} giây${an ? ' (tab bị ẩn/thu nhỏ/che kín - Chrome cho trang ngủ)' : ' (HIS/máy bận)'}`);
        if (document.hidden && !daBaoAn) { daBaoAn = true; log('  ⚠ Tab HIS đang bị ẩn/thu nhỏ: Chrome làm chậm tiện ích - để tab này hiện trên màn hình khi chốt'); }
        if (!document.hidden) daBaoAn = false;
        if (dangChot && hanChot) status(`${dangChot} · ${buoc} · ${Math.round((now - t0Dv) / 1000)}s`);
      }, 1000);
      try {
        for (let i = 0; i < list.length; i++) {
          if (stop) { log('⛔ Đã dừng.'); break; }
          const x = list[i];
          dangChot = `Đang chốt ${i + 1}/${list.length}: ${x.j.bn.TENBENHNHAN}`;
          status(dangChot);
          prog(i, list.length + saiTen.length, 'Chốt - dịch vụ');
          log(`${i + 1}. ${x.j.bn.TENBENHNHAN} · ${x.j.ten} · ${hm(x.bd)}-${hm(x.kt)} · ${shortName(x.p)}${x.may !== '0' ? ' · ' + ((mayList().find(m => m.id === x.may) || {}).ten || x.may) : ''}`);
          hanChot = Date.now() + HAN_MS; t0Dv = Date.now(); B('ghi cột Kết quả');
          try {
            // Ghi cột Kết quả TRƯỚC: lệnh ghi Kết quả của HIS đặt lại giờ BĐ = giờ hiện tại -> chốt (lưu giờ) phải làm sau
            await ghiDaThucHien(x.j, log).catch(e => log('  ⚠ Cột Kết quả: ' + e.message));
            const extra = await chotOne(x, day.dmy, log);
            extra.forEach(t => log('  ℹ ' + t));
            log('  ✅ Đã chốt');
            sum.ok++;
            x.ck = false; x.doneNow = true;
            day.done.push(Object.assign({}, x.j, { p: x.p, may: x.may, bd: x.bd, kt: x.kt }));
            await luuNgayThPhieu(x.j, day, log).catch(e => {
              log('  ⚠ ' + e.message);
              if (!/Không thấy phiếu|Không chọn được phiếu/.test(e.message)) canLai.push(`${x.j.bn.TENBENHNHAN}: chưa Lưu thông tin phiếu (${e.message})`);
              // lỗi khi đang lưu (phiếu đã chốt hết) -> đánh dấu phiếu "treo" để lần bấm Chốt sau lưu lại
              day.treo = day.treo || [];
              if (!day.treo.includes(x.j.bn.SO_PHIEU)) day.treo.push(x.j.bn.SO_PHIEU);
            });
            hanChot = 0;
            await closePopup().catch(() => {});
            if (shown($id('dialog_capnhatketquattpt'))) $id('bt_ttpt_dong')?.click();
          } catch (e) {
            hanChot = 0; // để dọn dẹp (đóng thông báo / hộp kết quả) không bị ném lỗi quá hạn
            sum.err++; log('  ❌ ' + e.message);
            canLai.push(`${x.j.bn.TENBENHNHAN} · ${x.j.ten} · ${hm(x.bd)}-${hm(x.kt)}: ${e.message}`);
            await closePopup().catch(() => {});
            if (shown($id('dialog_capnhatketquattpt'))) $id('bt_ttpt_dong')?.click();
            if (e.message === 'Đã dừng') break;
          }
        }
        hanChot = 0; dangChot = '';
        // Phiếu đã chốt hết dịch vụ nhưng chưa "Lưu thông tin" (lần chạy trước bị ngắt) -> lưu Ngày thực hiện = giờ BĐ
        // sớm nhất ĐÃ LƯU trên HIS (đúng lịch đã xếp), rồi sửa lại tên thủ thuật viên nếu HIS đổi
        let trOk = 0;
        for (const [k, d0] of treo.entries()) {
          if (stop) break;
          const sp = d0.bn.SO_PHIEU;
          prog(k, treo.length, 'Chốt - phiếu chưa Lưu thông tin');
          const ds = day.done.filter(d => d.bn.SO_PHIEU === sp && d.bd != null);
          dangChot = `Lưu thông tin phiếu ${k + 1}/${treo.length}: ${d0.bn.TENBENHNHAN}`;
          log(`🔧 ${d0.bn.TENBENHNHAN}: đã chốt hết ${ds.length} dịch vụ (${ds.map(d => `${d.ten} ${hm(Math.floor(d.bd))}`).join(', ')}) nhưng phiếu chưa "Lưu thông tin" -> lưu lại`);
          hanChot = Date.now() + HAN_MS; t0Dv = Date.now(); B('lưu Ngày thực hiện phiếu');
          try {
            await luuNgayThPhieu(d0, day, log);
            trOk++; day.treo = day.treo.filter(s => s !== sp);
          } catch (e) {
            log('  ❌ ' + e.message);
            canLai.push(`${d0.bn.TENBENHNHAN}: chưa Lưu thông tin phiếu (${e.message})`);
          } finally {
            hanChot = 0;
            await closePopup().catch(() => {});
            if (shown($id('dialog_capnhatketquattpt'))) $id('bt_ttpt_dong')?.click();
          }
        }
        if (treo.length) log(`—— Phiếu chưa Lưu thông tin: ✔ ${trOk}/${treo.length}`);
        dangChot = '';
        // Ca đã chốt từ trước (VD lần chạy trước bị ngắt) còn sai tên thủ thuật viên -> lưu lại tên đúng
        let stOk = 0, stN = 0;
        if (saiTen.length && !stop) {
          stN = saiTen.length;
          stOk = await suaTenDaChot(day, saiTen, log, k => prog(list.length + k, list.length + stN, 'Chốt - sửa tên'));
          log(`—— Sửa tên ca đã chốt: ✔ ${stOk}/${stN}`);
        }
        let scOk = 0;
        if (suaCa.length && !stop) {
          scOk = await suaCaDaChot(day, suaCa, log, k => prog(k, suaCa.length, 'Chốt - sửa ca đã chốt'));
          log(`—— Sửa ca đã chốt (Kết quả / giờ): ✔ ${scOk}/${suaCa.length}`);
        }
        progEnd(stop ? 'Đã dừng' : 'Chốt xong');
        if (list.length) log(`—— Kết quả: ✅ ${sum.ok} | ❌ ${sum.err}`);
        if (canLai.length) {
          log(`📋 CẦN CHẠY LẠI ${canLai.length} mục (bấm "Chốt" lần nữa - dịch vụ lỗi vẫn tick sẵn, GIỮ NGUYÊN giờ đã xếp; tải lại trang thì bấm "Tải DS" rồi "Chốt"):`);
          canLai.forEach(t => log('   · ' + t));
        }
        const loi = sum.err + (stN - stOk) + (suaCa.length - scOk) + (treo.length - trOk);
        const tb = [list.length ? `${sum.ok} chốt thành công` : '', treo.length ? `${trOk}/${treo.length} phiếu Lưu thông tin` : '', stN ? `${stOk}/${stN} ca sửa tên` : '', suaCa.length ? `${scOk}/${suaCa.length} ca sửa giờ/Kết quả` : ''].filter(Boolean).join(', ');
        notify(loi ? `Xong: ${tb}, ${loi} lỗi - xem nhật ký` : `Xong: ${tb}`, !loi && !stop);
        plan = plan.filter(x => !x.doneNow);
        renderList();
      } finally { clearInterval(hb); document.removeEventListener('visibilitychange', onVis); hanChot = 0; running = false; busyUi(false); status(''); }
    });

    $('.ct-x').addEventListener('click', () => { panel.style.display = 'none'; });
    launch.addEventListener('click', async () => {
      const open = panel.style.display === 'flex';
      panel.style.display = open ? 'none' : 'flex';
      if (!open) {
        await loadCfg(); await staffList().catch(() => {}); renderStaff(); renderList();
        if (!cfg.groups.some(g => g.staff.length)) status('Lần đầu dùng: bấm ⚙ Cấu hình -> 📚 Học từ lịch sử để tự lấy nhóm người làm và máy quen dùng.');
      }
    });
  }

  const style = document.createElement('style');
  style.textContent = `
    #bhyt-ttpt-launch { position: fixed; left: 12px; bottom: 12px; z-index: 2147483000; padding: 6px 12px; font: bold 12px Arial;
      color: #fff; background: #00695c; border: 1px solid #004d40; border-radius: 4px; cursor: pointer; box-shadow: 0 2px 6px rgba(0,0,0,.3); }
    #bhyt-ttpt-panel { display: none; flex-direction: column; position: fixed; left: 12px; bottom: 48px; z-index: 2147483000;
      width: 860px; max-width: calc(100vw - 24px); max-height: calc(100vh - 60px); box-sizing: border-box; background: #fff;
      border: 1px solid #00695c; border-radius: 6px; font: 12px Arial; color: #222; box-shadow: 0 4px 16px rgba(0,0,0,.3); }
    #bhyt-ttpt-panel > * { flex-shrink: 0; }
    #bhyt-ttpt-panel .ct-head { display: flex; justify-content: space-between; padding: 6px 10px; background: #00695c; color: #fff; border-radius: 5px 5px 0 0; }
    #bhyt-ttpt-panel .ct-x { cursor: pointer; }
    #bhyt-ttpt-panel .ct-opt { padding: 6px 10px; line-height: 1.9; border-bottom: 1px solid #ddd; }
    #bhyt-ttpt-panel .ct-khoa { max-width: 260px; font: 12px Arial; }
    #bhyt-ttpt-panel .ct-staff i { color: #00695c; font-style: normal; font-weight: bold; }
    #bhyt-ttpt-panel .ct-staff label { margin-right: 2px; white-space: nowrap; }
    #bhyt-ttpt-panel .ct-tg { width: 44px; font: 11px Arial; margin-right: 6px; }
    #bhyt-ttpt-panel .ct-truc { max-width: 320px; font: 12px Arial; }
    #bhyt-ttpt-panel .ct-staff s { margin-right: 6px; }
    #bhyt-ttpt-panel .ct-muted { color: #999; padding: 4px 0; }
    #bhyt-ttpt-panel .ct-cfg { display: none; overflow: auto; max-height: 40vh; padding: 6px 10px; background: #f3faf9; border-bottom: 1px solid #ddd; line-height: 1.9; }
    #bhyt-ttpt-panel .ct-cfg input[type=number] { width: 44px; }
    #bhyt-ttpt-panel .ct-cfg .cf-t { width: 42px; }
    #bhyt-ttpt-panel .cf-g { margin: 2px 0; }
    #bhyt-ttpt-panel .cf-p { display: inline-block; padding: 0 4px; margin: 1px; background: #e0f2f1; border-radius: 3px; }
    #bhyt-ttpt-panel .cf-p a { cursor: pointer; color: #c62828; }
    #bhyt-ttpt-panel .cf-g select { max-width: 170px; font: 12px Arial; }
    #bhyt-ttpt-panel .cf-rules { border-collapse: collapse; margin: 4px 0; }
    #bhyt-ttpt-panel .cf-rules td, #bhyt-ttpt-panel .cf-rules th { border: 1px solid #cfe3e0; padding: 1px 4px; }
    #bhyt-ttpt-panel .cf-rules input:not([type=number]) { width: 44px; }
    #bhyt-ttpt-panel .cf-jtxt { width: 100%; height: 160px; font: 11px Consolas, monospace; }
    #bhyt-ttpt-panel .ct-bar { display: flex; align-items: center; gap: 8px; padding: 4px 10px; background: #eef7f6; }
    #bhyt-ttpt-panel .ct-find { width: 180px; font: 12px Arial; }
    #bhyt-ttpt-panel .ct-count { flex: 1; color: #555; text-align: right; }
    #bhyt-ttpt-panel .ct-list { flex-shrink: 1; overflow: auto; max-height: 42vh; min-height: 80px; padding: 4px 10px; border-bottom: 1px solid #ddd; }
    #bhyt-ttpt-panel .ct-tb { border-collapse: collapse; width: 100%; }
    #bhyt-ttpt-panel .ct-tb th { position: sticky; top: 0; background: #fff; text-align: left; border-bottom: 1px solid #ccc; }
    #bhyt-ttpt-panel .ct-tb td { padding: 1px 3px; border-bottom: 1px solid #f0f0f0; white-space: nowrap; }
    #bhyt-ttpt-panel .ct-tb td.ct-bn { max-width: 170px; overflow: hidden; text-overflow: ellipsis; }
    #bhyt-ttpt-panel .ct-tb tr.bad td { background: #ffebee; }
    #bhyt-ttpt-panel .ct-tb tr.ct-done td { color: #607d8b; }
    #bhyt-ttpt-panel .ct-tb tr.ct-done td:first-child { color: #2e7d32; }
    #bhyt-ttpt-panel .ct-tb tr.ct-sec td { background: #e8f5e9; color: #2e7d32; font-weight: bold; padding: 3px; }
    #bhyt-ttpt-panel .ct-tb tr.ct-msg td { color: #c62828; font-size: 11px; white-space: normal; border-bottom: 1px solid #eee; }
    #bhyt-ttpt-panel .ct-tb select { font: 12px Arial; max-width: 130px; }
    #bhyt-ttpt-panel .ct-bd { width: 42px; font: 12px Arial; }
    #bhyt-ttpt-panel .cf-mau { margin: 4px 0; }
    #bhyt-ttpt-panel .cf-me { margin: 4px 0; padding: 3px 4px; background: #fff8e1; border: 1px solid #ffe082; }
    #bhyt-ttpt-panel .cf-me input[type=number] { width: 44px; }
    #bhyt-ttpt-panel .cf-mau input[type=date] { font: 12px Arial; }
    #bhyt-ttpt-panel .cf-mlist { max-height: 30vh; overflow: auto; border: 1px solid #cfe3e0; padding: 4px; background: #fff; }
    #bhyt-ttpt-panel .cf-mhtml { border-left: 3px solid #80cbc4; margin: 2px 0 6px 6px; padding: 2px 6px; font-size: 12px; }
    #bhyt-ttpt-panel .ct-mayrpt { display: none; overflow: auto; max-height: 32vh; padding: 4px 10px; border-bottom: 1px solid #ddd; background: #fbfefd; }
    #bhyt-ttpt-panel .ct-mayhead { display: flex; gap: 6px; align-items: baseline; margin-bottom: 3px; }
    #bhyt-ttpt-panel .ct-mayx { margin-left: auto; cursor: pointer; }
    #bhyt-ttpt-panel .ct-mayrpt td.ct-free { white-space: normal; color: #00695c; }
    #bhyt-ttpt-panel .ct-mayrpt tr.ct-muted td { color: #999; }
    #bhyt-ttpt-panel .ct-actions { display: flex; gap: 6px; padding: 6px 10px; }
    #bhyt-ttpt-panel button { padding: 3px 8px; font: bold 12px Arial; cursor: pointer; border-radius: 3px; border: 1px solid #999; background: #f5f5f5; }
    #bhyt-ttpt-panel .ct-go { background: #00695c; color: #fff; border-color: #004d40; }
    #bhyt-ttpt-panel .ct-go.armed { background: #e65100; border-color: #bf360c; }
    #bhyt-ttpt-panel .ct-huy { color: #b71c1c; }
    #bhyt-ttpt-toast { position: fixed; top: 22%; left: 50%; transform: translateX(-50%); z-index: 2147483647; padding: 14px 22px; border-radius: 8px;
      font: bold 15px Arial; color: #fff; box-shadow: 0 6px 24px rgba(0,0,0,.35); cursor: pointer; max-width: 70vw; text-align: center; }
    #bhyt-ttpt-toast.ok { background: #2e7d32; }
    #bhyt-ttpt-toast.warn { background: #e65100; }
    #bhyt-ttpt-panel .ct-huy.armed { background: #c62828; border-color: #b71c1c; color: #fff; }
    #bhyt-ttpt-panel .ct-stop { background: #c62828; color: #fff; border-color: #8e0000; }
    #bhyt-ttpt-panel .ct-check { margin-left: auto; }
    #bhyt-ttpt-panel button:disabled { opacity: .5; cursor: default; }
    #bhyt-ttpt-panel .ct-status { white-space: pre-wrap; padding: 4px 10px; font-weight: bold; color: #00695c; border-top: 1px solid #ddd; }
    #bhyt-ttpt-panel .ct-status:empty { display: none; }
    #bhyt-ttpt-panel .ct-prog { position: relative; flex-shrink: 0; height: 18px; margin: 2px 10px 4px; background: #e0f2f1; border: 1px solid #80cbc4; border-radius: 9px; overflow: hidden; }
    #bhyt-ttpt-panel .ct-prog-bar { height: 100%; width: 0; background: linear-gradient(90deg, #26a69a, #00897b); transition: width .3s; }
    #bhyt-ttpt-panel .ct-prog.done .ct-prog-bar { background: #43a047; }
    #bhyt-ttpt-panel .ct-prog-txt { position: absolute; inset: 0; text-align: center; font: bold 11px/18px Arial; color: #004d40; text-shadow: 0 0 3px #fff; }
    #bhyt-ttpt-panel .ct-log { overflow: auto; min-height: 60px; max-height: 24vh; margin: 0 10px 8px; padding: 6px 8px; white-space: pre-wrap;
      word-break: break-word; font: 12.5px/1.45 Consolas, monospace; background: #f5fbfa; border: 1px solid #d3e8e5; border-radius: 4px; }
    #bhyt-ttpt-panel .ct-log:empty { display: none; }
  `;
  document.documentElement.appendChild(style);

  // ---------- Ctrl + S = bấm "Lưu" của hộp "Kết quả thủ thuật phẫu thuật" ----------
  // Phím bấm trong khung soạn thảo CKEditor (iframe) không lan ra trang → gắn thêm vào document của từng iframe trong hộp.
  let lastCtrlS = 0;
  function onCtrlS(e) {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || (e.code !== 'KeyS' && String(e.key).toLowerCase() !== 's')) return;
    const dlg = $id('dialog_capnhatketquattpt');
    const btn = $id('luu_tt');
    if (!shown(dlg) || !shown(btn) || btn.disabled) return;
    e.preventDefault(); e.stopPropagation();
    if (e.repeat || performance.now() - lastCtrlS < 1500) return; // giữ phím / bấm liên tục: chỉ lưu 1 lần
    lastCtrlS = performance.now();
    try { if (document.activeElement && document.activeElement.blur && document.activeElement.tagName !== 'IFRAME') document.activeElement.blur(); } catch (_) {}
    setTimeout(() => btn.click(), 50); // để ô đang gõ kịp nhận change trước khi HIS đọc giá trị
  }
  document.addEventListener('keydown', onCtrlS, true);
  setInterval(() => {
    const dlg = $id('dialog_capnhatketquattpt');
    if (!shown(dlg)) return;
    dlg.querySelectorAll('iframe').forEach(f => {
      try {
        const d = f.contentDocument;
        if (d && !d.__bhytCtrlS) { d.__bhytCtrlS = true; d.addEventListener('keydown', onCtrlS, true); }
      } catch (_) {}
    });
  }, 1000);

  const init = () => { if ($id('list_benhnhan') && $id('list_xn_bhyt') && $id('dialog_capnhatketquattpt') && $id('sttMayTTPT')) buildUi(); };
  init();
  const iv = setInterval(() => { init(); if ($id('bhyt-ttpt-launch')) clearInterval(iv); }, 1500);
})();
