// =====================================================================
// QLVBĐH ĐÀ NẴNG <-> TELEGRAM (không dùng AI, không tốn token)
// - Nạp trong background.js bằng importScripts. TẮT SẴN: chỉ chạy khi người dùng bật trong tab Cài đặt
//   và tự nhập bot Telegram của mình (token, chat_id lưu chrome.storage.local trên máy, KHÔNG có trong code).
// - Quét mục "Chưa xử lý" 15 phút/lần bằng phiên đăng nhập sẵn có trong Chrome; có văn bản mới -> nhắn Telegram ngay,
//   kèm nút xử lý. Không ghi hạn (hanXuLy là hạn hệ thống tự đặt, không phải hạn của văn bản).
// - Tương tác từ Telegram (chỉ nhận lệnh từ đúng chat_id đã cài):
//     nút dưới mỗi văn bản: Trình phê duyệt, Chuyển xử lý (chọn người -> nội dung -> hỏi lại -> gửi),
//     Lưu chờ xử lý, Lưu kết thúc (nội dung -> lưu), Thêm vào HSCV điện tử (chọn hồ sơ).
//     Chuyển ban hành cần chọn dự thảo nên chỉ mở web. /ds -> danh sách kèm nút. Nút "ds" ở bản tin tóm tắt hẹn giờ.
// - Chỉ làm khi người dùng bấm nút; không mở chi tiết văn bản (mở chi tiết trên web sẽ đánh dấu đã đọc).
// =====================================================================
const QLVB_ALARM = 'qlvbdhWatch';
const QLVB_TG_ALARM = 'qlvbdhTelegram';
const QLVB_PERIOD_MIN = 15;
const QLVB_HOST = 'qlvbdh.danang.gov.vn';
const QLVB_BASE = 'https://' + QLVB_HOST;
const QLVB_LIST_URL = QLVB_BASE + '/quan-ly-van-ban/xu-ly-cong-viec/chua-xu-ly.html';
const QLVB_COQUAN = '22d807d7-eb01-4789-9126-d70804c89fce'; // TTYT khu vực Quế Sơn (mã cơ quan trên QLVBĐH)
// Câu có sẵn theo từng thao tác: k = lưu kết thúc, w = lưu chờ xử lý, c = chuyển xử lý, t = trình phê duyệt
const QLVB_PRESETS = {
  k: ['Đã xem, lưu để biết.', 'Đã xử lý nội bộ xong, không cần gửi, trình.', 'Không thuộc phạm vi xử lý của đơn vị.'],
  w: ['Đang xử lý, chờ số liệu.', 'Chờ ý kiến lãnh đạo.'],
  c: ['Đề nghị xem, xử lý theo quy định.', 'Đề nghị tham mưu, báo cáo.', 'Để biết, triển khai thực hiện.'],
  t: ['Kính trình lãnh đạo xem xét, cho ý kiến.', 'Kính trình lãnh đạo phê duyệt.']
};
const QLVB_TEN = { k: 'Lưu kết thúc', w: 'Lưu chờ xử lý', c: 'Chuyển xử lý', t: 'Trình phê duyệt' };

async function qlvbGetCfg() {
  const { qlvbWatch } = await chrome.storage.local.get('qlvbWatch');
  return qlvbWatch || { enabled: false, token: '', chatId: '' };
}
async function qlvbGetState() {
  const { qlvbState } = await chrome.storage.local.get('qlvbState');
  return qlvbState || {};
}
async function qlvbSetState(patch) {
  const cur = await qlvbGetState();
  await chrome.storage.local.set({ qlvbState: { ...cur, ...patch } });
}

// ---------------- Gọi API QLVBĐH ----------------
// Gắn Origin/Referer của qlvbdh cho yêu cầu do chính tiện ích gửi (máy chủ từ chối Origin chrome-extension://)
try {
  if (chrome.declarativeNetRequest && chrome.declarativeNetRequest.updateSessionRules) {
    chrome.declarativeNetRequest.updateSessionRules({
      removeRuleIds: [9101],
      addRules: [{
        id: 9101, priority: 1,
        action: { type: 'modifyHeaders', requestHeaders: [
          { header: 'origin', operation: 'set', value: QLVB_BASE },
          { header: 'referer', operation: 'set', value: QLVB_LIST_URL }
        ] },
        condition: { requestDomains: [QLVB_HOST], initiatorDomains: [chrome.runtime.id], resourceTypes: ['xmlhttprequest', 'other'] }
      }]
    }).catch(e => console.warn('[QLVBĐH] DNR:', e));
  }
} catch (e) { console.warn('[QLVBĐH] DNR:', e); }

const QLVB_HEADERS = { 'Content-Type': 'application/json', 'Accept': 'application/json', 'X-Working-Index': '0' };

// Chạy fetch bên trong một tab qlvbdh (cùng nguồn gốc, dùng đúng phiên của trang). body null -> GET
async function qlvbFetchInTab(tabId, path, body) {
  const [r] = await chrome.scripting.executeScript({
    target: { tabId },
    func: async (path, body, headers) => {
      try {
        const res = await fetch(path, body == null ? { method: 'GET', credentials: 'include', headers } : { method: 'POST', credentials: 'include', headers, body });
        return { status: res.status, text: (await res.text()).slice(0, 2000000) };
      } catch (e) { return { status: 0, text: String(e && e.message || e) }; }
    },
    args: [path, body, QLVB_HEADERS]
  });
  return r && r.result;
}
async function qlvbFetchFromWorker(path, body) {
  try {
    const res = await fetch(QLVB_BASE + path, body == null ? { method: 'GET', credentials: 'include', headers: QLVB_HEADERS } : { method: 'POST', credentials: 'include', headers: QLVB_HEADERS, body });
    return { status: res.status, text: await res.text() };
  } catch (e) { return { status: 0, text: String(e && e.message || e) }; }
}
function qlvbWaitTabLoaded(tabId, ms) {
  return new Promise(resolve => {
    const t = setTimeout(() => { chrome.tabs.onUpdated.removeListener(fn); resolve(false); }, ms);
    function fn(id, info) { if (id === tabId && info.status === 'complete') { clearTimeout(t); chrome.tabs.onUpdated.removeListener(fn); resolve(true); } }
    chrome.tabs.onUpdated.addListener(fn);
  });
}
// Phân loại kết quả: {ok,json} | {login:true} | {err}
function qlvbParse(r) {
  if (!r) return { err: 'Không có phản hồi' };
  if (r.status === 0) return { err: 'Không kết nối được QLVBĐH (mạng nội bộ?) ' + r.text.slice(0, 80) };
  let j = null;
  try { j = JSON.parse(r.text); } catch (_) { }
  if (r.status === 401 || (j && j.errorCode === 401)) return { login: true };
  if (!j) return /<html|login|đăng nhập|dang-nhap|sso/i.test(r.text) ? { login: true } : { err: 'HTTP ' + r.status + ': ' + r.text.replace(/\s+/g, ' ').slice(0, 100) };
  if (j.errorCode !== 0) return { err: 'HTTP ' + r.status + ', errorCode ' + j.errorCode + ': ' + (j.errorMessage || '').slice(0, 100) };
  return { ok: true, json: j, status: r.status };
}
// Thử lần lượt: tab qlvbdh đang mở -> gọi từ nền -> mở tạm tab nền rồi đóng
async function qlvbApi(path, bodyObj, opts = {}) {
  const body = bodyObj == null ? null : JSON.stringify(bodyObj);
  const tries = [];
  let last = null;
  const tabs = await chrome.tabs.query({ url: QLVB_BASE + '/*' }).catch(() => []);
  for (const t of tabs.slice(0, 2)) {
    try { last = qlvbParse(await qlvbFetchInTab(t.id, path, body)); tries.push('tab'); if (last.ok || last.login) return { ...last, via: 'tab' }; } catch (_) { }
  }
  last = qlvbParse(await qlvbFetchFromWorker(path, body)); tries.push('nền');
  if (last.ok) return { ...last, via: 'nền' };
  if (opts.noTmp) return { ...last, via: 'nền' };
  // Gọi từ nền thất bại (kể cả trông như hết phiên): kiểm chứng bằng tab tạm
  let tmp = null;
  try {
    tmp = await chrome.tabs.create({ url: QLVB_LIST_URL, active: false });
    await qlvbWaitTabLoaded(tmp.id, 30000);
    const t2 = await chrome.tabs.get(tmp.id);
    if (!t2.url || !t2.url.startsWith(QLVB_BASE)) { last = { login: true }; }
    else { last = qlvbParse(await qlvbFetchInTab(tmp.id, path, body)); }
    tries.push('tab tạm');
    return { ...last, via: 'tab tạm' };
  } catch (e) {
    return { ...last, err: (last.err || '') + ' | tab tạm: ' + String(e && e.message || e), via: tries.join('>') };
  } finally {
    if (tmp) chrome.tabs.remove(tmp.id).catch(() => { });
  }
}
// Mã danh sách (loaiDanhSach) của các thẻ trên trang Xử lý công việc – đã đối chiếu trên web 04/12/2026
const QLVB_DS = {
  chua: { ma: '10', ten: 'Chưa xử lý', icon: '📥', url: QLVB_LIST_URL },
  trinhky: { ma: '11', ten: 'Trình ký', icon: '✍️', url: QLVB_BASE + '/QUAN_LY_VAN_BAN.XU_LY_CONG_VIEC.DANH_SACH_TRINH_KY' },
  phoihop: { ma: '7', ten: 'Phối hợp', icon: '🤝', url: QLVB_BASE + '/quan-ly-van-ban/xu-ly-cong-viec/phoi-hop.html' },
  debiet: { ma: '8', ten: 'Để biết', icon: '👁', url: QLVB_BASE + '/QUAN_LY_VAN_BAN.XU_LY_CONG_VIEC.DANH_SACH_DE_BIET' }
};
function qlvbListBody(ma) {
  const y = new Date().getFullYear();
  const from = new Date().getMonth() === 0 ? '01/01/' + (y - 1) : '01/01/' + y;
  return { page: 1, pageSize: 200, loaiDanhSach: ma || '10', ngayXuLyFrom: from, ngayXuLyTo: '31/12/' + y, loaiCongViec: -1, loaiSapXep: 0, kieuSapXep: 0, treHan: false, timGanDung: true, isXuLyGap: 0, isVanBanQD28: 0, laHoSoKyGiay: -1 };
}
function qlvbTotal(res) {
  const p = res && res.pagination;
  const n = p && (p.totalCount != null ? p.totalCount : p.total);
  return typeof n === 'number' ? n : ((res && res.data) || []).length;
}
async function qlvbFetchList(opts, ma) {
  const r = await qlvbApi('/major/xuly/timkiem', qlvbListBody(ma), opts);
  if (r.ok) return { ok: true, items: (r.json.result && r.json.result.data) || [], total: qlvbTotal(r.json.result), via: r.via };
  return r;
}
function qlvbErr(r) { return r.login ? { err: 'Hết phiên đăng nhập QLVBĐH' } : { err: r.err || 'lỗi không rõ' }; }
// Đọc lại văn bản trong mục Chưa xử lý (lấy version/loaiCongViec/quy trình mới nhất)
async function qlvbFindItem(xuLyId) {
  const l = await qlvbFetchList();
  if (!l.ok) return qlvbErr(l);
  const it = l.items.find(x => (x.xuLyId || x.id) === xuLyId);
  if (!it) return { err: 'Văn bản không còn trong mục Chưa xử lý (có thể đã được xử lý)' };
  return { ok: true, item: it };
}
// Lưu kết thúc (loai 'k') hoặc Lưu chờ xử lý (loai 'w')
async function qlvbLuu(loai, xuLyId, noiDung) {
  const f = await qlvbFindItem(xuLyId);
  if (!f.ok) return f;
  const it = f.item;
  const nd = String(noiDung).slice(0, 2000);
  const r = loai === 'w'
    ? await qlvbApi('/major/xuly/luuchoxuly', { noiDung: nd, xuLyId, loaiCongViec: it.loaiCongViec, version: it.version })
    : await qlvbApi('/major/xuly/luuketthuc', { noiDung: nd, xuLyId, loaiCongViec: it.loaiCongViec, hoSoCongViecIdCur: '', hoSoCongViecVBTLId: '', loaiDanhSach: '1', version: it.version });
  return r.ok ? { ok: true, item: it } : qlvbErr(r);
}
// Hành động theo quy trình của văn bản: "Chuyển xử lý" (CXL) / "Trình phê duyệt" (TLD)
// Bước của quy trình: GET /core/luanchuyen/{quyTrinhId}, chọn bước có trangThaiBatDauId = trạng thái hiện tại của văn bản;
// người nhận: GET /core/luanchuyen/nguoixuly/{id bước}
async function qlvbLoadAction(xuLyId, ten) {
  const f = await qlvbFindItem(xuLyId);
  if (!f.ok) return f;
  const it = f.item;
  const lc = await qlvbApi('/core/luanchuyen/' + it.quyTrinhId, null);
  if (!lc.ok) return qlvbErr(lc);
  const buoc = ((lc.json.result && lc.json.result.data) || []).find(b => b.trangThaiBatDauId === it.trangThaiKetThucId && qlvbOneLine(b.tenHienThi || b.tenHanhDongMau).toLowerCase() === ten.toLowerCase());
  if (!buoc) return { err: 'Văn bản này không có bước "' + ten + '" (theo quy trình hiện tại của nó)' };
  const nx = await qlvbApi('/core/luanchuyen/nguoixuly/' + buoc.id, null);
  if (!nx.ok) return qlvbErr(nx);
  const d = nx.json.result.data;
  const seen = new Set();
  const nguoi = [];
  for (const n of (d.nguoiXuLys && d.nguoiXuLys.nguoiTiepNhans) || []) {
    if (!n.nguoiXuLyId || seen.has(n.nguoiXuLyId) || /^admin$/i.test(n.tenNguoiXuLy || '')) continue;
    seen.add(n.nguoiXuLyId);
    nguoi.push({ id: n.nguoiXuLyId, ten: qlvbOneLine(n.tenNguoiXuLy), pb: n.phongBanId, cq: n.coQuanQuanLyId });
  }
  const phong = ((d.nguoiXuLys && d.nguoiXuLys.phongBanTiepNhans) || [])
    .filter(p => nguoi.some(n => n.pb === p.id)).map(p => ({ id: p.id, ten: qlvbOneLine(p.ten) }));
  return { ok: true, item: it, ma: d.maAction, tenHanhDong: d.tenHanhDong || ten, activitiesId: d.trangThaiKetThucId, soNgay: d.hanXuLyMacDinh || 2, nguoi, phong };
}
function qlvbFmtNgay(d) {
  const p = n => String(n).padStart(2, '0');
  return p(d.getDate()) + '/' + p(d.getMonth() + 1) + '/' + d.getFullYear() + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
}
// Gửi chuyển xử lý / trình phê duyệt cho 1 người (vai trò "Xử lý"), giống hệt gói web gửi khi bấm CHUYỂN
async function qlvbChuyen(flow, noiDung) {
  const f = await qlvbFindItem(flow.xuLyId);
  if (!f.ok) return f;
  const it = f.item;
  const ng = flow.chon;
  const soNgay = Number(flow.soNgay) || 2;
  const han = new Date(Date.now() + soNgay * 86400000);
  const body = {
    loaiXuLy: '2', phanLoaiXuLy: {}, laHoSoKyGiay: 0, goiYCoQuanBanHanh: 'undefined', isXuLyGap: 0, listSearch: [], version: it.version,
    noiDung: String(noiDung).slice(0, 2000), tenHanhDong: flow.tenHanhDong, maHanhDong: flow.ma, xuLyId: flow.xuLyId,
    loaiCongViec: it.loaiCongViec, loaiHoSoTrinhKy: 0,
    chuyenViens: [{ id: ng.id, tenNguoiNhan: ng.ten, chucNang: '2', type: 0, hanXuLy: qlvbFmtNgay(han), coQuanQuanLyId: ng.cq, soHanXuLy: soNgay, isChuyenNoiBo: false }],
    activitiesId: flow.activitiesId, dsXuLyIdGop: [], lyDoGop: '', donViNoiBo: []
  };
  let path = '/major/xuly/chuyenxuly';
  if (flow.ma === 'TLD') {
    path = '/major/xuly/trinhpheduyet';
    body.coQuanQuanLyId = ng.cq;
    body.vanBanDenId = it.vanBanDenId || '';
  } else {
    body.isShowVanBanGop = false;
  }
  const r = await qlvbApi(path, body);
  return r.ok ? { ok: true, item: it } : qlvbErr(r);
}
// Hồ sơ công việc điện tử
async function qlvbDsHoSo(xuLyId) {
  const f = await qlvbFindItem(xuLyId);
  if (!f.ok) return f;
  const it = f.item;
  if (!it.vanBanDenId) return { err: 'Không phải văn bản đến, không thêm vào hồ sơ được' };
  const r = await qlvbApi('/unioffice/hosocongviec/searchhoso', { page: 1, pageSize: 50, coQuanQuanLyId: QLVB_COQUAN, loaiHoSo: 8, vanBanId: it.vanBanDenId });
  if (!r.ok) return qlvbErr(r);
  const hs = ((r.json.result && r.json.result.data) || []).map(h => ({ id: h.id, ten: qlvbOneLine(h.tieuDe || h.maHoSo), da: !!h.daThemVaoHSCV }));
  return { ok: true, item: it, hs };
}
async function qlvbThemHoSo(hoSoId, vanBanDenId) {
  const r = await qlvbApi('/unioffice/hosocongviec/create/vanbanden', { hoSoId, vanBanId: vanBanDenId, loaiVanBan: 1, quanHeChaConVanBanDiVanBanDen: 0 });
  return r.ok ? { ok: true } : qlvbErr(r);
}

// ---------------- Telegram ----------------
async function qlvbTg(cfg, method, payload) {
  const res = await fetch('https://api.telegram.org/bot' + cfg.token + '/' + method, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload || {})
  });
  let j = null;
  try { j = await res.json(); } catch (_) { }
  if (!j || !j.ok) throw new Error('Telegram: ' + ((j && j.description) || ('HTTP ' + res.status)));
  return j.result;
}
function qlvbTelegram(cfg, text, extra) {
  return qlvbTg(cfg, 'sendMessage', { chat_id: String(cfg.chatId), text: String(text).slice(0, 4000), disable_web_page_preview: true, ...(extra || {}) });
}

function qlvbOneLine(s) { return String(s || '').replace(/\s+/g, ' ').trim(); }
function qlvbTitle(it) { return qlvbOneLine(it.soKyHieu || it.tenXuLy); }
function qlvbItemText(it, idx) {
  const lines = [(idx ? idx + '. ' : '') + (it.isXuLyGap ? '🔴 GẤP – ' : '') + qlvbTitle(it) + ' – ' + qlvbOneLine(it.tenCoQuanBanHanh) + (it.ngayBanHanh ? ' (' + it.ngayBanHanh + ')' : '')];
  if (it.trichYeu) lines.push('📄 ' + qlvbOneLine(it.trichYeu).slice(0, 220));
  if (it.ykien || it.tenNguoiChuyen) lines.push('👉 ' + (it.ykien ? 'Chỉ đạo: ' + qlvbOneLine(it.ykien) : 'Người chuyển') + (it.tenNguoiChuyen ? ' (' + qlvbOneLine(it.tenNguoiChuyen) + ')' : ''));
  return lines.join('\n');
}
function qlvbItemButtons(it) {
  const id = it.xuLyId || it.id;
  return { inline_keyboard: [
    [{ text: '📝 Trình phê duyệt', callback_data: 't:' + id }, { text: '➡️ Chuyển xử lý', callback_data: 'c:' + id }],
    [{ text: '⏸ Lưu chờ xử lý', callback_data: 'w:' + id }, { text: '✅ Lưu kết thúc', callback_data: 'k:' + id }],
    [{ text: '📁 Thêm vào HSCV điện tử', callback_data: 'h:' + id }, { text: '📤 Chuyển ban hành (web)', url: QLVB_LIST_URL }]
  ] };
}
function qlvbNow() {
  const d = new Date();
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}
// Mỗi văn bản mới 1 tin riêng (để có nút riêng)
async function qlvbSendNew(cfg, items) {
  await qlvbTelegram(cfg, '🆕 ' + items.length + ' VĂN BẢN MỚI – ' + qlvbNow() + '\n(Tóm tắt việc cần làm và hạn sẽ có trong bản tin tổng hợp.)');
  for (const it of items) await qlvbTelegram(cfg, qlvbItemText(it), { reply_markup: qlvbItemButtons(it) });
}

// ---------------- Quét định kỳ ----------------
let qlvbRunning = false;
// opts.test = true: gửi tin thử (khi người dùng bấm "Lưu & gửi tin thử")
async function qlvbScan(opts = {}) {
  if (qlvbRunning) return { ok: false, err: 'Đang quét' };
  qlvbRunning = true;
  try {
    const cfg = await qlvbGetCfg();
    if (!cfg.enabled && !opts.test) return { ok: false, err: 'Chưa bật' };
    if (!cfg.token || !cfg.chatId) return { ok: false, err: 'Chưa nhập token / chat_id Telegram' };
    const st = await qlvbGetState();
    // Đã báo hết phiên rồi thì không mở tab tạm mỗi 15 phút (chỉ thử lại trong tab đang mở / từ nền)
    const r = await qlvbFetchList({ noTmp: !!st.loginAlerted && !opts.test });
    const at = Date.now();

    if (!r.ok) {
      if (r.login) {
        if (!st.loginAlerted || opts.test) { // hết phiên: báo MỘT lần cho tới khi đăng nhập lại được
          await qlvbTelegram(cfg, '⚠️ QLVBĐH: phiên đăng nhập trên Chrome đã hết hạn, tiện ích không quét được văn bản mới.\nVui lòng đăng nhập lại: https://cqdt.danang.gov.vn → QUẢN LÝ VĂN BẢN VÀ ĐIỀU HÀNH (NEW).');
          await qlvbSetState({ loginAlerted: true });
        }
        await qlvbSetState({ lastScan: at, lastStatus: 'Hết phiên đăng nhập QLVBĐH' });
        return { ok: false, err: 'Hết phiên đăng nhập QLVBĐH' };
      }
      await qlvbSetState({ lastScan: at, lastStatus: 'Lỗi: ' + r.err + ' [' + (r.via || '') + ']' });
      if (opts.test) await qlvbTelegram(cfg, '⚠️ Tin thử từ tiện ích – lỗi khi đọc QLVBĐH: ' + r.err);
      return { ok: false, err: r.err };
    }

    const ids = r.items.map(x => x.xuLyId || x.id).filter(Boolean);
    const first = !Array.isArray(st.seenIds);
    const seen = new Set(st.seenIds || []);
    const fresh = first ? [] : r.items.filter(x => !seen.has(x.xuLyId || x.id));

    if (fresh.length) await qlvbSendNew(cfg, fresh); // lỗi gửi -> không lưu, lần sau gửi lại
    if (opts.test) {
      await qlvbTelegram(cfg, '✅ Tin thử từ tiện ích: đã kết nối QLVBĐH, hiện có ' + r.items.length + ' văn bản chưa xử lý. Có văn bản mới sẽ báo ngay (quét ' + QLVB_PERIOD_MIN + ' phút/lần khi Chrome đang mở).\nGõ /ds để xem danh sách và lưu kết thúc ngay trên Telegram.');
    }
    const status = (first ? 'Lần đầu: ghi nhận ' + ids.length + ' văn bản hiện có' : (fresh.length ? 'Đã báo ' + fresh.length + ' văn bản mới' : 'Không có văn bản mới') + ' (' + ids.length + ' chưa xử lý)') + ' [' + r.via + ']';
    await qlvbSetState({ seenIds: ids, loginAlerted: false, lastScan: at, lastStatus: status });
    return { ok: true, total: ids.length, fresh: fresh.length, status };
  } catch (e) {
    const msg = String(e && e.message || e);
    await qlvbSetState({ lastScan: Date.now(), lastStatus: 'Lỗi: ' + msg });
    return { ok: false, err: msg };
  } finally {
    qlvbRunning = false;
  }
}

// ---------------- Nhận lệnh từ Telegram (getUpdates, chỉ chat_id đã cài) ----------------
let qlvbPolling = false;
// Một thao tác đang làm dở (chỉ 1 thao tác 1 lúc). n = mã ngẫu nhiên gắn vào nút để nút của thao tác cũ không chọn nhầm.
// flow = { n, act: 'k'|'w'|'c'|'t'|'h', xuLyId, so, at, step: 'phong'|'nguoi'|'noidung'|'xacnhan'|'hoso', ...}
const QLVB_FLOW_MS = 30 * 60 * 1000;
function qlvbNonce() { return Math.random().toString(36).slice(2, 6); }
async function qlvbSetFlow(flow) { await qlvbSetState({ flow: flow ? { ...flow, at: Date.now() } : null, pending: null }); }
async function qlvbGetFlow() {
  const st = await qlvbGetState();
  const f = st.flow;
  return f && Date.now() - f.at < QLVB_FLOW_MS ? f : null;
}
function qlvbHuyBtn(f) { return [{ text: '✖ Hủy', callback_data: 'fx:' + f.n }]; }
function qlvbSoTuTin(msg) {
  return (msg && msg.text || '').split('\n')[0].replace(/^\d+\.\s*/, '').replace(/^🔴 GẤP – /, '').split(' – ')[0].slice(0, 60);
}
// Bàn phím cố định dưới ô chat: bấm để tự kiểm tra từng danh sách
function qlvbMenuKb() {
  const b = k => QLVB_DS[k].icon + ' ' + QLVB_DS[k].ten;
  return { keyboard: [[{ text: b('chua') }, { text: b('trinhky') }], [{ text: b('phoihop') }, { text: b('debiet') }], [{ text: '📊 Tổng hợp' }]], resize_keyboard: true, is_persistent: true };
}
function qlvbLoaiTuChu(text) {
  // Chỉ nhận đúng chữ của nút hoặc lệnh (để câu trả lời nội dung như "chưa xử lý xong..." không bị hiểu nhầm)
  const t = qlvbBoDau(text).replace(/^[^a-z/]+/, '').replace(/@\w+$/, '').trim();
  if (/^(\/ds|\/chuaxuly|chua xu ly|ds|\/danhsach|\/list)$/.test(t)) return 'chua';
  if (/^(\/trinhky|trinh ky)$/.test(t)) return 'trinhky';
  if (/^(\/phoihop|phoi hop)$/.test(t)) return 'phoihop';
  if (/^(\/debiet|de biet)$/.test(t)) return 'debiet';
  if (/^(\/tonghop|tong hop)$/.test(t)) return 'tong';
  return null;
}
// Danh sách Trình ký / Phối hợp / Để biết: gửi gọn trong 1–vài tin, kèm nút mở đúng trang web
async function qlvbSendLoai(cfg, key) {
  if (key === 'chua') return qlvbSendDs(cfg);
  const d = QLVB_DS[key];
  const l = await qlvbFetchList(undefined, d.ma);
  if (!l.ok) { await qlvbTelegram(cfg, '⚠️ Không đọc được QLVBĐH: ' + (l.login ? 'hết phiên đăng nhập' : l.err)); return; }
  const btn = { reply_markup: { inline_keyboard: [[{ text: '🔗 Mở danh sách ' + d.ten, url: d.url }]] } };
  if (!l.items.length) { await qlvbTelegram(cfg, d.icon + ' ' + d.ten + ': không có văn bản.', btn); return; }
  const head = d.icon + ' ' + d.ten.toUpperCase() + ' – ' + l.total + ' văn bản (' + qlvbNow() + ')' + (l.total > 30 ? ', hiện 30 văn bản mới nhất' : '');
  const blocks = l.items.slice(0, 30).map((it, i) => qlvbItemText(it, i + 1));
  let cur = head;
  const parts = [];
  for (const b of blocks) {
    if ((cur + '\n\n' + b).length > 3800) { parts.push(cur); cur = b; } else cur += '\n\n' + b;
  }
  parts.push(cur);
  for (let i = 0; i < parts.length; i++) await qlvbTelegram(cfg, parts[i], i === parts.length - 1 ? btn : undefined);
}
async function qlvbSendTongHop(cfg) {
  const dong = [];
  for (const k of Object.keys(QLVB_DS)) {
    const l = await qlvbFetchList(undefined, QLVB_DS[k].ma);
    if (!l.ok) { await qlvbTelegram(cfg, '⚠️ Không đọc được QLVBĐH: ' + (l.login ? 'hết phiên đăng nhập' : l.err)); return; }
    dong.push(QLVB_DS[k].icon + ' ' + QLVB_DS[k].ten + ': ' + l.total);
  }
  await qlvbTelegram(cfg, '📊 QLVBĐH – ' + qlvbNow() + '\n' + dong.join('\n') + '\nBấm nút bên dưới để xem từng danh sách.', {
    reply_markup: { inline_keyboard: [
      [{ text: '📥 Chưa xử lý', callback_data: 'l:chua' }, { text: '✍️ Trình ký', callback_data: 'l:trinhky' }],
      [{ text: '🤝 Phối hợp', callback_data: 'l:phoihop' }, { text: '👁 Để biết', callback_data: 'l:debiet' }]
    ] }
  });
}
// Đăng ký menu lệnh của bot (nút "Menu" cạnh ô chat) – làm 1 lần mỗi phiên bản
async function qlvbSetCommands(cfg) {
  const st = await qlvbGetState();
  const ver = chrome.runtime.getManifest().version;
  if (st.cmdsVer === ver) return;
  await qlvbTg(cfg, 'setMyCommands', { commands: [
    { command: 'ds', description: 'Văn bản chưa xử lý (kèm nút xử lý)' },
    { command: 'trinhky', description: 'Văn bản trình ký' },
    { command: 'phoihop', description: 'Văn bản phối hợp' },
    { command: 'debiet', description: 'Văn bản để biết' },
    { command: 'tonghop', description: 'Số văn bản từng danh sách' },
    { command: 'huy', description: 'Hủy thao tác đang làm' }
  ] });
  await qlvbTelegram(cfg, '🆕 Tiện ích QLVBĐH bản ' + ver + ': dưới ô chat có nút 📥 Chưa xử lý, ✍️ Trình ký, 🤝 Phối hợp, 👁 Để biết, 📊 Tổng hợp – bấm để tự kiểm tra bất cứ lúc nào.', { reply_markup: qlvbMenuKb() });
  await qlvbSetState({ cmdsVer: ver });
}
async function qlvbSendDs(cfg) {
  const l = await qlvbFetchList();
  if (!l.ok) { await qlvbTelegram(cfg, '⚠️ Không đọc được QLVBĐH: ' + (l.login ? 'hết phiên đăng nhập' : l.err)); return; }
  if (!l.items.length) { await qlvbTelegram(cfg, '✅ Không có văn bản chưa xử lý.'); return; }
  await qlvbTelegram(cfg, '📋 ' + l.items.length + ' văn bản chưa xử lý – ' + qlvbNow());
  for (const [i, it] of l.items.slice(0, 20).entries()) await qlvbTelegram(cfg, qlvbItemText(it, i + 1), { reply_markup: qlvbItemButtons(it) });
}

// --- Bước hỏi nội dung (dùng chung cho lưu kết thúc / chờ xử lý / chuyển / trình)
async function qlvbAskNoiDung(cfg, f) {
  const kb = (QLVB_PRESETS[f.act] || []).map((t, i) => [{ text: t, callback_data: 'fs:' + f.n + ':' + i }]);
  kb.push(qlvbHuyBtn(f));
  const den = f.chon ? ' cho ' + f.chon.ten : '';
  await qlvbTelegram(cfg, '✍️ ' + QLVB_TEN[f.act] + ' ' + f.so + den + '\nChọn nội dung có sẵn, hoặc TRẢ LỜI bằng nội dung bạn muốn ghi (trong 30 phút).', { reply_markup: { inline_keyboard: kb } });
}
// --- Chọn người nhận
async function qlvbAskPhong(cfg, f) {
  if (f.nguoi.length <= 12 || !f.phong.length) return qlvbAskNguoi(cfg, f, null);
  const kb = [];
  f.phong.forEach((p, i) => kb.push([{ text: p.ten.slice(0, 60), callback_data: 'fp:' + f.n + ':' + i }]));
  kb.push(qlvbHuyBtn(f));
  await qlvbTelegram(cfg, '👥 ' + f.tenHanhDong + ' ' + f.so + ': chọn phòng của người nhận (hoặc gõ tên người để tìm).', { reply_markup: { inline_keyboard: kb } });
}
async function qlvbAskNguoi(cfg, f, ds, tieuDe) {
  const list = ds || f.nguoi.map((n, i) => i);
  if (!list.length) { await qlvbTelegram(cfg, 'Không tìm thấy người nào. Gõ lại tên (VD: Trường) hoặc bấm Hủy.', { reply_markup: { inline_keyboard: [qlvbHuyBtn(f)] } }); return; }
  const kb = [];
  for (let i = 0; i < list.length && i < 40; i += 2) {
    kb.push(list.slice(i, i + 2).map(k => ({ text: f.nguoi[k].ten.slice(0, 40), callback_data: 'fn:' + f.n + ':' + k })));
  }
  const nav = [];
  if (f.phong.length && f.nguoi.length > 12) nav.push({ text: '↩ Chọn phòng khác', callback_data: 'fb:' + f.n });
  nav.push(qlvbHuyBtn(f)[0]);
  kb.push(nav);
  await qlvbTelegram(cfg, '👤 ' + (tieuDe || (f.tenHanhDong + ' ' + f.so + ': chọn người nhận (vai trò Xử lý).')), { reply_markup: { inline_keyboard: kb } });
}
async function qlvbStartChuyen(cfg, act, xuLyId, so) {
  const ten = QLVB_TEN[act];
  const r = await qlvbLoadAction(xuLyId, ten);
  if (!r.ok) { await qlvbTelegram(cfg, '❌ Không mở được "' + ten + '": ' + r.err); return; }
  const f = { n: qlvbNonce(), act, xuLyId, so: so || qlvbTitle(r.item), step: 'nguoi', ma: r.ma, tenHanhDong: r.tenHanhDong, activitiesId: r.activitiesId, soNgay: r.soNgay, nguoi: r.nguoi, phong: r.phong };
  await qlvbSetFlow(f);
  await qlvbAskPhong(cfg, f);
}
async function qlvbStartHoSo(cfg, xuLyId, so) {
  const r = await qlvbDsHoSo(xuLyId);
  if (!r.ok) { await qlvbTelegram(cfg, '❌ Không đọc được danh sách hồ sơ: ' + r.err); return; }
  if (!r.hs.length) { await qlvbTelegram(cfg, 'Chưa có hồ sơ công việc nào. Tạo hồ sơ trên web trước.'); return; }
  const f = { n: qlvbNonce(), act: 'h', xuLyId, so: so || qlvbTitle(r.item), step: 'hoso', vanBanDenId: r.item.vanBanDenId, hs: r.hs };
  await qlvbSetFlow(f);
  const kb = r.hs.slice(0, 30).map((h, i) => [{ text: (h.da ? '✔ ' : '') + h.ten.slice(0, 60), callback_data: 'fh:' + f.n + ':' + i }]);
  kb.push(qlvbHuyBtn(f));
  await qlvbTelegram(cfg, '📁 Thêm ' + f.so + ' vào hồ sơ công việc điện tử – chọn hồ sơ (✔ = đã có văn bản này):', { reply_markup: { inline_keyboard: kb } });
}
// Có nội dung -> lưu ngay (k, w) hoặc hỏi xác nhận (c, t: gửi đi người khác)
async function qlvbGotNoiDung(cfg, f, noiDung) {
  if (f.act === 'k' || f.act === 'w') {
    await qlvbSetFlow(null);
    const r = await qlvbLuu(f.act, f.xuLyId, noiDung);
    if (r.ok) {
      await qlvbTelegram(cfg, '✅ Đã ' + QLVB_TEN[f.act].toLowerCase() + ' ' + qlvbTitle(r.item) + '\nNội dung: ' + noiDung);
      const st = await qlvbGetState();
      await qlvbSetState({ seenIds: (st.seenIds || []).filter(x => x !== f.xuLyId) });
    } else {
      await qlvbTelegram(cfg, '❌ Chưa ' + QLVB_TEN[f.act].toLowerCase() + ' được: ' + r.err + '\nVăn bản vẫn ở mục Chưa xử lý.');
    }
    return;
  }
  const f2 = { ...f, step: 'xacnhan', noiDung: String(noiDung).slice(0, 2000) };
  await qlvbSetFlow(f2);
  await qlvbTelegram(cfg, '❓ ' + f.tenHanhDong + ' ' + f.so + '\n• Người nhận: ' + f.chon.ten + ' (Xử lý, hạn ' + f.soNgay + ' ngày)\n• Nội dung: ' + f2.noiDung + '\nGửi đi?', {
    reply_markup: { inline_keyboard: [[{ text: '✅ Gửi', callback_data: 'fy:' + f.n }, { text: '✖ Hủy', callback_data: 'fx:' + f.n }]] }
  });
}

async function qlvbHandleUpdate(cfg, u) {
  const chatOk = c => c && String(c.id) === String(cfg.chatId);
  if (u.callback_query) {
    const q = u.callback_query;
    const msg = q.message;
    if (!msg || !chatOk(msg.chat)) return;
    const data = String(q.data || '');
    await qlvbTg(cfg, 'answerCallbackQuery', { callback_query_id: q.id }).catch(() => { });
    let m;
    if (data === 'ds') { await qlvbSendDs(cfg); return; }
    if ((m = data.match(/^l:(\w+)$/)) && QLVB_DS[m[1]]) { await qlvbSendLoai(cfg, m[1]); return; }
    // Nút dưới mỗi văn bản
    if ((m = data.match(/^([kwcth]):([\w-]{20,})$/))) {
      const act = m[1], id = m[2], so = qlvbSoTuTin(msg);
      if (act === 'k' || act === 'w') {
        const f = { n: qlvbNonce(), act, xuLyId: id, so, step: 'noidung' };
        await qlvbSetFlow(f);
        await qlvbAskNoiDung(cfg, f);
      } else if (act === 'h') await qlvbStartHoSo(cfg, id, so);
      else await qlvbStartChuyen(cfg, act, id, so);
      return;
    }
    // Nút cũ (bản 2.3.65): p<i>:<id> = câu có sẵn lưu kết thúc, x:<id> = hủy
    if ((m = data.match(/^p(\d):([\w-]{20,})$/))) {
      const t = QLVB_PRESETS.k[+m[1]];
      if (t) await qlvbGotNoiDung(cfg, { act: 'k', xuLyId: m[2] }, t);
      return;
    }
    if (/^x:/.test(data)) { await qlvbSetFlow(null); await qlvbTelegram(cfg, 'Đã hủy, văn bản vẫn ở mục Chưa xử lý.'); return; }
    // Nút trong một thao tác đang làm
    if ((m = data.match(/^f([pnbshxy]):(\w{4})(?::(\d+))?$/))) {
      const f = await qlvbGetFlow();
      if (!f || f.n !== m[2]) { await qlvbTelegram(cfg, 'Nút này thuộc thao tác cũ đã hết hạn. Bấm lại nút dưới văn bản (hoặc gõ /ds).'); return; }
      const k = m[3] == null ? -1 : +m[3];
      switch (m[1]) {
        case 'x': await qlvbSetFlow(null); await qlvbTelegram(cfg, 'Đã hủy, văn bản vẫn ở mục Chưa xử lý.'); return;
        case 'b': await qlvbAskPhong(cfg, f); return;
        case 'p': {
          const p = f.phong[k]; if (!p) return;
          await qlvbAskNguoi(cfg, f, f.nguoi.map((n, i) => n.pb === p.id ? i : -1).filter(i => i >= 0), p.ten + ' – chọn người nhận:');
          return;
        }
        case 'n': {
          const ng = f.nguoi[k]; if (!ng) return;
          const f2 = { ...f, chon: ng, step: 'noidung' };
          await qlvbSetFlow(f2);
          await qlvbAskNoiDung(cfg, f2);
          return;
        }
        case 's': {
          const t = (QLVB_PRESETS[f.act] || [])[k];
          if (t && f.step === 'noidung') await qlvbGotNoiDung(cfg, f, t);
          return;
        }
        case 'y': {
          if (f.step !== 'xacnhan') return;
          await qlvbSetFlow(null);
          const r = await qlvbChuyen(f, f.noiDung);
          if (r.ok) {
            await qlvbTelegram(cfg, '✅ Đã ' + f.tenHanhDong.toLowerCase() + ' ' + qlvbTitle(r.item) + ' cho ' + f.chon.ten + '\nNội dung: ' + f.noiDung);
            const st = await qlvbGetState();
            await qlvbSetState({ seenIds: (st.seenIds || []).filter(x => x !== f.xuLyId) });
          } else {
            await qlvbTelegram(cfg, '❌ Chưa ' + f.tenHanhDong.toLowerCase() + ' được: ' + r.err + '\nVăn bản vẫn ở mục Chưa xử lý.');
          }
          return;
        }
        case 'h': {
          const h = f.hs && f.hs[k]; if (!h) return;
          await qlvbSetFlow(null);
          if (h.da) { await qlvbTelegram(cfg, 'ℹ️ ' + f.so + ' đã có trong hồ sơ "' + h.ten + '".'); return; }
          const r = await qlvbThemHoSo(h.id, f.vanBanDenId);
          await qlvbTelegram(cfg, r.ok ? '✅ Đã thêm ' + f.so + ' vào hồ sơ "' + h.ten + '".' : '❌ Chưa thêm vào hồ sơ được: ' + r.err);
          return;
        }
      }
    }
    return;
  }
  const msg = u.message;
  if (!msg || !chatOk(msg.chat) || typeof msg.text !== 'string') return;
  if (msg.date && msg.date * 1000 < Date.now() - 10 * 60 * 1000) return; // tin cũ (VD tin "hi" lúc tạo bot)
  const text = msg.text.trim();
  if (/^\/(start|help|huongdan|menu)\b/i.test(text)) {
    await qlvbTelegram(cfg, 'Bot QLVBĐH (tiện ích TTYTKV Quế Sơn):\n• Có văn bản mới sẽ báo ngay, kèm các nút: Trình phê duyệt, Chuyển xử lý, Lưu chờ xử lý, Lưu kết thúc, Thêm vào HSCV điện tử (Chuyển ban hành cần chọn dự thảo nên mở web).\n• Các nút dưới ô chat: 📥 Chưa xử lý, ✍️ Trình ký, 🤝 Phối hợp, 👁 Để biết, 📊 Tổng hợp – bấm để tự kiểm tra bất cứ lúc nào.\n• Bấm nút xử lý → chọn người / nội dung có sẵn hoặc trả lời bằng chữ. Chuyển và trình đều hỏi lại trước khi gửi.\n• /huy – hủy thao tác đang làm.\nChỉ chạy khi Chrome trên máy cơ quan đang mở và đã đăng nhập.', { reply_markup: qlvbMenuKb() });
    return;
  }
  const loai = qlvbLoaiTuChu(text);
  if (loai === 'tong') { await qlvbSendTongHop(cfg); return; }
  if (loai) { await qlvbSendLoai(cfg, loai); return; }
  if (/^\/(huy|cancel)\b/i.test(text)) { await qlvbSetFlow(null); await qlvbTelegram(cfg, 'Đã hủy thao tác đang làm.'); return; }
  const f = await qlvbGetFlow();
  if (f && !text.startsWith('/')) {
    if (f.step === 'noidung') { await qlvbGotNoiDung(cfg, f, text); return; }
    if (f.step === 'nguoi') { // gõ tên để tìm người nhận
      const key = qlvbBoDau(text);
      await qlvbAskNguoi(cfg, f, f.nguoi.map((n, i) => qlvbBoDau(n.ten).includes(key) ? i : -1).filter(i => i >= 0), 'Kết quả tìm "' + text + '":');
      return;
    }
  }
  await qlvbTelegram(cfg, 'Bấm các nút dưới ô chat để xem danh sách (Chưa xử lý, Trình ký, Phối hợp, Để biết), rồi bấm nút dưới văn bản cần xử lý.', { reply_markup: qlvbMenuKb() });
}
function qlvbBoDau(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().trim(); }
// Long-poll ~50 giây mỗi lần báo thức (1 phút/lần) -> phản hồi gần như tức thì
async function qlvbPollTelegram() {
  if (qlvbPolling) return;
  const cfg = await qlvbGetCfg();
  if (!cfg.enabled || !cfg.token || !cfg.chatId) return;
  qlvbPolling = true;
  try {
    await qlvbSetCommands(cfg).catch(e => console.warn('[QLVBĐH] setMyCommands:', e));
    const until = Date.now() + 50000;
    while (Date.now() < until) {
      const st = await qlvbGetState();
      const updates = await qlvbTg(cfg, 'getUpdates', { offset: st.tgOffset || 0, timeout: 20, allowed_updates: ['message', 'callback_query'] });
      for (const u of updates || []) {
        await qlvbSetState({ tgOffset: u.update_id + 1 }); // đánh dấu đã nhận trước khi xử lý (không chạy lặp)
        try { await qlvbHandleUpdate(cfg, u); } catch (e) { console.warn('[QLVBĐH] xử lý tin Telegram lỗi:', e); }
      }
    }
  } catch (e) {
    console.warn('[QLVBĐH] getUpdates:', e);
  } finally {
    qlvbPolling = false;
  }
}

try {
  chrome.alarms.get(QLVB_ALARM, a => {
    if (!a || a.periodInMinutes !== QLVB_PERIOD_MIN) chrome.alarms.create(QLVB_ALARM, { delayInMinutes: 1, periodInMinutes: QLVB_PERIOD_MIN });
  });
  chrome.alarms.get(QLVB_TG_ALARM, a => { if (!a) chrome.alarms.create(QLVB_TG_ALARM, { delayInMinutes: 1, periodInMinutes: 1 }); });
  chrome.alarms.onAlarm.addListener(alarm => {
    if (!alarm) return;
    if (alarm.name === QLVB_ALARM) qlvbScan().catch(() => { });
    if (alarm.name === QLVB_TG_ALARM) qlvbPollTelegram().catch(() => { });
  });
  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (!request || request.type !== 'QLVB_WATCH') return;
    if (request.action === 'test') { qlvbScan({ test: true }).then(sendResponse); return true; }
    if (request.action === 'status') { qlvbGetState().then(s => sendResponse({ lastScan: s.lastScan, lastStatus: s.lastStatus, count: (s.seenIds || []).length })); return true; }
  });
} catch (e) { console.warn('[QLVBĐH] không bật được bộ quét:', e); }
