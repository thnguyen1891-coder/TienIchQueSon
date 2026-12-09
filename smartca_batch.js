// Cấu hình SmartCA hàng loạt trên trang /web_his/smartca-cau-hinh.
// Đọc file Excel/CSV (mỗi dòng 1 nhân viên) rồi lưu cấu hình ký số V2 cho từng người,
// dùng ĐÚNG API của HIS (smartca-cap-nhat-cau-hinh) + cấu hình chung của đơn vị.
// CHỈ chạy khi người dùng tự bấm. Mật khẩu / TOTP chỉ nằm trong RAM lúc chạy: không lưu localStorage,
// không in ra console, che •••• trên màn hình. Chữ ký số có giá trị pháp lý -> luôn "Chạy thử 1 người" trước.
(function () {
  if (window.__bhytScaBatch || !/\/web_his\/smartca-cau-hinh/i.test(location.pathname)) return;
  window.__bhytScaBatch = true;

  const $ = s => document.querySelector(s);
  const norm = s => String(s == null ? '' : s).normalize('NFC').replace(/\s+/g, ' ').trim();
  const low = s => norm(s).toLowerCase();
  const digits = s => String(s == null ? '' : s).replace(/\D/g, '');
  const mask = s => { s = String(s || ''); return s ? '•'.repeat(Math.min(s.length, 8)) : ''; };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  let dvtt = '49008';
  try {
    const m = Array.from(document.scripts).filter(s => !s.src).map(s => s.textContent).join('\n').match(/dvtt\s*[=:]\s*["']?(\d{5})/);
    if (m) dvtt = m[1];
  } catch (_) {}

  let employees = [];   // {ma, ten, cmt} - tất cả nhân viên
  let chung = null;     // cấu hình chung đơn vị
  let rows = [];        // dòng từ file đã khớp nhân viên

  async function getJson(url) {
    const r = await fetch(url, { credentials: 'include', cache: 'no-store' });
    return JSON.parse(await r.text());
  }

  async function loadBase() {
    if (!employees.length) {
      const j = await getJson(`danhsachnhanvien?dvtt=${dvtt}&khoa=-1`);
      const list = Array.isArray(j) ? j : (j && j.rows) || [];
      employees = list.map(x => ({ ma: String(x.MA_NHANVIEN), ten: norm(x.TEN_NHANVIEN), cmt: digits(x.SOCMT_NHANVIEN), enabled: String(x.ENABLED) === '1' || x.ENABLED === true }));
    }
    if (!chung) {
      const c = await getJson('smartca-get-cau-hinh-chung?signType=3&signVersion=2');
      chung = Array.isArray(c) ? c[0] : c;
      if (!chung || !chung.URL) throw new Error('Chưa đọc được cấu hình chung của đơn vị (URL trống). Kiểm tra lại cấu hình gốc trên HIS.');
    }
  }

  // Khớp 1 dòng file với nhân viên: ưu tiên mã NV -> CCCD -> họ tên
  function matchEmployee(row) {
    if (row.ma) { const e = employees.find(x => x.ma === String(row.ma)); if (e) return [e]; }
    if (row.cmt) { const d = digits(row.cmt); const e = employees.filter(x => x.cmt && x.cmt === d); if (e.length) return e; }
    if (row.ten) { const t = low(row.ten); const e = employees.filter(x => low(x.ten) === t); if (e.length) return e; }
    return [];
  }

  // Đọc file -> mảng {ma,cmt,ten,username,password,totp}
  function parseFile(file) {
    return new Promise((resolve, reject) => {
      const rd = new FileReader();
      rd.onerror = () => reject(new Error('Không đọc được file'));
      rd.onload = () => {
        try {
          let aoa;
          const name = (file.name || '').toLowerCase();
          if (name.endsWith('.csv') || name.endsWith('.txt')) {
            const text = typeof rd.result === 'string' ? rd.result : new TextDecoder('utf-8').decode(rd.result);
            aoa = text.split(/\r?\n/).filter(l => l.trim()).map(l => l.split(/[,;\t]/));
          } else {
            if (typeof XLSX === 'undefined') return reject(new Error('Thiếu thư viện đọc Excel (XLSX). Hãy lưu file dạng .csv.'));
            const wb = XLSX.read(rd.result, { type: 'array' });
            const ws = wb.Sheets[wb.SheetNames[0]];
            aoa = XLSX.utils.sheet_to_json(ws, { header: 1, blankrows: false, defval: '' });
          }
          resolve(rowsFromAoa(aoa));
        } catch (e) { reject(e); }
      };
      if ((file.name || '').toLowerCase().match(/\.(csv|txt)$/)) rd.readAsText(file, 'utf-8');
      else rd.readAsArrayBuffer(file);
    });
  }

  function rowsFromAoa(aoa) {
    if (!aoa || !aoa.length) throw new Error('File rỗng');
    const head = aoa[0].map(low);
    const find = (...keys) => head.findIndex(h => keys.some(k => h.includes(k)));
    const col = {
      ma: find('mã nv', 'manv', 'ma_nhanvien', 'mã nhân viên', 'manhanvien'),
      cmt: find('cccd', 'cmnd', 'cmt', 'socmt', 'căn cước', 'can cuoc'),
      ten: find('họ tên', 'ho ten', 'hoten', 'tên nhân viên', 'ten_nhanvien', 'tên'),
      username: find('username', 'tài khoản', 'tai khoan', 'user', 'tên đăng nhập'),
      password: find('password', 'mật khẩu', 'mat khau', 'pass'),
      totp: find('totp', 'mã tích hợp', 'otp nâng cao', 'totp nâng cao')
    };
    if (col.username < 0 || col.password < 0) throw new Error('File cần có cột Username và Password. (Các cột nhận: Mã NV / CCCD / Họ tên / Username / Password / TOTP)');
    const out = [];
    for (let i = 1; i < aoa.length; i++) {
      const r = aoa[i];
      const get = c => (c >= 0 ? norm(r[c]) : '');
      const username = get(col.username);
      if (!username) continue;
      out.push({ ma: get(col.ma), cmt: get(col.cmt), ten: get(col.ten), username, password: col.password >= 0 ? String(r[col.password] == null ? '' : r[col.password]).trim() : '', totp: get(col.totp) });
    }
    if (!out.length) throw new Error('Không có dòng dữ liệu nào (thiếu Username).');
    return out;
  }

  // ---- Giao diện ----
  let panel = null, logBox = null, tableBox = null, running = false;

  function openPanel() {
    if (panel) { panel.style.display = 'block'; return; }
    panel = document.createElement('div');
    panel.id = 'bhyt-sca-panel';
    panel.style.cssText = 'position:fixed;right:16px;top:70px;width:560px;max-height:82vh;overflow:auto;z-index:99999;background:#fff;border:1px solid #c9d6e5;border-radius:10px;box-shadow:0 10px 40px rgba(10,40,90,.3);font-size:13px;color:#13293d';
    panel.innerHTML = `
      <div style="background:#0a3f72;color:#fff;padding:9px 12px;border-radius:10px 10px 0 0;display:flex;justify-content:space-between;align-items:center">
        <b>Cấu hình SmartCA hàng loạt <small class="bhyt-ver-tag" style="font-weight:normal;opacity:.75">v${String(document.documentElement.dataset.bhytVer || '?').replace(/[^\d.?]/g, '')}</small></b><span class="bhyt-sca-x" style="cursor:pointer;font-size:16px">✕</span></div>
      <div style="padding:12px">
        <div style="background:#fff7ed;border:1px solid #fed7aa;color:#9a3412;padding:7px 9px;border-radius:6px;margin-bottom:9px;line-height:1.4">
          Chữ ký số có giá trị pháp lý. File gồm mật khẩu + TOTP chỉ dùng tại máy này, không được lưu lại. Hãy bấm <b>Chạy thử 1 người</b> và kiểm tra trước khi chạy tất cả.</div>
        <div style="margin-bottom:8px">File (.xlsx hoặc .csv), cột: <i>Mã NV / CCCD / Họ tên / Username / Password / TOTP</i><br>
          <input type="file" class="bhyt-sca-file" accept=".xlsx,.xls,.csv,.txt" style="margin-top:5px"></div>
        <label style="display:inline-block;margin-right:14px"><input type="checkbox" class="bhyt-sca-active" checked> Hoạt động</label>
        <label style="display:inline-block;margin-right:14px"><input type="checkbox" class="bhyt-sca-quick"> Ký số nhanh</label>
        <label style="display:inline-block"><input type="checkbox" class="bhyt-sca-skip" checked> Bỏ qua người đã cấu hình</label>
        <div class="bhyt-sca-table" style="margin:9px 0;max-height:34vh;overflow:auto"></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="bhyt-sca-test" disabled style="padding:5px 10px;border:1px solid #0a3f72;border-radius:5px;background:#fff;color:#0a3f72;cursor:pointer">Chạy thử 1 người</button>
          <button class="bhyt-sca-run" disabled style="padding:5px 10px;border:1px solid #047857;border-radius:5px;background:#047857;color:#fff;cursor:pointer">Chạy tất cả</button>
          <button class="bhyt-sca-stop" style="padding:5px 10px;border:1px solid #b91c1c;border-radius:5px;background:#fff;color:#b91c1c;cursor:pointer;display:none">Dừng</button>
        </div>
        <div class="bhyt-sca-log" style="margin-top:9px;font-family:Consolas,monospace;font-size:12px;white-space:pre-wrap;max-height:22vh;overflow:auto;background:#f6f9fd;border:1px solid #e1eaf5;border-radius:6px;padding:7px"></div>
      </div>`;
    document.body.appendChild(panel);
    tableBox = panel.querySelector('.bhyt-sca-table');
    logBox = panel.querySelector('.bhyt-sca-log');
    panel.querySelector('.bhyt-sca-x').onclick = () => { panel.style.display = 'none'; };
    panel.querySelector('.bhyt-sca-file').addEventListener('change', onPickFile);
    panel.querySelector('.bhyt-sca-test').onclick = () => run(true);
    panel.querySelector('.bhyt-sca-run').onclick = () => run(false);
    panel.querySelector('.bhyt-sca-stop').onclick = () => { running = false; log('⏹ Đã yêu cầu dừng...'); };
  }

  function log(msg) { if (logBox) { logBox.textContent += (logBox.textContent ? '\n' : '') + msg; logBox.scrollTop = logBox.scrollHeight; } }

  async function onPickFile(e) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    logBox.textContent = '';
    tableBox.innerHTML = 'Đang đọc file và danh sách nhân viên...';
    try {
      const [parsed] = await Promise.all([parseFile(file), loadBase()]);
      let configured = new Set();
      try { const chua = await getJson('/web_his/smartca-lay-danh-sach-user-chua-cau-hinh'); const chuaSet = new Set((chua || []).map(u => String(u.MA_NHANVIEN))); configured = new Set(employees.filter(e2 => !chuaSet.has(e2.ma)).map(e2 => e2.ma)); } catch (_) {}
      rows = parsed.map(r => {
        const m = matchEmployee(r);
        return { ...r, emp: m.length === 1 ? m[0] : null, dup: m.length > 1, already: m.length === 1 && configured.has(m[0].ma) };
      });
      renderTable();
    } catch (err) {
      tableBox.innerHTML = `<span style="color:#b91c1c">${esc(err.message || err)}</span>`;
      setButtons(false);
    }
  }

  function renderTable() {
    const ok = rows.filter(r => r.emp && !r.dup);
    const bad = rows.length - ok.length;
    let html = `<div style="margin-bottom:5px">Đọc được <b>${rows.length}</b> dòng, khớp nhân viên: <b style="color:#047857">${ok.length}</b>${bad ? `, lỗi khớp: <b style="color:#b91c1c">${bad}</b>` : ''}</div>`;
    html += '<table style="width:100%;border-collapse:collapse"><tr style="background:#eef4fb">' +
      ['#', 'Nhân viên', 'Username', 'Mật khẩu', 'TOTP', 'Trạng thái'].map(h => `<th style="border:1px solid #dbe7f5;padding:3px 5px;text-align:left">${h}</th>`).join('') + '</tr>';
    rows.forEach((r, i) => {
      let st, color;
      if (r.dup) { st = 'Trùng tên - thêm Mã NV/CCCD'; color = '#b91c1c'; }
      else if (!r.emp) { st = 'Không tìm thấy nhân viên'; color = '#b91c1c'; }
      else if (!r.totp) { st = 'Thiếu TOTP'; color = '#b45309'; }
      else if (r.already) { st = 'Đã cấu hình'; color = '#b45309'; }
      else { st = 'Sẵn sàng'; color = '#047857'; }
      html += `<tr><td style="border:1px solid #eef;padding:3px 5px">${i + 1}</td>` +
        `<td style="border:1px solid #eef;padding:3px 5px">${esc(r.emp ? r.emp.ten : (r.ten || r.ma || r.cmt))}${r.emp ? ` <span style="color:#94a3b8">(${r.emp.ma})</span>` : ''}</td>` +
        `<td style="border:1px solid #eef;padding:3px 5px">${esc(r.username)}</td>` +
        `<td style="border:1px solid #eef;padding:3px 5px">${mask(r.password)}</td>` +
        `<td style="border:1px solid #eef;padding:3px 5px">${mask(r.totp)}</td>` +
        `<td style="border:1px solid #eef;padding:3px 5px;color:${color}">${st}</td></tr>`;
    });
    html += '</table>';
    tableBox.innerHTML = html;
    setButtons(ok.length > 0);
  }

  function setButtons(on) {
    panel.querySelector('.bhyt-sca-test').disabled = !on || running;
    panel.querySelector('.bhyt-sca-run').disabled = !on || running;
  }

  function runnableRows() {
    const skipAlready = panel.querySelector('.bhyt-sca-skip').checked;
    return rows.filter(r => r.emp && !r.dup && r.totp && !(skipAlready && r.already));
  }

  async function saveOne(r) {
    // lấy id cấu hình hiện có (nếu đã có) để cập nhật, không thì thêm mới (id=0)
    let id = '0';
    try {
      const cur = await getJson(`smartca-lay-thong-tin-cau-hinh?maNhanVien=${encodeURIComponent(r.emp.ma)}`);
      const item = Array.isArray(cur) ? cur[0] : cur;
      if (item && (item.ID || item.id)) id = String(item.ID || item.id);
    } catch (_) {}
    const activate = panel.querySelector('.bhyt-sca-active').checked ? '1' : '0';
    const quickSign = panel.querySelector('.bhyt-sca-quick').checked ? '1' : '0';
    const body = {
      id, activate, isDefault: '0', quickSign,
      uri: norm(chung.URL), grantType: norm(chung.GRANT_TYPE), clientId: norm(chung.CLIENT_ID), clientSecret: norm(chung.CLIENT_SECRET),
      username: r.username, password: r.password, urlESeal: norm(chung.URL_ESEAL), tOtp: r.totp,
      serialVnptCa: '', urlQD769: norm(chung.URL_QD_769), licenseKyVnptCa: norm(chung.LICENSE_KEY_VNPTCA),
      signType: '3', smartcaVersion: '2', serialSmartCA: '', ignoreBorder: 0,
      maNhanVien: r.emp.ma, chucVuList: '', fontSize: (chung.FONT_SIZE != null ? chung.FONT_SIZE : 10), chuKyDonVi: 0, eSignGeneral: 0
    };
    const res = await fetch('smartca-cap-nhat-cau-hinh', {
      method: 'POST', credentials: 'include',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', 'X-Requested-With': 'XMLHttpRequest' },
      body: new URLSearchParams(body).toString()
    });
    let dt; const txt = await res.text();
    try { dt = JSON.parse(txt); } catch (_) { dt = txt; }
    const kq = dt && (dt.KET_QUA != null ? dt.KET_QUA : dt.ket_qua);
    return { ok: Number(kq) > 0, kq, raw: txt.slice(0, 120), updated: id !== '0' };
  }

  async function run(testOne) {
    if (running) return;
    let list = runnableRows();
    if (!list.length) { log('Không có dòng nào sẵn sàng (cần khớp nhân viên + có TOTP).'); return; }
    if (testOne) list = list.slice(0, 1);
    running = true; setButtons(false);
    panel.querySelector('.bhyt-sca-stop').style.display = testOne ? 'none' : 'inline-block';
    log(testOne ? '— CHẠY THỬ 1 NGƯỜI —' : `— CHẠY ${list.length} NGƯỜI —`);
    let done = 0, fail = 0;
    for (const r of list) {
      if (!running) break;
      try {
        const res = await saveOne(r);
        if (res.ok) { done++; log(`✔ ${r.emp.ten} (${r.emp.ma}) — ${res.updated ? 'cập nhật' : 'thêm'} OK`); }
        else { fail++; log(`✖ ${r.emp.ten} (${r.emp.ma}) — thất bại: ${esc(String(res.raw))}`); }
      } catch (e) { fail++; log(`✖ ${r.emp.ten} (${r.emp.ma}) — lỗi: ${esc(e.message || e)}`); }
      await sleep(400);
    }
    running = false;
    panel.querySelector('.bhyt-sca-stop').style.display = 'none';
    setButtons(true);
    log(`— XONG: ${done} thành công, ${fail} lỗi —`);
    if (testOne && done) log('Hãy mở lại cấu hình của người vừa chạy để kiểm tra chứng thư/hiệu lực trước khi "Chạy tất cả".');
  }

  // Nút mở panel, đặt cạnh "Lấy cấu hình"
  function addButton() {
    if (document.getElementById('bhyt-sca-open')) return true;
    const anchor = document.getElementById('layCauHinh');
    if (!anchor) return false;
    const btn = document.createElement('button');
    btn.id = 'bhyt-sca-open';
    btn.type = 'button';
    btn.textContent = '📥 Cấu hình hàng loạt';
    btn.style.cssText = 'margin-left:8px;padding:5px 11px;border:1px solid #047857;border-radius:5px;background:#047857;color:#fff;cursor:pointer;font-size:13px';
    btn.onclick = openPanel;
    anchor.insertAdjacentElement('afterend', btn);
    return true;
  }

  let n = 0;
  const iv = setInterval(() => { if (addButton() || ++n > 40) clearInterval(iv); }, 500);
})();
