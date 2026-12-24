// Tạo phiếu điều trị cho NGÀY KẾ TIẾP (ngày sau phiếu mới nhất) - trang Khám bệnh nội trú (khambenhnoitru)
// Các bước giống thao tác tay trên HIS:
//  1. Chọn BN -> bấm "Khám" -> HIS hỏi "Bệnh nhân đã được lập N phiếu trong ngày..." -> Tiếp tục
//  2. Hộp "Xuất XML Checkin theo CV 130" -> Đóng
//  3. Bấm "Lưu" (HIS tạo phiếu với ngày HÔM NAY)
//  4. Chuột phải vào phiếu vừa tạo -> "Cập nhật ngày tạo phiếu điều trị" -> chọn ngày kế tiếp -> Cập nhật
//     (HIS của đơn vị TẮT việc tự đổi ngày khi Lưu, nên phải đổi ngày bằng mục này)
//  5. (tùy chọn) Chọn phiếu mới -> Sửa -> chép Y lệnh của phiếu ngày trước; Ngày giờ lập = ngày phiếu + GIỜ của phiếu trước
//     -> Toa thuốc: Dùng toa cũ -> chọn phiếu nguồn -> Load toa cũ -> Vật tư y tế: Dùng toa cũ -> ... -> Lưu
//     Phiếu nguồn lấy thuốc: chọn cho từng BN sau "Xem trước"; không chọn -> phiếu gần nhất CÓ THUỐC (tự lùi qua phiếu trống)
//     Toa Đông Y: theo phiếu trước (Dùng toa cũ, chọn đúng kho của toa nguồn) hoặc theo bài thuốc
//     (Lấy bài thuốc -> nhấp đúp bài -> số thang -> Chọn làm toa thuốc). Y lệnh: lùi tới phiếu gần nhất có y lệnh.
(() => {
  'use strict';
  if (window.__bhytTaoPdt) return;
  window.__bhytTaoPdt = true;

  // số phiên bản tiện ích hiện cạnh tiêu đề bảng
  const verTag = () => { let v = ''; try { v = chrome.runtime.getManifest().version; } catch (_) { v = document.documentElement.dataset.bhytVer || '?'; } return `<small style="font-weight:normal;opacity:.75">v${String(v).replace(/[^\d.]/g, '')}</small>`; };
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const $id = id => document.getElementById(id);
  const norm = s => String(s || '').normalize('NFC').replace(/\s+/g, ' ').trim().toUpperCase();
  const shown = el => !!el && el.isConnected && !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length)
    && getComputedStyle(el).visibility !== 'hidden' && getComputedStyle(el).display !== 'none';
  let running = false, stop = false;
  let warns = []; // cảnh báo của phiếu đang tạo (VD thiếu vị thuốc)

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

  // ---- Ngày ----
  const parseDmy = s => { const m = /(\d{2})\/(\d{2})\/(\d{4})/.exec(String(s || '')); return m ? new Date(+m[3], +m[2] - 1, +m[1]) : null; };
  const fmtDmy = d => `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
  const addDays = (d, n) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() + n); return x; };
  const today = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); };

  // ---- Hộp thông báo của HIS (jAlert/jConfirm: #popup_container) ----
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

  // ---- Danh sách bệnh nhân ----
  function patientRows() {
    const grid = $id('gbox_list_benhnhan');
    if (!grid) return [];
    const ths = Array.from(grid.querySelectorAll('.ui-jqgrid-htable tr.ui-jqgrid-labels th'));
    const iName = ths.findIndex(th => /^Họ tên/i.test((th.textContent || '').trim()));
    const iMa = ths.findIndex(th => /^Mã bệnh án/i.test((th.textContent || '').trim()));
    return Array.from(grid.querySelectorAll('table.ui-jqgrid-btable tr.jqgrow'))
      .filter(r => r.style.display !== 'none')
      .map(r => {
        const tds = r.querySelectorAll(':scope > td');
        const hid = c => (r.querySelector(`td[aria-describedby="list_benhnhan_${c}"]`)?.textContent || '').trim();
        return {
          rowId: r.id, name: (tds[iName]?.textContent || '').trim(), ma: (tds[iMa]?.textContent || '').trim(), iName: Math.max(iName, 0),
          sttBenhan: hid('STT_BENHAN'), sttDot: hid('STT_DOTDIEUTRI')
        };
      })
      .filter(p => p.name);
  }

  // Tab bên trái ("Danh sách bệnh nhân" / "Phiếu điều trị") - nằm cùng khối với lưới bệnh nhân
  function leftTab(text) {
    const grid = $id('gbox_list_benhnhan');
    for (let box = grid && grid.parentElement, i = 0; box && i < 6; box = box.parentElement, i++) {
      const a = Array.from(box.querySelectorAll('a')).find(x => x.textContent.trim() === text && shown(x));
      if (a) return a;
    }
    return null;
  }

  // ---- Bác sĩ: người đang đăng nhập + tên theo mã (danh sách BS của khoa) ----
  function currentDoctor() {
    const m = /^\s*(\d{5,})\s*-\s*(.+)$/.exec(document.querySelector('a.mau')?.textContent || '');
    return m ? { id: m[1], name: m[2].trim() } : { id: '', name: '' };
  }
  let bsMap = null, bsKhoa = '';
  async function bsNames() {
    const khoa = $id('danhmuc_phongban')?.value || '';
    if (bsMap && bsKhoa === khoa) return bsMap;
    bsMap = new Map(); bsKhoa = khoa;
    try {
      const j = await (await fetch(`laybacsi_theokhoa?khoa=${encodeURIComponent(khoa)}`, { credentials: 'include' })).json();
      (Array.isArray(j) ? j : []).forEach(x => bsMap.set(String(x.MA_NHANVIEN), String(x.TEN_NHANVIEN || '').trim()));
    } catch (_) {}
    const me = currentDoctor();
    if (me.id && !bsMap.has(me.id)) bsMap.set(me.id, me.name);
    return bsMap;
  }
  const bsShort = (map, id) => {
    const n = (map && map.get(String(id))) || '';
    return n ? n.replace(/^(BS|ThS|BSCKI|BSCKII|CNXN|CN|YS|ĐD)[\w.]*\s*/i, '').replace(/^[A-ZĐ]{2,}\.\s*/, '') : (id ? `mã ${id}` : '?');
  };
  // Phiếu mới nhất của 1 BN (đọc API, không cần chọn BN): ngày, STT, người lập tờ điều trị
  async function lastPdt(p) {
    if (!p.sttBenhan) return null;
    const u = `noitru_ds_dotdieutri?stt_benhan=${encodeURIComponent(p.sttBenhan)}&stt_dotdieutri=${encodeURIComponent(p.sttDot || '1')}` +
      '&dvtt=49008&_search=false&rows=100000&page=1&sidx=&sord=asc';
    const j = await (await fetch(u, { credentials: 'include' })).json();
    const a = (Array.isArray(j) ? j : (j && j.rows) || []).map(x => ({ ngay: parseDmy(x.NGAY_LAP), stt: String(x.STT_DIEUTRI), nguoi: String(x.TDT_NGUOILAP || x.NHANVIEN_TAOPHIEU || '') }))
      .filter(x => x.ngay).sort((a, b) => b.ngay - a.ngay || +b.stt - +a.stt);
    return a.length ? { ...a[0], n: a.length } : { n: 0 };
  }

  // ---- Thuốc / vật tư của 1 phiếu: đọc qua đường HIS dùng cho hộp "Dùng toa cũ" (chỉ đọc) ----
  const toaCache = new Map();
  async function toaOf(p, stt) {
    const key = `${p.sttBenhan}|${p.sttDot}|${stt}`;
    if (toaCache.has(key)) return toaCache.get(key);
    if (!p.sttBenhan) return null;
    const get = async nv => {
      const u = `noitru_load_chitiet_toathuoc?matt=${encodeURIComponent(stt)}&nghiepvu=${nv}&dvtt=49008` +
        `&stt_benhan=${encodeURIComponent(p.sttBenhan)}&stt_dotdieutri=${encodeURIComponent(p.sttDot || '1')}`;
      const j = await (await fetch(u, { credentials: 'include' })).json();
      return Array.isArray(j) ? j : (j && j.rows) || [];
    };
    const names = a => a.map(x => String(x.TEN_VAT_TU || x.TENVATTU || '').trim());
    try {
      // Kho của toa nguồn (kho xuất hiện nhiều nhất) - phải chọn đúng kho thì HIS mới chép được
      // (VD toa lấy ở TỦ TRỰC KHOA mà chọn KHO ĐÔNG DƯỢC -> HIS báo "vượt số lượng tồn kho", không chép dòng nào)
      const khoOf = rows => {
        const kc = new Map();
        rows.forEach(x => { const k = String(x.MAKHOVATTU ?? ''); if (k) kc.set(k, (kc.get(k) || 0) + 1); });
        const k = [...kc.entries()].sort((a, b) => b[1] - a[1]).map(e => e[0])[0] || '';
        return [k, (rows.find(x => String(x.MAKHOVATTU) === k) || {}).TENKHOVATTU || ''];
      };
      const dyRows = await get('noitru_toadongy'), thRows = await get('noitru_toathuoc'), vtRows = await get('noitru_toavattu');
      const [dyKho, dyTenKho] = khoOf(dyRows), [thKho, thTenKho] = khoOf(thRows), [vtKho, vtTenKho] = khoOf(vtRows);
      const v = { thuoc: names(thRows), vt: names(vtRows), dy: names(dyRows), dyKho, dyTenKho, thKho, thTenKho, vtKho, vtTenKho };
      toaCache.set(key, v);
      return v;
    } catch (_) { return null; }
  }
  // Phiếu nguồn để lấy thuốc: `want` = STT bạn chọn ở Xem trước; không chọn -> TỰ ĐỘNG:
  // phiếu gần nhất trước ngày mới CÓ THUỐC (phiếu trước trống thì lùi tiếp), không phiếu nào có thuốc -> phiếu gần nhất
  // Phiếu "có thuốc" theo các phần đang chép (toa thuốc / vật tư / Đông Y)
  const hasToa = (t, copy) => !!t && (copy && (copy.thuoc || copy.vattu || copy.dongy)
    ? (copy.thuoc && t.thuoc.length) || (copy.vattu && t.vt.length) || (copy.dongy && t.dy.length)
    : t.thuoc.length);
  async function toaSourceFor(p, ngay, want, copy) {
    const d = parseDmy(ngay);
    const cand = pdtRows().filter(x => parseDmy(x.ngay) < d)
      .sort((a, b) => parseDmy(b.ngay) - parseDmy(a.ngay) || +b.stt - +a.stt);
    if (!cand.length) return null;
    if (want) {
      const x = cand.find(c => c.stt === want);
      if (x) return { stt: x.stt, ngay: x.ngay, toa: await toaOf(p, x.stt), chosen: true };
    }
    for (const x of cand) {
      const toa = await toaOf(p, x.stt);
      if (hasToa(toa, copy)) return { stt: x.stt, ngay: x.ngay, toa, skipped: cand.indexOf(x) };
    }
    return { stt: cand[0].stt, ngay: cand[0].ngay, toa: await toaOf(p, cand[0].stt) };
  }

  // ---- Phiếu điều trị của BN đang chọn (#list_phieudieutri) ----
  const cell = (tr, col) => (tr.querySelector(`td[aria-describedby="list_phieudieutri_${col}"]`)?.textContent || '').trim();
  const pdtRows = () => Array.from(document.querySelectorAll('#list_phieudieutri tr.jqgrow'))
    .map(tr => ({ tr, ngay: cell(tr, 'NGAY_LAP'), stt: cell(tr, 'STT_DIEUTRI') }))
    .filter(x => parseDmy(x.ngay));
  const pdtSig = () => pdtRows().map(x => x.stt + '@' + x.ngay).join(',');
  async function waitPdtStable() {
    let sig = null, since = Date.now();
    const t0 = Date.now();
    while (Date.now() - t0 < 8000) {
      if (stop) throw new Error('Đã dừng');
      const loading = shown($id('load_list_phieudieutri'));
      const s = pdtSig();
      if (s !== sig || loading) { sig = s; since = Date.now(); } else if (Date.now() - since >= 900) return;
      await sleep(150);
    }
  }

  async function selectPatient(p) {
    const grid = $id('gbox_list_benhnhan');
    const row = grid && grid.querySelector(`tr.jqgrow[id="${CSS.escape(p.rowId)}"]`);
    if (!row) throw new Error('Không thấy dòng bệnh nhân trong danh sách (bấm ↻ Tải lại DS)');
    if (!shown(row)) { const t = leftTab('Danh sách bệnh nhân'); if (t) { t.click(); await waitFor(() => shown(row), 3000, 100); } }
    const before = pdtSig();
    (row.querySelectorAll(':scope > td')[p.iName] || row).click();
    const ok = await waitFor(() => norm($id('hoten')?.value) === norm(p.name), 15000, 100);
    if (!ok) throw new Error(`Chọn BN nhưng ô Họ tên vẫn là "${$id('hoten')?.value || ''}"`);
    // Chờ lưới phiếu điều trị nạp xong (đổi so với BN trước, hoặc đứng yên)
    await waitFor(() => pdtSig() !== before, 4000, 150);
    await waitPdtStable();
  }

  // ---- Tạo 1 phiếu (ngày hôm nay) bằng Khám + Lưu; trả về STT phiếu mới ----
  async function createToday(log) {
    const kham = $id('kham');
    if (!kham || kham.disabled) throw new Error('Nút "Khám" đang khóa (BN đang ở chế độ sửa? bấm Hủy/Lưu trước)');
    const oldStt = new Set(pdtRows().map(x => x.stt));
    kham.click();
    // Hỏi "đã được lập N phiếu trong ngày" -> Tiếp tục; thông báo khác -> dừng BN này
    let checkinClosed = false;
    const t0 = Date.now();
    while (Date.now() - t0 < 15000) {
      if (stop) throw new Error('Đã dừng');
      const p = popup();
      if (p) {
        if (/đã được lập \d+ phiếu trong ngày/i.test(p.text)) { log(`    HIS: "${p.text}" -> Tiếp tục`); await closePopup(true); continue; }
        const t = await closePopup(false);
        throw new Error(`HIS báo: ${t}`);
      }
      const dong = $id('dongDialogXmlCheckinBtn');
      if (shown(dong)) { dong.click(); checkinClosed = true; await sleep(400); continue; }
      // Đã vào chế độ khám: nút Lưu mở, Khám khóa, có số phiếu mới
      const luu = $id('luu');
      if (luu && !luu.disabled && kham.disabled && $id('solapphieu')?.value && Date.now() - t0 > 1500) {
        // Hộp XML Checkin có thể hiện chậm -> chờ thêm chút rồi đóng
        if (!checkinClosed) {
          const d = await waitFor(() => shown($id('dongDialogXmlCheckinBtn')) && $id('dongDialogXmlCheckinBtn'), 2500, 150);
          if (d) { d.click(); await sleep(400); }
        }
        break;
      }
      await sleep(150);
    }
    const luu = $id('luu');
    const stt = String($id('solapphieu')?.value || '').trim();
    if (!luu || luu.disabled || !stt) throw new Error('Bấm Khám nhưng HIS chưa mở phiếu mới (quá 15 giây)');
    if (oldStt.has(stt)) throw new Error(`Số phiếu ${stt} đã có từ trước - không lưu để tránh ghi đè`);
    luu.click();
    const done = await waitFor(() => {
      const p = popup();
      if (p) return 'popup';
      return luu.disabled && !kham.disabled ? 'ok' : null;
    }, 15000, 150);
    if (done === 'popup') { const t = await closePopup(true); if (!(luu.disabled && !kham.disabled)) throw new Error(`Lưu phiếu: HIS báo "${t}"`); }
    else if (!done) throw new Error('Bấm Lưu nhưng quá 15 giây HIS chưa lưu xong');
    await waitPdtStable();
    if (!pdtRows().some(x => x.stt === stt)) {
      await sleep(1500); await waitPdtStable();
      if (!pdtRows().some(x => x.stt === stt)) throw new Error(`Đã lưu nhưng không thấy phiếu ${stt} trong danh sách phiếu`);
    }
    return stt;
  }

  // ---- Đổi ngày tạo phiếu: chuột phải -> "Cập nhật ngày tạo phiếu điều trị" ----
  async function setPdtDate(stt, ngay) {
    const tab = leftTab('Phiếu điều trị');
    if (tab) { tab.click(); await sleep(600); }
    const x = pdtRows().find(r => r.stt === stt);
    if (!x) throw new Error(`Không thấy phiếu ${stt}`);
    const td = x.tr.querySelector('td[aria-describedby="list_phieudieutri_NGAY_LAP"]') || x.tr.cells[0];
    try { x.tr.scrollIntoView({ block: 'center' }); } catch (_) {}
    await sleep(200);
    const r = td.getBoundingClientRect();
    const opt = { bubbles: true, cancelable: true, view: window, button: 2, buttons: 2, clientX: r.left + 5, clientY: r.top + 5 };
    td.dispatchEvent(new MouseEvent('mousedown', opt));
    td.dispatchEvent(new MouseEvent('mouseup', opt));
    td.dispatchEvent(new MouseEvent('contextmenu', opt));
    const item = await waitFor(() => Array.from(document.querySelectorAll('li, span'))
      .find(e => e.textContent.trim() === 'Cập nhật ngày tạo phiếu điều trị' && shown(e)), 3000, 100);
    if (!item) throw new Error('Không mở được menu chuột phải của phiếu');
    const li = item.closest('li') || item;
    ['mouseenter', 'mouseover', 'mousedown', 'mouseup', 'click'].forEach(t => li.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, view: window, button: 0 })));
    // Có thể HIS báo "Phiếu điều trị đã được dự trù thuốc"
    const dlg = await waitFor(() => (popup() && 'popup') || (shown($id('capnhatngaytaophieu')) && 'dlg'), 4000, 100);
    if (dlg === 'popup') throw new Error('HIS báo: ' + await closePopup(true));
    if (!dlg) throw new Error('Không mở được hộp "Cập nhật ngày tạo phiếu điều trị"');
    const cur = $id('ngaylap_dt')?.value || '';
    if (cur && cur !== x.ngay) throw new Error(`Hộp cập nhật đang hiện ngày lập ${cur}, khác phiếu ${stt} (${x.ngay}) -> dừng`);
    const inp = $id('ngaycapnhat_dt');
    inp.value = ngay;
    inp.dispatchEvent(new Event('change', { bubbles: true }));
    // Đóng lịch chọn ngày (nếu đang mở) cho khỏi che
    const dp = $id('ui-datepicker-div'); if (shown(dp)) dp.style.display = 'none';
    $id('capnhatngaytaophieu').click();
    const p = await waitFor(() => popup(), 10000, 150);
    if (!p) throw new Error('Bấm Cập nhật nhưng HIS không trả lời');
    if (/Ngày phiếu điều trị < ngày nhập viện/i.test(p.text)) { await closePopup(false); throw new Error('Ngày mới nhỏ hơn ngày nhập viện -> không đổi'); }
    const t = await closePopup(true);
    if (!/thành công/i.test(t)) throw new Error('HIS báo: ' + t);
    // Đóng hộp cập nhật nếu còn mở
    const box = $id('capnhatngaytaophieu').closest('.ui-dialog');
    const cl = box && box.querySelector('.ui-dialog-titlebar-close');
    if (cl && shown(box)) cl.click();
    await sleep(800); await waitPdtStable();
    const after = pdtRows().find(r => r.stt === stt);
    if (!after || after.ngay !== ngay) throw new Error(`HIS báo thành công nhưng phiếu ${stt} vẫn ghi ngày ${after ? after.ngay : '?'}`);
  }

  // ---- Chép từ phiếu trước: Sửa -> y lệnh + giờ lập -> Dùng toa cũ (thuốc, vật tư) -> Lưu ----
  // Phiếu nguồn = phiếu có ngày gần nhất TRƯỚC ngày mới (ưu tiên phiếu có y lệnh, số phiếu lớn nhất)
  function sourceFor(ngay) {
    const d = parseDmy(ngay);
    // Phiếu gần nhất CÓ y lệnh (phiếu trước trống y lệnh - VD tạo dở - thì lùi tiếp); không phiếu nào có -> phiếu gần nhất
    const cand = pdtRows().filter(x => parseDmy(x.ngay) < d)
      .map(x => ({ ...x, ylenh: cellRaw(x.tr, 'TDT_YLENH'), gio: gioOf(x.tr) }))
      .sort((a, b) => parseDmy(b.ngay) - parseDmy(a.ngay) || +b.stt - +a.stt);
    if (!cand.length) return null;
    const i = cand.findIndex(x => x.ylenh.trim());
    return i < 0 ? cand[0] : { ...cand[i], skipped: i };
  }
  // Giờ lập tờ điều trị (HH:mm:ss); ô có thể chỉ có HH:mm
  function gioOf(tr) {
    const m = /(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(cell(tr, 'NGAYGIOLAP_TDT') || cell(tr, 'NGAYGIOLAP'));
    return m ? `${m[1].padStart(2, '0')}:${m[2]}:${m[3] || '00'}` : '';
  }
  const cellRaw = (tr, col) => tr.querySelector(`td[aria-describedby="list_phieudieutri_${col}"]`)?.textContent || '';

  async function pickPdt(stt) {
    const tab = leftTab('Phiếu điều trị');
    if (tab) { tab.click(); await sleep(500); }
    const x = pdtRows().find(r => r.stt === stt);
    if (!x) throw new Error(`Không thấy phiếu ${stt}`);
    const td = Array.from(x.tr.cells).find(shown) || x.tr.cells[0];
    try { x.tr.scrollIntoView({ block: 'center' }); } catch (_) {}
    td.click();
    if (!await waitFor(() => String($id('solapphieu')?.value || '').trim() === stt, 10000, 150)) throw new Error(`Chọn phiếu ${stt} nhưng HIS chưa nạp`);
    await sleep(1200); // chờ HIS nạp toa thuốc / vật tư của phiếu
  }

  // Bấm tab dưới (Toa thuốc / Vật tư y tế) chứa nút `btnId`
  function openBottomTab(text) {
    const a = Array.from(document.querySelectorAll('a')).find(x => x.textContent.trim() === text && shown(x) && x.closest('ul'));
    if (a) a.click();
  }

  // Dùng toa cũ: mở hộp, chọn đúng phiếu nguồn, Load toa cũ. Trả về số dòng đã chép (0 = phiếu nguồn không có)
  async function dungToaCu(btnId, tabText, gridId, src, label, log, kho) {
    // Số dòng phiếu nguồn có (đọc API lúc Xem trước / chọn nguồn); null = không biết
    const t = src && src.toa;
    const expect = !t ? null : btnId === 'dungtoacu_vtyt' ? t.vt.length : btnId === 'bt_dungtoacu_dongy' ? t.dy.length : t.thuoc.length;
    if (expect === 0) { log(`    ${label}: phiếu ${src.ngay} không có -> bỏ qua`); return 0; }
    openBottomTab(tabText);
    await sleep(400);
    // Nút có thể còn khóa một lúc sau khi chép phần trước (HIS đang xử lý) -> chờ tối đa 6 giây
    const btn = await waitFor(() => { const b = $id(btnId); return b && !b.disabled ? b : null; }, 6000, 200);
    if (!btn) throw new Error(`Nút "Dùng toa cũ" (${label}) đang khóa`);
    const have = document.querySelectorAll(`#${gridId} tr.jqgrow`).length;
    if (have) { log(`    ${label}: phiếu mới đã có ${have} dòng -> không chép thêm (tránh trùng)`); return have; }
    // Chọn kho giống toa nguồn (VD Đông Y: mặc định KHO NỘI TRÚ -> HIS báo "không thêm được vào toa")
    // kho.soft: kho cấu hình theo khoa - HIS không có kho đó thì giữ kho hiện tại, chỉ cảnh báo
    if (kho && kho.sel && kho.value) {
      const s = $id(kho.sel);
      const has = s && Array.from(s.options).some(o => o.value === kho.value);
      if (!s && !kho.soft) throw new Error(`${label}: không thấy ô chọn kho`);
      if (s && !has && !kho.soft) throw new Error(`${label}: ô chọn kho không có kho "${kho.name || kho.value}" của toa nguồn`);
      if (!has) log(`    ${label}: ⚠ ô chọn kho không có kho "${kho.name || kho.value}" (cấu hình theo khoa) -> giữ kho hiện tại`);
      else if (s.value !== kho.value) {
        s.value = kho.value;
        s.dispatchEvent(new Event('change', { bubbles: true }));
        await sleep(600);
      }
      if (s && s.selectedIndex >= 0) log(`    ${label}: kho ${s.options[s.selectedIndex].text.trim()}`);
    }
    // Đánh dấu các dòng cũ của hộp Dùng toa cũ (còn lại từ lần chép trước, VD Thuốc rồi tới Vật tư):
    // HIS nạp lại danh sách phiếu bằng ajax -> phải chờ dòng MỚI, không thì bấm nhầm dòng cũ (đang được chọn sẵn)
    // làm HIS không nạp thuốc của phiếu nguồn -> tưởng phiếu không có, bỏ qua.
    document.querySelectorAll('#list_ngaykham_tc tr.jqgrow').forEach(r => { r.dataset.bhytOld = '1'; });
    btn.click();
    const load = await waitFor(() => (popup() && 'popup') || (shown($id('bt_loadtoacu_tc')) && 'dlg'), 8000, 150);
    if (load === 'popup') throw new Error(`${label}: HIS báo "${await closePopup(true)}"`);
    if (!load) throw new Error(`${label}: không mở được hộp "Dùng toa cũ"`);
    const dongHop = async () => { if (shown($id('bt_dong_tc'))) { $id('bt_dong_tc').click(); await sleep(400); } };
    const sttOf = r => (r.querySelector('td[aria-describedby="list_ngaykham_tc_STT_DIEUTRI"]')?.textContent || '').trim();
    const loading = id => shown($id('load_' + id));
    const row = await waitFor(() => {
      if (loading('list_ngaykham_tc')) return null;
      const rs = Array.from(document.querySelectorAll('#list_ngaykham_tc tr.jqgrow')).filter(r => !r.dataset.bhytOld);
      return rs.find(r => sttOf(r) === src.stt) || null;
    }, 12000, 150);
    if (!row) { await dongHop(); throw new Error(`${label}: hộp Dùng toa cũ không có phiếu ${src.stt} (hoặc HIS nạp danh sách quá 12 giây)`); }
    // Luôn bấm chọn dòng phiếu nguồn để HIS nạp thuốc của phiếu đó (bảng thuốc đã bị HIS xóa lúc mở hộp)
    (Array.from(row.cells).find(shown) || row.cells[0]).click();
    await waitFor(() => row.getAttribute('aria-selected') === 'true', 3000, 100);
    // Chờ bảng thuốc của phiếu nguồn nạp xong: đủ số dòng đã biết, hoặc đứng yên;
    // chưa có dòng nào thì chờ ít nhất 4 giây (HIS chậm) trước khi kết luận phiếu không có
    let n = -1, since = Date.now();
    const t0 = Date.now();
    while (Date.now() - t0 < 15000) {
      const k = loading('list_thuocbhyt_tc') ? -1 : document.querySelectorAll('#list_thuocbhyt_tc tr.jqgrow').length;
      if (expect && k >= expect) { n = k; break; }
      if (k !== n) { n = k; since = Date.now(); }
      else if (k > 0 && Date.now() - since > 1200) break;
      else if (k === 0 && Date.now() - t0 > (expect ? 10000 : 4000)) break;
      await sleep(150);
    }
    if (n < 0) n = 0;
    if (!n) {
      await dongHop();
      if (expect) throw new Error(`${label}: phiếu ${src.ngay} có ${expect} dòng nhưng hộp Dùng toa cũ không nạp được (HIS chậm) - chạy lại`);
      log(`    ${label}: phiếu ${src.ngay} không có -> bỏ qua`); return 0;
    }
    const thang = $id('sothang_vpc');
    if (kho && kho.sel === 'tuthuoctoadongy' && shown(thang)) log(`    ${label}: số thang ${thang.value || '?'} (theo phiếu ${src.ngay})`);
    $id('bt_loadtoacu_tc').click();
    const msgs = [];
    const done = await waitFor(() => {
      const p = popup();
      if (p) { msgs.push(p.text); const b = p.ok; if (b) b.click(); return null; }
      return !shown($id('bt_loadtoacu_tc')) && document.querySelectorAll(`#${gridId} tr.jqgrow`).length ? 'ok' : null;
    }, 15000, 200);
    if (shown($id('bt_loadtoacu_tc'))) { $id('bt_dong_tc').click(); await sleep(400); }
    msgs.forEach(m => log(`    ${label}: HIS báo "${m}"`));
    // Chờ lưới toa nạp xong (đứng yên 1,2 giây) rồi mới đếm
    let got = -1, st = Date.now();
    const t1 = Date.now();
    while (Date.now() - t1 < 8000) {
      const k = document.querySelectorAll(`#${gridId} tr.jqgrow`).length;
      if (k !== got) { got = k; st = Date.now(); } else if (Date.now() - st > 1200 && (k >= n || Date.now() - t1 > 4000)) break;
      await sleep(200);
    }
    if (!done && !got) throw new Error(`${label}: Load toa cũ nhưng không thấy dòng nào được chép`);
    log(`    ${label}: đã chép ${got}/${n} dòng từ phiếu ${src.ngay}`);
    if (got < n) warns.push(`${label} thiếu ${n - got}/${n}`);
    return got;
  }

  // ---- Bài thuốc Đông Y (danh mục bài thuốc của BV) ----
  let btCache = null;
  async function baiThuocList(fresh) {
    if (btCache && !fresh) return btCache;
    const j = await (await fetch('danhsachbaithuoc?_search=false&rows=1000&page=1&sidx=&sord=asc', { credentials: 'include' })).json();
    btCache = (Array.isArray(j) ? j : (j && j.rows) || []).filter(x => String(x.TRANG_THAI ?? 1) === '1')
      .map(x => ({ ma: String(x.MA_BAI_THUOC), ten: String(x.TEN_BAI_THUOC || '').trim() }));
    return btCache;
  }
  const btDetail = new Map();
  async function baiThuocDetail(ma) {
    if (btDetail.has(ma)) return btDetail.get(ma);
    const j = await (await fetch(`danhsachchitietbaithuoc?MaBaiThuoc=${encodeURIComponent(ma)}&_search=false&rows=1000&page=1&sidx=&sord=asc`, { credentials: 'include' })).json();
    const a = (Array.isArray(j) ? j : (j && j.rows) || []).map(x => `${String(x.TENVATTU || '').trim()} ${x.SOLUONG}${x.DVT ? String(x.DVT).toLowerCase() : ''}`);
    btDetail.set(ma, a);
    return a;
  }
  // Toa Đông Y -> Lấy bài thuốc -> nhấp đúp bài thuốc -> số thang -> Chọn làm toa thuốc -> Tiếp tục
  async function layBaiThuoc(bt, thang, khoVal, log) {
    const label = 'Toa Đông Y';
    openBottomTab('Toa Đông Y');
    await sleep(400);
    const btn = $id('load_btdy');
    if (!btn || btn.disabled) throw new Error(`${label}: nút "Lấy bài thuốc" đang khóa`);
    const have = document.querySelectorAll('#list_thuocdongy tr.jqgrow').length;
    if (have) { log(`    ${label}: phiếu mới đã có ${have} vị -> không lấy bài thuốc (tránh trùng)`); return have; }
    const s = $id('tuthuoctoadongy');
    if (s && khoVal && s.value !== khoVal) {
      if (!Array.from(s.options).some(o => o.value === khoVal)) throw new Error(`${label}: ô chọn kho không có kho đã chọn`);
      s.value = khoVal; s.dispatchEvent(new Event('change', { bubbles: true })); await sleep(600);
    }
    if (s) log(`    ${label}: kho ${s.options[s.selectedIndex].text.trim()}`);
    btn.click();
    const row = await waitFor(() => Array.from(document.querySelectorAll('#list_danhsachbaithuoc tr.jqgrow'))
      .find(r => (r.querySelector('td[aria-describedby="list_danhsachbaithuoc_MA_BAI_THUOC"]')?.textContent || '').trim() === bt.ma), 8000, 150);
    const close = async () => { const x = $id('thoat_modal'); if (shown(x)) { x.click(); await sleep(400); } };
    if (!row) { await close(); throw new Error(`${label}: hộp bài thuốc không có "${bt.ten}"`); }
    const td = Array.from(row.cells).find(shown) || row.cells[0];
    td.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, view: window }));
    if (!await waitFor(() => $id('mabaithuoc_hd')?.value === bt.ma, 4000, 100)) { await close(); throw new Error(`${label}: chọn bài thuốc "${bt.ten}" không được`); }
    // Chờ chi tiết bài thuốc nạp xong (đứng yên)
    let n = -1, since = Date.now();
    const t0 = Date.now();
    while (Date.now() - t0 < 6000) {
      const k = document.querySelectorAll('#list_baithuoc_chitiet tr.jqgrow').length;
      if (k !== n) { n = k; since = Date.now(); } else if (k && Date.now() - since > 900) break;
      await sleep(150);
    }
    if (!n) { await close(); throw new Error(`${label}: bài thuốc "${bt.ten}" không có vị nào`); }
    const st = $id('baithuoc_sothan');
    st.value = String(thang); st.dispatchEvent(new Event('change', { bubbles: true }));
    $id('load_baithuoc').click();
    const msgs = [];
    const done = await waitFor(() => {
      const p = popup();
      if (p) {
        if (!/Bạn có chắc lấy bài thuốc/i.test(p.text)) msgs.push(p.text);
        if (p.ok) p.ok.click();
        return null;
      }
      return !shown($id('baithuocdongy_modal')) ? 'ok' : null;
    }, 15000, 200);
    // HIS báo vị không thêm được sau khi đóng hộp -> đọc thêm một lúc
    let got = -1, gs = Date.now();
    const t1 = Date.now();
    while (Date.now() - t1 < 8000) {
      const p = popup();
      if (p) { msgs.push(p.text); if (p.ok) p.ok.click(); await sleep(300); continue; }
      const k = document.querySelectorAll('#list_thuocdongy tr.jqgrow').length;
      if (k !== got) { got = k; gs = Date.now(); } else if (Date.now() - gs > 1500 && (k >= n || Date.now() - t1 > 4000)) break;
      await sleep(200);
    }
    if (!done) await close();
    msgs.forEach(m => log(`    ${label}: ⚠ HIS báo "${m}"`));
    if (msgs.length && +thang !== 1) log(`    ${label}: ⚠ HIS có vị không thêm được -> ô "Số than" có thể chưa đổi thành ${thang}, kiểm tra lại`);
    if (!got) throw new Error(`${label}: lấy bài thuốc "${bt.ten}" nhưng không có vị nào vào toa`);
    log(`    ${label}: bài thuốc "${bt.ten}" x ${thang} thang -> ${got}/${n} vị`);
    if (got < n) warns.push(`Đông Y thiếu ${n - got}/${n} vị`);
    return got;
  }

  async function fillFromPrev(stt, ngay, opts, log, toaSrc) {
    const src = sourceFor(ngay);
    if (!src) { log('    Không có phiếu trước để chép'); return; }
    const tsrc = toaSrc || src; // phiếu lấy thuốc / vật tư (chọn ở Xem trước hoặc tự động)
    await pickPdt(stt);
    const sua = $id('sua');
    if (!sua || sua.disabled) throw new Error('Nút "Sửa" đang khóa');
    sua.click();
    const ok = await waitFor(() => { const p = popup(); if (p) return 'popup'; return !$id('luu').disabled && 'ok'; }, 8000, 150);
    if (ok === 'popup') throw new Error('Sửa: HIS báo "' + await closePopup(true) + '"');
    if (!ok) throw new Error('Bấm Sửa nhưng HIS chưa mở chế độ sửa');
    // Y lệnh + giờ lập: điền ngay (và điền lại trước khi Lưu, phòng khi HIS nạp lại form sau Dùng toa cũ)
    const setYlenh = () => {
      const yl = $id('ylenh');
      if (opts.ylenh && yl && src.ylenh.trim() && !yl.value.trim()) { yl.value = src.ylenh; yl.dispatchEvent(new Event('change', { bubbles: true })); }
      // Ngày giờ lập: LUÔN = ngày phiếu mới + giờ lập của phiếu trước (kể cả không chép y lệnh)
      const ng = $id('ngaylap_tdt'), gi = $id('giolap_tdt');
      if (ng && ng.value !== ngay) { ng.value = ngay; ng.dispatchEvent(new Event('change', { bubbles: true })); }
      if (gi && src.gio && gi.value !== src.gio) { gi.value = src.gio; gi.dispatchEvent(new Event('change', { bubbles: true })); }
    };
    setYlenh();
    if (!opts.ylenh) log(`    Ngày giờ lập: ${ngay} ${src.gio || '?'} (giờ của phiếu ${src.stt} ngày ${src.ngay})`);
    else {
      log(src.ylenh.trim()
        ? `    Y lệnh + giờ lập (${ngay} ${src.gio || '?'}) lấy theo phiếu ${src.stt} ngày ${src.ngay}${src.skipped ? ` - lùi qua ${src.skipped} phiếu không có y lệnh` : ''}`
        : `    ⚠ Các phiếu trước đều không có y lệnh -> chỉ lấy giờ lập ${src.gio || '?'} (phiếu ${src.stt})`);
    }
    // Lỗi chép toa: vẫn Lưu phần y lệnh + giờ lập rồi mới báo lỗi
    let toaErr = null;
    try {
      const kk = opts.kho || {};
      // Kho: ưu tiên kho của toa nguồn (nếu ô kho trên HIS có); không có thì dùng kho cấu hình theo khoa
      const st = tsrc.toa || {};
      const khoPick = (sel, srcV, srcN, cfgV, cfgN) => {
        const s = $id(sel);
        if (srcV && s && Array.from(s.options).some(o => o.value === srcV)) return { sel, value: srcV, name: srcN, soft: true };
        return cfgV ? { sel, value: cfgV, name: cfgN, soft: true } : null;
      };
      if (opts.thuoc) await dungToaCu('dungtoacu_bhyt', 'Toa thuốc', 'list_thuocbhyt', tsrc, 'Thuốc', log,
        khoPick('tuthuoctoathuoc', st.thKho, st.thTenKho, kk.thuoc, kk.thuocTen));
      if (opts.vattu) await dungToaCu('dungtoacu_vtyt', 'Vật tư y tế', 'list_vattubhyt', tsrc, 'Vật tư y tế', log,
        khoPick('tuthuoctoavattu', st.vtKho, st.vtTenKho, kk.vattu, kk.vattuTen));
      if (opts.dyBt) {
        if (!$id('load_btdy')) log('    Toa Đông Y: trang HIS không có nút Lấy bài thuốc -> bỏ qua');
        else await layBaiThuoc(opts.dyBt, opts.dyThang, opts.dyKho, log);
      } else if (opts.dongy) {
        const t = tsrc.toa;
        if (!t) log('    Toa Đông Y: không đọc được toa nguồn -> bỏ qua');
        else if (!t.dy.length) log(`    Toa Đông Y: phiếu ${tsrc.ngay} không có -> bỏ qua`);
        else if (!$id('bt_dungtoacu_dongy')) log('    Toa Đông Y: trang HIS không có tab Toa Đông Y -> bỏ qua');
        else await dungToaCu('bt_dungtoacu_dongy', 'Toa Đông Y', 'list_thuocdongy', tsrc, 'Toa Đông Y', log,
          { sel: 'tuthuoctoadongy', value: t.dyKho, name: t.dyTenKho });
      }
    } catch (e) {
      if (e.message === 'Đã dừng') throw e;
      toaErr = e;
      log(`    ❌ ${e.message} -> vẫn Lưu y lệnh + giờ lập`);
      if (shown($id('bt_dong_tc'))) { $id('bt_dong_tc').click(); await sleep(400); }
      await closePopup(true).catch(() => {});
    }
    setYlenh();
    openBottomTab('Toa thuốc');
    const luu = $id('luu');
    luu.click();
    const saved = await waitFor(() => { const p = popup(); if (p) return 'popup'; return luu.disabled && !$id('kham').disabled && 'ok'; }, 15000, 150);
    if (saved === 'popup') { const t = await closePopup(true); if (!luu.disabled) throw new Error(`Lưu: HIS báo "${t}"`); }
    else if (!saved) throw new Error('Bấm Lưu nhưng quá 15 giây HIS chưa lưu xong');
    await sleep(800); await waitPdtStable();
    const row = pdtRows().find(r => r.stt === stt);
    if (opts.ylenh && row && src.ylenh.trim() && !cellRaw(row.tr, 'TDT_YLENH').trim()) throw new Error('Đã Lưu nhưng y lệnh phiếu mới vẫn trống');
    if (row && src.gio) {
      const g = gioOf(row.tr);
      if (g && g !== src.gio) log(`    ⚠ Giờ lập sau khi Lưu là ${g}, không phải ${src.gio}`);
    }
    if (toaErr) throw toaErr;
  }

  // ---- Đối chiếu sau khi Lưu: đọc lại toa của phiếu mới TỪ MÁY CHỦ HIS (không dựa vào lưới trên màn hình)
  // và so từng tên thuốc / vật tư / vị Đông Y với phiếu nguồn. Thiếu món nào -> ghi tên vào cảnh báo.
  async function verifyToa(p, stt, src, copy, log) {
    toaCache.delete(`${p.sttBenhan}|${p.sttDot}|${stt}`);
    let now = null;
    for (let i = 0; i < 3 && !now; i++) { now = await toaOf(p, stt); if (!now) await sleep(1000); }
    toaCache.delete(`${p.sttBenhan}|${p.sttDot}|${stt}`); // phiếu mới còn có thể sửa -> không giữ cache
    if (!now) { log('    🔎 Đối chiếu: không đọc được toa phiếu mới từ HIS'); warns.push('chưa đối chiếu được toa'); return; }
    const norm = s => String(s).toLowerCase().replace(/\s+/g, ' ').trim();
    const parts = [
      copy.thuoc && ['Thuốc', src.toa.thuoc, now.thuoc],
      copy.vattu && ['Vật tư', src.toa.vt, now.vt],
      copy.dongy && !copy.dyBt && ['Đông Y', src.toa.dy, now.dy],
    ].filter(Boolean);
    const out = [];
    for (const [lb, a, b] of parts) {
      const left = b.map(norm);
      const miss = [];
      a.forEach(x => { const i = left.indexOf(norm(x)); if (i >= 0) left.splice(i, 1); else miss.push(x); });
      out.push(`${lb} ${a.length - miss.length}/${a.length}`);
      if (miss.length) warns.push(`${lb} thiếu: ${miss.slice(0, 5).join(', ')}${miss.length > 5 ? ` (+${miss.length - 5})` : ''}`);
    }
    if (parts.length) log(`    🔎 Đối chiếu với HIS (phiếu ${stt} so phiếu ${src.stt}): ${out.join(' · ')}`);
  }

  // ---- 1 bệnh nhân ----
  const toaTxt = t => t ? `${t.thuoc.length} thuốc, ${t.vt.length} VT${t.dy.length ? `, ${t.dy.length} vị ĐY` : ''}` : 'không đọc được toa';
  async function processPatient(p, n, dry, log, maxD, copy = {}, want = '') {
    await selectPatient(p);
    const rows = pdtRows();
    if (!rows.length) return { st: 'skip', note: 'Chưa có phiếu điều trị nào -> tạo tay phiếu đầu tiên' };
    // Chống tạo nhầm BN của bác sĩ khác: phiếu gần nhất phải do chính bạn lập
    if (copy.onlyMine) {
      const me = currentDoctor();
      const lt = rows.slice().sort((a, b) => parseDmy(b.ngay) - parseDmy(a.ngay) || +b.stt - +a.stt)[0];
      const who = cell(lt.tr, 'TDT_NGUOILAP');
      if (me.id && who && who !== me.id) {
        return { st: 'skip', note: `Phiếu gần nhất (${lt.ngay}, phiếu ${lt.stt}) do BS ${bsShort(await bsNames(), who)} lập -> không phải BN của bạn, bỏ qua (bỏ tick "Chỉ BN của tôi" nếu cần tạo)` };
      }
    }
    const last = rows.map(x => parseDmy(x.ngay)).reduce((a, b) => (b > a ? b : a));
    const plan = Array.from({ length: n }, (_, i) => addDays(last, i + 1)).filter(d => !maxD || d <= maxD).map(fmtDmy);
    if (!plan.length) return { st: 'skip', note: `Phiếu mới nhất đã tới ${fmtDmy(last)} (giới hạn ${fmtDmy(maxD)}) -> không tạo thêm` };
    log(`  Phiếu mới nhất: ${fmtDmy(last)} -> cần tạo: ${plan.join(', ')}`);
    const useToa = copy.thuoc || copy.vattu || copy.dongy;
    if (dry) {
      if (copy.dyBt) {
        let a = null;
        try { a = await baiThuocDetail(copy.dyBt.ma); } catch (_) {}
        log(`  Toa Đông Y: bài thuốc "${copy.dyBt.ten}" x ${copy.dyThang} thang${a ? ` (${a.length} vị)` : ''}`);
      }
      if (!useToa) return { st: 'dry', note: `Sẽ tạo phiếu ngày ${plan.join(', ')}` };
      const k = copy.kho;
      if (k && ((copy.thuoc && k.thuoc) || (copy.vattu && k.vattu)))
        log(`  Kho (theo khoa): ${[copy.thuoc && k.thuoc && `thuốc ${k.thuocTen}`, copy.vattu && k.vattu && `vật tư ${k.vattuTen}`].filter(Boolean).join(', ')}`);
      // Danh sách phiếu có thể lấy thuốc (mới -> cũ) + phiếu tự động chọn
      const cands = [];
      for (const x of pdtRows().filter(r => parseDmy(r.ngay) < parseDmy(plan[0])).sort((a, b) => parseDmy(b.ngay) - parseDmy(a.ngay) || +b.stt - +a.stt)) {
        cands.push({ stt: x.stt, ngay: x.ngay, toa: await toaOf(p, x.stt) });
      }
      const auto = await toaSourceFor(p, plan[0], '', copy);
      const ch = want && cands.find(c => c.stt === want);
      const use = ch || auto;
      log(`  Lấy thuốc theo: phiếu ${use ? `${use.stt} ngày ${use.ngay} (${toaTxt(use.toa)})` : '?'}${ch ? ' - bạn chọn' : auto && auto.skipped ? ` - tự lùi qua ${auto.skipped} phiếu không có thuốc` : ' - tự động'}`);
      return { st: 'dry', note: `Sẽ tạo phiếu ngày ${plan.join(', ')} - đổi phiếu lấy thuốc ở ô "Lấy thuốc theo" dưới tên BN`, cands, autoStt: auto ? auto.stt : '' };
    }
    const made = [];
    for (const ngay of plan) {
      if (stop) break;
      // Kiểm tra lại: ngày này đã có phiếu (VD người khác vừa tạo) thì bỏ qua
      if (pdtRows().some(x => x.ngay === ngay)) { log(`  ⏭ Ngày ${ngay} đã có phiếu`); continue; }
      // Phiếu lấy thuốc: ngày đầu theo lựa chọn của bạn; các ngày sau tự động (= phiếu vừa tạo, đã có thuốc)
      let toaSrc = null;
      if (useToa) {
        toaSrc = await toaSourceFor(p, ngay, ngay === plan[0] ? want : '', copy);
        if (toaSrc) log(`    Lấy thuốc theo phiếu ${toaSrc.stt} ngày ${toaSrc.ngay} (${toaTxt(toaSrc.toa)})` +
          (toaSrc.chosen ? ' - bạn chọn' : toaSrc.skipped ? ` - tự lùi qua ${toaSrc.skipped} phiếu không có thuốc` : ''));
      }
      const stt = await createToday(log);
      log(`    Đã tạo phiếu số ${stt} (ngày hôm nay) -> đổi sang ${ngay}`);
      try { await setPdtDate(stt, ngay); }
      catch (e) { throw new Error(`Phiếu ${stt} đã tạo nhưng CHƯA đổi được sang ngày ${ngay}: ${e.message} -> sửa tay (chuột phải phiếu -> Cập nhật ngày tạo phiếu điều trị)`); }
      log(`    Phiếu ${stt}: đã đổi sang ngày ${ngay}`);
      warns = [];
      { // luôn Sửa phiếu mới để Ngày giờ lập theo giờ của phiếu trước (kèm y lệnh / thuốc nếu chọn)
        try { await fillFromPrev(stt, ngay, copy, log, toaSrc); }
        catch (e) {
          if (e.message === 'Đã dừng') throw e;
          throw new Error(`Phiếu ${stt} (ngày ${ngay}) đã tạo nhưng chép từ phiếu trước bị lỗi: ${e.message} -> kiểm tra/làm tay phần còn lại`);
        }
      }
      if (toaSrc && toaSrc.toa) await verifyToa(p, stt, toaSrc, copy, log);
      const w = warns.length ? ` ⚠ ${warns.join('; ')} - kiểm tra lại toa` : '';
      made.push(`${ngay} (phiếu ${stt})${w}`);
      log(`  ${w ? '⚠' : '✅'} Phiếu ${stt}: ngày ${ngay}${w}`);
    }
    return { st: made.length ? 'ok' : 'skip', note: made.length ? `Đã tạo ${made.join(', ')}` : 'Không cần tạo' };
  }

  // ---- Giao diện ----
  function buildUi() {
    if ($id('bhyt-tpdt-launch')) return;
    const launch = document.createElement('button');
    launch.id = 'bhyt-tpdt-launch';
    launch.type = 'button';
    launch.textContent = '📝 Tạo Phiếu điều trị';
    launch.title = 'Tạo phiếu điều trị cho ngày kế tiếp (sau phiếu mới nhất) của các bệnh nhân được chọn';
    document.body.appendChild(launch);

    const panel = document.createElement('div');
    panel.id = 'bhyt-tpdt-panel';
    panel.innerHTML = `
      <div class="tp-head"><b>Tạo phiếu điều trị ngày kế tiếp ${verTag()}</b><span class="tp-x" title="Đóng">✕</span></div>
      <div class="tp-opt">Mỗi BN tạo thêm <select class="tp-n">${[1, 2, 3, 4, 5, 6, 7].map(i => `<option value="${i}">${i}</option>`).join('')}</select> ngày
        (tính từ <b>sau phiếu mới nhất</b>). Không tạo quá ngày <input type="date" class="tp-max"><br>
        Chép từ phiếu ngày trước: <label><input type="checkbox" class="tp-yl" checked> Y lệnh + giờ lập</label>
        <label><input type="checkbox" class="tp-th" checked> Toa thuốc</label>
        <label><input type="checkbox" class="tp-vt" checked> Vật tư y tế</label>
        <div class="tp-dyrow"><label title="Chỉ tick khi khoa dùng thuốc Đông Y (thuốc thang). Lựa chọn được nhớ trên máy này."><input type="checkbox" class="tp-dy"> Toa Đông Y</label>
          <span class="tp-dyopt"><select class="tp-dysrc">
          <option value="prev" title="Dùng toa cũ: chép toa Đông Y đúng kho + số thang của phiếu nguồn; phiếu nguồn không có thì bỏ qua">theo phiếu trước</option>
          <option value="bt" title="Lấy bài thuốc mẫu của BV: số lượng mỗi vị = lượng trong bài x số thang">theo bài thuốc</option></select>
          <span class="tp-btbox"><select class="tp-bt"><option value="">(đang tải...)</option></select>
          x <input type="number" class="tp-thang" min="1" max="60" value="1"> thang, kho <select class="tp-dykho"></select></span></span></div>
        <div class="tp-khorow" title="Kho chọn sẵn trên HIS trước khi Dùng toa cũ, lưu riêng cho từng khoa (theo ô Khoa đang chọn trên HIS).\nĐổi khoa trên HIS để cấu hình khoa khác. &quot;Mặc định HIS&quot; = không đổi kho.">Kho <b class="tp-khoten"></b>: thuốc <select class="tp-khoth"></select>
          vật tư <select class="tp-khovt"></select></div></div>
      <div class="tp-bar"><label><input type="checkbox" class="tp-all"> Chọn tất cả</label>
        <label title="Ẩn BN có phiếu điều trị gần nhất do bác sĩ khác lập; khi chạy cũng kiểm tra lại và bỏ qua BN đó"><input type="checkbox" class="tp-mine" checked> Chỉ BN của tôi</label><span class="tp-count"></span><button type="button" class="tp-reload">↻ Tải lại DS</button></div>
      <div class="tp-list"></div>
      <div class="tp-actions">
        <button type="button" class="tp-dry" title="Chọn từng BN, xem phiếu mới nhất và ngày sẽ tạo - KHÔNG tạo">Xem trước</button>
        <button type="button" class="tp-go">Tạo phiếu</button>
        <button type="button" class="tp-stop" disabled>Dừng</button>
      </div>
      <div class="tp-status"></div>
      <div class="tp-log"></div>`;
    document.body.appendChild(panel);
    const $ = s => panel.querySelector(s);
    const mx = addDays(today(), 7);
    $('.tp-max').value = `${mx.getFullYear()}-${String(mx.getMonth() + 1).padStart(2, '0')}-${String(mx.getDate()).padStart(2, '0')}`;

    // ---- Toa Đông Y: theo phiếu trước / theo bài thuốc (lưu lựa chọn) ----
    const DY_KEY = 'taoPdtDongY';
    let dySaved = {};
    const dySave = () => {
      dySaved = { on: $('.tp-dy').checked, src: $('.tp-dysrc').value, bt: $('.tp-bt').value || dySaved.bt || '', thang: $('.tp-thang').value, kho: $('.tp-dykho').value || dySaved.kho || '' };
      try { chrome.storage.local.set({ [DY_KEY]: dySaved }); } catch (_) {}
    };
    const dySync = () => {
      $('.tp-dyopt').style.display = $('.tp-dy').checked ? '' : 'none';
      $('.tp-btbox').style.display = $('.tp-dysrc').value === 'bt' ? '' : 'none';
    };
    const btTip = async () => {
      const ma = $('.tp-bt').value;
      $('.tp-bt').title = '';
      if (!ma) return;
      try { const a = await baiThuocDetail(ma); if ($('.tp-bt').value === ma) $('.tp-bt').title = `${a.length} vị: ${a.join(', ')}`; } catch (_) {}
    };
    const fillDy = async () => {
      // Kho: lấy từ ô kho của tab Toa Đông Y trên HIS; mặc định kho có chữ "ĐÔNG DƯỢC"
      const hk = $id('tuthuoctoadongy');
      const ks = hk ? Array.from(hk.options).map(o => ({ v: o.value, t: o.text.trim() })) : [];
      if (ks.length) {
        const want = dySaved.kho && ks.some(k => k.v === dySaved.kho) ? dySaved.kho : (ks.find(k => /ĐÔNG DƯỢC/i.test(k.t)) || ks[0]).v;
        $('.tp-dykho').innerHTML = ks.map(k => `<option value="${esc(k.v)}"${k.v === want ? ' selected' : ''}>${esc(k.t)}</option>`).join('');
      }
      try {
        const list = await baiThuocList(true);
        const cur = $('.tp-bt').value || dySaved.bt || '';
        $('.tp-bt').innerHTML = '<option value="">-- chọn bài thuốc --</option>' +
          list.map(b => `<option value="${esc(b.ma)}"${b.ma === cur ? ' selected' : ''}>${esc(b.ten)}</option>`).join('');
        btTip();
      } catch (_) { $('.tp-bt').innerHTML = '<option value="">(không tải được DS bài thuốc)</option>'; }
    };
    try {
      chrome.storage.local.get(DY_KEY, r => {
        dySaved = (r && r[DY_KEY]) || {};
        $('.tp-dy').checked = dySaved.on === true; // mặc định KHÔNG lấy toa Đông Y
        if (dySaved.src && $('.tp-dysrc').querySelector(`option[value="${dySaved.src}"]`)) $('.tp-dysrc').value = dySaved.src;
        if (+dySaved.thang >= 1) $('.tp-thang').value = dySaved.thang;
        dySync();
      });
    } catch (_) {}
    dySync();
    $('.tp-dy').addEventListener('change', () => { dySync(); dySave(); });
    $('.tp-dysrc').addEventListener('change', () => { dySync(); dySave(); });
    $('.tp-bt').addEventListener('change', () => { btTip(); dySave(); });
    $('.tp-thang').addEventListener('change', dySave);
    $('.tp-dykho').addEventListener('change', dySave);

    // ---- Kho theo khoa: kho thuốc / vật tư chọn trên HIS trước khi Dùng toa cũ (lưu theo mã khoa) ----
    const KHO_KEY = 'taoPdtKhoTheoKhoa';
    let khoMap = {};
    const curKhoa = () => { const s = $id('danhmuc_phongban'); return { id: (s && s.value) || '', ten: (s && s.selectedOptions[0] && s.selectedOptions[0].text.trim()) || '' }; };
    const khoOpts = id => { const s = $id(id); return s ? Array.from(s.options).map(o => ({ v: o.value, t: o.text.trim() })) : []; };
    const fillKhoSel = (cls, hisId, want, wantTen) => {
      const ks = khoOpts(hisId);
      // Kho đã lưu nhưng HIS hiện không có (VD đổi tài khoản) -> vẫn giữ trong danh sách, ghi chú "không có"
      if (want && !ks.some(k => k.v === want)) ks.push({ v: want, t: `${wantTen || want} (HIS không có)` });
      $(cls).innerHTML = '<option value="">Mặc định HIS</option>' +
        ks.map(k => `<option value="${esc(k.v)}"${k.v === want ? ' selected' : ''}>${esc(k.t)}</option>`).join('');
    };
    const fillKho = () => {
      const k = curKhoa();
      const c = khoMap[k.id] || {};
      $('.tp-khoten').textContent = k.ten ? k.ten.replace(/^Khoa\s+/i, '') : '(chưa chọn khoa)';
      fillKhoSel('.tp-khoth', 'tuthuoctoathuoc', c.thuoc || '', c.thuocTen);
      fillKhoSel('.tp-khovt', 'tuthuoctoavattu', c.vattu || '', c.vattuTen);
      const n = Object.keys(khoMap).filter(x => khoMap[x] && (khoMap[x].thuoc || khoMap[x].vattu)).length;
      $('.tp-khorow').dataset.n = n ? `${n} khoa đã cấu hình` : '';
    };
    const khoSave = () => {
      const k = curKhoa();
      if (!k.id) return;
      const txt = cls => { const o = $(cls).selectedOptions[0]; return o && o.value ? o.text.replace(/ \(HIS không có\)$/, '').trim() : ''; };
      const v = { ten: k.ten, thuoc: $('.tp-khoth').value, thuocTen: txt('.tp-khoth'), vattu: $('.tp-khovt').value, vattuTen: txt('.tp-khovt') };
      if (v.thuoc || v.vattu) khoMap[k.id] = v; else delete khoMap[k.id];
      try { chrome.storage.local.set({ [KHO_KEY]: khoMap }); } catch (_) {}
      fillKho();
    };
    const khoFor = () => { const c = khoMap[curKhoa().id]; return c && (c.thuoc || c.vattu) ? c : null; };
    try { chrome.storage.local.get(KHO_KEY, r => { khoMap = (r && r[KHO_KEY]) || {}; fillKho(); }); } catch (_) {}
    $('.tp-khoth').addEventListener('change', khoSave);
    $('.tp-khovt').addEventListener('change', khoSave);
    $id('danhmuc_phongban')?.addEventListener('change', () => fillKho());

    let patients = [];
    const esc = s => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
    // Phiếu lấy thuốc cho từng BN (chọn sau khi bấm "Xem trước"): rowId -> STT phiếu ('' = tự động)
    const srcChoice = new Map(), previews = new Map();
    const showSrc = (p, pv) => {
      const item = panel.querySelector(`.tp-item[data-row="${CSS.escape(p.rowId)}"]`);
      if (!item) return;
      item.querySelector('.tp-src')?.remove();
      if (!pv || !pv.cands || !pv.cands.length) return;
      const box = document.createElement('div');
      box.className = 'tp-src';
      const auto = pv.cands.find(c => c.stt === pv.autoStt);
      const opt = (v, t, title, sel) => `<option value="${esc(v)}" title="${esc(title)}"${sel ? ' selected' : ''}>${esc(t)}</option>`;
      const names = c => c.toa ? [...c.toa.thuoc, ...c.toa.vt, ...c.toa.dy.map(x => x + ' (ĐY)')].join(', ') || '(không có thuốc/vật tư)' : '';
      const cur = srcChoice.get(p.rowId) || '';
      box.innerHTML = 'Lấy thuốc theo: <select>' +
        opt('', `Tự động${auto ? `: ${auto.ngay} - P${auto.stt} - ${toaTxt(auto.toa)}` : ''}`, auto ? names(auto) : '', !cur) +
        pv.cands.map(c => opt(c.stt, `${c.ngay} - phiếu ${c.stt} - ${toaTxt(c.toa)}`, names(c), cur === c.stt)).join('') + '</select>';
      const sel = box.querySelector('select');
      const tip = () => { const o = sel.options[sel.selectedIndex]; sel.title = o ? o.title : ''; };
      sel.addEventListener('change', () => { srcChoice.set(p.rowId, sel.value); tip(); });
      tip();
      item.appendChild(box);
    };
    // Thông tin phiếu mới nhất từng BN: rowId -> { ngay, stt, nguoi, n } (null = chưa đọc / lỗi)
    const infos = new Map();
    let renderSeq = 0;
    const itemOf = p => panel.querySelector(`.tp-item[data-row="${CSS.escape(p.rowId)}"]`);
    const isOther = p => { const x = infos.get(p.rowId), me = currentDoctor().id; return !!(x && x.nguoi && me && x.nguoi !== me); };
    const applyMine = () => {
      const only = $('.tp-mine').checked;
      patients.forEach(p => {
        const it = itemOf(p); if (!it) return;
        const hide = only && isOther(p);
        it.style.display = hide ? 'none' : '';
        if (hide) { const c = it.querySelector('input'); if (c) c.checked = false; }
      });
      count();
    };
    const showInfo = (p, bm) => {
      const it = itemOf(p); if (!it) return;
      const s = it.querySelector('.tp-info'); const x = infos.get(p.rowId);
      if (!s) return;
      if (!x) { s.textContent = '...'; s.className = 'tp-info'; return; }
      if (!x.n) { s.textContent = 'chưa có phiếu'; s.className = 'tp-info none'; s.title = ''; return; }
      const d = x.ngay, t = today();
      const me = currentDoctor().id;
      s.textContent = `đến ${fmtDmy(d).slice(0, 5)} · ${x.nguoi === me ? 'tôi' : bsShort(bm, x.nguoi)}`;
      s.className = 'tp-info' + (d < t ? ' late' : d > t ? ' ahead' : '') + (me && x.nguoi && x.nguoi !== me ? ' other' : '');
      s.title = `Phiếu mới nhất: ${fmtDmy(d)} (phiếu ${x.stt}, có ${x.n} phiếu) - người lập tờ điều trị: ${(bm && bm.get(x.nguoi)) || x.nguoi || '?'}` +
        (d < t ? '\nCHƯA có phiếu hôm nay' : '');
    };
    const loadInfos = async () => {
      const seq = ++renderSeq;
      const list = patients.slice();
      const bm = await bsNames();
      let k = 0;
      const worker = async () => {
        while (k < list.length) {
          const p = list[k++];
          if (seq !== renderSeq) return;
          try { infos.set(p.rowId, await lastPdt(p)); } catch (_) { infos.delete(p.rowId); }
          if (seq !== renderSeq) return;
          showInfo(p, bm);
        }
      };
      await Promise.all(Array.from({ length: 6 }, worker));
      if (seq === renderSeq) applyMine();
    };
    const render = () => {
      patients = patientRows();
      infos.clear();
      $('.tp-list').innerHTML = patients.length ? '' : '<div style="color:#888;padding:6px 0">Chưa có BN (chọn "ĐT có giường" / "ĐT không giường" trên HIS rồi bấm ↻)</div>';
      patients.forEach((p, i) => {
        const item = document.createElement('div');
        item.className = 'tp-item';
        item.dataset.row = p.rowId;
        item.innerHTML = `<div class="tp-line"><label><input type="checkbox" data-i="${i}"> <span>${esc(p.ma)}</span> ${esc(p.name)}</label><b class="tp-info">...</b></div>`;
        $('.tp-list').appendChild(item);
        if (previews.has(p.rowId)) showSrc(p, previews.get(p.rowId));
      });
      $('.tp-all').checked = false; count();
      loadInfos();
    };
    const checked = () => Array.from(panel.querySelectorAll('.tp-list input:checked')).map(c => patients[+c.dataset.i]).filter(Boolean);
    const count = () => {
      const vis = patients.filter(p => { const it = itemOf(p); return it && it.style.display !== 'none'; }).length;
      const late = patients.filter(p => { const x = infos.get(p.rowId), it = itemOf(p); return x && x.n && x.ngay < today() && it && it.style.display !== 'none'; }).length;
      $('.tp-count').textContent = `${checked().length}/${vis} BN` + (vis < patients.length ? ` (ẩn ${patients.length - vis} BN BS khác)` : '') +
        (late ? ` · ${late} BN chưa có phiếu hôm nay` : '');
    };
    const log = m => { const d = document.createElement('div'); d.textContent = m; $('.tp-log').appendChild(d); $('.tp-log').scrollTop = 1e9; };
    const status = m => { $('.tp-status').textContent = m; };
    let armed = 0;
    const disarm = () => { if (!armed) return; armed = 0; $('.tp-go').textContent = 'Tạo phiếu'; $('.tp-go').classList.remove('armed'); status(''); };
    const busy = on => { $('.tp-go').disabled = on; $('.tp-dry').disabled = on; $('.tp-reload').disabled = on; $('.tp-stop').disabled = !on; };

    launch.addEventListener('click', () => {
      const open = panel.style.display === 'flex';
      panel.style.display = open ? 'none' : 'flex';
      if (!open && !running) { render(); fillDy(); fillKho(); }
    });
    $('.tp-x').addEventListener('click', () => { panel.style.display = 'none'; });
    $('.tp-reload').addEventListener('click', render);
    $('.tp-all').addEventListener('change', e => {
      panel.querySelectorAll('.tp-item').forEach(it => { const c = it.querySelector('input'); if (c) c.checked = e.target.checked && it.style.display !== 'none'; });
      count();
    });
    $('.tp-mine').addEventListener('change', () => { applyMine(); disarm(); });
    $('.tp-list').addEventListener('change', () => { count(); disarm(); });
    $('.tp-opt').addEventListener('change', disarm);
    $('.tp-stop').addEventListener('click', () => { stop = true; status('Đang dừng sau bước hiện tại...'); });

    const run = async dry => {
      if (running) return;
      const list = checked();
      if (!list.length) { disarm(); status('Chọn ít nhất 1 bệnh nhân.'); return; }
      const n = +$('.tp-n').value || 1;
      const maxD = $('.tp-max').value ? new Date($('.tp-max').value + 'T00:00:00') : null;
      const dySrc = $('.tp-dy').checked ? $('.tp-dysrc').value : 'off';
      const copy = { ylenh: $('.tp-yl').checked, thuoc: $('.tp-th').checked, vattu: $('.tp-vt').checked, dongy: dySrc === 'prev', onlyMine: $('.tp-mine').checked, kho: khoFor() };
      if (dySrc === 'bt') {
        const o = $('.tp-bt').selectedOptions[0];
        const thang = parseInt($('.tp-thang').value, 10);
        if (!o || !o.value) { disarm(); status('Chọn bài thuốc Đông Y (hoặc đổi sang "theo phiếu trước", hoặc bỏ tick Toa Đông Y).'); return; }
        if (!(thang >= 1 && thang <= 60)) { disarm(); status('Số thang phải từ 1 đến 60.'); return; }
        copy.dyBt = { ma: o.value, ten: o.textContent.trim() };
        copy.dyThang = thang;
        copy.dyKho = $('.tp-dykho').value;
      }
      const copyTxt = [copy.ylenh && 'y lệnh + giờ lập', copy.thuoc && 'toa thuốc', copy.vattu && 'vật tư y tế', copy.dongy && 'toa Đông Y',
        copy.dyBt && `bài thuốc "${copy.dyBt.ten}" x ${copy.dyThang} thang`].filter(Boolean).join(', ') +
        (copy.kho && ((copy.thuoc && copy.kho.thuoc) || (copy.vattu && copy.kho.vattu))
          ? ` (kho: ${[copy.thuoc && copy.kho.thuoc && `thuốc ${copy.kho.thuocTen}`, copy.vattu && copy.kho.vattu && `vật tư ${copy.kho.vattuTen}`].filter(Boolean).join(', ')})` : '');
      const anyToa = copy.thuoc || copy.vattu || copy.dongy || !!copy.dyBt;
      // Bấm 2 lần để xác nhận (không dùng hộp confirm của trình duyệt)
      if (!dry && (!armed || Date.now() - armed > 10000)) {
        armed = Date.now();
        $('.tp-go').textContent = `Bấm lần nữa: tạo ${n} ngày cho ${list.length} BN`;
        $('.tp-go').classList.add('armed');
        status(`Tạo phiếu điều trị cho ${n} ngày kế tiếp (sau phiếu mới nhất) của ${list.length} bệnh nhân` +
          (maxD ? `, không quá ngày ${fmtDmy(maxD)}` : '') + '.' +
          '\nMỗi phiếu: Khám -> Tiếp tục -> Đóng XML Checkin -> Lưu -> Cập nhật ngày tạo phiếu' +
          (copyTxt ? ` -> Sửa, chép ${copyTxt} (Dùng toa cũ) -> Lưu.` : '.') +
          (anyToa ? `\nThuốc lấy theo phiếu bạn chọn ở "Xem trước" (${list.filter(p => srcChoice.get(p.rowId)).length} BN đã chọn), còn lại TỰ ĐỘNG: phiếu gần nhất có thuốc.` +
            '\nLưu ý: toa chép NGUYÊN từ phiếu trước - bác sĩ cần xem lại.' : '') +
          '\nBấm lại nút trong 10 giây để bắt đầu.');
        return;
      }
      disarm();
      running = true; stop = false; busy(true); $('.tp-log').innerHTML = '';
      toaCache.clear(); // số phiếu có thể bị dùng lại sau khi xóa phiếu -> luôn đọc toa mới
      const sum = { ok: 0, skip: 0, err: 0, failed: [] };
      try {
        for (let i = 0; i < list.length; i++) {
          if (stop) { log('⛔ Đã dừng.'); break; }
          const p = list[i];
          status(`${dry ? 'Xem trước' : 'Đang tạo'} ${i + 1}/${list.length}: ${p.name}`);
          log(`${i + 1}. ${p.name} (${p.ma})`);
          try {
            const r = await processPatient(p, n, dry, log, maxD, copy, srcChoice.get(p.rowId) || '');
            log(`  ${r.st === 'ok' ? '✅' : r.st === 'dry' ? '🔎' : '⏭'} ${r.note}`);
            if (dry && r.cands) { previews.set(p.rowId, r); showSrc(p, r); }
            if (r.st === 'ok') {
              previews.delete(p.rowId); srcChoice.delete(p.rowId); showSrc(p, null);
              try { infos.set(p.rowId, await lastPdt(p)); showInfo(p, await bsNames()); count(); } catch (_) {}
            }
            if (r.st === 'ok') sum.ok++; else sum.skip++;
          } catch (e) {
            sum.err++; sum.failed.push(`${p.name}: ${e.message}`);
            log(`  ❌ ${e.message}`);
            if (e.message === 'Đã dừng') break;
            // Còn hộp thông báo / phiếu đang mở chế độ khám -> không chạy tiếp để tránh lưu nhầm
            await closePopup(true).catch(() => {});
            if ($id('luu') && !$id('luu').disabled) { log('  ⛔ Phiếu đang ở chế độ Khám/Lưu dở dang -> dừng để bạn kiểm tra.'); break; }
          }
        }
        log(`—— ${dry ? 'Xem trước' : 'Kết quả'}: ✅ ${sum.ok} | ⏭ ${sum.skip} | ❌ ${sum.err}`);
        sum.failed.forEach(f => log('  ❌ ' + f));
      } finally { running = false; busy(false); status(''); }
    };
    $('.tp-dry').addEventListener('click', () => run(true));
    $('.tp-go').addEventListener('click', () => run(false));
  }

  const style = document.createElement('style');
  style.textContent = `
    #bhyt-tpdt-launch { position: fixed; left: 280px; bottom: 12px; z-index: 2147483000; padding: 6px 12px; font: bold 12px Arial;
      color: #fff; background: #6a1b9a; border: 1px solid #4a148c; border-radius: 4px; cursor: pointer; box-shadow: 0 2px 6px rgba(0,0,0,.3); }
    #bhyt-tpdt-panel { display: none; flex-direction: column; position: fixed; left: 12px; bottom: 48px; z-index: 2147483000;
      width: 490px; max-width: calc(100vw - 24px); max-height: calc(100vh - 60px); box-sizing: border-box; background: #fff;
      border: 1px solid #6a1b9a; border-radius: 6px; font: 12px Arial; color: #222; box-shadow: 0 4px 16px rgba(0,0,0,.3); }
    #bhyt-tpdt-panel > * { flex-shrink: 0; }
    #bhyt-tpdt-panel .tp-head { display: flex; justify-content: space-between; padding: 6px 10px; background: #6a1b9a; color: #fff; border-radius: 5px 5px 0 0; }
    #bhyt-tpdt-panel .tp-x { cursor: pointer; }
    #bhyt-tpdt-panel .tp-opt { padding: 6px 10px; line-height: 1.8; border-bottom: 1px solid #ddd; color: #4a148c; }
    #bhyt-tpdt-panel .tp-dyrow { line-height: 1.9; }
    #bhyt-tpdt-panel .tp-dyrow select { font: 12px Arial; max-width: 150px; }
    #bhyt-tpdt-panel .tp-thang { width: 42px; font: 12px Arial; }
    #bhyt-tpdt-panel .tp-khorow { line-height: 1.9; }
    #bhyt-tpdt-panel .tp-khorow select { font: 12px Arial; max-width: 140px; }
    #bhyt-tpdt-panel .tp-khorow::after { content: attr(data-n); margin-left: 6px; color: #888; font-size: 11px; }
    #bhyt-tpdt-panel .tp-bar { display: flex; align-items: center; gap: 8px; padding: 4px 10px; background: #f6f0fa; }
    #bhyt-tpdt-panel .tp-count { flex: 1; color: #555; }
    #bhyt-tpdt-panel .tp-list { flex-shrink: 1; overflow: auto; max-height: 38vh; min-height: 80px; padding: 4px 10px; border-bottom: 1px solid #ddd; }
    #bhyt-tpdt-panel .tp-src { margin: 0 0 4px 22px; color: #4a148c; white-space: nowrap; }
    #bhyt-tpdt-panel .tp-src select { max-width: 330px; font: 12px Arial; }
    #bhyt-tpdt-panel .tp-line { display: flex; align-items: center; gap: 6px; }
    #bhyt-tpdt-panel .tp-line label { flex: 1; min-width: 0; }
    #bhyt-tpdt-panel .tp-info { flex: none; font-weight: normal; font-size: 11px; color: #2e7d32; white-space: nowrap; }
    #bhyt-tpdt-panel .tp-info.late { color: #c62828; font-weight: bold; }
    #bhyt-tpdt-panel .tp-info.ahead { color: #1565c0; }
    #bhyt-tpdt-panel .tp-info.none { color: #999; }
    #bhyt-tpdt-panel .tp-info.other { background: #fff3e0; border-radius: 3px; padding: 0 3px; }
    #bhyt-tpdt-panel .tp-list label { display: block; padding: 1px 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    #bhyt-tpdt-panel .tp-list span { display: inline-block; min-width: 72px; color: #666; }
    #bhyt-tpdt-panel .tp-actions { display: flex; gap: 6px; padding: 6px 10px; }
    #bhyt-tpdt-panel button { padding: 3px 8px; font: bold 12px Arial; cursor: pointer; border-radius: 3px; border: 1px solid #999; background: #f5f5f5; }
    #bhyt-tpdt-panel .tp-go { background: #6a1b9a; color: #fff; border-color: #4a148c; }
    #bhyt-tpdt-panel .tp-go.armed { background: #e65100; border-color: #bf360c; }
    #bhyt-tpdt-panel .tp-stop { background: #c62828; color: #fff; border-color: #8e0000; }
    #bhyt-tpdt-panel button:disabled { opacity: .5; cursor: default; }
    #bhyt-tpdt-panel .tp-status { white-space: pre-wrap; padding: 4px 10px; font-weight: bold; color: #4a148c; border-top: 1px solid #ddd; }
    #bhyt-tpdt-panel .tp-status:empty { display: none; }
    #bhyt-tpdt-panel .tp-log { overflow: auto; min-height: 90px; max-height: 30vh; margin: 0 10px 8px; padding: 6px 8px; white-space: pre-wrap;
      word-break: break-word; font: 12.5px/1.45 Consolas, monospace; background: #faf7fc; border: 1px solid #e3d7ec; border-radius: 4px; }
    #bhyt-tpdt-panel .tp-log:empty { display: none; }
  `;
  document.documentElement.appendChild(style);

  const init = () => { if ($id('gbox_list_benhnhan') && $id('kham')) buildUi(); };
  init();
  const iv = setInterval(() => { init(); if ($id('bhyt-tpdt-launch')) clearInterval(iv); }, 1500);
})();
