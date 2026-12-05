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

  let dvtt = '49008';
  let activeRows = [];
  async function loadActive() {
    const src = Array.from(document.scripts).filter(s => !s.src).map(s => s.textContent).join('\n');
    const m = src.match(/dvtt\s*[=:]\s*["']?(\d{5})/);
    if (m) dvtt = m[1];
    const r = await fetch(`danhsachnhanvien?dvtt=${dvtt}&khoa=-1`, { credentials: 'include', cache: 'no-store' });
    const j = JSON.parse(await r.text());
    const rows = Array.isArray(j) ? j : (j && j.rows) || [];
    if (!rows.length) throw new Error('Không đọc được danh sách nhân viên');
    activeRows = rows.filter(x => String(x.ENABLED) === '1' || x.ENABLED === true);
    return new Set(activeRows.map(x => String(x.MA_NHANVIEN)));
  }

  // ---------- Phân quyền nhanh theo vị trí ----------
  // Bộ quyền mẫu của mỗi vị trí = các menu mà >= 50% tài khoản đang active cùng chức danh đang có
  // (đọc quyền bằng xemquyen_nguoidung - chỉ đọc). Bấm nút chỉ TÍCH SẴN cây "Tên menu";
  // người dùng tự chọn tài khoản bên trái rồi bấm "Cập nhật" của HIS để lưu.
  const ROLES = [
    { id: 'CNTT', label: 'Công nghệ thông tin', re: /(^|\s)it(\s|$)|công nghệ|cntt|kỹ sư/i },
    { id: 'DD', label: 'Điều dưỡng', re: /điều dưỡng|cđđd|hộ sinh/i },
    { id: 'BS', label: 'Bác sĩ', re: /bác sĩ|y sĩ/i },
    { id: 'KT', label: 'Kế toán', re: /kế toán/i },
    { id: 'DUOC', label: 'Dược', re: /dược/i }
  ];
  // ---------- Luật an toàn thông tin áp lên mẫu học được ----------
  // Nguyên tắc: quyền tối thiểu + phân tách nhiệm vụ (quản trị / thu tiền / kho / chuyên môn).
  // deny: [nhóm menu cấp 1, tên menu] -> bỏ khỏi mẫu. keep: chức năng chuyên môn luôn tích (nếu có trên cây).
  const A = /.*/;
  // Quản trị hệ thống, sửa dữ liệu sau khi chốt, nhật ký, thông tin cá nhân nhân viên: chỉ CNTT
  const ADMIN_ONLY = [
    [/^hệ thống$/i, /phân quyền|tham số|cấu hình|danh mục|tool|chốt số khóa|đồng bộ|kiểm tra lỗi|lịch sử sử dụng|thông tin nhân viên|phòng ban sử dụng kho|tra cứu đơn thuốc/i],
    [/^danh mục$/i, /phân quyền|map mã thủ trưởng|cấu hình/i],
    [/ký số/i, /admin|phân cấp ký số/i]
  ];
  // Thu tiền / tạm ứng / hóa đơn: chỉ Kế toán (báo cáo / xem vẫn giữ)
  const THU_TIEN = [[/^viện phí$/i, /^(?!báo cáo|xem).*(^viện phí (ba|có|không|nội)|tạm ứng|phiếu thu|hóa đơn|xác nhận viện phí|thu tiền)/i]];
  // Nhập liệu chuyên môn (khám, bệnh án, y lệnh, thực hiện CLS): chỉ Bác sĩ / Điều dưỡng
  const CHUYEN_MON = [
    [/^tiếp nhận$/i, A],
    [/^khám bệnh$/i, /^khám|^thêm đoàn|^quá trình kcb/i],
    [/^nội trú$/i, /^khám bệnh nội trú|^tiếp nhận nội trú|^hồ sơ bệnh án|^sổ y lệnh|khoa phòng dự trù|khoa phòng hoàn trả|dự trù dược khoa phòng|hoàn trả dược khoa phòng|^nhập thuốc hoàn trả|^quản lý suất ăn/i],
    [/^cận lâm sàng$/i, /^thực hiện|^cdha|^xét nghiệm$|^chẩn đoán hình ảnh$|^chuẩn đoán|^thủ thuật|^mẫu/i],
    [/ký số/i, /^hồ sơ bệnh án điện tử|^đồng bộ bệnh án/i]
  ];
  // Xuất / nhập / duyệt kho dược: chỉ Dược
  const KHO_DUOC = [[/^dược$/i, /^xuất|^nhập|^nhận dược|^duyệt|^chuyển kho|^trả thuốc|^nghiệp vụ dược|^dự trù dược từ/i]];
  const POLICY = {
    CNTT: { deny: [...THU_TIEN, [/ký số/i, /^đăng nhập smartca|^danh sách phiếu ký số/i]] },
    BS: {
      deny: [...ADMIN_ONLY, ...THU_TIEN, ...KHO_DUOC, [/^danh mục$/i, A]],
      keep: [
        [/^tiếp nhận$/i, /cấp cứu|giấy chứng sinh/i],
        [/^khám bệnh$/i, /^khám bệnh (ngoại trú|cấp cứu)$/i],
        [/^nội trú$/i, /^khám bệnh nội trú$|^hồ sơ bệnh án$|^sổ y lệnh$|^kiểm tra bảng kê nội trú$|^xem tồn kho - khoa phòng$/i],
        [/^cận lâm sàng$/i, /^thủ thuật phẩu thuật|^mẫu trình tự thủ thuật/i],
        [/ký số/i, /^hồ sơ bệnh án điện tử$|^đăng nhập smartca$|^danh sách phiếu ký số smartca$|^cấu hình ký số$/i],
        [/^hệ thống$/i, /^đổi mật khẩu$|^thiết lập phòng$/i]
      ]
    },
    DD: {
      deny: [...ADMIN_ONLY, ...THU_TIEN, ...KHO_DUOC, [/^danh mục$/i, A]],
      keep: [
        [/^tiếp nhận$/i, /^tiếp nhận (ngoại trú|cấp cứu)$/i],
        [/^nội trú$/i, /^khám bệnh nội trú$|^tiếp nhận nội trú$|^hồ sơ bệnh án$|^sổ y lệnh|khoa phòng dự trù|khoa phòng hoàn trả|^tổng hợp (dự trù|hoàn trả)|^nhập thuốc hoàn trả|^xem tồn kho - khoa phòng$|^kiểm tra bảng kê nội trú$/i],
        [/ký số/i, /^hồ sơ bệnh án điện tử$|^đăng nhập smartca$|^danh sách phiếu ký số smartca$|^cấu hình ký số$/i],
        [/^hệ thống$/i, /^đổi mật khẩu$|^thiết lập phòng$/i]
      ]
    },
    KT: { deny: [...ADMIN_ONLY, ...CHUYEN_MON, ...KHO_DUOC, [/^danh mục$/i, /^dm - dược|bài thuốc|giới hạn chỉ định|tương tác/i]] },
    DUOC: { deny: [...ADMIN_ONLY, ...CHUYEN_MON, ...THU_TIEN] }
  };
  // Nhóm menu cấp 1 không dùng: luôn bỏ chọn ở mọi vị trí
  const GROUP_OFF = /^(an toàn thực phẩm|chăm sóc sức kh(ỏe|oẻ)|danh mục|danh mục ytcs|dân số|quản lý hsskcn|quản lý y tế|tiêm chủng)$/i;
  Object.entries(POLICY).forEach(([id, p]) => {
    // Vị trí Dược: vẫn được danh mục liên quan dược (thuốc, vật tư, bài thuốc, kho, nhà SX/cung cấp)
    const off = id === 'DUOC'
      ? [[/^(an toàn thực phẩm|chăm sóc sức kh(ỏe|oẻ)|danh mục ytcs|dân số|quản lý hsskcn|quản lý y tế|tiêm chủng)$/i, A],
         [/^danh mục$/i, /^(?!.*(dược|thuốc|vật tư|(^|\s)kho(\s|$)|nhà sản xuất|nhà cung cấp|nước sản xuất)).*|phân quyền/i]]
      : [[GROUP_OFF, A]];
    p.deny = [...off, ...(p.deny || [])];
  });
  const clean = s => String(s || '').normalize('NFC').replace(/\s+/g, ' ').trim();
  const groupOf = n => clean(n.getLevel() === 1 ? n.title : n.parent.title);
  const hit = (rules, n) => (rules || []).some(([g, t]) => g.test(groupOf(n)) && t.test(clean(n.title)));

  const presetCache = {};
  let permCache = null;
  async function loadAllPerms() {
    if (permCache) return permCache;
    const out = {};
    const list = activeRows.slice();
    for (let i = 0; i < list.length; i += 8) { // 8 yêu cầu song song mỗi lượt cho nhẹ máy chủ
      await Promise.all(list.slice(i, i + 8).map(async r => {
        try {
          const res = await fetch(`xemquyen_nguoidung?manv=${encodeURIComponent(r.MA_NHANVIEN)}&dvtt=${dvtt}`, { credentials: 'include', cache: 'no-store' });
          const a = JSON.parse(await res.text());
          if (Array.isArray(a)) out[r.MA_NHANVIEN] = a.map(x => String(x.MA_MENU_CUA_HETHONG));
        } catch (_) {}
      }));
    }
    permCache = out;
    return out;
  }
  async function presetOf(role) {
    if (presetCache[role.id]) return presetCache[role.id];
    const perms = await loadAllPerms();
    const users = activeRows.filter(r => role.re.test(String(r.TEN_CHUCDANH || '')) && (perms[r.MA_NHANVIEN] || []).length);
    const freq = {};
    users.forEach(u => new Set(perms[u.MA_NHANVIEN]).forEach(k => { freq[k] = (freq[k] || 0) + 1; }));
    const keys = Object.keys(freq).filter(k => freq[k] * 2 >= users.length);
    return (presetCache[role.id] = { keys, users: users.length });
  }

  let qbar = null;
  function setQ(msg, color) {
    const s = qbar && qbar.querySelector('.pq-qmsg');
    if (s) { s.textContent = msg; s.style.color = color || '#334155'; }
  }
  async function applyRole(role, btn) {
    let mt = null;
    try { mt = window.jQuery('#tree_menu').fancytree('getTree'); } catch (_) {}
    if (!mt) { setQ('Chưa tải xong cây menu.', '#b91c1c'); return; }
    qbar.querySelectorAll('button').forEach(b => { b.disabled = true; });
    setQ(permCache ? 'Đang chọn...' : 'Đang đọc quyền hiện có của các tài khoản (lần đầu, vài giây)...');
    try {
      const p = await presetOf(role);
      if (!p.users || !p.keys.length) { setQ(`Không có tài khoản active nào chức danh "${role.label}" để làm mẫu.`, '#b91c1c'); return; }
      try { mt.clearFilter(); } catch (_) {}
      const want = new Set(p.keys);
      const pol = POLICY[role.id] || {};
      let n = 0;
      const removed = [], added = [];
      mt.visit(node => { node.setSelected(false, { noEvents: true }); });
      let last = null;
      mt.visit(node => {
        if (node.hasChildren()) return;
        let on = want.has(String(node.key));
        if (on && hit(pol.deny, node)) { on = false; removed.push(groupOf(node) + ' › ' + clean(node.title)); }
        if (!on && hit(pol.keep, node) && !hit(pol.deny, node)) { on = true; added.push(groupOf(node) + ' › ' + clean(node.title)); }
        if (on) { node.setSelected(true, { noEvents: true }); n++; last = node; }
      });
      // Gọi 1 sự kiện select để HIS cập nhật biến "menu" (danh sách sẽ gửi khi bấm Cập nhật)
      if (last) { last.setSelected(false, { noEvents: true }); last.setSelected(true); }
      mt.visit(node => { if (node.getLevel() === 1) node.setExpanded(false); });
      qbar.querySelectorAll('button').forEach(b => { b.classList.toggle('pq-on', b === btn); });
      setQ(`Đã tích ${n} menu theo mẫu ${role.label} (học từ ${p.users} tài khoản đang dùng` +
        (removed.length ? `, bỏ ${removed.length} quyền vượt mức` : '') + (added.length ? `, thêm ${added.length} chức năng chuyên môn` : '') +
        `). Chọn người dùng bên trái, xem lại rồi bấm "Cập nhật".`, '#047857');
      const msg = qbar.querySelector('.pq-qmsg');
      if (msg) msg.title = (removed.length ? 'Đã bỏ (vượt quyền):\n- ' + removed.join('\n- ') : '') +
        (added.length ? (removed.length ? '\n\n' : '') + 'Đã thêm (chuyên môn cần có):\n- ' + added.join('\n- ') : '');
      if (removed.length || added.length) console.log('[BHYT phân quyền nhanh]', role.label, { removed, added });
    } catch (e) {
      setQ('Lỗi: ' + String(e.message || e), '#b91c1c');
    } finally {
      qbar.querySelectorAll('button').forEach(b => { b.disabled = false; });
    }
  }
  function addQuickBar() {
    const host = document.getElementById('tree_menu');
    if (!host || document.getElementById('bhyt-pq-quick')) return;
    qbar = document.createElement('div');
    qbar.id = 'bhyt-pq-quick';
    qbar.style.cssText = 'margin:4px 0;padding:5px 6px;font-size:12px;background:#eef4fb;border:1px solid #cddcee;border-radius:4px;color:#0a3f72';
    qbar.innerHTML = '<b>Phân quyền nhanh:</b> ' + ROLES.map(r =>
      `<button type="button" data-role="${r.id}" style="margin:2px 3px 2px 0;padding:2px 8px;font-size:12px;border:1px solid #9bb6d8;border-radius:4px;background:#fff;color:#0a3f72;cursor:pointer">${r.label}</button>`).join('') +
      '<div class="pq-qmsg" style="margin-top:3px;color:#64748b">Bấm 1 vị trí để tích sẵn bộ quyền thường dùng của vị trí đó (chưa lưu).</div>';
    const st = document.createElement('style');
    st.textContent = '#bhyt-pq-quick button.pq-on{background:#0d4f8b!important;color:#fff!important;border-color:#0d4f8b!important}#bhyt-pq-quick button:disabled{opacity:.6;cursor:wait}';
    qbar.appendChild(st);
    host.parentNode.insertBefore(qbar, host);
    qbar.addEventListener('click', e => {
      const b = e.target.closest('button[data-role]');
      if (!b) return;
      const role = ROLES.find(r => r.id === b.dataset.role);
      if (role) applyRole(role, b);
    });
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
    addQuickBar();
  })();
})();
