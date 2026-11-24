(() => {
  const yr = document.getElementById('yr');
  if (yr) yr.textContent = new Date().getFullYear();

  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- project videos: play only when visible ---------- */
  document.querySelectorAll('.proj video').forEach((v) => {
    if (reduce) { v.controls = true; return; }
    new IntersectionObserver(([e]) => {
      if (e.isIntersecting) v.play().catch(() => { v.controls = true; });
      else v.pause();
    }, { threshold: 0.35 }).observe(v);
  });

  /* ---------- line follower debug view ---------- */
  const cv = document.getElementById('lf');
  if (!cv) return;
  const ctx = cv.getContext('2d');
  const pauseBtn = document.getElementById('lf-pause');

  const C = {
    bg: '#0b1013', track: '#e4e9e6', roi: 'rgba(108,199,218,.55)', contour: '#6cc7da',
    amber: '#e9a23b', muted: '#7d8c93', grid: 'rgba(255,255,255,.035)', text: '#c9d3d6'
  };
  const MONO = '500 12px "JetBrains Mono", ui-monospace, monospace';

  let W = 0, H = 0, dpr = 1, grain = null;
  let s0 = 0;            // distance travelled (world px)
  let p = 0;             // robot lateral position (world px)
  let lastErr = 0, steer = 0;
  const hist = [];
  const bumps = [];      // track bends added by the visitor
  let drag = null;
  let running = !reduce, visible = true, last = 0;
  const SPEED = 95, KP = 2.4, KD = 0.08;

  function base(s) {
    return W * (0.17 * Math.sin(s / 260) + 0.06 * Math.sin(s / 93 + 1.3) + 0.1 * Math.sin(s / 470 + 0.4));
  }
  function xw(s, skip) {
    let x = base(s);
    for (const b of bumps) if (b !== skip) x += b.a * Math.exp(-(((s - b.s) / b.w) ** 2));
    return x;
  }
  const sx = (s) => xw(s) - p + W / 2;          // world -> screen x
  const sAt = (y) => s0 + (H - y);              // screen y -> world s
  const trackW = () => Math.max(20, W * 0.072);

  function makeGrain() {
    const g = document.createElement('canvas');
    g.width = g.height = 128;
    const gx = g.getContext('2d');
    const img = gx.createImageData(128, 128);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = Math.random() * 255;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 14;
    }
    gx.putImageData(img, 0, 0);
    grain = ctx.createPattern(g, 'repeat');
  }

  function resize() {
    const r = cv.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = r.width; H = r.height;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    makeGrain();
    p = xw(sAt(H * 0.72));
    draw();
  }

  function step(dt) {
    s0 += SPEED * dt;
    // centroid of the region of interest = what the robot "sees"
    const { err } = measure();
    const dErr = (err - lastErr) / Math.max(dt, 1e-3);
    const u = KP * err + KD * dErr;              // px per second, lateral
    p += u * dt;
    steer = Math.max(-1, Math.min(1, u / (W * 0.9)));
    lastErr = err;
    hist.push(err);
    if (hist.length > 260) hist.shift();
    for (let i = bumps.length - 1; i >= 0; i--) if (bumps[i] !== drag && bumps[i].s < s0 - 400) bumps.splice(i, 1);
  }

  function roi() { return { y0: H * 0.56, y1: H * 0.84 }; }

  function measure() {
    const { y0, y1 } = roi();
    let sum = 0, n = 0;
    for (let y = y0; y <= y1; y += 4) { sum += sx(sAt(y)); n++; }
    const cx = sum / n;
    return { cx, cy: (y0 + y1) / 2, err: cx - W / 2 };
  }

  function draw() {
    if (!W) return;
    const tw = trackW();
    ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H);

    // floor grid (moves with the robot)
    ctx.strokeStyle = C.grid; ctx.lineWidth = 1;
    const gs = 44, off = s0 % gs;
    ctx.beginPath();
    for (let y = H + off; y > -gs; y -= gs) { ctx.moveTo(0, y); ctx.lineTo(W, y); }
    const ox = (-p % gs + gs) % gs;
    for (let x = ox; x < W; x += gs) { ctx.moveTo(x, 0); ctx.lineTo(x, H); }
    ctx.stroke();

    // thresholded track
    ctx.strokeStyle = C.track; ctx.lineWidth = tw; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let y = -20; y <= H + 20; y += 6) {
      const x = sx(sAt(y));
      y === -20 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    }
    ctx.stroke();
    if (grain) { ctx.fillStyle = grain; ctx.fillRect(0, 0, W, H); }

    // region of interest
    const { y0, y1 } = roi();
    ctx.setLineDash([5, 5]); ctx.strokeStyle = C.roi; ctx.lineWidth = 1;
    ctx.strokeRect(10.5, Math.round(y0) + 0.5, W - 21, Math.round(y1 - y0));
    ctx.setLineDash([]);

    // contour inside ROI
    ctx.strokeStyle = C.contour; ctx.lineWidth = 2;
    ctx.beginPath();
    const L = [], R = [];
    for (let y = y0; y <= y1; y += 4) { const x = sx(sAt(y)); L.push([x - tw / 2, y]); R.push([x + tw / 2, y]); }
    L.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    R.reverse().forEach(([x, y]) => ctx.lineTo(x, y));
    ctx.closePath(); ctx.stroke();

    // centre reference
    ctx.setLineDash([2, 6]); ctx.strokeStyle = C.muted; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(W / 2 + 0.5, 0); ctx.lineTo(W / 2 + 0.5, H - 56); ctx.stroke();
    ctx.setLineDash([]);

    // centroid + error
    const m = measure();
    ctx.strokeStyle = C.amber; ctx.fillStyle = C.amber; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(W / 2, m.cy); ctx.lineTo(m.cx, m.cy); ctx.stroke();
    ctx.beginPath(); ctx.arc(m.cx, m.cy, 7, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(m.cx, m.cy, 2.5, 0, Math.PI * 2); ctx.fill();

    // robot heading marker at bottom centre
    ctx.save();
    ctx.translate(W / 2, H - 66);
    ctx.rotate(steer * 0.6);
    ctx.fillStyle = C.amber;
    ctx.beginPath(); ctx.moveTo(0, -12); ctx.lineTo(8, 6); ctx.lineTo(0, 2); ctx.lineTo(-8, 6); ctx.closePath(); ctx.fill();
    ctx.restore();

    // scope strip
    const sh = 46, sy = H - sh;
    ctx.fillStyle = 'rgba(11,16,19,.92)'; ctx.fillRect(0, sy, W, sh);
    ctx.strokeStyle = 'rgba(255,255,255,.08)'; ctx.beginPath(); ctx.moveTo(0, sy + 0.5); ctx.lineTo(W, sy + 0.5);
    ctx.moveTo(0, sy + sh / 2 + 0.5); ctx.lineTo(W, sy + sh / 2 + 0.5); ctx.stroke();
    if (hist.length > 1) {
      ctx.strokeStyle = C.contour; ctx.lineWidth = 1.5; ctx.beginPath();
      const span = W - 20, k = (sh / 2 - 6) / (W * 0.1);
      hist.forEach((e, i) => {
        const x = 10 + (i / 259) * span;
        const y = sy + sh / 2 - Math.max(-sh / 2 + 4, Math.min(sh / 2 - 4, e * k));
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      });
      ctx.stroke();
    }

    // readouts
    ctx.font = MONO; ctx.textBaseline = 'top';
    const pad = 14;
    const err = Math.round(m.err);
    const lines = [
      ['err', (err > 0 ? '+' : err < 0 ? '−' : ' ') + Math.abs(err) + ' px'],
      ['steer', (steer >= 0 ? '+' : '−') + Math.abs(steer).toFixed(2)],
      ['Kp/Kd', KP.toFixed(1) + ' / ' + KD.toFixed(2)],
    ];
    ctx.fillStyle = 'rgba(11,16,19,.78)';
    ctx.fillRect(pad - 6, pad - 6, 150, lines.length * 18 + 8);
    lines.forEach(([k, v], i) => {
      ctx.fillStyle = C.muted; ctx.fillText(k, pad, pad + i * 18);
      ctx.fillStyle = i === 0 ? C.amber : C.text; ctx.fillText(v, pad + 60, pad + i * 18);
    });
    ctx.fillStyle = C.muted; ctx.textAlign = 'right';
    ctx.fillText(running ? 'live' : 'paused', W - pad, pad);
    ctx.fillText('error', W - pad, sy + 6);
    ctx.textAlign = 'left';
  }

  function frame(t) {
    const dt = Math.min(0.05, (t - (last || t)) / 1000);
    last = t;
    if (running && visible) step(dt);
    draw();
    if (running && visible) requestAnimationFrame(frame);
    else last = 0;
  }
  function kick() { if (running && visible && !last) requestAnimationFrame(frame); }

  // drag to bend the track
  function local(e) { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
  function setBend(b, x, y) {
    b.s = sAt(Math.min(y, H - 60));
    b.a = x - (xw(b.s, b) - p + W / 2);
    b.a = Math.max(-W * 0.45, Math.min(W * 0.45, b.a));
  }
  cv.addEventListener('pointerdown', (e) => {
    const { x, y } = local(e);
    drag = { s: 0, a: 0, w: 120 };
    bumps.push(drag);
    setBend(drag, x, y);
    cv.setPointerCapture(e.pointerId);
    if (!running) draw();
  });
  cv.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const { x, y } = local(e);
    setBend(drag, x, y);
    if (!running) draw();
  });
  const end = () => { drag = null; };
  cv.addEventListener('pointerup', end);
  cv.addEventListener('pointercancel', end);

  document.querySelectorAll('[data-bend]').forEach((b) => {
    b.addEventListener('click', () => {
      const dir = Number(b.dataset.bend);
      bumps.push({ s: s0 + H * 0.95, a: dir * W * 0.28, w: 130 });
      if (!running) draw();
    });
  });

  function setRunning(on) {
    running = on;
    pauseBtn.setAttribute('aria-pressed', String(!on));
    pauseBtn.textContent = on ? 'Pause' : 'Play';
    draw();
    kick();
  }
  pauseBtn.addEventListener('click', () => setRunning(!running));
  if (reduce) { pauseBtn.setAttribute('aria-pressed', 'true'); pauseBtn.textContent = 'Play'; }

  new IntersectionObserver(([e]) => { visible = e.isIntersecting; kick(); }, { threshold: 0.05 }).observe(cv);
  document.addEventListener('visibilitychange', () => { visible = !document.hidden; kick(); });
  new ResizeObserver(resize).observe(cv);

  (document.fonts ? document.fonts.ready : Promise.resolve()).then(() => { resize(); kick(); });
})();
