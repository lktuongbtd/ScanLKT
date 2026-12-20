// Web Worker: xử lý ảnh nặng để giao diện không bị đứng.
import { detectDocument, processPageFull, analyzePage } from './imaging.js';

self.onmessage = (e) => {
  const { id, type } = e.data;
  try {
    if (type === 'detect') {
      const r = detectDocument(e.data.img, e.data.options || {});
      self.postMessage({ id, result: r });
    } else if (type === 'process') {
      const { img, corners, rotation, filter, maxSide, deskew, beforeSize } = e.data;
      const { out, before, skew } = processPageFull(img, corners, rotation, filter, maxSide, { deskew, beforeSize });
      const quality = analyzePage(out);
      const tr = [out.data.buffer];
      if (before && before.data.buffer !== out.data.buffer) tr.push(before.data.buffer);
      self.postMessage({ id, result: { img: out, before, skew, quality } }, tr);
    } else if (type === 'analyze') {
      self.postMessage({ id, result: analyzePage(e.data.img) });
    }
  } catch (err) {
    self.postMessage({ id, error: String((err && err.message) || err) });
  }
};
