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
    tx.status === 'ok' ? (tx.type === 'topup' ? 'Acreditada' : 'Completada') : tx.status === 'pending' ? (tx.type === 'topup' ? 'En revisión' : 'En proceso') : 'Rechazada';
  /* Lo recargado cuenta cuando se acredita; lo gastado cuenta apenas se descuenta el saldo (salvo que se rechace y se devuelva) */
  const credited = () => wallet.history().filter((t) => t.type === 'topup' && t.status === 'ok');
  const spent = () => wallet.history().filter((t) => t.type === 'purchase' && t.status !== 'rejected');
  const statusTone = (tx) => ({ ok: 'ok', pending: 'warn', rejected: 'danger' }[tx.status] || '');

  /* Fila de movimiento (se abre como comprobante al tocarla) */
  function txRow(tx) {
    const isIn = tx.type === 'topup';
    const icon = isIn ? 'account_balance_wallet' : (PROD[tx.product] || {}).icon || 'shopping_bag';
    const sub = isIn ? `${esc(tx.method)} · ${esc(V.ago(tx.ts))}` : `ID ${esc(V.maskId(tx.playerId))} · ${esc(V.ago(tx.ts))}`;
    return `<button type="button" class="tx ${isIn ? 'in' : ''}" data-tx="${esc(tx.id)}">
      <span class="ico"><span class="material-icons-round">${icon}</span></span>
      <span class="t"><b>${esc(tx.title)}</b><small>${sub}</small></span>
      <span class="a"><b class="amt">${isIn ? '+' : '−'}${money(Math.abs(tx.amount))}</b><span class="chip ${statusTone(tx)}">${statusLabel(tx)}</span></span>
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
    const T = {
      pending: topup
        ? ['Comprobante en revisión', 'Estamos validando tu pago. Te avisaremos por WhatsApp cuando se acredite.', 'schedule', 'warn']
        : ['Pedido en proceso', 'Ya descontamos tu saldo y estamos entregando tu pedido. Te avisaremos por WhatsApp cuando llegue.', 'schedule', 'warn'],
      rejected: topup
        ? ['Recarga rechazada', 'No pudimos validar este pago. Si crees que es un error, escríbenos por WhatsApp con tu comprobante.', 'info', 'warn']
        : ['Pedido rechazado', 'No pudimos entregar este pedido y te devolvimos el saldo. Escríbenos por WhatsApp si tienes dudas.', 'info', 'warn'],
      ok: ['Comprobante', 'Este es el comprobante de tu movimiento.', 'check', 'ok'],
    }[tx.status] || ['Comprobante', 'Este es el comprobante de tu movimiento.', 'check', 'ok'];
    ui.voucher(tx, { history: false, title: T[0], sub: T[1], icon: T[2], tone: T[3] });
  });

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
      $('#acc-sub').textContent = `${u.email || 'Cuenta de demostración'} · Miembro desde ${since}`;
    };

    function renderWallet() {
      $('#wc-bal').textContent = money(wallet.balance());
      $('#wc-pts').textContent = num(wallet.points());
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

    const all = () => {
      head();
      renderWallet();
      renderStats();
      renderSpend();
      renderRecent();
    };
    all();
    fillForm();
    renderFF();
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
    const methodOf = (id) => CFG.payments.find((p) => p.id === id);
    const valid = () => S.amt >= T.min && S.amt <= T.max;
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
      network: 'No pudimos conectar. Revisa tu internet e inténtalo de nuevo.',
      error: 'No pudimos enviar tu recarga. Inténtalo de nuevo en unos segundos.',
    };

    $('#min-chip').textContent = pen(T.min);
    $('#amt-chips').innerHTML = T.presets.map((p) => `<button class="qchip" type="button" data-amt="${p}" aria-pressed="false">S/ ${p}</button>`).join('');
    $('#methods').innerHTML = CFG.payments
      .map(
        (m) => `<button class="method" type="button" data-id="${m.id}" aria-pressed="false">
          <span class="logo"><span class="material-icons-round">${m.icon}</span></span>
          <b>${esc(m.name)}</b><small>${m.cur === 'USDT' ? 'Pago en USDT' : 'Pago en soles'}</small>
        </button>`
      )
      .join('');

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
      box.innerHTML = `
        <div class="pay-grid">
          <div class="qr-box"><span class="material-icons-round">qr_code_2</span>QR de ${esc(m.name)}<br>por definir</div>
          <div class="copy-list">
            <div class="copy-row"><div><small>Titular</small><b>${esc(m.holder)}</b></div></div>
            <div class="copy-row"><div><small>${isUsdt ? 'Pay ID' : 'Número de ' + esc(m.name)}</small><b>${esc(m.number)}</b></div>
              <button class="icon-btn" type="button" data-copy="${esc(m.number)}" aria-label="Copiar"><span class="material-icons-round">content_copy</span></button></div>
            <div class="copy-row"><div><small>Monto exacto a pagar</small><b>${esc(toPay())}</b></div>
              <button class="icon-btn" type="button" data-copy="${isUsdt ? usdt().toFixed(2) : S.amt.toFixed(2)}" aria-label="Copiar monto"><span class="material-icons-round">content_copy</span></button></div>
          </div>
        </div>
        <ol class="howto">
          <li>Abre ${esc(m.name)} y envía exactamente <b>${esc(toPay())}</b> a los datos de arriba.</li>
          <li>Toma una captura del comprobante de pago.</li>
          <li>Súbela en el paso 3 y pulsa «Enviar comprobante».</li>
        </ol>
        ${CFG.demo ? '<div class="warn-note" style="margin-top:0"><span class="material-icons-round">info</span><span>Datos de ejemplo: el negocio debe configurar su titular, número y QR reales.</span></div>' : ''}`;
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
        line('Puntos', ok ? '+' + num(Math.floor(S.amt * CFG.pointsPerSol)) : dash) +
        line('Comprobante', S.file ? '<span class="chip ok"><span class="material-icons-round">check</span>Listo</span>' : '<span class="muted">Falta</span>');
      $('#sum-total').textContent = pen(ok ? S.amt : 0);
      const h = $('#send-hint');
      const hint = !ok ? 'Indica el monto que quieres recargar.' : !m ? 'Elige cómo vas a pagar.' : !S.file ? 'Sube la captura de tu pago.' : '';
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
      $('#pts-note').textContent = ok ? `Ganas ${num(Math.floor(S.amt * CFG.pointsPerSol))} puntos con esta recarga` : `Cada S/ 1 que recargas suma ${CFG.pointsPerSol} puntos`;
      setLocked($('#step-method'), !ok);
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
          [txt(tx.id), txt(new Date(tx.ts).toISOString()), txt(tx.type === 'topup' ? 'Recarga' : 'Compra'), txt(tx.title), tx.amount.toFixed(2), txt(statusLabel(tx)), txt(tx.method), txt(tx.playerId), txt(tx.nick), txt(tx.code)].join(',')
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
