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
        ed.setData(html, {
          callback: () => {
            try { ed.updateElement(); } catch (_) {}
            if (ta) ta.value = html;
            reply({ ok: true, html: ed.getData() });
          }
        });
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
  patchIsExists();
  window.addEventListener('load', patchIsExists);
  setInterval(patchIsExists, 20000);
})();
