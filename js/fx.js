/* ==========================================================================
   VODKA STORE · fx.js
   Lluvia suave de gemas azules de fondo (canvas). Es ligera, se pausa cuando la
   pestaña está oculta y se desactiva si el usuario pidió "reducir movimiento".
   ========================================================================== */
(function () {
  'use strict';
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const cv = document.createElement('canvas');
  cv.id = 'fx';
  cv.setAttribute('aria-hidden', 'true');
  document.body.prepend(cv);
  const ctx = cv.getContext('2d');
  if (!ctx) return;

  let W = 0;
  let H = 0;
  let gems = [];
  let last = 0;

  /* Gema pre-renderizada en un canvas aparte (mismas facetas que el sprite SVG) */
  const spr = document.createElement('canvas');
  spr.width = 128;
  spr.height = 112;
  (function drawSprite() {
    const g = spr.getContext('2d');
    g.scale(2, 2);
    const poly = (pts, fill) => {
      g.beginPath();
      pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])));
      g.closePath();
      g.fillStyle = fill;
      g.fill();
    };
    poly([[16, 2], [28, 2], [22, 20], [2, 20]], '#c4f1ff');
    poly([[28, 2], [36, 2], [42, 20], [22, 20]], '#7fe3ff');
    poly([[36, 2], [48, 2], [62, 20], [42, 20]], '#3fd0ff');
    poly([[2, 20], [22, 20], [32, 54]], '#2f9bff');
    poly([[22, 20], [42, 20], [32, 54]], '#3f7bff');
    poly([[42, 20], [62, 20], [32, 54]], '#2a4fe0');
    g.strokeStyle = 'rgba(255,255,255,.7)';
    g.lineWidth = 0.9;
    g.lineJoin = 'round';
    g.beginPath();
    g.moveTo(16, 2);
    g.lineTo(48, 2);
    g.lineTo(62, 20);
    g.lineTo(32, 54);
    g.lineTo(2, 20);
    g.closePath();
    g.moveTo(2, 20);
    g.lineTo(62, 20);
    g.moveTo(22, 20);
    g.lineTo(32, 54);
    g.lineTo(42, 20);
    g.moveTo(28, 2);
    g.lineTo(22, 20);
    g.moveTo(36, 2);
    g.lineTo(42, 20);
    g.stroke();
  })();

  const make = (initial) => {
    const z = Math.random();
    return {
      x: Math.random() * W,
      y: initial ? Math.random() * H : -50,
      s: 10 + z * 34,
      vy: 14 + z * 38,
      ph: Math.random() * 6.28,
      sw: 6 + Math.random() * 16,
      r: (Math.random() - 0.5) * 1.2,
      vr: (Math.random() - 0.5) * 0.5,
      a: 0.14 + z * 0.5,
    };
  };

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth;
    H = window.innerHeight;
    cv.width = Math.round(W * dpr);
    cv.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const n = Math.round(Math.min(30, Math.max(10, W / 48)));
    while (gems.length < n) gems.push(make(true));
    gems.length = n;
  }

  function frame(t) {
    requestAnimationFrame(frame);
    if (document.hidden) {
      last = t;
      return;
    }
    const dt = Math.min(0.05, (t - last) / 1000 || 0.016);
    last = t;
    ctx.clearRect(0, 0, W, H);
    for (let i = 0; i < gems.length; i++) {
      const g = gems[i];
      g.y += g.vy * dt;
      g.ph += dt * 0.8;
      g.r += g.vr * dt;
      const x = g.x + Math.sin(g.ph) * g.sw;
      if (g.y - g.s > H) gems[i] = make(false);
      ctx.save();
      ctx.globalAlpha = g.a;
      ctx.translate(x, g.y);
      ctx.rotate(g.r);
      ctx.drawImage(spr, -g.s / 2, (-g.s * 0.875) / 2, g.s, g.s * 0.875);
      ctx.restore();
    }
  }

  resize();
  window.addEventListener('resize', resize, { passive: true });
  requestAnimationFrame(frame);
})();
