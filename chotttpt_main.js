// Cầu nối (MAIN world) cho chotttpt.js trên trang Cập nhật TTPT:
// script nội dung không chạm được CKEDITOR của trang -> nhận lệnh qua window.postMessage.
//   { __chotTtpt: 'setTrinhTu', id, html }  -> ghi nội dung ô "Trình tự thủ thuật phẫu thuật" (CKEditor "trinhtupttt")
//   { __chotTtpt: 'getTrinhTu', id }        -> đọc nội dung hiện tại
// Trả lời: { __chotTtptRe: id, ok, html, err }
(function () {
  if (window.__chotTtptMain) return;
  window.__chotTtptMain = true;
  const ED = 'trinhtupttt';
  const inst = () => (window.CKEDITOR && window.CKEDITOR.instances && window.CKEDITOR.instances[ED]) || null;
  window.addEventListener('message', e => {
    const d = e.data;
    if (e.source !== window || !d || typeof d.__chotTtpt !== 'string') return;
    const reply = o => window.postMessage(Object.assign({ __chotTtptRe: d.id }, o), '*');
    try {
      const ed = inst();
      const ta = document.getElementById(ED);
      if (d.__chotTtpt === 'getTrinhTu') {
        reply({ ok: true, html: ed ? ed.getData() : (ta ? ta.value : '') });
        return;
      }
      if (d.__chotTtpt === 'setTrinhTu') {
        const html = String(d.html || '');
        if (ta) ta.value = html;
        if (!ed) { reply({ ok: !!ta, html, err: ta ? '' : 'Không thấy ô trình tự' }); return; }
        // CKEditor chưa sẵn sàng (status "unloaded"/"loaded" - hộp kết quả vừa mở, HIS chậm) thì setData KHÔNG gọi callback
        // -> trước đây tiện ích chờ hết 5 giây mỗi lần ("Không gọi được ô soạn thảo"). Trả lời sau tối đa 1,5 giây.
        let xong = false;
        const tl = () => {
          if (xong) return; xong = true;
          try { if (ed.status === 'ready') ed.updateElement(); } catch (_) {}
          if (ta) ta.value = html;
          // đọc lại thật từ ô soạn thảo (không giả định đã điền) - chotttpt.js kiểm tra rồi thử lại nếu trống
          let h = ''; try { h = ed.getData(); } catch (_) {}
          reply({ ok: true, html: h, notReady: ed.status !== 'ready' });
        };
        setTimeout(tl, 1500);
        ed.setData(html, { callback: tl });
      }
    } catch (err) { reply({ ok: false, err: String(err && err.message || err) }); }
  });

  // HIS gọi isExists() mỗi 60 giây; CHỈ 1 lần mạng/máy chủ chập chờn là đẩy về trang đăng nhập (tải lại trang)
  // -> đang chốt thủ thuật bị ngắt giữa chừng. Thử lại 3 lần (cách 5 giây) rồi mới về trang đăng nhập như cũ.
  const patchIsExists = () => {
    const $ = window.jQuery;
    if (!$ || typeof window.isExists !== 'function' || window.isExists.__bhyt) return;
    const fn = function () {
      let n = 0;
      const ping = () => $.get('isExists').fail(function () {
        if (++n < 4) setTimeout(ping, 5000);
        else $(location).attr('href', 'dangnhap');
      });
      ping();
    };
    fn.__bhyt = true;
    window.isExists = fn;
  };
  // Khi tiện ích ĐANG CHẠY (chốt / hủy / tải DS): hộp thông báo của trình duyệt (alert/confirm/prompt) do HIS gọi
  // làm ĐỨNG cả trang cho tới khi có người bấm OK -> tạm thay bằng bản không chặn, gửi nội dung về tiện ích để ghi log.
  // confirm trả về false (= Hủy) cho an toàn: không tự đồng ý thao tác nào ngoài ý muốn.
  const goc = { alert: window.alert, confirm: window.confirm, prompt: window.prompt };
  const bao = (k, m) => { try { window.postMessage({ __chotTtptDlg: { k, m: String(m == null ? '' : m).slice(0, 300) } }, '*'); } catch (_) {} };
  // Sau mỗi lần Lưu kết quả / Lưu thông tin, HIS gọi luuNguoiDocKetQua() = $.ajax ĐỒNG BỘ (async:false) tới
  // 'update-thong-tin-theo-benh-nhan' (kết quả chỉ console.log). Máy chủ chậm/không trả lời -> CẢ TRANG đứng
  // (không timer, không nút Dừng) => chốt hàng loạt treo ở dịch vụ bất kỳ. Khi tiện ích đang chạy: chuyển các lệnh
  // đồng bộ mà HIS không dùng kết quả sang chạy nền, tối đa 20 giây.
  const NEN = /^(update-thong-tin-theo-benh-nhan)(\?|$)/;
  let dangChay = false;
  const patchAjax = () => {
    const $ = window.jQuery;
    if (!$ || !$.ajax || $.ajax.__bhyt) return;
    const goc = $.ajax;
    const fn = function (url, opt) {
      const o = typeof url === 'object' ? url : opt;
      const u = String((o && o.url) || (typeof url === 'string' ? url : '') || '');
      if (dangChay && o && o.async === false && NEN.test(u)) { o.async = true; if (!o.timeout) o.timeout = 20000; }
      return goc.apply(this, arguments);
    };
    fn.__bhyt = true;
    $.ajax = fn;
  };
  // Tab bị ẩn/thu nhỏ (hoặc cửa sổ bị che kín) lâu: Chrome (Tiết kiệm năng lượng/bộ nhớ) ĐÓNG BĂNG trang -> chốt dừng hàng
  // chục giây. Trang đang giữ Web Lock thì Chrome không đóng băng -> giữ 1 khóa suốt lúc tiện ích chạy.
  let thaKhoa = null, muonKhoa = false, dangXin = false;
  const giuKhoa = on => {
    muonKhoa = on;
    if (on && !thaKhoa && !dangXin && navigator.locks) {
      dangXin = true;
      try {
        navigator.locks.request('bhytChotTtptDangChay', () => { dangXin = false; return muonKhoa ? new Promise(r => { thaKhoa = r; }) : null; })
          .catch(() => { dangXin = false; });
      } catch (_) { dangXin = false; }
    } else if (!on && thaKhoa) { const r = thaKhoa; thaKhoa = null; r(); }
  };
  const guard = on => {
    dangChay = !!on;
    giuKhoa(!!on);
    if (on) { patchAjax(); try { patchGrid(); } catch (_) {} }
    if (on) {
      window.alert = m => { bao('alert', m); };
      window.confirm = m => { bao('confirm', m); return false; };
      window.prompt = m => { bao('prompt', m); return null; };
    } else Object.assign(window, goc);
  };
  window.addEventListener('message', e => {
    const d = e.data;
    if (e.source === window && d && d.__chotTtpt === 'guard') guard(!!d.on);
  });
  // DS bệnh nhân (list_benhnhan): gridComplete của HIS tô màu từng dòng, MỖI dòng gọi jqGrid('getRowData') (đọc lại
  // TOÀN BỘ lưới) 3-4 lần -> O(n²): 88 BN mất ~5 giây, máy yếu ~30 giây, trang đứng hẳn mỗi lần "Làm mới" (chốt hàng
  // loạt làm mới DS nhiều lần mỗi dịch vụ -> "treo"). Trong lúc gridComplete chạy: getRowData() không tham số trả bản
  // đọc 1 lần (gridComplete chỉ đổi màu, không đổi dữ liệu) -> ~0,2 giây, màu tô y hệt (đã so 81 dòng).
  let rdCache = null;
  const patchGrid = () => {
    const $ = window.jQuery;
    if (!$ || !$.fn || !$.fn.jqGrid || typeof $.fn.jqGrid.getRowData !== 'function') return;
    if (!$.fn.jqGrid.getRowData.__bhyt) {
      const g0 = $.fn.jqGrid.getRowData;
      const fast = function (rowid) {
        if (rowid === undefined && rdCache && this[0] === rdCache.el) return rdCache.data;
        return g0.apply(this, arguments);
      };
      fast.__bhyt = true; fast.__goc = g0;
      $.fn.jqGrid.getRowData = fast;
      if ($.fn.getRowData === g0) $.fn.getRowData = fast;
    }
    const el = document.getElementById('list_benhnhan');
    if (!el || !el.p || typeof el.p.gridComplete !== 'function' || el.p.gridComplete.__bhyt) return;
    const o = el.p.gridComplete, g0 = $.fn.jqGrid.getRowData.__goc || $.fn.jqGrid.getRowData;
    const gc = function () {
      try { rdCache = { el: this, data: g0.call($(this)) }; } catch (_) { rdCache = null; }
      try { return o.apply(this, arguments); } finally { rdCache = null; }
    };
    gc.__bhyt = true;
    el.p.gridComplete = gc;
  };
  const patchAll = () => { patchIsExists(); try { patchGrid(); } catch (_) {} };
  patchAll();
  window.addEventListener('load', patchAll);
  setTimeout(patchAll, 3000);
  setInterval(patchAll, 20000);
})();
