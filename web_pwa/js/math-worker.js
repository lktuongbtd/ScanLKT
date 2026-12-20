// Đọc công thức toán từ ảnh → mã LaTeX, chạy ngay trên máy (onnxruntime-web).
// Mô hình: LaTeX-OCR (pix2tex, MIT) bản ONNX của RapidLaTeXOCR (Apache-2.0), đã nén int8.
import * as ort from '../vendor/ort/ort.wasm.min.mjs';

const BASE = new URL('../vendor/', import.meta.url).href;
ort.env.wasm.wasmPaths = BASE + 'ort/';
ort.env.wasm.numThreads = 1;

const MAX_W = 672, MAX_H = 192;
const MEAN = 0.7931 * 255, STD = 0.1738 * 255;
const BOS = 1, EOS = 2, MAX_LEN = 300;
const TARGET_GLYPH = 8;
const SCALES = [0.95, 0.82, 1.1, 0.7, 1.25];

let enc = null, dec = null, vocab = null, loading = null;

async function fetchProgress(url, onProgress, label) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Không tải được ${label} (${res.status})`);
  const total = Number(res.headers.get('content-length')) || 0;
  if (!res.body || !total) return new Uint8Array(await res.arrayBuffer());
  const reader = res.body.getReader();
  const chunks = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value); got += value.length;
    onProgress && onProgress(label, got / total);
  }
  const out = new Uint8Array(got);
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}

async function load(onProgress) {
  if (enc) return;
  if (!loading) {
    loading = (async () => {
      const opts = { executionProviders: ['wasm'], graphOptimizationLevel: 'all' };
      vocab = await (await fetch(BASE + 'math/vocab.json')).json();
      const e = await fetchProgress(BASE + 'math/encoder.onnx', onProgress, 'bộ mã hoá ảnh');
      enc = await ort.InferenceSession.create(e, opts);
      const d = await fetchProgress(BASE + 'math/decoder.onnx', onProgress, 'bộ giải mã LaTeX');
      dec = await ort.InferenceSession.create(d, opts);
    })();
    loading.catch(() => { loading = null; });
  }
  await loading;
}

// ---------------------------------------------------------------------------
// Tiền xử lý (giống pix2tex): ảnh xám, chữ đen nền trắng, cắt sát, cỡ chữ chuẩn
// ---------------------------------------------------------------------------
function toGray(img) {
  const { width: w, height: h, data } = img;
  const g = new Float32Array(w * h);
  let mn = 255, mx = 0;
  for (let p = 0, i = 0; p < g.length; p++, i += 4) {
    const v = (data[i] * 299 + data[i + 1] * 587 + data[i + 2] * 114) / 1000;
    g[p] = v; if (v < mn) mn = v; if (v > mx) mx = v;
  }
  const r = Math.max(1, mx - mn);
  let sum = 0;
  for (let p = 0; p < g.length; p++) { g[p] = ((g[p] - mn) / r) * 255; sum += g[p]; }
  if (sum / g.length <= 128) for (let p = 0; p < g.length; p++) g[p] = 255 - g[p]; // chữ sáng trên nền tối
  return { w, h, g };
}

function cropInk({ w, h, g }) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (g[y * w + x] < 128) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  if (x1 < 0) return null;
  const cw = x1 - x0 + 1, ch = y1 - y0 + 1;
  const out = new Float32Array(cw * ch);
  for (let y = 0; y < ch; y++) out.set(g.subarray((y + y0) * w + x0, (y + y0) * w + x0 + cw), y * cw);
  return { w: cw, h: ch, g: out };
}

/** Chiều cao ký tự tiêu biểu: trung vị chiều cao các vùng mực, có trọng số theo diện tích. */
function glyphHeight({ w, h, g }) {
  const lab = new Int32Array(w * h).fill(-1);
  const comps = [];
  const stack = new Int32Array(w * h);
  for (let p0 = 0; p0 < w * h; p0++) {
    if (g[p0] >= 128 || lab[p0] >= 0) continue;
    let top = 0, area = 0, ymin = h, ymax = 0;
    stack[top++] = p0; lab[p0] = comps.length;
    while (top) {
      const p = stack[--top];
      const x = p % w, y = (p / w) | 0;
      area++; if (y < ymin) ymin = y; if (y > ymax) ymax = y;
      for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1]) {
        if (q >= 0 && g[q] < 128 && lab[q] < 0) { lab[q] = comps.length; stack[top++] = q; }
      }
    }
    comps.push({ hgt: ymax - ymin + 1, area });
  }
  if (!comps.length) return 20;
  comps.sort((a, b) => a.hgt - b.hgt);
  const total = comps.reduce((s, c) => s + c.area, 0);
  let acc = 0;
  for (const c of comps) { acc += c.area; if (acc >= total / 2) return c.hgt; }
  return comps[comps.length - 1].hgt;
}

function resize({ w, h, g }, nw, nh) {
  nw = Math.max(1, Math.round(nw)); nh = Math.max(1, Math.round(nh));
  const out = new Float32Array(nw * nh);
  const sx = w / nw, sy = h / nh;
  if (sx >= 1 && sy >= 1) {
    // thu nhỏ: lấy trung bình vùng
    for (let y = 0; y < nh; y++) {
      const ya = y * sy, yb = ya + sy;
      for (let x = 0; x < nw; x++) {
        const xa = x * sx, xb = xa + sx;
        let s = 0, a = 0;
        for (let yy = Math.floor(ya); yy < Math.ceil(yb); yy++) {
          const wy = Math.min(yb, yy + 1) - Math.max(ya, yy);
          for (let xx = Math.floor(xa); xx < Math.ceil(xb); xx++) {
            const wx = Math.min(xb, xx + 1) - Math.max(xa, xx);
            s += g[Math.min(h - 1, yy) * w + Math.min(w - 1, xx)] * wx * wy; a += wx * wy;
          }
        }
        out[y * nw + x] = s / a;
      }
    }
  } else {
    for (let y = 0; y < nh; y++) {
      const fy = Math.min(h - 1, Math.max(0, (y + 0.5) * sy - 0.5)), y0 = fy | 0, y1 = Math.min(h - 1, y0 + 1), ty = fy - y0;
      for (let x = 0; x < nw; x++) {
        const fx = Math.min(w - 1, Math.max(0, (x + 0.5) * sx - 0.5)), x0 = fx | 0, x1 = Math.min(w - 1, x0 + 1), tx = fx - x0;
        out[y * nw + x] = (g[y0 * w + x0] * (1 - tx) + g[y0 * w + x1] * tx) * (1 - ty) + (g[y1 * w + x0] * (1 - tx) + g[y1 * w + x1] * tx) * ty;
      }
    }
  }
  return { w: nw, h: nh, g: out };
}

function toTensor(src) {
  // chuẩn hoá lại độ tương phản rồi cắt sát lần nữa
  let mn = 255, mx = 0;
  for (const v of src.g) { if (v < mn) mn = v; if (v > mx) mx = v; }
  const r = Math.max(1, mx - mn);
  const g2 = src.g.map((v) => ((v - mn) / r) * 255);
  let im = cropInk({ w: src.w, h: src.h, g: g2 });
  if (!im) return null;
  if (im.w > MAX_W || im.h > MAX_H) {
    const k = Math.min(MAX_W / im.w, MAX_H / im.h);
    im = resize(im, im.w * k, im.h * k);
  }
  const W = Math.max(32, Math.ceil(im.w / 32) * 32), H = Math.max(32, Math.ceil(im.h / 32) * 32);
  const t = new Float32Array(W * H).fill((255 - MEAN) / STD);
  for (let y = 0; y < im.h; y++) for (let x = 0; x < im.w; x++) t[y * W + x] = (im.g[y * im.w + x] - MEAN) / STD;
  return new ort.Tensor('float32', t, [1, 1, H, W]);
}

// ---------------------------------------------------------------------------
// Giải mã
// ---------------------------------------------------------------------------
async function decode(input) {
  const { output: ctx } = await enc.run({ input });
  const toks = [BOS];
  let lp = 0;
  for (let step = 0; step < MAX_LEN; step++) {
    const n = toks.length;
    const x = new ort.Tensor('int64', BigInt64Array.from(toks, (t) => BigInt(t)), [1, n]);
    const mask = new ort.Tensor('bool', new Uint8Array(n).fill(1), [1, n]);
    const { output } = await dec.run({ x, mask, context: ctx });
    const V = output.dims[2];
    const logits = output.data.subarray((n - 1) * V, n * V);
    let best = 0, m = -Infinity;
    for (let i = 0; i < V; i++) if (logits[i] > m) { m = logits[i]; best = i; }
    let se = 0;
    for (let i = 0; i < V; i++) se += Math.exp(logits[i] - m);
    lp += -Math.log(se);
    toks.push(best);
    if (best === EOS) break;
    // vòng lặp vô tận (lặp lại một mẫu) → dừng sớm
    if (n > 60 && toks.slice(-12).join() === toks.slice(-24, -12).join()) break;
  }
  const text = toks.map((t) => vocab[t] || '').join('')
    .replace(/Ġ/g, ' ').replace(/\[(EOS|BOS|PAD)\]/g, '').trim();
  return { text: postProcess(text), score: lp / toks.length };
}

/** Bỏ khoảng trắng thừa trong LaTeX (giống pix2tex) và chuẩn hoá vài lệnh. */
export function postProcess(s) {
  const textReg = /(\\(operatorname|mathrm|text|mathbf)\s?\*? \{.*?\})/g;
  s = s.replace(textReg, (m) => m.replace(/ /g, ''));
  const letter = '[a-zA-Z]', noletter = '[\\W_^\\d]';
  for (let i = 0; i < 50; i++) {
    let news = s.replace(new RegExp(`(?!\\\\ )(${noletter})\\s+?(${noletter})`, 'g'), '$1$2');
    news = news.replace(new RegExp(`(?!\\\\ )(${noletter})\\s+?(${letter})`, 'g'), '$1$2');
    news = news.replace(new RegExp(`(${letter})\\s+?(${noletter})`, 'g'), '$1$2');
    if (news === s) break;
    s = news;
  }
  return s
    .replace(/\\(textstyle|scriptstyle|displaystyle)\s*/g, '')
    .replace(/\\operatorname\*?\{(lim|max|min|sup|inf|det|gcd)\}/g, '\\$1')
    .trim();
}

async function recognize(img, onProgress) {
  await load(onProgress);
  const g = toGray(img);
  const crop = cropInk(g);
  if (!crop) throw new Error('Vùng chọn không có chữ/công thức');
  const base = TARGET_GLYPH / glyphHeight(crop);
  const results = [];
  const votes = new Map();
  // so khớp bỏ qua khoảng trắng và ngoặc nhọn thừa ({x} và x là một)
  const keyOf = (t) => t.replace(/[\s{}]+/g, '');
  for (let i = 0; i < SCALES.length; i++) {
    onProgress && onProgress('đang đọc', i / SCALES.length);
    const k = base * SCALES[i];
    const t = toTensor(resize(crop, crop.w * k, crop.h * k));
    if (!t) continue;
    const r = await decode(t);
    if (!r.text) continue;
    results.push(r);
    const key = keyOf(r.text);
    votes.set(key, (votes.get(key) || 0) + 1);
    if (votes.get(key) >= 3) break; // đã đủ đa số
  }
  if (!results.length) throw new Error('Không đọc được công thức');
  results.sort((a, b) => (votes.get(keyOf(b.text)) - votes.get(keyOf(a.text))) || (b.score - a.score));
  const best = results[0];
  return { latex: best.text, votes: votes.get(keyOf(best.text)), tries: results.length };
}

self.onmessage = async (e) => {
  const { id, img } = e.data;
  try {
    const r = await recognize(img, (stage, p) => self.postMessage({ id, progress: { stage, p } }));
    self.postMessage({ id, result: r });
  } catch (err) {
    self.postMessage({ id, error: String((err && err.message) || err) });
  }
};
