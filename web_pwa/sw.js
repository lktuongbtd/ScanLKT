// Bộ nhớ đệm để mở ứng dụng khi không có mạng.
const VERSION = 'svp-web-1.2.1';
// Thư viện lớn (đọc chữ, đọc công thức) để riêng, không phải tải lại khi cập nhật ứng dụng
const VENDOR = 'svp-vendor-1';
const SHELL = [
  './', 'index.html', 'styles.css', 'manifest.webmanifest',
  'js/app.js', 'js/db.js', 'js/imaging.js', 'js/checker.js', 'js/pdf.js', 'js/worker.js', 'js/ocr.js', 'js/camera.js', 'js/math-worker.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== VERSION && k !== VENDOR).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  const isVendor = req.url.includes('/vendor/');
  e.respondWith((async () => {
    const cache = await caches.open(isVendor ? VENDOR : VERSION);
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit && isVendor) return hit; // thư viện đọc chữ: không đổi, dùng bản đã lưu
    try {
      // Mã ứng dụng: ưu tiên bản mới trên mạng, mất mạng thì dùng bản đã lưu
      const res = await fetch(req);
      if (res.ok) cache.put(req, res.clone());
      return res;
    } catch (err) {
      if (hit) return hit;
      if (req.mode === 'navigate') {
        const shell = await cache.match('index.html');
        if (shell) return shell;
      }
      throw err;
    }
  })());
});
