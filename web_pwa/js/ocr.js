// Nhận dạng chữ tiếng Việt ngay trên máy (tesseract.js, tải lần đầu ~5 MB rồi lưu lại để dùng offline).
let workerP = null;

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src; s.onload = resolve; s.onerror = () => reject(new Error('Không tải được ' + src));
    document.head.appendChild(s);
  });
}

const abs = (p) => new URL(p, location.href).href;

export async function getOcr(onProgress) {
  if (!workerP) {
    workerP = (async () => {
      if (!self.Tesseract) await loadScript(abs('vendor/tesseract.min.js'));
      const w = await self.Tesseract.createWorker('vie', 1, {
        workerPath: abs('vendor/worker.min.js'),
        corePath: abs('vendor/core/'),
        langPath: abs('vendor/lang/'),
        gzip: true,
        cacheMethod: 'write',
        logger: (m) => onProgress && onProgress(m),
      });
      return w;
    })();
    workerP.catch(() => { workerP = null; });
  }
  return workerP;
}

function loadImage(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const im = new Image();
    im.onload = () => { URL.revokeObjectURL(url); resolve(im); };
    im.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Không đọc được ảnh')); };
    im.src = url;
  });
}

/** Cắt dải đầu/cuối trang và phóng to để đọc số trang nhỏ cho chính xác. */
async function marginStrips(blob) {
  const im = await loadImage(blob);
  const s = 2000 / Math.max(im.naturalWidth, im.naturalHeight);
  const W = Math.round(im.naturalWidth * s), H = Math.round(im.naturalHeight * s);
  const strips = [];
  for (const [from, to] of [[0, 0.09], [0.88, 1]]) {
    const sy = Math.round(im.naturalHeight * from), sh = Math.round(im.naturalHeight * (to - from));
    const c = document.createElement('canvas');
    c.width = W * 2; c.height = Math.round(H * (to - from) * 2);
    const ctx = c.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(im, 0, sy, im.naturalWidth, sh, 0, 0, c.width, c.height);
    strips.push(c);
  }
  return strips;
}

/** Trả về { text, lines: [{text, confidence 0–1}], marginText } */
export async function recognize(blob, onProgress) {
  const w = await getOcr(onProgress);
  await w.setParameters({ tessedit_pageseg_mode: '3' });
  const { data } = await w.recognize(blob, {}, { text: true, blocks: true });
  const lines = [];
  const paras = []; // đoạn văn kèm vị trí dọc (0–1) để chèn công thức đúng chỗ
  const H = (data.imageSize && data.imageSize.height) || 0;
  for (const b of data.blocks || []) for (const p of b.paragraphs || []) {
    for (const l of p.lines || []) {
      const t = (l.text || '').trim();
      if (t) lines.push({ text: t, confidence: l.confidence / 100 });
    }
    const pt = (p.text || '').trim();
    if (pt && p.bbox) paras.push({ text: pt, y0: p.bbox.y0, y1: p.bbox.y1 });
  }
  const ph = H || Math.max(1, ...paras.map((p) => p.y1));
  for (const p of paras) { p.y0 /= ph; p.y1 /= ph; }
  let marginText = '';
  try {
    await w.setParameters({ tessedit_pageseg_mode: '6' });
    const parts = [];
    for (const c of await marginStrips(blob)) {
      const r = await w.recognize(c);
      parts.push((r.data.text || '').trim());
      c.width = 0; c.height = 0;
    }
    marginText = parts.join('\n');
  } catch (err) {
    console.warn('margin OCR', err);
  } finally {
    await w.setParameters({ tessedit_pageseg_mode: '3' });
  }
  return { text: data.text || '', lines, paras, marginText };
}
