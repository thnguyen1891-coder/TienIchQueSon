// Phần cài đặt "Báo văn bản mới QLVBĐH qua Telegram" trong tab Cài đặt của popup (xem qlvbdh_watch.js).
(function () {
  const $ = id => document.getElementById(id);
  const elOn = $('qlvbEnabled'), elTok = $('qlvbToken'), elChat = $('qlvbChatId'), elBtn = $('qlvbSaveTest'), elSt = $('qlvbStatus'), elBadge = $('qlvbBadge');
  if (!elOn || !chrome || !chrome.storage) return;

  const fmtTime = t => t ? new Date(t).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' }) : '';
  const setBadge = on => { elBadge.textContent = on ? 'Đang bật' : 'Đang tắt'; elBadge.style.background = on ? '#dcfce7' : ''; elBadge.style.color = on ? '#166534' : ''; };

  function showStatus() {
    chrome.runtime.sendMessage({ type: 'QLVB_WATCH', action: 'status' }, s => {
      if (chrome.runtime.lastError || !s) return;
      elSt.textContent = s.lastScan ? ('Lần quét gần nhất ' + fmtTime(s.lastScan) + ': ' + (s.lastStatus || '')) : 'Chưa quét lần nào.';
    });
  }

  chrome.storage.local.get('qlvbWatch', ({ qlvbWatch }) => {
    const c = qlvbWatch || {};
    elOn.checked = !!c.enabled; elTok.value = c.token || ''; elChat.value = c.chatId || '';
    setBadge(!!c.enabled); showStatus();
  });

  async function save() {
    const cfg = { enabled: elOn.checked, token: elTok.value.trim(), chatId: elChat.value.trim() };
    await chrome.storage.local.set({ qlvbWatch: cfg });
    setBadge(cfg.enabled);
    return cfg;
  }

  // Tắt/bật chỉ cần lưu, không gửi tin
  elOn.addEventListener('change', async () => {
    if (elOn.checked && (!elTok.value.trim() || !elChat.value.trim())) { elSt.textContent = 'Nhập Bot token và Chat ID rồi bấm "Lưu & gửi tin thử".'; }
    await save();
  });

  elBtn.addEventListener('click', async () => {
    const cfg = await save();
    if (!/^\d+:[\w-]{20,}$/.test(cfg.token)) { elSt.textContent = '❌ Bot token không đúng dạng (VD 123456789:AA...).'; return; }
    if (!/^-?\d+$/.test(cfg.chatId)) { elSt.textContent = '❌ Chat ID phải là số.'; return; }
    elBtn.disabled = true; elSt.textContent = 'Đang kết nối QLVBĐH và gửi tin thử...';
    chrome.runtime.sendMessage({ type: 'QLVB_WATCH', action: 'test' }, r => {
      elBtn.disabled = false;
      if (chrome.runtime.lastError) { elSt.textContent = '❌ ' + chrome.runtime.lastError.message; return; }
      elSt.textContent = r && r.ok ? ('✅ Đã gửi tin thử. ' + (r.status || '')) : ('⚠️ ' + ((r && r.err) || 'Lỗi không rõ'));
      if (cfg.enabled === false && r && r.ok) elSt.textContent += ' — Nhớ tick "Bật quét văn bản mới".';
    });
  });
})();
