// Tạo thư mục dist/ để đăng lên GitHub Pages (hoặc bất kỳ máy chủ tĩnh nào).
import { cpSync, mkdirSync, rmSync, existsSync, writeFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const dist = join(root, 'dist');
const nm = join(root, 'node_modules');
rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });

for (const f of ['index.html', 'styles.css', 'manifest.webmanifest', 'sw.js', 'js', 'icons']) {
  cpSync(join(root, f), join(dist, f), { recursive: true });
}

const need = (p) => { if (!existsSync(p)) throw new Error(`Thiếu ${p} — hãy chạy "npm install" trước.`); return p; };
mkdirSync(join(dist, 'vendor/core'), { recursive: true });
mkdirSync(join(dist, 'vendor/lang'), { recursive: true });
cpSync(need(join(nm, 'tesseract.js/dist/tesseract.min.js')), join(dist, 'vendor/tesseract.min.js'));
cpSync(need(join(nm, 'tesseract.js/dist/worker.min.js')), join(dist, 'vendor/worker.min.js'));
for (const v of ['tesseract-core-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js', 'tesseract-core-relaxedsimd-lstm.wasm.js']) {
  cpSync(need(join(nm, 'tesseract.js-core', v)), join(dist, 'vendor/core', v));
}
cpSync(need(join(nm, '@tesseract.js-data/vie/4.0.0_best_int/vie.traineddata.gz')), join(dist, 'vendor/lang/vie.traineddata.gz'));
// Bộ chạy mô hình (onnxruntime-web, chỉ phần WebAssembly)
mkdirSync(join(dist, 'vendor/ort'), { recursive: true });
for (const v of ['ort.wasm.min.mjs', 'ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm']) {
  cpSync(need(join(nm, 'onnxruntime-web/dist', v)), join(dist, 'vendor/ort', v));
}
// KaTeX để hiển thị công thức
mkdirSync(join(dist, 'vendor/katex/fonts'), { recursive: true });
cpSync(need(join(nm, 'katex/dist/katex.min.js')), join(dist, 'vendor/katex/katex.min.js'));
cpSync(need(join(nm, 'katex/dist/katex.min.css')), join(dist, 'vendor/katex/katex.min.css'));
for (const f of readdirSync(join(nm, 'katex/dist/fonts'))) {
  if (f.endsWith('.woff2')) cpSync(join(nm, 'katex/dist/fonts', f), join(dist, 'vendor/katex/fonts', f));
}
// Mô hình đọc công thức (tạo bằng: python tools/prepare_math.py)
const math = join(root, '.cache/math');
if (existsSync(join(math, 'encoder.onnx'))) {
  cpSync(math, join(dist, 'vendor/math'), { recursive: true });
} else {
  console.warn('CẢNH BÁO: chưa có mô hình công thức (.cache/math). Chạy: python tools/prepare_math.py');
}
// GitHub Pages: không xử lý Jekyll
cpSync(join(root, 'index.html'), join(dist, '404.html'));
writeFileSync(join(dist, '.nojekyll'), '');
console.log('Đã tạo', dist);
