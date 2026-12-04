// =====================================================================
// QUÉT VĂN BẢN MỚI TRÊN QLVBĐH ĐÀ NẴNG -> BÁO TELEGRAM (không dùng AI, không tốn token)
// - Nạp trong background.js bằng importScripts. TẮT SẴN: chỉ chạy khi người dùng bật trong tab Cài đặt
//   và tự nhập bot Telegram của mình (token, chat_id lưu chrome.storage.local trên máy, KHÔNG có trong code).
// - CHỈ ĐỌC: gọi API danh sách "Chưa xử lý" (POST /major/xuly/timkiem) bằng phiên đăng nhập sẵn có trong Chrome.
//   Không mở chi tiết (mở chi tiết trên web sẽ đánh dấu đã đọc), không xử lý/chuyển văn bản.
// - Lần quét đầu chỉ ghi nhận danh sách hiện có (không báo). Các lần sau: có xuLyId mới -> gửi Telegram ngay.
// - Không ghi hạn: trường hanXuLy là hạn hệ thống tự đặt, không phải hạn của văn bản.
// =====================================================================
const QLVB_ALARM = 'qlvbdhWatch';
const QLVB_PERIOD_MIN = 15;
const QLVB_BASE = 'https://qlvbdh.danang.gov.vn';
const QLVB_LIST_URL = QLVB_BASE + '/quan-ly-van-ban/xu-ly-cong-viec/chua-xu-ly.html';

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

async function qlvbTelegram(cfg, text) {
  const res = await fetch('https://api.telegram.org/bot' + encodeURIComponent(cfg.token).replace(/%3A/gi, ':') + '/sendMessage', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: String(cfg.chatId), text: text.slice(0, 4000), disable_web_page_preview: true })
  });
  let j = null;
  try { j = await res.json(); } catch (_) { }
  if (!j || !j.ok) throw new Error('Telegram: ' + ((j && j.description) || ('HTTP ' + res.status)));
  return true;
}

// Trả về { ok:true, items:[...] } hoặc { ok:false, login:true } (hết phiên) / { ok:false, err } (lỗi mạng)
async function qlvbFetchList() {
  const y = new Date().getFullYear();
  const from = new Date().getMonth() === 0 ? '01/01/' + (y - 1) : '01/01/' + y;
  let res;
  try {
    res = await fetch(QLVB_BASE + '/major/xuly/timkiem', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json', 'X-Working-Index': '0' },
      body: JSON.stringify({ page: 1, pageSize: 200, loaiDanhSach: '10', ngayXuLyFrom: from, ngayXuLyTo: '31/12/' + y, loaiCongViec: -1, loaiSapXep: 0, kieuSapXep: 0, treHan: false, timGanDung: true, isXuLyGap: 0, isVanBanQD28: 0, laHoSoKyGiay: -1 })
    });
  } catch (e) {
    return { ok: false, err: 'Không kết nối được QLVBĐH (mạng nội bộ?)' };
  }
  if (res.status === 401 || res.status === 403) return { ok: false, login: true };
  let j = null;
  try { j = await res.json(); } catch (_) { return { ok: false, login: true }; } // trả về trang HTML đăng nhập
  if (!j || j.errorCode !== 0 || !j.result) return { ok: false, login: true };
  return { ok: true, items: j.result.data || [] };
}

function qlvbOneLine(s) { return String(s || '').replace(/\s+/g, ' ').trim(); }

function qlvbFormatNew(items) {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
  const lines = ['🆕 VĂN BẢN MỚI – ' + hh + ' (' + items.length + ' văn bản)'];
  items.forEach((it, i) => {
    lines.push('');
    lines.push((items.length > 1 ? (i + 1) + '. ' : '') + (it.isXuLyGap ? '🔴 GẤP – ' : '') +
      qlvbOneLine(it.soKyHieu || it.tenXuLy) + ' – ' + qlvbOneLine(it.tenCoQuanBanHanh) + (it.ngayBanHanh ? ' (' + it.ngayBanHanh + ')' : ''));
    if (it.trichYeu) lines.push('📄 ' + qlvbOneLine(it.trichYeu).slice(0, 220));
    if (it.ykien || it.tenNguoiChuyen) lines.push('👉 ' + (it.ykien ? 'Chỉ đạo: ' + qlvbOneLine(it.ykien) : 'Người chuyển') + (it.tenNguoiChuyen ? ' (' + qlvbOneLine(it.tenNguoiChuyen) + ')' : ''));
  });
  lines.push('');
  lines.push('Tóm tắt việc cần làm và hạn sẽ có trong bản tin tổng hợp.');
  lines.push('🔗 ' + QLVB_LIST_URL);
  return lines.join('\n');
}

let qlvbRunning = false;
// opts.test = true: gửi tin thử (dùng khi người dùng bấm "Lưu & gửi tin thử")
async function qlvbScan(opts = {}) {
  if (qlvbRunning) return { ok: false, err: 'Đang quét' };
  qlvbRunning = true;
  try {
    const cfg = await qlvbGetCfg();
    if (!cfg.enabled && !opts.test) return { ok: false, err: 'Chưa bật' };
    if (!cfg.token || !cfg.chatId) return { ok: false, err: 'Chưa nhập token / chat_id Telegram' };
    const st = await qlvbGetState();
    const r = await qlvbFetchList();
    const at = Date.now();

    if (!r.ok) {
      if (r.login) {
        // Hết phiên: báo MỘT lần cho tới khi đăng nhập lại được
        if (!st.loginAlerted || opts.test) {
          await qlvbTelegram(cfg, '⚠️ QLVBĐH: phiên đăng nhập trên Chrome đã hết hạn, tiện ích không quét được văn bản mới.\nVui lòng đăng nhập lại: https://cqdt.danang.gov.vn → QUẢN LÝ VĂN BẢN VÀ ĐIỀU HÀNH (NEW).');
          await qlvbSetState({ loginAlerted: true });
        }
        await qlvbSetState({ lastScan: at, lastStatus: 'Hết phiên đăng nhập QLVBĐH' });
        return { ok: false, err: 'Hết phiên đăng nhập QLVBĐH' };
      }
      await qlvbSetState({ lastScan: at, lastStatus: r.err });
      if (opts.test) await qlvbTelegram(cfg, '⚠️ Tin thử từ tiện ích: ' + r.err);
      return { ok: false, err: r.err };
    }

    const ids = r.items.map(x => x.xuLyId || x.id).filter(Boolean);
    const first = !Array.isArray(st.seenIds);
    const seen = new Set(st.seenIds || []);
    const fresh = first ? [] : r.items.filter(x => !seen.has(x.xuLyId || x.id));

    if (fresh.length) await qlvbTelegram(cfg, qlvbFormatNew(fresh)); // lỗi gửi -> không lưu, lần sau gửi lại
    if (opts.test) {
      await qlvbTelegram(cfg, '✅ Tin thử từ tiện ích: đã kết nối QLVBĐH, hiện có ' + r.items.length + ' văn bản chưa xử lý. Từ giờ có văn bản mới sẽ báo ngay (quét ' + QLVB_PERIOD_MIN + ' phút/lần khi Chrome đang mở).');
    }
    const status = first ? 'Lần đầu: ghi nhận ' + ids.length + ' văn bản hiện có' : (fresh.length ? 'Đã báo ' + fresh.length + ' văn bản mới' : 'Không có văn bản mới') + ' (' + ids.length + ' chưa xử lý)';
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

try {
  chrome.alarms.get(QLVB_ALARM, a => {
    if (!a || a.periodInMinutes !== QLVB_PERIOD_MIN) chrome.alarms.create(QLVB_ALARM, { delayInMinutes: 1, periodInMinutes: QLVB_PERIOD_MIN });
  });
  chrome.alarms.onAlarm.addListener(alarm => {
    if (alarm && alarm.name === QLVB_ALARM) qlvbScan().catch(() => { });
  });
  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (!request || request.type !== 'QLVB_WATCH') return;
    if (request.action === 'test') { qlvbScan({ test: true }).then(sendResponse); return true; }
    if (request.action === 'status') { qlvbGetState().then(s => sendResponse({ lastScan: s.lastScan, lastStatus: s.lastStatus, count: (s.seenIds || []).length })); return true; }
  });
} catch (e) { console.warn('[QLVBĐH] không bật được bộ quét:', e); }
