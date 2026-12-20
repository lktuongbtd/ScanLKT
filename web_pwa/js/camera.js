// Màn hình máy quét: camera trực tiếp, tự nhận khung giấy, tự chụp khi máy đứng yên,
// chụp liên tục nhiều trang vào cùng một tài liệu.

const LIVE_SIZE = 360;           // cạnh dài khung hình dùng để dò mép giấy
const STABLE_MS = 900;           // giữ yên bao lâu thì tự chụp
const STABLE_MOVE = 0.014;       // độ xê dịch trung bình cho phép (so với đường chéo)
const MIN_AREA = 0.04;           // tờ giấy / thẻ phải chiếm tối thiểu 4% khung hình
const MIN_CONF = 0.55;
const TEXT_CONF = 0.45;        // khung theo vùng chữ (không thấy mép giấy)
const CARD_RATIO = 85.6 / 53.98; // thẻ CCCD / ngân hàng

const P = {
  close: 'M19 6.4 17.6 5 12 10.6 6.4 5 5 6.4 10.6 12 5 17.6 6.4 19 12 13.4 17.6 19 19 17.6 13.4 12z',
  flash: 'M7 2v11h3v9l7-12h-4l4-8z',
  image: 'M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zm0 12.5V18h16v-3l-4-4-5 5-3-3-4 3.5zM8 7a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
  undo: 'M12.5 8c-2.65 0-5.05 1-6.9 2.6L2 7v9h9l-3.62-3.62A7.95 7.95 0 0 1 20.36 16l2.37-.78A10.5 10.5 0 0 0 12.5 8z',
};
const ic = (n) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="${P[n]}"/></svg>`;

export function cameraSupported() {
  return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia) && window.isSecureContext !== false;
}

function polyArea(q) {
  let a = 0;
  for (let i = 0; i < 4; i++) { const [x1, y1] = q[i], [x2, y2] = q[(i + 1) % 4]; a += x1 * y2 - x2 * y1; }
  return Math.abs(a) / 2;
}

/**
 * opts.detect(img, options) → Promise<{corners, confidence}>  (img = {width,height,data})
 * opts.capture(blob, liveCorners|null)   – nhận ảnh vừa chụp (toạ độ góc theo ảnh đó)
 * opts.undo() → Promise<boolean>         – bỏ trang vừa chụp
 * opts.gallery()                          – mở thư viện ảnh
 * opts.done()                             – bấm Xong
 * opts.startCount                         – số trang đã có trong tài liệu
 * Trả về đối tượng điều khiển { close(), setCount(n, thumbBlob) } hoặc ném lỗi nếu không mở được camera.
 */
export async function openScanner(opts) {
  const card = opts.mode === 'card';
  const minArea = card ? 0.02 : MIN_AREA;
  const detectOpts = card ? { refine: false, workSize: LIVE_SIZE, minArea, textFallback: false } : { refine: false, workSize: LIVE_SIZE };
  const el = document.createElement('div');
  el.className = 'scanner' + (card ? ' card-mode' : '');
  el.innerHTML = `
    <div class="sc-top">
      <button class="sc-ibtn" data-a="close" aria-label="Đóng">${ic('close')}</button>
      <div class="sc-title">${card ? '<b class="sc-side">Mặt trước</b>' : 'Trang <b class="sc-next">1</b>'}</div>
      <button class="sc-ibtn sc-torch" data-a="torch" aria-label="Đèn" hidden>${ic('flash')}</button>
      <button class="sc-auto on" data-a="auto">Tự chụp: <b>Bật</b></button>
    </div>
    <div class="sc-stage">
      <video class="sc-video" playsinline muted autoplay></video>
      <canvas class="sc-overlay"></canvas>
      <div class="sc-hint">Đang mở camera…</div>
      <div class="sc-flash"></div>
    </div>
    <div class="sc-bottom">
      <div class="sc-left">
        <button class="sc-thumb" data-a="undo" aria-label="Bỏ trang vừa chụp" hidden><img alt=""><span class="sc-count">0</span><i class="sc-undo">${ic('undo')}</i></button>
        <button class="sc-ibtn sc-gal" data-a="gallery" aria-label="Chọn ảnh có sẵn">${ic('image')}</button>
      </div>
      <button class="sc-shutter" data-a="shot" aria-label="Chụp"><svg viewBox="0 0 80 80"><circle class="ring-bg" cx="40" cy="40" r="36"/><circle class="ring" cx="40" cy="40" r="36"/></svg></button>
      <div class="sc-right"><button class="sc-done" data-a="done" disabled>Xong</button></div>
    </div>`;
  document.body.appendChild(el);
  const $ = (s) => el.querySelector(s);
  const video = $('.sc-video'), overlay = $('.sc-overlay'), hint = $('.sc-hint');
  const ring = $('.ring');
  const RING_LEN = 2 * Math.PI * 36;
  ring.style.strokeDasharray = RING_LEN;
  ring.style.strokeDashoffset = RING_LEN;

  let stream = null, track = null, closed = false, torchOn = false;
  let autoOn = localStorage.getItem('svp-auto') !== '0';
  let count = opts.startCount || 0;
  let lastThumbUrl = null;

  const setAutoUi = () => {
    const b = $('.sc-auto');
    b.classList.toggle('on', autoOn);
    b.querySelector('b').textContent = autoOn ? 'Bật' : 'Tắt';
  };
  setAutoUi();

  async function startCamera() {
    const tries = [
      { facingMode: { ideal: 'environment' }, width: { ideal: 4096 }, height: { ideal: 3072 } },
      { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1440 } },
      { facingMode: 'environment' },
      true,
    ];
    let lastErr;
    for (const v of tries) {
      try { stream = await navigator.mediaDevices.getUserMedia({ video: v, audio: false }); break; } catch (e) {
        lastErr = e;
        if (e && (e.name === 'NotAllowedError' || e.name === 'SecurityError')) break;
      }
    }
    if (!stream) throw lastErr || new Error('Không mở được camera');
    track = stream.getVideoTracks()[0];
    try {
      const caps = track.getCapabilities ? track.getCapabilities() : {};
      if (caps.torch) $('.sc-torch').hidden = false;
      if (caps.focusMode && caps.focusMode.includes('continuous')) {
        track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
      }
    } catch { /* không hỗ trợ */ }
    video.srcObject = stream;
    await video.play().catch(() => {});
    await new Promise((r) => (video.videoWidth ? r() : video.addEventListener('loadedmetadata', r, { once: true })));
  }

  function stopCamera() {
    if (stream) stream.getTracks().forEach((t) => t.stop());
    stream = null; track = null;
    video.srcObject = null;
  }

  // ---- hiển thị: video phủ kín khung (cover), tính phép quy đổi toạ độ
  let view = { s: 1, ox: 0, oy: 0 };
  function layout() {
    const r = $('.sc-stage').getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    overlay.width = Math.round(r.width * dpr); overlay.height = Math.round(r.height * dpr);
    overlay.style.width = `${r.width}px`; overlay.style.height = `${r.height}px`;
    const vw = video.videoWidth || 1, vh = video.videoHeight || 1;
    const s = Math.max(r.width / vw, r.height / vh);
    view = { s: s * dpr, ox: (r.width - vw * s) / 2 * dpr, oy: (r.height - vh * s) / 2 * dpr };
  }
  const ro = new ResizeObserver(layout);
  ro.observe($('.sc-stage'));

  // ---- dò khung liên tục
  const small = document.createElement('canvas');
  const sctx = small.getContext('2d', { willReadFrequently: true });
  let quad = null;          // góc theo toạ độ video (đã làm mượt)
  let quadConf = 0;
  let quadMode = 'paper';
  const sideName = () => (((count - (opts.startCount || 0)) % 2) ? 'mặt sau' : 'mặt trước');
  let history = [];          // [{t, q}]
  let stableSince = 0;
  let busy = false, capturing = false;
  let armed = true;          // sau khi tự chụp, chờ đổi trang mới chụp tiếp
  let lostSince = 0;
  let lastSig = null;        // "chữ ký" ảnh trang vừa chụp để biết đã lật sang trang khác chưa

  // "Chữ ký" nội dung bên trong khung giấy (lưới 12×16 đã chuẩn hoá độ sáng):
  // cùng một trang dù rung tay vẫn giống nhau, sang trang khác thì khác hẳn.
  function quadSig(id, q) {
    const GX = 12, GY = 16, out = new Float32Array(GX * GY);
    const { width: w, height: h, data } = id;
    const [tl, tr, br, bl] = q;
    let m = 0;
    for (let j = 0; j < GY; j++) for (let i = 0; i < GX; i++) {
      let sum = 0, n = 0;
      // lấy trung bình 5×5 điểm rải đều trong ô
      for (let b = 0; b < 5; b++) for (let a = 0; a < 5; a++) {
        const u = (i + (a + 0.5) / 5) / GX, v = (j + (b + 0.5) / 5) / GY;
        const x = (tl[0] * (1 - u) + tr[0] * u) * (1 - v) + (bl[0] * (1 - u) + br[0] * u) * v;
        const y = (tl[1] * (1 - u) + tr[1] * u) * (1 - v) + (bl[1] * (1 - u) + br[1] * u) * v;
        const xi = Math.round(x), yi = Math.round(y);
        if (xi < 0 || yi < 0 || xi >= w || yi >= h) continue;
        const o = (yi * w + xi) * 4; sum += data[o] + data[o + 1] + data[o + 2]; n++;
      }
      out[j * GX + i] = n ? sum / n : 0; m += out[j * GX + i];
    }
    m /= out.length;
    let sd = 0; for (const v of out) sd += (v - m) ** 2;
    sd = Math.sqrt(sd / out.length) || 1;
    for (let k = 0; k < out.length; k++) out[k] = (out[k] - m) / sd;
    return out;
  }
  const sigDiff = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]); return s / a.length; };
  let curSig = null;
  const SIG_NEW_PAGE = 0.7;
  let newPageHits = 0;

  async function tick() {
    if (closed) return;
    if (!busy && !capturing && video.readyState >= 2 && video.videoWidth) {
      busy = true;
      const vw = video.videoWidth, vh = video.videoHeight;
      const k = LIVE_SIZE / Math.max(vw, vh);
      small.width = Math.round(vw * k); small.height = Math.round(vh * k);
      sctx.drawImage(video, 0, 0, small.width, small.height);
      const id = sctx.getImageData(0, 0, small.width, small.height);
      try {
        const r = await opts.detect({ width: id.width, height: id.height, data: id.data.slice() }, detectOpts);
        curSig = r.confidence >= (r.mode === 'text' ? TEXT_CONF : MIN_CONF) ? quadSig(id, r.corners) : null;
        if (!closed) onDetect(r, k, vw, vh, curSig);
      } catch (e) { console.warn(e); }
      busy = false;
    }
    draw();
    if (!closed) requestAnimationFrame(tick);
  }

  function onDetect(r, k, vw, vh, sig) {
    const now = performance.now();
    const q = r.corners.map(([x, y]) => [x / k, y / k]);
    const textMode = r.mode === 'text';
    const good = r.confidence >= (textMode ? TEXT_CONF : MIN_CONF) && polyArea(q) >= minArea * vw * vh;
    const diag = Math.hypot(vw, vh);
    if (!good) {
      if (!lostSince) lostSince = now;
      if (now - lostSince > 400) { quad = null; quadConf = 0; history = []; stableSince = 0; }
      if (now - lostSince > 250) armed = true; // giấy đã rời khung → sẵn sàng chụp trang mới
      setHint(card
        ? `Đặt ${sideName()} lên mặt bàn tối màu, đưa vào giữa khung`
        : r.confidence > 0.25 ? 'Đưa cả tờ giấy vào khung, trên nền khác màu' : 'Đặt tờ giấy lên mặt bàn tối màu hơn giấy');
      return;
    }
    lostSince = 0;
    // làm mượt
    if (quad) {
      const jump = Math.max(...q.map((p, i) => Math.hypot(p[0] - quad[i][0], p[1] - quad[i][1]))) / diag;
      const a = jump > 0.08 ? 1 : 0.55;
      quad = quad.map((p, i) => [p[0] + (q[i][0] - p[0]) * a, p[1] + (q[i][1] - p[1]) * a]);
    } else quad = q;
    quadConf = r.confidence;
    quadMode = r.mode;
    history.push({ t: now, q });
    history = history.filter((h) => now - h.t < STABLE_MS + 400);
    const recent = history.filter((h) => now - h.t <= STABLE_MS);
    // Độ xê dịch: so mỗi khung hình với vị trí trung bình, lấy mức 80% (bỏ qua nhiễu lẻ tẻ)
    let moving = 1;
    if (recent.length >= 3 && now - recent[0].t >= STABLE_MS * 0.6) {
      const mean = [0, 1, 2, 3].map((i) => [
        recent.reduce((a, h) => a + h.q[i][0], 0) / recent.length,
        recent.reduce((a, h) => a + h.q[i][1], 0) / recent.length]);
      const devs = recent.map((h) => h.q.reduce((a, p, i) => a + Math.hypot(p[0] - mean[i][0], p[1] - mean[i][1]), 0) / 4 / diag).sort((a, b) => a - b);
      moving = devs[Math.min(devs.length - 1, Math.floor(devs.length * 0.8))];
    }
    // đã lật sang trang khác: nội dung khác hẳn trong 3 khung hình liên tiếp
    if (!armed && sig && lastSig) {
      newPageHits = sigDiff(sig, lastSig) > SIG_NEW_PAGE ? newPageHits + 1 : 0;
      if (newPageHits >= 3) { armed = true; newPageHits = 0; }
    }
    if (window.__svpDebug) window.__svpDebug.push({ t: Math.round(now), conf: r.confidence, armed, moving, n: recent.length, diff: sig && lastSig ? sigDiff(sig, lastSig) : null });
    if (moving < STABLE_MOVE) { if (!stableSince) stableSince = now; } else stableSince = 0;
    const what = card ? `Thấy ${sideName()}` : textMode ? 'Không thấy mép giấy — cắt theo vùng chữ' : 'Thấy tờ giấy';
    if (!autoOn) { setHint(`${what} — bấm nút tròn để chụp`); return; }
    if (!armed) { setHint(card ? 'Đã chụp mặt trước. Lật thẻ sang mặt sau' : 'Đã chụp. Lật sang trang tiếp theo'); stableSince = 0; return; }
    if (stableSince) {
      setHint('Giữ yên máy…');
      if (now - stableSince >= STABLE_MS) shoot(true);
    } else setHint(`${what} — giữ yên máy để tự chụp`);
  }

  function setHint(t) { if (hint.textContent !== t) hint.textContent = t; }

  function draw() {
    const ctx = overlay.getContext('2d');
    ctx.clearRect(0, 0, overlay.width, overlay.height);
    let prog = 0;
    if (quad) {
      const pts = quad.map(([x, y]) => [view.ox + x * view.s, view.oy + y * view.s]);
      const steady = stableSince && autoOn && armed;
      prog = steady ? Math.min(1, (performance.now() - stableSince) / STABLE_MS) : 0;
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.closePath();
      const text = quadMode === 'text';
      ctx.fillStyle = steady ? 'rgba(76,175,80,0.28)' : text ? 'rgba(255,152,0,0.18)' : 'rgba(33,150,243,0.22)';
      ctx.fill();
      ctx.lineWidth = 3 * (window.devicePixelRatio > 1 ? 2 : 1);
      ctx.setLineDash(text && !steady ? [14, 10] : []);
      ctx.strokeStyle = steady ? '#66BB6A' : text ? '#FFA726' : '#42A5F5';
      ctx.stroke();
      ctx.setLineDash([]);
      for (const [x, y] of pts) { ctx.beginPath(); ctx.arc(x, y, 7 * Math.min(2, window.devicePixelRatio || 1), 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill(); }
    }
    else if (card) {
      // khung gợi ý cỡ thẻ ở giữa màn hình
      const W = overlay.width, H = overlay.height;
      const cw = Math.min(W * 0.8, H * 0.5 * CARD_RATIO), ch = cw / CARD_RATIO;
      const x = (W - cw) / 2, y = (H - ch) / 2, r = ch * 0.07;
      ctx.beginPath();
      ctx.moveTo(x + r, y); ctx.arcTo(x + cw, y, x + cw, y + ch, r); ctx.arcTo(x + cw, y + ch, x, y + ch, r);
      ctx.arcTo(x, y + ch, x, y, r); ctx.arcTo(x, y, x + cw, y, r); ctx.closePath();
      ctx.setLineDash([16, 12]);
      ctx.lineWidth = 2 * Math.min(2, window.devicePixelRatio || 1);
      ctx.strokeStyle = 'rgba(255,255,255,0.75)';
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ring.style.strokeDashoffset = RING_LEN * (1 - prog);
  }

  // ---- chụp
  async function grabFrame() {
    const vw = video.videoWidth, vh = video.videoHeight;
    const c = document.createElement('canvas');
    c.width = vw; c.height = vh;
    c.getContext('2d').drawImage(video, 0, 0, vw, vh);
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.93));
    c.width = 0; c.height = 0;
    return { blob, width: vw, height: vh };
  }

  async function shoot(auto) {
    if (capturing || closed || !video.videoWidth) return;
    capturing = true;
    try {
      const fl = $('.sc-flash');
      fl.classList.remove('go'); void fl.offsetWidth; fl.classList.add('go');
      if (navigator.vibrate) navigator.vibrate(30);
      const live = quad && quadConf >= (quadMode === 'text' ? TEXT_CONF : MIN_CONF) ? quad.map((p) => [...p]) : null;
      lastSig = curSig;
      const frame = await grabFrame();
      armed = false;
      stableSince = 0; history = [];
      count++;
      updateCounter();
      showThumb(frame.blob);
      opts.capture(frame.blob, live, { width: frame.width, height: frame.height, auto, mode: live ? quadMode : 'none' });
      if (card && opts.maxShots && count - (opts.startCount || 0) >= opts.maxShots) {
        setHint('Đã chụp đủ hai mặt');
        setTimeout(async () => { if (!closed) { await close(); opts.done(); } }, 500);
      }
    } catch (e) {
      alert('Không chụp được: ' + e.message);
    } finally {
      capturing = false;
    }
  }

  function showThumb(blob) {
    const t = $('.sc-thumb');
    if (lastThumbUrl) URL.revokeObjectURL(lastThumbUrl);
    lastThumbUrl = blob ? URL.createObjectURL(blob) : null;
    t.hidden = !blob || count === (opts.startCount || 0);
    if (blob) t.querySelector('img').src = lastThumbUrl;
  }
  function updateCounter() {
    if (card) $('.sc-side').textContent = sideName() === 'mặt sau' ? 'Mặt sau' : 'Mặt trước';
    else $('.sc-next').textContent = count + 1;
    $('.sc-count').textContent = count;
    const d = $('.sc-done');
    d.disabled = count === 0;
    d.textContent = count ? `Xong (${count})` : 'Xong';
  }
  updateCounter();

  async function close() {
    if (closed) return;
    closed = true;
    ro.disconnect();
    stopCamera();
    document.removeEventListener('visibilitychange', onVis);
    if (lastThumbUrl) URL.revokeObjectURL(lastThumbUrl);
    el.remove();
  }

  const onVis = async () => {
    if (closed) return;
    if (document.hidden) stopCamera();
    else if (!stream) { try { await startCamera(); layout(); } catch { /* bỏ qua */ } }
  };
  document.addEventListener('visibilitychange', onVis);

  el.addEventListener('click', async (e) => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (!a) return;
    if (a === 'shot') shoot(false);
    else if (a === 'auto') { autoOn = !autoOn; localStorage.setItem('svp-auto', autoOn ? '1' : '0'); setAutoUi(); stableSince = 0; armed = true; }
    else if (a === 'torch' && track) {
      torchOn = !torchOn;
      track.applyConstraints({ advanced: [{ torch: torchOn }] }).catch(() => {});
      $('.sc-torch').classList.toggle('on', torchOn);
    } else if (a === 'undo') {
      if (count <= (opts.startCount || 0)) return;
      if (!confirm('Bỏ trang vừa chụp?')) return;
      const ok = await opts.undo();
      if (ok) { count--; updateCounter(); showThumb(null); armed = true; }
    } else if (a === 'gallery') { opts.gallery(); }
    else if (a === 'done') { await close(); opts.done(); }
    else if (a === 'close') {
      if (count > (opts.startCount || 0)) { await close(); opts.done(); } else { await close(); opts.cancel && opts.cancel(); }
    }
  });

  try {
    await startCamera();
  } catch (e) {
    await close();
    throw e;
  }
  layout();
  setHint(card ? 'Đặt mặt trước của thẻ lên mặt bàn tối màu' : 'Đưa cả tờ giấy vào khung');
  requestAnimationFrame(tick);

  return {
    close,
    setThumb(blob) { if (!closed && blob) showThumb(blob); },
    /** Bỏ trang vừa chụp vì trùng trang trước (tự chụp nhầm lần hai). */
    dropDuplicate() {
      if (closed) return;
      count = Math.max(opts.startCount || 0, count - 1);
      updateCounter();
      setHint('Trang này đã chụp rồi — lật sang trang tiếp theo');
    },
    get open() { return !closed; },
  };
}
