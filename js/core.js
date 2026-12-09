/* ==========================================================================
   VODKA STORE · core.js
   Utilidades + estado de DEMOSTRACIÓN (sesión y billetera guardadas en el
   navegador) + moneda + tema + diálogos.

   IMPORTANTE para la fase Supabase: los objetos `auth`, `wallet` y `api` son la
   "costura". Hoy usan localStorage; después cada función se reemplaza por su
   equivalente en Supabase (auth, tablas y RPC) sin tocar el resto de las páginas.
   ========================================================================== */
(function () {
  'use strict';
  const V = (window.VODKA = window.VODKA || {});
  const CFG = V.config;

  /* ---------------------------------------------------------------- utilidades */
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = (s) =>
    String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
  const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
  const num = (n) => Number(n).toLocaleString('es-PE');
  const pad = (n, l) => String(n).padStart(l, '0');
  const debounce = (fn, ms = 200) => {
    let t;
    return (...a) => {
      clearTimeout(t);
      t = setTimeout(() => fn(...a), ms);
    };
  };
  const el = (html) => {
    const t = document.createElement('template');
    t.innerHTML = html.trim();
    return t.content.firstElementChild;
  };
  const fmtDate = (ts) =>
    new Date(ts).toLocaleString('es-PE', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const ago = (ts) => {
    const s = Math.round((Date.now() - ts) / 1000);
    if (s < 60) return 'hace un momento';
    const m = Math.round(s / 60);
    if (m < 60) return `hace ${m} min`;
    const h = Math.round(m / 60);
    if (h < 24) return `hace ${h} h`;
    const d = Math.round(h / 24);
    if (d === 1) return 'ayer';
    if (d < 7) return `hace ${d} días`;
    return new Date(ts).toLocaleDateString('es-PE', { day: '2-digit', month: 'short' });
  };
  /* Sin número de WhatsApp cargado (el negocio aún no lo puso en el panel) el enlace lleva a la página de soporte */
  const hasWhatsApp = () => /^\d{8,15}$/.test(String(CFG.whatsapp.number || ''));
  const waLink = (text) => (hasWhatsApp() ? 'https://wa.me/' + CFG.whatsapp.number + (text ? '?text=' + encodeURIComponent(text) : '') : 'soporte.html');
  /* Enlaces que vienen de la base de datos (avisos, redes): solo https:// o una página de la propia tienda.
     Devuelve { href, external } o null. Así un dato mal escrito nunca se convierte en javascript: ni en //otro-sitio. */
  const safeLink = (u) => {
    u = String(u == null ? '' : u).trim();
    if (!u) return null;
    if (/^https:\/\/[^\s<>"'`]+$/i.test(u)) {
      try {
        const x = new URL(u);
        return x.protocol === 'https:' && x.hostname.includes('.') ? { href: x.href, external: true } : null;
      } catch (e) {
        return null;
      }
    }
    return /^[A-Za-z0-9_][A-Za-z0-9_.\/?#=&%-]*$/.test(u) ? { href: u, external: false } : null;
  };
  const randCode = () => {
    const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let s = '';
    for (let i = 0; i < 8; i++) s += abc[Math.floor(Math.random() * abc.length)];
    return s;
  };
  const maskId = (id) => (id && id.length > 4 ? id.slice(0, 4) + '*'.repeat(Math.max(3, id.length - 4)) : id || '');

  /* Almacenamiento con respaldo en memoria (modo privado / bloqueado) */
  const mem = {};
  const store = {
    get(k, d = null) {
      try {
        const v = localStorage.getItem('vodka:' + k);
        return v === null ? d : JSON.parse(v);
      } catch (e) {
        return k in mem ? mem[k] : d;
      }
    },
    set(k, v) {
      mem[k] = v;
      try {
        localStorage.setItem('vodka:' + k, JSON.stringify(v));
      } catch (e) {}
    },
    del(k) {
      delete mem[k];
      try {
        localStorage.removeItem('vodka:' + k);
      } catch (e) {}
    },
  };
  const emit = (name, detail) => document.dispatchEvent(new CustomEvent(name, { detail }));

  /* ---------------------------------------------------------------------- tema */
  const theme = {
    get: () => document.documentElement.getAttribute('data-theme') || 'dark',
    set(t) {
      document.documentElement.setAttribute('data-theme', t);
      try {
        localStorage.setItem('vodka:theme', t);
      } catch (e) {}
      const m = $('meta[name="theme-color"]');
      if (m) m.setAttribute('content', t === 'light' ? '#f1f6ff' : '#060a1f');
      emit('vodka:theme', t);
    },
    toggle() {
      theme.set(theme.get() === 'dark' ? 'light' : 'dark');
    },
  };

  /* -------------------------------------------------------------------- moneda */
  /* Las tasas de abajo son aproximadas; se actualizan con tasas reales si fxLive = true. */
  const CUR = {
    PEN: { sym: 'S/', flag: '🇵🇪', name: 'Soles', dec: 2, rate: 1 },
    USD: { sym: 'US$', flag: '🇺🇸', name: 'Dólares', dec: 2, rate: 0.27 },
    MXN: { sym: 'MX$', flag: '🇲🇽', name: 'Pesos mexicanos', dec: 2, rate: 4.8 },
    COP: { sym: 'COL$', flag: '🇨🇴', name: 'Pesos colombianos', dec: 0, rate: 1050 },
    CLP: { sym: 'CLP$', flag: '🇨🇱', name: 'Pesos chilenos', dec: 0, rate: 255 },
    ARS: { sym: 'AR$', flag: '🇦🇷', name: 'Pesos argentinos', dec: 0, rate: 400 },
  };
  const currency = {
    list: CUR,
    code() {
      const c = store.get('cur', CFG.currencyDefault);
      return CUR[c] ? c : CFG.currencyDefault;
    },
    set(c) {
      if (!CUR[c]) return;
      store.set('cur', c);
      emit('vodka:currency', c);
    },
    apply(rates) {
      Object.keys(rates).forEach((k) => {
        if (CUR[k] && rates[k] > 0) CUR[k].rate = rates[k];
      });
      if (currency.code() !== 'PEN') emit('vodka:currency', currency.code());
    },
    async refresh() {
      if (!CFG.fxLive) return;
      const cache = store.get('fx', null);
      if (cache && cache.rates) currency.apply(cache.rates);
      if (cache && Date.now() - cache.t < 6 * 3600 * 1000) return;
      try {
        const ctrl = new AbortController();
        const to = setTimeout(() => ctrl.abort(), 4500);
        const r = await fetch('https://open.er-api.com/v6/latest/PEN', { signal: ctrl.signal });
        clearTimeout(to);
        const j = await r.json();
        if (j && j.rates) {
          const rates = {};
          Object.keys(CUR).forEach((k) => {
            if (j.rates[k]) rates[k] = j.rates[k];
          });
          store.set('fx', { t: Date.now(), rates });
          currency.apply(rates);
        }
      } catch (e) {
        /* sin conexión: se mantienen las tasas aproximadas */
      }
    },
  };
  /* Formatea un monto en soles (PEN) a la moneda elegida. */
  function money(pen, code) {
    code = code || currency.code();
    const c = CUR[code];
    const v = code === 'PEN' ? pen : pen * c.rate;
    const n = v.toLocaleString('es-PE', { minimumFractionDigits: c.dec, maximumFractionDigits: c.dec });
    return (code === 'PEN' ? '' : '≈ ') + c.sym + ' ' + n;
  }

  /* ---------------------------------------------------- sesión (DEMO, localStorage) */
  const prettyNick = (mail) => {
    const n = String(mail).split('@')[0].replace(/[^a-z0-9_.-]/gi, '').slice(0, 16) || 'Jugador';
    return n.charAt(0).toUpperCase() + n.slice(1);
  };
  const DEMO_CODE = '123456';
  let demoSignup = null;
  const auth = {
    user: () => store.get('user', null),
    login(profile) {
      const u = Object.assign(
        { id: 'demo-' + Date.now().toString(36), nick: 'Jugador', email: '', cc: '+51', phone: '', createdAt: Date.now() },
        profile
      );
      store.set('user', u);
      wallet.ensure();
      emit('vodka:auth', u);
      return u;
    },
    update(patch) {
      const u = auth.user();
      if (!u) return null;
      const n = Object.assign(u, patch);
      store.set('user', n);
      emit('vodka:auth', n);
      return n;
    },
    logout() {
      store.del('user');
      emit('vodka:auth', null);
    },
    /* Redirige a login si no hay sesión. Devuelve true si hay sesión. */
    require() {
      if (auth.user()) return true;
      const here = location.pathname.split('/').pop() || 'index.html';
      location.replace('login.html?next=' + encodeURIComponent(here + location.search));
      return false;
    },
    /* Solo permite volver a páginas internas simples (evita redirecciones externas) */
    safeNext(n, fallback) {
      return n && /^[a-z0-9_-]+\.html(\?[\w=&%.-]*)?$/i.test(n) ? n : fallback;
    },

    /* ---- Operaciones que usan las pantallas. Aquí son de DEMOSTRACIÓN; backend.js las
       reemplaza con Supabase. Todas devuelven { ok:true, … } o { ok:false, reason } y
       nunca lanzan. reason: credentials | exists | weak | email | rate | unconfirmed |
       otp | session | no_email | network | error */
    async signIn(email) {
      await sleep(800);
      const mail = String(email).trim().toLowerCase();
      auth.login({ nick: prettyNick(mail), email: mail });
      return { ok: true };
    },
    async signUp(d) {
      await sleep(800);
      demoSignup = d;
      return { ok: true, needsOtp: true };
    },
    async verifyOtp(email, code) {
      await sleep(700);
      if (code !== DEMO_CODE || !demoSignup) return { ok: false, reason: 'otp' };
      auth.login({ nick: demoSignup.nick, email: demoSignup.email, cc: demoSignup.cc, phone: demoSignup.phone });
      return { ok: true };
    },
    async resendOtp() {
      return { ok: true };
    },
    async resetPassword() {
      return { ok: true, demo: true };
    },
    async saveProfile(patch) {
      auth.update(patch);
      return { ok: true };
    },
    async changePassword() {
      return { ok: true };
    },
  };

  /* ------------------------------------------------- billetera (DEMO, localStorage) */
  function seedWallet() {
    const now = Date.now();
    const day = 864e5;
    return {
      balance: 47.6,
      points: 700,
      seq: 123,
      tx: [
        { id: 'VDK-000123', type: 'purchase', title: '572 Diamantes', product: 'diamonds', qty: 572, amount: -13.9, status: 'ok', method: 'Saldo', game: 'Free Fire', playerId: '123456789', nick: 'DinoAzul789', ts: now - 1.2 * day, code: 'K7QM2XPA' },
        { id: 'VDK-000122', type: 'topup', title: 'Recarga de saldo', amount: 20, status: 'ok', method: 'Plin', ts: now - 2 * day, code: 'H3TR9WLB', points: 200 },
        { id: 'VDK-000121', type: 'purchase', title: '341 Diamantes', product: 'diamonds', qty: 341, amount: -8.5, status: 'ok', method: 'Saldo', game: 'Free Fire', playerId: '123456789', nick: 'DinoAzul789', ts: now - 4 * day, code: 'D8NV4ZQC' },
        { id: 'VDK-000120', type: 'topup', title: 'Recarga de saldo', amount: 50, status: 'ok', method: 'Yape', ts: now - 5 * day, code: 'B2JF6SXE', points: 500 },
      ],
    };
  }
  const wallet = {
    _get: () => store.get('wallet', null),
    _save(w) {
      store.set('wallet', w);
      emit('vodka:wallet', w);
    },
    ensure() {
      if (!wallet._get()) wallet._save(seedWallet());
    },
    reset() {
      store.del('wallet');
      store.del('user');
      store.del('ff');
      emit('vodka:auth', null);
    },
    balance() {
      const w = wallet._get();
      return w ? w.balance : 0;
    },
    points() {
      const w = wallet._get();
      return w ? w.points : 0;
    },
    history() {
      const w = wallet._get();
      return w ? w.tx.slice() : [];
    },
    find(id) {
      return wallet.history().find((t) => t.id === id) || null;
    },
    _nextId(w) {
      w.seq = (w.seq || 120) + 1;
      return 'VDK-' + pad(w.seq, 6);
    },
    /* Recarga (en producción la acredita el equipo al validar el pago: el saldo solo sube si queda "ok") */
    credit({ pen, method, status, op }) {
      const w = wallet._get() || seedWallet();
      const st = status || 'ok';
      const pts = Math.floor(pen * CFG.pointsPerSol);
      if (st === 'ok') {
        w.balance = round2(w.balance + pen);
        w.points += pts;
      }
      const tx = { id: wallet._nextId(w), type: 'topup', title: 'Recarga de saldo', amount: round2(pen), status: st, method, op: op || '', ts: Date.now(), code: randCode(), points: pts };
      w.tx.unshift(tx);
      wallet._save(w);
      return tx;
    },
    /* Solicitud de recarga con comprobante. Demo: se acredita al instante.
       Devuelve { ok:true, tx } o { ok:false, reason }. */
    async topup({ pen, methodName, op }) {
      return { ok: true, tx: wallet.credit({ pen, method: methodName, status: 'ok', op }) };
    },
    /* Vuelve a leer saldo e historial del servidor (en demo no hay nada que leer) */
    async refresh() {},
    /* Compra con saldo. Devuelve { ok, tx } o { ok:false, missing } */
    purchase({ product, label, qty, total, playerId, nick, coupon }) {
      const w = wallet._get();
      if (!w) return { ok: false, reason: 'session' };
      if (w.balance + 1e-9 < total) return { ok: false, reason: 'balance', missing: round2(total - w.balance) };
      w.balance = round2(w.balance - total);
      const tx = { id: wallet._nextId(w), type: 'purchase', title: label, product, qty, amount: -round2(total), status: 'ok', method: 'Saldo', game: 'Free Fire', playerId, nick, coupon: coupon || '', ts: Date.now(), code: randCode() };
      w.tx.unshift(tx);
      wallet._save(w);
      return { ok: true, tx };
    },
  };

  /* ------------------------------- API de demostración (reemplazar con Supabase) */
  const api = {
    /* En producción: RPC `validar_id_freefire` (devuelve nick y nivel reales). */
    async validatePlayerId(raw) {
      await sleep(700);
      const id = String(raw).replace(/\D/g, '');
      if (id.length < 7 || id.length > 12) return { ok: false, error: 'Revisa tu ID: debe tener entre 7 y 12 dígitos.' };
      const names = ['DinoAzul', 'ShadowFF', 'KiraNinja', 'LunaGamer', 'IceWolf', 'Nitro_FF', 'BlueFang', 'CrownKid'];
      const tail = parseInt(id.slice(-2), 10);
      return { ok: true, id, nick: names[tail % names.length] + id.slice(-3), level: 40 + (tail % 60), region: 'LATAM' };
    },
  };
  const coupon = (code) => {
    const c = CFG.coupons[String(code || '').trim().toUpperCase()];
    return c ? Object.assign({ code: String(code).trim().toUpperCase() }, c) : null;
  };
  /* Comprueba un cupón: { ok:true, code, pct, label } o { ok:false, reason }. Con Supabase lo valida el servidor. */
  const checkCoupon = async (code) => {
    const c = coupon(code);
    return c ? { ok: true, code: c.code, pct: c.pct, label: c.label } : { ok: false, reason: 'invalid' };
  };
  /* ID de Free Fire guardado (demo: solo en este navegador; con Supabase también en el perfil) */
  const ff = { get: () => store.get('ff', null), set: (a) => store.set('ff', a), clear: () => store.del('ff') };
  /* Identificador único por intento de compra/recarga: si la conexión se corta y se reintenta, el servidor no cobra dos veces */
  const newId = () =>
    window.crypto && crypto.randomUUID
      ? crypto.randomUUID()
      : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
          const r = (Math.random() * 16) | 0;
          return (c === 'x' ? r : (r & 3) | 8).toString(16);
        });

  /* ------------------------------------------------ datos de la tienda (los edita el equipo en el panel)
     Con Supabase, backend.js los lee de la base y los deja aquí (V.site): avisos, redes, cuántas cuentas hay en
     venta y el estado de mantenimiento. Además actualiza V.config con lo que ya leen las pantallas (WhatsApp,
     horario, límites de recarga, puntos por sol, valor del USDT y métodos de pago). Sin Supabase (demo) quedan
     tal cual los valores de config.js. `ready` se cumple cuando ya se conoce lo último guardado en este
     navegador o el servidor respondió (para no dibujar datos de ejemplo un instante y luego cambiarlos). */
  const site = {
    social: {},
    announcements: [],
    maintenance: { on: false, topups: false, cats: [], msg: '' },
    /* Ranking y «Compras en vivo» (ajuste `ranking` del panel): on/ticker apagan cada cosa, prizes[i] es el premio del puesto i + 1 */
    ranking: { on: true, ticker: true, resellers: false, note: '', prizes: [] },
    accounts: 0,
    ready: Promise.resolve(),
    refresh: async () => false,
    /* Métodos de pago que ya tienen a dónde pagar (los que el negocio aún no llenó no se ofrecen) */
    methods: () => CFG.payments.filter((m) => m.ready !== false),
    /* ¿Está en pausa esto? kind: 'topup' | 'diamonds' | 'fragments' | 'boxes' | 'cards'.
       Devuelve null si está abierto, o { all, msg, bypass }: el equipo (bypass) sí puede comprar en pausa. */
    paused(kind) {
      const m = site.maintenance;
      const hit = m.on || (kind === 'topup' ? m.topups : m.cats.indexOf(kind) !== -1);
      if (!hit) return null;
      return { all: !!m.on, msg: m.msg || '', bypass: !!(V.team && V.team.is && V.team.is()) };
    },
    pauseNote(kind) {
      const p = site.paused(kind);
      if (!p) return '';
      const base = p.all ? 'La tienda está en mantenimiento.' : kind === 'topup' ? 'Las recargas están en pausa por ahora.' : 'Esta categoría está en pausa por ahora.';
      return base + (p.msg ? ' ' + p.msg : ' Vuelve en un rato.');
    },
  };
  /* Lo que se sabe de la cuenta con sesión: suspendida o con descuento de revendedor (lo decide el servidor) */
  const account = {
    blocked() {
      const u = auth.user();
      return !!(u && u.blocked);
    },
    resellerPct() {
      const u = auth.user();
      return u && u.tier === 'revendedor' ? clamp(Math.round(Number(u.resellerPct) || 0), 0, 50) : 0;
    },
  };

  /* ------------------------------------------------------------------------ UI */
  let scrollLocks = 0;
  function lockScroll(on) {
    scrollLocks = Math.max(0, scrollLocks + (on ? 1 : -1));
    document.documentElement.classList.toggle('no-scroll', scrollLocks > 0);
  }

  const toastBox = () => {
    let b = $('#toasts');
    if (!b) {
      b = el('<div class="toasts" id="toasts" aria-live="polite"></div>');
      document.body.appendChild(b);
    }
    return b;
  };
  function toast(msg, type) {
    const icons = { ok: 'check_circle', err: 'error', info: 'info' };
    const t = el(`<div class="toast ${type || ''}"><span class="material-icons-round">${icons[type] || 'info'}</span><span>${esc(msg)}</span></div>`);
    toastBox().appendChild(t);
    setTimeout(() => {
      t.classList.add('out');
      setTimeout(() => t.remove(), 320);
    }, 3200);
  }
  async function copy(text, msg) {
    try {
      await navigator.clipboard.writeText(String(text));
    } catch (e) {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
      } catch (e2) {}
      ta.remove();
    }
    toast(msg || 'Copiado', 'ok');
  }

  /* Diálogo genérico. `title`, `sub` y `html` son HTML confiable (escapar datos del usuario).
     Devuelve una promesa con el `value` de la acción elegida, o null si se cierra. */
  function dialog(opts) {
    return new Promise((resolve) => {
      const kinds = { primary: 'btn-primary', ice: 'btn-ice', ghost: 'btn-ghost', wa: 'btn-wa', danger: 'btn-danger' };
      const acts = (opts.actions || [])
        .map((a, i) => {
          const cls = 'btn ' + (kinds[a.kind] || 'btn-ghost');
          const inner = (a.icon ? `<span class="material-icons-round">${a.icon}</span>` : '') + esc(a.label);
          return a.href
            ? `<a class="${cls}" href="${esc(a.href)}" ${a.blank ? 'target="_blank" rel="noopener"' : ''} data-i="${i}">${inner}</a>`
            : `<button type="button" class="${cls}" data-i="${i}" ${a.disabled ? 'disabled' : ''}>${inner}</button>`;
        })
        .join('');
      const wrap = el(`
        <div class="modal ${opts.cls || ''}" role="dialog" aria-modal="true">
          <div class="modal-card ${opts.wide ? 'wide' : ''}">
            <button type="button" class="icon-btn modal-x" aria-label="Cerrar" data-close><span class="material-icons-round">close</span></button>
            ${opts.icon ? `<div class="modal-hero ${opts.tone || ''}"><span class="material-icons-round">${opts.icon}</span></div>` : ''}
            ${opts.title ? `<h2 class="modal-title">${opts.title}</h2>` : ''}
            ${opts.sub ? `<p class="modal-sub">${opts.sub}</p>` : ''}
            <div class="modal-body">${opts.html || ''}</div>
            ${acts ? `<div class="modal-actions">${acts}</div>` : ''}
          </div>
        </div>`);
      const prevFocus = document.activeElement;
      let closed = false;
      const close = (value) => {
        if (closed) return;
        closed = true;
        document.removeEventListener('keydown', onKey);
        wrap.classList.remove('open');
        lockScroll(false);
        setTimeout(() => wrap.remove(), 280);
        if (prevFocus && prevFocus.focus) prevFocus.focus({ preventScroll: true });
        resolve(value === undefined ? null : value);
      };
      const onKey = (e) => {
        if (e.key === 'Escape') close(null);
      };
      wrap.addEventListener('click', (e) => {
        if (e.target === wrap || e.target.closest('[data-close]')) return close(null);
        const b = e.target.closest('[data-i]');
        if (b && !b.disabled) {
          const a = opts.actions[+b.dataset.i];
          if (a.href) return; // enlaces: navegan solos
          close(a.value === undefined ? true : a.value);
        }
      });
      document.addEventListener('keydown', onKey);
      document.body.appendChild(wrap);
      lockScroll(true);
      requestAnimationFrame(() => wrap.classList.add('open'));
      if (opts.onOpen) opts.onOpen(wrap, close);
    });
  }

  /* Voucher (compra o recarga) */
  function voucherRows(tx) {
    const isTopup = tx.type === 'topup';
    /* Ajuste del equipo o canje de puntos: puede mover saldo, puntos o las dos cosas */
    if (tx.type === 'adjust') {
      const rows = [['ID del movimiento', esc(tx.id), true], ['Concepto', esc(tx.title)]];
      if (tx.amount) rows.push(['Saldo', (tx.amount > 0 ? '+' : '−') + money(Math.abs(tx.amount))]);
      if (tx.points) rows.push(['Puntos', (tx.points > 0 ? '+' : '−') + num(Math.abs(tx.points))]);
      if (tx.note) rows.push(['Detalle', esc(tx.note)]);
      rows.push(['Origen', tx.method === 'Canje' ? 'Canje de puntos' : 'Ajuste del equipo'], ['Fecha y hora', esc(fmtDate(tx.ts))], ['Código de confirmación', esc(tx.code), true]);
      return rows;
    }
    const rows = [['ID del movimiento', esc(tx.id), true], ['Monto', money(Math.abs(tx.amount)), false]];
    if (!isTopup) {
      rows.push(['Producto', esc(tx.title)], ['Juego', esc(tx.game || 'Free Fire')], ['ID de jugador', esc(tx.playerId), true]);
      if (tx.nick) rows.push(['Nick', esc(tx.nick)]);
    } else {
      rows.push(['Concepto', 'Recarga de saldo']);
      if (tx.op) rows.push(['N.º de operación', esc(tx.op), true]);
    }
    if (tx.coupon) rows.push(['Cupón', esc(tx.coupon)]);
    if (tx.status === 'pending') rows.push(['Estado', isTopup ? 'En revisión' : 'En proceso']);
    else if (tx.status === 'rejected') rows.push(['Estado', 'Rechazado'], ...(tx.note ? [['Motivo', esc(tx.note)]] : []));
    rows.push(['Método de pago', esc(tx.method)], ['Fecha y hora', esc(fmtDate(tx.ts))], ['Código de confirmación', esc(tx.code), true]);
    return rows;
  }
  function voucher(tx, opts) {
    opts = opts || {};
    const rows = voucherRows(tx)
      .map(
        ([k, v, cp]) =>
          `<div><span class="k">${k}</span><span class="v">${v}${cp ? ` <button type="button" class="copy-btn" data-copy="${String(v).replace(/<[^>]+>/g, '')}" aria-label="Copiar ${k}"><span class="material-icons-round" style="font-size:16px;color:var(--accent)">content_copy</span></button>` : ''}</span></div>`
      )
      .join('');
    const isTopup = tx.type === 'topup';
    const isAdjust = tx.type === 'adjust';
    const msg = isAdjust
      ? `Hola ${CFG.brand.name} 👋 Tengo una consulta sobre el movimiento ${tx.id}. Mi código de confirmación es ${tx.code}.`
      : isTopup
      ? `Hola ${CFG.brand.name} 👋 Recargué ${money(tx.amount)} por ${tx.method}. Mi código de confirmación es ${tx.code}.`
      : `Hola ${CFG.brand.name} 👋 Compré ${tx.title} para el ID ${tx.playerId}. Mi código de confirmación es ${tx.code}.`;
    return dialog({
      icon: opts.icon || 'check',
      tone: opts.tone === undefined ? 'ok' : opts.tone,
      title: opts.title || (isAdjust ? 'Movimiento de tu cuenta' : isTopup ? '¡Saldo acreditado!' : '¡Pago finalizado!'),
      sub: opts.sub || 'Guarda este comprobante. También queda en tu historial.',
      html: `<div class="kv voucher">${rows}</div>${opts.extraHtml || ''}`,
      actions: [
        ...(hasWhatsApp() ? [{ label: 'Avisar por WhatsApp', kind: 'wa', href: waLink(msg), blank: true, icon: 'chat' }] : []),
        ...(opts.extra ? [opts.extra] : []),
        ...(opts.primary
          ? [Object.assign({ kind: 'primary' }, opts.primary)]
          : opts.history === false
          ? []
          : [{ label: 'Ver historial', kind: 'ghost', href: 'historial.html', icon: 'receipt_long' }]),
      ],
      onOpen(w) {
        w.addEventListener('click', (e) => {
          const b = e.target.closest('[data-copy]');
          if (b) copy(b.dataset.copy);
        });
      },
    });
  }

  /* Aparición al hacer scroll */
  let io;
  function reveal(root) {
    const items = $$('.reveal:not(.in)', root || document);
    if (!('IntersectionObserver' in window)) return items.forEach((n) => n.classList.add('in'));
    io =
      io ||
      new IntersectionObserver(
        (entries) =>
          entries.forEach((e) => {
            if (e.isIntersecting) {
              e.target.classList.add('in');
              io.unobserve(e.target);
            }
          }),
        { rootMargin: '0px 0px -6% 0px', threshold: 0.05 }
      );
    items.forEach((n) => io.observe(n));
  }

  /* Ocultar montos (panel / historial) */
  const mask = {
    get: () => !!store.get('mask', false),
    set(v) {
      store.set('mask', !!v);
      document.documentElement.classList.toggle('mask-amounts', !!v);
      emit('vodka:mask', !!v);
    },
    init() {
      document.documentElement.classList.toggle('mask-amounts', mask.get());
    },
  };

  /* Sprite de gemas (diamante y fragmento) reutilizable con <use href="#gem"> */
  const SPRITE = `
  <svg class="svg-sprite" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
    <symbol id="gem" viewBox="0 0 64 56">
      <polygon points="16,2 28,2 22,20 2,20" fill="#c4f1ff"/>
      <polygon points="28,2 36,2 42,20 22,20" fill="#7fe3ff"/>
      <polygon points="36,2 48,2 62,20 42,20" fill="#3fd0ff"/>
      <polygon points="2,20 22,20 32,54" fill="#2f9bff"/>
      <polygon points="22,20 42,20 32,54" fill="#3f7bff"/>
      <polygon points="42,20 62,20 32,54" fill="#2a4fe0"/>
      <path d="M16 2h32l14 18-30 34L2 20z M2 20h60 M22 20l10 34 10-34 M28 2l-6 18 M36 2l6 18" fill="none" stroke="rgba(255,255,255,.65)" stroke-width=".9" stroke-linejoin="round"/>
    </symbol>
    <symbol id="shard" viewBox="0 0 64 64">
      <polygon points="32,2 46,18 32,26 18,18" fill="#c4f1ff"/>
      <polygon points="18,18 32,26 30,62 14,50" fill="#3fa9ff"/>
      <polygon points="46,18 32,26 30,62 50,50" fill="#2a4fe0"/>
      <polygon points="32,26 46,18 50,50 30,62" fill="#3f7bff" opacity=".55"/>
      <path d="M32 2l14 16-4 32-12 12-16-12-4-32z M18 18l14 8 14-8 M32 26l-2 36" fill="none" stroke="rgba(255,255,255,.6)" stroke-width=".9" stroke-linejoin="round"/>
    </symbol>
    <symbol id="box" viewBox="0 0 64 64">
      <polygon points="32,4 58,17 32,30 6,17" fill="#c4f1ff"/>
      <polygon points="6,17 32,30 32,60 6,47" fill="#3f7bff"/>
      <polygon points="58,17 32,30 32,60 58,47" fill="#2a4fe0"/>
      <polygon points="6,17 32,30 32,36 6,23" fill="rgba(255,255,255,.16)"/>
      <polygon points="58,17 32,30 32,36 58,23" fill="rgba(255,255,255,.1)"/>
      <polygon points="14,36 19,32.5 24,41 19,44.5" fill="#7fe3ff"/>
      <path d="M32 4l26 13v30L32 60 6 47V17z M6 17l26 13 26-13 M32 30v30" fill="none" stroke="rgba(255,255,255,.6)" stroke-width=".9" stroke-linejoin="round"/>
    </symbol>
    <symbol id="crown" viewBox="0 0 32 22">
      <path d="M2 18 L5 5 L12 12 L16 2 L20 12 L27 5 L30 18 Z M4 20h24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>
    </symbol>
  </svg>`;

  const ready = (fn) => (document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', fn) : fn());
  const gem = (cls) => `<svg class="gem ${cls || ''}" aria-hidden="true"><use href="#gem"/></svg>`;
  const shard = (cls) => `<svg class="gem ${cls || ''}" aria-hidden="true"><use href="#shard"/></svg>`;
  const box = (cls) => `<svg class="gem ${cls || ''}" aria-hidden="true"><use href="#box"/></svg>`;

  /* ----------------------------------------------------------------- exponer */
  Object.assign(V, {
    $, $$, esc, el, sleep, clamp, round2, num, pad, debounce, fmtDate, ago, waLink, hasWhatsApp, safeLink, randCode, maskId, ready, emit,
    store, theme, currency, money, auth, wallet, api, coupon, checkCoupon, ff, newId, site, account, ui: { toast, copy, dialog, voucher, reveal, mask, lockScroll }, SPRITE, gem, shard, box,
  });

  /* Estado inicial global */
  document.documentElement.classList.toggle('is-demo', !!CFG.demo);
  mask.init();
})();
