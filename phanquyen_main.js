// Trang Phân quyền người dùng (/web_his/phanquyen): ẩn tài khoản không active khỏi cây "Tên người dùng".
// Chạy ở MAIN world để dùng fancytree / jQuery của HIS.
// Trạng thái active lấy từ danh sách nhân viên (danhsachnhanvien, ENABLED = 1) - giống trang Thông tin nhân viên.
// Chỉ bớt nút trên cây đang hiển thị, không đổi gì trên HIS. Tích "Tất cả" / tích khoa chỉ chọn tài khoản còn hiện.
(function () {
  if (window.top !== window || !/\/web_his\/phanquyen/i.test(location.pathname) || window.__bhytPqLoaded) return;
  window.__bhytPqLoaded = true;

  const KEY = 'bhyt_pq_showInactive';
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  let activeSet = null;
  let bar = null;

  function getTree() {
    try { return window.jQuery('#tree_nguoidung').fancytree('getTree'); } catch (_) { return null; }
  }
  const loaded = t => t && t.getRootNode() && (t.getRootNode().children || []).length > 0;

  async function loadActive() {
    const src = Array.from(document.scripts).filter(s => !s.src).map(s => s.textContent).join('\n');
    const m = src.match(/dvtt\s*[=:]\s*["']?(\d{5})/);
    const dvtt = m ? m[1] : '49008';
    const r = await fetch(`danhsachnhanvien?dvtt=${dvtt}&khoa=-1`, { credentials: 'include', cache: 'no-store' });
    const j = JSON.parse(await r.text());
    const rows = Array.isArray(j) ? j : (j && j.rows) || [];
    if (!rows.length) throw new Error('Không đọc được danh sách nhân viên');
    return new Set(rows.filter(x => String(x.ENABLED) === '1' || x.ENABLED === true).map(x => String(x.MA_NHANVIEN)));
  }

  function setBar(html) {
    if (!bar) {
      const host = document.getElementById('tree_nguoidung');
      if (!host) return;
      bar = document.createElement('div');
      bar.id = 'bhyt-pq-bar';
      bar.style.cssText = 'margin:4px 0;padding:3px 6px;font-size:12px;background:#eef7f6;border:1px solid #cde5e2;border-radius:4px;color:#00695c';
      host.parentNode.insertBefore(bar, host);
      bar.addEventListener('change', async e => {
        if (!e.target.classList.contains('pq-show')) return;
        localStorage.setItem(KEY, e.target.checked ? '1' : '0');
        const t = getTree();
        if (!t) return;
        if (e.target.checked) { await t.reload(); setBar(barHtml(0)); }
        else apply();
      });
    }
    bar.innerHTML = html;
  }
  const showAll = () => localStorage.getItem(KEY) === '1';
  const barHtml = hidden => `<label style="cursor:pointer"><input type="checkbox" class="pq-show"${showAll() ? ' checked' : ''}> Hiện cả tài khoản không active</label>` +
    (hidden ? ` <span style="color:#64748b">(đang ẩn ${hidden} tài khoản không active)</span>` : '');

  function apply() {
    const t = getTree();
    if (!loaded(t) || !activeSet) return;
    if (showAll()) { setBar(barHtml(0)); return; }
    let hidden = 0;
    const groups = (t.getRootNode().children || []).slice();
    groups.forEach(g => {
      (g.children || []).slice().forEach(n => {
        if (!activeSet.has(String(n.key))) { n.remove(); hidden++; }
      });
      if (!(g.children || []).length) g.remove(); // khoa không còn ai active
    });
    setBar(barHtml(hidden));
  }

  (async () => {
    let t = null;
    for (let i = 0; i < 60 && !loaded(t = getTree()); i++) await sleep(500);
    if (!loaded(t)) return;
    try {
      activeSet = await loadActive();
    } catch (e) {
      setBar(`<span style="color:#b91c1c">Không lọc được tài khoản không active: ${String(e.message || e)}</span>`);
      return;
    }
    apply();
  })();
})();
