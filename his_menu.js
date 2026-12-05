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

  function tag() {
    const items = document.querySelectorAll('.menu_mega > ul > li > a');
    if (!items.length) return false;
    items.forEach(a => {
      if (a.classList.contains('bhyt-ic')) return;
      const t = a.textContent.normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
      const hit = RULES.find(([re]) => re.test(t));
      a.style.setProperty('--bhyt-ic', url(hit ? hit[1] : 'khac'));
      a.classList.add('bhyt-ic');
    });
    return true;
  }
  if (!tag()) {
    let n = 0;
    const iv = setInterval(() => { if (tag() || ++n > 20) clearInterval(iv); }, 500);
  }
})();
