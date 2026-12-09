/* ==========================================================================
   VODKA STORE · page-cuentas.js
   Cuentas de Free Fire en venta. Las publica el equipo desde el panel
   (admin.html → «Cuentas en venta»): fotos, precio, estado y descripción.
   La compra se cierra por WhatsApp.
   ========================================================================== */
(function () {
  'use strict';
  const V = window.VODKA;
  const CFG = V.config;
  const { $, $$, esc, money, ui } = V;

  const grid = $('#sale-grid');
  const pen = (n) => money(n, 'PEN');
  const STATE = {
    available: ['ok', 'check_circle', 'Disponible'],
    reserved: ['warn', 'schedule', 'Reservada'],
    sold: ['', 'sell', 'Vendida'],
  };
  const ORDER = { available: 0, reserved: 1, sold: 2 };
  let list = null; // null = cargando · [] = sin cuentas
  let failed = false;

  const empty = (icon, title, text, cta) =>
    `<div class="empty sale-empty"><span class="material-icons-round">${icon}</span><b>${title}</b><span class="tiny">${text}</span>${cta || ''}</div>`;
  const waCta = (msg) => (V.hasWhatsApp() ? `<a class="btn btn-wa btn-sm" href="${V.waLink(msg)}" target="_blank" rel="noopener"><span class="material-icons-round">chat</span>Escribir por WhatsApp</a>` : '');

  function card(a) {
    const st = STATE[a.status];
    const cover = a.images[0];
    return `<article class="sale ${a.status}">
      <button class="sale-open" type="button" data-id="${esc(a.id)}" aria-label="Ver la cuenta: ${esc(a.title)}">
        <span class="sale-img">
          ${cover ? `<img src="${esc(cover)}" alt="" width="600" height="420" loading="lazy" decoding="async">` : '<span class="material-icons-round sale-ph">sports_esports</span>'}
          <span class="chip ${st[0]}"><span class="material-icons-round">${st[1]}</span>${st[2]}</span>
          ${a.images.length > 1 ? `<span class="sale-n"><span class="material-icons-round">photo_library</span>${a.images.length}</span>` : ''}
        </span>
        <span class="sale-b"><b>${esc(a.title)}</b><span class="sale-price" data-money="${a.price}">${money(a.price)}</span></span>
      </button>
    </article>`;
  }

  function paint() {
    if (failed && !list) {
      grid.innerHTML = empty('cloud_off', 'No pudimos cargar las cuentas', 'Revisa tu conexión e inténtalo de nuevo.', '<button class="btn btn-ice btn-sm" type="button" data-retry>Reintentar</button>');
      return;
    }
    if (!list) {
      grid.innerHTML = Array.from({ length: 3 }, () => '<div class="sale skeleton" aria-hidden="true"><span class="sale-img"></span><span class="sale-b"><b>&nbsp;</b></span></div>').join('');
      return;
    }
    if (!list.length) {
      grid.innerHTML = empty(
        'badge',
        V.accounts ? 'Por ahora no hay cuentas en venta' : 'Muy pronto',
        'Cuando publiquemos cuentas las verás aquí, con sus fotos y su precio. Mientras tanto puedes comprar diamantes, fragmentos, cajas y tarjetas.',
        `<a class="btn btn-ice btn-sm" href="diamantes.html"><span class="material-icons-round">diamond</span>Ver diamantes</a>${waCta('Hola ' + CFG.brand.name + ' 👋 busco una cuenta de Free Fire, ¿tienen alguna?')}`
      );
      return;
    }
    grid.innerHTML = list
      .slice()
      .sort((a, b) => ORDER[a.status] - ORDER[b.status])
      .map(card)
      .join('');
  }

  /* Ficha de la cuenta: galería, descripción y botón de WhatsApp */
  function openAccount(a) {
    const st = STATE[a.status];
    const thumbs =
      a.images.length > 1
        ? `<div class="sale-thumbs" role="group" aria-label="Fotos">${a.images
            .map((u, i) => `<button type="button" class="${i === 0 ? 'on' : ''}" data-i="${i}" aria-label="Foto ${i + 1}"><img src="${esc(u)}" alt="" width="84" height="64" loading="lazy" decoding="async"></button>`)
            .join('')}</div>`
        : '';
    const msg = `Hola ${CFG.brand.name} 👋 Me interesa la cuenta «${a.title}» (${pen(a.price)}). ¿Sigue disponible?`;
    const actions = [{ label: 'Cerrar', kind: 'ghost', value: false }];
    if (a.status === 'available' && V.hasWhatsApp()) actions.push({ label: 'Me interesa', kind: 'wa', icon: 'chat', href: V.waLink(msg), blank: true });
    else if (a.status === 'available') actions.push({ label: 'Ver soporte', kind: 'primary', icon: 'support_agent', href: 'soporte.html' });
    ui.dialog({
      wide: true,
      cls: 'sale-modal',
      title: esc(a.title),
      sub: `<span class="chip ${st[0]}"><span class="material-icons-round">${st[1]}</span>${st[2]}</span> <b class="sale-price">${esc(money(a.price))}</b>`,
      html: `${a.images.length ? `<div class="sale-main"><img src="${esc(a.images[0])}" alt="Foto de la cuenta"></div>${thumbs}` : ''}
        ${a.description ? `<p class="sale-desc">${esc(a.description)}</p>` : ''}
        ${a.status === 'reserved' ? '<p class="tiny sale-note">Esta cuenta está reservada. Escríbenos y te avisamos si se libera.</p>' : ''}
        ${a.status === 'sold' ? '<p class="tiny sale-note">Esta cuenta ya se vendió.</p>' : ''}`,
      actions,
      onOpen(w) {
        const main = $('.sale-main img', w);
        w.addEventListener('click', (e) => {
          const b = e.target.closest('.sale-thumbs [data-i]');
          if (!b || !main) return;
          main.src = a.images[+b.dataset.i];
          $$('.sale-thumbs button', w).forEach((x) => x.classList.toggle('on', x === b));
        });
      },
    });
  }

  grid.addEventListener('click', (e) => {
    if (e.target.closest('[data-retry]')) return load();
    const b = e.target.closest('.sale-open');
    const a = b && list && list.find((x) => x.id === b.dataset.id);
    if (a) openAccount(a);
  });

  async function load() {
    failed = false;
    if (!V.accounts) {
      list = []; // demostración: no hay base de datos
      return paint();
    }
    paint();
    const r = await V.accounts.list();
    if (r === null) failed = true;
    else list = r;
    paint();
  }
  load();
  ui.reveal();
})();
