/* ==========================================================================
   VODKA STORE · admin/s-clients.js
   Clientes (lista + ficha con saldo, nota, bloqueo y revendedor) · Revendedores ·
   Reseñas (aprobar, ocultar, responder) · Canjes de puntos (entregas y premios).
   ========================================================================== */
(function () {
  'use strict';
  const A = window.ADM;
  const V = A.V;
  const { esc, ui, $, $$ } = A;
  const PAGE = 25;

  /* ============================================================ ficha de un cliente */
  const afterChange = { fn: null }; // la lista de clientes se vuelve a leer si está abierta

  A.tierDialog = async (c) => {
    const v = await A.form({
      icon: 'storefront',
      title: 'Revendedor',
      sub: `Un revendedor compra con un descuento fijo sobre el precio de la tienda. Cliente: <b>${esc(c.nick)}</b>.`,
      body: `${A.sw({ name: 'on', label: 'Es revendedor', sub: 'Se le aplica el descuento en cada compra', checked: c.tier === 'revendedor' })}
        ${A.fld({ name: 'pct', label: 'Descuento (%)', value: c.reseller_pct || 10, attrs: 'inputmode="numeric"', hint: 'De 1 a 50. Se aplica antes de cualquier cupón.', full: true })}`,
      ok: 'Guardar',
      validate: (x) => {
        if (!x.on) return '';
        const n = A.parseInt(x.pct);
        return n === null || Number.isNaN(n) || n < 1 || n > 50 ? 'Escribe un descuento entero entre 1 y 50.' : '';
      },
    });
    if (!v) return null;
    const pct = v.on ? A.parseInt(v.pct) : 0;
    const r = await A.rpc('admin_set_tier', { p_uid: c.id, p_tier: v.on ? 'revendedor' : 'cliente', p_pct: pct });
    if (!r.ok) {
      ui.toast(A.err(r.reason), 'err');
      return null;
    }
    ui.toast(v.on ? `${c.nick} ahora es revendedor (−${pct} %)` : `${c.nick} vuelve a ser cliente normal`, 'ok');
    return r.data;
  };

  A.openCustomer = async (uid) => {
    let c = null;
    let recent = [];
    let d = null;

    const render = () => {
      const w = A.waTo(c, `Hola ${c.nick} 👋 Te escribe el equipo de ${A.brand}. `);
      const chips = [
        c.tier === 'revendedor' ? A.chip(`Revendedor −${c.reseller_pct} %`, '', 'storefront') : '',
        c.blocked ? A.chip('Bloqueado', 'danger', 'block') : '',
        !c.email_confirmed ? A.chip('Correo sin confirmar', 'warn', 'mark_email_unread') : '',
        Number(c.pending) ? A.chip(`${c.pending} por atender`, 'warn', 'schedule') : '',
      ].filter(Boolean);
      d.head(c.nick, c.email, A.av(c.nick, 'lg'));
      const phone = A.phoneText(c);
      d.html(
        `${chips.length ? `<div class="row wrap" style="gap:.4rem">${chips.join('')}</div>` : ''}
        ${c.blocked ? `<div class="callout danger">${A.ic('block')}<span>Esta cuenta está <b>bloqueada</b>: no puede comprar, recargar ni canjear puntos.</span></div>` : ''}
        <div class="mini">
          <div><small>Saldo</small><b>${A.amt(c.balance)}</b></div>
          <div><small>Puntos</small><b>${A.num(c.points)}</b></div>
          <div><small>Pedidos</small><b>${A.num(c.orders)}</b></div>
          <div><small>Gastado</small><b>${A.amt(c.spent)}</b></div>
          <div><small>Recargado</small><b>${A.amt(c.topups)}</b></div>
          <div><small>Última compra</small><b style="font-size:.95rem">${c.last_order ? esc(A.ago(Date.parse(c.last_order))) : '—'}</b></div>
        </div>
        <section class="drw-sec"><h3>Datos</h3>${A.kv([
          ['Teléfono', phone ? esc(phone) + A.copyBtn(phone) : '—'],
          ['ID de Free Fire', c.ff_id ? esc(c.ff_id) + A.copyBtn(c.ff_id) : '—'],
          ['Nick en el juego', esc(c.ff_nick || '—')],
          ['Se registró', esc(A.dateFull(Date.parse(c.created_at)))],
          ['Último acceso', c.last_sign_in ? esc(A.ago(Date.parse(c.last_sign_in))) : '—'],
          ['Cupones usados', A.num(c.coupons_used)],
        ])}</section>
        <section class="drw-sec"><h3>Nota interna <span class="tiny" style="text-transform:none;letter-spacing:0">(la persona no la ve)</span></h3>
          <textarea class="textarea" id="cu-note" maxlength="500" placeholder="Ej.: compra siempre de noche, prefiere Yape…" style="min-height:76px">${esc(c.note || '')}</textarea>
          <div class="row" style="justify-content:space-between"><span class="tiny"><span data-n>${(c.note || '').length}</span>/500</span><button class="btn btn-ghost btn-sm" type="button" data-act="note" disabled>${A.ic('save')}Guardar nota</button></div>
        </section>
        <section class="drw-sec"><h3>Últimos movimientos</h3>${
          recent.length ? `<div class="card"><div class="tl">${recent.map((t) => A.tx.row(t, false)).join('')}</div></div>` : '<p class="tiny">Todavía no tiene movimientos.</p>'
        }</section>`,
        `${A.waBtn(w)}
        <button class="btn btn-ghost" type="button" data-act="moves">${A.ic('receipt_long')}Movimientos</button>
        ${A.isOwner() ? `<button class="btn btn-ghost" type="button" data-act="adjust">${A.ic('tune')}Ajustar saldo</button><button class="btn btn-ghost" type="button" data-act="tier">${A.ic('storefront')}Revendedor</button>` : ''}
        <button class="btn ${c.blocked ? 'btn-primary' : 'btn-ghost'}" type="button" data-act="block">${A.ic(c.blocked ? 'lock_open' : 'block')}${c.blocked ? 'Desbloquear' : 'Bloquear'}</button>`
      );
      const ta = $('#cu-note', d.el);
      const btn = $('[data-act="note"]', d.el);
      ta.addEventListener('input', () => {
        btn.disabled = ta.value.trim() === (c.note || '').trim();
        $('[data-n]', d.el).textContent = ta.value.length;
      });
    };
    const load = async () => {
      const [det, rec] = await Promise.all([A.rpc('admin_customer_detail', { p_uid: uid }), A.tx.recent(5, uid)]);
      if (d.closed) return false;
      if (!det.ok) {
        d.html(A.empty('error_outline', 'No pudimos abrir la ficha', A.err(det.reason)), '');
        return false;
      }
      c = det.data;
      recent = rec.ok ? rec.list : [];
      render();
      return true;
    };
    const reloadAll = async () => {
      await load();
      if (afterChange.fn) afterChange.fn();
      A.poll(true);
    };

    d = A.drawer({
      title: 'Cliente',
      sub: 'Cargando…',
      lead: A.av('?', 'lg'),
      body: A.spin('Cargando la ficha…'),
      acts: {
        tx: (b) => A.openTx(b.dataset.id),
        note: async (b) => {
          const note = $('#cu-note', d.el).value;
          const r = await A.busy(b, () => A.rpc('admin_set_customer_note', { p_uid: uid, p_note: note }));
          if (!r.ok) return ui.toast(A.err(r.reason), 'err');
          c.note = r.data.note;
          b.disabled = true;
          ui.toast('Nota guardada', 'ok');
        },
        moves: () => {
          d.close();
          A.go('movimientos', { uid, name: c.nick });
        },
        adjust: async () => {
          const v = await A.form({
            icon: 'tune',
            title: 'Ajustar saldo o puntos',
            sub: `Para <b>${esc(c.nick)}</b>. Ahora tiene ${A.pen(c.balance)} y ${A.num(c.points)} puntos.`,
            body: `<div class="field full"><label>Qué quieres hacer</label><div class="opts">
                <label class="opt"><input type="radio" name="dir" value="1" checked>${A.ic('add')}Sumar</label>
                <label class="opt"><input type="radio" name="dir" value="-1">${A.ic('remove')}Restar</label></div></div>
              ${A.fld({ name: 'amount', label: 'Monto (S/)', placeholder: '0.00', attrs: 'inputmode="decimal"' })}
              ${A.fld({ name: 'points', label: 'Puntos', placeholder: '0', attrs: 'inputmode="numeric"' })}
              ${A.fld({ type: 'textarea', name: 'reason', label: 'Motivo', full: true, req: true, hint: 'La persona lo ve en su historial como «Ajuste de saldo».', placeholder: 'Ej.: Compensación por demora en un pedido', max: 300 })}`,
            ok: 'Aplicar ajuste',
            validate: (x) => {
              const amt = x.amount.trim() ? A.parseMoney(x.amount) : 0;
              const pts = x.points.trim() ? A.parseInt(x.points) : 0;
              if (Number.isNaN(amt) || amt === null) return 'El monto no es válido (ejemplo: 5.50).';
              if (Number.isNaN(pts) || pts === null || pts < 0) return 'Los puntos tienen que ser un número entero, sin signo.';
              if (!amt && !pts) return 'Escribe un monto, unos puntos, o ambos.';
              if (amt > 10000 || pts > 1000000) return 'El ajuste es demasiado grande.';
              if (x.dir === '-1' && amt > c.balance) return `Solo tiene ${A.pen(c.balance)}: no puedes restar más.`;
              if (x.dir === '-1' && pts > c.points) return `Solo tiene ${A.num(c.points)} puntos: no puedes restar más.`;
              return x.reason.trim() ? '' : 'Escribe el motivo del ajuste.';
            },
          });
          if (!v) return;
          const dir = Number(v.dir);
          const amt = (v.amount.trim() ? A.parseMoney(v.amount) : 0) * dir;
          const pts = (v.points.trim() ? A.parseInt(v.points) : 0) * dir;
          const r = await A.rpc('admin_adjust_balance', { p_uid: uid, p_amount: amt, p_points: pts, p_reason: v.reason.trim() });
          if (!r.ok) return ui.toast(A.err(r.reason), 'err');
          ui.toast(`Listo: ahora tiene ${A.pen(r.data.balance)} y ${A.num(r.data.points)} puntos`, 'ok');
          reloadAll();
        },
        tier: async () => {
          if (await A.tierDialog(c)) reloadAll();
        },
        block: async (b) => {
          if (c.blocked) {
            const ok = await A.confirm({ icon: 'lock_open', title: '¿Desbloquear esta cuenta?', sub: `${esc(c.nick)} podrá volver a comprar, recargar y canjear puntos.`, ok: 'Sí, desbloquear' });
            if (!ok) return;
            const r = await A.busy(b, () => A.rpc('admin_set_blocked', { p_uid: uid, p_blocked: false, p_reason: null }));
            if (!r.ok) return ui.toast(A.err(r.reason), 'err');
            ui.toast('Cuenta desbloqueada', 'ok');
          } else {
            const reason = await A.ask({
              icon: 'block',
              tone: 'warn',
              title: 'Bloquear cuenta',
              sub: `<b>${esc(c.nick)}</b> no podrá comprar, recargar ni canjear puntos hasta que la desbloquees. Verá el aviso al intentarlo.`,
              label: 'Motivo (solo lo ve el equipo)',
              presets: ['Sospecha de fraude', 'Comprobantes falsos o repetidos', 'Contracargo o reclamo de pago'],
              ok: 'Bloquear cuenta',
              okIcon: 'block',
              danger: true,
            });
            if (!reason) return;
            const r = await A.busy(b, () => A.rpc('admin_set_blocked', { p_uid: uid, p_blocked: true, p_reason: reason }));
            if (!r.ok) return ui.toast(A.err(r.reason), 'err');
            ui.toast('Cuenta bloqueada', 'ok');
          }
          reloadAll();
        },
      },
    });
    load();
    return d;
  };

  /* ================================================================== CLIENTES */
  const CLI = { q: '', filter: 'all', sort: 'recent', page: 0, list: [], total: 0, loading: false, err: '', tok: 0, view: null };
  const FILTERS = [
    ['all', 'Todos'],
    ['buyers', 'Con compras'],
    ['nobuy', 'Sin compras'],
    ['balance', 'Con saldo'],
    ['resellers', 'Revendedores'],
    ['blocked', 'Bloqueados'],
  ];
  const SORTS = [
    ['recent', 'Más recientes'],
    ['spent', 'Los que más gastaron'],
    ['balance', 'Con más saldo'],
    ['active', 'Compraron hace poco'],
    ['name', 'Nombre (A-Z)'],
  ];
  function cliRow(c) {
    const chips = [c.tier === 'revendedor' ? A.chip(`−${c.reseller_pct} %`, '', 'storefront') : '', c.blocked ? A.chip('Bloqueado', 'danger') : ''].filter(Boolean).join(' ');
    return `<tr data-act="open" data-id="${esc(c.id)}">
      <td class="p"><div class="cell">${A.av(c.nick)}<div><b>${esc(c.nick)}</b><small>${esc(c.email || '')}</small></div></div></td>
      <td data-label="Teléfono" class="hide-m">${esc(A.phoneText(c) || '—')}</td>
      <td class="r" data-label="Pedidos">${A.num(c.orders)}</td>
      <td class="r" data-label="Gastado"><span class="amt">${A.pen(c.spent)}</span></td>
      <td class="r" data-label="Saldo"><b class="num amt">${A.pen(c.balance)}</b></td>
      <td data-label="Última compra" class="hide-m">${c.last_at ? esc(A.ago(Date.parse(c.last_at))) : '—'}</td>
      <td class="c end" data-label="Estado">${chips || '<span class="tiny">—</span>'}</td>
    </tr>`;
  }
  function paintCli(view) {
    const body = $('#cli-body', view);
    if (!body) return;
    $('#cli-count', view).textContent = CLI.loading && !CLI.list.length ? '' : `${A.num(CLI.total)} ${CLI.total === 1 ? 'cliente' : 'clientes'}`;
    if (CLI.loading && !CLI.list.length) body.innerHTML = A.spin('Cargando clientes…');
    else if (CLI.err && !CLI.list.length) body.innerHTML = A.empty('cloud_off', 'No se pudieron cargar', A.err(CLI.err));
    else if (!CLI.list.length) body.innerHTML = A.empty('person_search', CLI.q || CLI.filter !== 'all' ? 'Sin resultados' : 'Aún no hay clientes', CLI.q ? 'Prueba con otro nick, correo, teléfono o ID de Free Fire.' : 'Cuando alguien cree su cuenta aparecerá aquí.');
    else
      body.innerHTML = `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Cliente</th><th>Teléfono</th><th class="r">Pedidos</th><th class="r">Gastado</th><th class="r">Saldo</th><th>Última compra</th><th class="c">Estado</th></tr></thead><tbody>${CLI.list.map(cliRow).join('')}</tbody></table></div>`;
    const more = $('#cli-more', view);
    more.classList.toggle('hidden', CLI.list.length >= CLI.total);
    more.disabled = CLI.loading;
  }
  async function loadCli(view, reset) {
    if (reset) Object.assign(CLI, { page: 0, list: [] });
    const tok = ++CLI.tok;
    CLI.loading = true;
    CLI.err = '';
    paintCli(view);
    const r = await A.rpc('admin_customers', { p_q: CLI.q || null, p_filter: CLI.filter, p_sort: CLI.sort, p_limit: PAGE, p_offset: CLI.page * PAGE });
    if (tok !== CLI.tok) return;
    CLI.loading = false;
    if (!r.ok) CLI.err = r.reason;
    else {
      CLI.total = Number(r.data.total) || 0;
      CLI.list = CLI.list.concat(r.data.rows);
    }
    if ($('#cli-body', view)) paintCli(view);
  }
  A.section({
    id: 'clientes',
    title: 'Clientes',
    icon: 'group',
    group: 'Clientes',
    keys: 'personas compradores saldo bloquear nota usuarios',
    mount(view, params) {
      Object.assign(CLI, { q: params.q || '', filter: params.f || 'all', sort: 'recent', page: 0, list: [], total: 0, loading: false, err: '', view });
      view.innerHTML = `${A.head('Clientes', 'Todas las personas con cuenta en la tienda. Toca una para ver su saldo, sus pedidos, escribirle por WhatsApp, anotar algo o bloquear su cuenta.')}
        <div class="stack">
          <div class="bar">
            <div class="input-icon"><span class="material-icons-round">search</span>
              <input class="input" id="cli-q" type="search" autocomplete="off" maxlength="40" placeholder="Nick, correo, teléfono o ID de Free Fire…" value="${esc(CLI.q)}" aria-label="Buscar clientes"></div>
            <select class="select" id="cli-sort" aria-label="Ordenar">${SORTS.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select>
          </div>
          <div class="bar"><div class="pills" id="cli-f" role="group" aria-label="Filtrar clientes">${FILTERS.map(([k, l]) => `<button type="button" data-f="${k}" class="${CLI.filter === k ? 'active' : ''}">${l}</button>`).join('')}</div><span class="grow"></span><span class="tiny" id="cli-count"></span></div>
          <section class="card"><div class="card-b flush" id="cli-body"></div></section>
          <div class="more-wrap" style="padding:0"><button class="btn btn-ghost hidden" id="cli-more" type="button" data-act="more">Ver más clientes</button></div>
        </div>`;
      $('#cli-q', view).addEventListener(
        'input',
        A.debounce((e) => {
          CLI.q = e.target.value.trim();
          loadCli(view, true);
        }, 350)
      );
      $('#cli-sort', view).addEventListener('change', (e) => {
        CLI.sort = e.target.value;
        loadCli(view, true);
      });
      $('#cli-f', view).addEventListener('click', (e) => {
        const b = e.target.closest('[data-f]');
        if (!b) return;
        $$('#cli-f button', view).forEach((x) => x.classList.toggle('active', x === b));
        CLI.filter = b.dataset.f;
        loadCli(view, true);
      });
      A.acts(view, {
        open: (b) => A.openCustomer(b.dataset.id),
        more: () => {
          CLI.page++;
          loadCli(view, false);
        },
      });
      afterChange.fn = () => CLI.view && $('#cli-body', CLI.view) && loadCli(CLI.view, true);
      loadCli(view, true);
    },
    unmount() {
      CLI.view = null;
      afterChange.fn = null;
    },
  });

  /* ============================================================== REVENDEDORES */
  const RV = { list: [], loading: false, err: '' };
  async function loadRes(view) {
    RV.loading = true;
    RV.err = '';
    paintRes(view);
    const r = await A.rpc('admin_customers', { p_q: null, p_filter: 'resellers', p_sort: 'spent', p_limit: 100, p_offset: 0 });
    RV.loading = false;
    if (r.ok) RV.list = r.data.rows;
    else RV.err = r.reason;
    if ($('#res-body', view)) paintRes(view);
  }
  function paintRes(view) {
    const body = $('#res-body', view);
    if (!body) return;
    if (RV.loading && !RV.list.length) body.innerHTML = A.spin('Cargando revendedores…');
    else if (RV.err) body.innerHTML = A.empty('cloud_off', 'No se pudieron cargar', A.err(RV.err));
    else if (!RV.list.length) body.innerHTML = A.empty('storefront', 'Todavía no tienes revendedores', 'Agrega a alguien que compre seguido para darle un precio especial.');
    else
      body.innerHTML = A.table(
        [
          { h: 'Revendedor', p: true, td: (c) => `<div class="cell">${A.av(c.nick)}<div><b>${esc(c.nick)}</b><small>${esc(c.email || '')}</small></div></div>` },
          { h: 'Descuento', c: true, td: (c) => A.chip(`−${c.reseller_pct} %`, 'ok') },
          { h: 'Pedidos', r: true, td: (c) => A.num(c.orders) },
          { h: 'Gastado', r: true, td: (c) => `<b class="num amt">${A.pen(c.spent)}</b>` },
          { h: 'Última compra', hm: true, td: (c) => (c.last_at ? esc(A.ago(Date.parse(c.last_at))) : '—') },
        ],
        RV.list,
        (c) => `data-act="open" data-id="${esc(c.id)}"`
      );
  }
  A.section({
    id: 'revendedores',
    title: 'Revendedores',
    icon: 'storefront',
    group: 'Clientes',
    owner: true,
    keys: 'mayoristas descuento fijo distribuidores',
    mount(view) {
      view.innerHTML = `${A.head('Revendedores', 'Personas que compran seguido para revender. Les das un <b>descuento fijo</b> sobre el precio de la tienda y se aplica solo en cada compra (antes de cualquier cupón).', `<button class="btn btn-primary btn-sm" type="button" data-act="add">${A.ic('person_add')}Agregar revendedor</button>`)}
        <div class="stack"><div class="callout">${A.ic('info')}<span>El descuento se ve en la tienda cuando el revendedor inicia sesión, y el servidor lo calcula en cada pedido: nadie puede cambiarlo desde el navegador. Para quitarlo, abre su ficha → <b>Revendedor</b>.</span></div>
        <section class="card"><div class="card-b flush" id="res-body"></div></section></div>`;
      A.acts(view, {
        open: (b) => A.openCustomer(b.dataset.id),
        add: () => addReseller(view),
      });
      afterChange.fn = () => loadRes(view);
      loadRes(view);
    },
    unmount() {
      afterChange.fn = null;
    },
  });
  function addReseller(view) {
    let found = [];
    const d = A.drawer({
      title: 'Agregar revendedor',
      sub: 'Busca a la persona por nick, correo o teléfono',
      icon: 'person_add',
      body: `<div class="input-icon"><span class="material-icons-round">search</span><input class="input" id="rs-q" type="search" autocomplete="off" maxlength="40" placeholder="Nick, correo o teléfono…"></div><div id="rs-list" class="stack"><p class="tiny">Escribe al menos 2 letras. La persona tiene que haberse registrado antes en la tienda.</p></div>`,
      acts: {
        pick: async (b) => {
          const c = found.find((x) => x.id === b.dataset.id);
          if (!c) return;
          if (await A.tierDialog(c)) {
            d.close();
            loadRes(view);
          }
        },
      },
    });
    const input = $('#rs-q', d.el);
    input.addEventListener(
      'input',
      A.debounce(async () => {
        const q = input.value.trim();
        const box = $('#rs-list', d.el);
        if (q.length < 2) return (box.innerHTML = '<p class="tiny">Escribe al menos 2 letras.</p>');
        box.innerHTML = A.spin('Buscando…');
        const r = await A.rpc('admin_customers', { p_q: q, p_filter: 'all', p_sort: 'recent', p_limit: 8, p_offset: 0 });
        if (!r.ok) return (box.innerHTML = A.empty('cloud_off', 'No se pudo buscar', A.err(r.reason)));
        found = r.data.rows;
        box.innerHTML = found.length
          ? `<div class="card"><div class="tl">${found
              .map(
                (c) => `<button type="button" class="tl-row" data-act="pick" data-id="${esc(c.id)}" style="width:100%;text-align:left">${A.av(c.nick, 'sm')}<span><b>${esc(c.nick)}</b><small>${esc(c.email || '')}${c.tier === 'revendedor' ? ' · ya es revendedor' : ''}</small></span><span class="btn btn-ghost btn-sm">Elegir</span></button>`
              )
              .join('')}</div></div>`
          : A.empty('person_search', 'Sin resultados', 'Revisa que esa persona ya tenga cuenta en la tienda.');
      }, 300)
    );
    setTimeout(() => input.focus(), 300);
  }

  /* ================================================================== RESEÑAS */
  const REV = { status: 'pending', list: [], more: false, page: 0, loading: false, err: '' };
  const REV_PAGE = 20;
  const REV_TABS = [
    ['pending', 'Por aprobar'],
    ['approved', 'Aprobadas'],
    ['hidden', 'Ocultas'],
    ['all', 'Todas'],
  ];
  function rvCard(r) {
    const tone = { pending: 'warn', approved: 'ok', hidden: '' }[r.status];
    const lbl = { pending: 'Por aprobar', approved: 'Visible en la tienda', hidden: 'Oculta' }[r.status];
    return `<article class="rv" data-id="${esc(r.id)}">
      <div class="row-between wrap"><div class="row" style="gap:.6rem">${A.av(r.nick, 'sm')}<span><b>${esc(r.nick)}</b><br><small class="tiny">${esc(r.product)} · ${esc(A.ago(Date.parse(r.created_at)))}</small></span></div>
        <div class="row" style="gap:.5rem">${A.stars(r.rating)}<span class="chip ${tone}">${lbl}</span></div></div>
      <p class="body">${esc(r.body)}</p>
      ${r.reply ? `<div class="reply"><b>Tu respuesta:</b> ${esc(r.reply)}</div>` : ''}
      <div class="row wrap" style="gap:.5rem">
        ${r.status !== 'approved' ? `<button class="btn btn-primary btn-sm" type="button" data-act="approve" data-id="${esc(r.id)}">${A.ic('check')}Aprobar</button>` : ''}
        ${r.status !== 'hidden' ? `<button class="btn btn-ghost btn-sm" type="button" data-act="hide" data-id="${esc(r.id)}">${A.ic('visibility_off')}Ocultar</button>` : ''}
        <button class="btn btn-ghost btn-sm" type="button" data-act="reply" data-id="${esc(r.id)}">${A.ic('reply')}${r.reply ? 'Editar respuesta' : 'Responder'}</button>
        <button class="btn btn-text btn-sm" type="button" data-act="tx" data-id="${esc(r.tx_id)}">${A.ic('receipt_long')}${esc(r.tx_id)}</button>
      </div></article>`;
  }
  function paintRev(view) {
    const body = $('#rev-body', view);
    if (!body) return;
    const n = A.badge('resenas');
    $('#rev-tabs', view).innerHTML = REV_TABS.map(([k, l]) => `<button type="button" data-s="${k}" class="${REV.status === k ? 'active' : ''}">${l}${k === 'pending' ? ` <span class="n ${n ? '' : 'zero'}">${n}</span>` : ''}</button>`).join('');
    if (REV.loading && !REV.list.length) body.innerHTML = A.spin('Cargando reseñas…');
    else if (REV.err && !REV.list.length) body.innerHTML = A.empty('cloud_off', 'No se pudieron cargar', A.err(REV.err));
    else if (!REV.list.length)
      body.innerHTML = `<div class="card"><div class="card-b">${A.empty('rate_review', REV.status === 'pending' ? 'No hay reseñas por aprobar' : 'No hay reseñas aquí', 'Las personas pueden dejar una reseña después de recibir un pedido. Tú decides cuáles se muestran en la tienda.')}</div></div>`;
    else body.innerHTML = `<div class="cols-auto" style="grid-template-columns:repeat(auto-fill,minmax(min(100%,420px),1fr))">${REV.list.map(rvCard).join('')}</div>`;
    const more = $('#rev-more', view);
    more.classList.toggle('hidden', !REV.more);
    more.disabled = REV.loading;
  }
  async function loadRev(view, reset) {
    if (reset) Object.assign(REV, { page: 0, list: [], more: false });
    REV.loading = true;
    REV.err = '';
    paintRev(view);
    const r = await A.rpc('admin_reviews', { p_status: REV.status, p_limit: REV_PAGE + 1, p_offset: REV.page * REV_PAGE });
    REV.loading = false;
    if (!r.ok) REV.err = r.reason;
    else {
      REV.more = r.data.length > REV_PAGE;
      REV.list = REV.list.concat(r.data.slice(0, REV_PAGE));
    }
    if ($('#rev-body', view)) paintRev(view);
  }
  async function moderate(view, id, status, reply, msg) {
    const r = await A.rpc('admin_moderate_review', { p_id: id, p_status: status, p_reply: reply || null });
    if (!r.ok) return ui.toast(A.err(r.reason), 'err');
    ui.toast(msg, 'ok');
    A.poll(true);
    loadRev(view, true);
  }
  A.section({
    id: 'resenas',
    title: 'Reseñas',
    icon: 'rate_review',
    group: 'Clientes',
    badge: true,
    keys: 'opiniones comentarios calificaciones estrellas moderar',
    mount(view) {
      Object.assign(REV, { status: 'pending', list: [], more: false, page: 0, loading: false, err: '' });
      view.innerHTML = `${A.head('Reseñas', 'Lo que dicen tus clientes después de recibir un pedido. Solo se muestran en la tienda las que <b>apruebas</b>, con el nick tapado (ej. «Ca***»). Puedes responder públicamente.')}
        <div class="stack"><div class="pills" id="rev-tabs" role="group" aria-label="Estado de las reseñas"></div><div id="rev-body"></div>
        <div class="more-wrap" style="padding:0"><button class="btn btn-ghost hidden" id="rev-more" type="button" data-act="more">Ver más reseñas</button></div></div>`;
      $('#rev-tabs', view).addEventListener('click', (e) => {
        const b = e.target.closest('[data-s]');
        if (!b) return;
        REV.status = b.dataset.s;
        loadRev(view, true);
      });
      const find = (id) => REV.list.find((x) => x.id === id);
      A.acts(view, {
        approve: (b) => {
          const r = find(b.dataset.id);
          if (r) moderate(view, r.id, 'approved', r.reply, 'Reseña aprobada: ya se ve en la tienda');
        },
        hide: (b) => {
          const r = find(b.dataset.id);
          if (r) moderate(view, r.id, 'hidden', r.reply, 'Reseña oculta');
        },
        reply: async (b) => {
          const r = find(b.dataset.id);
          if (!r) return;
          const text = await A.ask({ icon: 'reply', title: 'Responder reseña', sub: `Se muestra debajo de la reseña de <b>${esc(r.nick)}</b> en la tienda.`, label: 'Tu respuesta', value: r.reply || '', required: false, ok: 'Guardar respuesta', placeholder: 'Gracias por tu compra 💙…', max: 300 });
          if (text === null) return;
          moderate(view, r.id, r.status === 'pending' ? 'approved' : r.status, text, text ? 'Respuesta guardada' : 'Respuesta quitada');
        },
        tx: (b) => A.openTx(b.dataset.id),
        more: () => {
          REV.page++;
          loadRev(view, false);
        },
      });
      this._view = view;
      loadRev(view, true);
    },
    poll() {
      if (this._view && $('#rev-tabs', this._view)) paintRev(this._view);
    },
    unmount() {
      this._view = null;
    },
  });

  /* ================================================================== CANJES */
  const CJ = { tab: 'pending', list: [], rewards: [], loading: false, err: '' };
  const KINDS = { balance: ['Saldo', 'account_balance_wallet'], coupon: ['Cupón', 'confirmation_number'], manual: ['Premio', 'redeem'] };
  const KIND_HELP = {
    balance: 'Se suma saldo en soles a la billetera al canjear.',
    coupon: 'Se crea un cupón de un solo uso con ese porcentaje (vale 30 días).',
    manual: 'La persona pide el premio con su ID de jugador y el equipo lo entrega a mano (aparece en «Por entregar»).',
  };
  const phoneOf = (x) => ({ cc: x.cc, phone: x.phone });
  function cjCard(d) {
    const st = { pending: ['Por entregar', 'warn'], ok: ['Entregado', 'ok'], rejected: ['Rechazado', 'danger'] }[d.status];
    const k = KINDS[d.kind] || ['Premio', 'redeem'];
    const wa = A.waTo(phoneOf(d), `Hola ${d.nick} 👋 Te escribe el equipo de ${A.brand}. Sobre tu canje «${d.reward_name}»: `);
    return `<article class="q-card ${d.status === 'pending' ? A.waitTone(Date.parse(d.created_at)) : ''}" style="border-left-color:${d.status === 'ok' ? 'var(--ok)' : d.status === 'rejected' ? 'var(--danger)' : ''}">
      <header class="q-head"><span class="ico-sq">${A.ic(k[1])}</span>
        <div class="q-title"><b>${esc(d.reward_name)}</b><small>${A.num(d.points)} puntos · ${esc(A.ago(Date.parse(d.created_at)))}</small></div>
        <span class="chip ${st[1]}">${st[0]}</span></header>
      <div class="q-who"><span>${A.ic('person')}<b>${esc(d.nick)}</b></span>${A.phoneText(d) ? `<span>${A.ic('call')}${esc(A.phoneText(d))}</span>` : ''}</div>
      <dl class="q-facts">
        <div><dt>Tipo</dt><dd>${k[0]}${d.kind === 'balance' && d.value ? ' · ' + A.pen(d.value) : d.kind === 'coupon' && d.value ? ' · ' + Number(d.value) + ' %' : ''}</dd></div>
        <div><dt>${d.kind === 'coupon' ? 'Cupón' : 'ID de jugador'}</dt><dd>${d.kind === 'coupon' ? (d.coupon ? `<span class="num">${esc(d.coupon)}</span>${A.copyBtn(d.coupon)}` : '—') : d.player_id ? `<span class="num">${esc(d.player_id)}</span>${A.copyBtn(d.player_id)}` : '—'}</dd></div>
        <div><dt>${d.note ? 'Nota' : 'Estado'}</dt><dd>${esc(d.note || st[0])}</dd></div>
      </dl>
      ${
        d.status === 'pending'
          ? `<footer class="q-actions"><button class="btn btn-primary btn-sm" type="button" data-act="ok" data-id="${d.id}">${A.ic('check')}Marcar entregado</button><button class="btn btn-ghost btn-sm" type="button" data-act="no" data-id="${d.id}">${A.ic('undo')}Rechazar y devolver puntos</button>${
              wa ? `<a class="btn btn-ghost btn-sm" href="${esc(wa)}" target="_blank" rel="noopener">${A.ic('chat')}WhatsApp</a>` : ''
            }</footer>`
          : ''
      }
    </article>`;
  }
  function rwCard(r) {
    const k = KINDS[r.kind] || KINDS.manual;
    const val = r.kind === 'balance' ? A.pen(r.value) : r.kind === 'coupon' ? `${Number(r.value)} % de descuento` : 'Lo entrega el equipo';
    return `<article class="svc" ${r.active ? '' : 'style="opacity:.6"'}>
      <div class="svc-h"><span class="ico-sq">${A.ic(k[1])}</span><div><b>${esc(r.name)}</b><p>${esc(r.description || val)}</p></div>${r.active ? '' : A.chip('Oculto', 'warn')}</div>
      <div class="mini"><div><small>Cuesta</small><b>${A.num(r.cost_points)} pts</b></div><div><small>Da</small><b style="font-size:.85rem">${esc(val)}</b></div><div><small>Stock</small><b>${r.stock == null ? '∞' : A.num(r.stock)}</b></div></div>
      <div class="row-between"><span class="tiny">${A.num(r.redeemed)} ${Number(r.redeemed) === 1 ? 'canje' : 'canjes'}</span><button class="btn btn-ghost btn-sm" type="button" data-act="edit" data-id="${esc(r.id)}">${A.ic('edit')}Editar</button></div>
    </article>`;
  }
  function paintCj(view) {
    const body = $('#cj-body', view);
    if (!body) return;
    const n = A.badge('canjes');
    const tabs = [['pending', 'Por entregar'], ['all', 'Historial']].concat(A.isOwner() ? [['rewards', 'Premios']] : []);
    $('#cj-tabs', view).innerHTML = tabs.map(([k, l]) => `<button type="button" data-t="${k}" class="${CJ.tab === k ? 'active' : ''}">${l}${k === 'pending' ? ` <span class="n ${n ? '' : 'zero'}">${n}</span>` : ''}</button>`).join('');
    $('#cj-acts', view).innerHTML = CJ.tab === 'rewards' ? `<button class="btn btn-primary btn-sm" type="button" data-act="new">${A.ic('add')}Nuevo premio</button>` : '';
    if (CJ.loading) return void (body.innerHTML = A.spin('Cargando…'));
    if (CJ.err) return void (body.innerHTML = A.empty('cloud_off', 'No se pudo cargar', A.err(CJ.err)));
    if (CJ.tab === 'rewards') {
      body.innerHTML = CJ.rewards.length
        ? `<div class="cols-auto">${CJ.rewards.map(rwCard).join('')}</div>`
        : `<div class="card"><div class="card-b">${A.empty('redeem', 'Todavía no hay premios', 'Crea el primero: por ejemplo «S/ 5 de saldo» por 500 puntos.', `<button class="btn btn-primary" type="button" data-act="new">${A.ic('add')}Crear premio</button>`)}</div></div>`;
      return;
    }
    body.innerHTML = CJ.list.length
      ? `<div class="q-list">${CJ.list.map(cjCard).join('')}</div>`
      : `<div class="card"><div class="card-b">${A.empty(CJ.tab === 'pending' ? 'task_alt' : 'redeem', CJ.tab === 'pending' ? 'No hay canjes por entregar' : 'Aún no hay canjes', 'Cuando alguien cambie sus puntos por un premio, lo verás aquí.')}</div></div>`;
  }
  async function loadCj(view) {
    CJ.loading = true;
    CJ.err = '';
    paintCj(view);
    let r;
    if (CJ.tab === 'rewards') {
      r = await A.rpc('admin_rewards');
      if (r.ok) CJ.rewards = r.data;
    } else {
      r = await A.rpc('admin_redemptions', { p_status: CJ.tab === 'pending' ? 'pending' : 'all', p_limit: 100, p_offset: 0 });
      if (r.ok) CJ.list = r.data;
    }
    CJ.loading = false;
    if (!r.ok) CJ.err = r.reason;
    if ($('#cj-body', view)) paintCj(view);
  }
  function rewardForm(r) {
    r = r || { kind: 'balance', active: true, sort: 0 };
    const isNew = !r.id;
    return A.form({
      icon: 'redeem',
      wide: true,
      title: isNew ? 'Nuevo premio' : 'Editar premio',
      sub: 'Lo que tus clientes pueden canjear con sus puntos.',
      body: `${A.fld({ name: 'name', label: 'Nombre', value: r.name || '', req: true, max: 60, placeholder: 'Ej.: S/ 5 de saldo', full: true })}
        ${A.fld({ name: 'description', label: 'Descripción (opcional)', value: r.description || '', max: 160, full: true })}
        ${A.fld({ name: 'cost_points', label: 'Puntos que cuesta', value: r.cost_points || '', req: true, attrs: 'inputmode="numeric"', placeholder: '500' })}
        ${A.fld({ type: 'select', name: 'kind', label: 'Qué recibe', value: r.kind, options: [['balance', 'Saldo en soles'], ['coupon', 'Cupón de descuento (%)'], ['manual', 'Premio que entrega el equipo']] })}
        ${A.fld({ name: 'value', label: 'Valor', value: r.value == null ? '' : Number(r.value), attrs: 'inputmode="decimal"', hint: '<span data-vh></span>' })}
        ${A.fld({ name: 'stock', label: 'Stock (vacío = sin límite)', value: r.stock == null ? '' : r.stock, attrs: 'inputmode="numeric"' })}
        ${A.fld({ name: 'sort', label: 'Orden', value: r.sort || 0, attrs: 'inputmode="numeric"' })}
        <div class="full">${A.sw({ name: 'active', label: 'Visible en la tienda', sub: 'Si lo ocultas, nadie puede canjearlo', checked: r.active !== false })}</div>`,
      ok: isNew ? 'Crear premio' : 'Guardar',
      onOpen(root, sync) {
        const upd = () => {
          const k = $('[name="kind"]', root).value;
          const v = $('[name="value"]', root);
          v.disabled = k === 'manual';
          if (k === 'manual') v.value = '';
          $('[data-vh]', root).textContent = KIND_HELP[k] + (k === 'balance' ? ' Valor: soles (hasta 1,000).' : k === 'coupon' ? ' Valor: porcentaje entero (1 a 90).' : '');
          sync();
        };
        $('[name="kind"]', root).addEventListener('change', upd);
        upd();
      },
      validate: (x) => {
        if (x.name.trim().length < 2) return 'Escribe un nombre.';
        const pts = A.parseInt(x.cost_points);
        if (pts === null || Number.isNaN(pts) || pts < 1 || pts > 1000000) return 'Los puntos tienen que ser un entero entre 1 y 1,000,000.';
        if (x.kind !== 'manual') {
          const v = A.parseMoney(x.value);
          if (v === null || Number.isNaN(v) || v <= 0) return 'Escribe el valor del premio.';
          if (x.kind === 'coupon' && (v < 1 || v > 90 || v !== Math.floor(v))) return 'El cupón es un porcentaje entero de 1 a 90.';
          if (x.kind === 'balance' && v > 1000) return 'El saldo regalado puede ser de hasta S/ 1,000.';
        }
        if (x.stock.trim()) {
          const s = A.parseInt(x.stock);
          if (Number.isNaN(s) || s < 0) return 'El stock es un entero (0 o más) o vacío.';
        }
        return '';
      },
    });
  }
  A.section({
    id: 'canjes',
    title: 'Canjes',
    icon: 'redeem',
    group: 'Clientes',
    badge: true,
    keys: 'puntos premios recompensas entregar',
    mount(view) {
      CJ.tab = 'pending';
      view.innerHTML = `${A.head('Canjes de puntos', 'Cada S/ 1 recargado suma puntos. Aquí entregas los premios que tus clientes piden con ellos' + (A.isOwner() ? ' y decides qué premios ofreces.' : '.'), '<span id="cj-acts"></span>')}
        <div class="stack"><div class="pills" id="cj-tabs" role="group" aria-label="Canjes"></div><div id="cj-body"></div></div>`;
      $('#cj-tabs', view).addEventListener('click', (e) => {
        const b = e.target.closest('[data-t]');
        if (!b) return;
        CJ.tab = b.dataset.t;
        loadCj(view);
      });
      const findD = (id) => CJ.list.find((x) => String(x.id) === String(id));
      const create = async (r) => {
        const v = await rewardForm(r);
        if (!v) return;
        const p = {
          name: v.name.trim(),
          description: v.description.trim(),
          cost_points: A.parseInt(v.cost_points),
          kind: v.kind,
          value: v.kind === 'manual' ? null : A.parseMoney(v.value),
          stock: v.stock.trim() ? A.parseInt(v.stock) : null,
          sort: A.parseInt(v.sort) || 0,
          active: v.active,
        };
        if (r && r.id) p.id = r.id;
        const res = await A.rpc('admin_save_reward', { p });
        if (!res.ok) return ui.toast(A.err(res.reason), 'err');
        ui.toast(r && r.id ? 'Premio guardado' : 'Premio creado', 'ok');
        loadCj(view);
      };
      A.acts(view, {
        new: () => create(null),
        edit: (b) => create(CJ.rewards.find((x) => x.id === b.dataset.id)),
        ok: async (b) => {
          const d = findD(b.dataset.id);
          if (!d) return;
          const yes = await A.confirm({ icon: 'redeem', title: '¿Ya entregaste el premio?', sub: `<b>${esc(d.reward_name)}</b> para <b>${esc(d.nick)}</b>${d.player_id ? ' (ID ' + esc(d.player_id) + ')' : ''}.`, ok: 'Sí, ya lo entregué', cancel: 'Todavía no' });
          if (!yes) return;
          const r = await A.busy(b, () => A.rpc('admin_review_redemption', { p_id: d.id, p_ok: true, p_note: null }));
          if (!r.ok) {
            ui.toast(A.err(r.reason), 'err');
            if (r.reason === 'already_reviewed') loadCj(view);
            return;
          }
          ui.toast('Canje entregado', 'ok');
          A.poll(true);
          loadCj(view);
        },
        no: async (b) => {
          const d = findD(b.dataset.id);
          if (!d) return;
          const note = await A.ask({
            icon: 'report',
            tone: 'warn',
            title: 'Rechazar canje',
            sub: `Se devuelven ${A.num(d.points)} puntos a <b>${esc(d.nick)}</b>.`,
            label: 'Motivo (la persona lo verá)',
            presets: ['Sin stock del premio por ahora', 'El ID de jugador no es correcto', 'No pudimos entregar este premio'],
            ok: 'Rechazar y devolver puntos',
            danger: true,
            okIcon: 'close',
          });
          if (!note) return;
          const r = await A.busy(b, () => A.rpc('admin_review_redemption', { p_id: d.id, p_ok: false, p_note: note }));
          if (!r.ok) return ui.toast(A.err(r.reason), 'err');
          ui.toast('Canje rechazado: puntos devueltos', 'ok');
          A.poll(true);
          loadCj(view);
        },
      });
      this._view = view;
      loadCj(view);
    },
    poll() {
      if (this._view && CJ.tab !== 'rewards' && $('#cj-body', this._view) && !CJ.loading) {
        const view = this._view;
        A.rpc('admin_redemptions', { p_status: CJ.tab === 'pending' ? 'pending' : 'all', p_limit: 100, p_offset: 0 }).then((r) => {
          if (r.ok && this._view === view) {
            CJ.list = r.data;
            paintCj(view);
          }
        });
      }
    },
    unmount() {
      this._view = null;
    },
  });
})();
