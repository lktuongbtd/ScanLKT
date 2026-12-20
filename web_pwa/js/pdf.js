// Bộ ghi PDF tối giản: mỗi trang là một ảnh JPEG (DCTDecode). Không phụ thuộc thư viện.

export const PAGE_SIZES = {
  a4: { label: 'A4', w: 595.28, h: 841.89 },
  letter: { label: 'Letter', w: 612, h: 792 },
  fit: { label: 'Theo ảnh', w: 0, h: 0 },
};

const enc = new TextEncoder();

function utf16Hex(s) {
  let hex = 'FEFF';
  for (const ch of s) {
    const cp = ch.codePointAt(0);
    const units = cp > 0xffff
      ? [0xd800 + ((cp - 0x10000) >> 10), 0xdc00 + ((cp - 0x10000) & 0x3ff)]
      : [cp];
    for (const u of units) hex += u.toString(16).toUpperCase().padStart(4, '0');
  }
  return `<${hex}>`;
}

const num = (v) => (Math.round(v * 100) / 100).toString();

const MM = 72 / 25.4;
/** Kích thước thẻ chuẩn ID-1 (CCCD, thẻ ngân hàng, bằng lái): 85,6 × 54 mm */
export const CARD_MM = { w: 85.6, h: 53.98 };

/**
 * Bố cục "mỗi ảnh một trang".
 * pages: [{ jpeg: Uint8Array, width, height }] (kích thước điểm ảnh)
 */
export function pageSheets(pages, pageSize = 'a4') {
  return pages.map((pg) => {
    const landscape = pg.width > pg.height;
    let pw, ph;
    const size = PAGE_SIZES[pageSize] || PAGE_SIZES.a4;
    if (!size.w) {
      const s = 595.28 / Math.min(pg.width, pg.height);
      pw = pg.width * s; ph = pg.height * s;
    } else {
      pw = landscape ? size.h : size.w; ph = landscape ? size.w : size.h;
    }
    const s = Math.min(pw / pg.width, ph / pg.height);
    const iw = pg.width * s, ih = pg.height * s;
    return { w: pw, h: ph, items: [{ img: pg, x: (pw - iw) / 2, y: (ph - ih) / 2, w: iw, h: ih }] };
  });
}

/**
 * Bố cục thẻ: mặt trước và mặt sau nằm ngang nhau trên cùng một hàng,
 * đúng kích thước thật (85,6 × 54 mm), tối đa 4 thẻ (4 hàng) mỗi tờ A4 dọc.
 * images: [trước1, sau1, trước2, sau2, ...]
 */
export function cardSheets(images, { pageSize = 'a4', gapMm = 10, topMm = 20, rowGapMm = 12, cardMm = CARD_MM } = {}) {
  const size = PAGE_SIZES[pageSize] && PAGE_SIZES[pageSize].w ? PAGE_SIZES[pageSize] : PAGE_SIZES.a4;
  const pw = size.w, ph = size.h;
  const cw = cardMm.w * MM, ch = cardMm.h * MM, gap = gapMm * MM;
  const rowsPerPage = Math.max(1, Math.floor((ph - 2 * topMm * MM + rowGapMm * MM) / (ch + rowGapMm * MM)));
  const sheets = [];
  for (let i = 0; i < images.length; i += 2) {
    const row = (i / 2) % rowsPerPage;
    if (row === 0) sheets.push({ w: pw, h: ph, items: [] });
    const sheet = sheets[sheets.length - 1];
    const pair = images.slice(i, i + 2);
    const total = pair.length * cw + (pair.length - 1) * gap;
    const yTop = topMm * MM + row * (ch + rowGapMm * MM);
    pair.forEach((img, k) => {
      // giữ đúng tỉ lệ ảnh trong ô thẻ
      const s = Math.min(cw / img.width, ch / img.height);
      const iw = img.width * s, ih = img.height * s;
      const x = (pw - total) / 2 + k * (cw + gap) + (cw - iw) / 2;
      const y = ph - (yTop + (ch - ih) / 2) - ih; // PDF tính từ dưới lên
      sheet.items.push({ img, x, y, w: iw, h: ih });
    });
  }
  return sheets;
}

/** Tương thích cũ: mỗi ảnh một trang. */
export function buildPdf(pages, { pageSize = 'a4', title = 'Tài liệu' } = {}) {
  return buildPdfSheets(pageSheets(pages, pageSize), { title });
}

/**
 * sheets: [{ w, h (điểm PDF), items: [{ img: {jpeg,width,height}, x, y, w, h }] }]
 * Trả về Uint8Array nội dung tệp PDF.
 */
export function buildPdfSheets(sheets, { title = 'Tài liệu' } = {}) {
  const chunks = [];
  let length = 0;
  const offsets = [];
  const push = (data) => {
    const b = typeof data === 'string' ? enc.encode(data) : data;
    chunks.push(b); length += b.length;
  };
  const obj = (id, body) => { offsets[id] = length; push(`${id} 0 obj\n`); body(); push('\nendobj\n'); };

  push('%PDF-1.4\n');
  push(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

  // id: 1 catalog, 2 pages, 3 info; mỗi tờ: page + content; rồi các ảnh
  let next = 4;
  const sheetIds = sheets.map(() => { const id = next; next += 2; return id; });
  const imgIds = new Map();
  for (const sh of sheets) for (const it of sh.items) if (!imgIds.has(it.img)) imgIds.set(it.img, next++);

  obj(1, () => push('<< /Type /Catalog /Pages 2 0 R >>'));
  obj(2, () => push(`<< /Type /Pages /Count ${sheets.length} /Kids [${sheetIds.map((id) => `${id} 0 R`).join(' ')}] >>`));
  const d = new Date();
  const p2 = (x) => String(x).padStart(2, '0');
  const date = `D:${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}`;
  obj(3, () => push(`<< /Title ${utf16Hex(title)} /Producer ${utf16Hex('Scan Văn Phòng (web)')} /CreationDate (${date}) >>`));

  sheets.forEach((sh, si) => {
    const id = sheetIds[si];
    const names = sh.items.map((it) => `Im${imgIds.get(it.img)}`);
    const content = sh.items.map((it, k) =>
      `q ${num(it.w)} 0 0 ${num(it.h)} ${num(it.x)} ${num(it.y)} cm /${names[k]} Do Q`).join('\n');
    const xobj = [...new Set(names)].map((n) => `/${n} ${n.slice(2)} 0 R`).join(' ');
    obj(id, () => push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(sh.w)} ${num(sh.h)}] ` +
      `/Resources << /XObject << ${xobj} >> >> /Contents ${id + 1} 0 R >>`));
    obj(id + 1, () => push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`));
  });
  for (const [img, id] of imgIds) {
    obj(id, () => {
      push(`<< /Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} ` +
        `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${img.jpeg.length} >>\nstream\n`);
      push(img.jpeg);
      push('\nendstream');
    });
  }

  const total = next;
  const xref = length;
  let x = `xref\n0 ${total}\n0000000000 65535 f \n`;
  for (let id = 1; id < total; id++) x += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  push(x);
  push(`trailer\n<< /Size ${total} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);

  const out = new Uint8Array(length);
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}
