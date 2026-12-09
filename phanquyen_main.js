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
  // Nhận diện vị trí (xét theo thứ tự): kp = khoa/phòng của tài khoản, cv = chức vụ, re = chức danh,
  // khoa = điều kiện khoa đi kèm chức danh. Thứ tự nút trên thanh = thứ tự hiển thị (order).
  const ROLES = [
    { id: 'CNTT', label: 'Công nghệ thông tin', kp: /công nghệ thông tin/i, re: /(^|\s)it(\s|$)|cntt/i },
    { id: 'BGD', label: 'Ban giám đốc', kp: /ban giám đốc/i, cv: /giám đốc/i },
    { id: 'KHNV', label: 'Kế hoạch - Nghiệp vụ', kp: /kế hoạch/i },
    { id: 'KT', label: 'Kế toán', kp: /tài chính|kế toán/i, re: /kế toán/i },
    { id: 'DUOC', label: 'Dược', kp: /^khoa dược/i, re: /dược/i },
    { id: 'KSNK', label: 'KSNK - Dinh dưỡng', kp: /kiểm soát nhiễm khuẩn/i },
    { id: 'DDT', label: 'Điều dưỡng trưởng', cv: /đdt|điều dưỡng trưởng/i },
    { id: 'XN', label: 'Xét nghiệm', re: /xét nghiệm/i },
    { id: 'CDHA', label: 'Chẩn đoán hình ảnh', re: /x.?quang|chẩn đoán hình ảnh|cđha/i },
    { id: 'VLTL', label: 'VLTL - PHCN', re: /vltl|vật lý trị liệu|phục hồi chức năng/i },
    { id: 'DDPK', label: 'Điều dưỡng PK', re: /điều dưỡng|cđđd|hộ sinh/i, khoa: /khám bệnh/i },
    { id: 'DD', label: 'Điều dưỡng', re: /điều dưỡng|cđđd|hộ sinh/i },
    { id: 'BS', label: 'Bác sĩ', re: /bác sĩ|y sĩ/i }
  ];
  const ORDER = ['BS', 'DDT', 'DD', 'DDPK', 'XN', 'CDHA', 'VLTL', 'DUOC', 'KT', 'KHNV', 'KSNK', 'BGD', 'CNTT'];
  // Khoa của từng tài khoản: lấy từ nhóm cha trên cây người dùng của HIS
  let khoaMap = null;
  function khoaOf(manv) {
    if (!khoaMap) {
      khoaMap = {};
      const t = getTree();
      if (t) t.visit(n => { if (n.getLevel() === 2 && n.parent) khoaMap[String(n.key)] = String(n.parent.title || ''); });
    }
    return khoaMap[String(manv)] || '';
  }
  // Mỗi tài khoản thuộc đúng 1 vị trí (xét theo thứ tự ROLES): chức vụ ĐDT trước, rồi chức danh (+ khoa nếu có)
  function roleOfRow(r) {
    const cv = String(r.TEN_CHUCVU || ''), cd = String(r.TEN_CHUCDANH || '');
    const kp = khoaOf(r.MA_NHANVIEN);
    const x = ROLES.find(o => (o.kp && o.kp.test(kp)) || (o.cv && o.cv.test(cv)) || (o.re && o.re.test(cd) && (!o.khoa || o.khoa.test(kp))));
    return x ? x.id : null;
  }

  // ---------- Mẫu tự rà soát (người dùng tự lưu) ----------
  // Lưu trong localStorage của trình duyệt này; có Xuất / Nhập file để dùng trên máy khác.
  const SAVE_KEY = 'bhyt_pq_presets';
  const loadSaved = () => { try { return JSON.parse(localStorage.getItem(SAVE_KEY) || '{}') || {}; } catch (_) { return {}; } };
  const storeSaved = o => localStorage.setItem(SAVE_KEY, JSON.stringify(o));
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
  // Quyền cơ bản ai cũng cần
  const CO_BAN = [
    [/^hệ thống$/i, /^đổi mật khẩu$|^thiết lập phòng$/i],
    [/ký số/i, /^đăng nhập smartca$|^danh sách phiếu ký số smartca$|^cấu hình ký số$/i]
  ];
  const BAO_CAO_ALL = [[/^báo cáo$/i, A], [/^báo cáo nội trú$/i, A]];
  // Mỗi vị trí: deny = bỏ khỏi mẫu; keep = luôn tích (thắng deny); only = KHÔNG dùng mẫu học được, chỉ tích keep
  const POLICY = {
    // Bác sĩ: nhiều chức năng nhất - toàn bộ chuyên môn lâm sàng + CLS + báo cáo; không quản trị / thu tiền / kho dược
    BS: {
      deny: [...ADMIN_ONLY, ...THU_TIEN, ...KHO_DUOC],
      keep: [...CO_BAN, ...BAO_CAO_ALL,
        [/^tiếp nhận$/i, A], [/^khám bệnh$/i, A], [/^nội trú$/i, A], [/^cận lâm sàng$/i, A],
        [/ký số/i, /^hồ sơ bệnh án điện tử$|^đồng bộ bệnh án/i],
        [/^viện phí$/i, /^kiểm tra bảng kê|^bảng kê chi phí/i],
        [/^dược$/i, /^xem tồn kho|^tồn kho|^thẻ kho/i]]
    },
    // Điều dưỡng trưởng: kiểm soát toàn khoa - toàn bộ nội trú (bệnh án, y lệnh, dự trù/hoàn trả, suất ăn, bảng kê) + báo cáo nội trú
    DDT: {
      deny: [...ADMIN_ONLY, ...THU_TIEN, [/^dược$/i, /^xuất|^nhập|^duyệt|^chuyển kho|^trả thuốc|^nghiệp vụ dược|^dự trù dược từ/i]],
      keep: [...CO_BAN, [/^báo cáo nội trú$/i, A], [/^nội trú$/i, A],
        [/^tiếp nhận$/i, /^tiếp nhận cấp cứu$/i],
        [/ký số/i, /^hồ sơ bệnh án điện tử$|^đồng bộ bệnh án/i],
        [/^dược$/i, /^nhận dược \(khoa phòng dự trù\)$|^xem tồn kho/i]]
    },
    // Điều dưỡng: chỉ làm phiếu chăm sóc (lập trong màn Khám bệnh nội trú) + ký số
    DD: {
      only: true,
      keep: [...CO_BAN, [/^nội trú$/i, /^khám bệnh nội trú$/i]]
    },
    // Điều dưỡng phòng khám: tiếp đón, đo sinh hiệu, khám sức khỏe ngoại trú
    DDPK: {
      only: true,
      keep: [...CO_BAN,
        [/^tiếp nhận$/i, /^tiếp nhận (ngoại trú|cấp cứu)$/i],
        [/^khám bệnh$/i, /^khám bệnh (ngoại trú|cấp cứu)$|^khám sức khỏe$/i]]
    },
    // Xét nghiệm: thực hiện / trả kết quả xét nghiệm, sổ và báo cáo xét nghiệm
    XN: {
      only: true,
      keep: [...CO_BAN, [/^cận lâm sàng$/i, /^xét nghiệm$|^sổ xn|^sổ xét nghiệm|xét nghiệm/i]]
    },
    // Chẩn đoán hình ảnh: X-quang, siêu âm, nội soi, điện tim - thực hiện, mẫu kết quả, sổ, báo cáo
    CDHA: {
      only: true,
      keep: [...CO_BAN, [/^cận lâm sàng$/i, /cdha|chẩn đoán hình ảnh|chuẩn đoán|siêu âm|x.?quang|nội soi|điện tim/i]]
    },
    // VLTL - PHCN: thực hiện thủ thuật VLTL, sổ / báo cáo thủ thuật
    VLTL: {
      only: true,
      keep: [...CO_BAN, [/^cận lâm sàng$/i, /thủ thuật|vltl/i]]
    },
    // Dược: kho dược + danh mục dược; không quản trị, không nhập liệu chuyên môn, không thu tiền
    DUOC: { deny: [...ADMIN_ONLY, ...CHUYEN_MON, ...THU_TIEN], keep: CO_BAN },
    // Kế toán: thu tiền, viện phí, chốt số liệu, báo cáo; không chuyên môn, không thao tác kho
    KT: {
      deny: [...ADMIN_ONLY, ...CHUYEN_MON, ...KHO_DUOC],
      keep: [...CO_BAN, [/^viện phí$/i, A]]
    },
    // Kế hoạch - Nghiệp vụ: giám sát hồ sơ bệnh án, bảng kê, báo cáo; không nhập liệu, không thu tiền, không kho
    KHNV: {
      deny: [...ADMIN_ONLY, ...THU_TIEN, ...KHO_DUOC, ...CHUYEN_MON],
      keep: [...CO_BAN, ...BAO_CAO_ALL,
        [/^nội trú$/i, /^hồ sơ bệnh án$|^kiểm tra bảng kê nội trú$/i],
        [/^viện phí$/i, /^kiểm tra bảng kê/i],
        [/ký số/i, /^hồ sơ bệnh án điện tử$/i]]
    },
    // KSNK - Dinh dưỡng: suất ăn, thống kê bệnh nhiễm; không nhập liệu chuyên môn
    KSNK: {
      only: true,
      keep: [...CO_BAN,
        [/^nội trú$/i, /^quản lý suất ăn$/i],
        [/^khám bệnh$/i, /^thống kê bệnh/i]]
    },
    // Ban giám đốc: xem / giám sát - báo cáo, hồ sơ bệnh án; không nhập liệu, không thu tiền, không kho
    BGD: {
      deny: [...ADMIN_ONLY, ...THU_TIEN, ...KHO_DUOC, ...CHUYEN_MON],
      keep: [...CO_BAN, ...BAO_CAO_ALL,
        [/^nội trú$/i, /^hồ sơ bệnh án$/i],
        [/ký số/i, /^hồ sơ bệnh án điện tử$/i],
        [/^viện phí$/i, /^báo cáo|^xem/i],
        [/^cận lâm sàng$/i, /^báo cáo/i]]
    },
    // CNTT: quản trị hệ thống; không thu tiền, không ký số thay người dùng
    CNTT: { deny: [...THU_TIEN, [/ký số/i, /^đăng nhập smartca|^danh sách phiếu ký số/i]] }
  };
  // Nhóm menu cấp 1 không dùng: luôn bỏ chọn ở mọi vị trí (kể cả keep)
  const GROUP_OFF = /^(an toàn thực phẩm|chăm sóc sức kh(ỏe|oẻ)|danh mục|danh mục ytcs|dân số|quản lý hsskcn|quản lý y tế|tiêm chủng)$/i;
  Object.entries(POLICY).forEach(([id, p]) => {
    // Vị trí Dược: vẫn được danh mục liên quan dược (thuốc, vật tư, bài thuốc, kho, nhà SX/cung cấp)
    p.off = id === 'DUOC'
      ? [[/^(an toàn thực phẩm|chăm sóc sức kh(ỏe|oẻ)|danh mục ytcs|dân số|quản lý hsskcn|quản lý y tế|tiêm chủng)$/i, A],
         [/^danh mục$/i, /^(?!.*(dược|thuốc|vật tư|(^|\s)kho(\s|$)|nhà sản xuất|nhà cung cấp|nước sản xuất)).*|phân quyền/i]]
      : [[GROUP_OFF, A]];
  });
  // Quyết định 1 menu lá: off > keep > deny > mẫu học được
  function decide(pol, node, learned) {
    if (hit(pol.off, node)) return { on: false, why: learned ? 'deny' : '' };
    if (hit(pol.keep, node)) return { on: true, why: learned ? '' : 'add' };
    if (pol.only) return { on: false, why: learned ? 'deny' : '' };
    if (hit(pol.deny, node)) return { on: false, why: learned ? 'deny' : '' };
    return { on: learned, why: '' };
  }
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
    const users = activeRows.filter(r => roleOfRow(r) === role.id && (perms[r.MA_NHANVIEN] || []).length);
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
  let curRole = null;
  const menuTree = () => { try { return window.jQuery('#tree_menu').fancytree('getTree'); } catch (_) { return null; } };
  // Tích đúng tập lá "on(node)" trên cây menu rồi phát 1 sự kiện select cho HIS cập nhật biến "menu"
  function tickTree(mt, on) {
    try { mt.clearFilter(); } catch (_) {}
    mt.visit(node => { node.setSelected(false, { noEvents: true }); });
    let n = 0, last = null;
    mt.visit(node => {
      if (node.hasChildren()) return;
      if (on(node)) { node.setSelected(true, { noEvents: true }); n++; last = node; }
    });
    if (last) { last.setSelected(false, { noEvents: true }); last.setSelected(true); }
    mt.visit(node => { if (node.getLevel() === 1) node.setExpanded(false); });
    return n;
  }
  const fmtTime = t => { try { return new Date(t).toLocaleString('vi-VN'); } catch (_) { return ''; } };

  async function applyRole(role, btn, forceAuto) {
    const mt = menuTree();
    if (!mt) { setQ('Chưa tải xong cây menu.', '#b91c1c'); return; }
    curRole = role;
    qbar.querySelectorAll('button').forEach(b => { b.disabled = true; });
    const msg = qbar.querySelector('.pq-qmsg');
    if (msg) msg.title = '';
    try {
      const saved = loadSaved()[role.id];
      if (saved && Array.isArray(saved.keys) && !forceAuto) {
        const want = new Set(saved.keys.map(String));
        const n = tickTree(mt, node => want.has(String(node.key)));
        const viol = [];
        mt.visit(node => { if (!node.hasChildren() && want.has(String(node.key)) && !decide(POLICY[role.id] || {}, node, true).on) viol.push(groupOf(node) + ' › ' + clean(node.title)); });
        setQ(`Đã tích ${n} menu theo MẪU BẠN ĐÃ LƯU cho ${role.label} (lưu lúc ${fmtTime(saved.at)})` +
          (viol.length ? `; lưu ý: ${viol.length} quyền nằm ngoài luật an toàn thông tin (rê chuột để xem)` : '') +
          '. Chọn người dùng bên trái, xem lại rồi bấm "Cập nhật".', viol.length ? '#b45309' : '#047857');
        if (msg && viol.length) msg.title = 'Ngoài luật an toàn thông tin (bạn đã chủ động giữ):\n- ' + viol.join('\n- ');
      } else {
        const pol = POLICY[role.id] || {};
        setQ(permCache ? 'Đang chọn...' : 'Đang đọc quyền hiện có của các tài khoản (lần đầu, vài giây)...');
        const p = await presetOf(role);
        if (!pol.only && (!p.users || !p.keys.length) && !(pol.keep || []).length) { setQ(`Không có tài khoản active nào thuộc vị trí "${role.label}" để làm mẫu. Bạn tự tích quyền rồi bấm "Lưu làm mẫu".`, '#b91c1c'); tickTree(mt, () => false); return; }
        const want = new Set(p.keys);
        const removed = [], added = [];
        const n = tickTree(mt, node => {
          const d = decide(pol, node, want.has(String(node.key)));
          if (d.why === 'deny') removed.push(groupOf(node) + ' › ' + clean(node.title));
          else if (d.why === 'add') added.push(groupOf(node) + ' › ' + clean(node.title));
          return d.on;
        });
        setQ(`Đã tích ${n} menu theo mẫu tự động ${role.label} (` + (pol.only ? `chỉ các chức năng được phép của vị trí; ${p.users} tài khoản đang dùng` : `học từ ${p.users} tài khoản đang dùng`) +
          (removed.length ? `, bỏ ${removed.length} quyền vượt mức` : '') + (added.length ? `, thêm ${added.length} chức năng chuyên môn` : '') +
          '). Rà soát, chỉnh tích rồi bấm "Lưu làm mẫu" để dùng lần sau; bấm "Cập nhật" để cấp cho người dùng đã chọn.', '#047857');
        if (msg) msg.title = (removed.length ? 'Đã bỏ (vượt quyền):\n- ' + removed.join('\n- ') : '') +
          (added.length ? (removed.length ? '\n\n' : '') + 'Đã thêm (chuyên môn cần có):\n- ' + added.join('\n- ') : '');
      }
      qbar.querySelectorAll('button[data-role]').forEach(b => { b.classList.toggle('pq-on', b === btn); });
    } catch (e) {
      setQ('Lỗi: ' + String(e.message || e), '#b91c1c');
    } finally {
      qbar.querySelectorAll('button').forEach(b => { b.disabled = false; });
      refreshTools();
    }
  }

  // Tài khoản không active: thu gọn quyền - chỉ còn Hệ thống › Thông tin nhân viên.
  // Hiện cả tài khoản không active trên cây trái, chọn hết các tài khoản đó; người dùng xem lại rồi bấm "Cập nhật".
  async function applyInactive(btn) {
    const mt = menuTree();
    const ut = getTree();
    if (!mt || !ut || !activeSet) { setQ('Chưa tải xong cây người dùng / menu.', '#b91c1c'); return; }
    qbar.querySelectorAll('button').forEach(b => { b.disabled = true; });
    try {
      curRole = null;
      if (!showAll()) {
        setQ('Đang hiện cả tài khoản không active...');
        localStorage.setItem(KEY, '1');
        await ut.reload();
        setBar(barHtml(0));
        khoaMap = null;
      }
      const t2 = getTree();
      try { t2.clearFilter(); } catch (_) {}
      t2.visit(n => { n.setSelected(false, { noEvents: true }); });
      let nu = 0, lastU = null;
      t2.visit(n => {
        if (n.hasChildren() || n.getLevel() < 2) return;
        if (!activeSet.has(String(n.key))) { n.setSelected(true, { noEvents: true }); nu++; lastU = n; }
      });
      // 1 sự kiện select để HIS cập nhật biến "nguoidung"
      if (lastU) { lastU.setSelected(false, { noEvents: true }); lastU.setSelected(true); }
      t2.visit(n => { if (n.getLevel() === 1) n.setExpanded(false); });
      const n = tickTree(mt, node => groupOf(node).toLowerCase() === 'hệ thống' && /^thông tin nhân viên$/i.test(clean(node.title)));
      qbar.querySelectorAll('button[data-role]').forEach(b => { b.classList.remove('pq-on'); });
      btn.classList.add('pq-on');
      if (!n) setQ('Không tìm thấy menu Hệ thống › Thông tin nhân viên trên cây.', '#b91c1c');
      else setQ(`Đã chọn ${nu} tài khoản không active (bên trái) và chỉ tích Hệ thống › Thông tin nhân viên. Xem lại rồi bấm "Cập nhật". Nên thử trước với 1 tài khoản và bấm "Xem quyền" để chắc HIS đã thay hết quyền cũ.`, '#b45309');
    } catch (e) {
      setQ('Lỗi: ' + String(e.message || e), '#b91c1c');
    } finally {
      qbar.querySelectorAll('button').forEach(b => { b.disabled = false; });
      refreshTools();
    }
  }

  function saveCurrent() {
    const mt = menuTree();
    if (!mt || !curRole) { setQ('Bấm chọn 1 vị trí trước, rồi rà soát cây menu và bấm Lưu.', '#b91c1c'); return; }
    const keys = [];
    mt.visit(node => { if (!node.hasChildren() && node.isSelected()) keys.push(String(node.key)); });
    if (!keys.length) { setQ('Cây menu chưa tích quyền nào - không lưu.', '#b91c1c'); return; }
    const all = loadSaved();
    // HIS ghi đè Date.now -> lấy giờ từ performance
    all[curRole.id] = { keys, at: new Date(performance.timeOrigin + performance.now()).toISOString(), n: keys.length };
    storeSaved(all);
    setQ(`Đã lưu ${keys.length} quyền làm mẫu riêng cho ${curRole.label}. Lần sau bấm ${curRole.label} sẽ tích đúng bộ quyền này.`, '#047857');
    refreshTools();
  }
  function resetCurrent() {
    if (!curRole) return;
    const all = loadSaved();
    delete all[curRole.id];
    storeSaved(all);
    const btn = qbar.querySelector(`button[data-role="${curRole.id}"]`);
    applyRole(curRole, btn, true);
  }
  function exportSaved() {
    const all = loadSaved();
    if (!Object.keys(all).length) { setQ('Chưa có mẫu nào được lưu để xuất.', '#b91c1c'); return; }
    const blob = new Blob([JSON.stringify({ type: 'bhyt-phanquyen-mau', dvtt, presets: all }, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'mau_phanquyen_' + dvtt + '.json';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  function importSaved(file) {
    const rd = new FileReader();
    rd.onload = () => {
      try {
        const j = JSON.parse(rd.result);
        const pre = j && j.presets;
        if (!pre || typeof pre !== 'object') throw new Error('File không đúng định dạng mẫu phân quyền');
        const all = loadSaved();
        let c = 0;
        ROLES.forEach(r => { if (pre[r.id] && Array.isArray(pre[r.id].keys)) { all[r.id] = { keys: pre[r.id].keys.map(String), at: pre[r.id].at || '', n: pre[r.id].keys.length }; c++; } });
        storeSaved(all);
        setQ(`Đã nhập ${c} mẫu từ file.`, '#047857');
        refreshTools();
      } catch (e) { setQ('Nhập mẫu lỗi: ' + String(e.message || e), '#b91c1c'); }
    };
    rd.readAsText(file);
  }
  // Cập nhật dấu ★ trên nút vị trí đã có mẫu riêng + trạng thái các nút công cụ
  function refreshTools() {
    if (!qbar) return;
    const all = loadSaved();
    qbar.querySelectorAll('button[data-role]').forEach(b => {
      const r = ROLES.find(x => x.id === b.dataset.role);
      b.textContent = (all[r.id] ? '★ ' : '') + r.label;
      b.title = all[r.id] ? `Đang dùng mẫu bạn đã lưu (${all[r.id].n || all[r.id].keys.length} quyền)` : 'Mẫu tự động (học từ tài khoản đang dùng + luật an toàn thông tin)';
    });
    const sv = qbar.querySelector('.pq-save'), rs = qbar.querySelector('.pq-reset');
    if (sv) { sv.disabled = !curRole; sv.textContent = curRole ? `💾 Lưu làm mẫu "${curRole.label}"` : '💾 Lưu làm mẫu'; }
    if (rs) rs.style.display = curRole && all[curRole.id] ? '' : 'none';
  }

  function addQuickBar() {
    const host = document.getElementById('tree_menu');
    if (!host || document.getElementById('bhyt-pq-quick')) return;
    qbar = document.createElement('div');
    qbar.id = 'bhyt-pq-quick';
    qbar.style.cssText = 'margin:4px 0;padding:5px 6px;font-size:12px;background:#eef4fb;border:1px solid #cddcee;border-radius:4px;color:#0a3f72';
    const bs = 'margin:2px 3px 2px 0;padding:2px 8px;font-size:12px;border:1px solid #9bb6d8;border-radius:4px;background:#fff;color:#0a3f72;cursor:pointer';
    qbar.innerHTML = '<b>Phân quyền nhanh</b> <small class="bhyt-ver-tag" style="opacity:.7">v' + String(document.documentElement.dataset.bhytVer || '?').replace(/[^\d.?]/g, '') + '</small><b>:</b> ' + ORDER.map(id => ROLES.find(r => r.id === id)).map(r =>
      `<button type="button" data-role="${r.id}" style="${bs}">${r.label}</button>`).join('') +
      `<button type="button" class="pq-inactive" style="${bs};border-color:#b91c1c;color:#b91c1c" title="Chọn hết tài khoản không active bên trái, chỉ tích Hệ thống › Thông tin nhân viên">⛔ Tài khoản không active</button>` +
      `<div style="margin-top:3px"><button type="button" class="pq-save" style="${bs}">💾 Lưu làm mẫu</button>` +
      `<button type="button" class="pq-reset" style="${bs};display:none">↺ Bỏ mẫu đã lưu (về tự động)</button>` +
      `<button type="button" class="pq-export" style="${bs}">Xuất mẫu</button>` +
      `<button type="button" class="pq-import" style="${bs}">Nhập mẫu</button>` +
      '<input type="file" class="pq-file" accept=".json,application/json" style="display:none"></div>' +
      '<div class="pq-qmsg" style="margin-top:3px;color:#64748b">Bấm 1 vị trí để tích sẵn bộ quyền (chưa lưu lên HIS). Tự rà soát rồi bấm "Lưu làm mẫu" để lần sau dùng đúng bộ quyền của bạn.</div>';
    const st = document.createElement('style');
    st.textContent = '#bhyt-pq-quick button.pq-on{background:#0d4f8b!important;color:#fff!important;border-color:#0d4f8b!important}#bhyt-pq-quick button:disabled{opacity:.6;cursor:default}#bhyt-pq-quick .pq-save:not(:disabled){border-color:#047857!important;color:#047857!important;font-weight:600}';
    qbar.appendChild(st);
    host.parentNode.insertBefore(qbar, host);
    qbar.addEventListener('click', e => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.role) { const role = ROLES.find(r => r.id === b.dataset.role); if (role) applyRole(role, b); return; }
      if (b.classList.contains('pq-inactive')) { applyInactive(b); return; }
      if (b.classList.contains('pq-save')) saveCurrent();
      else if (b.classList.contains('pq-reset')) resetCurrent();
      else if (b.classList.contains('pq-export')) exportSaved();
      else if (b.classList.contains('pq-import')) qbar.querySelector('.pq-file').click();
    });
    qbar.querySelector('.pq-file').addEventListener('change', e => {
      const f = e.target.files && e.target.files[0];
      if (f) importSaved(f);
      e.target.value = '';
    });
    refreshTools();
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
