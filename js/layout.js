/* ==========================================================================
   VODKA STORE · layout.js
   Dibuja lo que se repite en todas las páginas (barra, ticker, footer, dock,
   botones flotantes, buscador, moneda y asistente) para no copiar HTML en cada
   archivo. Las páginas de acceso (login/registro) usan data-chrome="none".
   ========================================================================== */
(function () {
  'use strict';
  const V = window.VODKA;
  const CFG = V.config;
  const DATA = V.data;
  const { $, $$, esc, el, money, store, auth, wallet, currency, theme, ui, num } = V;

  const page = document.body.dataset.page || '';
  const chrome = document.body.dataset.chrome !== 'none';
  const PROTECTED = ['perfil', 'recargar', 'historial', 'admin'];

  document.body.insertAdjacentHTML('afterbegin', V.SPRITE);

  /* ------------------------------------------------------------- navegación */
  const NAV = [
    { href: 'index.html', label: 'Inicio', key: 'home', icon: 'home' },
    { href: 'diamantes.html', label: 'Diamantes', key: 'diamonds', icon: 'diamond' },
    { href: 'fragmentos.html', label: 'Fragmentos', key: 'fragments', icon: 'auto_awesome' },
    { href: 'cajas.html', label: 'Cajas', key: 'boxes', icon: 'inventory_2' },
    { href: 'tarjetas.html', label: 'Tarjetas', key: 'cards', icon: 'card_membership' },
    { href: 'ranking.html', label: 'Ranking', key: 'ranking', icon: 'leaderboard' },
    { href: 'soporte.html', label: 'Soporte', key: 'soporte', icon: 'support_agent' },
  ];
  /* «Cuentas» solo aparece cuando el equipo tiene cuentas publicadas en el panel */
  const ACCOUNTS = { href: 'cuentas.html', label: 'Cuentas', key: 'cuentas', icon: 'badge' };
  /* «Ranking» solo aparece mientras el equipo lo tiene encendido (panel → Ranking) */
  const navItems = () => {
    const base = V.site.ranking.on || page === 'ranking' ? NAV : NAV.filter((n) => n.key !== 'ranking');
    return V.site.accounts > 0 || page === 'cuentas' ? base.slice(0, 5).concat(ACCOUNTS, base.slice(5)) : base;
  };
  const on = (n) => (n.key === page ? 'active' : '');
  const year = new Date().getFullYear();

  /* ----------------------------------------------------------------- header */
  function stripHidden() {
    try {
      return sessionStorage.getItem('vodka:strip') === '1';
    } catch (e) {
      return false;
    }
  }
  /* «Compras en vivo»: con Supabase son los últimos pedidos ENTREGADOS (nick e ID ya tapados por el servidor); sin Supabase
     (vista previa de diseño) son de ejemplo. Si no hay ninguno, o el equipo la apagó en el panel, no se muestra. */
  const tickerItems = () => (V.ticker ? V.ticker.items() : CFG.demo ? DATA.ticker : []);
  function tickerInner() {
    if (!V.site.ranking.ticker) return '';
    const list = tickerItems().filter((t) => t && t.nick && t.item);
    if (!list.length) return '';
    const once = list.map((t) => `<span class="tick">${V.gem()}<b>${esc(t.nick)}</b> adquirió ${esc(t.item)} ${t.id ? `<em>ID: ${esc(t.id)}</em>` : ''}</span>`).join('');
    /* Con pocas compras la franja queda quieta (repetir la misma compra se vería falso); con más, da vueltas sin cortes */
    const few = list.length < 4;
    const half = list.length >= 8 ? once : once.repeat(Math.ceil(8 / list.length));
    return `
    <div class="ticker${few ? ' ticker-static' : ''}" role="${few ? 'status' : 'marquee'}" aria-label="Compras recientes">
      <span class="ticker-label"><span class="material-icons-round">bolt</span>Compras en vivo</span>
      <div class="ticker-track"><div class="ticker-row">${few ? once : half + half}</div></div>
    </div>`;
  }
  let tickerSig = '';
  const tickerHTML = () => `<div id="ticker-box">${(tickerSig = tickerInner())}</div>`;
  function renderTicker() {
    const box = $('#ticker-box');
    if (!box) return;
    const html = tickerInner();
    if (html === tickerSig) return; // sin cambios: la franja no se reinicia
    tickerSig = html;
    box.innerHTML = html;
  }
  const navLinksHTML = () => navItems().map((n) => `<a href="${n.href}" class="${on(n)}" ${on(n) ? 'aria-current="page"' : ''}>${n.label}</a>`).join('');

  /* ------------------------------------------------------------ avisos de la tienda
     Arriba de la barra: cuenta suspendida, mantenimiento (de toda la tienda o de lo que se está viendo) y los
     avisos que el equipo publica en el panel. Todo texto se escapa y los enlaces pasan por V.safeLink. */
  const ANN_ICON = { info: 'campaign', promo: 'local_fire_department', warning: 'warning', success: 'check_circle' };
  const seenAnn = () => {
    try {
      return JSON.parse(localStorage.getItem('vodka:annx') || '[]');
    } catch (e) {
      return [];
    }
  };
  const hideAnn = (id) => {
    try {
      localStorage.setItem('vodka:annx', JSON.stringify(seenAnn().concat(id).slice(-30)));
    } catch (e) {}
  };
  const CAT_PAGES = ['diamonds', 'fragments', 'boxes', 'cards'];
  function notesHTML() {
    const note = (cls, icon, html, x) =>
      `<div class="site-note ${cls}" role="${cls === 'danger' || cls === 'warning' ? 'alert' : 'status'}"><span class="material-icons-round ico">${icon}</span><span class="txt">${html}</span>${x ? `<button class="x" type="button" data-action="ann-x" data-id="${esc(x)}" aria-label="Cerrar aviso"><span class="material-icons-round">close</span></button>` : ''}</div>`;
    const out = [];
    if (auth.user() && V.account.blocked()) {
      out.push(
        note(
          'danger',
          'block',
          `<b>Tu cuenta está suspendida.</b> Por ahora no puedes comprar ni recargar. ${
            V.hasWhatsApp() ? `<a href="${V.waLink('Hola ' + CFG.brand.name + ' 👋 mi cuenta aparece suspendida, ¿me ayudan?')}" target="_blank" rel="noopener">Escríbenos por WhatsApp</a> y lo revisamos.` : '<a href="soporte.html">Entra al centro de soporte</a> y lo revisamos.'
          }`
        )
      );
    }
    const kind = V.site.maintenance.on ? 'topup' : CAT_PAGES.includes(page) ? page : page === 'recargar' ? 'topup' : '';
    const p = kind ? V.site.paused(kind) : null;
    if (p) out.push(note('warning', 'construction', `${esc(V.site.pauseNote(kind))}${p.bypass ? ' <b>Eres del equipo: tú sí puedes comprar.</b>' : ''}`));
    const gone = seenAnn();
    V.site.announcements
      .filter((a) => !gone.includes(a.id))
      .forEach((a) => {
        const link = a.link && a.label ? `<a href="${esc(a.link.href)}"${a.link.external ? ' target="_blank" rel="noopener noreferrer"' : ''}>${esc(a.label)}</a>` : '';
        out.push(note(a.kind, ANN_ICON[a.kind] || 'campaign', `${esc(a.message)} ${link}`, a.id));
      });
    return out.join('');
  }
  function renderNotes() {
    const box = $('#site-notes');
    if (box) box.innerHTML = notesHTML();
  }

  function headerHTML() {
    const name = esc(CFG.brand.name);
    return `
    ${
      CFG.demo && !stripHidden()
        ? `<div class="demo-strip" id="demo-strip">
             <span>${
               V.live
                 ? 'Versión de prueba · tu cuenta, tu saldo, tus pedidos, el ranking y las compras en vivo son reales; el contacto, los pagos y los premios de ejemplo se reemplazan con los datos del negocio.'
                 : 'Vista previa de diseño · precios, compras, reseñas y ranking son datos de ejemplo.'
             }</span>
             ${V.live ? '' : '<button class="link" type="button" data-action="reset-demo">Reiniciar demo</button>'}
             <button class="x" type="button" data-action="hide-strip" aria-label="Cerrar aviso"><span class="material-icons-round">close</span></button>
           </div>`
        : ''
    }
    <div class="site-notes" id="site-notes">${notesHTML()}</div>
    <header class="nav" id="nav">
      <div class="container nav-inner">
        <a class="brand" href="index.html" aria-label="${name}: inicio">
          <span class="brand-mark"><img src="img/avatar-sm.webp" width="46" height="46" alt=""></span>
          <span class="brand-word">
            <svg class="crown" aria-hidden="true"><use href="#crown"/></svg>
            <b>${name.toUpperCase()}</b>
            <small>${esc(CFG.brand.slogan)}</small>
          </span>
        </a>
        <nav class="nav-links" aria-label="Principal">
          ${navLinksHTML()}
        </nav>
        <div class="nav-actions">
          <button class="icon-btn" type="button" data-action="search" aria-label="Buscar"><span class="material-icons-round">search</span></button>
          <button class="icon-btn" type="button" data-action="theme" aria-label="Cambiar tema"><span class="material-icons-round" data-theme-icon>light_mode</span></button>
          <div class="cur-wrap">
            <button class="cur-btn" type="button" data-action="currency" aria-haspopup="true" aria-expanded="false" aria-label="Elegir moneda">
              <span class="flag"></span><span class="code"></span><span class="material-icons-round">expand_more</span>
            </button>
            <div class="menu cur-menu" id="cur-menu" role="menu"></div>
          </div>
          <div class="nav-auth" id="nav-auth"></div>
          <button class="icon-btn menu-toggle" type="button" data-action="menu" aria-label="Menú" aria-expanded="false"><span class="material-icons-round">menu</span></button>
        </div>
      </div>
      <div class="m-panel" id="m-panel"></div>
    </header>
    ${tickerHTML()}`;
  }

  /* ----------------------------------------------------------------- footer */
  /* «Yape, Plin o Binance Pay»: los métodos que el negocio tiene activos en el panel */
  const payNames = () => V.site.methods().map((m) => m.name);
  const joinNames = (n, w) => (n.length > 1 ? n.slice(0, -1).join(', ') + ' ' + w + ' ' + n[n.length - 1] : n[0] || '');
  const payText = () => {
    const n = payNames();
    return n.length ? 'paga con ' + joinNames(n, 'o') : 'paga con tu saldo';
  };
  /* Textos de las páginas que dependen de los métodos de pago que el negocio tiene activos (panel → Ajustes):
     <span data-pay="and|or|slash|sub">. Si todavía no hay métodos con datos, se queda el texto genérico del HTML. */
  function fillPay() {
    const n = payNames();
    $$('[data-pay]').forEach((el) => {
      const k = el.dataset.pay;
      let t = '';
      if (k === 'and') t = joinNames(n, 'y');
      else if (k === 'or') t = joinNames(n, 'o');
      else if (k === 'slash') t = n.slice(0, 2).join(' / ');
      else if (k === 'sub') t = n.length > 2 ? `y ${n.length - 2} más` : n.length ? 'Pago fácil' : 'Con tu saldo';
      if (t) el.textContent = t;
    });
  }
  const SOCIAL = [
    ['instagram', 'Instagram'],
    ['tiktok', 'TikTok'],
    ['facebook', 'Facebook'],
    ['youtube', 'YouTube'],
    ['telegram', 'Telegram'],
  ];
  function socialHTML() {
    const so = V.site.social;
    const links = SOCIAL.filter(([k]) => so[k]).map(([k, label]) => `<a href="${esc(so[k])}" target="_blank" rel="noopener noreferrer">${label}</a>`);
    if (so.email) links.push(`<a href="mailto:${esc(so.email)}">${esc(so.email)}</a>`);
    return links.join('');
  }
  function footerHTML() {
    const name = esc(CFG.brand.name);
    const pays = payNames().slice(0, 3).join(' / ');
    return `
    <footer class="footer">
      <div class="container">
        <div class="footer-grid">
          <div class="footer-about">
            <a class="brand" href="index.html" aria-label="${name}: inicio">
              <span class="brand-mark"><img src="img/avatar-sm.webp" width="46" height="46" alt="" loading="lazy"></span>
              <span class="brand-word"><svg class="crown" aria-hidden="true"><use href="#crown"/></svg><b>${name.toUpperCase()}</b><small>${esc(CFG.brand.slogan)}</small></span>
            </a>
            <p>Diamantes, fragmentos, cajas, tarjetas y pase para tu Free Fire. Compra solo con tu ID, ${esc(payText())} y recibe tu pedido en minutos.</p>
            <div class="footer-badges">
              <span class="chip"><span class="material-icons-round">bolt</span>Entrega en minutos</span>
              <span class="chip"><span class="material-icons-round">verified_user</span>100% seguro</span>
              ${pays ? `<span class="chip"><span class="material-icons-round">account_balance_wallet</span>${esc(pays)}</span>` : ''}
            </div>
          </div>
          <div>
            <h4>Navegación</h4>
            <div class="footer-links">
              <a href="index.html">Inicio</a>
              <a href="diamantes.html">Diamantes</a>
              <a href="fragmentos.html">Fragmentos</a>
              <a href="cajas.html">Cajas</a>
              <a href="tarjetas.html">Tarjetas y pase</a>
              ${V.site.accounts > 0 ? '<a href="cuentas.html">Cuentas en venta</a>' : ''}
              ${V.site.ranking.on ? '<a href="ranking.html">Ranking</a>' : ''}
              <a href="perfil.html">Mi panel</a>
            </div>
          </div>
          <div>
            <h4>Soporte</h4>
            <div class="footer-links">
              <a href="soporte.html">Centro de ayuda</a>
              <a href="recargar.html">Recargar saldo</a>
              <a href="historial.html">Mis recargas</a>
              ${V.hasWhatsApp() ? `<a href="${V.waLink('Hola ' + CFG.brand.name + ' 👋 necesito ayuda')}" target="_blank" rel="noopener">WhatsApp</a>` : ''}
              ${socialHTML()}
            </div>
          </div>
          <div>
            <h4>Legal</h4>
            <div class="footer-links">
              <a href="legal.html#terminos">Términos de servicio</a>
              <a href="legal.html#privacidad">Política de privacidad</a>
              <a href="legal.html#garantia">Garantía de entrega</a>
            </div>
          </div>
        </div>
        <div class="footer-bottom">
          <div class="made">
            <span>© ${year} ${name}. Todos los derechos reservados.</span>
            <span>Hecho con <span class="material-icons-round">favorite</span> en Perú para la comunidad gamer.</span>
          </div>
          <p class="legal">${name} es un revendedor independiente de recargas digitales para videojuegos. No mantiene afiliación, patrocinio ni respaldo de Garena ni de Free Fire. Los nombres, marcas y logotipos de terceros pertenecen a sus respectivos propietarios y se usan solo con fines descriptivos, para identificar los productos ofrecidos.</p>
        </div>
      </div>
    </footer>`;
  }

  /* -------------------------------------------------------- dock y flotantes */
  function dockHTML() {
    const u = auth.user();
    const catalog = ['diamonds', 'fragments', 'boxes', 'cards'].includes(page);
    const item = (href, icon, label, active) =>
      `<a href="${href}" class="${active ? 'active' : ''}" ${active ? 'aria-current="page"' : ''}><span class="material-icons-round">${icon}</span>${label}</a>`;
    const center = u
      ? `<a href="recargar.html" class="center" aria-label="Recargar saldo"><span class="gem-btn"><span class="material-icons-round">add_card</span></span>Recargar</a>`
      : `<a href="register.html" class="center" aria-label="Crear cuenta"><span class="gem-btn"><span class="material-icons-round">person_add</span></span>Crear cuenta</a>`;
    return `
    <nav class="dock" aria-label="Navegación móvil">
      ${item('index.html', 'home', 'Inicio', page === 'home')}
      ${item('diamantes.html', 'diamond', 'Catálogo', catalog)}
      ${center}
      ${V.site.ranking.on || page === 'ranking' ? item('ranking.html', 'leaderboard', 'Ranking', page === 'ranking') : item('soporte.html', 'support_agent', 'Soporte', page === 'soporte')}
      ${u ? item('perfil.html', 'person', 'Mi panel', ['perfil', 'historial', 'recargar'].includes(page) && page !== 'recargar') : item('login.html', 'login', 'Entrar', false)}
    </nav>`;
  }
  const WA_SVG =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z"/></svg>';
  function fabsHTML() {
    return `
    <div class="fab-stack">
      <button class="fab fab-chat" type="button" data-action="chat" aria-label="Abrir asistente virtual"><span class="material-icons-round">smart_toy</span></button>
      ${V.hasWhatsApp() ? `<a class="fab fab-wa" href="${V.waLink('Hola ' + CFG.brand.name + ' 👋 necesito ayuda con la web')}" target="_blank" rel="noopener" aria-label="Escribir por WhatsApp">${WA_SVG}</a>` : ''}
    </div>`;
  }

  /* ------------------------------------------------------- piezas dinámicas */
  function renderCurrency() {
    const code = currency.code();
    const c = currency.list[code];
    const b = $('.cur-btn');
    if (b) {
      $('.flag', b).textContent = c.flag;
      $('.code', b).textContent = code;
    }
    const m = $('#cur-menu');
    if (m) {
      m.innerHTML =
        Object.keys(currency.list)
          .map((k) => {
            const x = currency.list[k];
            return `<button class="item ${k === code ? 'active' : ''}" type="button" role="menuitemradio" aria-checked="${k === code}" data-cur="${k}"><span class="flag">${x.flag}</span>${x.name}<span class="sub">${k}</span></button>`;
          })
          .join('') +
        `<p class="note">Los precios se cobran en soles (S/). En otras monedas el monto es solo referencial.</p>`;
    }
  }
  function renderThemeIcon() {
    $$('[data-theme-icon]').forEach((i) => (i.textContent = theme.get() === 'dark' ? 'light_mode' : 'dark_mode'));
  }
  /* Acceso al panel del equipo: solo aparece si el servidor confirmó que la persona es del equipo */
  function teamLinks() {
    const t = V.team;
    if (!t || !t.is()) return { menu: '', mobile: '', dot: '' };
    const n = t.pending();
    const count = n ? `<span class="count" aria-label="${n} por atender">${n > 99 ? '99+' : n}</span>` : '';
    return {
      menu: `<a class="item" href="admin.html"><span class="material-icons-round">admin_panel_settings</span>Panel del equipo${count}</a>`,
      mobile: `<a href="admin.html"><span class="material-icons-round">admin_panel_settings</span>Panel del equipo${count}</a>`,
      dot: n ? '<span class="dot" aria-hidden="true"></span>' : '',
    };
  }
  function renderAuth() {
    const box = $('#nav-auth');
    const mp = $('#m-panel');
    const u = auth.user();
    const tm = teamLinks();
    if (box) {
      if (!u) {
        box.innerHTML = `<a class="btn btn-text btn-sm" href="login.html">Iniciar sesión</a><a class="btn btn-primary btn-sm" href="register.html">Crear cuenta</a>`;
      } else {
        const ini = esc((u.nick || 'J').trim().charAt(0).toUpperCase());
        box.innerHTML = `
          <a class="bal-pill" href="recargar.html" aria-label="Saldo disponible, recargar">
            <span class="material-icons-round">account_balance_wallet</span>
            <span class="lbl">Saldo</span>
            <span class="amt num">${money(wallet.balance())}</span>
            <span class="plus"><span class="material-icons-round">add</span></span>
          </a>
          <div class="acc-wrap">
            <button class="avatar-btn" type="button" data-action="acc" aria-haspopup="true" aria-expanded="false" aria-label="Mi cuenta">
              ${u.avatar ? `<img src="${esc(u.avatar)}" alt="">` : `<span class="ini">${ini}</span>`}${tm.dot}
            </button>
            <div class="menu" id="acc-menu" role="menu">
              <div class="menu-head"><b>${esc(u.nick)}</b><span>${esc(u.email || 'Cuenta de demostración')}</span></div>
              <div class="menu-stats">
                <div><small>Saldo</small><b class="amt num">${money(wallet.balance())}</b></div>
                <div><small>Puntos</small><b class="amt num">${num(wallet.points())}</b></div>
              </div>
              <hr>
              <a class="item" href="perfil.html"><span class="material-icons-round">person</span>Mis datos</a>
              <a class="item" href="historial.html"><span class="material-icons-round">receipt_long</span>Historial</a>
              <a class="item" href="recargar.html"><span class="material-icons-round">add_card</span>Recargar saldo</a>
              ${tm.menu}
              <hr>
              <button class="item" type="button" data-action="logout"><span class="material-icons-round">logout</span>Cerrar sesión</button>
            </div>
          </div>`;
      }
    }
    document.documentElement.classList.toggle('is-auth', !!u);
    if (mp) {
      const ini = u ? esc((u.nick || 'J').trim().charAt(0).toUpperCase()) : '';
      mp.innerHTML =
        (u
          ? `<div class="m-user"><span class="ini">${ini}</span><div><b>${esc(u.nick)}</b><small>${esc(u.email || 'Cuenta de demostración')}</small></div></div>`
          : '') +
        navItems().map((n) => `<a href="${n.href}" class="${on(n)}"><span class="material-icons-round">${n.icon}</span>${n.label}</a>`).join('') +
        '<hr>' +
        (u
          ? `<a href="perfil.html"><span class="material-icons-round">person</span>Mis datos</a>
             <a href="historial.html"><span class="material-icons-round">receipt_long</span>Historial</a>
             <a href="recargar.html"><span class="material-icons-round">add_card</span>Recargar saldo</a>
             ${tm.mobile}
             <button class="item" type="button" data-action="logout"><span class="material-icons-round">logout</span>Cerrar sesión</button>`
          : `<a href="login.html"><span class="material-icons-round">login</span>Iniciar sesión</a>
             <a href="register.html"><span class="material-icons-round">person_add</span>Crear cuenta</a>`) +
        `<hr><button class="item" type="button" data-action="theme"><span class="material-icons-round" data-theme-icon>light_mode</span>Cambiar tema claro / oscuro</button>` +
        `<div class="m-extra">
           <button class="item" type="button" data-action="search"><span class="material-icons-round">search</span>Buscar en la tienda</button>
           <p class="lbl">Moneda de referencia</p>
           <div class="m-cur">${Object.keys(currency.list)
             .map((k) => `<button type="button" class="${k === currency.code() ? 'on' : ''}" data-cur="${k}">${currency.list[k].flag} ${k}</button>`)
             .join('')}</div>
         </div>`;
    }
    const dock = $('.dock');
    if (dock) dock.outerHTML = dockHTML();
    renderThemeIcon();
  }

  /* ---------------------------------------------------------------- buscador */
  const norm = (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  function searchIndex() {
    const out = [];
    DATA.diamonds.forEach((p) =>
      out.push({
        group: 'Diamantes',
        icon: 'diamond',
        title: `${num(p.base + p.bonus)} Diamantes`,
        sub: `${num(p.base)} + ${num(p.bonus)} extra`,
        price: money(p.price),
        href: `diamantes.html?pack=${p.id}`,
        k: `${p.base + p.bonus} ${p.base} diamantes diamante ${p.id}`,
      })
    );
    out.push({ group: 'Fragmentos', icon: 'auto_awesome', title: 'Fragmentos', sub: 'Elige la cantidad que quieras', price: money(DATA.fragments.unit) + ' c/u', href: 'fragmentos.html', k: 'fragmentos fragmento universales armas' });
    out.push({ group: 'Cajas', icon: 'inventory_2', title: 'Cajas', sub: 'Elige la cantidad que quieras', price: money(DATA.boxes.unit) + ' c/u', href: 'cajas.html', k: 'cajas caja cajitas evolutivas' });
    DATA.cards.forEach((p) =>
      out.push({
        group: 'Tarjetas y pase',
        icon: 'card_membership',
        title: p.name,
        sub: p.tag,
        price: money(p.price),
        href: `tarjetas.html?pack=${p.id}`,
        k: `${p.name} ${p.tag} ${p.id} tarjeta tarjetas membresia vip pase booyah semanal mensual`,
      })
    );
    [
      ...(V.site.accounts > 0 ? [['badge', 'Cuentas en venta', 'Cuentas de Free Fire ya armadas', 'cuentas.html', 'cuentas cuenta venta nivel armada comprar cuenta']] : []),
      ...(V.site.ranking.on ? [['leaderboard', 'Ranking mensual', 'Los compradores más activos', 'ranking.html', 'ranking podio premios top']] : []),
      ['support_agent', 'Centro de soporte', 'Ayuda, WhatsApp y preguntas frecuentes', 'soporte.html', 'soporte ayuda whatsapp faq preguntas'],
      ['add_card', 'Recargar saldo', payNames().join(', ') || 'Con tu método de pago', 'recargar.html', 'recargar saldo yape plin binance'],
      ['receipt_long', 'Historial', 'Tus recargas, compras y vouchers', 'historial.html', 'historial movimientos recargas compras voucher'],
      ['person', 'Mis datos', 'Perfil, saldo y seguridad', 'perfil.html', 'perfil datos cuenta saldo contraseña'],
      ['redeem', 'Canjear puntos', 'Cambia tus puntos por premios', 'perfil.html#canjes', 'canjear canje puntos premios recompensas'],
    ].forEach(([icon, title, sub, href, k]) => out.push({ group: 'Páginas', icon, title, sub, href, k }));
    return out;
  }
  let searchModal = null;
  function openSearch() {
    if (!searchModal) {
      searchModal = el(`
        <div class="modal search-modal" role="dialog" aria-modal="true" aria-label="Buscar">
          <div class="modal-card">
            <div class="search-box">
              <span class="material-icons-round">search</span>
              <input id="q" type="search" placeholder="Busca diamantes, cajas, tarjetas…" autocomplete="off" aria-label="Buscar en la tienda">
              <kbd>Esc</kbd>
            </div>
            <div class="search-results" id="q-results"></div>
          </div>
        </div>`);
      document.body.appendChild(searchModal);
      const input = $('#q', searchModal);
      const box = $('#q-results', searchModal);
      let sel = 0;
      let list = [];
      const draw = () => {
        const q = norm(input.value.trim()).split(/\s+/).filter(Boolean);
        const all = searchIndex();
        list = q.length ? all.filter((i) => q.every((t) => norm(i.title + ' ' + i.sub + ' ' + i.k).includes(t))) : all.filter((i) => i.group !== 'Páginas' || ['Ranking mensual', 'Centro de soporte', 'Recargar saldo'].includes(i.title)).slice(0, 12);
        sel = 0;
        if (!list.length) {
          box.innerHTML = `<div class="empty"><span class="material-icons-round">search_off</span><b>Sin resultados</b><span class="tiny">Prueba con «diamantes», «fragmentos» o «cajas».</span></div>`;
          return;
        }
        let g = '';
        box.innerHTML = list
          .map((i, idx) => {
            const head = i.group !== g ? `<div class="grp">${(g = i.group)}</div>` : '';
            return `${head}<a href="${i.href}" data-idx="${idx}" class="${idx === 0 ? 'sel' : ''}"><span class="ico"><span class="material-icons-round">${i.icon}</span></span><span><b>${esc(i.title)}</b><small>${esc(i.sub)}</small></span>${i.price ? `<span class="price">${esc(i.price)}</span>` : ''}</a>`;
          })
          .join('');
      };
      const mark = () => $$('a', box).forEach((a, i) => a.classList.toggle('sel', i === sel));
      input.addEventListener('input', draw);
      input.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          sel = Math.min(list.length - 1, sel + 1);
          mark();
          $$('a', box)[sel]?.scrollIntoView({ block: 'nearest' });
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          sel = Math.max(0, sel - 1);
          mark();
          $$('a', box)[sel]?.scrollIntoView({ block: 'nearest' });
        } else if (e.key === 'Enter' && list[sel]) {
          location.href = list[sel].href;
        }
      });
      searchModal.addEventListener('click', (e) => {
        if (e.target === searchModal) closeSearch();
      });
      searchModal._draw = draw;
    }
    searchModal._draw();
    searchModal.classList.add('open');
    ui.lockScroll(true);
    searchModal._open = true;
    setTimeout(() => $('#q', searchModal).focus(), 60);
  }
  function closeSearch() {
    if (!searchModal || !searchModal._open) return;
    searchModal._open = false;
    searchModal.classList.remove('open');
    ui.lockScroll(false);
  }

  /* --------------------------------------------------------------- asistente */
  let chatEl = null;
  function chatSay(text, who, html) {
    const body = $('#chat-body');
    const m = el(`<div class="msg ${who}">${html ? text : esc(text)}</div>`);
    body.appendChild(m);
    body.scrollTop = body.scrollHeight;
    return m;
  }
  function chatBot(text, html, delay) {
    const t = el(`<div class="msg bot"><span class="typing"><i></i><i></i><i></i></span></div>`);
    $('#chat-body').appendChild(t);
    $('#chat-body').scrollTop = 1e6;
    setTimeout(() => {
      t.remove();
      chatSay(text, 'bot', html);
    }, delay || 650);
  }
  function chatAnswer(q) {
    const words = norm(q).split(/[^a-z0-9ñ]+/).filter((w) => w.length > 2);
    let best = null;
    let score = 0;
    DATA.faq.forEach((f) => {
      const hay = norm(f.keys.join(' ') + ' ' + f.q);
      const s = words.reduce((a, w) => a + (hay.includes(w) ? 1 : 0), 0);
      if (s > score) {
        score = s;
        best = f;
      }
    });
    if (best) chatBot(best.a);
    else if (V.hasWhatsApp()) chatBot(`No estoy seguro de eso 🤔. Escríbenos por WhatsApp y te ayudamos al toque: <a href="${V.waLink('Hola ' + CFG.brand.name + ' 👋 tengo una consulta')}" target="_blank" rel="noopener">abrir WhatsApp</a>.`, true);
    else chatBot('No estoy seguro de eso 🤔. Mira el <a href="soporte.html">centro de soporte</a>: ahí está el contacto del equipo.', true);
  }
  function buildChat() {
    chatEl = el(`
      <section class="chat" id="chat" role="dialog" aria-label="Asistente virtual">
        <div class="chat-head">
          <img src="img/avatar-sm.webp" alt="">
          <div><b>Asistente ${esc(CFG.brand.name)}</b><small>En línea</small></div>
          <button class="icon-btn" type="button" data-action="chat" aria-label="Cerrar chat"><span class="material-icons-round">close</span></button>
        </div>
        <div class="chat-body" id="chat-body"></div>
        <form class="chat-form" id="chat-form" autocomplete="off">
          <input id="chat-input" placeholder="Escribe tu duda…" aria-label="Escribe tu mensaje">
          <button class="btn btn-primary btn-sm" type="submit" aria-label="Enviar"><span class="material-icons-round">send</span></button>
        </form>
      </section>`);
    document.body.appendChild(chatEl);
    chatSay(`¡Hola! Soy el asistente de ${CFG.brand.name} 👋 ¿En qué te ayudo?`, 'bot');
    const q = el(`<div class="quick"></div>`);
    DATA.faq.slice(0, 4).forEach((f) => {
      const b = el(`<button type="button">${esc(f.q.replace(/[¿?]/g, ''))}</button>`);
      b.addEventListener('click', () => {
        chatSay(f.q, 'me');
        chatBot(f.a);
      });
      q.appendChild(b);
    });
    if (V.hasWhatsApp()) {
      const wa = el(`<button type="button">Hablar por WhatsApp</button>`);
      wa.addEventListener('click', () => window.open(V.waLink('Hola ' + CFG.brand.name + ' 👋 necesito ayuda'), '_blank', 'noopener'));
      q.appendChild(wa);
    }
    $('#chat-body').appendChild(q);
    $('#chat-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const i = $('#chat-input');
      const v = i.value.trim();
      if (!v) return;
      chatSay(v, 'me');
      i.value = '';
      chatAnswer(v);
    });
  }
  function toggleChat(force) {
    if (!chatEl) buildChat();
    const open = force === undefined ? !chatEl.classList.contains('open') : force;
    chatEl.classList.toggle('open', open);
    if (open) setTimeout(() => $('#chat-input').focus({ preventScroll: true }), 250);
  }

  /* ------------------------------------------------------- menús (abrir/cerrar) */
  function closeMenus(except) {
    $$('.menu.open').forEach((m) => {
      if (m !== except) {
        m.classList.remove('open');
        const t = m.parentElement.querySelector('[aria-expanded]');
        if (t) t.setAttribute('aria-expanded', 'false');
      }
    });
  }
  function toggleMenu(btn, menu) {
    if (!menu) return;
    const open = !menu.classList.contains('open');
    closeMenus(open ? menu : null);
    menu.classList.toggle('open', open);
    btn.setAttribute('aria-expanded', String(open));
  }

  function closeMobilePanel() {
    const mp = $('#m-panel');
    if (!mp || !mp.classList.contains('open')) return;
    mp.classList.remove('open');
    document.body.classList.remove('menu-open');
    const t = $('[data-action="menu"]');
    if (t) {
      t.setAttribute('aria-expanded', 'false');
      $('.material-icons-round', t).textContent = 'menu';
    }
  }

  /* ---------------------------------------------------------------- montaje */
  if (chrome) {
    const h = $('#app-header');
    const f = $('#app-footer');
    if (h) {
      h.insertAdjacentHTML('beforebegin', headerHTML());
      h.remove();
    }
    if (f) {
      f.insertAdjacentHTML('beforebegin', footerHTML());
      f.remove();
    }
    document.body.insertAdjacentHTML('beforeend', dockHTML() + fabsHTML());
    renderCurrency();
    renderAuth();
  }
  renderThemeIcon();
  fillPay();

  /* Protección de páginas privadas (demo) */
  if (PROTECTED.includes(page)) auth.require();

  /* ---------------------------------------------------------------- eventos */
  document.addEventListener('click', (e) => {
    const a = e.target.closest('[data-action]');
    if (!a) {
      if (!e.target.closest('.menu')) closeMenus();
      return;
    }
    const act = a.dataset.action;
    if (act === 'search') {
      closeMobilePanel();
      openSearch();
    }
    else if (act === 'theme') theme.toggle();
    else if (act === 'currency') toggleMenu(a, $('#cur-menu'));
    else if (act === 'acc') toggleMenu(a, $('#acc-menu'));
    else if (act === 'menu') {
      const mp = $('#m-panel');
      const open = !mp.classList.contains('open');
      mp.classList.toggle('open', open);
      document.body.classList.toggle('menu-open', open);
      a.setAttribute('aria-expanded', String(open));
      $('.material-icons-round', a).textContent = open ? 'close' : 'menu';
    } else if (act === 'chat') toggleChat();
    else if (act === 'logout') {
      closeMenus();
      V.loggingOut = true;
      Promise.resolve(auth.logout()).then(() => {
        V.loggingOut = false;
        ui.toast('Sesión cerrada', 'ok');
        if (PROTECTED.includes(page)) setTimeout(() => (location.href = 'index.html'), 500);
      });
    } else if (act === 'ann-x') {
      hideAnn(a.dataset.id);
      renderNotes();
    } else if (act === 'hide-strip') {
      try {
        sessionStorage.setItem('vodka:strip', '1');
      } catch (err) {}
      $('#demo-strip')?.remove();
    } else if (act === 'reset-demo') {
      ui
        .dialog({
          icon: 'restart_alt',
          title: '¿Reiniciar la demo?',
          sub: 'Se cerrará la sesión de ejemplo y se borrarán el saldo y el historial de prueba guardados en este navegador.',
          actions: [
            { label: 'Cancelar', kind: 'ghost', value: false },
            { label: 'Reiniciar', kind: 'primary', value: true },
          ],
        })
        .then((ok) => {
          if (ok) {
            wallet.reset();
            location.href = 'index.html';
          }
        });
    }
  });
  document.addEventListener('click', (e) => {
    const c = e.target.closest('[data-cur]');
    if (c) {
      currency.set(c.dataset.cur);
      closeMenus();
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeMenus();
      closeSearch();
      if (chatEl && chatEl.classList.contains('open')) toggleChat(false);
    }
    if (e.key === '/' && !/input|textarea|select/i.test((e.target.tagName || '')) && chrome) {
      e.preventDefault();
      openSearch();
    }
  });

  /* Precios marcados con data-money="<soles>" se muestran en la moneda elegida */
  function renderMoney() {
    $$('[data-money]').forEach((n) => (n.textContent = money(parseFloat(n.dataset.money))));
  }
  V.renderMoney = renderMoney;

  /* El equipo cambió avisos, mantenimiento, contacto o métodos de pago desde el panel */
  function renderSite() {
    fillPay();
    if (!chrome) return;
    renderNotes();
    const links = $('.nav-links');
    if (links) links.innerHTML = navLinksHTML();
    const ft = $('.footer');
    if (ft) ft.outerHTML = footerHTML();
    const fab = $('.fab-stack');
    if (fab) fab.outerHTML = fabsHTML();
    renderAuth(); // menú móvil y dock
    renderTicker();
  }
  document.addEventListener('vodka:site', renderSite);
  document.addEventListener('vodka:ticker', () => chrome && renderTicker());

  document.addEventListener('vodka:auth', (e) => {
    if (chrome) {
      renderAuth();
      renderNotes(); // cuenta suspendida o no
    }
    /* sesión vencida o cerrada en otra pestaña mientras se ve una página privada */
    if (!e.detail && !V.loggingOut && PROTECTED.includes(page)) auth.require();
  });
  document.addEventListener('vodka:wallet', () => chrome && renderAuth());
  document.addEventListener('vodka:team', () => chrome && (renderAuth(), renderNotes()));
  document.addEventListener('vodka:currency', () => {
    renderCurrency();
    renderMoney();
    if (chrome) renderAuth();
  });
  document.addEventListener('vodka:theme', renderThemeIcon);

  /* Tasas de cambio reales (si fxLive) y animaciones de aparición */
  renderMoney();
  currency.refresh();
  ui.reveal();
})();
