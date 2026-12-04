// =====================================================================
// QLVBĐH ĐÀ NẴNG <-> TELEGRAM (không dùng AI, không tốn token)
// - Nạp trong background.js bằng importScripts. TẮT SẴN: chỉ chạy khi người dùng bật trong tab Cài đặt
//   và tự nhập bot Telegram của mình (token, chat_id lưu chrome.storage.local trên máy, KHÔNG có trong code).
// - Quét mục "Chưa xử lý" 15 phút/lần bằng phiên đăng nhập sẵn có trong Chrome; có văn bản mới -> nhắn Telegram ngay,
//   kèm nút "Lưu kết thúc". Không ghi hạn (hanXuLy là hạn hệ thống tự đặt, không phải hạn của văn bản).
// - Tương tác từ Telegram (chỉ nhận lệnh từ đúng chat_id đã cài):
//     bấm "Lưu kết thúc" -> bot hỏi nội dung (chọn câu có sẵn hoặc trả lời bằng chữ) -> gọi POST /major/xuly/luuketthuc
//     gõ /ds -> danh sách văn bản chưa xử lý kèm nút.
// - Không mở chi tiết văn bản (mở chi tiết trên web sẽ đánh dấu đã đọc), không chuyển/trình văn bản.
// =====================================================================
const QLVB_ALARM = 'qlvbdhWatch';
const QLVB_TG_ALARM = 'qlvbdhTelegram';
const QLVB_PERIOD_MIN = 15;
const QLVB_HOST = 'qlvbdh.danang.gov.vn';
const QLVB_BASE = 'https://' + QLVB_HOST;
const QLVB_LIST_URL = QLVB_BASE + '/quan-ly-van-ban/xu-ly-cong-viec/chua-xu-ly.html';
const QLVB_PRESETS = ['Đã xem, lưu để biết.', 'Đã xử lý nội bộ xong, không cần gửi, trình.', 'Không thuộc phạm vi xử lý của đơn vị.'];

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

// Chạy fetch bên trong một tab qlvbdh (cùng nguồn gốc, dùng đúng phiên của trang)
async function qlvbFetchInTab(tabId, path, body) {
  const [r] = await chrome.scripting.executeScript({
    target: { tabId },
    func: async (path, body, headers) => {
      try {
        const res = await fetch(path, { method: 'POST', credentials: 'include', headers, body });
        return { status: res.status, text: (await res.text()).slice(0, 2000000) };
      } catch (e) { return { status: 0, text: String(e && e.message || e) }; }
    },
    args: [path, body, QLVB_HEADERS]
  });
  return r && r.result;
}
async function qlvbFetchFromWorker(path, body) {
  try {
    const res = await fetch(QLVB_BASE + path, { method: 'POST', credentials: 'include', headers: QLVB_HEADERS, body });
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
  const body = JSON.stringify(bodyObj);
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
function qlvbListBody() {
  const y = new Date().getFullYear();
  const from = new Date().getMonth() === 0 ? '01/01/' + (y - 1) : '01/01/' + y;
  return { page: 1, pageSize: 200, loaiDanhSach: '10', ngayXuLyFrom: from, ngayXuLyTo: '31/12/' + y, loaiCongViec: -1, loaiSapXep: 0, kieuSapXep: 0, treHan: false, timGanDung: true, isXuLyGap: 0, isVanBanQD28: 0, laHoSoKyGiay: -1 };
}
async function qlvbFetchList(opts) {
  const r = await qlvbApi('/major/xuly/timkiem', qlvbListBody(), opts);
  if (r.ok) return { ok: true, items: (r.json.result && r.json.result.data) || [], via: r.via };
  return r;
}
// Lưu kết thúc một văn bản (đọc lại danh sách để lấy version/loaiCongViec mới nhất)
async function qlvbLuuKetThuc(xuLyId, noiDung) {
  const l = await qlvbFetchList();
  if (!l.ok) return l.login ? { err: 'Hết phiên đăng nhập QLVBĐH' } : l;
  const it = l.items.find(x => (x.xuLyId || x.id) === xuLyId);
  if (!it) return { err: 'Văn bản không còn trong mục Chưa xử lý (có thể đã được xử lý)' };
  const r = await qlvbApi('/major/xuly/luuketthuc', {
    noiDung: String(noiDung).slice(0, 2000), xuLyId, loaiCongViec: it.loaiCongViec, hoSoCongViecIdCur: '', hoSoCongViecVBTLId: '', loaiDanhSach: '1', version: it.version
  });
  if (r.ok) return { ok: true, item: it };
  return r.login ? { err: 'Hết phiên đăng nhập QLVBĐH' } : r;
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
  return { inline_keyboard: [[{ text: '✅ Lưu kết thúc', callback_data: 'k:' + id }, { text: '🔗 Mở QLVBĐH', url: QLVB_LIST_URL }]] };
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
async function qlvbHandleUpdate(cfg, u) {
  const chatOk = c => c && String(c.id) === String(cfg.chatId);
  if (u.callback_query) {
    const q = u.callback_query;
    const msg = q.message;
    if (!msg || !chatOk(msg.chat)) return;
    const data = String(q.data || '');
    await qlvbTg(cfg, 'answerCallbackQuery', { callback_query_id: q.id }).catch(() => { });
    let m;
    if ((m = data.match(/^k:([\w-]{20,})$/))) {
      // Hỏi nội dung lưu kết thúc
      const so = (msg.text || '').split('\n')[0].replace(/^\d+\.\s*/, '').replace(/^🔴 GẤP – /, '').split(' – ')[0];
      await qlvbSetState({ pending: { xuLyId: m[1], so, at: Date.now() } });
      const kb = QLVB_PRESETS.map((t, i) => [{ text: t, callback_data: 'p' + i + ':' + m[1] }]);
      kb.push([{ text: '✖ Hủy', callback_data: 'x:' + m[1] }]);
      await qlvbTelegram(cfg, '✍️ Lưu kết thúc ' + so + '\nChọn nội dung có sẵn, hoặc TRẢ LỜI tin này bằng nội dung bạn muốn ghi (trong 30 phút).', {
        reply_markup: { inline_keyboard: kb }
      });
      return;
    }
    if ((m = data.match(/^p(\d):([\w-]{20,})$/))) {
      const text = QLVB_PRESETS[+m[1]];
      if (text) await qlvbDoLuu(cfg, m[2], text);
      return;
    }
    if ((m = data.match(/^x:/))) {
      await qlvbSetState({ pending: null });
      await qlvbTelegram(cfg, 'Đã hủy, văn bản vẫn ở mục Chưa xử lý.');
      return;
    }
    return;
  }
  const msg = u.message;
  if (!msg || !chatOk(msg.chat) || typeof msg.text !== 'string') return;
  if (msg.date && msg.date * 1000 < Date.now() - 10 * 60 * 1000) return; // tin cũ (VD tin "hi" lúc tạo bot)
  const text = msg.text.trim();
  if (/^\/(ds|danhsach|list)\b/i.test(text) || /^ds$/i.test(text)) {
    const l = await qlvbFetchList();
    if (!l.ok) { await qlvbTelegram(cfg, '⚠️ Không đọc được QLVBĐH: ' + (l.login ? 'hết phiên đăng nhập' : l.err)); return; }
    if (!l.items.length) { await qlvbTelegram(cfg, '✅ Không có văn bản chưa xử lý.'); return; }
    await qlvbTelegram(cfg, '📋 ' + l.items.length + ' văn bản chưa xử lý – ' + qlvbNow());
    for (const [i, it] of l.items.slice(0, 20).entries()) await qlvbTelegram(cfg, qlvbItemText(it, i + 1), { reply_markup: qlvbItemButtons(it) });
    return;
  }
  if (/^\/(start|help|huongdan)\b/i.test(text)) {
    await qlvbTelegram(cfg, 'Bot QLVBĐH (tiện ích TTYTKV Quế Sơn):\n• Có văn bản mới sẽ báo ngay, kèm nút ✅ Lưu kết thúc.\n• /ds – xem văn bản chưa xử lý.\n• Bấm Lưu kết thúc → chọn câu có sẵn hoặc trả lời bằng nội dung riêng.\nChỉ chạy khi Chrome trên máy cơ quan đang mở và đã đăng nhập.');
    return;
  }
  const st = await qlvbGetState();
  const p = st.pending;
  if (p && Date.now() - p.at < 30 * 60 * 1000 && !text.startsWith('/')) {
    await qlvbDoLuu(cfg, p.xuLyId, text);
    return;
  }
  await qlvbTelegram(cfg, 'Gõ /ds để xem văn bản chưa xử lý. Để lưu kết thúc, bấm nút ✅ Lưu kết thúc dưới văn bản trước.');
}
async function qlvbDoLuu(cfg, xuLyId, noiDung) {
  await qlvbSetState({ pending: null });
  const r = await qlvbLuuKetThuc(xuLyId, noiDung);
  if (r.ok) {
    await qlvbTelegram(cfg, '✅ Đã lưu kết thúc ' + qlvbTitle(r.item) + '\nNội dung: ' + noiDung);
    const st = await qlvbGetState();
    await qlvbSetState({ seenIds: (st.seenIds || []).filter(x => x !== xuLyId) });
  } else {
    await qlvbTelegram(cfg, '❌ Chưa lưu kết thúc được: ' + (r.err || 'lỗi không rõ') + '\nVăn bản vẫn ở mục Chưa xử lý.');
  }
}
// Long-poll ~50 giây mỗi lần báo thức (1 phút/lần) -> phản hồi gần như tức thì
async function qlvbPollTelegram() {
  if (qlvbPolling) return;
  const cfg = await qlvbGetCfg();
  if (!cfg.enabled || !cfg.token || !cfg.chatId) return;
  qlvbPolling = true;
  try {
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
