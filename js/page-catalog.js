/* ==========================================================================
   VODKA STORE · page-catalog.js
   Flujo de compra de Diamantes / Fragmentos / Cajas / Tarjetas y pase:
   ID de jugador → producto → resumen → confirmación → comprobante.

   Funciona igual en demostración (core.js) y con Supabase (backend.js): solo
   cambian V.api.validatePlayerId, V.checkCoupon y V.wallet.purchase. En vivo el
   precio, el cupón y el saldo los calcula el servidor; aquí solo se muestran.
   ========================================================================== */
(function () {
  'use strict';
  const V = window.VODKA;
  const DATA = V.data;
  const { $, $$, esc, num, money, round2, clamp, sleep, ui, auth, wallet, store } = V;

  const key = document.body.dataset.page; // diamonds | fragments | boxes | cards
  const cat = DATA.catalog[key];
  if (!cat) return;
  /* Diamantes y tarjetas/pase son paquetes de precio fijo; fragmentos y cajas, cantidad libre */
  const LIST = key === 'diamonds' ? DATA.diamonds : key === 'cards' ? DATA.cards : null;
  const free = !LIST;
  const conf = free ? DATA[key] : null;
  const PICK = key === 'cards' ? 'una tarjeta o el pase' : 'un paquete';
  const params = new URLSearchParams(location.search);
  const pen = (n) => money(n, 'PEN'); // lo que realmente se cobra siempre es en soles

  /* ------------------------------------------------------------------ estado */
  const S = { acct: null, pack: null, qty: free ? conf.def : 0, coupon: null, busy: false, req: null, reqKey: null };

  const snap = (q) => clamp(Math.round(q / conf.step) * conf.step, conf.min, conf.max);
  const validQty = (q) => q >= conf.min && q <= conf.max && q % conf.step === 0;
  /* Huella de los límites con los que se dibujó el control de cantidad: si el equipo los cambia, se vuelve a dibujar */
  const limits = () => [conf.min, conf.max, conf.step, conf.chips.join(',')].join('|');
  let built = '';

  function product() {
    if (!free) {
      const p = S.pack;
      if (!p) return null;
      /* Tarjetas y pase: una sola unidad con nombre propio, sin bono */
      if (p.name) return { label: p.name, qty: 1, price: p.price, old: p.old || 0, bonus: 0, detail: p.tag, valid: true };
      const tot = V.shop.total(p);
      return { label: `${num(tot)} ${cat.unit}`, qty: tot, price: p.price, old: p.old || 0, bonus: p.bonus, valid: true };
    }
    const q = S.qty;
    if (!q) return null;
    /* con promo vigente, lo tachado es lo que costaría al precio normal */
    return { label: `${num(q)} ${cat.unit}`, qty: q, price: round2(q * conf.unit), old: conf.promo ? round2(q * conf.regular) : 0, bonus: 0, valid: validQty(q) };
  }
  function totals() {
    const p = product();
    if (!p || !p.valid) return null;
    /* Mismo orden que el servidor: primero el descuento de revendedor (si la cuenta lo tiene) y luego el cupón sobre lo que queda */
    const rp = V.account.resellerPct();
    const sub = rp ? round2((p.price * (100 - rp)) / 100) : p.price;
    const disc = S.coupon ? round2((sub * S.coupon.pct) / 100) : 0;
    return { p, rp, rdisc: round2(p.price - sub), sub, disc, total: round2(sub - disc), save: p.old ? round2(p.old - p.price) : 0 };
  }
  /* ¿Se puede comprar ahora? Mantenimiento o cuenta suspendida (null = sí). El servidor lo vuelve a comprobar al cobrar. */
  function gate() {
    if (V.account.blocked()) return { icon: 'block', title: 'Tu cuenta está suspendida', text: 'Por ahora no puedes comprar. Escríbenos y lo revisamos.' };
    const p = V.site.paused(key);
    if (p && !p.bypass) return { icon: 'construction', title: p.all ? 'Tienda en mantenimiento' : 'Categoría en pausa', text: V.site.pauseNote(key) };
    return null;
  }
  /* Dirección a la que volver después de iniciar sesión o recargar (conserva la selección) */
  function nextUrl() {
    const q = free ? (validQty(S.qty) ? `?qty=${S.qty}` : '') : S.pack ? `?pack=${S.pack.id}` : '';
    return cat.page + q;
  }

  /* --------------------------------------------------------- paso 1 · tu ID */
  function renderAcct() {
    const a = S.acct;
    $('#id-form').classList.toggle('hidden', !!a);
    $('#id-msg').textContent = '';
    $('#acct').classList.toggle('show', !!a);
    if (a) {
      /* Sin verificación automática no hay nick: se muestra solo el ID confirmado */
      $('.acct-av', $('#acct')).innerHTML = `<span class="ini">${esc((a.nick || '#').charAt(0).toUpperCase())}</span>`;
      $('#acct h3 .material-icons-round').textContent = a.nick ? 'verified' : 'check_circle';
      $('#acct-nick').textContent = a.nick || 'ID confirmado';
      $('#acct-meta').innerHTML =
        `<span><span class="material-icons-round">badge</span>ID <b>${esc(a.id)}</b></span>` +
        (a.level ? `<span><span class="material-icons-round">military_tech</span>Nivel ${esc(a.level)}</span>` : '') +
        (a.region ? `<span><span class="material-icons-round">public</span>${esc(a.region)}</span>` : '');
    }
    const step = $('#step-prod');
    step.classList.toggle('locked', !a);
    $('.step-body', step).inert = !a;
  }

  /* Con Supabase todavía no se consulta el nick real (falta el proveedor), así que el botón dice "Confirmar" */
  const ID_BTN = `<span class="material-icons-round">${V.live ? 'check' : 'search'}</span>${V.live ? 'Confirmar ID' : 'Verificar ID'}`;
  async function verifyId(e) {
    e.preventDefault();
    if (S.busy) return;
    const input = $('#ff-id');
    const btn = $('#id-btn');
    const msg = $('#id-msg');
    const raw = input.value.replace(/\D/g, '');
    msg.className = 'field-msg';
    input.classList.remove('invalid');
    if (raw.length < 7) {
      msg.textContent = 'Escribe tu ID de jugador (entre 7 y 12 dígitos).';
      msg.classList.add('err');
      input.classList.add('invalid');
      input.focus();
      return;
    }
    S.busy = true;
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span>Verificando…';
    let r;
    try {
      r = await V.api.validatePlayerId(raw);
    } catch (err) {
      r = { ok: false, error: 'No pudimos verificar tu ID. Intenta de nuevo en unos segundos.' };
    }
    S.busy = false;
    btn.disabled = false;
    btn.innerHTML = ID_BTN;
    if (!r.ok) {
      msg.textContent = r.error;
      msg.classList.add('err');
      input.classList.add('invalid');
      input.focus();
      return;
    }
    S.acct = { id: r.id, nick: r.nick, level: r.level, region: r.region };
    V.ff.set(S.acct);
    renderAcct();
    render();
    ui.toast(r.nick ? 'ID verificado: ' + r.nick : 'ID confirmado', 'ok');
    const top = $('#step-prod').getBoundingClientRect().top;
    if (top > innerHeight * 0.55 || top < 0) setTimeout(() => $('#step-prod').scrollIntoView({ behavior: 'smooth', block: 'start' }), 120);
  }

  /* -------------------------------------------------- paso 2 · el producto */
  function buildPacks() {
    $('#prod-body').innerHTML = `<div class="packs${key === 'cards' ? ' cards' : ''}" id="packs" role="group" aria-label="${esc(cat.packsLabel || 'Paquetes')}">${LIST.map((p) => V.shop.packHTML(p)).join('')}</div>`;
    markPacks();
  }
  function markPacks() {
    $$('#packs .pack').forEach((b) => {
      const on = !!S.pack && b.dataset.id === S.pack.id;
      b.classList.toggle('sel', on);
      b.setAttribute('aria-pressed', String(on));
    });
  }
  function select(p) {
    S.pack = p || null;
    markPacks();
    render();
  }

  function buildQty() {
    const icon = cat.icon;
    $('#prod-body').innerHTML = `
      <div class="qty">
        <div class="qty-row">
          <button class="qty-step" type="button" data-q="-1" aria-label="Quitar ${conf.step}"><span class="material-icons-round">remove</span></button>
          <input class="qty-input" id="qty" type="text" inputmode="numeric" autocomplete="off" maxlength="5" aria-label="Cantidad de ${esc(cat.unit.toLowerCase())}">
          <button class="qty-step" type="button" data-q="1" aria-label="Agregar ${conf.step}"><span class="material-icons-round">add</span></button>
        </div>
        <div class="qty-preview" id="qty-prev" aria-hidden="true"></div>
        <input type="range" id="qty-range" min="${conf.min}" max="${conf.max}" step="${conf.step}" aria-label="Ajustar cantidad">
        <div class="chips-row" role="group" aria-label="Cantidades rápidas">
          ${conf.chips.map((c) => `<button class="qchip" type="button" data-chip="${c}" aria-pressed="false">${num(c)}</button>`).join('')}
        </div>
        <div class="qty-meta">
          <span class="chip"><span class="material-icons-round">${icon}</span><span id="qty-unit"></span> c/u</span>
          <span class="chip">Mín. ${num(conf.min)}</span>
          <span class="chip">Máx. ${num(conf.max)}</span>
          <span class="chip">De ${conf.step} en ${conf.step}</span>
        </div>
        <p class="field-msg center" id="qty-msg" role="status" aria-live="polite"></p>
      </div>`;

    const inp = $('#qty');
    const rng = $('#qty-range');
    inp.addEventListener('input', () => {
      const d = inp.value.replace(/\D/g, '').slice(0, 5);
      let q = d ? parseInt(d, 10) : 0;
      if (q > conf.max) q = conf.max;
      inp.value = q ? String(q) : '';
      S.qty = q;
      syncQty('input');
      render();
    });
    inp.addEventListener('change', () => {
      S.qty = snap(S.qty || conf.min);
      syncQty();
      render();
    });
    rng.addEventListener('input', () => {
      S.qty = +rng.value;
      syncQty();
      render();
    });
    built = limits();
  }
  /* Los clics del paso 2 se atienden en el contenedor (una sola vez): el contenido se vuelve a dibujar si cambian los precios */
  $('#prod-body').addEventListener('click', (e) => {
    if (!free) {
      const b = e.target.closest('.pack');
      if (b) select(LIST.find((p) => p.id === b.dataset.id));
      return;
    }
    const st = e.target.closest('[data-q]');
    const ch = e.target.closest('[data-chip]');
    if (st) S.qty = snap((S.qty || 0) + +st.dataset.q * conf.step);
    else if (ch) S.qty = +ch.dataset.chip;
    else return;
    syncQty();
    render();
  });
  function syncQty(from) {
    const q = S.qty;
    const inp = $('#qty');
    const rng = $('#qty-range');
    if (from !== 'input') inp.value = q ? String(q) : '';
    const c = clamp(q, conf.min, conf.max);
    rng.value = c;
    rng.style.setProperty('--fill', ((c - conf.min) / (conf.max - conf.min)) * 100 + '%');
    $$('.qchip').forEach((b) => {
      const on = +b.dataset.chip === q;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    });
    $('#qty-unit').innerHTML = conf.promo ? `<s class="tiny">${money(conf.regular)}</s> ${money(conf.unit)}` : money(conf.unit);
    const msg = $('#qty-msg');
    if (q && !validQty(q)) {
      msg.textContent = `Mínimo ${num(conf.min)} y máximo ${num(conf.max)}, de ${conf.step} en ${conf.step}.`;
      msg.className = 'field-msg center err';
    } else {
      msg.textContent = '';
      msg.className = 'field-msg center';
    }
    /* Vista previa: va sumando o quitando piezas sin repintar todo */
    const prev = $('#qty-prev');
    const want = q ? clamp(Math.ceil((q / conf.max) * 14), 1, 14) : 0;
    /* Cada pieza es la imagen del producto (si la categoría la tiene); si no, el dibujo SVG de siempre */
    const make = cat.art
      ? () => `<img class="qp${key === 'boxes' ? ' box' : ''}" src="${esc(cat.art)}" alt="" width="${key === 'boxes' ? 70 : 54}" height="${key === 'boxes' ? 48 : 54}" decoding="async">`
      : key === 'boxes'
        ? V.box
        : V.shard;
    while (prev.children.length > want) prev.lastElementChild.remove();
    while (prev.children.length < want) prev.insertAdjacentHTML('beforeend', make());
  }

  /* ---------------------------------------------------------------- resumen */
  function renderSummary() {
    const t = totals();
    const p = product();
    const line = (k, v, cls) => `<div class="sum-line"><span>${k}</span><b${cls ? ` class="${cls}"` : ''}>${v}</b></div>`;
    let html = line('Producto', p ? esc(p.label) : '<span class="muted">—</span>');
    if (p && p.bonus) html += line('Bono incluido', `+${num(p.bonus)} extra`);
    if (p && p.detail) html += line('Incluye', esc(p.detail));
    html += line(
      'Cuenta',
      S.acct
        ? S.acct.nick
          ? `${esc(S.acct.nick)}<br><span class="tiny">ID ${esc(S.acct.id)}</span>`
          : `ID ${esc(S.acct.id)}`
        : `<span class="muted">${V.live ? 'Sin confirmar' : 'Sin verificar'}</span>`
    );
    if (t) {
      html += line('Precio', (t.p.old ? `<s class="tiny">${money(t.p.old)}</s> ` : '') + money(t.p.price));
      if (t.save) html += line('Ahorras', money(t.save), 'disc');
      if (t.rdisc) html += line(`Revendedor −${t.rp} %`, '−' + money(t.rdisc), 'disc');
      if (t.disc) html += line(`Cupón ${esc(S.coupon.code)}`, '−' + money(t.disc), 'disc');
    }
    $('#sum-lines').innerHTML = html;
    $('#sum-total').textContent = money(t ? t.total : 0);
    const note = $('#sum-note');
    const foreign = V.currency.code() !== 'PEN';
    note.classList.toggle('hidden', !(foreign && t));
    if (foreign && t) note.textContent = 'Se cobra en soles: ' + pen(t.total);
  }

  function renderBuy() {
    const t = totals();
    let hint = '';
    const g = gate();
    if (g) hint = g.text;
    else if (!S.acct) hint = V.live ? 'Confirma tu ID de jugador para continuar.' : 'Verifica tu ID de jugador para continuar.';
    else if (!product()) hint = free ? 'Indica la cantidad que quieres.' : `Elige ${PICK} para continuar.`;
    else if (!t) hint = `Cantidad no válida: mínimo ${num(conf.min)}, de ${conf.step} en ${conf.step}.`;
    const h = $('#buy-hint');
    h.textContent = hint;
    h.className = 'field-msg center' + (hint ? ' warn' : '');

    const bar = $('#buybar');
    bar.classList.toggle('show', !!t);
    bar.inert = !t;
    document.body.classList.toggle('has-buybar', !!t);
    $('#bb-label').textContent = t ? t.p.label : 'Total';
    $('#bb-total').textContent = money(t ? t.total : 0);
  }

  function renderBal() {
    const u = auth.user();
    const next = encodeURIComponent(nextUrl());
    $('#bal-card').innerHTML = u
      ? `<span class="ico"><span class="material-icons-round">account_balance_wallet</span></span>
         <div><small>Tu saldo</small><b class="amt num">${money(wallet.balance())}</b></div>
         <a class="btn btn-ice btn-sm" href="recargar.html?next=${next}">Recargar</a>`
      : `<span class="ico"><span class="material-icons-round">lock</span></span>
         <div><small>Pagas con tu saldo</small><b style="font-size:1rem">Inicia sesión</b></div>
         <a class="btn btn-ice btn-sm" href="login.html?next=${next}">Entrar</a>`;
  }

  function renderCoupon(text, type) {
    const on = !!S.coupon;
    $('#coupon').readOnly = on;
    $('#coupon-btn').textContent = on ? 'Quitar' : 'Aplicar';
    const m = $('#coupon-msg');
    if (text !== undefined) {
      m.textContent = text;
      m.className = 'field-msg' + (type ? ' ' + type : '');
    }
  }
  const COUPON_ERR = {
    invalid: 'Ese cupón no es válido, ya venció o ya lo usaste.',
    empty: 'Escribe tu cupón.',
    session: 'Inicia sesión para usar tu cupón.',
    network: 'No pudimos revisar el cupón. Revisa tu conexión e intenta de nuevo.',
    error: 'No pudimos revisar el cupón. Intenta de nuevo en unos segundos.',
  };
  function dropCoupon(text, type) {
    S.coupon = null;
    $('#coupon').value = '';
    renderCoupon(text || '', type || '');
  }
  async function applyCoupon() {
    if (S.busy) return;
    if (S.coupon) {
      dropCoupon();
      return render();
    }
    const code = $('#coupon').value.trim();
    if (!code) return renderCoupon(COUPON_ERR.empty, 'err');
    const btn = $('#coupon-btn');
    btn.disabled = true;
    renderCoupon('Revisando cupón…', '');
    let c;
    try {
      const t = totals();
      c = await V.checkCoupon(code, t ? t.sub : 0); // en vivo lo valida el servidor
    } catch (e) {
      c = { ok: false, reason: 'error' };
    }
    btn.disabled = false;
    if (!c.ok) return renderCoupon(c.reason === 'min_total' ? `Este cupón aplica en compras desde ${pen(c.min)}.` : COUPON_ERR[c.reason] || COUPON_ERR.error, 'err');
    S.coupon = { code: c.code, pct: c.pct, label: c.label };
    $('#coupon').value = c.code;
    renderCoupon(`Cupón aplicado: ${c.label}.`, 'ok');
    render();
  }

  function render() {
    renderSummary();
    renderBuy();
    renderBal();
  }

  /* El equipo puede cambiar precios y límites desde el panel: la pantalla se vuelve a dibujar con lo vigente */
  function repaint() {
    if (free) {
      if (limits() !== built) {
        buildQty(); // otros mínimos o máximos: se rehace el control de cantidad
        if (S.qty) S.qty = snap(S.qty);
      }
      syncQty();
    } else {
      if (S.pack && !LIST.includes(S.pack)) S.pack = null; // ya no está disponible
      buildPacks();
    }
    render();
  }

  /* ----------------------------------------------------------------- comprar */
  function focusId() {
    $('#step-id').scrollIntoView({ behavior: 'smooth', block: 'start' });
    setTimeout(() => {
      const i = $('#ff-id');
      if (i && !i.closest('.hidden')) i.focus({ preventScroll: true });
    }, 350);
  }
  function setBusy(on) {
    S.busy = on;
    const b = $('#buy');
    b.disabled = on;
    b.innerHTML = on ? '<span class="spinner"></span>Procesando…' : '<span class="material-icons-round">shopping_bag</span>Comprar ahora';
    $('#bb-buy').disabled = on;
  }
  const row = (k, v, cls) => `<div${cls ? ` class="${cls}"` : ''}><span class="k">${k}</span><span class="v">${v}</span></div>`;

  function askLogin() {
    const next = encodeURIComponent(nextUrl());
    ui.dialog({
      icon: 'lock',
      title: 'Inicia sesión para pagar',
      sub: 'Pagas con tu saldo y cada compra queda guardada en tu historial. Guardamos tu selección para cuando vuelvas.',
      actions: [
        { label: 'Crear cuenta', kind: 'ghost', icon: 'person_add', href: `register.html?next=${next}` },
        { label: 'Iniciar sesión', kind: 'primary', icon: 'login', href: `login.html?next=${next}` },
      ],
    });
  }
  function needBalance(t, missing) {
    const topup = Math.max(Math.ceil(missing), V.config.topup.min);
    return ui.dialog({
      icon: 'account_balance_wallet',
      tone: 'warn',
      title: 'Saldo insuficiente',
      sub: `Te faltan ${pen(missing)} para completar esta compra. Recarga y vuelve a tu pedido: lo dejamos tal cual.`,
      html: `<div class="kv">${row('Total del pedido', pen(t.total))}${row('Tu saldo', pen(wallet.balance()))}${row('Te faltan', pen(missing), 'total')}</div>`,
      actions: [
        { label: 'Cancelar', kind: 'ghost', value: false },
        { label: 'Recargar ' + pen(topup), kind: 'ice', icon: 'add_card', href: `recargar.html?monto=${topup}&next=${encodeURIComponent(nextUrl())}` },
      ],
    });
  }
  function confirmOrder(t) {
    const bal = wallet.balance();
    const rows =
      row('Producto', esc(t.p.label)) +
      row('ID de jugador', esc(S.acct.id)) +
      (S.acct.nick ? row('Nick', esc(S.acct.nick)) : '') +
      (t.rdisc ? row(`Descuento de revendedor (${t.rp} %)`, '−' + pen(t.rdisc)) : '') +
      (t.disc ? row('Cupón ' + esc(S.coupon.code), '−' + pen(t.disc)) : '') +
      row('Total a pagar', pen(t.total), 'total') +
      row('Saldo después', pen(bal - t.total));
    return ui.dialog({
      icon: 'shopping_bag',
      title: 'Confirma tu compra',
      sub: S.acct.nick
        ? 'Revisa los datos: la entrega se hace al ID indicado y no se puede revertir.'
        : 'Revisa tu ID con mucho cuidado: la entrega se hace a ese ID y no se puede revertir.',
      html: `<div class="kv">${rows}</div>
        <label class="check" style="margin-top:1rem"><input type="checkbox" id="ok-id"><span>${S.acct.nick ? 'Verifiqué que mi ID y mi nick son correctos.' : 'Verifiqué que mi ID de jugador es correcto.'}</span></label>`,
      actions: [
        { label: 'Cancelar', kind: 'ghost', value: false },
        { label: 'Pagar ' + pen(t.total), kind: 'primary', icon: 'lock', value: true, disabled: true },
      ],
      onOpen(w) {
        const c = $('#ok-id', w);
        const pay = $('[data-i="1"]', w);
        c.addEventListener('change', () => (pay.disabled = !c.checked));
      },
    });
  }

  const BUY_ERR = {
    player_id: 'Revisa tu ID de jugador: debe tener entre 7 y 12 dígitos.',
    item: 'Ese producto ya no está disponible. Recarga la página e intenta de nuevo.',
    qty: 'La cantidad no es válida. Revísala e intenta de nuevo.',
    wallet: 'No encontramos tu billetera. Cierra sesión, vuelve a entrar e intenta de nuevo.',
    blocked: 'Tu cuenta está suspendida: por ahora no puedes comprar. Escríbenos y lo revisamos.',
    maintenance: (r) => 'La tienda está en pausa por ahora.' + (r && r.msg ? ' ' + r.msg : ' Vuelve en un rato.'),
    network: 'Se cortó la conexión. Revisa tu internet y vuelve a intentarlo: si el pago ya se hizo, no se cobra dos veces.',
    error: 'No pudimos completar la compra. Intenta de nuevo en unos segundos.',
  };
  function buyFailed(res, t) {
    if (res.reason === 'balance') return needBalance(t, res.missing);
    if (res.reason === 'session') return askLogin();
    if (res.reason === 'coupon') {
      dropCoupon('Ese cupón ya no aplica a este pedido.', 'err');
      render();
      return ui.toast('El cupón ya no aplica. Revisa el total y vuelve a intentar.', 'err');
    }
    if (res.reason === 'maintenance' || res.reason === 'blocked') {
      V.site.refresh(); // por si el equipo ya cambió algo
      wallet.refresh();
    }
    const msg = BUY_ERR[res.reason] || BUY_ERR.error;
    ui.toast(typeof msg === 'function' ? msg(res) : msg, 'err');
  }

  async function buy() {
    if (S.busy) return;
    const g = gate();
    if (g) return ui.dialog({ icon: g.icon, tone: 'warn', title: g.title, sub: esc(g.text), actions: [{ label: 'Entendido', kind: 'primary', value: true }] });
    if (!S.acct) {
      ui.toast(V.live ? 'Primero confirma tu ID de jugador.' : 'Primero verifica tu ID de jugador.', 'err');
      return focusId();
    }
    let t = totals();
    if (!t) {
      ui.toast(free ? 'Indica una cantidad válida.' : `Elige ${PICK}.`, 'err');
      return $('#step-prod').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    if (!auth.user()) return askLogin();
    /* Los precios los puede cambiar el equipo en cualquier momento: justo antes de pedir la confirmación se leen de nuevo */
    if (V.catalog) {
      setBusy(true);
      await V.catalog.refresh(); // si algo cambió, la pantalla ya se redibujó (vodka:catalog)
      setBusy(false);
      const now = totals();
      if (!now) return ui.toast(free ? 'Revisa la cantidad: los límites cambiaron.' : 'Ese producto ya no está disponible. Elige otro.', 'err');
      if (now.total !== t.total) return ui.toast(`El precio se actualizó: ahora el total es ${pen(now.total)}. Revísalo y vuelve a comprar.`, 'ok');
      t = now;
    }
    const missing = round2(t.total - wallet.balance());
    if (missing > 0) return needBalance(t, missing);
    if (!(await confirmOrder(t))) return;

    setBusy(true);
    if (!V.live) await sleep(900); // demostración: simula el tiempo del pago
    /* Mismo pedido = mismo identificador: si se corta la conexión y se reintenta, el servidor no cobra dos veces */
    const orderKey = [key, free ? key : S.pack.id, t.p.qty, S.acct.id, S.coupon ? S.coupon.code : ''].join('|');
    if (S.reqKey !== orderKey) {
      S.reqKey = orderKey;
      S.req = V.newId();
    }
    let res;
    try {
      res = await wallet.purchase({
        product: key,
        itemId: free ? key : S.pack.id,
        label: t.p.label,
        qty: t.p.qty,
        total: t.total,
        playerId: S.acct.id,
        nick: S.acct.nick,
        coupon: S.coupon ? S.coupon.code : '',
        reqId: S.req,
      });
    } catch (e) {
      res = { ok: false, reason: 'error' };
    }
    setBusy(false);
    if (!res.ok) return buyFailed(res, t);
    S.reqKey = S.req = null;
    if (res.tx.status === 'pending') {
      /* El pago ya se descontó; el equipo entrega el pedido y cambia el estado a "Completada" */
      await ui.voucher(res.tx, {
        title: '¡Pedido recibido!',
        sub: 'Tu saldo ya se descontó y tu pedido está en proceso. Cuando lo entreguemos a tu cuenta verás «Completada» en tu historial.',
      });
    } else {
      await ui.voucher(res.tx);
    }
    /* Compra lista: se limpia la selección y se conserva el ID */
    dropCoupon();
    if (free) {
      S.qty = conf.def;
      syncQty();
    } else {
      select(null);
    }
    history.replaceState(null, '', cat.page);
    render();
  }

  /* -------------------------------------------------------------------- init */
  $('#cat-faq').innerHTML = DATA.faq
    .slice(0, 4)
    .map((f) => `<details><summary>${esc(f.q)}<span class="material-icons-round">expand_more</span></summary><div class="answer">${esc(f.a)}</div></details>`)
    .join('');
  $('#more-cats').innerHTML =
    Object.values(DATA.catalog)
      .filter((c) => c.key !== key)
      .map((c) => `<a class="mini-cat" href="${c.page}">${c.art ? `<span class="ico art"><img src="${esc(c.art)}" alt="" width="56" height="56" loading="lazy" decoding="async"></span>` : `<span class="ico"><span class="material-icons-round">${c.icon}</span></span>`}<span><b>${esc(c.title)}</b><small>${esc(c.tagline)}</small></span><span class="material-icons-round">chevron_right</span></a>`)
      .join('') +
    `<a class="mini-cat" href="soporte.html"><span class="ico"><span class="material-icons-round">support_agent</span></span><span><b>¿Dudas?</b><small>Escríbenos y te ayudamos al toque</small></span><span class="material-icons-round">chevron_right</span></a>`;

  if (free) buildQty();
  else buildPacks();

  /* ID guardado (con Supabase llega con el perfil y puede no tener nick: aún no hay verificación automática) */
  const saved = V.ff.get();
  if (saved && saved.id && (saved.nick || V.live)) {
    S.acct = saved;
    $('#ff-id').value = saved.id;
  }
  if (free) {
    const q = parseInt(params.get('qty'), 10);
    if (validQty(q)) S.qty = q;
    syncQty();
  } else {
    const p = LIST.find((x) => x.id === params.get('pack'));
    if (p) select(p);
  }

  $('#ff-id').addEventListener('input', (e) => {
    e.target.value = e.target.value.replace(/\D/g, '').slice(0, 12);
    e.target.classList.remove('invalid');
    $('#id-msg').textContent = '';
  });
  $('#id-form').addEventListener('submit', verifyId);
  $('#change-id').addEventListener('click', () => {
    S.acct = null;
    V.ff.clear();
    renderAcct();
    render();
    const i = $('#ff-id');
    i.focus();
    i.select();
  });
  $('#buy').addEventListener('click', buy);
  $('#bb-buy').addEventListener('click', buy);
  $('#coupon-btn').addEventListener('click', applyCoupon);
  $('#coupon').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      applyCoupon();
    }
  });

  $('#id-btn').innerHTML = ID_BTN;
  renderAcct();
  renderCoupon('', '');
  render();
  V.renderMoney();
  ui.reveal();

  document.addEventListener('vodka:currency', () => {
    if (free) syncQty();
    render();
  });
  document.addEventListener('vodka:auth', () => {
    /* Con Supabase el ID guardado es de la cuenta: si la sesión se cierra (aquí u otra pestaña), la pantalla lo olvida */
    if (V.live && !auth.user() && S.acct) {
      S.acct = null;
      $('#ff-id').value = '';
      renderAcct();
    }
    render();
  });
  document.addEventListener('vodka:wallet', renderBal);
  document.addEventListener('vodka:catalog', repaint);
  document.addEventListener('vodka:site', render); // mantenimiento o datos del negocio cambiados desde el panel
})();
