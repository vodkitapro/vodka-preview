/* ==========================================================================
   VODKA STORE · page-account.js
   Páginas privadas de la cuenta: Mi panel (perfil), Recargar saldo e Historial.

   Hoy leen y escriben la billetera de DEMOSTRACIÓN (core.js). En la fase Supabase
   se cambian V.wallet / V.auth por las tablas y RPC reales; esta capa de pantallas
   no necesita reescribirse.
   ========================================================================== */
(function () {
  'use strict';
  const V = window.VODKA;
  const CFG = V.config;
  const { $, $$, esc, num, money, round2, clamp, sleep, ui, auth, wallet, store } = V;

  const page = document.body.dataset.page; // perfil | recargar | historial
  if (!auth.user()) return; // layout.js ya redirige a login

  const pen = (n) => money(n, 'PEN'); // montos que se cobran / acreditan: siempre en soles
  const norm = (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const sum = (arr) => round2(arr.reduce((a, b) => a + b, 0));

  /* ------------------------------------------------------------------ común */
  const TABS = [
    ['perfil.html', 'person', 'Mi panel', 'perfil'],
    ['recargar.html', 'add_card', 'Recargar saldo', 'recargar'],
    ['historial.html', 'receipt_long', 'Historial', 'historial'],
  ];
  $('#acc-tabs').innerHTML = `<nav class="pills" aria-label="Mi cuenta">${TABS.map(
    ([h, i, l, k]) => `<a href="${h}" class="${k === page ? 'active' : ''}" ${k === page ? 'aria-current="page"' : ''}><span class="material-icons-round">${i}</span>${l}</a>`
  ).join('')}</nav>`;
  /* en pantallas muy angostas la pestaña activa siempre queda a la vista */
  const accPills = $('#acc-tabs .pills');
  const accOn = accPills && accPills.querySelector('.active');
  if (accOn && accPills.scrollWidth > accPills.clientWidth) accPills.scrollLeft = accOn.offsetLeft - (accPills.clientWidth - accOn.offsetWidth) / 2;

  const PROD = {
    diamonds: { icon: 'diamond', name: 'Diamantes' },
    fragments: { icon: 'auto_awesome', name: 'Fragmentos' },
    boxes: { icon: 'inventory_2', name: 'Cajas' },
    cards: { icon: 'card_membership', name: 'Tarjetas y pase' },
  };
  const statusLabel = (tx) =>
    tx.type === 'adjust'
      ? 'Aplicado'
      : tx.status === 'ok'
      ? tx.type === 'topup'
        ? 'Acreditada'
        : 'Completada'
      : tx.status === 'pending'
      ? tx.type === 'topup'
        ? 'En revisión'
        : 'En proceso'
      : 'Rechazada';
  /* Lo recargado cuenta cuando se acredita; lo gastado cuenta apenas se descuenta el saldo (salvo que se rechace y se devuelva) */
  const credited = () => wallet.history().filter((t) => t.type === 'topup' && t.status === 'ok');
  const spent = () => wallet.history().filter((t) => t.type === 'purchase' && t.status !== 'rejected');
  const statusTone = (tx) => ({ ok: 'ok', pending: 'warn', rejected: 'danger' }[tx.status] || '');

  /* Fila de movimiento (se abre como comprobante al tocarla) */
  function txRow(tx) {
    /* Los ajustes del equipo y los canjes pueden sumar o restar saldo y/o puntos */
    const adj = tx.type === 'adjust';
    const isIn = tx.type === 'topup' || (adj && tx.amount > 0) || (adj && !tx.amount && tx.points > 0);
    const icon = adj ? (tx.method === 'Canje' ? 'redeem' : 'tune') : isIn ? 'account_balance_wallet' : (PROD[tx.product] || {}).icon || 'shopping_bag';
    const sub = adj
      ? `${tx.method === 'Canje' ? 'Canje de puntos' : 'Ajuste del equipo'} · ${esc(V.ago(tx.ts))}`
      : isIn
      ? `${esc(tx.method)} · ${esc(V.ago(tx.ts))}`
      : `ID ${esc(V.maskId(tx.playerId))} · ${esc(V.ago(tx.ts))}`;
    const amount = adj && !tx.amount ? `${tx.points > 0 ? '+' : '−'}${num(Math.abs(tx.points))} pts` : `${isIn ? '+' : '−'}${money(Math.abs(tx.amount))}`;
    return `<button type="button" class="tx ${isIn ? 'in' : ''}" data-tx="${esc(tx.id)}">
      <span class="ico"><span class="material-icons-round">${icon}</span></span>
      <span class="t"><b>${esc(tx.title)}</b><small>${sub}</small></span>
      <span class="a"><b class="amt">${amount}</b><span class="chip ${statusTone(tx)}">${statusLabel(tx)}</span></span>
    </button>`;
  }
  const empty = (icon, title, text, cta) =>
    `<div class="empty"><span class="material-icons-round">${icon}</span><b>${title}</b><span class="tiny">${text}</span>${cta || ''}</div>`;

  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-tx]');
    if (!b) return;
    const tx = wallet.find(b.dataset.tx);
    if (!tx) return;
    const topup = tx.type === 'topup';
    const T =
      tx.type === 'adjust'
        ? [
            'Movimiento de tu cuenta',
            tx.method === 'Canje' ? 'Este es el comprobante de tu canje de puntos.' : 'El equipo ajustó tu saldo o tus puntos. Si tienes dudas, escríbenos.',
            tx.method === 'Canje' ? 'redeem' : 'tune',
            'ok',
          ]
        : {
            pending: topup
              ? ['Comprobante en revisión', 'Estamos validando tu pago. Te avisaremos por WhatsApp cuando se acredite.', 'schedule', 'warn']
              : ['Pedido en proceso', 'Ya descontamos tu saldo y estamos entregando tu pedido. Te avisaremos por WhatsApp cuando llegue.', 'schedule', 'warn'],
            rejected: topup
              ? ['Recarga rechazada', 'No pudimos validar este pago. Si crees que es un error, escríbenos por WhatsApp con tu comprobante.', 'info', 'warn']
              : ['Pedido rechazado', 'No pudimos entregar este pedido y te devolvimos el saldo. Escríbenos por WhatsApp si tienes dudas.', 'info', 'warn'],
            ok: ['Comprobante', 'Este es el comprobante de tu movimiento.', 'check', 'ok'],
          }[tx.status] || ['Comprobante', 'Este es el comprobante de tu movimiento.', 'check', 'ok'];
    /* Un pedido entregado se puede reseñar (solo con Supabase: la reseña la revisa el equipo antes de publicarse) */
    const review = !!V.reviews && tx.type === 'purchase' && tx.status === 'ok';
    ui.voucher(tx, {
      history: false,
      title: T[0],
      sub: T[1],
      icon: T[2],
      tone: T[3],
      extra: review ? { label: 'Dejar reseña', kind: 'ice', icon: 'rate_review', value: 'review' } : null,
    }).then((v) => v === 'review' && reviewFlow(tx));
  });

  /* ------------------------------------------------------------------ reseñas */
  const REVIEW_ERR = {
    blocked: 'Tu cuenta está suspendida: por ahora no puedes dejar reseñas.',
    tx: 'Solo puedes reseñar pedidos tuyos que ya se entregaron.',
    rating: 'Elige de 1 a 5 estrellas.',
    body: 'Cuéntanos un poco más: escribe al menos 3 letras.',
    already: 'Ya dejaste una reseña de este pedido. ¡Gracias!',
    session: 'Tu sesión venció. Inicia sesión otra vez para continuar.',
    network: 'No pudimos conectar. Revisa tu internet e inténtalo de nuevo.',
    error: 'No pudimos enviar tu reseña. Inténtalo de nuevo en unos segundos.',
  };
  async function reviewFlow(tx, draft) {
    if (!draft) {
      const mine = await V.reviews.forTx(tx.id);
      if (mine) {
        const msg = mine.status === 'approved' ? 'Ya se muestra en la tienda. ¡Gracias por contarnos!' : mine.status === 'hidden' ? 'El equipo decidió no publicarla.' : 'El equipo la está revisando y pronto se publicará. ¡Gracias!';
        return ui.dialog({ icon: 'check', tone: 'ok', title: 'Ya dejaste tu reseña', sub: msg, actions: [{ label: 'Listo', kind: 'primary', value: true }] });
      }
    }
    const d = Object.assign({ rating: 0, body: '' }, draft);
    const send = await ui.dialog({
      icon: 'rate_review',
      title: 'Cuéntanos cómo te fue',
      sub: `Tu compra: <b>${esc(tx.title)}</b>. El equipo revisa tu reseña antes de publicarla y solo mostramos las primeras letras de tu nombre.`,
      html: `<div class="rv-stars" id="rv-stars" role="radiogroup" aria-label="Calificación">${[1, 2, 3, 4, 5]
        .map((i) => `<button type="button" class="rv-star" data-v="${i}" role="radio" aria-checked="false" aria-label="${i} de 5"><span class="material-icons-round">star</span></button>`)
        .join('')}</div>
        <div class="field" style="margin-top:1rem"><label for="rv-body">Tu opinión</label>
          <textarea class="input" id="rv-body" rows="4" maxlength="300" placeholder="¿Llegó rápido? ¿Todo salió bien?"></textarea>
          <span class="hint" id="rv-count">0 / 300</span></div>`,
      actions: [
        { label: 'Cancelar', kind: 'ghost', value: false },
        { label: 'Enviar reseña', kind: 'primary', icon: 'send', value: true, disabled: true },
      ],
      onOpen(w) {
        const stars = $$('.rv-star', w);
        const body = $('#rv-body', w);
        const go = $('[data-i="1"]', w);
        const paint = () => {
          stars.forEach((b) => {
            const on = +b.dataset.v <= d.rating;
            b.classList.toggle('on', on);
            b.setAttribute('aria-checked', String(+b.dataset.v === d.rating));
          });
          $('#rv-count', w).textContent = `${body.value.length} / 300`;
          d.body = body.value;
          go.disabled = !(d.rating >= 1 && body.value.trim().length >= 3);
        };
        stars.forEach((b) =>
          b.addEventListener('click', () => {
            d.rating = +b.dataset.v;
            paint();
          })
        );
        body.addEventListener('input', paint);
        body.value = d.body;
        paint();
      },
    });
    if (!send) return;
    const r = await V.reviews.submit(tx.id, d.rating, d.body.trim());
    if (r.ok) {
      return ui.dialog({
        icon: 'favorite',
        tone: 'ok',
        title: '¡Gracias por tu reseña!',
        sub: 'El equipo la revisa y, si todo está bien, aparece en la portada de la tienda.',
        actions: [{ label: 'Listo', kind: 'primary', value: true }],
      });
    }
    ui.toast(REVIEW_ERR[r.reason] || REVIEW_ERR.error, 'err');
    if (['network', 'error', 'body', 'rating'].includes(r.reason)) return reviewFlow(tx, d); // se vuelve a abrir con lo escrito
    if (r.reason === 'session') auth.require();
  }

  /* Ojo para ocultar montos (panel e historial) */
  function bindEye(btn) {
    if (!btn) return;
    const paint = () => {
      const on = ui.mask.get();
      $('.material-icons-round', btn).textContent = on ? 'visibility_off' : 'visibility';
      btn.setAttribute('aria-label', on ? 'Mostrar montos' : 'Ocultar montos');
    };
    btn.addEventListener('click', () => ui.mask.set(!ui.mask.get()));
    document.addEventListener('vodka:mask', paint);
    paint();
  }

  /* ======================================================================
     MI PANEL
     ====================================================================== */
  function initPerfil() {
    const head = () => {
      const u = auth.user();
      if (!u) return;
      $('#acc-ini').textContent = (u.nick || 'J').trim().charAt(0).toUpperCase();
      $('#acc-nick').textContent = u.nick;
      const since = new Date(u.createdAt || Date.now()).toLocaleDateString('es-PE', { month: 'long', year: 'numeric' });
      const rp = V.account.resellerPct();
      $('#acc-sub').textContent = `${u.email || 'Cuenta de demostración'} · Miembro desde ${since}${rp ? ` · Revendedor: −${rp} % en tus compras` : ''}`;
    };

    function renderWallet() {
      $('#wc-bal').textContent = money(wallet.balance());
      $('#wc-pts').textContent = num(wallet.points());
      /* Los puntos por sol los define el negocio en el panel (0 = sin puntos) */
      const pps = CFG.pointsPerSol;
      const note = $('#wc-note');
      note.hidden = !(pps > 0);
      note.textContent = `Cada S/ 1 que recargas suma ${num(pps)} puntos. ${RW.list && RW.list.length ? 'Cámbialos por premios en «Canjear puntos».' : 'Pronto podrás canjearlos por premios.'}`;
    }
    function renderStats() {
      const top = credited();
      const buy = spent();
      const card = (icon, k, v) => `<div class="stat"><span class="material-icons-round">${icon}</span><small>${k}</small><b class="amt num">${v}</b></div>`;
      $('#stats').innerHTML =
        card('add_card', 'Recargado', money(sum(top.map((t) => t.amount)))) +
        card('shopping_bag', 'Gastado', money(sum(buy.map((t) => -t.amount)))) +
        card('receipt_long', 'Compras', num(buy.length)) +
        card('history', 'Recargas', num(top.length));
    }
    function renderSpend() {
      const buy = spent();
      const total = sum(buy.map((t) => -t.amount));
      if (!buy.length) {
        $('#spend').innerHTML = empty('shopping_cart', 'Aún no tienes compras', 'Cuando compres diamantes, fragmentos, cajas o tarjetas verás aquí en qué gastas.', '<a class="btn btn-ice btn-sm" href="diamantes.html">Comprar ahora</a>');
        return;
      }
      $('#spend').innerHTML = Object.keys(PROD)
        .map((k) => {
          const v = sum(buy.filter((t) => t.product === k).map((t) => -t.amount));
          const p = total ? Math.round((v / total) * 100) : 0;
          return `<div class="spend-row"><div class="top"><span><span class="material-icons-round">${PROD[k].icon}</span>${PROD[k].name}</span><span><b class="amt num">${money(v)}</b> <span class="tiny">· ${p}%</span></span></div><div class="spend-bar"><i data-w="${p}"></i></div></div>`;
        })
        .join('');
      requestAnimationFrame(() => requestAnimationFrame(() => $$('.spend-bar i').forEach((i) => (i.style.width = i.dataset.w + '%'))));
    }
    function renderRecent() {
      const list = wallet.history().slice(0, 5);
      $('#recent').innerHTML = list.length ? list.map(txRow).join('') : empty('receipt_long', 'Sin movimientos todavía', 'Tus recargas y compras aparecerán aquí.');
    }

    /* Mis datos */
    const cc = $('#p-cc');
    cc.innerHTML = V.data.countries.map(([c, f]) => `<option value="${c}">${f} ${c}</option>`).join('');
    function fillForm() {
      const u = auth.user();
      $('#p-nick').value = u.nick || '';
      $('#p-email').value = u.email || 'Cuenta de demostración';
      cc.value = u.cc || '+51';
      $('#p-phone').value = u.phone || '';
    }
    const setErr = (input, msg) => {
      const f = input.closest('.field');
      f.classList.toggle('has-error', !!msg);
      $('.field-error', f).textContent = msg || '';
    };
    $('#profile-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const nick = $('#p-nick');
      const phone = $('#p-phone');
      const ph = phone.value.replace(/\D/g, '');
      setErr(nick, '');
      setErr(phone, '');
      let bad = null;
      if (!/^[A-Za-z0-9_.-]{3,16}$/.test(nick.value.trim())) {
        setErr(nick, 'Usa de 3 a 16 caracteres: letras, números, _ . -');
        bad = nick;
      }
      if (ph && (ph.length < 6 || ph.length > 12)) {
        setErr(phone, 'Escribe tu número de WhatsApp (solo dígitos).');
        bad = bad || phone;
      }
      if (bad) return bad.focus();
      const btn = $('button[type="submit"]', e.target);
      if (btn) btn.disabled = true;
      const r = await auth.saveProfile({ nick: nick.value.trim(), cc: cc.value, phone: ph });
      if (btn) btn.disabled = false;
      if (!r.ok) return ui.toast(r.reason === 'network' ? 'No pudimos conectar. Revisa tu internet e inténtalo de nuevo.' : 'No pudimos guardar tus datos. Inténtalo de nuevo.', 'err');
      ui.toast('Datos guardados', 'ok');
    });

    /* ID de Free Fire guardado */
    function renderFF() {
      const ff = V.ff.get();
      $('#ff-box').innerHTML = ff
        ? `<div class="id-saved">
             <span class="material-icons-round" style="color:var(--accent)">${ff.nick ? 'verified' : 'badge'}</span>
             <div class="grow"><b>${esc(ff.nick || 'ID guardado')}</b><small>ID ${esc(ff.id)}${ff.level ? ` · Nivel ${esc(ff.level)}` : ''}</small></div>
             <button class="btn btn-ghost btn-sm" type="button" id="ff-del">Quitar</button>
           </div>`
        : empty('badge', 'Sin ID guardado', 'Se guarda cuando ingresas tu ID al comprar, para que la próxima vez sea más rápido.', '<a class="btn btn-ice btn-sm" href="diamantes.html">Ir a comprar</a>');
    }
    $('#ff-box').addEventListener('click', (e) => {
      if (e.target.closest('#ff-del')) {
        V.ff.clear();
        renderFF();
        ui.toast('ID quitado', 'ok');
      }
    });

    /* Preferencias y seguridad */
    const sw = $('#mask-sw');
    sw.checked = ui.mask.get();
    sw.addEventListener('change', () => ui.mask.set(sw.checked));
    document.addEventListener('vodka:mask', () => (sw.checked = ui.mask.get()));
    bindEye($('#wc-eye'));

    $('#pw-toggle').addEventListener('click', () => {
      const f = $('#pw-form');
      f.classList.toggle('hidden');
      if (!f.classList.contains('hidden')) $('#pw0').focus();
    });
    $('#pw-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const c = $('#pw0');
      const a = $('#pw1');
      const b = $('#pw2');
      setErr(c, '');
      setErr(a, '');
      setErr(b, '');
      if (!c.value) return setErr(c, 'Escribe tu contraseña actual.'), c.focus();
      if (a.value.length < 8) return setErr(a, 'Usa al menos 8 caracteres.'), a.focus();
      if (a.value === c.value) return setErr(a, 'Elige una contraseña distinta a la actual.'), a.focus();
      if (a.value !== b.value) return setErr(b, 'Las contraseñas no coinciden.'), b.focus();
      const btn = $('button[type="submit"]', e.target);
      btn.disabled = true;
      const r = await auth.changePassword(c.value, a.value);
      btn.disabled = false;
      if (!r.ok) {
        if (r.reason === 'credentials') return setErr(c, 'Tu contraseña actual no es correcta.'), c.focus();
        if (r.reason === 'same') return setErr(a, 'Elige una contraseña distinta a la actual.'), a.focus();
        if (r.reason === 'weak') return setErr(a, 'Esa contraseña es muy débil. Mezcla letras, números o símbolos.'), a.focus();
        if (r.reason === 'session') return auth.require();
        return ui.toast(r.reason === 'network' ? 'No pudimos conectar. Revisa tu internet e inténtalo de nuevo.' : 'No pudimos cambiar tu contraseña. Inténtalo de nuevo.', 'err');
      }
      c.value = '';
      a.value = '';
      b.value = '';
      $('#pw-form').classList.add('hidden');
      ui.toast(V.live ? 'Contraseña actualizada' : 'Contraseña actualizada (demo)', 'ok');
    });

    /* ---- Canjear puntos: los premios los arma el equipo en el panel (solo con Supabase) ---- */
    const RW = { list: null, mine: null, busy: false };
    const RW_ICON = { balance: 'account_balance_wallet', coupon: 'sell', manual: 'redeem' };
    const RW_STATE = { pending: ['warn', 'En revisión'], ok: ['ok', 'Listo'], rejected: ['danger', 'Devuelto'] };
    const rwWhat = (r) => (r.kind === 'balance' ? `Suma ${pen(r.value)} a tu saldo` : r.kind === 'coupon' ? `Cupón de ${num(r.value)} % para tu próxima compra` : 'Lo entregamos a tu ID de Free Fire');
    const RW_ERR = {
      blocked: 'Tu cuenta está suspendida: por ahora no puedes canjear. Escríbenos y lo revisamos.',
      reward: 'Ese premio ya no está disponible.',
      stock: 'Ese premio se acabó. Elige otro.',
      points: 'Todavía no te alcanzan los puntos.',
      player_id: 'Revisa tu ID de Free Fire: debe tener entre 7 y 12 dígitos.',
      session: 'Tu sesión venció. Inicia sesión otra vez para continuar.',
      network: 'No pudimos conectar. Revisa tu internet e inténtalo de nuevo.',
      error: 'No pudimos canjear. Inténtalo de nuevo en unos segundos.',
    };
    function renderRewards() {
      const box = $('#canjes');
      if (!box || !V.rewards) return;
      const has = !!RW.list && (RW.list.length > 0 || (RW.mine && RW.mine.length > 0));
      box.hidden = !has;
      if (!has) return;
      const pts = wallet.points();
      const blocked = V.account.blocked();
      $('#rw-pts').textContent = num(pts);
      $('#rw-list').innerHTML = RW.list.length
        ? RW.list
            .map((r) => {
              const lack = Math.max(0, r.cost - pts);
              const btn =
                r.stock === 0
                  ? '<button class="btn btn-ghost btn-sm" type="button" disabled>Agotado</button>'
                  : blocked
                  ? '<button class="btn btn-ghost btn-sm" type="button" disabled>No disponible</button>'
                  : lack
                  ? `<button class="btn btn-ghost btn-sm" type="button" disabled>Te faltan ${num(lack)}</button>`
                  : `<button class="btn btn-ice btn-sm" type="button" data-rw="${esc(r.id)}">Canjear</button>`;
              const low = r.stock != null && r.stock > 0 && r.stock <= 5 ? `<span class="chip warn">Quedan ${r.stock}</span>` : '';
              return `<article class="rw${lack || r.stock === 0 ? ' off' : ''}">
                <span class="ico"><span class="material-icons-round">${RW_ICON[r.kind] || 'redeem'}</span></span>
                <div class="t"><b>${esc(r.name)}</b><small>${esc(r.description || rwWhat(r))}</small>${r.description ? `<small class="what">${esc(rwWhat(r))}</small>` : ''}${low}</div>
                <div class="go"><span class="cost"><b class="num">${num(r.cost)}</b> pts</span>${btn}</div>
              </article>`;
            })
            .join('')
        : empty('redeem', 'No hay premios por ahora', 'El equipo todavía no publicó premios para canjear.');
      $('#rw-mine').innerHTML =
        RW.mine && RW.mine.length
          ? `<h3 class="rw-sub">Mis canjes</h3>` +
            RW.mine
              .map((m) => {
                const st = RW_STATE[m.status] || RW_STATE.ok;
                const label = m.status === 'ok' && m.kind === 'manual' ? 'Entregado' : st[1];
                const code = m.coupon && m.status === 'ok' ? `<button class="rw-code" type="button" data-copy="${esc(m.coupon)}" aria-label="Copiar cupón ${esc(m.coupon)}"><span class="material-icons-round">content_copy</span>${esc(m.coupon)}</button>` : '';
                return `<div class="rw-row"><div><b>${esc(m.name)}</b><small>−${num(m.points)} pts · ${esc(V.ago(m.ts))}${m.note ? ' · ' + esc(m.note) : ''}</small></div>${code}<span class="chip ${st[0]}">${label}</span></div>`;
              })
              .join('')
          : '';
    }
    async function loadRewards() {
      if (!V.rewards) return;
      const [list, mine] = await Promise.all([V.rewards.list(), V.rewards.mine()]);
      if (list) RW.list = list;
      if (mine) RW.mine = mine;
      renderRewards();
      renderWallet();
      if (location.hash === '#canjes' && !$('#canjes').hidden) $('#canjes').scrollIntoView({ block: 'start' });
    }
    async function redeem(r) {
      if (RW.busy) return;
      const saved = V.ff.get();
      const ask = r.kind === 'manual';
      let player = '';
      const ok = await ui.dialog({
        icon: 'redeem',
        title: `¿Canjear «${esc(r.name)}»?`,
        sub: `Se descuentan <b>${num(r.cost)} puntos</b> de tus ${num(wallet.points())}. ${esc(rwWhat(r))}.`,
        html: ask
          ? `<div class="field"><label for="rw-id">Tu ID de Free Fire</label><input class="input" id="rw-id" inputmode="numeric" maxlength="12" autocomplete="off" placeholder="Ej: 123456789"><span class="hint">De 7 a 12 dígitos. El premio se entrega a este ID.</span></div>`
          : '',
        actions: [
          { label: 'Cancelar', kind: 'ghost', value: false },
          { label: `Canjear ${num(r.cost)} puntos`, kind: 'primary', icon: 'redeem', value: true, disabled: ask },
        ],
        onOpen(w) {
          if (!ask) return;
          const i = $('#rw-id', w);
          const go = $('[data-i="1"]', w);
          const check = () => {
            i.value = i.value.replace(/\D/g, '').slice(0, 12);
            player = i.value;
            go.disabled = player.length < 7;
          };
          i.value = saved && saved.id ? String(saved.id) : '';
          i.addEventListener('input', check);
          check();
        },
      });
      if (!ok) return;
      RW.busy = true;
      const res = await V.rewards.redeem(r.id, player, V.newId());
      RW.busy = false;
      if (!res.ok) {
        ui.toast(res.reason === 'points' && res.missing ? `Te faltan ${num(res.missing)} puntos para este premio.` : RW_ERR[res.reason] || RW_ERR.error, 'err');
        if (res.reason === 'session') return auth.require();
        return loadRewards();
      }
      const done = (sub, extra) => ui.dialog({ icon: 'celebration', tone: 'ok', title: '¡Canje listo!', sub, html: extra || '', actions: [{ label: 'Listo', kind: 'primary', value: true }], onOpen: (w) => w.addEventListener('click', (e) => { const c = e.target.closest('[data-copy]'); if (c) ui.copy(c.dataset.copy, 'Cupón copiado'); }) });
      if (res.coupon) {
        await done('Este es tu cupón de un solo uso. Pégalo en el paso «Cupón» al comprar; vale 30 días.', `<div class="kv voucher"><div><span class="k">Tu cupón</span><span class="v">${esc(res.coupon)} <button type="button" class="copy-btn" data-copy="${esc(res.coupon)}" aria-label="Copiar cupón"><span class="material-icons-round" style="font-size:16px;color:var(--accent)">content_copy</span></button></span></div></div>`);
      } else if (r.kind === 'balance') {
        await done(`Sumamos ${pen(r.value)} a tu saldo. Ya puedes usarlo en tu próxima compra.`);
      } else {
        await done('Recibimos tu canje. El equipo lo revisa y lo entrega a tu ID de Free Fire; te avisaremos por WhatsApp.');
      }
      loadRewards();
    }
    if ($('#canjes') && V.rewards) {
      $('#canjes').addEventListener('click', (e) => {
        const c = e.target.closest('[data-copy]');
        if (c) return ui.copy(c.dataset.copy, 'Cupón copiado');
        const b = e.target.closest('[data-rw]');
        const r = b && !b.disabled && RW.list && RW.list.find((x) => x.id === b.dataset.rw);
        if (r) redeem(r);
      });
    }

    const all = () => {
      head();
      renderWallet();
      renderStats();
      renderSpend();
      renderRecent();
      renderRewards();
    };
    all();
    fillForm();
    renderFF();
    loadRewards();
    document.addEventListener('vodka:site', renderWallet);
    document.addEventListener('vodka:wallet', all);
    document.addEventListener('vodka:currency', all);
    document.addEventListener('vodka:auth', head);
  }

  /* ======================================================================
     RECARGAR SALDO
     ====================================================================== */
  function initTopup() {
    const T = CFG.topup;
    const params = new URLSearchParams(location.search);
    const next = auth.safeNext(params.get('next'), '');
    const S = { amt: 0, raw: '', method: null, file: null, url: '', busy: false, req: null, reqKey: null };
    /* Solo se ofrecen los métodos que ya tienen a dónde pagar (los carga el negocio en el panel → Ajustes) */
    const methodOf = (id) => V.site.methods().find((p) => p.id === id);
    const valid = () => S.amt >= T.min && S.amt <= T.max;
    /* Por qué no se puede recargar ahora (null si se puede): cuenta suspendida o recargas en pausa */
    const gate = () => {
      if (V.account.blocked()) return { icon: 'block', title: 'Tu cuenta está suspendida', text: 'Por ahora no puedes recargar. Escríbenos y lo revisamos.' };
      const p = V.site.paused('topup');
      if (p && !p.bypass) return { icon: 'construction', title: p.all ? 'Tienda en mantenimiento' : 'Recargas en pausa', text: V.site.pauseNote('topup') };
      return null;
    };
    const usdt = () => Math.ceil((S.amt / CFG.usdtToPen) * 100) / 100;
    const toPay = () => {
      const m = methodOf(S.method);
      return m && m.cur === 'USDT' ? `${usdt().toFixed(2)} USDT` : pen(S.amt);
    };
    const setLocked = (step, on) => {
      step.classList.toggle('locked', on);
      $('.step-body', step).inert = on;
    };
    const goto = (sel) => $(sel).scrollIntoView({ behavior: 'smooth', block: 'start' });
    /* Mensajes para cada motivo de error que devuelve wallet.topup */
    const TOPUP_ERR = {
      amount: () => `El monto debe estar entre ${pen(T.min)} y ${pen(T.max)}.`,
      method: 'Ese método de pago no está disponible por ahora.',
      op: 'Revisa el número de operación: usa de 3 a 40 letras o números.',
      op_used: 'Ese número de operación ya se usó en otra recarga.',
      too_many_pending: 'Ya tienes varias recargas en revisión. Espera a que las validemos para enviar otra.',
      upload: 'No pudimos subir tu comprobante. Prueba con una imagen más liviana o inténtalo de nuevo.',
      receipt: 'No pudimos registrar tu comprobante. Vuelve a subirlo e inténtalo otra vez.',
      session: 'Tu sesión venció. Inicia sesión otra vez para continuar.',
      blocked: 'Tu cuenta está suspendida: por ahora no puedes recargar. Escríbenos y lo revisamos.',
      maintenance: () => V.site.pauseNote('topup'),
      network: 'No pudimos conectar. Revisa tu internet e inténtalo de nuevo.',
      error: 'No pudimos enviar tu recarga. Inténtalo de nuevo en unos segundos.',
    };

    /* Los límites, los montos rápidos y los métodos los cambia el negocio desde el panel: se dibujan con lo vigente */
    function paintAmounts() {
      $('#min-chip').textContent = pen(T.min);
      $('#amt-chips').innerHTML = T.presets.map((p) => `<button class="qchip" type="button" data-amt="${p}" aria-pressed="false">S/ ${p}</button>`).join('');
    }
    function paintMethods() {
      const list = V.site.methods();
      $('#methods').innerHTML = list.length
        ? list
            .map(
              (m) => `<button class="method" type="button" data-id="${esc(m.id)}" aria-pressed="false">
          <span class="logo"><span class="material-icons-round">${esc(m.icon)}</span></span>
          <b>${esc(m.name)}</b><small>${m.cur === 'USDT' ? 'Pago en USDT' : 'Pago en soles'}</small>
        </button>`
            )
            .join('')
        : `<div class="empty" style="grid-column:1/-1"><span class="material-icons-round">account_balance</span><b>Aún no hay métodos de pago</b><span class="tiny">El negocio los está configurando.${V.hasWhatsApp() ? ' Escríbenos y te ayudamos a recargar.' : ' Vuelve en un rato.'}</span>${V.hasWhatsApp() ? `<a class="btn btn-wa btn-sm" href="${V.waLink('Hola ' + CFG.brand.name + ' 👋 quiero recargar saldo')}" target="_blank" rel="noopener"><span class="material-icons-round">chat</span>Escribir por WhatsApp</a>` : ''}</div>`;
      const names = list.map((m) => m.name);
      $('#topup-lead').textContent = `Elige el monto, paga ${names.length ? 'con ' + (names.length > 1 ? names.slice(0, -1).join(', ') + ' o ' + names[names.length - 1] : names[0]) : 'con tu método de pago'} y sube tu comprobante. Tu saldo queda listo para comprar cuando quieras.`;
    }
    paintAmounts();
    paintMethods();

    /* ---- render ---- */
    function renderPay() {
      const box = $('#pay-info');
      const m = methodOf(S.method);
      if (!m || !valid()) {
        box.classList.remove('show');
        box.innerHTML = '';
        return;
      }
      const isUsdt = m.cur === 'USDT';
      const amtLabel = esc(toPay());
      box.innerHTML = `
        <div class="pay-grid${m.qr || m.sample ? '' : ' no-qr'}">
          ${
            m.qr
              ? `<a class="qr-box has-img" href="${esc(m.qr)}" target="_blank" rel="noopener" aria-label="Ver el QR de ${esc(m.name)} más grande"><img src="${esc(m.qr)}" alt="QR de ${esc(m.name)}" width="176" height="176" decoding="async"></a>`
              : m.sample
              ? `<div class="qr-box"><span class="material-icons-round">qr_code_2</span>QR de ${esc(m.name)}<br>por definir</div>`
              : ''
          }
          <div class="copy-list">
            ${m.holder ? `<div class="copy-row"><div><small>Titular</small><b>${esc(m.holder)}</b></div></div>` : ''}
            ${
              m.number
                ? `<div class="copy-row"><div><small>${isUsdt ? 'Pay ID o dirección' : 'Número de ' + esc(m.name)}</small><b>${esc(m.number)}</b></div>
              <button class="icon-btn" type="button" data-copy="${esc(m.number)}" aria-label="Copiar"><span class="material-icons-round">content_copy</span></button></div>`
                : ''
            }
            <div class="copy-row"><div><small>Monto exacto a pagar</small><b>${amtLabel}</b></div>
              <button class="icon-btn" type="button" data-copy="${isUsdt ? usdt().toFixed(2) : S.amt.toFixed(2)}" aria-label="Copiar monto"><span class="material-icons-round">content_copy</span></button></div>
          </div>
        </div>
        ${m.instructions ? `<p class="pay-note"><span class="material-icons-round">info</span><span>${esc(m.instructions)}</span></p>` : ''}
        <ol class="howto">
          <li>Abre ${esc(m.name)} y envía exactamente <b>${amtLabel}</b>${m.qr || m.number ? ` ${m.qr && m.number ? 'al QR o a los datos' : m.qr ? 'al QR' : 'a los datos'} de arriba` : ''}.</li>
          <li>Toma una captura del comprobante de pago.</li>
          <li>Súbela en el paso 3 y pulsa «Enviar comprobante».</li>
        </ol>
        ${m.sample ? '<div class="warn-note" style="margin-top:0"><span class="material-icons-round">info</span><span>Datos de ejemplo: el negocio debe configurar su titular, número y QR reales.</span></div>' : ''}`;
      box.classList.add('show');
    }
    function renderSummary() {
      const ok = valid();
      const m = methodOf(S.method);
      const line = (k, v) => `<div class="sum-line"><span>${k}</span><b>${v}</b></div>`;
      const dash = '<span class="muted">—</span>';
      $('#sum-lines').innerHTML =
        line('Monto', ok ? pen(S.amt) : dash) +
        line('Método', m ? esc(m.name) : dash) +
        (ok && m && m.cur === 'USDT' ? line('Pagas', esc(toPay())) : '') +
        (CFG.pointsPerSol > 0 ? line('Puntos', ok ? '+' + num(Math.floor(S.amt * CFG.pointsPerSol)) : dash) : '') +
        line('Comprobante', S.file ? '<span class="chip ok"><span class="material-icons-round">check</span>Listo</span>' : '<span class="muted">Falta</span>');
      $('#sum-total').textContent = pen(ok ? S.amt : 0);
      const h = $('#send-hint');
      const g = gate();
      const hint = g ? g.text : !ok ? 'Indica el monto que quieres recargar.' : !m ? 'Elige cómo vas a pagar.' : !S.file ? 'Sube la captura de tu pago.' : '';
      h.textContent = hint;
      h.className = 'field-msg center' + (hint ? ' warn' : '');
    }
    function render() {
      const ok = valid();
      $$('#amt-chips .qchip').forEach((b) => {
        const on = +b.dataset.amt === S.amt;
        b.classList.toggle('on', on);
        b.setAttribute('aria-pressed', String(on));
      });
      const msg = $('#amt-msg');
      if (S.raw && !ok) {
        msg.textContent = S.amt < T.min ? `El monto mínimo de recarga es ${pen(T.min)}.` : `El monto máximo por recarga es ${pen(T.max)}.`;
        msg.className = 'field-msg center err';
      } else {
        msg.textContent = '';
        msg.className = 'field-msg center';
      }
      const pn = $('#pts-note').closest('.pts-note');
      pn.hidden = !(CFG.pointsPerSol > 0);
      $('#pts-note').textContent = ok ? `Ganas ${num(Math.floor(S.amt * CFG.pointsPerSol))} puntos con esta recarga` : `Cada S/ 1 que recargas suma ${num(CFG.pointsPerSol)} puntos`;
      setLocked($('#step-method'), !ok && V.site.methods().length > 0); // sin métodos no hay nada que esperar: se ve el aviso completo
      setLocked($('#step-proof'), !(ok && S.method));
      $$('#methods .method').forEach((b) => {
        const on = b.dataset.id === S.method;
        b.classList.toggle('sel', on);
        b.setAttribute('aria-pressed', String(on));
      });
      renderPay();
      renderSummary();
    }
    function renderBal() {
      $('#bal-card').innerHTML = `<span class="ico"><span class="material-icons-round">account_balance_wallet</span></span>
        <div><small>Tu saldo actual</small><b class="amt num">${money(wallet.balance())}</b></div>
        <a class="btn btn-ghost btn-sm" href="historial.html">Historial</a>`;
    }

    /* ---- monto ---- */
    const amt = $('#amt');
    amt.addEventListener('input', () => {
      let v = amt.value.replace(',', '.').replace(/[^0-9.]/g, '');
      const i = v.indexOf('.');
      if (i !== -1) v = v.slice(0, i + 1) + v.slice(i + 1).replace(/\./g, '').slice(0, 2);
      v = v.slice(0, 7);
      amt.value = v;
      S.raw = v;
      S.amt = parseFloat(v) || 0;
      render();
    });
    $('#amt-chips').addEventListener('click', (e) => {
      const b = e.target.closest('[data-amt]');
      if (!b) return;
      S.amt = +b.dataset.amt;
      S.raw = String(S.amt);
      amt.value = S.raw;
      render();
    });
    const pre = parseFloat(params.get('monto'));
    if (pre > 0) {
      S.amt = clamp(round2(pre), T.min, T.max);
      S.raw = String(S.amt);
      amt.value = S.raw;
    }

    /* ---- método ---- */
    $('#methods').addEventListener('click', (e) => {
      const b = e.target.closest('.method');
      if (!b) return;
      S.method = b.dataset.id;
      render();
    });
    $('#pay-info').addEventListener('click', (e) => {
      const b = e.target.closest('[data-copy]');
      if (b) ui.copy(b.dataset.copy, 'Copiado');
    });

    /* ---- comprobante ---- */
    const drop = $('#drop');
    const fileIn = $('#file');
    function clearFile() {
      if (S.url) URL.revokeObjectURL(S.url);
      S.file = null;
      S.url = '';
      fileIn.value = '';
      $('#file-prev').classList.remove('show');
    }
    function handleFile(f) {
      if (!f) return;
      if (!/^image\/(png|jpe?g|webp)$/.test(f.type)) return ui.toast('Sube una imagen JPG, PNG o WebP.', 'err');
      if (f.size > 5 * 1024 * 1024) return ui.toast('La imagen pesa más de 5 MB. Prueba con una captura más ligera.', 'err');
      clearFile();
      S.file = f;
      S.url = URL.createObjectURL(f);
      const pv = $('#file-prev');
      $('img', pv).src = S.url;
      $('b', pv).textContent = f.name;
      $('small', pv).textContent = Math.max(1, Math.round(f.size / 1024)) + ' KB';
      pv.classList.add('show');
      drop.classList.remove('has-err');
      render();
    }
    drop.addEventListener('click', () => fileIn.click());
    drop.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        fileIn.click();
      }
    });
    ['dragenter', 'dragover'].forEach((ev) =>
      drop.addEventListener(ev, (e) => {
        e.preventDefault();
        drop.classList.add('drag');
      })
    );
    ['dragleave', 'drop'].forEach((ev) =>
      drop.addEventListener(ev, (e) => {
        e.preventDefault();
        drop.classList.remove('drag');
      })
    );
    drop.addEventListener('drop', (e) => handleFile(e.dataTransfer && e.dataTransfer.files[0]));
    fileIn.addEventListener('change', () => handleFile(fileIn.files[0]));
    $('#file-x').addEventListener('click', () => {
      clearFile();
      render();
    });

    /* ---- enviar ---- */
    const sendBtn = $('#send');
    async function send() {
      if (S.busy) return;
      const g = gate();
      if (g) return ui.dialog({ icon: g.icon, tone: 'warn', title: g.title, sub: esc(g.text), actions: [{ label: 'Entendido', kind: 'primary', value: true }] });
      if (!valid()) {
        ui.toast('Indica un monto válido para continuar.', 'err');
        return goto('#step-amt');
      }
      if (!S.method) {
        ui.toast('Elige cómo vas a pagar.', 'err');
        return goto('#step-method');
      }
      if (!S.file) {
        ui.toast('Sube la captura de tu pago.', 'err');
        drop.classList.add('has-err');
        return goto('#step-proof');
      }
      S.busy = true;
      sendBtn.disabled = true;
      sendBtn.innerHTML = '<span class="spinner"></span>Enviando…';
      if (!V.live) await sleep(1300); // demo: simula la espera
      const m = methodOf(S.method);
      const op = $('#op').value.trim();
      /* un mismo identificador por intento: si se corta la conexión y se reintenta, la recarga no se duplica */
      const key = [S.amt, S.method, op, S.file.name, S.file.size].join('|');
      if (S.reqKey !== key) {
        S.reqKey = key;
        S.req = V.newId();
      }
      const res = await wallet.topup({ pen: S.amt, methodId: S.method, methodName: m.name, op, file: S.file, reqId: S.req });
      S.busy = false;
      sendBtn.disabled = false;
      sendBtn.innerHTML = '<span class="material-icons-round">send</span>Enviar comprobante';
      if (!res.ok) {
        if (res.reason === 'session') {
          ui.toast(TOPUP_ERR.session, 'err');
          return auth.require();
        }
        if (res.reason === 'maintenance' || res.reason === 'blocked') {
          V.site.refresh(); // por si el equipo ya cambió algo
          V.wallet.refresh();
        }
        const e = TOPUP_ERR[res.reason] || TOPUP_ERR.error;
        return ui.toast(typeof e === 'function' ? e() : e, 'err');
      }
      S.reqKey = S.req = null;
      const tx = res.tx;
      if (tx.status === 'ok') {
        await ui.voucher(tx, next ? { primary: { label: 'Volver a mi compra', href: next, icon: 'arrow_back' } } : {});
      } else {
        await ui.dialog({
          icon: 'schedule',
          tone: 'warn',
          title: 'Recibimos tu comprobante',
          sub: 'Estamos validando tu pago. Te avisaremos por WhatsApp apenas se acredite tu saldo.',
          actions: [{ label: 'Ver historial', kind: 'primary', icon: 'receipt_long', href: 'historial.html' }],
        });
      }
      /* limpiar el formulario */
      clearFile();
      S.amt = 0;
      S.raw = '';
      S.method = null;
      amt.value = '';
      $('#op').value = '';
      render();
      goto('#step-amt');
    }
    sendBtn.addEventListener('click', send);

    render();
    renderBal();
    document.addEventListener('vodka:wallet', renderBal);
    document.addEventListener('vodka:currency', renderBal);
    /* El negocio cambió métodos, límites o mantenimiento en el panel mientras la pantalla estaba abierta */
    document.addEventListener('vodka:site', () => {
      paintAmounts();
      paintMethods();
      if (S.method && !methodOf(S.method)) S.method = null;
      if (S.amt && S.amt > T.max) {
        S.amt = T.max;
        S.raw = String(S.amt);
        amt.value = S.raw;
      }
      render();
    });
    document.addEventListener('vodka:auth', render);
  }

  /* ======================================================================
     HISTORIAL
     ====================================================================== */
  function initHistorial() {
    const PAGE = 10;
    const S = { t: 'all', q: '', p: 'all', shown: PAGE };
    const hay = (tx) => norm([tx.id, tx.title, tx.code, tx.playerId, tx.nick, tx.method, tx.op].filter(Boolean).join(' '));
    const filtered = () => {
      const q = norm(S.q.trim());
      return wallet.history().filter((tx) => (S.t === 'all' || tx.type === S.t) && (S.t === 'topup' || S.p === 'all' || (tx.type === 'purchase' && tx.product === S.p)) && (!q || hay(tx).includes(q)));
    };

    function renderStats() {
      const top = credited();
      const buy = spent();
      const card = (icon, k, v) => `<div class="stat"><span class="material-icons-round">${icon}</span><small>${k}</small><b class="amt num">${v}</b></div>`;
      $('#h-stats').innerHTML =
        card('add_card', 'Total recargado', money(sum(top.map((t) => t.amount)))) +
        card('shopping_bag', 'Total gastado', money(sum(buy.map((t) => -t.amount)))) +
        card('receipt_long', 'Compras', num(buy.length)) +
        card('history', 'Recargas', num(top.length));
    }
    function renderList() {
      const list = filtered();
      const box = $('#h-list');
      if (!list.length) {
        const any = wallet.history().length;
        box.innerHTML = empty('search_off', any ? 'No encontramos movimientos' : 'Aún no tienes movimientos', any ? 'Prueba con otro filtro o borra la búsqueda.' : 'Recarga saldo o compra y verás aquí tus comprobantes.', any ? '' : '<a class="btn btn-ice btn-sm" href="recargar.html">Recargar saldo</a>');
        $('#h-more').classList.add('hidden');
        return;
      }
      box.innerHTML = list.slice(0, S.shown).map(txRow).join('');
      const left = list.length - S.shown;
      const more = $('#h-more');
      more.classList.toggle('hidden', left <= 0);
      if (left > 0) more.textContent = `Ver más movimientos (${left})`;
    }
    function render() {
      $('#h-prod').disabled = S.t === 'topup';
      $$('#h-type button').forEach((b) => b.classList.toggle('active', b.dataset.t === S.t));
      renderList();
    }

    $('#h-type').addEventListener('click', (e) => {
      const b = e.target.closest('[data-t]');
      if (!b) return;
      S.t = b.dataset.t;
      S.shown = PAGE;
      render();
    });
    $('#h-q').addEventListener(
      'input',
      V.debounce((e) => {
        S.q = e.target.value;
        S.shown = PAGE;
        render();
      }, 180)
    );
    $('#h-prod').addEventListener('change', (e) => {
      S.p = e.target.value;
      S.shown = PAGE;
      render();
    });
    $('#h-more').addEventListener('click', () => {
      S.shown += PAGE;
      renderList();
    });
    bindEye($('#h-eye'));

    /* Descargar CSV (los textos que empiezan con = + - @ se neutralizan para Excel) */
    $('#h-csv').addEventListener('click', () => {
      const list = filtered();
      if (!list.length) return ui.toast('No hay movimientos para descargar.', 'err');
      const txt = (v) => {
        let s = String(v == null ? '' : v);
        if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
        return '"' + s.replace(/"/g, '""') + '"';
      };
      const rows = [['ID', 'Fecha', 'Tipo', 'Concepto', 'Monto (S/)', 'Estado', 'Método', 'ID de jugador', 'Nick', 'Código'].map(txt).join(',')];
      list.forEach((tx) =>
        rows.push(
          [txt(tx.id), txt(new Date(tx.ts).toISOString()), txt(tx.type === 'topup' ? 'Recarga' : tx.type === 'adjust' ? 'Ajuste' : 'Compra'), txt(tx.title), tx.amount.toFixed(2), txt(statusLabel(tx)), txt(tx.method), txt(tx.playerId), txt(tx.nick), txt(tx.code)].join(',')
        )
      );
      const blob = new Blob(['﻿' + rows.join('\r\n')], { type: 'text/csv;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `vodka-historial-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      ui.toast('Descargando tu historial…', 'ok');
    });

    renderStats();
    render();
    const refresh = () => {
      renderStats();
      renderList();
    };
    document.addEventListener('vodka:wallet', refresh);
    document.addEventListener('vodka:currency', refresh);
  }

  if (page === 'perfil') initPerfil();
  else if (page === 'recargar') initTopup();
  else if (page === 'historial') initHistorial();

  V.renderMoney();
  ui.reveal();
})();
