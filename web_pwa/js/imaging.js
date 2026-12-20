// Xử lý ảnh thuần JavaScript (chạy trong Web Worker và trong Node để test).
// Ảnh được biểu diễn là { width, height, data: Uint8ClampedArray RGBA }.

export const FILTERS = {
  original: 'Ảnh gốc',
  auto: 'Tự động làm đẹp',
  gray: 'Xám rõ nét',
  bw: 'Đen trắng',
  photo: 'Màu rõ (thẻ, ảnh)',
};

export const MAX_SIDE = 2800;

const lum = (r, g, b) => ((r * 299 + g * 587 + b * 114) / 1000) | 0;

export function makeImage(width, height) {
  return { width, height, data: new Uint8ClampedArray(width * height * 4) };
}

// ---------------------------------------------------------------------------
// Thu nhỏ (trung bình vùng)
// ---------------------------------------------------------------------------
export function downscale(img, maxSide) {
  const { width: w, height: h } = img;
  const s = Math.min(1, maxSide / Math.max(w, h));
  if (s >= 1) return img;
  const nw = Math.max(1, Math.round(w * s)), nh = Math.max(1, Math.round(h * s));
  const out = makeImage(nw, nh);
  const acc = new Float64Array(nw * nh * 4);
  const cnt = new Uint32Array(nw * nh);
  const src = img.data;
  for (let y = 0; y < h; y++) {
    const ny = Math.min(nh - 1, ((y * nh) / h) | 0);
    for (let x = 0; x < w; x++) {
      const nx = Math.min(nw - 1, ((x * nw) / w) | 0);
      const o = ny * nw + nx, i = (y * w + x) * 4;
      acc[o * 4] += src[i]; acc[o * 4 + 1] += src[i + 1]; acc[o * 4 + 2] += src[i + 2];
      cnt[o]++;
    }
  }
  for (let o = 0; o < nw * nh; o++) {
    const c = cnt[o] || 1;
    out.data[o * 4] = acc[o * 4] / c;
    out.data[o * 4 + 1] = acc[o * 4 + 1] / c;
    out.data[o * 4 + 2] = acc[o * 4 + 2] / c;
    out.data[o * 4 + 3] = 255;
  }
  return out;
}

export function rotate(img, deg) {
  deg = ((deg % 360) + 360) % 360;
  if (deg === 0) return img;
  const { width: w, height: h, data } = img;
  const nw = deg === 180 ? w : h, nh = deg === 180 ? h : w;
  const out = makeImage(nw, nh);
  const o32 = new Uint32Array(out.data.buffer), s32 = new Uint32Array(data.buffer, data.byteOffset, w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let nx, ny;
      if (deg === 90) { nx = h - 1 - y; ny = x; }
      else if (deg === 180) { nx = w - 1 - x; ny = h - 1 - y; }
      else { nx = y; ny = w - 1 - x; }
      o32[ny * nw + nx] = s32[y * w + x];
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Tự nhận khung tờ giấy
// ---------------------------------------------------------------------------

/** Trả về 4 góc [tl, tr, br, bl] theo toạ độ ảnh gốc, và độ tin cậy 0–1. */
export function detectDocument(img, { refine = true, workSize = 420, minArea = 0.04, textFallback = true } = {}) {
  const small = downscale(img, workSize);
  const { width: w, height: h, data } = small;
  const sx = img.width / w, sy = img.height / h;
  const n = w * h;
  let gray = new Float32Array(n);
  for (let p = 0, i = 0; p < n; p++, i += 4) gray[p] = lum(data[i], data[i + 1], data[i + 2]);
  gray = boxBlur(boxBlur(gray, w, h, 1), w, h, 1);
  // Kênh thứ hai: độ khác màu so với nền (lấy mẫu nền ở viền ảnh). Giúp nhận thẻ/giấy màu
  // có độ sáng gần bằng nền (ví dụ thẻ đỏ trên vải xám) mà ảnh xám không phân biệt được.
  const model = backgroundModel(small);
  const sal = model ? boxBlur(salienceMap(small, model), w, h, 1) : null;
  const maps = sal ? [gray, sal] : [gray];

  const candidates = [];
  maps.forEach((g, m) => {
    const otsu = otsuQuad(g, w, h, minArea);
    if (otsu) candidates.push(otsu);
    // bản đồ màu: tách vật/nền bằng ngưỡng là đủ, chỉ dò đường thẳng khi chụp (không phải khung xem trước)
    if (m === 0 || refine) for (const q of houghQuads(g, w, h, minArea)) candidates.push(q);
  });

  let best = null;
  for (const q of candidates) {
    const ordered = orderCorners(q);
    for (let m = 0; m < maps.length; m++) {
      const sc = scoreQuad(ordered, maps[m], w, h, minArea);
      if (sc && (!best || sc.score > best.score)) best = { ...sc, quad: ordered, map: m };
    }
  }
  const fallback = (confidence = 0) => {
    // Không thấy mép giấy (giấy trắng trên nền trắng, hoặc ảnh đã là trang giấy):
    // cắt theo vùng có chữ và chỉnh thẳng theo dòng chữ; không có chữ thì giữ cả ảnh.
    if (textFallback) {
      const t = detectTextRegion(small);
      if (t) {
        return {
          // giữ nguyên hình chữ nhật (có thể vượt ra ngoài ảnh, phần đó sẽ tô trắng)
          corners: t.corners.map(([x, y]) => [x * sx, y * sy]),
          confidence: t.confidence, mode: 'text', angle: t.angle,
        };
      }
    }
    return { corners: [[0, 0], [img.width, 0], [img.width, img.height], [0, img.height]], confidence, mode: 'none' };
  };
  if (!best) return fallback();
  const confidence = Math.min(1, best.minContrast / 30);
  if (confidence < 0.3) return fallback(confidence);
  let corners = best.quad.map(([x, y]) => [(x + 0.5) * sx, (y + 0.5) * sy]);
  if (refine) corners = refineQuad(img, corners, best.map === 1 ? model : null);
  return {
    corners: corners.map(([x, y]) => [Math.min(img.width, Math.max(0, x)), Math.min(img.height, Math.max(0, y))]),
    confidence, mode: 'paper',
  };
}

// ---------------------------------------------------------------------------
// Khung theo vùng chữ + đo độ nghiêng dòng chữ
// ---------------------------------------------------------------------------

/** Ảnh xám đã khử bóng (0–255), nền giấy ≈ 255. */
function flatGray(img) {
  const norm = normalizeIllumination(img).data;
  const g = new Float32Array(img.width * img.height);
  for (let p = 0, i = 0; p < g.length; p++, i += 4) g[p] = lum(norm[i], norm[i + 1], norm[i + 2]);
  return g;
}

/**
 * Đo góc nghiêng dòng chữ (độ) bằng phương pháp chiếu: dòng chữ thẳng hàng thì
 * biểu đồ chiếu theo hàng "nhọn" nhất. Trả về { angle, peak } (peak > 1.25: chắc chắn là chữ).
 */
export function estimateSkew(gray, w, h, range = 12, step = 0.5, mask = null) {
  const pts = [];
  const mx = Math.round(w * 0.02), my = Math.round(h * 0.02);
  for (let y = my; y < h - my; y += 1) for (let x = mx; x < w - mx; x += 1) {
    const p = y * w + x;
    if ((mask ? mask[p] : gray[p] < 150)) pts.push(x, y);
  }
  const n = pts.length / 2;
  if (n < 50) return { angle: 0, peak: 0, n };
  // lấy mẫu bớt cho nhanh
  const stride = Math.max(1, Math.floor(n / 20000));
  const D = Math.ceil(Math.hypot(w, h)) + 2;
  const bins = new Float32Array(2 * D);
  let best = { angle: 0, score: -1 }, sumScores = 0, cnt = 0;
  for (let a = -range; a <= range + 1e-9; a += step) {
    const t = (a * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t);
    bins.fill(0);
    for (let k = 0; k < n; k += stride) {
      const x = pts[2 * k], y = pts[2 * k + 1];
      bins[Math.round(-x * s + y * c) + D]++;
    }
    let sc = 0;
    for (let i = 0; i < bins.length; i++) sc += bins[i] * bins[i];
    sumScores += sc; cnt++;
    if (sc > best.score) best = { angle: a, score: sc };
  }
  return { angle: best.angle, peak: best.score / (sumScores / cnt), n };
}

/** Tìm vùng chữ (khi không thấy mép giấy). Trả về toạ độ theo ảnh nhỏ truyền vào. */
export function detectTextRegion(small) {
  const { width: w, height: h } = small;
  const g = flatGray(small);
  const mask = new Uint8Array(w * h);
  let ink = 0;
  for (let p = 0; p < g.length; p++) if (g[p] < 150) { mask[p] = 1; ink++; }
  const ratio = ink / (w * h);
  if (ratio < 0.004 || ratio > 0.3) return null;
  const sk = estimateSkew(g, w, h, 12, 0.5, mask);
  if (sk.peak < 1.25) return null; // không giống dòng chữ
  const t = (sk.angle * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t);
  const us = [], vs = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!mask[y * w + x]) continue;
    us.push(x * c + y * s); vs.push(-x * s + y * c);
  }
  us.sort((a, b) => a - b); vs.sort((a, b) => a - b);
  const q = (arr, f) => arr[Math.min(arr.length - 1, Math.max(0, Math.floor(arr.length * f)))];
  let u0 = q(us, 0.005), u1 = q(us, 0.995), v0 = q(vs, 0.005), v1 = q(vs, 0.995);
  if (u1 - u0 < w * 0.2 || v1 - v0 < h * 0.15) return null;
  const mu = (u1 - u0) * 0.06 + 4, mv = (v1 - v0) * 0.05 + 4;
  u0 -= mu; u1 += mu; v0 -= mv; v1 += mv;
  const back = (u, v) => [u * c - v * s, u * s + v * c];
  return {
    corners: [back(u0, v0), back(u1, v0), back(u1, v1), back(u0, v1)],
    confidence: Math.min(0.7, 0.35 + (sk.peak - 1.25) * 0.4),
    angle: sk.angle,
  };
}

/** Xoay một góc bất kỳ quanh tâm, phần trống tô trắng. */
export function rotateAngle(img, deg) {
  if (Math.abs(deg) < 0.05) return img;
  const { width: w, height: h, data } = img;
  const t = (deg * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t);
  const out = makeImage(w, h);
  const od = out.data, cx = w / 2, cy = h / 2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
    const sx = c * dx + s * dy + cx - 0.5, sy = -s * dx + c * dy + cy - 0.5;
    const o = (y * w + x) * 4;
    if (sx < 0 || sy < 0 || sx > w - 1.001 || sy > h - 1.001) { od[o] = od[o + 1] = od[o + 2] = 255; od[o + 3] = 255; continue; }
    const x0 = sx | 0, y0 = sy | 0, fx = sx - x0, fy = sy - y0;
    const i00 = (y0 * w + x0) * 4, i10 = i00 + 4, i01 = i00 + w * 4, i11 = i01 + 4;
    for (let k = 0; k < 3; k++) {
      od[o + k] = (data[i00 + k] * (1 - fx) + data[i10 + k] * fx) * (1 - fy) + (data[i01 + k] * (1 - fx) + data[i11 + k] * fx) * fy;
    }
    od[o + 3] = 255;
  }
  return out;
}

/** Góc nghiêng còn lại của dòng chữ sau khi nắn (độ), 0 nếu không chắc chắn. */
export function residualSkew(img) {
  const small = downscale(img, 900);
  const g = flatGray(small);
  const sk = estimateSkew(g, small.width, small.height, 6, 0.25);
  return sk.peak >= 1.4 && Math.abs(sk.angle) >= 0.3 ? sk.angle : 0;
}

/**
 * Tinh chỉnh 4 cạnh ở độ phân giải cao hơn: dò mép giấy dọc theo pháp tuyến
 * của từng cạnh, khớp đường thẳng bền vững, rồi lấy giao điểm làm góc mới.
 * Cuối cùng thu vào rất ít để không dính viền nền bàn.
 */
export function refineQuad(img, corners, model = null) {
  const med = downscale(img, 1100);
  const { width: w, height: h, data } = med;
  const k = w / img.width;
  let gray;
  if (model) gray = salienceMap(med, model, 2);
  else {
    gray = new Float32Array(w * h);
    for (let p = 0, i = 0; p < gray.length; p++, i += 4) gray[p] = lum(data[i], data[i + 1], data[i + 2]);
  }
  const g = boxBlur(gray, w, h, 1);
  const at = (x, y) => {
    const x0 = Math.floor(x), y0 = Math.floor(y);
    if (x0 < 0 || y0 < 0 || x0 >= w - 1 || y0 >= h - 1) return NaN;
    const fx = x - x0, fy = y - y0, o = y0 * w + x0;
    return (g[o] * (1 - fx) + g[o + 1] * fx) * (1 - fy) + (g[o + w] * (1 - fx) + g[o + w + 1] * fx) * fy;
  };
  const q = corners.map(([x, y]) => [x * k, y * k]);
  const cx = q.reduce((s, p) => s + p[0], 0) / 4, cy = q.reduce((s, p) => s + p[1], 0) / 4;
  const R = Math.max(8, Math.round(Math.max(w, h) * 0.025));
  const lines = [];
  for (let e = 0; e < 4; e++) {
    const a = q[e], b = q[(e + 1) % 4];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const tx = (b[0] - a[0]) / len, ty = (b[1] - a[1]) / len;
    let nx = -ty, ny = tx;
    const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
    if (nx * (cx - mx) + ny * (cy - my) < 0) { nx = -nx; ny = -ny; } // hướng vào trong
    const pts = [];
    const N = 40;
    for (let s = 2; s < N - 1; s++) {
      const t = s / N;
      const px = a[0] + (b[0] - a[0]) * t, py = a[1] + (b[1] - a[1]) * t;
      let bestD = null, bestG = 0;
      for (let d = -R; d <= R; d++) {
        const inside = at(px + nx * (d + 2), py + ny * (d + 2));
        const outside = at(px + nx * (d - 2), py + ny * (d - 2));
        if (Number.isNaN(inside) || Number.isNaN(outside)) continue;
        const gr = inside - outside; // giấy sáng hơn nền
        if (gr > bestG) { bestG = gr; bestD = d; }
      }
      if (bestD != null && bestG > 12) pts.push([px + nx * bestD, py + ny * bestD]);
    }
    let line = null;
    if (pts.length >= 8) line = fitLine(pts);
    if (!line) line = { p: [mx, my], d: [tx, ty] }; // giữ cạnh cũ
    lines.push({ ...line, n: [nx, ny] });
  }
  const out = [];
  for (let i = 0; i < 4; i++) {
    const L1 = lines[(i + 3) % 4], L2 = lines[i];
    const p = intersect(L1, L2);
    if (!p || Math.hypot(p[0] - q[i][0], p[1] - q[i][1]) > R * 2.5) out.push(q[i]); else out.push(p);
  }
  // thu vào 0.4% cạnh ngắn để loại bỏ viền
  const inset = Math.min(w, h) * 0.004;
  const ocx = out.reduce((s, p) => s + p[0], 0) / 4, ocy = out.reduce((s, p) => s + p[1], 0) / 4;
  return out.map(([x, y]) => {
    const dx = ocx - x, dy = ocy - y, d = Math.hypot(dx, dy) || 1;
    return [(x + (dx / d) * inset * 1.41) / k, (y + (dy / d) * inset * 1.41) / k];
  });
}

function fitLine(pts) {
  // bình phương tối thiểu tổng quát, loại điểm lệch 2 lần
  let use = pts;
  let res = null;
  for (let iter = 0; iter < 3; iter++) {
    const n = use.length;
    if (n < 5) break;
    let mx = 0, my = 0;
    for (const [x, y] of use) { mx += x; my += y; }
    mx /= n; my /= n;
    let sxx = 0, syy = 0, sxy = 0;
    for (const [x, y] of use) { sxx += (x - mx) ** 2; syy += (y - my) ** 2; sxy += (x - mx) * (y - my); }
    const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy);
    const d = [Math.cos(ang), Math.sin(ang)];
    res = { p: [mx, my], d };
    const dist = use.map(([x, y]) => Math.abs((x - mx) * -d[1] + (y - my) * d[0]));
    const sorted = [...dist].sort((a, b) => a - b);
    const thr = Math.max(1.5, sorted[Math.floor(sorted.length * 0.5)] * 3);
    use = use.filter((_, i) => dist[i] <= thr);
  }
  return res;
}

function intersect(A, B) {
  const det = A.d[0] * B.d[1] - A.d[1] * B.d[0];
  if (Math.abs(det) < 1e-6) return null;
  const t = ((B.p[0] - A.p[0]) * B.d[1] - (B.p[1] - A.p[1]) * B.d[0]) / det;
  return [A.p[0] + A.d[0] * t, A.p[1] + A.d[1] * t];
}

/** Chấm điểm tứ giác: mỗi cạnh phải có bên trong sáng hơn bên ngoài. */
function scoreQuad(q, gray, w, h, minArea = 0.12) {
  const area = polygonArea(q);
  if (area < w * h * minArea || area > w * h * 0.995) return null;
  // phải là tứ giác lồi, góc không quá nhọn
  for (let i = 0; i < 4; i++) {
    const a = q[(i + 3) % 4], b = q[i], c = q[(i + 1) % 4];
    const v1 = [a[0] - b[0], a[1] - b[1]], v2 = [c[0] - b[0], c[1] - b[1]];
    const cos = (v1[0] * v2[0] + v1[1] * v2[1]) / (Math.hypot(...v1) * Math.hypot(...v2) + 1e-9);
    if (cos > 0.6 || cos < -0.6) return null; // góc ngoài khoảng ~53°–127°
    const cr = (c[0] - b[0]) * (a[1] - b[1]) - (c[1] - b[1]) * (a[0] - b[0]);
    if (cr <= 0) return null; // không lồi / sai chiều
  }
  const cx = q.reduce((s, p) => s + p[0], 0) / 4, cy = q.reduce((s, p) => s + p[1], 0) / 4;
  const at = (x, y) => {
    const xi = Math.round(x), yi = Math.round(y);
    if (xi < 0 || yi < 0 || xi >= w || yi >= h) return NaN;
    return gray[yi * w + xi];
  };
  let minContrast = Infinity;
  let borderEdges = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i], b = q[(i + 1) % 4];
    let onBorder = 0;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let nx = -(b[1] - a[1]) / len, ny = (b[0] - a[0]) / len;
    const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
    if (nx * (cx - mx) + ny * (cy - my) < 0) { nx = -nx; ny = -ny; } // n hướng vào trong
    const diffs = [];
    const steps = Math.max(12, Math.min(60, len / 4));
    for (let k = 1; k < steps; k++) {
      const t = k / steps;
      const px = a[0] + (b[0] - a[0]) * t, py = a[1] + (b[1] - a[1]) * t;
      const inside = at(px + nx * 4, py + ny * 4);
      const outside = at(px - nx * 4, py - ny * 4);
      if (Number.isNaN(inside)) continue;
      // mép giấy trùng mép ảnh: coi như tương phản trung bình
      if (Number.isNaN(outside)) onBorder++;
      diffs.push(Number.isNaN(outside) ? 12 : inside - outside);
    }
    if (diffs.length < 6) return null;
    if (onBorder > diffs.length * 0.6) borderEdges++;
    diffs.sort((x, y) => x - y);
    const q25 = diffs[Math.floor(diffs.length * 0.25)];
    minContrast = Math.min(minContrast, q25);
  }
  if (minContrast < 6) return null;
  // khung bám sát mép ảnh (không thấy mép giấy thật) thì kém tin cậy hơn khung có mép thật
  const borderPenalty = borderEdges >= 2 ? 0.35 : borderEdges === 1 ? 0.75 : 1;
  const score = (area / (w * h)) * Math.min(1, minContrast / 25) * borderPenalty;
  return { score, minContrast: borderEdges >= 2 ? Math.min(minContrast, 9) : minContrast };
}

function otsuQuad(gray, w, h, minArea = 0.12) {
  const n = w * h;
  const hist = new Float64Array(256);
  for (let p = 0; p < n; p++) hist[Math.min(255, gray[p] | 0)]++;
  let sum = 0; for (let t = 0; t < 256; t++) sum += t * hist[t];
  let sumB = 0, wB = 0, best = 0, thr = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t]; if (!wB) continue;
    const wF = n - wB; if (!wF) break;
    sumB += t * hist[t];
    const mB = sumB / wB, mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > best) { best = between; thr = t; }
  }
  const mask = new Uint8Array(n);
  for (let p = 0; p < n; p++) mask[p] = gray[p] > thr ? 1 : 0;
  const label = new Uint8Array(n);
  const stack = new Int32Array(n);
  let bestComp = null;
  for (let p0 = 0; p0 < n; p0++) {
    if (!mask[p0] || label[p0]) continue;
    let top = 0; stack[top++] = p0; label[p0] = 1;
    let area = 0, cx = 0, cy = 0;
    const pts = [];
    while (top) {
      const p = stack[--top];
      const x = p % w, y = (p / w) | 0;
      area++; cx += x; cy += y;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1 ||
          !mask[p - 1] || !mask[p + 1] || !mask[p - w] || !mask[p + w]) pts.push([x, y]);
      if (x > 0 && mask[p - 1] && !label[p - 1]) { label[p - 1] = 1; stack[top++] = p - 1; }
      if (x < w - 1 && mask[p + 1] && !label[p + 1]) { label[p + 1] = 1; stack[top++] = p + 1; }
      if (y > 0 && mask[p - w] && !label[p - w]) { label[p - w] = 1; stack[top++] = p - w; }
      if (y < h - 1 && mask[p + w] && !label[p + w]) { label[p + w] = 1; stack[top++] = p + w; }
    }
    const dx = cx / area / w - 0.5, dy = cy / area / h - 0.5;
    const score = area * (1 - Math.min(0.6, Math.hypot(dx, dy)));
    if (!bestComp || score > bestComp.score) bestComp = { score, area, pts };
  }
  if (!bestComp || bestComp.area < n * minArea * 0.8) return null;
  return maxAreaQuad(convexHull(bestComp.pts));
}

/** Tìm các đường thẳng mạnh (Hough) và ghép thành tứ giác ứng viên. */
function houghQuads(gray, w, h, minArea = 0.12) {
  const n = w * h;
  const mag = new Float32Array(n), dir = new Float32Array(n);
  const mags = [];
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const p = y * w + x;
    const gx = gray[p - w + 1] + 2 * gray[p + 1] + gray[p + w + 1] - gray[p - w - 1] - 2 * gray[p - 1] - gray[p + w - 1];
    const gy = gray[p + w - 1] + 2 * gray[p + w] + gray[p + w + 1] - gray[p - w - 1] - 2 * gray[p - w] - gray[p - w + 1];
    const m = Math.hypot(gx, gy);
    mag[p] = m; dir[p] = Math.atan2(gy, gx);
    if (m > 0) mags.push(m);
  }
  mags.sort((a, b) => a - b);
  const thr = Math.max(40, mags[Math.floor(mags.length * 0.9)] || 0);
  const D = Math.ceil(Math.hypot(w, h));
  const NT = 180;
  const acc = new Float32Array(NT * (2 * D + 1));
  const cosT = new Float32Array(NT), sinT = new Float32Array(NT);
  for (let t = 0; t < NT; t++) { cosT[t] = Math.cos((t * Math.PI) / NT); sinT[t] = Math.sin((t * Math.PI) / NT); }
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const p = y * w + x;
    if (mag[p] < thr) continue;
    let t0 = Math.round((dir[p] * NT) / Math.PI);
    t0 = ((t0 % NT) + NT) % NT;
    for (let dt = -6; dt <= 6; dt++) {
      const t = (t0 + dt + NT) % NT;
      const rho = Math.round(x * cosT[t] + y * sinT[t]);
      acc[t * (2 * D + 1) + rho + D] += 1;
    }
  }
  // Lấy các đỉnh, loại bỏ đỉnh gần nhau
  const lines = [];
  const used = new Uint8Array(acc.length);
  for (let k = 0; k < 18; k++) {
    let bi = -1, bv = 0;
    for (let i = 0; i < acc.length; i++) if (!used[i] && acc[i] > bv) { bv = acc[i]; bi = i; }
    if (bi < 0 || bv < Math.min(w, h) * Math.min(0.15, Math.sqrt(minArea) * 0.4)) break;
    const t = Math.floor(bi / (2 * D + 1)), rho = (bi % (2 * D + 1)) - D;
    lines.push({ t, rho, theta: (t * Math.PI) / NT });
    for (let dt = -6; dt <= 6; dt++) for (let dr = -8; dr <= 8; dr++) {
      let tt = t + dt, rr = rho + dr;
      if (tt < 0) { tt += NT; rr = -rr; } else if (tt >= NT) { tt -= NT; rr = -rr; }
      if (rr < -D || rr > D) continue;
      used[tt * (2 * D + 1) + rr + D] = 1;
    }
  }
  const angDiff = (a, b) => { const d = Math.abs(a.theta - b.theta) % Math.PI; return Math.min(d, Math.PI - d); };
  const pairs = [];
  for (let i = 0; i < lines.length; i++) for (let j = i + 1; j < lines.length; j++)
    if (angDiff(lines[i], lines[j]) < (30 * Math.PI) / 180) pairs.push([lines[i], lines[j]]);
  const inter = (a, b) => {
    const det = Math.cos(a.theta) * Math.sin(b.theta) - Math.sin(a.theta) * Math.cos(b.theta);
    if (Math.abs(det) < 1e-6) return null;
    return [(a.rho * Math.sin(b.theta) - b.rho * Math.sin(a.theta)) / det,
            (b.rho * Math.cos(a.theta) - a.rho * Math.cos(b.theta)) / det];
  };
  const quads = [];
  const mx = w * 0.08, my = h * 0.08;
  for (let i = 0; i < pairs.length; i++) for (let j = i + 1; j < pairs.length; j++) {
    const [A, B] = pairs[i], [C, E] = pairs[j];
    if (A === C || A === E || B === C || B === E) continue;
    if (angDiff(A, C) < (45 * Math.PI) / 180) continue;
    const pts = [inter(A, C), inter(C, B), inter(B, E), inter(E, A)];
    if (pts.some((p) => !p || p[0] < -mx || p[1] < -my || p[0] > w + mx || p[1] > h + my)) continue;
    quads.push(pts.map(([x, y]) => [Math.min(w - 1, Math.max(0, x)), Math.min(h - 1, Math.max(0, y))]));
  }
  return quads;
}

// ---------------------------------------------------------------------------
// Mô hình màu nền: gom màu ở dải viền ảnh thành 3 nhóm (k-means); điểm ảnh càng khác
// mọi nhóm màu nền thì càng có khả năng thuộc tờ giấy / tấm thẻ.
// ---------------------------------------------------------------------------
function colorFeatures(img, blurR) {
  const { width: w, height: h, data } = img;
  const n = w * h;
  let r = new Float32Array(n), g = new Float32Array(n), b = new Float32Array(n);
  for (let p = 0, i = 0; p < n; p++, i += 4) { r[p] = data[i]; g[p] = data[i + 1]; b[p] = data[i + 2]; }
  if (blurR) {
    r = boxBlur(boxBlur(r, w, h, blurR), w, h, blurR);
    g = boxBlur(boxBlur(g, w, h, blurR), w, h, blurR);
    b = boxBlur(boxBlur(b, w, h, blurR), w, h, blurR);
  }
  // độ sáng + 2 kênh màu đối lập (đỏ–lục, vàng–lam)
  const f = new Float32Array(n * 3);
  for (let p = 0; p < n; p++) {
    // bóng đổ chủ yếu làm tối (đổi độ sáng), ít đổi màu → giảm trọng số độ sáng
    f[p * 3] = (r[p] + g[p] + b[p]) / 3 * 0.6;
    f[p * 3 + 1] = (r[p] - g[p]) * 1.3;
    f[p * 3 + 2] = ((r[p] + g[p]) / 2 - b[p]) * 1.3;
  }
  return f;
}

function backgroundModel(small) {
  const { width: w, height: h } = small;
  const f = colorFeatures(small, 1);
  const ring = Math.max(2, Math.round(Math.min(w, h) * 0.04));
  const pts = [];
  for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) {
    if (x >= ring && y >= ring && x < w - ring && y < h - ring) continue;
    const p = y * w + x;
    pts.push([f[p * 3], f[p * 3 + 1], f[p * 3 + 2]]);
  }
  if (pts.length < 30) return null;
  const K = 3;
  pts.sort((a, b) => a[0] - b[0]);
  let cs = [0.15, 0.5, 0.85].map((q) => [...pts[Math.floor(pts.length * q)]]);
  for (let it = 0; it < 8; it++) {
    const acc = cs.map(() => [0, 0, 0, 0]);
    for (const p of pts) {
      let bi = 0, bd = Infinity;
      for (let k = 0; k < K; k++) {
        const d = (p[0] - cs[k][0]) ** 2 + (p[1] - cs[k][1]) ** 2 + (p[2] - cs[k][2]) ** 2;
        if (d < bd) { bd = d; bi = k; }
      }
      const a = acc[bi]; a[0] += p[0]; a[1] += p[1]; a[2] += p[2]; a[3]++;
    }
    cs = cs.map((c, k) => (acc[k][3] ? [acc[k][0] / acc[k][3], acc[k][1] / acc[k][3], acc[k][2] / acc[k][3]] : c));
  }
  // bỏ nhóm quá nhỏ (vài điểm của tờ giấy chạm viền ảnh)
  const counts = cs.map(() => 0);
  for (const p of pts) {
    let bi = 0, bd = Infinity;
    for (let k = 0; k < K; k++) {
      const d = (p[0] - cs[k][0]) ** 2 + (p[1] - cs[k][1]) ** 2 + (p[2] - cs[k][2]) ** 2;
      if (d < bd) { bd = d; bi = k; }
    }
    counts[bi]++;
  }
  const centers = cs.filter((_, k) => counts[k] >= pts.length * 0.12);
  return { centers };
}

function salienceMap(img, model, blurR = 1) {
  const n = img.width * img.height;
  const f = colorFeatures(img, blurR);
  const out = new Float32Array(n);
  const cs = model.centers;
  for (let p = 0; p < n; p++) {
    const L = f[p * 3], a = f[p * 3 + 1], b = f[p * 3 + 2];
    let bd = Infinity;
    for (const c of cs) {
      const d = (L - c[0]) ** 2 + (a - c[1]) ** 2 + (b - c[2]) ** 2;
      if (d < bd) bd = d;
    }
    out[p] = Math.min(255, Math.sqrt(bd));
  }
  return out;
}

function boxBlur(src, w, h, r) {
  const tmp = new Float32Array(src.length), out = new Float32Array(src.length);
  for (let y = 0; y < h; y++) {
    let s = 0, c = 0;
    for (let x = -r; x < w; x++) {
      if (x + r < w) { s += src[y * w + x + r]; c++; }
      if (x - r - 1 >= 0) { s -= src[y * w + x - r - 1]; c--; }
      if (x >= 0) tmp[y * w + x] = s / c;
    }
  }
  for (let x = 0; x < w; x++) {
    let s = 0, c = 0;
    for (let y = -r; y < h; y++) {
      if (y + r < h) { s += tmp[(y + r) * w + x]; c++; }
      if (y - r - 1 >= 0) { s -= tmp[(y - r - 1) * w + x]; c--; }
      if (y >= 0) out[y * w + x] = s / c;
    }
  }
  return out;
}

function convexHull(points) {
  const pts = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length < 3) return pts;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [], upper = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  upper.pop(); lower.pop();
  return lower.concat(upper);
}

const triArea = (a, b, c) => Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2;

export function polygonArea(poly) {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i], [x2, y2] = poly[(i + 1) % poly.length];
    s += x1 * y2 - x2 * y1;
  }
  return Math.abs(s) / 2;
}

/** Tứ giác diện tích lớn nhất có đỉnh trên bao lồi (duyệt hết, bao lồi ≤ 72 đỉnh). */
function maxAreaQuad(hull0) {
  let hull = hull0;
  if (hull.length > 72) {
    const step = hull.length / 72;
    hull = Array.from({ length: 72 }, (_, i) => hull0[Math.floor(i * step)]);
  }
  const n = hull.length;
  if (n < 4) return null;
  let best = -1, res = null;
  for (let i = 0; i < n - 3; i++)
    for (let j = i + 1; j < n - 2; j++)
      for (let k = j + 1; k < n - 1; k++) {
        const a1 = triArea(hull[i], hull[j], hull[k]);
        for (let l = k + 1; l < n; l++) {
          const a = a1 + triArea(hull[i], hull[k], hull[l]);
          if (a > best) { best = a; res = [hull[i], hull[j], hull[k], hull[l]]; }
        }
      }
  return res;
}

/** Sắp xếp 4 điểm thành [trên-trái, trên-phải, dưới-phải, dưới-trái]. */
export function orderCorners(pts) {
  const c = pts.reduce((a, p) => [a[0] + p[0] / 4, a[1] + p[1] / 4], [0, 0]);
  const s = pts.slice().sort((a, b) => Math.atan2(a[1] - c[1], a[0] - c[0]) - Math.atan2(b[1] - c[1], b[0] - c[0]));
  // s theo chiều kim đồng hồ (trục y hướng xuống), bắt đầu từ góc trên-trái
  let start = 0, bestV = Infinity;
  s.forEach((p, i) => { const v = p[0] + p[1]; if (v < bestV) { bestV = v; start = i; } });
  return [0, 1, 2, 3].map((k) => s[(start + k) % 4]);
}

// ---------------------------------------------------------------------------
// Nắn phẳng phối cảnh
// ---------------------------------------------------------------------------

function solveHomography(src, dst) {
  // Tìm H sao cho dst ~ H * src (8 ẩn), Gauss.
  const A = [], b = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i], [u, v] = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  }
  const n = 8;
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
    [A[c], A[piv]] = [A[piv], A[c]]; [b[c], b[piv]] = [b[piv], b[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = A[r][c] / A[c][c];
      for (let k = c; k < n; k++) A[r][k] -= f * A[c][k];
      b[r] -= f * b[c];
    }
  }
  const hv = b.map((v, i) => v / A[i][i]);
  return [...hv, 1];
}

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Cắt và nắn tứ giác [tl,tr,br,bl] thành hình chữ nhật. */
export function warpQuad(img, corners, maxSide = MAX_SIDE) {
  const [tl, tr, br, bl] = corners;
  let ow = Math.max(dist(tl, tr), dist(bl, br));
  let oh = Math.max(dist(tl, bl), dist(tr, br));
  const s = Math.min(1, maxSide / Math.max(ow, oh));
  ow = Math.max(1, Math.round(ow * s)); oh = Math.max(1, Math.round(oh * s));
  // Ánh xạ ngược: điểm đích -> điểm nguồn
  const H = solveHomography([[0, 0], [ow, 0], [ow, oh], [0, oh]], corners);
  const out = makeImage(ow, oh);
  const { width: w, height: h, data } = img;
  const od = out.data;
  for (let y = 0; y < oh; y++) {
    for (let x = 0; x < ow; x++) {
      const X = x + 0.5, Y = y + 0.5;
      const z = H[6] * X + H[7] * Y + H[8];
      let sx = (H[0] * X + H[1] * Y + H[2]) / z - 0.5;
      let sy = (H[3] * X + H[4] * Y + H[5]) / z - 0.5;
      const o = (y * ow + x) * 4;
      if (sx < -1 || sy < -1 || sx > w || sy > h) { od[o] = od[o + 1] = od[o + 2] = od[o + 3] = 255; continue; }
      sx = Math.min(w - 1.001, Math.max(0, sx)); sy = Math.min(h - 1.001, Math.max(0, sy));
      const x0 = sx | 0, y0 = sy | 0, fx = sx - x0, fy = sy - y0;
      const i00 = (y0 * w + x0) * 4, i10 = i00 + 4, i01 = i00 + w * 4, i11 = i01 + 4;
      for (let c = 0; c < 3; c++) {
        const top = data[i00 + c] * (1 - fx) + data[i10 + c] * fx;
        const bot = data[i01 + c] * (1 - fx) + data[i11 + c] * fx;
        od[o + c] = top * (1 - fy) + bot * fy;
      }
      od[o + 3] = 255;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Khử bóng và bộ lọc (giống bản app)
// ---------------------------------------------------------------------------

export function normalizeIllumination(img) {
  const { width: w, height: h, data } = img;
  const target = 160;
  const scale = target / Math.max(w, h);
  const sw = Math.max(2, Math.round(w * scale)), sh = Math.max(2, Math.round(h * scale));
  const small = [new Float64Array(sw * sh), new Float64Array(sw * sh), new Float64Array(sw * sh)];
  const counts = new Uint32Array(sw * sh);
  for (let y = 0; y < h; y++) {
    const yy = Math.min(sh - 1, ((y * sh) / h) | 0);
    for (let x = 0; x < w; x++) {
      const si = yy * sw + Math.min(sw - 1, ((x * sw) / w) | 0);
      const i = (y * w + x) * 4;
      small[0][si] += data[i]; small[1][si] += data[i + 1]; small[2][si] += data[i + 2];
      counts[si]++;
    }
  }
  const bg = small.map((ch) => {
    for (let i = 0; i < ch.length; i++) ch[i] /= counts[i] || 1;
    let c = maxFilter(ch, sw, sh, 3);
    c = boxBlurF64(boxBlurF64(c, sw, sh, 3), sw, sh, 3);
    return c;
  });
  const out = makeImage(w, h);
  const od = out.data;
  for (let y = 0; y < h; y++) {
    const fy = Math.min(sh - 1, Math.max(0, ((y + 0.5) * sh) / h - 0.5));
    const y0 = fy | 0, y1 = Math.min(sh - 1, y0 + 1), ty = fy - y0;
    for (let x = 0; x < w; x++) {
      const fx = Math.min(sw - 1, Math.max(0, ((x + 0.5) * sw) / w - 0.5));
      const x0 = fx | 0, x1 = Math.min(sw - 1, x0 + 1), tx = fx - x0;
      const i = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) {
        const ch = bg[c];
        const top = ch[y0 * sw + x0] * (1 - tx) + ch[y0 * sw + x1] * tx;
        const bot = ch[y1 * sw + x0] * (1 - tx) + ch[y1 * sw + x1] * tx;
        const b = Math.max(24, top * (1 - ty) + bot * ty);
        od[i + c] = (data[i + c] * 255) / b;
      }
      od[i + 3] = 255;
    }
  }
  return out;
}

function maxFilter(src, w, h, r) {
  const tmp = new Float64Array(src.length), out = new Float64Array(src.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let m = 0;
    for (let k = Math.max(0, x - r); k <= Math.min(w - 1, x + r); k++) m = Math.max(m, src[y * w + k]);
    tmp[y * w + x] = m;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let m = 0;
    for (let k = Math.max(0, y - r); k <= Math.min(h - 1, y + r); k++) m = Math.max(m, tmp[k * w + x]);
    out[y * w + x] = m;
  }
  return out;
}

function boxBlurF64(src, w, h, r) {
  const f = boxBlur(Float32Array.from(src), w, h, r);
  return Float64Array.from(f);
}

function curve(gamma, whiteCut) {
  const lut = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v++) lut[v] = v >= whiteCut ? 255 : Math.round(Math.pow(v / whiteCut, gamma) * 255);
  return lut;
}

/** Cân bằng màu tự động (giữ màu thật, cho thẻ/ảnh): kéo giãn từng kênh 0.5%–99.5%, tăng nhẹ độ tươi. */
export function autoLevels(img) {
  const { data } = img;
  const n = data.length / 4;
  const hist = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
  const step = Math.max(1, Math.floor(n / 200000));
  let m = 0;
  for (let p = 0; p < n; p += step) { const i = p * 4; hist[0][data[i]]++; hist[1][data[i + 1]]++; hist[2][data[i + 2]]++; m++; }
  const lut = hist.map((hc) => {
    let acc = 0, lo = 0, hi = 255;
    for (let v = 0; v < 256; v++) { acc += hc[v]; if (acc >= m * 0.005) { lo = v; break; } }
    acc = 0;
    for (let v = 255; v >= 0; v--) { acc += hc[v]; if (acc >= m * 0.005) { hi = v; break; } }
    if (hi - lo < 40) { lo = 0; hi = 255; }
    const l = new Uint8ClampedArray(256);
    for (let v = 0; v < 256; v++) l[v] = ((v - lo) * 255) / (hi - lo);
    return l;
  });
  const out = makeImage(img.width, img.height), od = out.data;
  for (let i = 0; i < data.length; i += 4) {
    const r = lut[0][data[i]], g = lut[1][data[i + 1]], b = lut[2][data[i + 2]];
    const l = lum(r, g, b);
    od[i] = l + (r - l) * 1.15; od[i + 1] = l + (g - l) * 1.15; od[i + 2] = l + (b - l) * 1.15; od[i + 3] = 255;
  }
  return out;
}

export function applyFilter(img, filter) {
  if (filter === 'original') return img;
  if (filter === 'photo') return autoLevels(img);
  const norm = normalizeIllumination(img);
  const d = norm.data, n = d.length;
  if (filter === 'auto') {
    const lut = curve(1.6, 238);
    for (let i = 0; i < n; i += 4) {
      const r = lut[d[i]], g = lut[d[i + 1]], b = lut[d[i + 2]];
      const l = lum(r, g, b);
      d[i] = l + (r - l) * 1.25; d[i + 1] = l + (g - l) * 1.25; d[i + 2] = l + (b - l) * 1.25;
    }
  } else if (filter === 'gray') {
    const lut = curve(1.8, 232);
    for (let i = 0; i < n; i += 4) d[i] = d[i + 1] = d[i + 2] = lut[lum(d[i], d[i + 1], d[i + 2])];
  } else if (filter === 'photo') {
    return autoLevels(img);
  } else if (filter === 'bw') {
    for (let i = 0; i < n; i += 4) {
      const v = lum(d[i], d[i + 1], d[i + 2]);
      const o = v >= 205 ? 255 : v <= 150 ? 0 : ((v - 150) * 255) / 55;
      d[i] = d[i + 1] = d[i + 2] = o;
    }
  }
  return norm;
}

/** Toàn bộ quy trình một trang: cắt-nắn → xoay → bộ lọc. */
export function processPage(img, corners, rotation, filter, maxSide = MAX_SIDE, opts = {}) {
  return processPageFull(img, corners, rotation, filter, maxSide, opts).out;
}

/**
 * Như processPage, kèm ảnh "trước khi làm sạch" (nhỏ) để làm hiệu ứng quét,
 * và tự chỉnh thẳng dòng chữ bị nghiêng (deskew) nếu bật.
 */
export function processPageFull(img, corners, rotation, filter, maxSide = MAX_SIDE, { deskew = false, beforeSize = 0 } = {}) {
  let out = warpQuad(img, corners, maxSide);
  out = rotate(out, rotation);
  let skew = 0;
  if (deskew && filter !== 'photo') {
    skew = residualSkew(out);
    if (skew) out = rotateAngle(out, -skew);
  }
  const before = beforeSize ? downscale(out, beforeSize) : null;
  const copy = before === out ? { ...out, data: new Uint8ClampedArray(out.data) } : before;
  return { out: applyFilter(out, filter), before: copy, skew };
}

// ---------------------------------------------------------------------------
// Đánh giá chất lượng (giống bản app)
// ---------------------------------------------------------------------------

export const FP_COLS = 24, FP_ROWS = 34;

export function analyzePage(img) {
  const small = downscale(img, 1200);
  const { width: w, height: h, data } = small;
  let sum = 0;
  for (let i = 0; i < data.length; i += 4) sum += lum(data[i], data[i + 1], data[i + 2]);
  const brightness = sum / (w * h);
  const norm = normalizeIllumination(small).data;
  const gray = new Float64Array(w * h);
  let ink = 0, gs = 0, gs2 = 0;
  for (let p = 0, i = 0; p < gray.length; p++, i += 4) {
    const v = lum(norm[i], norm[i + 1], norm[i + 2]);
    gray[p] = v; gs += v; gs2 += v * v;
    if (v < 150) ink++;
  }
  const gm = gs / gray.length;
  const contrast = Math.sqrt(Math.max(0, gs2 / gray.length - gm * gm));
  const mx = Math.round(w * 0.03) + 1, my = Math.round(h * 0.03) + 1;
  let n = 0, s = 0, s2 = 0;
  for (let y = my; y < h - my; y++) for (let x = mx; x < w - mx; x++) {
    const i = y * w + x;
    const lap = gray[i - 1] + gray[i + 1] + gray[i - w] + gray[i + w] - 4 * gray[i];
    s += lap; s2 += lap * lap; n++;
  }
  const mean = n ? s / n : 0;
  const fp = new Float64Array(FP_COLS * FP_ROWS), fc = new Uint32Array(FP_COLS * FP_ROWS);
  for (let y = 0; y < h; y++) {
    const r = Math.min(FP_ROWS - 1, ((y * FP_ROWS) / h) | 0);
    for (let x = 0; x < w; x++) {
      const c = Math.min(FP_COLS - 1, ((x * FP_COLS) / w) | 0);
      fp[r * FP_COLS + c] += 255 - gray[y * w + x]; fc[r * FP_COLS + c]++;
    }
  }
  for (let i = 0; i < fp.length; i++) fp[i] /= fc[i] || 1;
  return {
    width: img.width, height: img.height, brightness,
    sharpness: n ? s2 / n - mean * mean : 0,
    inkRatio: ink / (w * h), contrast, fingerprint: Array.from(fp),
  };
}

export function pageSimilarity(a, b) {
  if (!a || !b || a.length !== b.length) return 0;
  const n = a.length;
  let ma = 0, mb = 0;
  for (let i = 0; i < n; i++) { ma += a[i]; mb += b[i]; }
  ma /= n; mb /= n;
  let sab = 0, saa = 0, sbb = 0;
  for (let i = 0; i < n; i++) {
    const da = a[i] - ma, db = b[i] - mb;
    sab += da * db; saa += da * da; sbb += db * db;
  }
  if (saa < 1e-6 || sbb < 1e-6) return 0;
  return sab / Math.sqrt(saa * sbb);
}
