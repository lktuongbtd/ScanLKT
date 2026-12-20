import test from 'node:test';
import assert from 'node:assert/strict';
import { buildReport, detectPrintedPageNumber, pageNumberIssues, repeatedWords, textIssues } from '../js/checker.js';
import { buildPdf } from '../js/pdf.js';

const q = (o = {}) => ({ width: 2000, height: 2800, brightness: 200, sharpness: 500, inkRatio: 0.05, contrast: 40, fingerprint: Array.from({ length: 816 }, () => Math.random() * 100), ...o });

test('trang tốt không có lỗi', () => {
  assert.deepEqual(buildReport([q(), q()], null), []);
});

test('mờ, tối, trắng, độ phân giải thấp, khác chiều, trùng', () => {
  const a = q();
  const issues = buildReport([
    a, q({ sharpness: 50 }), q({ brightness: 60 }), q({ inkRatio: 0.0005, contrast: 3 }),
    q({ width: 600, height: 800 }), q({ width: 2800, height: 2000 }), q({ fingerprint: a.fingerprint }),
  ], null);
  const titles = issues.map((i) => i.title);
  for (const t of ['Trang 2 bị mờ', 'Trang 3 chụp thiếu sáng', 'Trang 4 gần như trắng', 'Trang 5 độ phân giải thấp', 'Trang 6 khác chiều', 'Trang 7 có vẻ trùng trang 1']) {
    assert.ok(titles.some((x) => x.startsWith(t)), `thiếu: ${t}\n${titles.join('\n')}`);
  }
  assert.equal(issues[0].level, 'error');
});

test('số trang: thiếu, sai thứ tự, trùng số', () => {
  assert.equal(detectPrintedPageNumber('Nội dung\nabc\n- 3 -'), 3);
  assert.equal(detectPrintedPageNumber('Trang 12/20\nNội dung'), 12);
  assert.equal(detectPrintedPageNumber('Năm 2024 có 365 ngày'), null);
  const t = (n) => `Nội dung trang\n${n}`;
  const titles = pageNumberIssues([t(1), t(2), t(5), t(4), t(4)]).map((i) => i.title);
  assert.deepEqual(titles, ['Có thể thiếu trang 3–4', 'Sai thứ tự trang: số 4 đứng sau số 5', 'Trang 4 và 5 cùng ghi số trang 4']);
});

test('lặp từ có dấu tiếng Việt, không bắt nhầm', () => {
  assert.deepEqual(repeatedWords('Căn cứ của của Bộ Luật Lao động'), ['của của']);
  assert.deepEqual(repeatedWords('Đây là là văn bản'), ['là là']);
  assert.deepEqual(repeatedWords('thường thường xuyên'), ['thường thường']);
  assert.deepEqual(repeatedWords('cô cô đơn'.replace('cô cô', 'có cô')), []);
  assert.deepEqual(repeatedWords('mục 1 1 và a a'), []);
  const iss = textIssues({ text: 'của của', lines: [{ text: 'của của', confidence: 0.9 }] }, q(), 0);
  assert.equal(iss[0].title, 'Trang 1: lặp từ “của của”');
});

test('PDF hợp lệ: cấu trúc và bảng xref', () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 1, 2, 3, 0xff, 0xd9]);
  const bytes = buildPdf([{ jpeg, width: 100, height: 140 }, { jpeg, width: 140, height: 100 }], { title: 'Thử nghiệm' });
  const s = Buffer.from(bytes).toString('latin1');
  assert.ok(s.startsWith('%PDF-1.4'));
  assert.ok(s.trimEnd().endsWith('%%EOF'));
  assert.match(s, /\/Count 2/);
  assert.match(s, /MediaBox \[0 0 841\.89 595\.28\]/); // trang ngang
  const startxref = Number(/startxref\n(\d+)/.exec(s)[1]);
  assert.ok(s.slice(startxref).startsWith('xref'));
  const entries = s.slice(startxref).split('\n').slice(3, 10);
  for (const [k, line] of entries.entries()) {
    const off = Number(line.slice(0, 10));
    assert.ok(s.slice(off).startsWith(`${k + 1} 0 obj`), `xref sai cho đối tượng ${k + 1}`);
  }
});

test('đọc số trang khi OCR nhầm ký tự', () => {
  assert.equal(detectPrintedPageNumber('-1l-'), 1);
  assert.equal(detectPrintedPageNumber('- l -'), 1);
  assert.equal(detectPrintedPageNumber('-2-'), 2);
  assert.equal(detectPrintedPageNumber('“- 1O -”'), 10);
  assert.equal(detectPrintedPageNumber('Trang l2/15'), 12);
  assert.equal(detectPrintedPageNumber('- 11 -'), 11);
  assert.equal(detectPrintedPageNumber('Ill'), null);
});

test('PDF thẻ 2 mặt: mặt trước và mặt sau cùng hàng, đúng 85,6 mm', async () => {
  const { buildPdfSheets, cardSheets } = await import('../js/pdf.js');
  const jpeg = new Uint8Array([0xff, 0xd8, 1, 0xff, 0xd9]);
  const f = { jpeg, width: 1012, height: 638 }, b = { jpeg, width: 1012, height: 638 };
  const sheets = cardSheets([f, b]);
  assert.equal(sheets.length, 1);
  const [i1, i2] = sheets[0].items;
  assert.ok(Math.abs(i1.y - i2.y) < 0.01, 'cùng hàng');
  assert.ok(i2.x > i1.x + i1.w, 'mặt sau bên phải mặt trước');
  assert.ok(Math.abs(i1.w - 85.6 * 72 / 25.4) < 0.5, 'đúng chiều rộng thẻ thật');
  const s = Buffer.from(buildPdfSheets(sheets)).toString('latin1');
  assert.match(s, /\/Count 1/);
  const startxref = Number(/startxref\n(\d+)/.exec(s)[1]);
  const lines = s.slice(startxref).split('\n');
  const total = Number(lines[1].split(' ')[1]);
  for (let k = 1; k < total; k++) {
    const off = Number(lines[2 + k].slice(0, 10));
    assert.ok(s.slice(off).startsWith(`${k} 0 obj`), `xref sai ${k}`);
  }
  assert.equal(cardSheets(new Array(10).fill(f)).length, 2); // 5 thẻ → 4 hàng/tờ → 2 tờ
});
