// Gắn biểu tượng cho các mục chính của thanh menu VNPT HIS (đi kèm his_menu.css).
// Chỉ thêm class + biến CSS lên thẻ <a> có sẵn, không đổi chữ, đường dẫn hay sự kiện của HIS.
(function () {
  if (window.top !== window || window.__bhytMenuIcons) return;
  window.__bhytMenuIcons = true;

  const P = {
    tiepnhan: '<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="M12 11v6M9 14h6"/>',
    khambenh: '<path d="M5 3H4v6a5 5 0 0 0 10 0V3h-1"/><path d="M9 14v1a6 6 0 0 0 12 0v-3"/><circle cx="21" cy="10" r="2"/>',
    duoc: '<path d="M10.5 20.5l-7-7a5 5 0 0 1 7-7l7 7a5 5 0 0 1-7 7z"/><path d="M8.5 8.5l7 7"/>',
    vienphi: '<rect x="2" y="6" width="20" height="14" rx="2"/><path d="M2 10h20M16 15h2M6 6V4h12v2"/>',
    cls: '<path d="M9 3h6M10 3v6L4.5 19a1.5 1.5 0 0 0 1.3 2h12.4a1.5 1.5 0 0 0 1.3-2L14 9V3M7 15h10"/>',
    baocao: '<path d="M3 3v18h18"/><path d="M8 17v-5M13 17V8M18 17V5"/>',
    hethong: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.9 4.9L7 7M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1L7 17M17 7l2.1-2.1"/>',
    danhmuc: '<path d="M8 6h13M8 12h13M8 18h13"/><circle cx="4" cy="6" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="18" r="1"/>',
    noitru: '<path d="M2 4v16M2 8h18a2 2 0 0 1 2 2v10M2 17h20M6 8v9"/>',
    bcnoitru: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 17v-3M12 17v-6M16 17V9"/>',
    tiemchung: '<path d="M18 2l4 4M17 7l3-3M19 9L8.7 19.3a2.4 2.4 0 0 1-3.4 0l-.6-.6a2.4 2.4 0 0 1 0-3.4L15 5M9 11l4 4M5 19l-3 3"/>',
    hsskcn: '<path d="M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M12 17s-3.5-2-3.5-4a1.75 1.75 0 0 1 3.5-.5 1.75 1.75 0 0 1 3.5.5c0 2-3.5 4-3.5 4z"/>',
    danso: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6 6 0 0 1 3.5 6"/>',
    chamsoc: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8z"/><path d="M3.5 12h5l1.5-3 3 6 1.5-3h5"/>',
    attp: '<path d="M3 2v7a3 3 0 0 0 6 0V2M6 2v20M21 15V2a5 5 0 0 0-5 5v6a2 2 0 0 0 2 2h3zm0 0v7"/>',
    bcytcs: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 18v-2M12 18v-5M16 18v-3"/>',
    qlyte: '<path d="M3 21h18M5 21V7l7-4 7 4v14M12 9v6M9 12h6"/>',
    kyso: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
    khac: '<circle cx="12" cy="12" r="4"/>'
  };
  // Thứ tự quan trọng: tên dài / cụ thể đứng trước
  const RULES = [
    [/^báo cáo nội trú/, 'bcnoitru'], [/^báo cáo ytcs/, 'bcytcs'], [/^báo cáo/, 'baocao'],
    [/^tiếp nhận/, 'tiepnhan'], [/^khám bệnh/, 'khambenh'], [/^dược/, 'duoc'], [/^viện phí/, 'vienphi'],
    [/^cận lâm sàng/, 'cls'], [/^hệ thống/, 'hethong'], [/^danh mục/, 'danhmuc'], [/^nội trú/, 'noitru'],
    [/^tiêm chủng/, 'tiemchung'], [/hsskcn|hồ sơ sức khỏe/, 'hsskcn'], [/^dân số/, 'danso'],
    [/^chăm sóc sức khỏe/, 'chamsoc'], [/an toàn thực phẩm/, 'attp'], [/^quản lý y tế/, 'qlyte'],
    [/ký số|bệnh án điện tử/, 'kyso']
  ];
  const url = k => `url("data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="black" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${P[k]}</svg>`)}")`;

  // ---------- Sắp xếp theo luồng nghiệp vụ ----------
  // Cấp 1 & cấp 2 (nhóm trong bảng menu con) xếp theo: chuyên môn (tiếp nhận → khám → nội trú → CLS → dược → viện phí → ký số)
  // → y tế dự phòng / YTCS → báo cáo → danh mục / quản trị. Cấp 3 (từng chức năng) giữ nguyên thứ tự HIS.
  // Chỉ di chuyển các thẻ <li> có sẵn (sự kiện bấm của HIS gắn trên từng <li> nên vẫn giữ nguyên).
  const RANK = [
    [/báo cáo|thống kê/, 13],
    [/tiếp nhận/, 0], [/khám/, 1], [/nội trú|điều trị|phẫu thuật|thủ thuật|giường/, 2],
    [/cận lâm sàng|xét nghiệm|chẩn đoán hình ảnh|cđha|cdha|thăm dò/, 3],
    [/dược|thuốc|vật tư|(^|\s)kho(\s|$)/, 4], [/viện phí|thu ngân|thanh toán|bảo hiểm|bhyt|giám định/, 5],
    [/ký số|bệnh án điện tử|emr|hồ sơ bệnh án/, 6],
    [/tiêm chủng/, 7], [/chăm sóc sức khỏe|sinh sản/, 8], [/hsskcn|hồ sơ sức khỏe/, 9], [/dân số/, 10],
    [/an toàn thực phẩm/, 11], [/ytcs|y tế cơ sở|trạm y tế/, 12],
    [/danh mục/, 14], [/quản lý y tế/, 15], [/hệ thống|quản trị|phân quyền|cấu hình|người dùng/, 16]
  ];
  const DEFAULT_RANK = 12.5;
  const norm = el => (el ? el.textContent : '').normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
  const rankOf = t => { const h = RANK.find(([re]) => re.test(t)); return h ? h[1] : DEFAULT_RANK; };
  const cluster = r => (r <= 6 ? 0 : r < 13 ? 1 : r === 13 ? 2 : 3);
  const titleOf = li => norm(li.querySelector(':scope > a'));

  function arrange() {
    const top = document.querySelector('.menu_mega > ul');
    if (!top || top.dataset.bhytSorted) return;
    top.dataset.bhytSorted = '1';
    const items = Array.from(top.children).filter(li => li.tagName === 'LI');
    const ranked = items.map((li, i) => ({ li, i, r: rankOf(titleOf(li)) }))
      .sort((a, b) => a.r - b.r || a.i - b.i);
    let prev = null;
    ranked.forEach(x => {
      top.appendChild(x.li);
      x.li.classList.toggle('bhyt-sep', prev !== null && cluster(x.r) !== prev);
      prev = cluster(x.r);
    });
    // Cấp 2: nhóm trùng chủ đề với mục cấp 1 đứng đầu, còn lại theo luồng nghiệp vụ
    ranked.forEach(x => {
      const sub = x.li.querySelector(':scope > ul');
      if (!sub) return;
      const groups = Array.from(sub.children).filter(li => li.tagName === 'LI');
      if (groups.length < 2) return;
      const parentT = titleOf(x.li);
      const sameTopic = RANK.filter(([, r]) => r === x.r).map(([re]) => re);
      const list = groups.map((li, i) => {
        const raw = titleOf(li);
        const m = raw.match(/^(\d+)\s*[.)]\s*/); // HIS tự đánh số nhóm: "1. Báo cáo dược" → giữ đúng số thứ tự
        const t = m ? raw.slice(m[0].length) : raw;
        const r = rankOf(t);
        // nhóm báo cáo luôn xuống cuối (trừ khi đang ở menu Báo cáo)
        const k = t === parentT ? -2 : (r !== 13 || x.r === 13) && sameTopic.some(re => re.test(t)) ? -1 : r;
        return { li, i, k, num: m ? +m[1] : null };
      });
      // Các nhóm có số thứ tự đi liền thành 1 khối, xếp theo số
      const numbered = list.filter(g => g.num !== null);
      if (numbered.length >= 2) {
        const kMin = Math.min(...numbered.map(g => g.k));
        numbered.forEach(g => { g.k = kMin; });
      }
      const numKey = g => (g.num === null ? -1 : g.num); // cùng mức: nhóm không số trước, rồi 1, 2, 3...
      list.sort((a, b) => a.k - b.k || numKey(a) - numKey(b) || a.i - b.i)
        .forEach(g => sub.appendChild(g.li));
    });
  }

  function tag() {
    const items = document.querySelectorAll('.menu_mega > ul > li > a');
    if (!items.length) return false;
    try { arrange(); } catch (_) {}
    items.forEach(a => {
      if (a.classList.contains('bhyt-ic')) return;
      const t = a.textContent.normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
      const hit = RULES.find(([re]) => re.test(t));
      a.style.setProperty('--bhyt-ic', url(hit ? hit[1] : 'khac'));
      a.classList.add('bhyt-ic');
    });
    return true;
  }
  // Đợi trang tải xong HTML (menu đủ mục) rồi mới sắp xếp
  const start = () => {
    if (tag()) return;
    let n = 0;
    const iv = setInterval(() => { if (tag() || ++n > 20) clearInterval(iv); }, 500);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
