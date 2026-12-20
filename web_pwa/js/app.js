// Giao diện chính của Scan Văn Phòng (bản web cho iPhone/Android/máy tính).
import * as db from './db.js';
import { FILTERS, pageSimilarity } from './imaging.js';
import { buildReport } from './checker.js';
import { buildPdf, buildPdfSheets, cardSheets, PAGE_SIZES } from './pdf.js';
import { openScanner, cameraSupported } from './camera.js';

const VERSION = '1.2.1';
const ORIGINAL_MAX = 3200;
const PROCESSED_MAX = 2800;
const QUALITIES = {
  compact: { label: 'Gọn nhẹ (gửi email, Zalo)', maxSide: 1600, q: 0.6 },
  standard: { label: 'Tiêu chuẩn (khuyên dùng)', maxSide: 2200, q: 0.78 },
  high: { label: 'Cao nét (in ấn, lưu trữ)', maxSide: 2800, q: 0.9 },
};

const $ = (sel, root = document) => root.querySelector(sel);
const app = $('#app');

// ---------------------------------------------------------------------------
// Biểu tượng (SVG nội tuyến)
// ---------------------------------------------------------------------------
const P = {
  camera: 'M9 4 7.2 6H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-3.2L15 4H9zm3 4.5a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9zm0 2a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z',
  image: 'M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zm0 12.5V18h16v-3l-4-4-5 5-3-3-4 3.5zM8 7a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
  back: 'M15.4 5.4 14 4l-8 8 8 8 1.4-1.4L8.8 12z',
  gear: 'M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zm8.4 2.3-1.9-.3a6.8 6.8 0 0 0-.7-1.6l1.1-1.6-1.9-1.9-1.6 1.1c-.5-.3-1-.5-1.6-.7L13.5 3.6h-3l-.3 1.9c-.6.2-1.1.4-1.6.7L7 5.1 5.1 7l1.1 1.6c-.3.5-.5 1-.7 1.6l-1.9.3v3l1.9.3c.2.6.4 1.1.7 1.6L5.1 17 7 18.9l1.6-1.1c.5.3 1 .5 1.6.7l.3 1.9h3l.3-1.9c.6-.2 1.1-.4 1.6-.7l1.6 1.1 1.9-1.9-1.1-1.6c.3-.5.5-1 .7-1.6l1.9-.3v-3z',
  pdf: 'M6 2h8l6 6v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zm7 1.5V9h5.5L13 3.5zM8 13v5h1.5v-1.6h.8a1.7 1.7 0 0 0 0-3.4H8zm1.5 1.2h.8a.5.5 0 0 1 0 1h-.8v-1zm3.3-1.2v5h1.6a2.5 2.5 0 0 0 0-5h-1.6zm1.5 1.2a1.3 1.3 0 0 1 0 2.6v-2.6zm2.7-1.2v5h1.5v-2h1.6v-1.2H18v-.6h1.8V13H17z',
  check: 'M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z',
  rotate: 'M7.1 8.5 5.7 7.1A8 8 0 0 0 4 11h2a6 6 0 0 1 1.1-2.5zM6 13H4a8 8 0 0 0 1.7 3.9l1.4-1.4A6 6 0 0 1 6 13zm1.1 5.3A8 8 0 0 0 11 20v-2a6 6 0 0 1-2.5-1.1l-1.4 1.4zM13 4.1V1L8.5 5.5 13 10V6.1a6 6 0 0 1 0 11.8v2A8 8 0 0 0 13 4.1z',
  crop: 'M17 15h2V7a2 2 0 0 0-2-2H9v2h8v8zM7 17V1H5v4H1v2h4v10a2 2 0 0 0 2 2h10v4h2v-4h4v-2H7z',
  trash: 'M6 19a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z',
  left: 'M20 11H7.8l5.6-5.6L12 4l-8 8 8 8 1.4-1.4L7.8 13H20z',
  right: 'M4 11h12.2l-5.6-5.6L12 4l8 8-8 8-1.4-1.4 5.6-5.6H4z',
  more: 'M12 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4zm0 2a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm0 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
  merge: 'M17 20.4 18.4 19 15 15.6 13.6 17l3.4 3.4zM7.5 8H11v5.6L5.6 19 7 20.4l6-6V8h3.5L12 3.5 7.5 8z',
  share: 'M12 2 7.5 6.5 8.9 7.9 11 5.8V15h2V5.8l2.1 2.1 1.4-1.4L12 2zM5 11v9a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-9h-2v9H7v-9H5z',
  download: 'M5 20h14v-2H5v2zM19 9h-4V3H9v6H5l7 7 7-7z',
  print: 'M19 8H5a3 3 0 0 0-3 3v6h4v4h12v-4h4v-6a3 3 0 0 0-3-3zm-3 11H8v-5h8v5zm3-7a1 1 0 1 1 0-2 1 1 0 0 1 0 2zM18 3H6v4h12V3z',
  wand: 'M7.5 5.6 10 7 8.6 4.5 10 2 7.5 3.4 5 2l1.4 2.5L5 7l2.5-1.4zm12 9.8L17 14l1.4 2.5L17 19l2.5-1.4L22 19l-1.4-2.5L22 14l-2.5 1.4zM22 2l-2.5 1.4L17 2l1.4 2.5L17 7l2.5-1.4L22 7l-1.4-2.5L22 2zm-7.6 5.3a1 1 0 0 0-1.4 0L1.3 18.9a1 1 0 0 0 0 1.4l2.3 2.3a1 1 0 0 0 1.4 0L16.7 11a1 1 0 0 0 0-1.4l-2.3-2.3zm-1 5.5-2.1-2.1 2.4-2.4 2.1 2.1-2.4 2.4z',
  expand: 'M3 3h7v2H5v5H3V3zm11 0h7v7h-2V5h-5V3zM3 14h2v5h5v2H3v-7zm16 0h2v7h-7v-2h5v-5z',
  plus: 'M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z',
  card: 'M20 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2zM8.5 8a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM12.5 16h-8v-.6c0-1.3 2.7-2 4-2s4 .7 4 2v.6zM19 15h-5v-1.5h5V15zm0-3h-5v-1.5h5V12zm0-3h-5V7.5h5V9z',
  text: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6zm-1 1.5L18.5 9H13V3.5zM8 13h8v1.5H8V13zm0 3h8v1.5H8V16zm0-6h4v1.5H8V10z',
  sigma: 'M18 4H6v2l6.5 6L6 18v2h12v-3h-2v1H9.2l5.3-6L9.2 6H16v1h2z',
  copy: 'M16 1H4a2 2 0 0 0-2 2v14h2V3h12V1zm3 4H8a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2zm0 16H8V7h11v14z',
};
const icon = (name, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="${P[name]}"/></svg>`;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------------------------------------------------------------------------
// Cài đặt
// ---------------------------------------------------------------------------
const settings = {
  filter: 'auto',
  pageSize: 'a4',
  quality: 'standard',
  checkBeforeExport: true,
  hideInstallHint: false,
  nativeCamera: false,
  deskew: true,
  sweep: true,
};
async function loadSettings() {
  const s = await db.getSetting('settings');
  if (s) Object.assign(settings, s);
}
const saveSettings = () => db.setSetting('settings', { ...settings });

// ---------------------------------------------------------------------------
// Web Worker xử lý ảnh
// ---------------------------------------------------------------------------
const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
let seq = 0;
const waiting = new Map();
worker.onmessage = (e) => {
  const w = waiting.get(e.data.id);
  if (!w) return;
  waiting.delete(e.data.id);
  if (e.data.error) w.reject(new Error(e.data.error)); else w.resolve(e.data.result);
};
function work(type, payload) {
  const id = ++seq;
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    worker.postMessage({ id, type, ...payload });
  });
}

// Worker riêng cho việc dò khung trực tiếp trên camera (không bị chờ khi đang xử lý trang)
let liveWorker = null;
function liveDetect(img, options) {
  if (!liveWorker) {
    liveWorker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    liveWorker.onmessage = worker.onmessage;
  }
  const id = ++seq;
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    liveWorker.postMessage({ id, type: 'detect', img, options }, [img.data.buffer]);
  });
}

// ---------------------------------------------------------------------------
// Ảnh: giải mã / mã hoá bằng canvas
// ---------------------------------------------------------------------------
function loadImg(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const im = new Image();
    im.onload = () => { URL.revokeObjectURL(url); resolve(im); };
    im.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Không đọc được ảnh (định dạng không hỗ trợ?)')); };
    im.src = url;
  });
}

function canvasOf(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}
const freeCanvas = (c) => { c.width = 0; c.height = 0; };

/** Giải mã tệp ảnh thành dữ liệu điểm ảnh (đã xoay theo EXIF, thu nhỏ nếu quá lớn). */
async function blobToPixels(blob, maxSide = ORIGINAL_MAX) {
  const im = await loadImg(blob);
  const s = Math.min(1, maxSide / Math.max(im.naturalWidth, im.naturalHeight));
  const w = Math.max(1, Math.round(im.naturalWidth * s)), h = Math.max(1, Math.round(im.naturalHeight * s));
  const c = canvasOf(w, h);
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(im, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h);
  freeCanvas(c);
  return { width: w, height: h, data: d.data };
}

function pixelsToCanvas(img) {
  const c = canvasOf(img.width, img.height);
  c.getContext('2d').putImageData(new ImageData(img.data, img.width, img.height), 0, 0);
  return c;
}

function canvasToJpeg(c, q) {
  return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('Không mã hoá được ảnh'))), 'image/jpeg', q));
}

async function pixelsToJpeg(img, q, maxSide = 0) {
  let c = pixelsToCanvas(img);
  if (maxSide && Math.max(img.width, img.height) > maxSide) c = shrinkCanvas(c, maxSide);
  const b = await canvasToJpeg(c, q);
  freeCanvas(c);
  return b;
}

function shrinkCanvas(src, maxSide) {
  // thu nhỏ nhiều bước để ảnh mịn
  let c = src;
  let w = c.width, h = c.height;
  const target = Math.min(1, maxSide / Math.max(w, h));
  const tw = Math.round(w * target), th = Math.round(h * target);
  while (w / 2 > tw) {
    w = Math.round(w / 2); h = Math.round(h / 2);
    const n = canvasOf(w, h);
    n.getContext('2d').drawImage(c, 0, 0, w, h);
    if (c !== src) freeCanvas(c);
    c = n;
  }
  const out = canvasOf(tw, th);
  const ctx = out.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(c, 0, 0, tw, th);
  if (c !== src) freeCanvas(c);
  freeCanvas(src);
  return out;
}

async function blobResize(blob, maxSide, q) {
  const im = await loadImg(blob);
  let c = canvasOf(im.naturalWidth, im.naturalHeight);
  c.getContext('2d').drawImage(im, 0, 0);
  const w = c.width, h = c.height;
  if (Math.max(w, h) > maxSide) c = shrinkCanvas(c, maxSide);
  const out = { blob: await canvasToJpeg(c, q), width: c.width, height: c.height };
  freeCanvas(c);
  return out;
}

// Ảnh hiển thị: giữ URL để không tạo lại liên tục
const urlCache = new Map();
function blobUrl(key, blob) {
  const k = key;
  const hit = urlCache.get(k);
  if (hit && hit.blob === blob) return hit.url;
  if (hit) URL.revokeObjectURL(hit.url);
  const url = URL.createObjectURL(blob);
  urlCache.set(k, { blob, url });
  return url;
}

// ---------------------------------------------------------------------------
// Trang: tạo / xử lý lại
// ---------------------------------------------------------------------------
// Ảnh "trước khi làm sạch" (đã làm phẳng) giữ tạm trong bộ nhớ để chạy hiệu ứng quét
const sweepBefore = new Map();

async function renderPage(page, origPixels) {
  const img = origPixels || await blobToPixels(page.original, ORIGINAL_MAX);
  const deskew = settings.deskew && page.kind !== 'card' && page.filter !== 'photo';
  const { img: out, before, skew, quality } = await work('process', {
    img, corners: page.corners, rotation: page.rotation, filter: page.filter, maxSide: PROCESSED_MAX,
    deskew, beforeSize: settings.sweep ? 1000 : 0,
  });
  if (before) {
    sweepBefore.set(page.id, await pixelsToJpeg(before, 0.8));
    while (sweepBefore.size > 12) sweepBefore.delete(sweepBefore.keys().next().value);
  }
  page.skew = skew || 0;
  page.processed = await pixelsToJpeg(out, 0.9);
  page.thumb = await pixelsToJpeg(out, 0.75, 360);
  page.width = out.width; page.height = out.height;
  page.quality = quality;
  page.updatedAt = Date.now();
  page.ocr = null;
  return page;
}

async function createPage(doc, pixels, corners, filter = settings.filter, accept = null, extra = {}) {
  const original = await pixelsToJpeg(pixels, 0.92);
  const page = { id: db.uid(), docId: doc.id, original, corners, rotation: 0, filter, ...extra };
  await renderPage(page, pixels);
  if (accept && !accept(page)) return null;
  await db.putPage(page);
  doc.pageIds.push(page.id);
  doc.updatedAt = Date.now();
  await db.putDoc(doc);
  return page;
}

function newDoc(kind = 'doc') {
  const d = new Date();
  const p2 = (x) => String(x).padStart(2, '0');
  return {
    id: db.uid(),
    name: `${kind === 'card' ? 'Thẻ 2 mặt' : 'Tài liệu'} ${p2(d.getDate())}-${p2(d.getMonth() + 1)}-${d.getFullYear()} ${p2(d.getHours())}h${p2(d.getMinutes())}`,
    kind, pageIds: [], createdAt: Date.now(), updatedAt: Date.now(),
  };
}

/** Thẻ: xoay cho nằm ngang (cạnh dài theo chiều ngang). */
function cardRotation(c) {
  const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const w = (d(c[0], c[1]) + d(c[3], c[2])) / 2, h = (d(c[0], c[3]) + d(c[1], c[2])) / 2;
  return h > w * 1.1 ? 90 : 0;
}
const CARD_DETECT = { minArea: 0.02, textFallback: false };

/** Khung tìm được có dáng thẻ (tỉ lệ ~1,59, nhỏ so với ảnh)? → giữ màu, đặt nằm ngang. */
function looksLikeCard(det, img) {
  if (!det || det.mode !== 'paper') return false;
  const c = det.corners;
  const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const w = (d(c[0], c[1]) + d(c[3], c[2])) / 2, h = (d(c[0], c[3]) + d(c[1], c[2])) / 2;
  const ratio = Math.max(w, h) / Math.min(w, h);
  return ratio > 1.47 && ratio < 1.72 && (w * h) / (img.width * img.height) < 0.7;
}
/** Bộ lọc và chiều xoay hợp lý cho một trang trong tài liệu thường. */
function smartPage(det, img, corners) {
  if (looksLikeCard(det, img)) return { filter: 'photo', extra: { rotation: cardRotation(corners) } };
  return { filter: settings.filter, extra: {} };
}

// ---------------------------------------------------------------------------
// Thông báo, hộp chờ
// ---------------------------------------------------------------------------
function toast(msg, ms = 2600) {
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = msg;
  document.body.appendChild(t);
  requestAnimationFrame(() => t.classList.add('show'));
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, ms);
}

const busy = {
  el: null,
  show(text) {
    if (!this.el) {
      this.el = document.createElement('div');
      this.el.className = 'busy';
      this.el.innerHTML = '<div class="busy-box"><div class="spinner"></div><div class="busy-text"></div><div class="pbar"><i></i></div></div>';
      document.body.appendChild(this.el);
    }
    this.update(text, null);
  },
  update(text, progress) {
    if (!this.el) return;
    if (text != null) $('.busy-text', this.el).textContent = text;
    const bar = $('.pbar', this.el);
    bar.style.visibility = progress == null ? 'hidden' : 'visible';
    if (progress != null) $('i', bar).style.width = `${Math.round(progress * 100)}%`;
  },
  hide() { if (this.el) { this.el.remove(); this.el = null; } },
};

function sheet(title, actions) {
  return new Promise((resolve) => {
    const el = document.createElement('div');
    el.className = 'sheet-bg';
    el.innerHTML = `<div class="sheet"><div class="sheet-title">${esc(title)}</div>${actions.map((a, i) =>
      `<button class="sheet-btn ${a.danger ? 'danger' : ''}" data-i="${i}">${esc(a.label)}</button>`).join('')}
      <button class="sheet-btn cancel" data-i="-1">Huỷ</button></div>`;
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-i]');
      if (!b && e.target !== el) return;
      el.remove();
      resolve(b ? (Number(b.dataset.i) >= 0 ? actions[Number(b.dataset.i)].value : null) : null);
    });
    document.body.appendChild(el);
  });
}

// ---------------------------------------------------------------------------
// Chọn ảnh: camera / thư viện
// ---------------------------------------------------------------------------
const camInput = $('#cam-input');
const galInput = $('#gal-input');
let captureTarget = null; // tài liệu đang thêm trang (null = tạo mới)

function openNativeCamera(doc, mode = 'doc') { captureTarget = doc || (mode === 'card' ? newDoc('card') : null); camInput.value = ''; camInput.click(); }

// ---- Máy quét trực tiếp: chụp liên tục, xử lý nền theo hàng đợi
let captureQueue = Promise.resolve();
let scanSession = null; // { doc, entries: [{cancelled, pageId, done}] , scanner }

function openCamera(doc, mode = doc && doc.kind === 'card' ? 'card' : 'doc') {
  const card = mode === 'card';
  if (settings.nativeCamera || !cameraSupported()) return openNativeCamera(doc, mode);
  const session = { doc: doc || null, entries: [], scanner: null };
  scanSession = session;
  const finish = async () => {
    if (session.entries.some((e) => !e.done && !e.cancelled)) {
      busy.show('Đang làm đẹp các trang vừa chụp…');
      await captureQueue.catch(() => {});
      busy.hide();
    }
    scanSession = null;
    if (session.doc && session.doc.pageIds.length) {
      goDoc(session.doc.id);
      const fresh = session.entries.filter((e) => e.pageId && !e.cancelled).map((e) => e.pageId);
      await sweepPages(fresh);
      toast(card
        ? 'Đã có mặt trước và mặt sau. Bấm "Xuất PDF" để đặt hai mặt cùng hàng trên khổ A4.'
        : `Tài liệu có ${session.doc.pageIds.length} trang. Bấm "Xuất PDF" để ghép thành một tệp.`, 3500);
    } else render();
  };
  openScanner({
    mode,
    maxShots: card ? 2 : 0,
    startCount: doc ? doc.pageIds.length : 0,
    detect: liveDetect,
    capture(blob, live, frame) {
      if (!session.doc) session.doc = newDoc(card ? 'card' : 'doc');
      const entry = { cancelled: false, done: false, pageId: null };
      session.entries.push(entry);
      const d = session.doc;
      captureQueue = captureQueue.then(async () => {
        if (entry.cancelled) return;
        try {
          const pixels = await blobToPixels(blob);
          const det = await work('detect', { img: pixels, options: card ? CARD_DETECT : {} });
          let corners = det.corners;
          if (live && (det.confidence < 0.5 || (frame.mode === 'paper' && det.mode !== 'paper'))) {
            const k = pixels.width / frame.width;
            corners = live.map(([x, y]) => [x * k, y * k]);
          }
          if (entry.cancelled) return;
          // Tự chụp nhầm hai lần cùng một trang → bỏ bản sau
          const sp = card ? { filter: 'photo', extra: { kind: 'card', rotation: cardRotation(corners) } } : smartPage(det, pixels, corners);
          const page = await createPage(d, pixels, corners, sp.filter, (p) => {
            if (card || !frame.auto || !session.lastFp) return true;
            return pageSimilarity(session.lastFp, p.quality.fingerprint) < 0.92;
          }, sp.extra);
          if (!page) {
            entry.cancelled = true;
            if (session.scanner) session.scanner.dropDuplicate();
            return;
          }
          session.lastFp = page.quality.fingerprint;
          entry.pageId = page.id;
          if (session.scanner && !entry.cancelled) session.scanner.setThumb(page.thumb);
        } catch (err) {
          console.error(err);
          toast('Lỗi xử lý trang: ' + err.message);
        } finally { entry.done = true; }
      });
    },
    async undo() {
      const entry = [...session.entries].reverse().find((e) => !e.cancelled);
      if (!entry) return false;
      entry.cancelled = true;
      if (entry.pageId) await db.deletePage(session.doc, entry.pageId);
      return true;
    },
    gallery() {
      if (!session.doc) session.doc = newDoc(card ? 'card' : 'doc');
      captureTarget = session.doc;
      galInput.value = '';
      galInput.click();
      if (session.scanner) session.scanner.close();
      scanSession = null;
    },
    done: finish,
    cancel: () => { scanSession = null; render(); },
  }).then((sc) => { session.scanner = sc; }).catch(async (err) => {
    scanSession = null;
    const denied = err && (err.name === 'NotAllowedError' || err.name === 'SecurityError');
    const v = await sheet(denied
      ? 'Chưa được phép dùng camera. Vào Cài đặt của máy → Safari/Chrome → Camera → Cho phép, rồi mở lại.'
      : 'Không mở được camera trực tiếp trên máy này.', [{ label: 'Dùng ứng dụng Camera của máy', value: 'native' }]);
    if (v === 'native') openNativeCamera(doc, mode);
  });
}
function openGallery(doc, mode = 'doc') { captureTarget = doc || (mode === 'card' ? newDoc('card') : null); galInput.value = ''; galInput.click(); }

camInput.addEventListener('change', async () => {
  const f = camInput.files && camInput.files[0];
  if (!f) return;
  let doc = captureTarget;
  try {
    busy.show('Đang tìm khung tờ giấy…');
    const pixels = await blobToPixels(f);
    const card = doc && doc.kind === 'card';
    const det = await work('detect', { img: pixels, options: card ? CARD_DETECT : {} });
    busy.hide();
    if (!doc) doc = newDoc();
    await db.putDoc(doc); captureTarget = doc;
    // Nhận khung chắc chắn → lưu luôn, không bắt kéo góc (vẫn "Cắt lại" được trong trang)
    const sure = det.mode === 'paper' && det.confidence >= 0.6;
    const res = sure ? { corners: det.corners, next: false, auto: true }
      : await cropEditor(pixels, det.corners, { fromCamera: true, autoFound: det.confidence >= 0.3, card });
    if (!res) { if (!doc.pageIds.length) await db.deleteDoc(doc); render(); return; }
    busy.show('Đang làm đẹp trang…');
    const sp = card ? { filter: 'photo', extra: { kind: 'card', rotation: cardRotation(res.corners) } } : smartPage(det, pixels, res.corners);
    const page = await createPage(doc, pixels, res.corners, sp.filter, null, sp.extra);
    busy.hide();
    if (!res.next) {
      goDoc(doc.id);
      await sweepPages([page.id]);
      if (res.auto) toast('Đã tự nhận khung và cắt. Bấm vào trang → "Cắt lại" nếu cần chỉnh.', 3200);
      return;
    }
    // Nếu chọn "Lưu & chụp tiếp", camera đã được mở lại; màn hình tài liệu nằm phía sau
    if (res.next) toast(`Đã lưu trang ${doc.pageIds.length}. Chụp trang tiếp theo`);
    goDoc(doc.id);
  } catch (err) {
    busy.hide();
    alert('Lỗi: ' + err.message);
  }
});

galInput.addEventListener('change', async () => {
  const files = Array.from(galInput.files || []);
  if (!files.length) return;
  await captureQueue.catch(() => {});
  let doc = captureTarget;
  if (!doc) doc = newDoc();
  await db.putDoc(doc);
  const card = doc.kind === 'card';
  let ok = 0;
  const fresh = [];
  busy.show('Đang xử lý ảnh…');
  for (let i = 0; i < files.length; i++) {
    busy.update(`Đang xử lý ảnh ${i + 1}/${files.length}…`, i / files.length);
    try {
      const pixels = await blobToPixels(files[i]);
      const det = await work('detect', { img: pixels, options: card ? CARD_DETECT : {} });
      const sp = card ? { filter: 'photo', extra: { kind: 'card', rotation: cardRotation(det.corners) } } : smartPage(det, pixels, det.corners);
      const page = await createPage(doc, pixels, det.corners, sp.filter, null, sp.extra);
      fresh.push(page.id);
      ok++;
    } catch (err) {
      console.error(err);
      toast(`Bỏ qua ảnh ${i + 1}: ${err.message}`);
    }
  }
  busy.hide();
  if (!ok && !doc.pageIds.length) { await db.deleteDoc(doc); render(); return; }
  goDoc(doc.id);
  await sweepPages(fresh);
  toast(`Đã thêm ${ok} ${card ? 'ảnh thẻ' : 'trang'}. Bấm vào trang để chỉnh khung nếu cần.`);
});

// ---------------------------------------------------------------------------
// Màn hình chỉnh khung (kéo 4 góc)
// ---------------------------------------------------------------------------
function cropEditor(pixels, corners, { fromCamera = false, autoFound = true, card = false } = {}) {
  return new Promise((resolve) => {
    const el = document.createElement('div');
    el.className = 'crop';
    el.innerHTML = `
      <div class="crop-top">
        <button class="tbtn" data-a="cancel">${fromCamera ? 'Chụp lại' : 'Huỷ'}</button>
        <div class="crop-hint">${autoFound ? 'Kéo các góc xanh cho khớp mép giấy' : 'Chưa tự nhận được — hãy kéo 4 góc vào mép giấy'}</div>
      </div>
      <div class="crop-stage"><canvas class="crop-img"></canvas><svg class="crop-svg"></svg><canvas class="loupe" width="120" height="120"></canvas></div>
      <div class="crop-tools">
        <button class="tool" data-a="auto">${icon('wand')}<span>Tự nhận</span></button>
        <button class="tool" data-a="full">${icon('expand')}<span>Cả ảnh</span></button>
      </div>
      <div class="crop-bottom">
        ${fromCamera ? '<button class="btn ghost light" data-a="next">Lưu & chụp tiếp</button>' : ''}
        <button class="btn primary" data-a="done">${icon('check')} Xong</button>
      </div>`;
    document.body.appendChild(el);
    const stage = $('.crop-stage', el);
    const cv = $('.crop-img', el), svg = $('.crop-svg', el), loupe = $('.loupe', el);
    let pts = corners.map((p) => [...p]);
    const W = pixels.width, H = pixels.height;
    // hiển thị ảnh thu nhỏ
    const dispMax = 1400;
    const ds = Math.min(1, dispMax / Math.max(W, H));
    const full = pixelsToCanvas(pixels);
    cv.width = Math.round(W * ds); cv.height = Math.round(H * ds);
    cv.getContext('2d').drawImage(full, 0, 0, cv.width, cv.height);
    freeCanvas(full);
    let scale = 1, ox = 0, oy = 0;

    function layout() {
      const r = stage.getBoundingClientRect();
      scale = Math.min((r.width - 32) / W, (r.height - 32) / H);
      const w = W * scale, h = H * scale;
      ox = (r.width - w) / 2; oy = (r.height - h) / 2;
      Object.assign(cv.style, { left: `${ox}px`, top: `${oy}px`, width: `${w}px`, height: `${h}px` });
      svg.setAttribute('width', r.width); svg.setAttribute('height', r.height);
      draw();
    }
    function draw() {
      const sp = pts.map(([x, y]) => [ox + x * scale, oy + y * scale]);
      const poly = sp.map((p) => p.join(',')).join(' ');
      const r = stage.getBoundingClientRect();
      svg.innerHTML = `
        <path class="shade" fill-rule="evenodd" d="M0 0H${r.width}V${r.height}H0Z M${sp.map((p) => p.join(' ')).join(' L')} Z"/>
        <polygon class="edge" points="${poly}"/>
        ${sp.map(([x, y], i) => `<circle class="handle" data-i="${i}" cx="${x}" cy="${y}" r="13"/>`).join('')}
        ${sp.map(([x, y], i) => { const [nx, ny] = sp[(i + 1) % 4]; return `<circle class="handle mid" data-m="${i}" cx="${(x + nx) / 2}" cy="${(y + ny) / 2}" r="8"/>`; }).join('')}`;
    }
    const ro = new ResizeObserver(layout);
    ro.observe(stage);

    let drag = null;
    const toImg = (e) => {
      const r = stage.getBoundingClientRect();
      return [(e.clientX - r.left - ox) / scale, (e.clientY - r.top - oy) / scale];
    };
    const clamp = ([x, y]) => [Math.max(0, Math.min(W, x)), Math.max(0, Math.min(H, y))];
    function showLoupe(p, e) {
      const r = stage.getBoundingClientRect();
      const z = 3, size = 120;
      const ctx = loupe.getContext('2d');
      ctx.fillStyle = '#000'; ctx.fillRect(0, 0, size, size);
      const sx = p[0] * ds - size / (2 * z), sy = p[1] * ds - size / (2 * z);
      ctx.drawImage(cv, sx, sy, size / z, size / z, 0, 0, size, size);
      ctx.strokeStyle = '#2196F3'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(size / 2, 0); ctx.lineTo(size / 2, size); ctx.moveTo(0, size / 2); ctx.lineTo(size, size / 2); ctx.stroke();
      const lx = e.clientX - r.left, ly = e.clientY - r.top;
      loupe.style.display = 'block';
      loupe.style.left = `${Math.min(r.width - size - 4, Math.max(4, lx - size / 2))}px`;
      loupe.style.top = `${ly - size - 50 < 0 ? ly + 50 : ly - size - 50}px`;
    }
    stage.addEventListener('pointerdown', (e) => {
      const p = toImg(e);
      // tìm điểm gần nhất (góc hoặc trung điểm cạnh)
      let best = null, bd = Infinity;
      pts.forEach((q, i) => { const d = Math.hypot(q[0] - p[0], q[1] - p[1]) * scale; if (d < bd) { bd = d; best = { i }; } });
      pts.forEach((q, i) => {
        const n = pts[(i + 1) % 4];
        const m = [(q[0] + n[0]) / 2, (q[1] + n[1]) / 2];
        const d = Math.hypot(m[0] - p[0], m[1] - p[1]) * scale;
        if (d < bd - 4) { bd = d; best = { m: i }; }
      });
      if (bd > 48) return;
      drag = { ...best, start: p, orig: pts.map((q) => [...q]) };
      stage.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    stage.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const p = toImg(e);
      if (drag.i != null) {
        pts[drag.i] = clamp(p);
        showLoupe(pts[drag.i], e);
      } else {
        const dx = p[0] - drag.start[0], dy = p[1] - drag.start[1];
        const a = drag.m, b = (drag.m + 1) % 4;
        pts[a] = clamp([drag.orig[a][0] + dx, drag.orig[a][1] + dy]);
        pts[b] = clamp([drag.orig[b][0] + dx, drag.orig[b][1] + dy]);
      }
      draw();
    });
    const end = () => { drag = null; loupe.style.display = 'none'; };
    stage.addEventListener('pointerup', end);
    stage.addEventListener('pointercancel', end);

    const close = (v) => { ro.disconnect(); freeCanvas(cv); el.remove(); resolve(v); };
    el.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-a]');
      if (!b) return;
      const a = b.dataset.a;
      if (a === 'cancel') {
        close(null);
        if (fromCamera) camInput.click();
      } else if (a === 'full') {
        pts = [[0, 0], [W, 0], [W, H], [0, H]]; draw();
      } else if (a === 'auto') {
        const det = await work('detect', { img: pixels, options: card ? CARD_DETECT : {} });
        pts = det.corners.map((p) => [...p]); draw();
        if (det.mode === 'text') toast('Không thấy mép giấy — đã khoanh theo vùng chữ.');
        if (det.confidence < 0.3) toast('Không thấy rõ mép giấy. Hãy kéo các góc bằng tay.');
      } else if (a === 'done' || a === 'next') {
        if (a === 'next') { camInput.value = ''; camInput.click(); }
        close({ corners: pts, next: a === 'next' });
      }
    });
  });
}

// ---------------------------------------------------------------------------
// Điều hướng (dùng lịch sử trình duyệt để vuốt quay lại được)
// ---------------------------------------------------------------------------
let state = { view: 'home' };
function go(next, replace = false) {
  state = next;
  if (replace) history.replaceState(next, ''); else history.pushState(next, '');
  render();
}
window.addEventListener('popstate', (e) => { state = e.state || { view: 'home' }; render(); });
const goDoc = (docId) => (state.view === 'doc' && state.docId === docId ? render() : go({ view: 'doc', docId }));
const back = () => (history.state && history.state.view !== 'home' ? history.back() : go({ view: 'home' }, true));

function header(title, { backBtn = false, right = '' } = {}) {
  return `<header class="bar">
    ${backBtn ? `<button class="ibtn" data-a="back" aria-label="Quay lại">${icon('back')}</button>` : '<div class="logo">📄</div>'}
    <h1>${title}</h1><div class="bar-right">${right}</div></header>`;
}

let renderSeq = 0;
async function render() {
  const my = ++renderSeq;
  const views = { home: viewHome, doc: viewDoc, page: viewPage, check: viewCheck, export: viewExport, settings: viewSettings, text: viewText };
  try {
    const html = await (views[state.view] || viewHome)(my);
    if (my !== renderSeq || html == null) return;
  } catch (err) {
    console.error(err);
    app.innerHTML = `${header('Có lỗi', { backBtn: true })}<main class="pad"><p>${esc(err.message)}</p></main>`;
  }
}

app.addEventListener('click', (e) => {
  const b = e.target.closest('[data-a="back"]');
  if (b) back();
});

// ---------------------------------------------------------------------------
// Màn hình: Trang chủ
// ---------------------------------------------------------------------------
let selecting = false;
const selected = new Set();

function isIos() { return /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); }
function isStandalone() { return window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; }

async function viewHome(my) {
  const docs = await db.listDocs();
  const thumbs = await Promise.all(docs.map(async (d) => (d.pageIds[0] ? db.getPage(d.pageIds[0]) : null)));
  if (my !== renderSeq) return null;
  const right = docs.length
    ? `<button class="tbtn" data-a="select">${selecting ? 'Xong' : 'Chọn'}</button>`
    : '';
  const hint = isIos() && !isStandalone() && !settings.hideInstallHint
    ? `<div class="hint"><b>Cài như ứng dụng:</b> bấm nút <b>Chia sẻ</b> ${icon('share', 'inline')} ở thanh dưới Safari → chọn <b>“Thêm vào MH chính”</b>. Dữ liệu sẽ được giữ lâu dài và dùng được khi không có mạng.
       <button class="hint-x" data-a="hide-hint" aria-label="Ẩn">✕</button></div>`
    : '';
  const list = docs.length ? docs.map((d, i) => {
    const t = thumbs[i];
    const date = new Date(d.updatedAt).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' });
    return `<li class="doc ${selected.has(d.id) ? 'sel' : ''}" data-doc="${d.id}">
      ${selecting ? `<span class="tick">${selected.has(d.id) ? [...selected].indexOf(d.id) + 1 : ''}</span>` : ''}
      <div class="doc-thumb">${t && t.thumb ? `<img src="${blobUrl('t' + t.id, t.thumb)}" alt="">` : ''}</div>
      <div class="doc-info"><div class="doc-name">${esc(d.name)}</div><div class="doc-meta">${d.pageIds.length} trang · ${date}</div></div>
    </li>`;
  }).join('') : '';
  app.innerHTML = `${header('Scan Văn Phòng', { right: `${right}<button class="ibtn" data-a="settings" aria-label="Cài đặt">${icon('gear')}</button>` })}
    <main class="home">
      ${hint}
      ${docs.length ? `<ul class="docs">${list}</ul>` : `<div class="empty">
        <div class="empty-art">${icon('pdf')}</div>
        <h2>Biến điện thoại thành máy scan</h2>
        <p>Đặt tờ giấy lên mặt bàn, khung xanh tự bám mép giấy và tự chụp. Lật sang trang tiếp theo để chụp liên tục, cuối cùng bấm <b>Xong</b> rồi <b>Xuất PDF</b> để có một tệp PDF nhiều trang.</p>
        <p><b>Thẻ 2 mặt</b> (CCCD, bằng lái, thẻ ngân hàng): chụp mặt trước rồi mặt sau, PDF đặt hai mặt nằm ngang cùng hàng trên khổ A4, đúng cỡ thật.</p>
        <p>Trong tài liệu: <b>Lấy văn bản</b> để chép chữ ra Word; trong từng trang: <b>Công thức</b> để chuyển công thức toán thành LaTeX.</p>
      </div>`}
    </main>
    <footer class="actions">${selecting
      ? `<button class="btn ghost" data-a="merge" ${selected.size < 2 ? 'disabled' : ''}>${icon('merge')} Gộp (${selected.size})</button>
         <button class="btn danger" data-a="delete" ${selected.size < 1 ? 'disabled' : ''}>${icon('trash')} Xoá (${selected.size})</button>`
      : `<button class="btn ghost" data-a="gallery" aria-label="Chọn ảnh có sẵn">${icon('image')} Ảnh</button>
         <button class="btn ghost" data-a="card" aria-label="Chụp thẻ hai mặt">${icon('card')} Thẻ 2 mặt</button>
         <button class="btn primary big" data-a="camera">${icon('camera')} Chụp tài liệu</button>`}
    </footer>`;

  app.onclick = async (e) => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a === 'camera') return openCamera(null);
    if (a === 'card') return openCamera(null, 'card');
    if (a === 'gallery') return openGallery(null);
    if (a === 'settings') return go({ view: 'settings' });
    if (a === 'hide-hint') { settings.hideInstallHint = true; saveSettings(); return render(); }
    if (a === 'select') { selecting = !selecting; selected.clear(); return render(); }
    if (a === 'merge') {
      const chosen = [...selected].map((id) => docs.find((d) => d.id === id)).filter(Boolean);
      if (chosen.length < 2) return;
      if (!confirm(`Gộp ${chosen.length} tài liệu thành một (theo thứ tự đã chọn)?`)) return;
      const merged = await db.mergeDocs(chosen);
      selecting = false; selected.clear();
      toast('Đã gộp tài liệu');
      return goDoc(merged.id);
    }
    if (a === 'delete') {
      if (!confirm(`Xoá vĩnh viễn ${selected.size} tài liệu?`)) return;
      for (const id of selected) { const d = docs.find((x) => x.id === id); if (d) await db.deleteDoc(d); }
      selecting = false; selected.clear();
      return render();
    }
    const li = e.target.closest('[data-doc]');
    if (li) {
      const id = li.dataset.doc;
      if (selecting) { if (selected.has(id)) selected.delete(id); else selected.add(id); return render(); }
      goDoc(id);
    }
  };
  return true;
}

// ---------------------------------------------------------------------------
// Màn hình: Tài liệu (lưới trang)
// ---------------------------------------------------------------------------
async function viewDoc(my) {
  const doc = await db.getDoc(state.docId);
  if (!doc) { go({ view: 'home' }, true); return null; }
  const pages = await db.getPages(doc);
  if (my !== renderSeq) return null;
  app.innerHTML = `${header(esc(doc.name), { backBtn: true, right: `<button class="ibtn" data-a="menu" aria-label="Thêm">${icon('more')}</button>` })}
    <main class="pad">
      ${pages.length ? `<div class="grid">${pages.map((p, i) => `
        <button class="page-card" data-page="${p.id}">
          <img src="${blobUrl('t' + p.id, p.thumb)}" alt="Trang ${i + 1}">
          <span class="num">${doc.kind === 'card' ? (i % 2 ? 'Sau' : 'Trước') : i + 1}</span>
        </button>`).join('')}
        <button class="page-card add" data-a="camera">${icon('plus')}<span>${doc.kind === 'card' ? 'Chụp thẻ khác' : 'Chụp thêm'}</span></button>
      </div>
      <p class="muted center">${doc.kind === 'card'
        ? 'Ảnh 1 là mặt trước, ảnh 2 là mặt sau. Khi xuất PDF, hai mặt nằm ngang cùng hàng trên khổ A4 đúng cỡ thật.'
        : 'Bấm vào trang để đổi bộ lọc, xoay, cắt lại khung, đổi thứ tự, xoá hoặc đọc công thức toán.'}</p>`
      : '<div class="empty"><p>Tài liệu chưa có trang nào.</p></div>'}
    </main>
    <footer class="actions">
      <button class="btn ghost" data-a="gallery" aria-label="Thêm ảnh">${icon('image')} Ảnh</button>
      <button class="btn ghost" data-a="text" aria-label="Lấy văn bản" ${pages.length ? '' : 'disabled'}>${icon('text')} Văn bản</button>
      <button class="btn primary wide" data-a="export" ${pages.length ? '' : 'disabled'}>${icon('pdf')} Xuất PDF</button>
    </footer>`;

  app.onclick = async (e) => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a === 'camera') return openCamera(doc);
    if (a === 'gallery') return openGallery(doc);
    if (a === 'text') return go({ view: 'text', docId: doc.id });
    if (a === 'export') return go({ view: settings.checkBeforeExport && doc.kind !== 'card' ? 'check' : 'export', docId: doc.id });
    if (a === 'menu') {
      const v = await sheet(doc.name, [
        { label: 'Đổi tên', value: 'rename' },
        { label: 'Chụp thêm trang', value: 'camera' },
        { label: 'Lấy văn bản (chép chữ, Word)', value: 'text' },
        { label: 'Kiểm tra lỗi', value: 'check' },
        { label: 'Áp một bộ lọc cho tất cả trang', value: 'filter' },
        { label: 'Xoá tài liệu', value: 'delete', danger: true },
      ]);
      if (v === 'rename') {
        const name = prompt('Tên tài liệu', doc.name);
        if (name && name.trim()) { doc.name = name.trim(); doc.updatedAt = Date.now(); await db.putDoc(doc); render(); }
      } else if (v === 'check' || v === 'text') {
        go({ view: v, docId: doc.id });
      } else if (v === 'camera') {
        openCamera(doc);
      } else if (v === 'filter') {
        const f = await sheet('Bộ lọc cho tất cả trang', Object.entries(FILTERS).map(([value, label]) => ({ label, value })));
        if (!f) return;
        busy.show('Đang áp bộ lọc…');
        for (let i = 0; i < pages.length; i++) {
          busy.update(`Đang áp bộ lọc trang ${i + 1}/${pages.length}…`, i / pages.length);
          if (pages[i].filter !== f) { pages[i].filter = f; await renderPage(pages[i]); await db.putPage(pages[i]); }
        }
        busy.hide();
        render();
        await sweepPages(pages.slice(0, 3).map((p) => p.id));
      } else if (v === 'delete') {
        if (confirm('Xoá vĩnh viễn tài liệu này?')) { await db.deleteDoc(doc); back(); }
      }
      return;
    }
    const card = e.target.closest('[data-page]');
    if (card) go({ view: 'page', docId: doc.id, pageId: card.dataset.page });
  };
  return true;
}

// ---------------------------------------------------------------------------
// Màn hình: Một trang
// ---------------------------------------------------------------------------
async function viewPage(my) {
  const doc = await db.getDoc(state.docId);
  if (!doc) { go({ view: 'home' }, true); return null; }
  const idx = doc.pageIds.indexOf(state.pageId);
  if (idx < 0) { back(); return null; }
  const page = await db.getPage(state.pageId);
  if (my !== renderSeq) return null;
  const n = doc.pageIds.length;
  app.innerHTML = `${header(`Trang ${idx + 1}/${n}`, { backBtn: true })}
    <main class="page-view">
      <div class="page-img"><img src="${blobUrl('p' + page.id, page.processed)}" alt=""></div>
      ${page.formulas && page.formulas.length ? `<div class="formulas"><b>Công thức đã lưu (${page.formulas.length})</b>${page.formulas.map((f, i) =>
        `<button class="formula" data-fi="${i}"><code>${esc(f.latex)}</code></button>`).join('')}</div>` : ''}
      <div class="nav-arrows">
        <button class="ibtn" data-a="prev" ${idx === 0 ? 'disabled' : ''} aria-label="Trang trước">${icon('back')}</button>
        <div class="chips">${Object.entries(FILTERS).map(([k, label]) =>
          `<button class="chip ${page.filter === k ? 'on' : ''}" data-f="${k}">${label}</button>`).join('')}</div>
        <button class="ibtn flip" data-a="next" ${idx === n - 1 ? 'disabled' : ''} aria-label="Trang sau">${icon('back')}</button>
      </div>
    </main>
    <footer class="toolbar">
      <button class="tool" data-a="rotate">${icon('rotate')}<span>Xoay</span></button>
      <button class="tool" data-a="crop">${icon('crop')}<span>Cắt lại</span></button>
      <button class="tool" data-a="math">${icon('sigma')}<span>Công thức</span></button>
      <button class="tool" data-a="up" ${idx === 0 ? 'disabled' : ''}>${icon('left')}<span>Lên trước</span></button>
      <button class="tool" data-a="down" ${idx === n - 1 ? 'disabled' : ''}>${icon('right')}<span>Ra sau</span></button>
      <button class="tool danger" data-a="del">${icon('trash')}<span>Xoá</span></button>
    </footer>`;

  const redo = async (msg, sweep = false) => {
    busy.show(msg);
    try { await renderPage(page); await db.putPage(page); doc.updatedAt = Date.now(); await db.putDoc(doc); }
    finally { busy.hide(); }
    render();
    if (sweep) await sweepPages([page.id]);
  };
  const move = async (delta) => {
    const j = idx + delta;
    [doc.pageIds[idx], doc.pageIds[j]] = [doc.pageIds[j], doc.pageIds[idx]];
    doc.updatedAt = Date.now();
    await db.putDoc(doc);
    toast(`Đã chuyển thành trang ${j + 1}`);
    render();
  };
  app.onclick = async (e) => {
    const chip = e.target.closest('[data-f]');
    if (chip) { if (chip.dataset.f !== page.filter) { page.filter = chip.dataset.f; await redo('Đang áp bộ lọc…', true); } return; }
    const fb = e.target.closest('[data-fi]');
    if (fb) {
      const fi = Number(fb.dataset.fi);
      const r = await formulaDialog(page.formulas[fi].latex, { saved: true });
      if (r && r.action === 'delete') { page.formulas.splice(fi, 1); page.ocr = null; }
      else if (r && r.latex) page.formulas[fi].latex = r.latex;
      if (r) { await db.putPage(page); render(); }
      return;
    }
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a === 'prev') return go({ view: 'page', docId: doc.id, pageId: doc.pageIds[idx - 1] }, true);
    if (a === 'next') return go({ view: 'page', docId: doc.id, pageId: doc.pageIds[idx + 1] }, true);
    if (a === 'rotate') { page.rotation = (page.rotation + 90) % 360; return redo('Đang xoay…'); }
    if (a === 'up') return move(-1);
    if (a === 'down') return move(1);
    if (a === 'crop') {
      busy.show('Đang mở ảnh gốc…');
      const pixels = await blobToPixels(page.original, ORIGINAL_MAX);
      busy.hide();
      const res = await cropEditor(pixels, page.corners);
      if (!res) return;
      page.corners = res.corners;
      busy.show('Đang cắt lại…');
      try { await renderPage(page, pixels); await db.putPage(page); } finally { busy.hide(); }
      render();
      return sweepPages([page.id]);
    }
    if (a === 'math') return mathTool(page);
    if (a === 'del') {
      if (!confirm(`Xoá trang ${idx + 1}?`)) return;
      await db.deletePage(doc, page.id);
      if (!doc.pageIds.length) return back();
      return go({ view: 'page', docId: doc.id, pageId: doc.pageIds[Math.min(idx, doc.pageIds.length - 1)] }, true);
    }
  };
  // vuốt ngang để chuyển trang
  const img = $('.page-img', app);
  let sx = null;
  img.addEventListener('touchstart', (e) => { sx = e.touches[0].clientX; }, { passive: true });
  img.addEventListener('touchend', (e) => {
    if (sx == null) return;
    const dx = e.changedTouches[0].clientX - sx; sx = null;
    if (Math.abs(dx) < 60) return;
    const j = dx < 0 ? idx + 1 : idx - 1;
    if (j >= 0 && j < n) go({ view: 'page', docId: doc.id, pageId: doc.pageIds[j] }, true);
  });
  return true;
}

// ---------------------------------------------------------------------------
// Màn hình: Kiểm tra lỗi
// ---------------------------------------------------------------------------
const LEVEL = { error: ['Lỗi', 'err'], warning: ['Cảnh báo', 'warn'], info: ['Lưu ý', 'info'] };

async function viewCheck(my) {
  const doc = await db.getDoc(state.docId);
  if (!doc) { go({ view: 'home' }, true); return null; }
  const pages = await db.getPages(doc);
  if (my !== renderSeq) return null;
  const haveOcr = pages.length > 0 && pages.every((p) => p.ocr);
  const issues = buildReport(pages.map((p) => p.quality), haveOcr ? pages.map((p) => p.ocr) : null);
  const cnt = (l) => issues.filter((i) => i.level === l).length;
  const summary = issues.length
    ? `<div class="summary ${cnt('error') ? 'err' : cnt('warning') ? 'warn' : 'info'}">
        Phát hiện <b>${cnt('error')}</b> lỗi · <b>${cnt('warning')}</b> cảnh báo · <b>${cnt('info')}</b> lưu ý</div>`
    : `<div class="summary ok">${icon('check')} Không phát hiện lỗi. Tài liệu sẵn sàng xuất PDF.</div>`;
  app.innerHTML = `${header('Kiểm tra trước khi xuất', { backBtn: true })}
    <main class="pad">
      ${summary}
      <ul class="issues">${issues.map((it) => `
        <li class="issue ${LEVEL[it.level][1]}" ${it.pageIndex != null ? `data-pi="${it.pageIndex}"` : ''}>
          <span class="tag">${LEVEL[it.level][0]}</span>
          <div><div class="it-title">${esc(it.title)}</div><div class="it-detail">${esc(it.detail)}</div></div>
        </li>`).join('')}</ul>
      ${haveOcr
        ? '<p class="muted">Đã đọc chữ để kiểm tra số trang, dòng chữ khó đọc và từ bị lặp.</p>'
        : `<div class="card">
            <b>Kiểm tra kỹ hơn bằng đọc chữ</b>
            <p class="muted">Đọc chữ tiếng Việt ngay trên máy để phát hiện thiếu trang / sai thứ tự (theo số trang in trên giấy), dòng chữ nhoè và từ bị lặp. Lần đầu tải bộ đọc chữ khoảng 5 MB; mỗi trang mất vài giây.</p>
            <button class="btn ghost" data-a="ocr">Đọc chữ & kiểm tra kỹ</button>
          </div>`}
    </main>
    <footer class="actions">
      <button class="btn ghost" data-a="back">Sửa lại</button>
      <button class="btn primary" data-a="export">${icon('pdf')} ${issues.some((i) => i.level !== 'info') ? 'Vẫn xuất PDF' : 'Xuất PDF'}</button>
    </footer>`;
  app.onclick = async (e) => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a === 'export') return go({ view: 'export', docId: doc.id }, true);
    if (a === 'ocr') {
      const { recognize } = await import('./ocr.js');
      busy.show('Đang tải bộ đọc chữ…');
      try {
        for (let i = 0; i < pages.length; i++) {
          const p = pages[i];
          if (p.ocr) continue;
          busy.update(`Đang đọc chữ trang ${i + 1}/${pages.length}…`, i / pages.length);
          const small = await blobResize(p.processed, 2000, 0.9);
          p.ocr = await recognize(small.blob, (m) => {
            if (m.status === 'recognizing text') busy.update(null, (i + m.progress) / pages.length);
            else if (/load/.test(m.status) && i === 0) busy.update('Đang tải bộ đọc chữ (lần đầu)…', m.progress);
          });
          await db.putPage(p);
        }
      } catch (err) {
        busy.hide();
        alert('Không đọc chữ được: ' + err.message + '\nHãy kiểm tra kết nối mạng ở lần dùng đầu tiên.');
        return;
      }
      busy.hide();
      return render();
    }
    const li = e.target.closest('[data-pi]');
    if (li) go({ view: 'page', docId: doc.id, pageId: doc.pageIds[Number(li.dataset.pi)] });
  };
  return true;
}

// ---------------------------------------------------------------------------
// Màn hình: Xuất PDF
// ---------------------------------------------------------------------------
let lastPdf = null; // { docId, file, url }

function fmtSize(b) { return b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`; }
function safeName(s) { return (s.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'tai-lieu') + '.pdf'; }

async function viewExport(my) {
  const doc = await db.getDoc(state.docId);
  if (!doc) { go({ view: 'home' }, true); return null; }
  if (my !== renderSeq) return null;
  const layout = state.layout || (doc.kind === 'card' ? 'cards' : 'pages');
  const ready = lastPdf && lastPdf.docId === doc.id && lastPdf.stamp === doc.updatedAt && lastPdf.layout === layout ? lastPdf : null;
  const nSheets = layout === 'cards' ? Math.max(1, Math.ceil(doc.pageIds.length / 8)) : doc.pageIds.length;
  app.innerHTML = `${header('Xuất PDF', { backBtn: true })}
    <main class="pad form">
      <label>Tên tệp<input id="f-name" value="${esc(doc.name)}" autocomplete="off"></label>
      <label>Cách đặt ảnh<select id="f-layout">
        <option value="pages" ${layout === 'pages' ? 'selected' : ''}>Mỗi ảnh một trang (văn bản)</option>
        <option value="cards" ${layout === 'cards' ? 'selected' : ''}>Thẻ 2 mặt cùng hàng, đúng cỡ thật (CCCD)</option>
      </select></label>
      <label>Khổ giấy<select id="f-size">${Object.entries(PAGE_SIZES).map(([k, v]) =>
        `<option value="${k}" ${settings.pageSize === k ? 'selected' : ''}>${v.label}</option>`).join('')}</select></label>
      <label>Chất lượng<select id="f-q">${Object.entries(QUALITIES).map(([k, v]) =>
        `<option value="${k}" ${settings.quality === k ? 'selected' : ''}>${v.label}</option>`).join('')}</select></label>
      <p class="muted">${layout === 'cards'
        ? `${doc.pageIds.length} ảnh → ${nSheets} tờ ${settings.pageSize === 'letter' ? 'Letter' : 'A4'} dọc. Mặt trước bên trái, mặt sau bên phải, cùng một hàng; mỗi thẻ 85,6 × 54 mm như thật, tối đa 4 thẻ mỗi tờ.`
        : `${doc.pageIds.length} trang. Trang ngang sẽ được đặt trên khổ giấy ngang.`}</p>
      ${ready ? `<div class="card done">
        <div class="pdf-ok">${icon('pdf')}<div><b>${esc(ready.file.name)}</b><div class="muted">${fmtSize(ready.file.size)} · ${ready.sheets} trang</div></div></div>
        <div class="pdf-actions">
          <button class="btn primary" data-a="share">${icon('share')} Chia sẻ / Lưu vào Tệp</button>
          <a class="btn ghost" href="${ready.url}" download="${esc(ready.file.name)}">${icon('download')} Tải xuống</a>
          <a class="btn ghost" href="${ready.url}" target="_blank" rel="noopener">${icon('print')} Xem & in</a>
        </div></div>` : ''}
      ${doc.kind !== 'card' ? `<button class="btn ghost" data-a="text">${icon('text')} Lấy văn bản (chép chữ / Word)</button>` : ''}
    </main>
    <footer class="actions"><button class="btn ${ready ? 'ghost' : 'primary'} big" data-a="make">${icon('pdf')} ${ready ? 'Tạo lại PDF' : 'Tạo PDF'}</button></footer>`;

  app.onchange = (e) => {
    if (e.target.id === 'f-layout') { state.layout = e.target.value; history.replaceState(state, ''); render(); }
  };
  app.onclick = async (e) => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a === 'text') return go({ view: 'text', docId: doc.id });
    if (a === 'make') {
      const name = $('#f-name').value.trim() || doc.name;
      const pageSize = $('#f-size').value, qk = $('#f-q').value;
      settings.pageSize = pageSize; settings.quality = qk; saveSettings();
      if (name !== doc.name) { doc.name = name; doc.updatedAt = Date.now(); await db.putDoc(doc); }
      const pages = await db.getPages(doc);
      const Q = QUALITIES[qk];
      busy.show('Đang tạo PDF…');
      try {
        const out = [];
        for (let i = 0; i < pages.length; i++) {
          busy.update(`Đang nén trang ${i + 1}/${pages.length}…`, i / pages.length);
          // thẻ chỉ rộng 85,6 mm: 1400 điểm ảnh đã là ~415 dpi
          const r = await blobResize(pages[i].processed, layout === 'cards' ? Math.min(Q.maxSide, 1400) : Q.maxSide, layout === 'cards' ? Math.max(Q.q, 0.85) : Q.q);
          out.push({ jpeg: new Uint8Array(await r.blob.arrayBuffer()), width: r.width, height: r.height });
        }
        busy.update('Đang ghép tệp PDF…', 1);
        let bytes, sheets = out.length;
        if (layout === 'cards') {
          const sh = cardSheets(out, { pageSize });
          sheets = sh.length;
          bytes = buildPdfSheets(sh, { title: name });
        } else bytes = buildPdf(out, { pageSize, title: name });
        const file = new File([bytes], safeName(name), { type: 'application/pdf' });
        if (lastPdf) URL.revokeObjectURL(lastPdf.url);
        lastPdf = { docId: doc.id, stamp: doc.updatedAt, layout, sheets, file, url: URL.createObjectURL(file) };
      } catch (err) {
        alert('Không tạo được PDF: ' + err.message);
      } finally { busy.hide(); }
      return render();
    }
    if (a === 'share' && lastPdf) {
      const data = { files: [lastPdf.file], title: lastPdf.file.name };
      if (navigator.canShare && navigator.canShare(data)) {
        try { await navigator.share(data); } catch (err) { if (err.name !== 'AbortError') alert('Không chia sẻ được: ' + err.message); }
      } else {
        const link = document.createElement('a');
        link.href = lastPdf.url; link.download = lastPdf.file.name;
        document.body.appendChild(link); link.click(); link.remove();
      }
    }
  };
  return true;
}

// ---------------------------------------------------------------------------
// Màn hình: Cài đặt
// ---------------------------------------------------------------------------
async function viewSettings(my) {
  let usage = '';
  try {
    if (navigator.storage && navigator.storage.estimate) {
      const est = await navigator.storage.estimate();
      usage = `Đang dùng ${fmtSize(est.usage || 0)} bộ nhớ máy.`;
    }
  } catch { /* bỏ qua */ }
  if (my !== renderSeq) return null;
  const opt = (obj, cur) => Object.entries(obj).map(([k, v]) => `<option value="${k}" ${cur === k ? 'selected' : ''}>${typeof v === 'string' ? v : v.label}</option>`).join('');
  app.innerHTML = `${header('Cài đặt', { backBtn: true })}
    <main class="pad form">
      <label>Bộ lọc mặc định khi chụp<select data-s="filter">${opt(FILTERS, settings.filter)}</select></label>
      <label>Khổ giấy PDF<select data-s="pageSize">${opt(PAGE_SIZES, settings.pageSize)}</select></label>
      <label>Chất lượng PDF<select data-s="quality">${opt(QUALITIES, settings.quality)}</select></label>
      <label class="switch"><input type="checkbox" data-s="nativeCamera" ${settings.nativeCamera ? 'checked' : ''}>
        <span>Dùng ứng dụng Camera của máy<small>Tắt (khuyên dùng): chụp ngay trong app, khung xanh tự bám mép giấy và tự chụp, chụp liên tục nhiều trang. Bật: ảnh nét hơn trên máy cũ nhưng phải chụp từng trang.</small></span></label>
      <label class="switch"><input type="checkbox" data-s="deskew" ${settings.deskew ? 'checked' : ''}>
        <span>Tự chỉnh thẳng dòng chữ<small>Sau khi làm phẳng theo khung, xoay nhẹ cho các dòng chữ nằm ngang tuyệt đối.</small></span></label>
      <label class="switch"><input type="checkbox" data-s="sweep" ${settings.sweep ? 'checked' : ''}>
        <span>Hiệu ứng quét khi làm sạch<small>Xem ảnh được làm phẳng rồi làm sạch như máy scan. Chạm để bỏ qua.</small></span></label>
      <label class="switch"><input type="checkbox" data-s="checkBeforeExport" ${settings.checkBeforeExport ? 'checked' : ''}>
        <span>Kiểm tra lỗi trước khi xuất PDF<small>Trang mờ, tối, trắng, trùng, khác chiều; đọc chữ để tìm thiếu trang / sai thứ tự.</small></span></label>
      <div class="card">
        <b>Về ứng dụng</b>
        <p class="muted">Scan Văn Phòng bản web ${VERSION}. Ảnh và tài liệu chỉ lưu trên máy này, không gửi lên máy chủ nào. ${usage}</p>
        <p class="muted">Trên iPhone: mở bằng Safari → Chia sẻ → “Thêm vào MH chính” để dùng như ứng dụng và không bị xoá dữ liệu.</p>
      </div>
      <button class="btn danger" data-a="wipe">${icon('trash')} Xoá toàn bộ dữ liệu</button>
    </main>`;
  app.onchange = (e) => {
    const k = e.target.dataset.s;
    if (!k) return;
    settings[k] = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    saveSettings();
    toast('Đã lưu cài đặt', 1200);
  };
  app.onclick = async (e) => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a === 'wipe' && confirm('Xoá TẤT CẢ tài liệu đã quét trên máy này?')) {
      for (const d of await db.listDocs()) await db.deleteDoc(d);
      toast('Đã xoá toàn bộ');
      go({ view: 'home' }, true);
    }
  };
  return true;
}

// ---------------------------------------------------------------------------
// Hiệu ứng quét: ảnh chụp → làm phẳng theo khung → thanh sáng quét qua làm sạch
// ---------------------------------------------------------------------------
async function sweepPages(ids) {
  if (!settings.sweep || !ids || !ids.length) return;
  const list = ids.filter((id) => sweepBefore.has(id)).slice(-3);
  if (!list.length) return;
  const el = document.createElement('div');
  el.className = 'sweep';
  el.innerHTML = `<div class="sw-stage">
      <img class="sw-orig" alt=""><svg class="sw-quad"></svg>
      <img class="sw-before" alt=""><img class="sw-after" alt=""><div class="sw-bar"></div>
    </div>
    <div class="sw-cap"><b class="sw-step">Đang làm phẳng theo khung…</b><span class="sw-n"></span></div>
    <button class="btn ghost light sw-skip">Bỏ qua</button>`;
  document.body.appendChild(el);
  let skipped = false, wake = null;
  const sleep = (ms) => new Promise((r) => { if (skipped) return r(); const t = setTimeout(r, ms); wake = () => { clearTimeout(t); r(); }; });
  el.addEventListener('click', () => { skipped = true; if (wake) wake(); });
  const $s = (q) => $(q, el);
  const stage = $s('.sw-stage');
  const loaded = (im, src) => new Promise((r) => { im.onload = r; im.onerror = r; im.src = src; });
  const urls = [];
  const url = (b) => { const u = URL.createObjectURL(b); urls.push(u); return u; };
  const fit = (w, h) => {
    const r = stage.getBoundingClientRect();
    const s = Math.min(r.width / w, r.height / h);
    return { x: (r.width - w * s) / 2, y: (r.height - h * s) / 2, w: w * s, h: h * s, s };
  };
  const place = (im, box) => Object.assign(im.style, { left: `${box.x}px`, top: `${box.y}px`, width: `${box.w}px`, height: `${box.h}px` });
  try {
    for (let k = 0; k < list.length && !skipped; k++) {
      const page = await db.getPage(list[k]);
      if (!page) continue;
      el.classList.remove('flat', 'clean', 'done');
      $s('.sw-n').textContent = list.length > 1 ? ` (${k + 1}/${list.length})` : '';
      $s('.sw-step').textContent = 'Tìm khung & làm phẳng…';
      const orig = $s('.sw-orig'), before = $s('.sw-before'), after = $s('.sw-after');
      await Promise.all([loaded(orig, url(page.original)), loaded(before, url(sweepBefore.get(page.id))), loaded(after, url(page.processed))]);
      const ob = fit(orig.naturalWidth, orig.naturalHeight);
      place(orig, ob);
      const pb = fit(after.naturalWidth || 1, after.naturalHeight || 1);
      place(before, pb); place(after, pb);
      const bar = $s('.sw-bar');
      Object.assign(bar.style, { left: `${pb.x}px`, width: `${pb.w}px` });
      bar.style.setProperty('--y0', `${pb.y}px`); bar.style.setProperty('--h', `${pb.h}px`);
      const r = stage.getBoundingClientRect();
      const svg = $s('.sw-quad');
      svg.setAttribute('width', r.width); svg.setAttribute('height', r.height);
      const pts = page.corners.map(([x, y]) => `${ob.x + x * ob.s},${ob.y + y * ob.s}`).join(' ');
      svg.innerHTML = `<polygon points="${pts}"/>`;
      void el.offsetWidth;
      await sleep(650);
      el.classList.add('flat');
      $s('.sw-step').textContent = page.skew ? `Làm phẳng, chỉnh thẳng ${Math.abs(page.skew).toFixed(1)}°…` : 'Làm phẳng…';
      await sleep(600);
      el.classList.add('clean');
      $s('.sw-step').textContent = 'Làm sạch nền, làm rõ chữ…';
      await sleep(1100);
      el.classList.add('done');
      $s('.sw-step').textContent = '✓ Xong';
      await sleep(450);
    }
  } finally {
    el.remove();
    urls.forEach((u) => URL.revokeObjectURL(u));
    for (const id of list) sweepBefore.delete(id);
  }
}

// ---------------------------------------------------------------------------
// Lấy văn bản: đọc chữ mọi trang → sửa → sao chép / chia sẻ / .txt / Word
// ---------------------------------------------------------------------------
function composeText(pages) {
  return pages.map((p, i) => {
    const parts = [];
    if (pages.length > 1) parts.push(`——— Trang ${i + 1} ———`);
    const fs = (p.formulas || []).map((f) => ({ text: `$$ ${f.latex} $$`, y: f.box ? f.box.y + f.box.h / 2 : 2, box: f.box }));
    const paras = p.ocr && p.ocr.paras;
    if (paras && paras.length) {
      // đoạn chữ và công thức xếp theo vị trí từ trên xuống; bỏ đoạn nằm trong vùng công thức
      const inFormula = (q) => fs.some((f) => f.box && (q.y0 + q.y1) / 2 > f.box.y && (q.y0 + q.y1) / 2 < f.box.y + f.box.h);
      const items = paras.filter((q) => !inFormula(q)).map((q) => ({ text: q.text.replace(/\n+/g, '\n'), y: (q.y0 + q.y1) / 2 }));
      parts.push(...items.concat(fs).sort((a, b) => a.y - b.y).map((x) => x.text));
    } else {
      parts.push(((p.ocr && p.ocr.text) || '').replace(/\n{3,}/g, '\n\n').trim());
      parts.push(...fs.map((f) => f.text));
    }
    return parts.filter(Boolean).join('\n\n');
  }).join('\n\n');
}

async function ocrPages(pages) {
  const { recognize } = await import('./ocr.js');
  busy.show('Đang tải bộ đọc chữ…');
  try {
    for (let i = 0; i < pages.length; i++) {
      const p = pages[i];
      if (p.ocr) continue;
      busy.update(`Đang đọc chữ trang ${i + 1}/${pages.length}…`, i / pages.length);
      const small = await blobResize(p.processed, 2000, 0.9);
      if (p.formulas && p.formulas.length) small.blob = await maskFormulas(small.blob, p.formulas);
      p.ocr = await recognize(small.blob, (m) => {
        if (m.status === 'recognizing text') busy.update(null, (i + m.progress) / pages.length);
        else if (/load/.test(m.status) && i === 0) busy.update('Đang tải bộ đọc chữ (lần đầu)…', m.progress);
      });
      await db.putPage(p);
    }
  } finally { busy.hide(); }
}

/** Tô trắng vùng công thức để bộ đọc chữ không đọc nhầm thành ký tự rác. */
async function maskFormulas(blob, formulas) {
  const im = await loadImg(blob);
  const c = canvasOf(im.naturalWidth, im.naturalHeight);
  const ctx = c.getContext('2d');
  ctx.drawImage(im, 0, 0);
  ctx.fillStyle = '#fff';
  for (const f of formulas) if (f.box) ctx.fillRect(f.box.x * c.width - 4, f.box.y * c.height - 4, f.box.w * c.width + 8, f.box.h * c.height + 8);
  const out = await canvasToJpeg(c, 0.9);
  freeCanvas(c);
  return out;
}

function download(blob, name) {
  const u = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = u; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 4000);
}

function wordHtml(title, text) {
  const body = text.split(/\n{2,}/).map((para) => {
    const t = para.trim();
    if (/^———.*———$/.test(t)) return `<p class="pg">${esc(t.replace(/—/g, '').trim())}</p>`;
    if (/^\$\$[\s\S]*\$\$$/.test(t)) return `<p class="math">${esc(t)}</p>`;
    return `<p>${esc(t).replace(/\n/g, '<br>')}</p>`;
  }).join('\n');
  return `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>body{font-family:"Times New Roman",serif;font-size:13pt;line-height:1.5}p{margin:0 0 8pt}.pg{color:#888;font-size:10pt;text-align:center;margin-top:16pt}.math{font-family:Consolas,monospace;color:#1a237e}</style></head><body>${body}</body></html>`;
}

async function viewText(my) {
  const doc = await db.getDoc(state.docId);
  if (!doc) { go({ view: 'home' }, true); return null; }
  const pages = await db.getPages(doc);
  if (my !== renderSeq) return null;
  const missing = pages.filter((p) => !p.ocr).length;
  if (missing && !state.ocrTried) {
    state.ocrTried = true; history.replaceState(state, '');
    app.innerHTML = `${header('Lấy văn bản', { backBtn: true })}<main class="pad"></main>`;
    try { await ocrPages(pages); doc.text = null; await db.putDoc(doc); } catch (err) {
      alert('Không đọc chữ được: ' + err.message + '\nLần đầu cần có mạng để tải bộ đọc chữ (~5 MB).');
    }
    if (my === renderSeq) render();
    return null;
  }
  const text = doc.text != null ? doc.text : composeText(pages);
  app.innerHTML = `${header('Lấy văn bản', { backBtn: true })}
    <main class="pad text-view">
      ${missing ? `<div class="card"><b>Còn ${missing} trang chưa đọc chữ.</b>
        <button class="btn ghost" data-a="ocr">Đọc chữ các trang còn lại</button></div>` : ''}
      <p class="muted">Chữ tiếng Việt đọc ngay trên máy. Hãy soát lại chỗ sai trước khi dùng. Công thức đã đọc ở màn hình trang nằm trong <code>$$ … $$</code> (LaTeX).</p>
      <textarea id="t-text" spellcheck="false">${esc(text)}</textarea>
      <div class="row-btns">
        <button class="btn ghost" data-a="reset">Đọc lại từ ảnh</button>
        <span class="muted small" id="t-count"></span>
      </div>
    </main>
    <footer class="actions grid4">
      <button class="btn ghost" data-a="copy">${icon('copy')} Sao chép</button>
      <button class="btn ghost" data-a="txt">${icon('download')} .txt</button>
      <button class="btn ghost" data-a="word">${icon('download')} Word</button>
      <button class="btn primary" data-a="share">${icon('share')} Chia sẻ</button>
    </footer>`;
  const ta = $('#t-text');
  const count = () => { $('#t-count').textContent = `${ta.value.trim() ? ta.value.trim().split(/\s+/).length : 0} từ`; };
  count();
  let saveT = null;
  ta.addEventListener('input', () => {
    count();
    clearTimeout(saveT);
    saveT = setTimeout(async () => { doc.text = ta.value; await db.putDoc(doc); }, 600);
  });
  const base = (doc.name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'van-ban');
  app.onclick = async (e) => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a === 'ocr') { state.ocrTried = false; return render(); }
    if (a === 'reset') {
      if (!confirm('Bỏ các chỗ đã sửa và đọc lại chữ từ ảnh?')) return;
      for (const p of pages) { p.ocr = null; await db.putPage(p); }
      doc.text = null; await db.putDoc(doc);
      state.ocrTried = false; return render();
    }
    if (a === 'copy') {
      try { await navigator.clipboard.writeText(ta.value); toast('Đã sao chép văn bản'); } catch {
        ta.select(); document.execCommand('copy'); toast('Đã sao chép văn bản');
      }
    }
    if (a === 'txt') download(new Blob(['\ufeff' + ta.value], { type: 'text/plain;charset=utf-8' }), base + '.txt');
    if (a === 'word') download(new Blob(['\ufeff' + wordHtml(doc.name, ta.value)], { type: 'application/msword' }), base + '.doc');
    if (a === 'share') {
      const file = new File([ta.value], base + '.txt', { type: 'text/plain' });
      try {
        if (navigator.canShare && navigator.canShare({ files: [file] })) await navigator.share({ files: [file], title: doc.name });
        else if (navigator.share) await navigator.share({ text: ta.value, title: doc.name });
        else download(file, file.name);
      } catch (err) { if (err.name !== 'AbortError') alert('Không chia sẻ được: ' + err.message); }
    }
  };
  return true;
}

// ---------------------------------------------------------------------------
// Công thức toán → LaTeX (chạy trên máy, tải mô hình ~34 MB lần đầu)
// ---------------------------------------------------------------------------
let mathWorker = null;
const mathWaiting = new Map();
function readFormula(img, onProgress) {
  if (!mathWorker) {
    mathWorker = new Worker(new URL('./math-worker.js', import.meta.url), { type: 'module' });
    mathWorker.onmessage = (e) => {
      const w = mathWaiting.get(e.data.id);
      if (!w) return;
      if (e.data.progress) { w.onProgress && w.onProgress(e.data.progress); return; }
      mathWaiting.delete(e.data.id);
      if (e.data.error) w.reject(new Error(e.data.error)); else w.resolve(e.data.result);
    };
    mathWorker.onerror = (e) => {
      for (const w of mathWaiting.values()) w.reject(new Error(e.message || 'Máy không chạy được bộ đọc công thức'));
      mathWaiting.clear();
      mathWorker = null;
    };
  }
  const id = ++seq;
  return new Promise((resolve, reject) => {
    mathWaiting.set(id, { resolve, reject, onProgress });
    mathWorker.postMessage({ id, img }, [img.data.buffer]);
  });
}

let katexP = null;
function loadKatex() {
  if (!katexP) {
    katexP = new Promise((resolve, reject) => {
      const l = document.createElement('link');
      l.rel = 'stylesheet'; l.href = 'vendor/katex/katex.min.css';
      document.head.appendChild(l);
      const sc = document.createElement('script');
      sc.src = 'vendor/katex/katex.min.js';
      sc.onload = () => resolve(window.katex);
      sc.onerror = () => { katexP = null; reject(new Error('Không tải được KaTeX')); };
      document.head.appendChild(sc);
    });
  }
  return katexP;
}

function formulaDialog(latex, { saved = false, votes = 0, tries = 0 } = {}) {
  return new Promise((resolve) => {
    const el = document.createElement('div');
    el.className = 'sheet-bg';
    el.innerHTML = `<div class="sheet formula-sheet">
      <div class="sheet-title">Công thức (LaTeX)</div>
      <div class="f-preview"></div>
      <textarea class="f-src" spellcheck="false" autocapitalize="off" autocomplete="off">${esc(latex)}</textarea>
      <p class="muted small">${tries ? (votes >= 3 ? 'Độ tin cậy: cao. ' : votes === 2 ? 'Độ tin cậy: khá. ' : 'Hãy soát lại kỹ so với bản gốc. ') : ''}Sửa mã ở trên, bản xem trước cập nhật ngay.</p>
      <div class="row-btns">
        <button class="btn ghost" data-f="copy">${icon('copy')} Sao chép</button>
        <button class="btn primary" data-f="save">${icon('check')} ${saved ? 'Lưu' : 'Lưu vào trang'}</button>
      </div>
      ${saved ? '<button class="sheet-btn danger" data-f="delete">Xoá công thức này</button>' : ''}
      <button class="sheet-btn cancel" data-f="cancel">Đóng</button></div>`;
    document.body.appendChild(el);
    const src = $('.f-src', el), pv = $('.f-preview', el);
    const show = async () => {
      try {
        const k = await loadKatex();
        k.render(src.value, pv, { displayMode: true, throwOnError: false, strict: 'ignore' });
      } catch { pv.textContent = src.value; }
    };
    show();
    src.addEventListener('input', show);
    el.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-f]');
      if (!b && e.target !== el) return;
      const f = b ? b.dataset.f : 'cancel';
      if (f === 'copy') {
        try { await navigator.clipboard.writeText(src.value); } catch { src.select(); document.execCommand('copy'); }
        toast('Đã sao chép mã LaTeX');
        return;
      }
      el.remove();
      if (f === 'save') resolve({ action: 'save', latex: src.value.trim() });
      else if (f === 'delete') resolve({ action: 'delete' });
      else resolve(null);
    });
  });
}

/** Khoanh vùng công thức trên trang đã quét rồi đọc thành LaTeX. */
function mathTool(page) {
  const el = document.createElement('div');
  el.className = 'crop mtool';
  el.innerHTML = `
    <div class="crop-top">
      <button class="tbtn" data-a="cancel">Huỷ</button>
      <div class="crop-hint">Kéo tay khoanh gọn một công thức</div>
    </div>
    <div class="crop-stage"><img class="crop-img" alt=""><div class="m-sel" hidden></div></div>
    <div class="crop-bottom">
      <button class="btn primary" data-a="read" disabled>${icon('sigma')} Đọc thành LaTeX</button>
    </div>`;
  document.body.appendChild(el);
  const stage = $('.crop-stage', el), im = $('.crop-img', el), sel = $('.m-sel', el);
  const u = URL.createObjectURL(page.processed);
  im.src = u;
  let box = { x: 0, y: 0, w: 0, h: 0, s: 1 };
  let rect = null; // theo toạ độ ảnh
  const layout = () => {
    if (!im.naturalWidth) return;
    const r = stage.getBoundingClientRect();
    const s = Math.min((r.width - 24) / im.naturalWidth, (r.height - 24) / im.naturalHeight);
    box = { s, w: im.naturalWidth * s, h: im.naturalHeight * s, x: (r.width - im.naturalWidth * s) / 2, y: (r.height - im.naturalHeight * s) / 2 };
    Object.assign(im.style, { left: `${box.x}px`, top: `${box.y}px`, width: `${box.w}px`, height: `${box.h}px` });
    drawSel();
  };
  const drawSel = () => {
    sel.hidden = !rect;
    if (!rect) return;
    Object.assign(sel.style, { left: `${box.x + rect.x * box.s}px`, top: `${box.y + rect.y * box.s}px`, width: `${rect.w * box.s}px`, height: `${rect.h * box.s}px` });
  };
  im.onload = layout;
  const ro = new ResizeObserver(layout);
  ro.observe(stage);
  const toImg = (e) => {
    const r = stage.getBoundingClientRect();
    return [Math.max(0, Math.min(im.naturalWidth, (e.clientX - r.left - box.x) / box.s)), Math.max(0, Math.min(im.naturalHeight, (e.clientY - r.top - box.y) / box.s))];
  };
  let start = null;
  stage.addEventListener('pointerdown', (e) => { start = toImg(e); rect = null; drawSel(); stage.setPointerCapture(e.pointerId); e.preventDefault(); });
  stage.addEventListener('pointermove', (e) => {
    if (!start) return;
    const p = toImg(e);
    rect = { x: Math.min(start[0], p[0]), y: Math.min(start[1], p[1]), w: Math.abs(p[0] - start[0]), h: Math.abs(p[1] - start[1]) };
    drawSel();
  });
  const end = () => {
    if (!start) return;
    start = null;
    if (rect && (rect.w * box.s < 12 || rect.h * box.s < 8)) rect = null;
    drawSel();
    $('[data-a="read"]', el).disabled = !rect;
  };
  stage.addEventListener('pointerup', end);
  stage.addEventListener('pointercancel', end);
  const close = () => { ro.disconnect(); URL.revokeObjectURL(u); el.remove(); };
  el.addEventListener('click', async (e) => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a === 'cancel') return close();
    if (a !== 'read' || !rect) return;
    // cắt vùng đã khoanh (thêm lề nhỏ)
    const pad = Math.round(Math.min(rect.w, rect.h) * 0.08);
    const x0 = Math.max(0, Math.floor(rect.x - pad)), y0 = Math.max(0, Math.floor(rect.y - pad));
    const x1 = Math.min(im.naturalWidth, Math.ceil(rect.x + rect.w + pad)), y1 = Math.min(im.naturalHeight, Math.ceil(rect.y + rect.h + pad));
    const c = canvasOf(x1 - x0, y1 - y0);
    const ctx = c.getContext('2d');
    ctx.drawImage(im, x0, y0, c.width, c.height, 0, 0, c.width, c.height);
    const d = ctx.getImageData(0, 0, c.width, c.height);
    freeCanvas(c);
    const norm = { x: rect.x / im.naturalWidth, y: rect.y / im.naturalHeight, w: rect.w / im.naturalWidth, h: rect.h / im.naturalHeight };
    busy.show('Đang chuẩn bị bộ đọc công thức…');
    let res;
    try {
      res = await readFormula({ width: d.width, height: d.height, data: d.data }, ({ stage: st, p }) => {
        if (st === 'đang đọc') busy.update('Đang đọc công thức…', p);
        else busy.update(`Đang tải ${st} (chỉ lần đầu)…`, p);
      });
    } catch (err) {
      busy.hide();
      alert('Không đọc được công thức: ' + err.message +
        '\n\nLần đầu cần có mạng để tải bộ đọc (~34 MB). Trên iPhone cần iOS 16.4 trở lên.');
      return;
    }
    busy.hide();
    if (!res.latex) { toast('Không thấy công thức trong vùng đã khoanh. Hãy khoanh sát hơn.'); return; }
    const r = await formulaDialog(res.latex, { votes: res.votes, tries: res.tries });
    if (r && r.action === 'save' && r.latex) {
      page.formulas = [...(page.formulas || []), { latex: r.latex, box: norm }];
      page.ocr = null; // đọc chữ lại, bỏ vùng công thức
      await db.putPage(page);
      const doc = await db.getDoc(page.docId);
      if (doc && doc.text != null) { doc.text = null; await db.putDoc(doc); }
      close();
      toast('Đã lưu công thức vào trang (có trong “Lấy văn bản”)');
      render();
    }
  });
}

// ---------------------------------------------------------------------------
// Khởi động
// ---------------------------------------------------------------------------
(async function start() {
  await loadSettings();
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  history.replaceState({ view: 'home' }, '');
  state = { view: 'home' };
  render();
  if ('serviceWorker' in navigator && location.protocol !== 'file:' && !/[?&]nosw/.test(location.search)) {
    navigator.serviceWorker.register('sw.js').catch((err) => console.warn('SW', err));
  }
})();

// cho kiểm thử tự động
window.__svp = { db, work, settings, renderPage, sweepBefore };
