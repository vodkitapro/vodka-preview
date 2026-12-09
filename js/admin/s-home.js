/* ==========================================================================
   VODKA STORE · admin/s-home.js
   Resumen (portada) · Solicitudes (recargas y pedidos por atender) · Movimientos
   (todo el historial, con filtros y exportación a CSV) y el detalle de un movimiento,
   desde donde se acredita, entrega o rechaza.
   ========================================================================== */
(function () {
  'use strict';
  const A = window.ADM;
  const V = A.V;
  const { esc, ui, $, $$ } = A;
  const sb = A.sb;
  const PAGE = 30;

  const REASONS = {
    topup: [
      'No encontramos el pago en nuestra cuenta',
      'El monto del pago no coincide con el comprobante',
      'El comprobante es ilegible o está incompleto',
      'El número de operación no es válido',
    ],
    purchase: ['Sin stock de este producto por ahora', 'El ID de jugador no existe o es incorrecto', 'No pudimos completar la entrega', 'Pedido duplicado'],
  };
  const OK_MSG = {
    approve: (tx) => `Recarga acreditada: +${A.pen(tx.amount)} para ${tx.who.nick}`,
    'reject-topup': (tx) => `Recarga rechazada. ${tx.who.nick} verá el motivo en su historial.`,
    deliver: (tx) => `Pedido entregado a ${tx.who.nick}`,
    'reject-purchase': (tx) => `Pedido rechazado: se devolvieron ${A.pen(-tx.amount)} a ${tx.who.nick}`,
  };

  /* ------------------------------------------------------------- datos compartidos */
  const names = new Map();
  async function reviewerName(id) {
    if (!id) return 'Equipo';
    if (names.has(id)) return names.get(id);
    const r = await A.run(sb.from('profiles').select('nick').eq('id', id).maybeSingle());
    const nick = r.ok && r.data && r.data.nick ? r.data.nick : 'Equipo';
    names.set(id, nick);
    return nick;
  }
  A.tx.queue = async () => {
    const r = await A.run(sb.from('transactions').select(A.tx.COLS).eq('status', 'pending').order('created_at', { ascending: true }).order('id', { ascending: true }).limit(200));
    return r.ok ? { ok: true, list: r.data.map(A.tx.map) } : r;
  };
  A.tx.recent = async (n, uid) => {
    let q = sb.from('transactions').select(A.tx.COLS).order('created_at', { ascending: false }).order('id', { ascending: false }).limit(n);
    if (uid) q = q.eq('user_id', uid);
    const r = await A.run(q);
    return r.ok ? { ok: true, list: r.data.map(A.tx.map) } : r;
  };
  A.tx.waMsg = (tx) =>
    tx.type === 'topup'
      ? `Hola ${tx.who.nick} 👋 Te escribe el equipo de ${A.brand}. Sobre tu recarga ${tx.id} de ${A.pen(tx.amount)}: `
      : `Hola ${tx.who.nick} 👋 Te escribe el equipo de ${A.brand}. Sobre tu pedido ${tx.id} (${tx.title}) para el ID ${tx.playerId}: `;

  /* Fila compacta de un movimiento (Resumen y ficha del cliente) */
  A.tx.row = (tx, showWho) => {
    const t = A.tx.tone(tx);
    const amt = A.tx.signed(tx);
    return `<button type="button" class="tl-row" data-act="tx" data-id="${esc(tx.id)}" style="width:100%;text-align:left">
      <span class="ico-sq ${t}">${A.ic(A.tx.icon(tx))}</span>
      <span><b>${esc(tx.type === 'topup' ? 'Recarga de saldo' : tx.title)}</b><small>${showWho ? esc(tx.who.nick) + ' · ' : ''}${esc(tx.type === 'purchase' ? 'ID ' + tx.playerId : tx.method)} · ${esc(A.ago(tx.ts))}</small></span>
      <span style="text-align:right"><b class="num ${tx.type === 'topup' ? 'pos' : ''}">${tx.type === 'adjust' ? esc(amt) : `<span class="amt">${esc(amt)}</span>`}</b><span class="chip ${t}" style="margin-top:2px">${A.tx.label(tx)}</span></span>
    </button>`;
  };

  /* ------------------------------------------------------------------ acciones */
  A.perform = async (tx, kind, note) => {
    let r;
    if (kind === 'approve') r = await A.rpc('admin_review_topup', { p_id: tx.id, p_approve: true, p_note: null });
    else if (kind === 'reject-topup') r = await A.rpc('admin_review_topup', { p_id: tx.id, p_approve: false, p_note: note });
    else if (kind === 'deliver') r = await A.rpc('admin_set_purchase_status', { p_id: tx.id, p_status: 'ok', p_note: null });
    else r = await A.rpc('admin_set_purchase_status', { p_id: tx.id, p_status: 'rejected', p_note: note });
    if (!r.ok) {
      ui.toast(A.err(r.reason), 'err');
      if (r.reason === 'already_reviewed' || r.reason === 'not_found') {
        if (A.cur && A.cur.txDone) A.cur.txDone(tx, null);
        A.poll(true);
      }
      return false;
    }
    ui.toast(OK_MSG[kind](tx), 'ok');
    if (A.cur && A.cur.txDone) A.cur.txDone(tx, r.data);
    A.poll(true);
    return true;
  };

  A.confirmDeliver = async (tx) => {
    const ok = await A.confirm({
      icon: 'local_shipping',
      title: '¿Ya entregaste el pedido?',
      sub: 'Se marcará como <b>Entregado</b> y la persona lo verá así en su historial.',
      html: A.kv([
        ['Producto', esc(tx.title)],
        ['ID de jugador', esc(tx.playerId) + A.copyBtn(tx.playerId)],
        ['Nick en el juego', esc(tx.nick || '—')],
        ['Cliente', esc(tx.who.nick)],
      ]),
      cancel: 'Todavía no',
      ok: 'Sí, ya lo entregué',
      onOpen: (el) => A.acts(el, {}),
    });
    return ok ? A.perform(tx, 'deliver') : false;
  };
  /* Pide el motivo (obligatorio) y rechaza. La persona lo ve en su comprobante. */
  A.askReject = async (tx) => {
    const isTop = tx.type === 'topup';
    const note = await A.ask({
      icon: 'report',
      tone: 'warn',
      title: isTop ? 'Rechazar recarga' : 'Rechazar pedido',
      sub: isTop
        ? `Recarga de ${A.pen(tx.amount)} de <b>${esc(tx.who.nick)}</b>. No se suma nada a su saldo.`
        : `${esc(tx.title)} para <b>${esc(tx.who.nick)}</b>. Se devuelven ${A.pen(-tx.amount)} a su saldo${tx.coupon ? ' y su cupón queda libre otra vez' : ''}.`,
      label: 'Motivo (la persona lo verá en su comprobante)',
      presets: REASONS[tx.type],
      placeholder: 'Escribe o elige un motivo…',
      ok: isTop ? 'Rechazar recarga' : 'Rechazar y devolver saldo',
      okIcon: 'close',
      danger: true,
    });
    return note ? A.perform(tx, isTop ? 'reject-topup' : 'reject-purchase', note) : false;
  };

  /* Comprobante de pago (carpeta privada: se pide un enlace temporal) */
  async function loadReceipt(box, tx) {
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
  A.openTx = async (x) => {
    let tx = x;
    if (typeof x === 'string') {
      const r = await A.run(sb.from('transactions').select(A.tx.COLS).eq('id', x).maybeSingle());
      if (!r.ok || !r.data) return ui.toast(r.ok ? 'No encontramos ese movimiento.' : A.err(r.reason), 'err');
      tx = A.tx.map(r.data);
    }
    const isTop = tx.type === 'topup';
    const isAdj = tx.type === 'adjust';
    const pending = tx.status === 'pending';
    const w = tx.who;
    const phone = A.phoneText(w);
    const wa = A.waTo(w, A.tx.waMsg(tx));

    const rows = [];
    if (isTop) rows.push(['Monto a acreditar', A.amt(tx.amount)], ['Método', esc(tx.method)], ['N.º de operación', tx.op ? esc(tx.op) + A.copyBtn(tx.op) : '—'], ['Puntos', `+${A.num(tx.points)}`]);
    else if (isAdj) rows.push(['Monto', tx.amount ? A.amt(tx.amount) : '—'], ['Puntos', tx.points ? (tx.points > 0 ? '+' : '−') + A.num(Math.abs(tx.points)) : '—'], ['Motivo', esc(tx.note || '—')]);
    else
      rows.push(
        ['Producto', esc(tx.title)],
        ['ID de jugador', esc(tx.playerId) + A.copyBtn(tx.playerId)],
        ['Nick en el juego', esc(tx.nick || '—')],
        ['Juego', esc(tx.game || 'Free Fire')],
        ['Monto cobrado', A.amt(-tx.amount)],
        tx.coupon ? ['Cupón', esc(tx.coupon)] : null
      );
    rows.push(['Enviado', esc(A.dateFull(tx.ts))], ['ID del movimiento', esc(tx.id) + A.copyBtn(tx.id)], ['Código de confirmación', esc(tx.code) + A.copyBtn(tx.code)]);
    const state = [['Estado', `<span class="chip ${A.tx.tone(tx)}">${A.tx.label(tx)}</span>`]];
    if (!pending) state.push(['Revisado', esc(A.dateFull(tx.rev || tx.ts))], ['Revisó', '<span data-rev>…</span>']);
    if (tx.note && !isAdj) state.push([tx.status === 'rejected' ? 'Motivo del rechazo' : 'Nota', esc(tx.note)]);

    const foot = [];
    if (wa) foot.push(`<a class="btn btn-wa" href="${esc(wa)}" target="_blank" rel="noopener">${A.ic('chat')}WhatsApp</a>`);
    if (pending && isTop) foot.push(`<button class="btn btn-ghost" type="button" data-act="reject">${A.ic('close')}Rechazar</button>`, `<button class="btn btn-primary" type="button" data-act="approve">${A.ic('check')}Acreditar ${A.pen(tx.amount)}</button>`);
    else if (pending) foot.push(`<button class="btn btn-ghost" type="button" data-act="reject">${A.ic('undo')}Rechazar y devolver</button>`, `<button class="btn btn-primary" type="button" data-act="deliver">${A.ic('check')}Marcar entregado</button>`);

    const d = A.drawer({
      title: `${A.tx.kind(tx)} ${tx.id}`,
      sub: pending ? `Esperando hace ${A.waitText(tx.ts)}` : A.dateFull(tx.ts),
      icon: A.tx.icon(tx),
      tone: A.tx.tone(tx),
      body: `
        ${
          pending
            ? `<div class="callout ${A.waitTone(tx.ts) || ''}">${A.ic(isTop ? 'fact_check' : 'local_shipping')}<span>${
                isTop ? 'Compara el comprobante con el pago recibido (<b>monto</b> y <b>n.º de operación</b>) antes de acreditar.' : 'Entrega el producto al <b>ID de jugador</b> y después márcalo como entregado.'
              }</span></div>`
            : ''
        }
        ${isTop ? '<section class="drw-sec"><h3>Comprobante</h3><div class="rcpt" data-rcpt><span class="spinner"></span></div></section>' : ''}
        <section class="drw-sec"><h3>Cliente</h3>
          <div class="sw-row"><span class="row" style="gap:.7rem">${A.av(w.nick)}<span><b>${esc(w.nick)}</b><small>${esc(phone || 'Sin teléfono registrado')}</small></span></span>
            <button type="button" class="btn btn-ghost btn-sm" data-act="client">${A.ic('person')}Ver ficha</button></div>
        </section>
        <section class="drw-sec"><h3>Detalle</h3>${A.kv(rows)}</section>
        <section class="drw-sec"><h3>Estado</h3>${A.kv(state)}</section>`,
      foot: foot.join(''),
      acts: {
        client: () => A.openCustomer && A.openCustomer(tx.uid),
        approve: async (b) => {
          if (await A.busy(b, () => A.perform(tx, 'approve'))) d.close();
        },
        deliver: async (b) => {
          if (await A.busy(b, () => A.confirmDeliver(tx))) d.close();
        },
        reject: async (b) => {
          if (await A.busy(b, () => A.askReject(tx))) d.close();
        },
      },
    });
    if (isTop) loadReceipt($('[data-rcpt]', d.el), tx);
    if (!pending) reviewerName(tx.by).then((n) => {
      const s = $('[data-rev]', d.el);
      if (s) s.textContent = n;
    });
    return d;
  };

  /* ====================================================================== RESUMEN */
  const RES = { range: 30, rep: null, queue: [], recent: [] };
  const delta = (cur, prev, invert) => {
    cur = Number(cur) || 0;
    prev = Number(prev) || 0;
    if (!cur && !prev) return '';
    if (!prev) return `<span class="delta up">${A.ic('arrow_upward')}nuevo</span>`;
    const p = ((cur - prev) / prev) * 100;
    if (Math.abs(p) < 0.5) return `<span class="delta">${A.ic('trending_flat')}igual</span>`;
    const up = p > 0;
    const good = invert ? !up : up;
    return `<span class="delta ${good ? 'up' : 'down'}">${A.ic(up ? 'arrow_upward' : 'arrow_downward')}${A.pct(Math.abs(p))}</span>`;
  };
  const kpi = (o) =>
    `<${o.href ? 'a href="' + o.href + '"' : 'div'} class="kpi ${o.tone || ''}"><div class="kpi-top"><span class="kpi-ico">${A.ic(o.icon)}</span><span class="kpi-l">${esc(o.label)}</span></div><div class="kpi-v">${o.value}</div><div class="kpi-s">${o.sub || ''}</div>${o.spark || ''}</${o.href ? 'a' : 'div'}>`;

  async function loadReport() {
    if (!A.isOwner()) return;
    const to = A.today();
    const from = A.addDays(to, -(RES.range - 1));
    const r = await A.rpc('admin_report', { p_from: from, p_to: to });
    if (r.ok) RES.rep = r.data;
    return r;
  }
  const profit = (t) => (Number(t.sales_with_cost) || 0) - (Number(t.cost) || 0);

  function paintKpis(view) {
    const s = A.S.stats;
    const box = $('#res-kpis', view);
    if (!box) return;
    if (!s) {
      box.innerHTML = [1, 2, 3, 4, 5, 6].map(() => '<div class="kpi skel" style="min-height:112px"></div>').join('');
      return;
    }
    const pt = Number(s.pending_topups) || 0;
    const pp = Number(s.pending_purchases) || 0;
    const oldest = s.oldest_pending ? Date.parse(s.oldest_pending) : 0;
    const rep = RES.rep;
    const daily = rep ? rep.daily.slice(-14) : [];
    const tiles = [
      kpi({ icon: 'inbox', label: 'Por atender', value: A.num(pt + pp), tone: pt + pp ? 'warn' : 'ok', href: '#/solicitudes', sub: pt + pp ? `${pt} ${pt === 1 ? 'recarga' : 'recargas'} · ${pp} ${pp === 1 ? 'pedido' : 'pedidos'}` : 'Todo al día' }),
      kpi({ icon: 'shopping_bag', label: 'Ventas de hoy', value: A.amt(s.sales_today), href: '#/movimientos', sub: `${A.num(s.sales_today_count)} ${Number(s.sales_today_count) === 1 ? 'pedido' : 'pedidos'}`, spark: daily.length ? A.charts.spark(daily.map((d) => d.sales), 'c1') : '' }),
      kpi({ icon: 'account_balance_wallet', label: 'Recargado hoy', value: A.amt(s.topups_today), sub: 'recargas acreditadas', spark: daily.length ? A.charts.spark(daily.map((d) => d.topups), 'c3') : '' }),
      A.isOwner() && rep
        ? kpi({
            icon: 'savings',
            label: `Ganancia · ${RES.range} días`,
            value: A.amt(profit(rep.totals)),
            tone: profit(rep.totals) < 0 ? 'danger' : '',
            href: '#/ganancias',
            sub: `${Number(rep.totals.sales_with_cost) ? 'margen ' + A.pct((profit(rep.totals) / Number(rep.totals.sales_with_cost)) * 100) : 'carga los costos'} ${delta(profit(rep.totals), profit(rep.prev))}`,
          })
        : kpi({ icon: 'hourglass_top', label: 'Espera más larga', value: oldest ? esc(A.waitText(oldest)) : '—', tone: oldest ? A.waitTone(oldest) : '', sub: oldest ? 'la solicitud más antigua' : 'nadie esperando' }),
      kpi({ icon: 'group', label: 'Clientes', value: A.num(s.customers), href: '#/clientes', sub: rep ? `+${A.num(rep.totals.new_customers)} en ${RES.range} días` : 'registrados' }),
      kpi({ icon: 'account_balance', label: 'Saldo en billeteras', value: A.amt(s.balance_total), sub: 'dinero de clientes en la tienda' }),
    ];
    box.innerHTML = tiles.join('');
  }

  function paintHero(view) {
    const s = A.S.stats;
    const box = $('#res-hero', view);
    if (!box || !s) return;
    const n = (Number(s.pending_topups) || 0) + (Number(s.pending_purchases) || 0);
    const oldest = s.oldest_pending ? Date.parse(s.oldest_pending) : 0;
    const extra = (Number(s.pending_redemptions) || 0) + (Number(s.pending_reviews) || 0);
    box.innerHTML = `<div>
        <h2>${A.greet()}, ${esc(A.S.nick || 'equipo')} 👋</h2>
        <p>${
          n
            ? `Hay <b>${n} ${n === 1 ? 'solicitud esperando' : 'solicitudes esperando'}</b>${oldest ? `; la más antigua lleva ${esc(A.waitText(oldest))}` : ''}. Atenderlas rápido es lo que más le gusta a tus clientes.`
            : 'Todo al día: no hay recargas ni pedidos esperando ahora mismo. Buen momento para revisar precios y promos.'
        }${extra ? ` También tienes ${extra} ${extra === 1 ? 'cosa' : 'cosas'} más por revisar (canjes o reseñas).` : ''}</p>
        <a class="btn ${n ? 'btn-ice' : 'btn-ghost'}" href="#/${n ? 'solicitudes' : 'movimientos'}">${A.ic(n ? 'inbox' : 'receipt_long')}${n ? 'Atender ahora' : 'Ver movimientos'}</a>
      </div><img src="img/mascota-sm.webp" alt="" width="118" height="118">`;
  }

  function paintQueue(view) {
    const box = $('#res-queue', view);
    if (!box) return;
    const list = RES.queue.slice(0, 5);
    box.innerHTML = list.length
      ? `<div class="tl">${list
          .map((tx) => {
            const t = A.waitTone(tx.ts);
            return `<button type="button" class="tl-row" data-act="tx" data-id="${esc(tx.id)}" style="width:100%;text-align:left">
              <span class="ico-sq ${t || ''}">${A.ic(A.tx.icon(tx))}</span>
              <span><b>${esc(tx.type === 'topup' ? 'Recarga de ' + A.pen(tx.amount) : tx.title)}</b><small>${esc(tx.who.nick)} · ${esc(tx.type === 'topup' ? tx.method : 'ID ' + tx.playerId)}</small></span>
              <span class="chip ${t}">${A.ic('schedule')}${esc(A.waitText(tx.ts))}</span></button>`;
          })
          .join('')}</div>${RES.queue.length > 5 ? `<div class="card-f"><a class="btn btn-ghost btn-sm" href="#/solicitudes">Ver las ${RES.queue.length} solicitudes</a></div>` : ''}`
      : `<div class="card-b">${A.empty('task_alt', 'Todo al día', 'No hay recargas ni pedidos esperando.')}</div>`;
  }
  function paintRecent(view) {
    const box = $('#res-recent', view);
    if (!box) return;
    box.innerHTML = RES.recent.length ? `<div class="tl">${RES.recent.map((t) => A.tx.row(t, true)).join('')}</div>` : `<div class="card-b">${A.empty('receipt_long', 'Aún no hay movimientos', 'Cuando alguien recargue o compre, aparecerá aquí.')}</div>`;
  }
  function paintCharts(view) {
    const rep = RES.rep;
    const host = $('#res-chart', view);
    if (!host || !rep) return;
    const x = rep.daily.map((d) => d.day);
    A.charts.line(host, {
      x,
      xlabel: A.dayShort,
      xfull: (d) => A.dayLabel(d, true),
      fmt: (v) => A.pen(v),
      label: 'Ventas y recargas por día',
      series: [
        { id: 'sales', name: 'Ventas', cls: 'c1', area: true, data: rep.daily.map((d) => Number(d.sales)) },
        { id: 'topups', name: 'Recargas', cls: 'c3', data: rep.daily.map((d) => Number(d.topups)) },
      ],
    });
    const sold = $('#res-top', view);
    if (sold) {
      const rows = rep.by_item.slice(0, 5).map((r) => {
        const [name] = A.itemName(r);
        return { label: name, sub: `${A.num(r.orders)} ${Number(r.orders) === 1 ? 'pedido' : 'pedidos'}`, value: Number(r.sales) };
      });
      sold.innerHTML = A.charts.hbars(rows, { empty: 'Aún no hay ventas en este período.' });
    }
    const cus = $('#res-cus', view);
    if (cus) {
      cus.innerHTML = A.charts.hbars(
        rep.top_customers.slice(0, 5).map((c) => ({ label: c.nick, sub: `${A.num(c.orders)} ${Number(c.orders) === 1 ? 'pedido' : 'pedidos'}`, value: Number(c.sales) })),
        { cls: 'c3', empty: 'Aún no hay compras en este período.' }
      );
    }
  }

  async function loadResumen(view, alive) {
    const jobs = [A.tx.queue(), A.tx.recent(8), loadReport(), A.S.stats ? null : A.loadStats()];
    const [q, rc] = await Promise.all(jobs);
    if (!alive()) return;
    if (q.ok) RES.queue = q.list;
    if (rc.ok) RES.recent = rc.list;
    paintHero(view);
    paintKpis(view);
    paintQueue(view);
    paintRecent(view);
    if (A.isOwner()) paintCharts(view);
  }

  A.section({
    id: 'resumen',
    title: 'Resumen',
    icon: 'space_dashboard',
    group: 'Principal',
    keys: 'inicio portada dashboard panel',
    mount(view, params, alive) {
      const owner = A.isOwner();
      view.innerHTML = `
        <div class="stack">
          <section class="hero" id="res-hero"><div><h2>${A.greet()}, ${esc(A.S.nick || 'equipo')} 👋</h2><p>Preparando tu resumen…</p></div><img src="img/mascota-sm.webp" alt="" width="118" height="118"></section>
          <div class="kpis" id="res-kpis"></div>
          ${
            owner
              ? `<section class="card"><div class="card-h"><div class="card-t">${A.ic('show_chart')}Ventas y recargas<small>por día</small></div>
                  <div class="pills" id="res-range" role="group" aria-label="Período">${[7, 30, 90].map((d) => `<button type="button" data-d="${d}" class="${d === RES.range ? 'active' : ''}">${d} días</button>`).join('')}</div></div>
                  <div class="card-b"><div id="res-chart" style="min-height:300px">${A.spin('Cargando la gráfica…')}</div></div></section>`
              : ''
          }
          <div class="cols-2">
            <section class="card"><div class="card-h"><div class="card-t">${A.ic('inbox')}Para atender ahora</div><a class="btn btn-text btn-sm" href="#/solicitudes">Ver todo</a></div><div id="res-queue" class="card-b flush">${A.spin()}</div></section>
            <section class="card"><div class="card-h"><div class="card-t">${A.ic('history')}Últimos movimientos</div><a class="btn btn-text btn-sm" href="#/movimientos">Ver todo</a></div><div id="res-recent" class="card-b flush">${A.spin()}</div></section>
          </div>
          ${
            owner
              ? `<div class="cols-2">
                  <section class="card"><div class="card-h"><div class="card-t">${A.ic('emoji_events')}Lo más vendido</div></div><div class="card-b" id="res-top">${A.spin()}</div></section>
                  <section class="card"><div class="card-h"><div class="card-t">${A.ic('workspace_premium')}Mejores clientes</div></div><div class="card-b" id="res-cus">${A.spin()}</div></section>
                </div>`
              : ''
          }
          <section><div class="lbl" style="margin:0 0 .6rem .2rem">Accesos rápidos</div><div class="kpis" id="res-quick"></div></section>
        </div>`;
      const quick = owner
        ? [
            ['sell', 'Precios', 'Cambia lo que cuesta cada producto', '#/catalogo'],
            ['local_fire_department', 'Promo del día', 'Un precio especial por unas horas', '#/promo'],
            ['confirmation_number', 'Cupones', 'Crea códigos de descuento', '#/cupones'],
            ['campaign', 'Avisos', 'Una franja con un mensaje en la tienda', '#/avisos'],
            ['construction', 'Mantenimiento', 'Pausa ventas si algo falla', '#/mantenimiento'],
            ['settings', 'Ajustes', 'Pagos, contacto y límites', '#/ajustes'],
          ]
        : [
            ['group', 'Clientes', 'Busca a una persona y su saldo', '#/clientes'],
            ['rate_review', 'Reseñas', 'Aprueba lo que dicen tus clientes', '#/resenas'],
            ['redeem', 'Canjes', 'Entrega los premios por puntos', '#/canjes'],
          ];
      $('#res-quick', view).innerHTML = quick.map(([i, l, s, h]) => kpi({ icon: i, label: l, value: '', sub: s, href: h }).replace('<div class="kpi-v"></div>', '')).join('');
      A.acts(view, { tx: (b) => A.openTx(b.dataset.id) });
      const rng = $('#res-range', view);
      if (rng)
        rng.addEventListener('click', async (e) => {
          const b = e.target.closest('[data-d]');
          if (!b) return;
          RES.range = Number(b.dataset.d);
          $$('button', rng).forEach((x) => x.classList.toggle('active', x === b));
          $('#res-chart', view).innerHTML = A.spin('Cargando la gráfica…');
          await loadReport();
          if (!alive()) return;
          paintKpis(view);
          paintCharts(view);
        });
      paintHero(view);
      paintKpis(view);
      loadResumen(view, alive);
      this._view = view;
      this._alive = alive;
    },
    poll() {
      if (!this._view || !$('#res-kpis', this._view)) return;
      const view = this._view;
      paintHero(view);
      paintKpis(view);
      Promise.all([A.tx.queue(), A.tx.recent(8)]).then(([q, rc]) => {
        if (!this._alive || !this._alive()) return;
        if (q.ok) RES.queue = q.list;
        if (rc.ok) RES.recent = rc.list;
        paintQueue(view);
        paintRecent(view);
      });
    },
    tick() {
      if (this._view && $('#res-queue', this._view) && RES.queue.length) paintQueue(this._view);
    },
    txDone() {
      this.poll();
    },
    unmount() {
      this._view = null;
    },
  });

  /* ================================================================ SOLICITUDES */
  const SOL = { qf: 'all', list: [], loaded: false, err: false, busy: new Set(), sig: '' };

  function qCard(tx) {
    const isTop = tx.type === 'topup';
    const t = A.waitTone(tx.ts);
    const w = tx.who;
    const phone = A.phoneText(w);
    const wa = A.waTo(w, A.tx.waMsg(tx));
    const facts = isTop
      ? [
          ['Método', esc(tx.method)],
          ['N.º de operación', tx.op ? `<span class="num">${esc(tx.op)}</span>${A.copyBtn(tx.op)}` : '—'],
          ['Puntos al acreditar', `+${A.num(tx.points)}`],
        ]
      : [
          ['ID de jugador', `<span class="num">${esc(tx.playerId)}</span>${A.copyBtn(tx.playerId)}`],
          ['Nick en el juego', esc(tx.nick || '—')],
          tx.coupon ? ['Cupón', esc(tx.coupon)] : ['Pagó con', esc(tx.method)],
        ];
    const waBtn = wa ? `<a class="btn btn-ghost btn-sm" href="${esc(wa)}" target="_blank" rel="noopener">${A.ic('chat')}WhatsApp</a>` : '';
    const actions = isTop
      ? `<button class="btn btn-primary btn-sm" type="button" data-act="open" data-id="${esc(tx.id)}">${A.ic('receipt_long')}Ver comprobante y revisar</button>${waBtn}`
      : `<button class="btn btn-primary btn-sm" type="button" data-act="deliver" data-id="${esc(tx.id)}">${A.ic('check')}Marcar entregado</button>
         <button class="btn btn-ghost btn-sm" type="button" data-act="reject" data-id="${esc(tx.id)}">${A.ic('undo')}Rechazar</button>
         ${waBtn}<span class="grow"></span>
         <button class="icon-btn" type="button" data-act="open" data-id="${esc(tx.id)}" aria-label="Ver detalle">${A.ic('open_in_new')}</button>`;
    return `<article class="q-card ${t} ${SOL.busy.has(tx.id) ? 'is-busy' : ''}" data-id="${esc(tx.id)}" data-ts="${tx.ts}">
      <header class="q-head">
        <span class="ico-sq ${t}">${A.ic(A.tx.icon(tx))}</span>
        <div class="q-title"><b>${isTop ? `Recarga de ${A.amt(tx.amount)}` : `${esc(tx.title)} · ${A.amt(-tx.amount)}`}</b><small>${esc(tx.id)} · ${isTop ? esc(tx.method) : 'Pedido pagado con saldo'}</small></div>
        <span class="chip ${t}" data-wait>${A.ic('schedule')}<span>${esc(A.waitText(tx.ts))}</span></span>
      </header>
      <div class="q-who"><span>${A.ic('person')}<b>${esc(w.nick)}</b></span>${phone ? `<span>${A.ic('call')}${esc(phone)}</span>` : '<span class="tiny">Sin teléfono registrado</span>'}</div>
      <dl class="q-facts">${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
      <footer class="q-actions">${actions}</footer>
    </article>`;
  }

  function paintSol(view, force) {
    const box = $('#sol-body', view);
    if (!box) return;
    if (!SOL.loaded) {
      SOL.sig = '';
      box.innerHTML = SOL.err ? A.empty('cloud_off', 'No se pudo cargar lo pendiente', 'Revisa tu conexión: seguimos intentando solos cada pocos segundos.') : A.spin('Cargando lo pendiente…');
      return;
    }
    const all = SOL.list;
    const nT = all.filter((t) => t.type === 'topup').length;
    const nP = all.length - nT;
    const list = SOL.qf === 'all' ? all : all.filter((t) => t.type === SOL.qf);
    const sig = SOL.qf + '|' + all.length + '|' + nT + '|' + list.map((t) => t.id).join(',') + '|' + [...SOL.busy].join(',');
    if (!force && sig === SOL.sig) return;
    SOL.sig = sig;
    const pill = (k, l, n) => `<button type="button" data-qf="${k}" class="${SOL.qf === k ? 'active' : ''}">${l} <span class="n ${n ? '' : 'zero'}">${n}</span></button>`;
    const s = A.S.stats || {};
    const more = [];
    if (Number(s.pending_redemptions)) more.push(`<a class="chip warn" href="#/canjes">${A.ic('redeem')}${s.pending_redemptions} ${Number(s.pending_redemptions) === 1 ? 'canje por entregar' : 'canjes por entregar'}</a>`);
    if (Number(s.pending_reviews)) more.push(`<a class="chip warn" href="#/resenas">${A.ic('rate_review')}${s.pending_reviews} ${Number(s.pending_reviews) === 1 ? 'reseña por aprobar' : 'reseñas por aprobar'}</a>`);
    box.innerHTML = `
      <div class="bar" style="margin-bottom:1rem">
        <div class="pills" role="group" aria-label="Filtrar lo pendiente">${pill('all', 'Todo', all.length)}${pill('topup', 'Recargas', nT)}${pill('purchase', 'Pedidos', nP)}</div>
        <span class="grow"></span>${more.join('')}
        <span class="tiny">Arriba, lo que lleva más tiempo esperando</span>
      </div>
      ${
        list.length
          ? `<div class="q-list">${list.map(qCard).join('')}</div>`
          : `<div class="card"><div class="card-b">${A.empty('task_alt', 'Todo al día', 'No hay recargas ni pedidos esperando ahora mismo. Esta lista se actualiza sola cada pocos segundos.')}</div></div>`
      }`;
  }
  async function loadSol(view, alive) {
    const r = await A.tx.queue();
    if (alive && !alive()) return;
    if (r.ok) {
      SOL.list = r.list;
      SOL.loaded = true;
      SOL.err = false;
    } else {
      SOL.err = true;
    }
    paintSol(view);
  }

  A.section({
    id: 'solicitudes',
    title: 'Solicitudes',
    icon: 'inbox',
    group: 'Principal',
    badge: true,
    keys: 'pendientes recargas pedidos entregar revisar atender comprobantes',
    mount(view, params, alive) {
      SOL.loaded = false;
      SOL.err = false;
      SOL.sig = '';
      view.innerHTML = `${A.head('Solicitudes', 'Las recargas por revisar y los pedidos por entregar. Lo que apruebes aquí se refleja al instante en la cuenta de cada persona.')}<div id="sol-body"></div>`;
      this._view = view;
      this._alive = alive;
      paintSol(view, true);
      loadSol(view, alive);
      A.acts(view, {
        open: (b) => {
          const tx = SOL.list.find((t) => t.id === b.dataset.id);
          if (tx) A.openTx(tx);
        },
        deliver: async (b) => {
          const tx = SOL.list.find((t) => t.id === b.dataset.id);
          if (tx) this._act(tx, () => A.confirmDeliver(tx));
        },
        reject: async (b) => {
          const tx = SOL.list.find((t) => t.id === b.dataset.id);
          if (tx) this._act(tx, () => A.askReject(tx));
        },
      });
      view.addEventListener('click', (e) => {
        const f = e.target.closest('[data-qf]');
        if (!f) return;
        SOL.qf = f.dataset.qf;
        paintSol(view, true);
      });
    },
    async _act(tx, fn) {
      SOL.busy.add(tx.id);
      paintSol(this._view, true);
      try {
        await fn();
      } finally {
        SOL.busy.delete(tx.id);
        paintSol(this._view, true);
      }
    },
    poll() {
      if (this._view && $('#sol-body', this._view)) loadSol(this._view, this._alive);
    },
    tick() {
      if (!this._view) return;
      $$('.q-card[data-ts]', this._view).forEach((c) => {
        const ts = Number(c.dataset.ts);
        const t = A.waitTone(ts);
        c.classList.remove('warn', 'danger');
        if (t) c.classList.add(t);
        const chip = $('[data-wait]', c);
        if (chip) {
          chip.classList.remove('warn', 'danger');
          if (t) chip.classList.add(t);
          chip.lastElementChild.textContent = A.waitText(ts);
        }
      });
    },
    txDone(tx) {
      SOL.list = SOL.list.filter((t) => t.id !== tx.id);
      if (this._view) paintSol(this._view, true);
    },
    unmount() {
      this._view = null;
    },
  });

  /* ================================================================ MOVIMIENTOS */
  const MOV = { type: 'all', status: 'all', q: '', from: '', to: '', uid: '', uname: '', page: 0, list: [], more: false, loading: false, err: '', tok: 0 };

  function movQuery() {
    let qb = sb.from('transactions').select(A.tx.COLS).order('created_at', { ascending: false }).order('id', { ascending: false });
    if (MOV.type !== 'all') qb = qb.eq('type', MOV.type);
    if (MOV.status !== 'all') qb = qb.eq('status', MOV.status);
    if (MOV.uid) qb = qb.eq('user_id', MOV.uid);
    if (MOV.from) qb = qb.gte('created_at', `${MOV.from}T00:00:00-05:00`);
    if (MOV.to) qb = qb.lt('created_at', `${A.addDays(MOV.to, 1)}T00:00:00-05:00`);
    const q = A.clean(MOV.q);
    if (q) qb = qb.or(['id', 'code', 'player_id', 'op', 'nick', 'method', 'coupon'].map((c) => `${c}.ilike.*${q}*`).join(','));
    return qb;
  }
  function movRow(tx) {
    const t = A.tx.tone(tx);
    return `<tr data-act="open" data-id="${esc(tx.id)}">
      <td class="p"><div class="cell"><span class="ico-sq ${t}">${A.ic(A.tx.icon(tx))}</span><div><b>${esc(tx.type === 'topup' ? 'Recarga de saldo' : tx.title)}</b><small>${esc(tx.id)}${tx.type === 'purchase' ? ' · ID ' + esc(tx.playerId) : tx.op ? ' · op. ' + esc(tx.op) : ''}</small></div></div></td>
      <td data-label="Cliente">${esc(tx.who.nick)}</td>
      <td data-label="Método" class="hide-m">${esc(tx.method)}</td>
      <td data-label="Fecha">${esc(A.date(tx.ts))}</td>
      <td class="r end" data-label="Monto"><b class="num ${tx.type === 'topup' || (tx.type === 'adjust' && tx.amount > 0) ? 'pos' : ''}">${tx.type === 'adjust' && !tx.amount ? esc(A.tx.signed(tx)) : `<span class="amt">${esc(A.tx.signed(tx))}</span>`}</b></td>
      <td class="c" data-label="Estado"><span class="chip ${t}">${A.tx.label(tx)}</span></td>
    </tr>`;
  }
  function paintMov(view) {
    const body = $('#mov-body', view);
    if (!body) return;
    const ctx = $('#mov-ctx', view);
    ctx.innerHTML = MOV.uid
      ? `<span class="tiny">Mostrando solo lo de</span> <span class="chip">${A.ic('person')}${esc(MOV.uname || 'cliente')}<button type="button" data-act="clear-uid" aria-label="Quitar el filtro de cliente" style="display:inline-grid;margin-left:.2rem">${A.ic('close')}</button></span>`
      : '';
    if (MOV.loading && !MOV.list.length) body.innerHTML = A.spin('Cargando movimientos…');
    else if (MOV.err && !MOV.list.length) body.innerHTML = A.empty('cloud_off', 'No se pudieron cargar', A.err(MOV.err));
    else if (!MOV.list.length) body.innerHTML = A.empty('search_off', 'Sin resultados', 'Prueba con otro filtro o con otra búsqueda.');
    else body.innerHTML = `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Movimiento</th><th>Cliente</th><th>Método</th><th>Fecha</th><th class="r">Monto</th><th class="c">Estado</th></tr></thead><tbody>${MOV.list.map(movRow).join('')}</tbody></table></div>`;
    const more = $('#mov-more', view);
    more.classList.toggle('hidden', !MOV.more);
    more.disabled = MOV.loading;
  }
  async function loadMov(view, reset) {
    if (reset) Object.assign(MOV, { page: 0, list: [], more: false });
    const tok = ++MOV.tok;
    MOV.loading = true;
    MOV.err = '';
    paintMov(view);
    const r = await A.run(movQuery().range(MOV.page * PAGE, MOV.page * PAGE + PAGE));
    if (tok !== MOV.tok) return;
    MOV.loading = false;
    if (!r.ok) MOV.err = r.reason;
    else {
      const rows = r.data.map(A.tx.map);
      MOV.more = rows.length > PAGE;
      MOV.list = MOV.list.concat(rows.slice(0, PAGE));
    }
    if ($('#mov-body', view)) paintMov(view);
  }
  async function exportMov(btn) {
    await A.busy(btn, async () => {
      btn.innerHTML = `<span class="spinner" style="width:18px;height:18px"></span>Preparando…`;
      const all = [];
      let ok = true;
      for (let i = 0; i < 5; i++) {
        const r = await A.run(movQuery().range(i * 1000, i * 1000 + 999));
        if (!r.ok) {
          ok = false;
          ui.toast(A.err(r.reason), 'err');
          break;
        }
        all.push(...r.data);
        if (r.data.length < 1000) break;
      }
      btn.innerHTML = `${A.ic('download')}Exportar CSV`;
      if (!ok) return;
      if (!all.length) return ui.toast('No hay movimientos con estos filtros para exportar.', 'info');
      const fmt = (iso) => A.toInput(iso).replace('T', ' ');
      A.csv(
        `vodka-movimientos-${A.today()}.csv`,
        ['Fecha (hora de Perú)', 'ID', 'Tipo', 'Estado', 'Cliente', 'Teléfono', 'Detalle', 'ID de jugador', 'Nick en el juego', 'Método', 'N.º de operación', 'Cupón', 'Monto (S/)', 'Puntos', 'Código', 'Nota'],
        all.map((r) => {
          const tx = A.tx.map(r);
          return [fmt(r.created_at), tx.id, A.tx.kind(tx), A.tx.label(tx), tx.who.nick, A.phoneText(tx.who), tx.title, tx.playerId, tx.nick, tx.method, tx.op, tx.coupon, tx.amount.toFixed(2), tx.points || '', tx.code, tx.note];
        })
      );
      ui.toast(`Se exportaron ${all.length} movimientos.`, 'ok');
    });
  }

  A.section({
    id: 'movimientos',
    title: 'Movimientos',
    icon: 'receipt_long',
    group: 'Principal',
    keys: 'historial recargas pedidos ventas exportar csv buscar',
    mount(view, params) {
      Object.assign(MOV, { type: params.type || 'all', status: params.status || 'all', q: '', from: '', to: '', uid: params.uid || '', uname: params.name || '', page: 0, list: [], more: false, loading: false, err: '' });
      view.innerHTML = `${A.head('Movimientos', 'Todas las recargas, pedidos y ajustes. Toca uno para ver el detalle, el comprobante y quién lo revisó.', `<button class="btn btn-ghost btn-sm" type="button" data-act="export">${A.ic('download')}Exportar CSV</button>`)}
        <div class="stack">
          <div class="bar">
            <div class="pills" id="mov-type" role="group" aria-label="Tipo de movimiento">
              ${[['all', 'Todo'], ['topup', 'Recargas'], ['purchase', 'Pedidos'], ['adjust', 'Ajustes']].map(([k, l]) => `<button type="button" data-t="${k}" class="${MOV.type === k ? 'active' : ''}">${l}</button>`).join('')}
            </div>
            <div class="input-icon"><span class="material-icons-round">search</span>
              <input class="input" id="mov-q" type="search" autocomplete="off" maxlength="40" placeholder="ID, código, ID de jugador u operación…" aria-label="Buscar movimientos"></div>
          </div>
          <div class="bar">
            <select class="select" id="mov-status" aria-label="Filtrar por estado">
              ${[['all', 'Todos los estados'], ['pending', 'Por atender'], ['ok', 'Acreditadas / entregadas'], ['rejected', 'Rechazadas']].map(([k, l]) => `<option value="${k}"${MOV.status === k ? ' selected' : ''}>${l}</option>`).join('')}
            </select>
            <label class="tiny" for="mov-from">Desde</label><input class="input" id="mov-from" type="date" aria-label="Desde">
            <label class="tiny" for="mov-to">Hasta</label><input class="input" id="mov-to" type="date" aria-label="Hasta">
            <span id="mov-ctx" class="row" style="gap:.4rem"></span>
          </div>
          <section class="card"><div class="card-b flush" id="mov-body"></div></section>
          <div class="more-wrap" style="padding:0"><button class="btn btn-ghost hidden" id="mov-more" type="button" data-act="more">Ver más movimientos</button></div>
        </div>`;
      $('#mov-type', view).addEventListener('click', (e) => {
        const b = e.target.closest('[data-t]');
        if (!b) return;
        $$('#mov-type button', view).forEach((x) => x.classList.toggle('active', x === b));
        MOV.type = b.dataset.t;
        loadMov(view, true);
      });
      $('#mov-status', view).addEventListener('change', (e) => {
        MOV.status = e.target.value;
        loadMov(view, true);
      });
      $('#mov-q', view).addEventListener(
        'input',
        A.debounce((e) => {
          MOV.q = e.target.value;
          loadMov(view, true);
        }, 350)
      );
      ['from', 'to'].forEach((k) =>
        $(`#mov-${k}`, view).addEventListener('change', (e) => {
          MOV[k] = e.target.value;
          loadMov(view, true);
        })
      );
      A.acts(view, {
        open: (b) => {
          const tx = MOV.list.find((t) => t.id === b.dataset.id);
          if (tx) A.openTx(tx);
        },
        more: () => {
          MOV.page++;
          loadMov(view, false);
        },
        'clear-uid': () => {
          MOV.uid = '';
          MOV.uname = '';
          loadMov(view, true);
        },
        export: (b) => exportMov(b),
      });
      this._view = view;
      loadMov(view, true);
    },
    txDone(tx, data) {
      const i = MOV.list.findIndex((t) => t.id === tx.id);
      if (i >= 0 && data) {
        MOV.list[i] = Object.assign(A.tx.map(data), { who: MOV.list[i].who });
        if (this._view) paintMov(this._view);
      }
    },
    unmount() {
      this._view = null;
    },
  });
})();
