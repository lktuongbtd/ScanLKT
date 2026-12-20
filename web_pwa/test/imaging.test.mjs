// Chạy: FIXTURES=<thư mục có deskN.rgba/json> node --test test/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { detectDocument, processPage, analyzePage, pageSimilarity } from '../js/imaging.js';

const dir = process.env.FIXTURES;
const load = (name) => {
  const meta = JSON.parse(fs.readFileSync(`${dir}/${name}.json`));
  const buf = fs.readFileSync(`${dir}/${name}.rgba`);
  return { meta, img: { width: meta.width, height: meta.height, data: new Uint8ClampedArray(buf.buffer, buf.byteOffset, buf.length) } };
};

for (const name of ['desk1', 'desk2', 'desk3']) {
  test(`tự nhận khung giấy: ${name}`, { skip: !dir }, () => {
    const { meta, img } = load(name);
    const t0 = Date.now();
    const r = detectDocument(img);
    const ms = Date.now() - t0;
    const diag = Math.hypot(img.width, img.height);
    const err = Math.max(...r.corners.map((c, i) => Math.hypot(c[0] - meta.corners[i][0], c[1] - meta.corners[i][1]))) / diag;
    console.log(name, 'confidence', r.confidence.toFixed(2), 'sai lệch góc', (err * 100).toFixed(2) + '%', ms + 'ms');
    assert.ok(err < 0.02, `góc lệch ${(err * 100).toFixed(1)}%`);
    assert.ok(r.confidence > 0.5);
    if (process.env.OUT) {
      const out = processPage(img, r.corners, 0, 'auto');
      fs.writeFileSync(`${process.env.OUT}/${name}_scan.rgba`, out.data);
      fs.writeFileSync(`${process.env.OUT}/${name}_scan.json`, JSON.stringify({ width: out.width, height: out.height }));
    }
  });
}

test('nền trắng (không tách được giấy) → khung mặc định để người dùng tự kéo', () => {
  const img = { width: 400, height: 500, data: new Uint8ClampedArray(400 * 500 * 4).fill(240) };
  const r = detectDocument(img);
  assert.equal(r.confidence < 0.5, true);
  assert.equal(r.corners.length, 4);
});

test('đánh giá trang: bản quét nét khác trang khác, giống chính nó', { skip: !dir }, () => {
  const a = load('desk1'), b = load('desk3');
  const pa = processPage(a.img, a.meta.corners, 0, 'auto');
  const pb = processPage(b.img, b.meta.corners, 0, 'auto');
  const qa = analyzePage(pa), qb = analyzePage(pb);
  assert.ok(qa.sharpness > 120 && qb.sharpness > 120);
  assert.ok(pageSimilarity(qa.fingerprint, qa.fingerprint) > 0.99);
  assert.ok(pageSimilarity(qa.fingerprint, qb.fingerprint) < 0.9);
});

test('nhận thẻ màu có độ sáng bằng nền vải (thẻ đỏ trên vải xám)', async () => {
  const { detectDocument } = await import('../js/imaging.js');
  const W = 900, H = 675;
  const data = new Uint8ClampedArray(W * H * 4);
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  // thẻ đỏ (200,75,60) có độ sáng ≈ 110, nền vải xám ≈ 110 + hoa văn
  const C = [[250, 200], [640, 180], [655, 430], [240, 445]];
  const inside = (x, y) => {
    for (let i = 0; i < 4; i++) {
      const [ax, ay] = C[i], [bx, by] = C[(i + 1) % 4];
      if ((bx - ax) * (y - ay) - (by - ay) * (x - ax) < 0) return false;
    }
    return true;
  };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const o = (y * W + x) * 4;
    const t = Math.sin(x * 0.9) * Math.sin(y * 0.9) * 10 + (rnd() - 0.5) * 24;
    if (inside(x, y)) { data[o] = 200 + t / 3; data[o + 1] = 75 + t / 3; data[o + 2] = 60 + t / 3; }
    else { data[o] = 108 + t; data[o + 1] = 110 + t; data[o + 2] = 116 + t; }
    data[o + 3] = 255;
  }
  for (const opts of [{}, { minArea: 0.02, textFallback: false }]) {
    const r = detectDocument({ width: W, height: H, data }, opts);
    const err = Math.max(...r.corners.map((c, i) => Math.hypot(c[0] - C[i][0], c[1] - C[i][1])));
    assert.ok(r.mode === 'paper' && err < 12, `lệch ${err.toFixed(1)} px, chế độ ${r.mode}`);
  }
});
