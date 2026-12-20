// Kiểm tra lỗi trước khi xuất PDF (chuyển từ bản app Flutter).
// Không dùng regex lookbehind để chạy được trên Safari iOS cũ.
import { pageSimilarity } from './imaging.js';

export const T = {
  darkBrightness: 95,
  blurSharpness: 120,
  blankInk: 0.0015,
  blankContrast: 6,
  minShortSide: 900,
  duplicateSimilarity: 0.9,
  lowConfidence: 0.5,
};

const LEVEL_ORDER = { error: 0, warning: 1, info: 2 };
const issue = (level, pageIndex, title, detail) => ({ level, pageIndex, title, detail });

export function pageQualityIssues(q, i) {
  const out = [];
  if (q.inkRatio < T.blankInk && q.contrast < T.blankContrast) {
    out.push(issue('warning', i, `Trang ${i + 1} gần như trắng`,
      'Có thể là trang thừa (mặt sau trống). Xoá nếu không cần.'));
    return out;
  }
  if (q.sharpness < T.blurSharpness) {
    out.push(issue('warning', i, `Trang ${i + 1} bị mờ / rung tay`,
      'Chữ có thể khó đọc khi in. Nên quét lại, giữ máy chắc tay và đủ sáng.'));
  }
  if (q.brightness < T.darkBrightness) {
    out.push(issue('warning', i, `Trang ${i + 1} chụp thiếu sáng`,
      'Chọn bộ lọc "Tự động làm đẹp" hoặc chụp lại nơi sáng hơn.'));
  }
  if (Math.min(q.width, q.height) < T.minShortSide) {
    out.push(issue('warning', i, `Trang ${i + 1} độ phân giải thấp`,
      `Ảnh chỉ ${q.width}×${q.height} điểm ảnh, in ra có thể bị vỡ chữ. Đưa máy lại gần tài liệu hơn khi chụp.`));
  }
  return out;
}

export function duplicateIssues(prints) {
  const out = [];
  const reported = new Set();
  for (let j = 1; j < prints.length; j++) {
    for (let i = 0; i < j; i++) {
      if (reported.has(i)) continue;
      if (pageSimilarity(prints[i], prints[j]) >= T.duplicateSimilarity) {
        reported.add(j);
        out.push(issue('error', j, `Trang ${j + 1} có vẻ trùng trang ${i + 1}`,
          'Hai trang gần như giống hệt nhau — có thể đã chụp một tờ hai lần. Kiểm tra và xoá bản thừa.'));
        break;
      }
    }
  }
  return out;
}

/** qs: [{width,height}], rotations: số độ đã xoay của từng trang (ảnh đã xử lý đã tính xoay thì truyền 0). */
export function orientationIssues(qs) {
  const n = qs.length;
  const land = [];
  for (let i = 0; i < n; i++) if (qs[i].width > qs[i].height) land.push(i);
  if (n < 2 || land.length === 0 || land.length === n) return [];
  const minority = land.length * 2 <= n ? land : [...Array(n).keys()].filter((i) => !land.includes(i));
  return minority.map((i) => issue('info', i, `Trang ${i + 1} khác chiều với các trang còn lại`,
    'Nếu trang bị xoay nhầm, mở trang và bấm nút xoay.'));
}

/** Tìm từ lặp liền nhau ("của của"), không phân biệt hoa thường. */
export function repeatedWords(text) {
  const tokens = text.match(/[\p{L}\p{N}]+|[^\p{L}\p{N}]+/gu) || [];
  const found = [];
  for (let k = 0; k + 2 < tokens.length; k++) {
    const a = tokens[k], sep = tokens[k + 1], b = tokens[k + 2];
    if (!/^\s+$/u.test(sep)) continue;
    if (a.length < 2 || !/^\p{L}+$/u.test(a)) continue;
    if (a.toLowerCase() === b.toLowerCase()) found.push(`${a} ${b}`);
  }
  return found;
}

const short = (s) => (s.length <= 40 ? s : `${s.slice(0, 40)}…`);

/** ocr: { text, lines: [{text, confidence 0–1}] } */
export function textIssues(ocr, q, i) {
  const out = [];
  if (!ocr.lines.length) {
    if (q.inkRatio > 0.02) {
      out.push(issue('info', i, `Trang ${i + 1} không nhận dạng được chữ`,
        'Trang có thể là hình ảnh, chữ viết tay, bị ngược đầu, hoặc quá mờ.'));
    }
    return out;
  }
  const low = ocr.lines.filter((l) => l.confidence != null && l.confidence < T.lowConfidence);
  if (low.length >= 3 && low.length >= ocr.lines.length * 0.15) {
    const sample = low.slice(0, 2).map((l) => `“${short(l.text.trim())}”`).join(', ');
    out.push(issue('warning', i, `Trang ${i + 1}: ${low.length} dòng chữ khó đọc`,
      `Ví dụ: ${sample}. Chữ có thể bị nhoè, mờ hoặc bị che. Nên chụp lại nếu đây là phần quan trọng.`));
  }
  const seen = new Set();
  // Chỉ xét những dòng đọc chắc chắn, tránh báo nhầm trên chữ nhoè
  const sure = ocr.lines.filter((l) => l.confidence == null || l.confidence >= 0.75).map((l) => l.text).join('\n');
  for (const phrase of repeatedWords(sure)) {
    const key = phrase.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(issue('info', i, `Trang ${i + 1}: lặp từ “${phrase}”`, 'Có thể là lỗi đánh máy trong văn bản gốc.'));
    if (seen.size >= 5) break;
  }
  return out;
}

const PAGE_NUMBER_PATTERNS = [
  /^(?:trang|page|tr\.)\s*(\d{1,3})(?:\s*\/\s*\d{1,3})?\s*$/i,
  /^[-–—]?\s*(\d{1,3})\s*[-–—]?$/,
  /^(\d{1,3})\s*\/\s*\d{1,3}$/,
];

// Sửa nhầm lẫn hay gặp của OCR ở dòng chỉ có số trang: "1l" → 1, l/I/| → 1, O/o cạnh số → 0
function fixDigits(line) {
  const junk = '\\s\\-–—.~_=<>«»„“”"\'';
  const digitish = new RegExp(`^[${junk}]*[\\dlI|Oo]{1,4}[${junk}]*$`);
  const prefixed = /^(?:trang|page|tr\.)\s*[\dlI|Oo]{1,4}/i;
  if (!/[\d\-–—]/.test(line) || !(digitish.test(line) || prefixed.test(line))) return line;
  let s = line;
  const m = /^((?:trang|page|tr\.)\s*)(.*)$/i.exec(s);
  const head = m ? m[1] : '';
  s = m ? m[2] : s;
  s = s.replace(/1[lI|]/g, '1').replace(/[lI|]/g, '1').replace(/(\d)[Oo]/g, '$10').replace(/[Oo](\d)/g, '0$1');
  s = s.replace(new RegExp(`^[${junk.replace('\\-–—', '')}]+|[${junk.replace('\\-–—', '')}]+$`, 'g'), '');
  return head + s;
}

export function detectPrintedPageNumber(text) {
  const lines = text.split('\n').map((l) => fixDigits(l.trim())).filter(Boolean);
  if (!lines.length) return null;
  const candidates = [...lines.slice(-3).reverse(), ...lines.slice(0, 2)];
  for (const c of candidates) {
    for (const p of PAGE_NUMBER_PATTERNS) {
      const m = p.exec(c);
      if (m) {
        const n = parseInt(m[1], 10);
        if (n > 0 && n < 1000) return n;
      }
    }
  }
  return null;
}

export function pageNumberIssues(texts) {
  const found = [];
  texts.forEach((t, i) => {
    const n = detectPrintedPageNumber(t || '');
    if (n != null) found.push([i, n]);
  });
  if (found.length < 2) return [];
  const out = [];
  for (let k = 1; k < found.length; k++) {
    const [prevIdx, prevNum] = found[k - 1];
    const [idx, num] = found[k];
    if (num === prevNum) {
      out.push(issue('error', idx, `Trang ${prevIdx + 1} và ${idx + 1} cùng ghi số trang ${num}`,
        'Có thể một tờ bị chụp hai lần. Xem lại và xoá trang thừa.'));
    } else if (num < prevNum) {
      out.push(issue('error', idx, `Sai thứ tự trang: số ${num} đứng sau số ${prevNum}`,
        `Trang ${idx + 1} trong tài liệu ghi số trang ${num} nhưng nằm sau trang ghi số ${prevNum}. Dùng nút di chuyển trang để đổi lại.`));
    } else if (num - prevNum > idx - prevIdx) {
      const from = prevNum + (idx - prevIdx), to = num - 1;
      out.push(issue('error', idx, `Có thể thiếu trang ${from === to ? from : `${from}–${to}`}`,
        `Giữa trang ghi số ${prevNum} và trang ghi số ${num} còn thiếu trang. Bấm "Chụp thêm" để bổ sung.`));
    }
  }
  return out;
}

/** Tổng hợp. qualities: kết quả analyzePage từng trang; ocrs: mảng (hoặc null) kết quả OCR. */
export function buildReport(qualities, ocrs) {
  if (!qualities.length) {
    return [issue('error', null, 'Tài liệu chưa có trang nào', 'Hãy chụp ít nhất một trang trước khi xuất.')];
  }
  const issues = [];
  qualities.forEach((q, i) => {
    issues.push(...pageQualityIssues(q, i));
    if (ocrs && ocrs[i]) issues.push(...textIssues(ocrs[i], q, i));
  });
  issues.push(...duplicateIssues(qualities.map((q) => q.fingerprint)));
  issues.push(...orientationIssues(qualities));
  if (ocrs) {
    // Ưu tiên số đọc được ở dải đầu/cuối trang (đã phóng to), nếu không có thì dùng cả trang
    issues.push(...pageNumberIssues(ocrs.map((o) => {
      if (!o) return '';
      if (o.marginText && detectPrintedPageNumber(o.marginText) != null) return o.marginText;
      return o.text;
    })));
  }
  issues.sort((a, b) => (LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level]) || ((a.pageIndex ?? -1) - (b.pageIndex ?? -1)));
  return issues;
}
