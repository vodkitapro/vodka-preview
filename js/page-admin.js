/* ==========================================================================
   VODKA STORE · page-admin.js
   Panel del equipo (admin.html): revisar recargas con su comprobante, entregar o
   rechazar pedidos, ver todos los movimientos, consultar clientes y cambiar los
   precios de la tienda.

   Seguridad: esta pantalla es solo comodidad. Quien decide es el servidor:
   · is_admin() y las funciones admin_stats / admin_review_topup /
     admin_set_purchase_status / admin_update_catalog_item exigen que la cuenta
     esté en la tabla `admins`.
   · Las políticas RLS dejan leer movimientos, perfiles y comprobantes ajenos
     únicamente al equipo. Una persona normal solo ve lo suyo, aunque abra esta URL.
   Para dar acceso a alguien: supabase/LEEME.md (insert into public.admins …).
   ========================================================================== */
(function () {
  'use strict';
  const V = window.VODKA;
  const CFG = V.config;
  const { $, $$, esc, num, money, ui, auth, debounce, fmtDate, ago } = V;

  const root = $('#adm');
  if (!root) return;

  const BRAND = CFG.brand.name;
  const PAGE = 25; // filas por página en Movimientos y Clientes
  const POLL = 20000; // cada cuánto se actualiza solo (ms)
  const pen = (n) => money(Number(n) || 0, 'PEN'); // todo el panel trabaja en soles
  const digits = (s) => String(s || '').replace(/\D/g, '');
  /* Texto de búsqueda seguro para los filtros del servidor (sin comodines ni separadores) */
  const clean = (s) => String(s || '').replace(/[^A-Za-z0-9_\- ]/g, '').trim().slice(0, 40);

  const PROD = {
    diamonds: { icon: 'diamond', name: 'Diamantes' },
    fragments: { icon: 'auto_awesome', name: 'Fragmentos' },
    boxes: { icon: 'inventory_2', name: 'Cajas' },
    cards: { icon: 'card_membership', name: 'Tarjetas y pase' },
  };
  const TABS = [
    ['atender', 'inbox', 'Por atender'],
    ['movimientos', 'receipt_long', 'Movimientos'],
    ['clientes', 'group', 'Clientes'],
    ['precios', 'sell', 'Precios'],
  ];
  const REASONS = {
    topup: [
      'No encontramos el pago en nuestra cuenta',
      'El monto del pago no coincide con el comprobante',
      'El comprobante es ilegible o está incompleto',
      'El número de operación no es válido',
    ],
    purchase: [
      'Sin stock de este producto por ahora',
      'El ID de jugador no existe o es incorrecto',
      'No pudimos completar la entrega',
      'Pedido duplicado',
    ],
  };
  const ERR = {
    forbidden: 'Tu cuenta no tiene permiso de equipo. Vuelve a iniciar sesión.',
    not_found: 'No encontramos ese movimiento.',
    already_reviewed: 'Otra persona del equipo ya lo revisó. Actualizamos la lista.',
    bad_status: 'Estado no válido.',
    note_required: 'Escribe el motivo para poder rechazar.',
    bad_price: 'El precio tiene que estar entre S/ 0.01 y S/ 100,000.',
    bad_old: 'El precio de antes (tachado) tiene que ser mayor que el precio. Si no hay descuento, déjalo vacío.',
    network: 'Sin conexión. Revisa tu internet e inténtalo otra vez.',
    error: 'No se pudo completar la acción. Inténtalo otra vez.',
  };
  const OK_MSG = {
    approve: (tx) => `Recarga acreditada: +${pen(tx.amount)} para ${tx.who.nick}`,
    'reject-topup': (tx) => `Recarga rechazada. ${tx.who.nick} verá el motivo en su historial.`,
    deliver: (tx) => `Pedido entregado a ${tx.who.nick}`,
    'reject-purchase': (tx) => `Pedido rechazado: se devolvieron ${pen(-tx.amount)} a ${tx.who.nick}`,
  };

  /* ------------------------------------------------------------------ estado */
  const S = {
    tab: 'atender',
    qf: 'all', // filtro de la cola: all | topup | purchase
    stats: null,
    queue: [],
    loaded: false, // ya hubo una primera lectura (para avisar de solicitudes nuevas)
    last: 0, // última actualización correcta
    err: false,
    dead: false, // se perdió el permiso: se detiene todo
    busy: new Set(), // movimientos que se están procesando
    names: new Map(), // id de quien revisó -> nick
    mv: { type: 'all', status: 'all', q: '', uid: '', uname: '', page: 0, list: [], more: false, loading: false, err: '', init: false, tok: 0 },
    cu: { q: '', page: 0, list: [], more: false, loading: false, err: '', init: false, tok: 0 },
    pr: { rows: [], loading: false, err: '', init: false, saving: new Set() }, // precios del catálogo
    sig: { q: '', t: '' },
  };

  /* --------------------------------------------------------------- utilidades */
  const empty = (icon, title, text) => `<div class="empty"><span class="material-icons-round">${icon}</span><b>${title}</b><span class="tiny">${text}</span></div>`;
  const spin = (text) => `<div class="adm-loading"><span class="spinner"></span><span>${text}</span></div>`;
  const copyBtn = (text) =>
    `<button type="button" class="copy-btn" data-copy="${esc(text)}" aria-label="Copiar"><span class="material-icons-round" style="font-size:16px;color:var(--accent)">content_copy</span></button>`;
  const kv = (rows) => `<div class="kv">${rows.map(([k, v]) => `<div><span class="k">${k}</span><span class="v">${v}</span></div>`).join('')}</div>`;
  const phoneText = (p) => (p && p.phone ? `${p.cc || ''} ${p.phone}`.trim() : '');
  const waTo = (p, text) => {
    const ph = digits(p && p.phone);
    return ph ? `https://wa.me/${digits(p.cc) || '51'}${ph}?text=${encodeURIComponent(text)}` : '';
  };
  const waitText = (ts) => {
    const m = Math.max(0, Math.floor((Date.now() - ts) / 60000));
    if (m < 1) return 'menos de 1 min';
    if (m < 60) return `${m} min`;
    const h = Math.floor(m / 60);
    if (h < 24) return `${h} h${m % 60 ? ` ${m % 60} min` : ''}`;
    const d = Math.floor(h / 24);
    return `${d} ${d === 1 ? 'día' : 'días'}`;
  };
  /* Color según cuánto lleva esperando: normal < 15 min · amarillo < 1 h · rojo desde 1 h */
  const waitTone = (ts) => {
    const m = (Date.now() - ts) / 60000;
    return m >= 60 ? 'danger' : m >= 15 ? 'warn' : '';
  };
  const label = (tx) =>
    tx.status === 'ok' ? (tx.type === 'topup' ? 'Acreditada' : 'Completada') : tx.status === 'pending' ? (tx.type === 'topup' ? 'Por revisar' : 'Por entregar') : 'Rechazada';
  const tone = (tx) => ({ ok: 'ok', pending: 'warn', rejected: 'danger' }[tx.status] || '');
  const iconOf = (tx) => (tx.type === 'topup' ? 'account_balance_wallet' : (PROD[tx.product] || {}).icon || 'shopping_bag');
  const bindCopy = (w) =>
    w.addEventListener('click', (e) => {
      const b = e.target.closest('[data-copy]');
      if (b) ui.copy(b.dataset.copy, 'Copiado');
    });

  /* --------------------------------------------------------------------- datos */
  const sb = V.sb;
  const KNOWN = ['forbidden', 'not_found', 'already_reviewed', 'bad_status', 'note_required', 'bad_price', 'bad_old'];
  const fail = (err) => {
    const m = String((err && err.message) || '');
    if (KNOWN.includes(m)) return { ok: false, reason: m };
    if ((err && err.name === 'TypeError') || /failed to fetch|network|load failed/i.test(m)) return { ok: false, reason: 'network' };
    return { ok: false, reason: 'error' };
  };
  const rpc = async (fn, args) => {
    try {
      const { data, error } = await sb.rpc(fn, args);
      return error ? fail(error) : { ok: true, data };
    } catch (e) {
      return { ok: false, reason: 'network' };
    }
  };
  const run = async (query) => {
    try {
      const { data, error } = await query;
      return error ? fail(error) : { ok: true, data };
    } catch (e) {
      return { ok: false, reason: 'network' };
    }
  };

  const TX_COLS =
    'id,user_id,type,status,title,product,qty,amount,method,game,player_id,nick,coupon,op,receipt,points,code,note,created_at,reviewed_at,reviewed_by,profiles(nick,cc,phone)';
  const mapRow = (r) => {
    const p = Array.isArray(r.profiles) ? r.profiles[0] : r.profiles;
    return {
      id: r.id,
      uid: r.user_id,
      type: r.type,
      status: r.status,
      title: r.title,
      product: r.product || '',
      qty: r.qty,
      amount: Number(r.amount),
      method: r.method || '',
      game: r.game || '',
      playerId: r.player_id || '',
      nick: r.nick || '',
      coupon: r.coupon || '',
      op: r.op || '',
      receipt: r.receipt || '',
      points: r.points || 0,
      code: r.code || '',
      note: r.note || '',
      ts: Date.parse(r.created_at),
      rev: r.reviewed_at ? Date.parse(r.reviewed_at) : 0,
      by: r.reviewed_by || '',
      who: { nick: (p && p.nick) || 'Cliente', cc: (p && p.cc) || '', phone: (p && p.phone) || '' },
    };
  };
  const mapClient = (r) => {
    const w = Array.isArray(r.wallets) ? r.wallets[0] : r.wallets;
    return {
      id: r.id,
      nick: r.nick,
      cc: r.cc || '',
      phone: r.phone || '',
      ffId: r.ff_id || '',
      ffNick: r.ff_nick || '',
      ts: Date.parse(r.created_at),
      balance: Number(w && w.balance) || 0,
      points: Number(w && w.points) || 0,
    };
  };
  const findTx = (id) => S.queue.find((t) => t.id === id) || S.mv.list.find((t) => t.id === id);

  async function loadStats() {
    const r = await rpc('admin_stats');
    if (r.ok) S.stats = r.data;
    return r;
  }
  async function loadQueue() {
    const r = await run(sb.from('transactions').select(TX_COLS).eq('status', 'pending').order('created_at', { ascending: true }).order('id', { ascending: true }).limit(200));
    if (r.ok) S.queue = r.data.map(mapRow);
    return r;
  }
  async function loadMoves(reset) {
    const m = S.mv;
    m.init = true;
    if (reset) {
      m.page = 0;
      m.list = [];
      m.more = false;
    }
    const tok = ++m.tok;
    m.loading = true;
    m.err = '';
    paintMoves();
    /* se piden PAGE + 1 filas para saber si hay más sin hacer otra consulta */
    let qb = sb.from('transactions').select(TX_COLS).order('created_at', { ascending: false }).order('id', { ascending: false }).range(m.page * PAGE, m.page * PAGE + PAGE);
    if (m.type !== 'all') qb = qb.eq('type', m.type);
    if (m.status !== 'all') qb = qb.eq('status', m.status);
    if (m.uid) qb = qb.eq('user_id', m.uid);
    const q = clean(m.q);
    if (q) qb = qb.or(['id', 'code', 'player_id', 'op', 'nick'].map((c) => `${c}.ilike.*${q}*`).join(','));
    const r = await run(qb);
    if (tok !== m.tok) return; // llegó una búsqueda más nueva
    m.loading = false;
    if (!r.ok) {
      m.err = r.reason;
    } else {
      const rows = r.data.map(mapRow);
      m.more = rows.length > PAGE;
      m.list = m.list.concat(rows.slice(0, PAGE));
    }
    paintMoves();
  }
  async function loadClients(reset) {
    const c = S.cu;
    c.init = true;
    if (reset) {
      c.page = 0;
      c.list = [];
      c.more = false;
    }
    const tok = ++c.tok;
    c.loading = true;
    c.err = '';
    paintClients();
    let qb = sb
      .from('profiles')
      .select('id,nick,cc,phone,ff_id,ff_nick,created_at,wallets(balance,points)')
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .range(c.page * PAGE, c.page * PAGE + PAGE);
    const q = clean(c.q);
    if (q) qb = qb.or(['nick', 'phone', 'ff_id'].map((k) => `${k}.ilike.*${q}*`).join(','));
    const r = await run(qb);
    if (tok !== c.tok) return;
    c.loading = false;
    if (!r.ok) {
      c.err = r.reason;
    } else {
      const rows = r.data.map(mapClient);
      c.more = rows.length > PAGE;
      c.list = c.list.concat(rows.slice(0, PAGE));
    }
    paintClients();
  }

  /* Productos con su precio vigente (el equipo ve también los ocultos) */
  const mapPrice = (r) => ({
    id: r.id,
    kind: r.kind,
    mode: r.mode,
    label: r.label,
    qty: r.quantity,
    price: Number(r.price_pen),
    old: r.old_pen == null ? null : Number(r.old_pen),
    min: r.min_qty,
    max: r.max_qty,
    step: r.step_qty,
    active: !!r.active,
    sort: Number(r.sort) || 0,
    ts: r.updated_at ? Date.parse(r.updated_at) : 0,
  });
  async function loadPrices() {
    const p = S.pr;
    p.init = true;
    p.loading = true;
    p.err = '';
    paintPrices();
    const r = await run(
      sb
        .from('catalog_items')
        .select('id,kind,mode,label,quantity,price_pen,old_pen,min_qty,max_qty,step_qty,active,sort,updated_at')
        .order('sort', { ascending: true })
        .order('id', { ascending: true })
    );
    p.loading = false;
    if (r.ok) p.rows = r.data.map(mapPrice);
    else if (p.rows.length) ui.toast('No se pudieron actualizar los precios. Revisa tu conexión.', 'err'); // se sigue viendo lo ya cargado
    else p.err = r.reason;
    paintPrices();
  }

  /* Quién revisó un movimiento (se pregunta una sola vez por persona) */
  async function reviewerName(id) {
    if (!id) return 'Equipo';
    if (S.names.has(id)) return S.names.get(id);
    const r = await run(sb.from('profiles').select('nick').eq('id', id).maybeSingle());
    const nick = r.ok && r.data && r.data.nick ? r.data.nick : 'Equipo';
    S.names.set(id, nick);
    return nick;
  }

  /* ------------------------------------------------------------------ pintar */
  function shell() {
    /* Si se vuelve a dibujar todo (p. ej. tras "Reintentar") se parte de filtros limpios */
    Object.assign(S.mv, { type: 'all', status: 'all', q: '', uid: '', uname: '', page: 0, list: [], more: false, loading: false, err: '', init: false });
    Object.assign(S.cu, { q: '', page: 0, list: [], more: false, loading: false, err: '', init: false });
    Object.assign(S.pr, { rows: [], loading: false, err: '', init: false });
    S.pr.saving.clear();
    S.sig = { q: '', t: '' };
    root.innerHTML = `
      <div class="adm-bar">
        <span class="adm-sync busy" id="adm-sync" role="status" aria-live="polite"><i></i><span>Actualizando…</span></span>
        <button class="btn btn-ghost btn-sm" type="button" data-act="refresh"><span class="material-icons-round">refresh</span>Actualizar</button>
      </div>
      <div class="adm-kpis" id="adm-kpis"></div>
      <div class="adm-tabs" id="adm-tabs"></div>

      <section class="adm-pane" id="pane-atender" aria-label="Por atender"></section>

      <section class="adm-pane" id="pane-movimientos" aria-label="Movimientos" hidden>
        <div class="filters adm-filters">
          <div class="pills" id="mv-type" role="group" aria-label="Tipo de movimiento">
            <button type="button" class="active" data-t="all">Todo</button>
            <button type="button" data-t="topup">Recargas</button>
            <button type="button" data-t="purchase">Pedidos</button>
          </div>
          <div class="input-icon">
            <span class="material-icons-round">search</span>
            <input class="input" id="mv-q" type="search" autocomplete="off" maxlength="40" placeholder="ID, código, jugador u operación…" aria-label="Buscar movimientos por ID, código, ID de jugador, n.º de operación o nick del juego">
          </div>
          <select class="select" id="mv-status" aria-label="Filtrar por estado" style="min-width:190px">
            <option value="all">Todos los estados</option>
            <option value="pending">Por atender</option>
            <option value="ok">Acreditadas / completadas</option>
            <option value="rejected">Rechazadas</option>
          </select>
        </div>
        <div class="adm-ctx" id="mv-ctx"></div>
        <div class="tx-list adm-list" id="mv-list"></div>
        <div class="more-wrap"><button class="btn btn-ghost hidden" id="mv-more" type="button" data-act="more-mv">Ver más movimientos</button></div>
      </section>

      <section class="adm-pane" id="pane-clientes" aria-label="Clientes" hidden>
        <div class="filters adm-filters" style="grid-template-columns:minmax(0,1fr)">
          <div class="input-icon">
            <span class="material-icons-round">search</span>
            <input class="input" id="cu-q" type="search" autocomplete="off" maxlength="40" placeholder="Nick, teléfono o ID de Free Fire…" aria-label="Buscar clientes por nick, teléfono o ID de Free Fire">
          </div>
        </div>
        <div class="tx-list adm-list" id="cu-list"></div>
        <div class="more-wrap"><button class="btn btn-ghost hidden" id="cu-more" type="button" data-act="more-cu">Ver más clientes</button></div>
      </section>

      <section class="adm-pane" id="pane-precios" aria-label="Precios" hidden></section>`;

    $('#mv-type').addEventListener('click', (e) => {
      const b = e.target.closest('[data-t]');
      if (!b) return;
      $$('#mv-type button').forEach((x) => x.classList.toggle('active', x === b));
      S.mv.type = b.dataset.t;
      loadMoves(true);
    });
    $('#mv-status').addEventListener('change', (e) => {
      S.mv.status = e.target.value;
      loadMoves(true);
    });
    $('#mv-q').addEventListener(
      'input',
      debounce((e) => {
        S.mv.q = e.target.value;
        loadMoves(true);
      }, 350)
    );
    $('#cu-q').addEventListener(
      'input',
      debounce((e) => {
        S.cu.q = e.target.value;
        loadClients(true);
      }, 350)
    );
  }

  function setSync(state) {
    const n = $('#adm-sync');
    if (!n) return;
    n.className = 'adm-sync' + (state === 'ok' ? '' : ' ' + state);
    n.lastElementChild.textContent = state === 'busy' ? 'Actualizando…' : state === 'err' ? 'Sin conexión · reintentando…' : `Actualizado ${ago(S.last)}`;
  }

  function paintStats() {
    const box = $('#adm-kpis');
    if (!box) return;
    const s = S.stats;
    if (!s) {
      box.innerHTML = [1, 2, 3, 4, 5, 6].map(() => '<div class="stat"><small>&nbsp;</small><b>…</b></div>').join('');
      return;
    }
    const oldest = s.oldest_pending ? Date.parse(s.oldest_pending) : 0;
    const pt = Number(s.pending_topups) || 0;
    const pp = Number(s.pending_purchases) || 0;
    const sc = Number(s.sales_today_count) || 0;
    const tiles = [
      ['account_balance_wallet', 'Recargas por revisar', num(pt), pt ? `${pen(s.pending_topups_amount)} en espera` : 'Todo al día', pt ? 'warn' : ''],
      ['local_shipping', 'Pedidos por entregar', num(pp), pp ? `${pen(s.pending_purchases_amount)} ya cobrados` : 'Todo al día', pp ? 'warn' : ''],
      ['hourglass_top', 'Espera más larga', oldest ? waitText(oldest) : '—', oldest ? 'la solicitud más antigua' : 'nadie esperando', oldest ? waitTone(oldest) : ''],
      ['trending_up', 'Recargado hoy', pen(s.topups_today), 'recargas acreditadas', ''],
      ['shopping_bag', 'Ventas de hoy', pen(s.sales_today), `${num(sc)} ${sc === 1 ? 'pedido' : 'pedidos'}`, ''],
      ['group', 'Clientes', num(s.customers), `${pen(s.balance_total)} en saldos`, ''],
    ];
    box.innerHTML = tiles
      .map(([i, l, v, sub, t]) => `<div class="stat ${t}"><span class="material-icons-round">${i}</span><small>${l}</small><b class="num">${esc(v)}</b><span class="sub">${esc(sub)}</span></div>`)
      .join('');
  }

  function paintTabs() {
    const box = $('#adm-tabs');
    if (!box) return;
    const n = S.queue.length;
    const sig = S.tab + '|' + n;
    if (sig === S.sig.t) return;
    S.sig.t = sig;
    box.innerHTML = `<nav class="pills" aria-label="Secciones del panel">${TABS.map(
      ([k, i, l]) =>
        `<a href="#${k}" data-tab="${k}" class="${S.tab === k ? 'active' : ''}" ${S.tab === k ? 'aria-current="page"' : ''}><span class="material-icons-round">${i}</span>${l}${
          k === 'atender' ? ` <span class="n ${n ? '' : 'zero'}">${n}</span>` : ''
        }</a>`
    ).join('')}</nav>`;
  }

  /* --- cola "Por atender" --- */
  function qCard(tx) {
    const isTop = tx.type === 'topup';
    const t = waitTone(tx.ts);
    const w = tx.who;
    const phone = phoneText(w);
    const wa = waTo(w, isTop ? `Hola ${w.nick} 👋 Te escribe el equipo de ${BRAND}. Sobre tu recarga ${tx.id} de ${pen(tx.amount)}: ` : `Hola ${w.nick} 👋 Te escribe el equipo de ${BRAND}. Sobre tu pedido ${tx.id} (${tx.title}) para el ID ${tx.playerId}: `);
    const facts = isTop
      ? [
          ['Método', esc(tx.method)],
          ['N.º de operación', tx.op ? `<span class="num">${esc(tx.op)}</span>${copyBtn(tx.op)}` : '—'],
          ['Puntos al acreditar', `+${num(tx.points)}`],
        ]
      : [
          ['ID de jugador', `<span class="num">${esc(tx.playerId)}</span>${copyBtn(tx.playerId)}`],
          ['Nick en el juego', esc(tx.nick || '—')],
          tx.coupon ? ['Cupón', esc(tx.coupon)] : ['Pagó con', esc(tx.method)],
        ];
    const waBtn = wa ? `<a class="btn btn-ghost btn-sm" href="${esc(wa)}" target="_blank" rel="noopener"><span class="material-icons-round">chat</span>WhatsApp</a>` : '';
    const actions = isTop
      ? `<button class="btn btn-primary btn-sm" type="button" data-act="open" data-id="${esc(tx.id)}"><span class="material-icons-round">receipt_long</span>Ver comprobante y revisar</button>${waBtn}`
      : `<button class="btn btn-primary btn-sm" type="button" data-act="deliver" data-id="${esc(tx.id)}"><span class="material-icons-round">check</span>Marcar entregado</button>
         <button class="btn btn-ghost btn-sm" type="button" data-act="reject" data-id="${esc(tx.id)}"><span class="material-icons-round">undo</span>Rechazar</button>
         ${waBtn}
         <span class="grow"></span>
         <button class="icon-btn" type="button" data-act="open" data-id="${esc(tx.id)}" aria-label="Ver detalle"><span class="material-icons-round">open_in_new</span></button>`;
    return `<article class="q-card ${t} ${S.busy.has(tx.id) ? 'is-busy' : ''}" data-id="${esc(tx.id)}" data-type="${tx.type}" data-ts="${tx.ts}">
      <header class="q-head">
        <span class="ico"><span class="material-icons-round">${iconOf(tx)}</span></span>
        <div class="q-title"><b>${isTop ? `Recarga de ${pen(tx.amount)}` : `${esc(tx.title)} · ${pen(-tx.amount)}`}</b><small>${esc(tx.id)} · ${isTop ? esc(tx.method) : 'Pedido pagado con saldo'}</small></div>
        <span class="chip ${t}" data-wait><span class="material-icons-round">schedule</span><span>Espera ${esc(waitText(tx.ts))}</span></span>
      </header>
      <div class="q-who"><span><span class="material-icons-round">person</span><b>${esc(w.nick)}</b></span>${
        phone ? `<span><span class="material-icons-round">call</span>${esc(phone)}</span>` : '<span class="tiny">Sin teléfono registrado</span>'
      }</div>
      <dl class="q-facts">${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
      <footer class="q-actions">${actions}</footer>
    </article>`;
  }
  function paintQueue(force) {
    const box = $('#pane-atender');
    if (!box) return;
    if (!S.loaded) {
      S.sig.q = '';
      box.innerHTML = S.err ? empty('cloud_off', 'No se pudo cargar lo pendiente', 'Revisa tu conexión: seguimos intentando solos cada pocos segundos.') : spin('Cargando lo pendiente…');
      return;
    }
    const all = S.queue;
    const nT = all.filter((t) => t.type === 'topup').length;
    const nP = all.length - nT;
    const list = S.qf === 'all' ? all : all.filter((t) => t.type === S.qf);
    /* Si nada cambió no se vuelve a dibujar (así no se pierde un clic mientras se actualiza solo) */
    const sig = S.qf + '|' + all.length + '|' + nT + '|' + list.map((t) => t.id).join(',') + '|' + [...S.busy].join(',');
    if (!force && sig === S.sig.q) return;
    S.sig.q = sig;
    const pill = (k, l, n) => `<button type="button" data-qf="${k}" class="${S.qf === k ? 'active' : ''}">${l} <span class="n ${n ? '' : 'zero'}">${n}</span></button>`;
    box.innerHTML = `
      <div class="adm-qhead">
        <div class="pills" role="group" aria-label="Filtrar lo pendiente">${pill('all', 'Todo', all.length)}${pill('topup', 'Recargas', nT)}${pill('purchase', 'Pedidos', nP)}</div>
        <span class="adm-count">Arriba lo que lleva más tiempo esperando</span>
      </div>
      <div class="q-list">${
        list.length
          ? list.map(qCard).join('')
          : empty('task_alt', 'Todo al día', 'No hay recargas ni pedidos esperando ahora mismo. Esta lista se actualiza sola cada pocos segundos.')
      }</div>`;
  }
  /* Los tiempos de espera avanzan solos sin volver a dibujar las tarjetas */
  function tickWaits() {
    $$('.q-card[data-ts]').forEach((c) => {
      const ts = Number(c.dataset.ts);
      const t = waitTone(ts);
      c.classList.remove('warn', 'danger');
      if (t) c.classList.add(t);
      const chip = $('[data-wait]', c);
      if (chip) {
        chip.classList.remove('warn', 'danger');
        if (t) chip.classList.add(t);
        chip.lastElementChild.textContent = `Espera ${waitText(ts)}`;
      }
    });
    if (S.stats) paintStats();
  }

  /* --- movimientos --- */
  function mvRow(tx) {
    const isTop = tx.type === 'topup';
    const sub = `${esc(tx.who.nick)} · ${isTop ? esc(tx.method) + (tx.op ? ' · ' + esc(tx.op) : '') : 'ID ' + esc(tx.playerId)} · ${esc(ago(tx.ts))}`;
    return `<button type="button" class="tx ${isTop ? 'in' : ''}" data-act="open" data-id="${esc(tx.id)}">
      <span class="ico"><span class="material-icons-round">${iconOf(tx)}</span></span>
      <span class="t"><b>${esc(isTop ? 'Recarga de saldo' : tx.title)}</b><small>${sub}</small></span>
      <span class="a"><b class="amt">${isTop ? '+' : '−'}${pen(Math.abs(tx.amount))}</b><span class="chip ${tone(tx)}">${label(tx)}</span></span>
    </button>`;
  }
  function paintMoves() {
    const m = S.mv;
    const list = $('#mv-list');
    if (!list) return;
    const ctx = $('#mv-ctx');
    ctx.innerHTML = m.uid
      ? `Mostrando solo los movimientos de <span class="chip"><span class="material-icons-round">person</span>${esc(m.uname)}<button type="button" data-act="clear-ctx" aria-label="Quitar el filtro de cliente"><span class="material-icons-round">close</span></button></span>`
      : '';
    if (m.loading && !m.list.length) list.innerHTML = spin('Cargando movimientos…');
    else if (m.err && !m.list.length) list.innerHTML = empty('cloud_off', 'No se pudieron cargar', ERR[m.err] || ERR.error);
    else if (!m.list.length) list.innerHTML = empty('search_off', 'Sin resultados', 'Prueba con otro filtro o con otra búsqueda.');
    else list.innerHTML = m.list.map(mvRow).join('');
    const more = $('#mv-more');
    more.classList.toggle('hidden', !m.more);
    more.disabled = m.loading;
  }

  /* --- clientes --- */
  function cuRow(c) {
    const sub = [phoneText(c) || 'Sin teléfono', c.ffId ? `ID FF ${c.ffId}` : '', `registrado ${ago(c.ts)}`].filter(Boolean).map(esc).join(' · ');
    return `<button type="button" class="tx" data-act="client" data-id="${esc(c.id)}">
      <span class="ico"><b class="ini">${esc((c.nick || '?').charAt(0).toUpperCase())}</b></span>
      <span class="t"><b>${esc(c.nick)}</b><small>${sub}</small></span>
      <span class="a"><b class="amt">${pen(c.balance)}</b><small class="tiny">${num(c.points)} pts</small></span>
    </button>`;
  }
  function paintClients() {
    const c = S.cu;
    const list = $('#cu-list');
    if (!list) return;
    if (c.loading && !c.list.length) list.innerHTML = spin('Cargando clientes…');
    else if (c.err && !c.list.length) list.innerHTML = empty('cloud_off', 'No se pudieron cargar', ERR[c.err] || ERR.error);
    else if (!c.list.length) list.innerHTML = empty('person_search', c.q ? 'Sin resultados' : 'Aún no hay clientes', c.q ? 'Prueba con otro nick, teléfono o ID de Free Fire.' : 'Cuando alguien cree su cuenta aparecerá aquí.');
    else list.innerHTML = c.list.map(cuRow).join('');
    const more = $('#cu-more');
    more.classList.toggle('hidden', !c.more);
    more.disabled = c.loading;
  }

  /* --- precios --- */
  const KIND_ORDER = ['diamonds', 'fragments', 'boxes', 'cards'];
  /* "2,80" · "2.8" · "S/ 3" → número · "" → null (vacío) · cualquier otra cosa → NaN */
  const parseMoney = (s) => {
    const t = String(s || '').trim().replace(/^S\/\s*/i, '');
    if (!t) return null;
    return /^\d{1,6}([.,]\d{1,2})?$/.test(t) ? Number(t.replace(',', '.')) : NaN;
  };
  const f2 = (n) => (n == null ? '' : Number(n).toFixed(2));

  /* Nombre del producto: la ficha de js/data.js (cantidad + bono, nombre de la tarjeta…) o, si no está, la de la base */
  function prName(r) {
    const i = V.catalog && V.catalog.info ? V.catalog.info(r.id) : null;
    if (r.kind === 'diamonds' && i) return [`${num(i.base + i.bonus)} Diamantes`, `${num(i.base)} + ${num(i.bonus)} extra`];
    if (r.kind === 'cards' && i) return [i.name, i.tag];
    if (r.mode === 'unit') return [r.label, `Precio por unidad · mín. ${num(r.min)} · máx. ${num(r.max)} · de ${num(r.step)} en ${num(r.step)}`];
    return [r.qty ? `${num(r.qty)} ${r.label}` : r.label, ''];
  }
  function prRow(r) {
    const [name, sub] = prName(r);
    const unit = r.mode === 'unit';
    const id = esc(r.id);
    return `<article class="pr-row${r.active ? '' : ' off'}" data-id="${id}">
      <header class="pr-head">
        <span class="ico"><span class="material-icons-round">${(PROD[r.kind] || PROD.diamonds).icon}</span></span>
        <div class="pr-name"><b>${esc(name)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</div>
        <span class="pr-tag" data-tag></span>
      </header>
      <div class="pr-fields${unit ? ' one' : ''}">
        <div class="field">
          <label for="pr-${id}-p">${unit ? 'Precio por unidad (S/)' : 'Precio (S/)'}</label>
          <input class="input" id="pr-${id}-p" data-f="price" type="text" inputmode="decimal" autocomplete="off" maxlength="9" value="${f2(r.price)}">
        </div>
        ${
          unit
            ? ''
            : `<div class="field">
          <label for="pr-${id}-o">Antes, tachado (S/)</label>
          <input class="input" id="pr-${id}-o" data-f="old" type="text" inputmode="decimal" autocomplete="off" maxlength="9" placeholder="Sin descuento" value="${f2(r.old)}">
        </div>`
        }
      </div>
      <p class="field-msg pr-msg" data-msg role="status" aria-live="polite"></p>
      <footer class="pr-foot">
        <label class="switch"><input type="checkbox" data-f="active"${r.active ? ' checked' : ''}><span>Visible en la tienda</span></label>
        <button class="btn btn-primary btn-sm" type="button" data-act="save-price" data-id="${id}" aria-label="Guardar ${esc(name)}" disabled><span class="material-icons-round">check</span>Guardar</button>
      </footer>
    </article>`;
  }

  /* Lo que hay escrito en un producto, ya validado igual que lo valida el servidor */
  function prRead(el) {
    const row = S.pr.rows.find((x) => x.id === el.dataset.id);
    const oi = $('[data-f="old"]', el);
    const price = parseMoney($('[data-f="price"]', el).value);
    const o = oi ? parseMoney(oi.value) : null;
    const old = o === 0 ? null : o; // 0 = sin precio de antes
    const active = $('[data-f="active"]', el).checked;
    let errP = '';
    let errO = '';
    if (price === null || Number.isNaN(price) || price < 0.01 || price > 100000) errP = 'Escribe un precio entre S/ 0.01 y S/ 100,000, con hasta 2 decimales.';
    else if (Number.isNaN(old)) errO = 'Escribe un monto válido o deja el campo vacío.';
    else if (old !== null && old <= price) errO = 'El precio de antes tiene que ser mayor que el precio. Si no hay descuento, déjalo vacío.';
    const dirty = !!row && (price !== row.price || old !== row.old || active !== row.active);
    return { row, price, old, active, errP, errO, dirty };
  }
  /* Marca lo que no es válido, calcula el descuento y activa «Guardar» solo si hay algo que guardar */
  function prSync(el) {
    const d = prRead(el);
    const busy = S.pr.saving.has(el.dataset.id);
    const bad = !!(d.errP || d.errO);
    const oi = $('[data-f="old"]', el);
    $('[data-f="price"]', el).classList.toggle('invalid', !!d.errP);
    if (oi) oi.classList.toggle('invalid', !!d.errO);
    const msg = $('[data-msg]', el);
    msg.textContent = d.errP || d.errO || (d.dirty ? 'Cambios sin guardar.' : d.row && d.row.ts ? `Cambiado ${ago(d.row.ts)}` : '');
    msg.className = 'field-msg pr-msg' + (bad ? ' err' : d.dirty ? ' warn' : '');
    el.classList.toggle('dirty', d.dirty);
    el.classList.toggle('off', !d.active);
    el.classList.toggle('is-busy', busy);
    $$('input', el).forEach((i) => (i.disabled = busy));
    $('[data-act="save-price"]', el).disabled = busy || bad || !d.dirty;
    const pct = d.old && !bad ? Math.round((1 - d.price / d.old) * 100) : 0;
    $('[data-tag]', el).innerHTML = !d.active ? '<span class="chip warn">Oculto</span>' : pct ? `<span class="chip ok">−${pct} %</span>` : '';
  }
  function paintPrices() {
    const box = $('#pane-precios');
    if (!box) return;
    const p = S.pr;
    if (!p.rows.length) {
      box.innerHTML = p.loading
        ? spin('Cargando precios…')
        : p.err
          ? empty('cloud_off', 'No se pudieron cargar los precios', ERR[p.err] || ERR.error) + '<div class="more-wrap"><button class="btn btn-ghost" type="button" data-act="retry-pr">Reintentar</button></div>'
          : empty('sell', 'Aún no hay productos', 'Corre las partes 1 a 6 de supabase/ para crear el catálogo.');
      return;
    }
    /* Si se vuelve a dibujar (p. ej. al actualizar), lo que se estaba escribiendo sin guardar se conserva */
    const keep = new Map();
    $$('.pr-row.dirty', box).forEach((el) => {
      const oi = $('[data-f="old"]', el);
      keep.set(el.dataset.id, { price: $('[data-f="price"]', el).value, old: oi ? oi.value : null, active: $('[data-f="active"]', el).checked });
    });
    const groups = KIND_ORDER.map((k) => {
      const rows = p.rows.filter((r) => r.kind === k).sort((a, b) => a.sort - b.sort);
      if (!rows.length) return '';
      return `<section class="pr-group" aria-label="${esc(PROD[k].name)}">
        <h2><span class="material-icons-round">${PROD[k].icon}</span>${esc(PROD[k].name)}</h2>
        <div class="pr-list">${rows.map(prRow).join('')}</div>
      </section>`;
    }).join('');
    box.innerHTML = `<div class="pr-intro"><span class="material-icons-round">info</span><p>Lo que pongas aquí es lo que cobra la tienda, <b>desde que guardas</b>. «Antes» es el precio tachado que muestra el descuento (vacío = sin descuento). Un producto oculto no se ve ni se puede comprar. Cada cambio queda registrado.</p></div>${groups}`;
    $$('.pr-row', box).forEach((el) => {
      const k = keep.get(el.dataset.id);
      if (k) {
        $('[data-f="price"]', el).value = k.price;
        const oi = $('[data-f="old"]', el);
        if (oi && k.old != null) oi.value = k.old;
        $('[data-f="active"]', el).checked = k.active;
      }
      prSync(el);
    });
  }

  /* Guarda un producto. Si el cambio es muy grande se pide confirmar (un «2.80» escrito como «28.00» se nota). */
  async function savePrice(id) {
    const el = $(`.pr-row[data-id="${id}"]`);
    if (!el || S.pr.saving.has(id)) return;
    const d = prRead(el);
    if (!d.row || !d.dirty || d.errP || d.errO) return prSync(el);
    const [name] = prName(d.row);
    const cur = d.row.price;
    const jump = cur > 0 ? Math.abs(d.price - cur) / cur : 0;
    if (jump > 0.5) {
      const ok = await ui.dialog({
        icon: 'warning',
        tone: 'warn',
        title: '¿Cambiar el precio tanto?',
        sub: `<b>${esc(name)}</b> pasa de ${pen(cur)} a ${pen(d.price)} (${d.price > cur ? '+' : '−'}${Math.round(jump * 100)} %). Desde que guardes, así se cobra.`,
        cls: 'adm-modal',
        actions: [
          { label: 'Revisar', kind: 'ghost', value: false },
          { label: 'Sí, guardar', kind: 'primary', icon: 'check', value: true },
        ],
      });
      if (!ok) return;
    }
    S.pr.saving.add(id);
    prSync($(`.pr-row[data-id="${id}"]`) || el);
    const r = await rpc('admin_update_catalog_item', { p_id: id, p_price: d.price, p_old: d.old, p_active: d.active });
    S.pr.saving.delete(id);
    const now = $(`.pr-row[data-id="${id}"]`); // por si la lista se volvió a dibujar mientras tanto
    if (!r.ok) {
      ui.toast(ERR[r.reason] || ERR.error, 'err');
      if (r.reason === 'forbidden') return lost();
      if (now) prSync(now);
      return;
    }
    const i = S.pr.rows.findIndex((x) => x.id === id);
    if (i >= 0 && r.data) S.pr.rows[i] = mapPrice(r.data);
    if (now && i >= 0) {
      now.outerHTML = prRow(S.pr.rows[i]);
      const fresh = $(`.pr-row[data-id="${id}"]`);
      if (fresh) prSync(fresh);
    }
    ui.toast(`${name}: ${d.active ? 'ahora ' + pen(d.price) : 'oculto de la tienda'}`, 'ok');
    if (V.catalog) V.catalog.refresh(); // esta misma pestaña también ve el precio nuevo
  }

  /* ------------------------------------------------------------------ diálogos */
  async function loadReceipt(w, tx) {
    const box = $('[data-rcpt]', w);
    if (!box) return;
    const msg = (t, bad) => (box.innerHTML = `<div class="rcpt-msg ${bad ? 'err' : ''}">${t}</div>`);
    if (!tx.receipt) return msg('Esta recarga no tiene comprobante adjunto.');
    try {
      const { data, error } = await sb.storage.from('receipts').createSignedUrl(tx.receipt, 600);
      if (error || !data || !data.signedUrl) throw error || new Error('sin enlace');
      const a = document.createElement('a');
      a.href = data.signedUrl;
      a.target = '_blank';
      a.rel = 'noopener';
      a.title = 'Abrir en una pestaña nueva';
      const img = new Image();
      img.alt = `Comprobante de pago de ${tx.who.nick}`;
      img.onerror = () => msg('No se pudo mostrar la imagen del comprobante.', true);
      img.onload = () => {
        box.innerHTML = '';
        box.appendChild(a);
      };
      a.appendChild(img);
      img.src = data.signedUrl;
    } catch (e) {
      msg('No se pudo cargar el comprobante. Revisa tu conexión e inténtalo otra vez.', true);
    }
  }

  /* Detalle de un movimiento. Si está pendiente, desde aquí también se revisa. */
  async function openTx(tx) {
    const isTop = tx.type === 'topup';
    const pending = tx.status === 'pending';
    const w = tx.who;
    const rows = [
      ['Persona', esc(w.nick)],
      ['Teléfono', esc(phoneText(w) || '—')],
    ];
    if (isTop) rows.push(['Monto a acreditar', pen(tx.amount)], ['Método', esc(tx.method)], ['N.º de operación', tx.op ? esc(tx.op) + copyBtn(tx.op) : '—'], ['Puntos', `+${num(tx.points)}`]);
    else
      rows.push(
        ['Producto', esc(tx.title)],
        ['ID de jugador', esc(tx.playerId) + copyBtn(tx.playerId)],
        ['Nick en el juego', esc(tx.nick || '—')],
        ['Juego', esc(tx.game || 'Free Fire')],
        ['Monto cobrado', pen(-tx.amount)],
        ...(tx.coupon ? [['Cupón', esc(tx.coupon)]] : [])
      );
    rows.push(['Enviado', esc(fmtDate(tx.ts))], ['ID del movimiento', esc(tx.id) + copyBtn(tx.id)], ['Código de confirmación', esc(tx.code) + copyBtn(tx.code)]);
    const state = [['Estado', `<span class="chip ${tone(tx)}">${label(tx)}</span>`]];
    if (!pending) state.push(['Revisado', esc(fmtDate(tx.rev || tx.ts))], ['Revisó', '<span data-rev>…</span>']);
    if (tx.note) state.push(['Motivo / nota', esc(tx.note)]);

    const wa = waTo(w, isTop ? `Hola ${w.nick} 👋 Te escribe el equipo de ${BRAND}. Sobre tu recarga ${tx.id} de ${pen(tx.amount)}: ` : `Hola ${w.nick} 👋 Te escribe el equipo de ${BRAND}. Sobre tu pedido ${tx.id} (${tx.title}) para el ID ${tx.playerId}: `);
    const actions = [];
    if (wa) actions.push({ label: 'WhatsApp', kind: 'wa', icon: 'chat', href: wa, blank: true });
    if (pending && isTop) actions.push({ label: 'Rechazar', kind: 'ghost', icon: 'close', value: 'reject' }, { label: `Acreditar ${pen(tx.amount)}`, kind: 'primary', icon: 'check', value: 'approve' });
    else if (pending) actions.push({ label: 'Rechazar y devolver', kind: 'ghost', icon: 'undo', value: 'reject' }, { label: 'Marcar entregado', kind: 'primary', icon: 'check', value: 'deliver' });
    else actions.push({ label: 'Cerrar', kind: 'ghost', value: null });

    const v = await ui.dialog({
      icon: iconOf(tx),
      tone: tx.status === 'ok' ? 'ok' : pending ? 'warn' : '',
      title: `${isTop ? 'Recarga' : 'Pedido'} ${esc(tx.id)}`,
      sub: pending
        ? isTop
          ? 'Compara el comprobante con el pago recibido (monto y n.º de operación) antes de acreditar.'
          : 'Entrega el producto al ID de jugador y después márcalo como entregado.'
        : 'Este movimiento ya fue revisado.',
      html: `${isTop ? '<div class="rcpt" data-rcpt><span class="spinner"></span></div>' : ''}${kv(rows)}${kv(state)}`,
      wide: true,
      cls: 'adm-modal',
      actions,
      onOpen(el) {
        bindCopy(el);
        if (isTop) loadReceipt(el, tx);
        if (!pending) {
          reviewerName(tx.by).then((n) => {
            const s = $('[data-rev]', el);
            if (s) s.textContent = n;
          });
        }
      },
    });
    if (v === 'approve') perform(tx, 'approve');
    else if (v === 'deliver') confirmDeliver(tx);
    else if (v === 'reject') askReject(tx);
  }

  async function confirmDeliver(tx) {
    const ok = await ui.dialog({
      icon: 'local_shipping',
      title: '¿Ya entregaste el pedido?',
      sub: 'Se marcará como <b>Completada</b> y la persona lo verá así en su historial.',
      html: kv([
        ['Producto', esc(tx.title)],
        ['ID de jugador', esc(tx.playerId) + copyBtn(tx.playerId)],
        ['Nick en el juego', esc(tx.nick || '—')],
        ['Cliente', esc(tx.who.nick)],
      ]),
      cls: 'adm-modal',
      actions: [
        { label: 'Todavía no', kind: 'ghost', value: false },
        { label: 'Sí, ya lo entregué', kind: 'primary', icon: 'check', value: true },
      ],
      onOpen: bindCopy,
    });
    if (ok) perform(tx, 'deliver');
  }

  /* Pide el motivo (obligatorio) y rechaza. Las personas lo ven en su comprobante. */
  async function askReject(tx) {
    const isTop = tx.type === 'topup';
    let ta = null;
    const v = await ui.dialog({
      icon: 'report',
      tone: 'warn',
      title: isTop ? 'Rechazar recarga' : 'Rechazar pedido',
      sub: isTop
        ? `Recarga de ${pen(tx.amount)} de <b>${esc(tx.who.nick)}</b>. No se suma nada a su saldo.`
        : `${esc(tx.title)} para <b>${esc(tx.who.nick)}</b>. Se devuelven ${pen(-tx.amount)} a su saldo${tx.coupon ? ' y su cupón queda libre otra vez' : ''}.`,
      html: `<div class="reason">
        <label class="label" for="adm-reason">Motivo (la persona lo verá en su comprobante)</label>
        <div class="reason-chips">${REASONS[tx.type].map((p) => `<button type="button" class="chip-btn" data-r="${esc(p)}">${esc(p)}</button>`).join('')}</div>
        <textarea class="textarea" id="adm-reason" maxlength="300" placeholder="Escribe o elige un motivo…"></textarea>
        <div class="tiny"><span data-n>0</span>/300</div>
      </div>`,
      cls: 'adm-modal',
      actions: [
        { label: 'Volver', kind: 'ghost', value: null },
        { label: isTop ? 'Rechazar recarga' : 'Rechazar y devolver saldo', kind: 'danger', icon: 'close', value: 'go', disabled: true },
      ],
      onOpen(el) {
        ta = $('#adm-reason', el);
        const go = $('[data-i="1"]', el);
        const sync = () => {
          go.disabled = !ta.value.trim();
          $('[data-n]', el).textContent = ta.value.length;
        };
        el.addEventListener('click', (e) => {
          const b = e.target.closest('[data-r]');
          if (!b) return;
          ta.value = b.dataset.r;
          sync();
          ta.focus();
        });
        ta.addEventListener('input', sync);
        setTimeout(() => ta.focus(), 150);
      },
    });
    const note = v === 'go' && ta ? ta.value.trim() : '';
    if (note) perform(tx, isTop ? 'reject-topup' : 'reject-purchase', note);
  }

  function openClient(c) {
    const wa = waTo(c, `Hola ${c.nick} 👋 Te escribe el equipo de ${BRAND}. `);
    ui
      .dialog({
        icon: 'person',
        title: esc(c.nick),
        sub: 'Cliente de la tienda',
        html: kv([
          ['Nick', esc(c.nick)],
          ['Teléfono', esc(phoneText(c) || '—') + (phoneText(c) ? copyBtn(phoneText(c)) : '')],
          ['ID de Free Fire', c.ffId ? esc(c.ffId) + copyBtn(c.ffId) : '—'],
          ['Nick en el juego', esc(c.ffNick || '—')],
          ['Saldo', pen(c.balance)],
          ['Puntos', num(c.points)],
          ['Se registró', esc(fmtDate(c.ts))],
        ]),
        cls: 'adm-modal',
        actions: [...(wa ? [{ label: 'WhatsApp', kind: 'wa', icon: 'chat', href: wa, blank: true }] : []), { label: 'Ver sus movimientos', kind: 'primary', icon: 'receipt_long', value: 'moves' }],
        onOpen: bindCopy,
      })
      .then((v) => {
        if (v !== 'moves') return;
        S.mv.uid = c.id;
        S.mv.uname = c.nick;
        setTab('movimientos');
        loadMoves(true);
      });
  }

  /* ------------------------------------------------------------------ acciones */
  async function perform(tx, kind, note) {
    if (S.busy.has(tx.id)) return;
    S.busy.add(tx.id);
    paintQueue();
    let r;
    if (kind === 'approve') r = await rpc('admin_review_topup', { p_id: tx.id, p_approve: true, p_note: null });
    else if (kind === 'reject-topup') r = await rpc('admin_review_topup', { p_id: tx.id, p_approve: false, p_note: note });
    else if (kind === 'deliver') r = await rpc('admin_set_purchase_status', { p_id: tx.id, p_status: 'ok', p_note: null });
    else r = await rpc('admin_set_purchase_status', { p_id: tx.id, p_status: 'rejected', p_note: note });
    S.busy.delete(tx.id);

    if (!r.ok) {
      ui.toast(ERR[r.reason] || ERR.error, 'err');
      if (r.reason === 'forbidden') return lost();
      paintQueue();
      if (r.reason === 'already_reviewed' || r.reason === 'not_found') refreshAll(true);
      return false;
    }
    ui.toast(OK_MSG[kind](tx), 'ok');
    /* se refleja al instante y luego se confirma con el servidor */
    S.queue = S.queue.filter((t) => t.id !== tx.id);
    const i = S.mv.list.findIndex((t) => t.id === tx.id);
    if (i >= 0 && r.data) S.mv.list[i] = Object.assign(mapRow(r.data), { who: S.mv.list[i].who });
    paintQueue();
    paintTabs();
    paintMoves();
    refreshAll(true);
    return true;
  }

  let loading = false;
  let again = 0; // 0 = nada · 1 = repetir lectura · 2 = repetir y recargar la pestaña abierta
  async function refreshAll(manual) {
    if (S.dead) return;
    if (loading) {
      again = Math.max(again, manual === true ? 2 : 1); // se pidió otra lectura mientras había una en curso: se repite al terminar
      return;
    }
    loading = true;
    setSync('busy');
    const prev = new Set(S.queue.map((t) => t.id));
    const [a, b] = await Promise.all([loadStats(), loadQueue()]);
    loading = false;
    if (a.reason === 'forbidden') return lost();
    if (!a.ok && !b.ok) {
      S.err = true;
      setSync('err');
      paintQueue();
    } else {
      S.err = false;
      S.last = Date.now();
      setSync('ok');
      if (b.ok && S.loaded) {
        const fresh = S.queue.filter((t) => !prev.has(t.id)).length;
        if (fresh) ui.toast(fresh === 1 ? 'Llegó 1 solicitud nueva por atender' : `Llegaron ${fresh} solicitudes nuevas por atender`, 'info');
      }
      if (b.ok) S.loaded = true;
      paintStats();
      paintQueue();
      paintTabs();
      badge();
    }
    if (manual === true) {
      if (S.tab === 'movimientos') loadMoves(true);
      else if (S.tab === 'clientes') loadClients(true);
      else if (S.tab === 'precios') loadPrices();
    }
    if (again) {
      const repeat = again;
      again = 0;
      refreshAll(repeat === 2);
    }
  }

  /* Título de la pestaña y contador del menú: cuántas solicitudes esperan */
  function badge() {
    const s = S.stats;
    const n = s ? (Number(s.pending_topups) || 0) + (Number(s.pending_purchases) || 0) : S.queue.length;
    document.title = `${n ? `(${n}) ` : ''}Panel del equipo | ${BRAND}`;
    if (V.team && V.team.setPending) V.team.setPending(n);
  }

  function setTab(k, quiet) {
    if (!TABS.some((t) => t[0] === k)) k = 'atender';
    S.tab = k;
    $$('.adm-pane').forEach((p) => (p.hidden = p.id !== 'pane-' + k));
    paintTabs();
    if (!quiet) history.replaceState(null, '', '#' + k);
    if (k === 'movimientos' && !S.mv.init) loadMoves(true);
    if (k === 'clientes' && !S.cu.init) loadClients(true);
    if (k === 'precios' && !S.pr.init) loadPrices();
  }

  /* ------------------------------------------------------------------- acceso */
  function gate(icon, title, text, actions) {
    root.innerHTML = `<div class="adm-gate"><span class="material-icons-round">${icon}</span><h2>${title}</h2><p>${text}</p><div class="row">${
      actions || '<a class="btn btn-primary" href="index.html">Volver al inicio</a>'
    }</div></div>`;
  }
  function lost() {
    S.dead = true;
    document.title = `Panel del equipo | ${BRAND}`;
    gate('lock', 'Acceso solo para el equipo', 'Tu cuenta ya no tiene permiso para usar el panel. Si crees que es un error, vuelve a iniciar sesión o pide que te agreguen de nuevo.');
    if (V.team && V.team.refresh) V.team.refresh(true);
  }

  async function start() {
    root.innerHTML = '<div class="adm-loading"><span class="spinner"></span><span>Verificando tu acceso…</span></div>';
    if (!V.live) {
      return gate('cloud_off', 'El panel necesita la tienda conectada', 'Este panel lee y aprueba movimientos reales. Conecta Supabase en js/config.js para usarlo.');
    }
    try {
      await V.boot;
    } catch (e) {}
    if (!auth.user()) return; // layout.js lleva a iniciar sesión
    const r = await rpc('is_admin');
    if (!r.ok) {
      return gate(
        'wifi_off',
        'No pudimos verificar tu acceso',
        ERR[r.reason] || ERR.error,
        '<button class="btn btn-primary" type="button" data-act="retry"><span class="material-icons-round">refresh</span>Reintentar</button><a class="btn btn-ghost" href="index.html">Volver al inicio</a>'
      );
    }
    if (r.data !== true) {
      if (V.team && V.team.refresh) V.team.refresh(true);
      return gate(
        'lock',
        'Acceso solo para el equipo',
        'Esta sección es para quienes atienden la tienda. Si eres parte del equipo de ' + esc(BRAND) + ', pide que agreguen tu cuenta como administrador.'
      );
    }
    S.dead = false;
    if (V.team && V.team.refresh) V.team.refresh(true); // el menú muestra el acceso al panel y el contador
    shell();
    paintStats();
    paintQueue(true);
    setTab((location.hash || '').slice(1), true);
    refreshAll();
  }

  /* -------------------------------------------------------------------- eventos */
  root.addEventListener('click', (e) => {
    const cp = e.target.closest('[data-copy]');
    if (cp) {
      ui.copy(cp.dataset.copy, 'Copiado');
      return;
    }
    const tab = e.target.closest('[data-tab]');
    if (tab) {
      e.preventDefault();
      setTab(tab.dataset.tab);
      return;
    }
    const qf = e.target.closest('[data-qf]');
    if (qf) {
      S.qf = qf.dataset.qf;
      paintQueue(true);
      return;
    }
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    const id = b.dataset.id;
    if (act === 'refresh') refreshAll(true);
    else if (act === 'retry') start();
    else if (act === 'retry-pr') loadPrices();
    else if (act === 'save-price') savePrice(id);
    else if (act === 'more-mv') {
      S.mv.page++;
      loadMoves(false);
    } else if (act === 'more-cu') {
      S.cu.page++;
      loadClients(false);
    } else if (act === 'clear-ctx') {
      S.mv.uid = '';
      S.mv.uname = '';
      loadMoves(true);
    } else if (act === 'client') {
      const c = S.cu.list.find((x) => x.id === id);
      if (c) openClient(c);
    } else {
      const tx = findTx(id);
      if (!tx) return;
      if (act === 'open') openTx(tx);
      else if (act === 'deliver') confirmDeliver(tx);
      else if (act === 'reject') askReject(tx);
    }
  });

  /* Precios: al escribir se valida al momento; con Enter se guarda */
  const prEdit = (e) => {
    const el = e.target.closest && e.target.closest('.pr-row');
    if (el && e.target.matches('[data-f]')) prSync(el);
  };
  root.addEventListener('input', prEdit);
  root.addEventListener('change', prEdit);
  root.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !e.target.matches || !e.target.matches('.pr-row input[type="text"]')) return;
    e.preventDefault();
    savePrice(e.target.closest('.pr-row').dataset.id);
  });

  window.addEventListener('hashchange', () => {
    if (!S.dead && $('#adm-tabs')) setTab((location.hash || '').slice(1), true);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && !S.dead && $('#adm-tabs') && Date.now() - S.last > 10000) refreshAll();
  });
  /* Cada 10 s: avanzan los tiempos de espera y, si ya pasaron 20 s, se vuelve a leer del servidor */
  setInterval(() => {
    if (S.dead || document.visibilityState !== 'visible' || !$('#adm-tabs')) return;
    tickWaits();
    if (Date.now() - S.last >= POLL) refreshAll();
    else if (!S.err && S.last) setSync('ok');
  }, 10000);

  start();
})();
