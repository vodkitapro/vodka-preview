/* ==========================================================================
   VODKA STORE · admin/s-system.js
   Equipo y control:
     · Equipo           quién puede entrar al panel (titular o equipo)
     · Actividad        registro de lo que se hizo en el panel (solo la titular)
     · Proveedores      a quién le compras (WhatsApp y enlace a mano)
     · Integraciones    BASE para conectar entrega automática, verificación de ID, cobros y avisos
     · API para socios  BASE: crear y revocar llaves (el servicio que las usa aún no está encendido)
   Las llaves secretas NUNCA se guardan aquí: van en Supabase → Edge Functions → Secrets.
   ========================================================================== */
(function () {
  'use strict';
  const A = window.ADM;
  const V = A.V;
  const { esc, ui, $, $$ } = A;

  const HTTPS = /^https:\/\/[^\s]+$/;
  const MAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

  /* ================================================================== EQUIPO */
  const TM = { rows: [], init: false, err: '' };
  async function loadTeam(view) {
    const r = await A.rpc('admin_team');
    TM.init = true;
    if (r.ok) {
      TM.rows = r.data;
      TM.err = '';
    } else TM.err = r.reason;
    if ($('#tm-body', view)) paintTeam(view);
  }
  function memberCard(m) {
    const me = m.user_id === A.S.uid;
    const owner = m.role === 'owner';
    const name = m.nick || m.email || 'Sin nombre';
    return `<article class="svc" data-id="${esc(m.user_id)}">
      <div class="svc-h">${A.av(name)}<div><b>${esc(name)} ${me ? A.chip('Tú', '') : ''}</b><p>${esc(m.email || '')}</p></div>${A.chip(owner ? 'Titular' : 'Equipo', owner ? 'ok' : '', owner ? 'verified_user' : 'badge')}</div>
      <div class="tiny">Con acceso desde ${esc(A.dateOnly(Date.parse(m.since)))} · ${m.last_sign_in ? 'último ingreso ' + esc(A.ago(Date.parse(m.last_sign_in))) : 'todavía no ha ingresado'}</div>
      ${
        A.isOwner()
          ? `<div class="bar"><select class="select" data-role="${esc(m.user_id)}" aria-label="Rol de ${esc(name)}" style="max-width:190px"><option value="admin"${owner ? '' : ' selected'}>Equipo</option><option value="owner"${owner ? ' selected' : ''}>Titular</option></select><span class="grow"></span>
              <button class="btn btn-ghost btn-sm" type="button" data-act="rm" data-id="${esc(m.user_id)}">${A.ic('person_remove')}Quitar acceso</button></div>`
          : ''
      }</article>`;
  }
  const ROLE_ROWS = [
    ['Atender solicitudes: aprobar recargas y entregar pedidos', 1, 1],
    ['Ver clientes, bloquearlos y dejar notas internas', 1, 1],
    ['Moderar reseñas y aprobar canjes de puntos', 1, 1],
    ['Ver el ranking del mes con nombres completos y escribirles a los ganadores', 1, 1],
    ['Mostrar u ocultar productos', 1, 1],
    ['Cambiar precios, costos y promos', 0, 1],
    ['Cupones, premios de puntos y avisos de la tienda', 0, 1],
    ['Elegir los premios del ranking y mostrar u ocultar el ranking y las compras en vivo', 0, 1],
    ['Ver ganancias y reportes', 0, 1],
    ['Ajustar saldos y puntos, y niveles de revendedor', 0, 1],
    ['Métodos de pago, contacto y mantenimiento', 0, 1],
    ['Dar o quitar acceso, ver la actividad, integraciones y API', 0, 1],
  ];
  function paintTeam(view) {
    const box = $('#tm-body', view);
    if (!box) return;
    if (!TM.init) return void (box.innerHTML = A.spin('Cargando equipo…'));
    if (TM.err && !TM.rows.length) return void (box.innerHTML = A.empty('cloud_off', 'No se pudo cargar el equipo', A.err(TM.err), '<button class="btn btn-ghost" type="button" data-act="retry">Reintentar</button>'));
    box.innerHTML = `<div class="stack">
      ${A.isOwner() ? `<div class="callout">${A.ic('info')}<span>Para dar acceso, la persona <b>primero tiene que crear su cuenta en la tienda</b> con su correo. Después la agregas aquí y listo.</span></div>` : ''}
      <div class="cols-auto">${TM.rows.map(memberCard).join('')}</div>
      <section class="card"><div class="card-h"><div class="card-t">${A.ic('rule')}Qué puede hacer cada rol</div></div><div class="card-b flush">${A.table(
        [
          { h: 'Acción', p: true, td: (r) => esc(r[0]) },
          { h: 'Equipo', c: true, td: (r) => (r[1] ? `<span class="ok-ic">${A.ic('check_circle')}</span>` : '<span class="tiny">—</span>') },
          { h: 'Titular', c: true, td: (r) => (r[2] ? `<span class="ok-ic">${A.ic('check_circle')}</span>` : '<span class="tiny">—</span>') },
        ],
        ROLE_ROWS
      )}</div></section></div>`;
  }
  async function addMember(view) {
    const v = await A.form({
      icon: 'person_add',
      title: 'Dar acceso al panel',
      sub: 'La persona tiene que haberse registrado antes en la tienda con ese correo.',
      body:
        A.fld({ name: 'email', type: 'email', label: 'Correo con el que se registró', req: true, full: true, placeholder: 'nombre@correo.com' }) +
        A.fld({ type: 'select', name: 'role', label: 'Rol', value: 'admin', full: true, options: [['admin', 'Equipo — atiende solicitudes y clientes'], ['owner', 'Titular — control total']] }),
      ok: 'Dar acceso',
      okIcon: 'person_add',
      validate: (x) => (MAIL.test(x.email.trim()) ? '' : 'Escribe un correo válido.'),
    });
    if (!v) return;
    const r = await A.rpc('admin_team_add', { p_email: v.email.trim(), p_role: v.role });
    if (!r.ok) return ui.toast(A.err(r.reason), 'err');
    ui.toast('Listo: ya puede entrar al panel', 'ok');
    loadTeam(view);
  }
  A.section({
    id: 'equipo',
    title: 'Equipo',
    icon: 'groups',
    group: 'Sistema',
    keys: 'accesos roles titular administradores personas permisos',
    mount(view) {
      view.innerHTML = `${A.head('Equipo', 'Las personas que pueden entrar a este panel. El titular tiene control total; el equipo atiende solicitudes y clientes.', A.isOwner() ? `<button class="btn btn-primary btn-sm" type="button" data-act="add">${A.ic('person_add')}Dar acceso</button>` : '')}<div id="tm-body"></div>`;
      this._view = view;
      A.acts(view, {
        add: () => addMember(view),
        retry: () => loadTeam(view),
        rm: async (b) => {
          const m = TM.rows.find((x) => x.user_id === b.dataset.id);
          if (!m) return;
          const me = m.user_id === A.S.uid;
          const name = m.nick || m.email;
          const ok = await A.confirm({
            icon: 'person_remove',
            tone: 'warn',
            title: me ? '¿Quitarte tu propio acceso?' : '¿Quitar el acceso?',
            sub: me ? 'Dejarás de ver el panel ahora mismo. Tu cuenta de cliente sigue igual.' : `<b>${esc(name)}</b> ya no podrá entrar al panel. Su cuenta de cliente sigue igual.`,
            ok: 'Sí, quitar',
            danger: true,
            okIcon: 'person_remove',
          });
          if (!ok) return;
          const r = await A.busy(b, () => A.rpc('admin_team_remove', { p_uid: m.user_id }));
          if (!r.ok) return ui.toast(A.err(r.reason), 'err');
          if (me) return A.lost();
          ui.toast('Acceso quitado', 'ok');
          loadTeam(view);
        },
      });
      view.addEventListener('change', async (e) => {
        const sel = e.target.closest && e.target.closest('[data-role]');
        if (!sel) return;
        const m = TM.rows.find((x) => x.user_id === sel.dataset.role);
        if (!m || sel.value === m.role) return;
        const me = m.user_id === A.S.uid;
        const toOwner = sel.value === 'owner';
        const ok = await A.confirm({
          icon: 'badge',
          tone: 'warn',
          title: toOwner ? '¿Hacer titular a esta persona?' : '¿Pasar a «Equipo»?',
          sub: toOwner ? 'Tendrá control total: precios, ganancias, ajustes, saldos y accesos.' : me ? 'Perderás el acceso a precios, ganancias y ajustes ahora mismo.' : 'Dejará de ver precios, ganancias y ajustes. Solo atenderá solicitudes y clientes.',
          ok: 'Sí, cambiar',
        });
        if (!ok) return loadTeam(view);
        const r = await A.rpc('admin_team_set_role', { p_uid: m.user_id, p_role: sel.value });
        if (!r.ok) {
          ui.toast(A.err(r.reason), 'err');
          return loadTeam(view);
        }
        if (me) {
          ui.toast('Tu rol cambió: recargamos el panel', 'ok');
          return setTimeout(() => location.reload(), 900);
        }
        ui.toast('Rol actualizado', 'ok');
        loadTeam(view);
      });
      paintTeam(view);
      return loadTeam(view);
    },
    refresh() {
      if (this._view) return loadTeam(this._view);
    },
    unmount() {
      this._view = null;
    },
  });

  /* ================================================================ ACTIVIDAD */
  const AU = { rows: [], more: false, loading: false, err: '', cat: 'all', init: false };
  const AU_PAGE = 50;
  const SETTING = { contact: 'contacto y redes', topup: 'límites de recarga', points_per_sol: 'puntos por sol', usdt_rate: 'valor del USDT', maintenance: 'mantenimiento' };
  const STATUS = { available: 'disponible', reserved: 'reservada', sold: 'vendida' };
  const signedPen = (n) => `${n >= 0 ? '+' : '−'}${A.pen(Math.abs(n))}`;
  const itemOf = (id) => A.itemName({ id })[0];
  const CATS = [['all', 'Todo'], ['Clientes', 'Clientes'], ['Catálogo', 'Catálogo'], ['Marketing', 'Marketing'], ['Tienda', 'Tienda'], ['Equipo', 'Equipo'], ['Socios', 'Socios']];
  /* Convierte una fila del registro en algo legible: { cat, icon, tone, title, sub, uid } */
  function describe(a) {
    const d = a.detail && typeof a.detail === 'object' ? a.detail : {};
    const t = a.target || '';
    const L = (cat, icon, title, sub, extra) => Object.assign({ cat, icon, title, sub: sub || '' }, extra || {});
    switch (a.action) {
      case 'balance_adjust': {
        const bits = [];
        if (Number(d.amount)) bits.push(signedPen(Number(d.amount)));
        if (Number(d.points)) bits.push(`${d.points > 0 ? '+' : '−'}${A.num(Math.abs(d.points))} pts`);
        return L('Clientes', 'tune', 'Ajustó el saldo de un cliente', [bits.join(' · '), d.reason].filter(Boolean).join(' · '), { uid: t });
      }
      case 'customer_block':
        return L('Clientes', 'block', 'Bloqueó a un cliente', d.reason, { uid: t, tone: 'danger' });
      case 'customer_unblock':
        return L('Clientes', 'lock_open', 'Desbloqueó a un cliente', d.reason, { uid: t });
      case 'customer_tier':
        return L('Clientes', 'workspace_premium', `Cambió el nivel de un cliente a «${d.tier || '—'}»`, d.pct ? `${d.pct} % de descuento` : '', { uid: t });
      case 'catalog_item': {
        const bits = [];
        if (d.price) bits.push(`precio ${A.pen(d.price[0])} → ${A.pen(d.price[1])}`);
        if (d.old) bits.push(`antes ${d.old[0] == null ? '—' : A.pen(d.old[0])} → ${d.old[1] == null ? '—' : A.pen(d.old[1])}`);
        if (d.cost !== undefined) bits.push(d.cost == null ? 'quitó el costo' : 'actualizó el costo');
        if (d.active !== undefined) bits.push(d.active ? 'lo mostró' : 'lo ocultó');
        if (d.limits) bits.push(`límites ${d.limits.join(' / ')}`);
        return L('Catálogo', 'sell', `Editó ${itemOf(t)}`, bits.join(' · ') || 'cambió el costo interno');
      }
      case 'catalog_promo':
        return d.price != null ? L('Catálogo', 'local_fire_department', `Puso una promo en ${itemOf(t)}`, `${A.pen(d.price)}${d.label ? ' · ' + d.label : ''}`) : L('Catálogo', 'local_fire_department', `Quitó la promo de ${itemOf(t)}`);
      case 'coupon_new':
      case 'coupon_edit':
        return L('Marketing', 'confirmation_number', `${a.action === 'coupon_new' ? 'Creó' : 'Editó'} el cupón ${t}`, `${d.pct || '—'} %${d.active === false ? ' · apagado' : ''}`);
      case 'coupon_delete':
        return L('Marketing', 'confirmation_number', `Eliminó el cupón ${t}`);
      case 'reward_save':
        return L('Marketing', 'redeem', `Guardó el premio «${d.name || ''}»`, d.points ? `${A.num(d.points)} puntos` : '');
      case 'reward_hide':
        return L('Marketing', 'redeem', 'Ocultó un premio que ya se había canjeado');
      case 'reward_delete':
        return L('Marketing', 'redeem', 'Eliminó un premio');
      case 'announcement_save':
        return L('Marketing', 'campaign', 'Guardó un aviso de la tienda', d.active === false ? 'apagado' : 'encendido');
      case 'announcement_delete':
        return L('Marketing', 'campaign', 'Eliminó un aviso de la tienda');
      case 'setting':
        return L('Tienda', 'settings', `Cambió el ajuste de ${SETTING[t] || t}`, t === 'maintenance' ? (d.on ? 'pausó la tienda' : d.topups || (d.cats || []).length ? 'pausa parcial' : 'abrió la tienda') : '');
      case 'method_save':
        return L('Tienda', 'payments', `Guardó el método de pago ${d.name || ''}`, d.active === false ? 'oculto' : 'visible');
      case 'method_delete':
        return L('Tienda', 'payments', 'Eliminó un método de pago');
      case 'account_save':
        return L('Tienda', 'badge', `Guardó la cuenta «${d.title || ''}»`, STATUS[d.status] || '');
      case 'account_delete':
        return L('Tienda', 'badge', `Eliminó la cuenta «${d.title || ''}»`);
      case 'team_add':
        return L('Equipo', 'person_add', `Dio acceso al panel a ${d.email || 'una persona'}`, d.role === 'owner' ? 'como titular' : 'como equipo');
      case 'team_role':
        return L('Equipo', 'badge', 'Cambió el rol de una persona', d.role === 'owner' ? 'ahora es titular' : 'ahora es equipo');
      case 'team_remove':
        return L('Equipo', 'person_remove', 'Quitó el acceso a una persona', '', { tone: 'danger' });
      case 'supplier_save':
        return L('Socios', 'local_shipping', `Guardó al proveedor ${d.name || ''}`);
      case 'supplier_delete':
        return L('Socios', 'local_shipping', 'Eliminó un proveedor');
      case 'integration_save':
        return L('Socios', 'hub', `Guardó los datos de la integración ${t}`);
      case 'partner_key_new':
        return L('Socios', 'vpn_key', `Creó una llave de API: ${d.name || ''}`);
      case 'partner_key_revoke':
        return L('Socios', 'key_off', 'Revocó una llave de API', '', { tone: 'danger' });
      default:
        return L('Tienda', 'history', a.action, t);
    }
  }
  function auRow(a) {
    const x = describe(a);
    const who = a.actor_nick && a.actor_nick !== '—' ? a.actor_nick : a.actor_email || 'Alguien del equipo';
    const inner = `<span class="ico-sq ${x.tone || ''}">${A.ic(x.icon)}</span><span><b>${esc(x.title)}</b><small>${esc(who)}${x.sub ? ' · ' + esc(x.sub) : ''}</small></span><time title="${esc(A.dateFull(Date.parse(a.created_at)))}">${esc(A.ago(Date.parse(a.created_at)))}</time>`;
    return x.uid ? `<button type="button" class="tl-row" data-act="cust" data-id="${esc(x.uid)}" style="width:100%;text-align:left">${inner}</button>` : `<div class="tl-row">${inner}</div>`;
  }
  function paintAu(view) {
    const box = $('#au-list', view);
    if (!box) return;
    if (!AU.init) return void (box.innerHTML = A.spin('Cargando actividad…'));
    if (AU.err && !AU.rows.length) return void (box.innerHTML = A.empty('cloud_off', 'No se pudo cargar la actividad', A.err(AU.err), '<button class="btn btn-ghost" type="button" data-act="retry">Reintentar</button>'));
    const rows = AU.rows.filter((a) => AU.cat === 'all' || describe(a).cat === AU.cat);
    box.innerHTML = rows.length
      ? `<div class="tl">${rows.map(auRow).join('')}</div>${AU.more ? `<div class="card-f" style="text-align:center"><button class="btn btn-ghost btn-sm" type="button" data-act="more">${AU.loading ? 'Cargando…' : 'Ver más antiguos'}</button></div>` : ''}`
      : `<div class="card-b">${A.empty('history', AU.rows.length ? 'Nada en esta categoría' : 'Todavía no hay actividad', AU.rows.length ? 'Prueba con otra categoría, o carga más registros.' : 'Cuando alguien del equipo cambie algo, aparecerá aquí.')}</div>`;
  }
  async function loadAu(view, more) {
    if (AU.loading) return;
    AU.loading = true;
    if (!more) AU.err = '';
    paintAu(view);
    const r = await A.rpc('admin_audit', { p_limit: AU_PAGE, p_offset: more ? AU.rows.length : 0 });
    AU.loading = false;
    AU.init = true;
    if (r.ok) {
      AU.rows = more ? AU.rows.concat(r.data) : r.data;
      AU.more = r.data.length === AU_PAGE;
      AU.err = '';
    } else if (!more) AU.err = r.reason;
    else ui.toast(A.err(r.reason), 'err');
    if ($('#au-list', view)) paintAu(view);
  }
  A.section({
    id: 'actividad',
    title: 'Actividad',
    icon: 'history',
    group: 'Sistema',
    owner: true,
    keys: 'registro historial auditoria cambios quien hizo',
    mount(view) {
      AU.cat = 'all';
      view.innerHTML = `${A.head('Actividad', 'Qué cambió y quién lo hizo: precios, saldos, accesos, ajustes. Sirve para aclarar cualquier duda con tu equipo.', `<button class="btn btn-ghost btn-sm" type="button" data-act="csv">${A.ic('download')}Exportar CSV</button>`)}
        <div class="stack"><div class="pills" id="au-pre" role="group" aria-label="Categoría">${CATS.map(([k, l]) => `<button type="button" data-c="${esc(k)}" class="${k === 'all' ? 'active' : ''}">${esc(l)}</button>`).join('')}</div>
        <section class="card"><div class="card-b flush" id="au-list"></div></section></div>`;
      this._view = view;
      $('#au-pre', view).addEventListener('click', (e) => {
        const b = e.target.closest('[data-c]');
        if (!b) return;
        AU.cat = b.dataset.c;
        $$('#au-pre button', view).forEach((x) => x.classList.toggle('active', x === b));
        paintAu(view);
      });
      A.acts(view, {
        retry: () => loadAu(view, false),
        more: () => loadAu(view, true),
        cust: (b) => A.openCustomer && A.openCustomer(b.dataset.id),
        csv: () =>
          A.csv(
            `vodka-actividad-${A.today()}.csv`,
            ['Fecha', 'Quién', 'Qué hizo', 'Detalle', 'Referencia'],
            AU.rows.map((a) => {
              const x = describe(a);
              return [A.dateFull(Date.parse(a.created_at)), a.actor_nick || a.actor_email || '', x.title, x.sub, a.target || ''];
            })
          ),
      });
      paintAu(view);
      return loadAu(view, false);
    },
    refresh() {
      if (this._view) return loadAu(this._view, false);
    },
    unmount() {
      this._view = null;
    },
  });

  /* ============================================================= PROVEEDORES */
  const SP = { rows: [], init: false, err: '' };
  async function loadSp(view) {
    const r = await A.rpc('admin_suppliers');
    SP.init = true;
    if (r.ok) {
      SP.rows = r.data;
      SP.err = '';
    } else SP.err = r.reason;
    if ($('#sp-body', view)) paintSp(view);
  }
  function spCard(s) {
    return `<article class="svc${s.active ? '' : ' off'}" data-id="${esc(s.id)}">
      <div class="svc-h"><span class="ico-sq">${A.ic('local_shipping')}</span><div><b>${esc(s.name)}</b><p>${s.notes ? esc(s.notes) : 'Sin notas'}</p></div>${s.active ? '' : A.chip('Inactivo', 'warn')}</div>
      <div class="bar">${s.whatsapp ? `<a class="btn btn-wa btn-sm" href="https://wa.me/${esc(s.whatsapp)}" target="_blank" rel="noopener noreferrer">${A.ic('chat')}WhatsApp</a>` : ''}${s.url ? `<a class="btn btn-ghost btn-sm" href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${A.ic('open_in_new')}Abrir sitio</a>` : ''}<span class="grow"></span>
        <button class="btn btn-ghost btn-sm" type="button" data-act="edit" data-id="${esc(s.id)}">${A.ic('edit')}Editar</button></div></article>`;
  }
  function paintSp(view) {
    const box = $('#sp-body', view);
    if (!box) return;
    if (!SP.init) return void (box.innerHTML = A.spin('Cargando proveedores…'));
    if (SP.err && !SP.rows.length) return void (box.innerHTML = A.empty('cloud_off', 'No se pudieron cargar', A.err(SP.err), '<button class="btn btn-ghost" type="button" data-act="retry">Reintentar</button>'));
    box.innerHTML = SP.rows.length
      ? `<div class="cols-auto">${SP.rows.map(spCard).join('')}</div>`
      : A.empty('local_shipping', 'Aún no guardas proveedores', 'Anota a quién le compras los diamantes (WhatsApp y sitio web) para tenerlos siempre a un clic.', `<button class="btn btn-primary" type="button" data-act="new">${A.ic('add')}Agregar proveedor</button>`);
  }
  function spDrawer(view, id) {
    const s = id ? SP.rows.find((x) => x.id === id) : null;
    if (id && !s) return;
    const d = A.drawer({
      title: s ? 'Editar proveedor' : 'Nuevo proveedor',
      sub: 'Solo tú ves esta información',
      icon: 'local_shipping',
      body: `<div class="fgrid">
          ${A.fld({ name: 'name', label: 'Nombre', value: s ? s.name : '', req: true, max: 60, placeholder: 'Mi proveedor de diamantes', full: true })}
          ${A.fld({ name: 'whatsapp', label: 'WhatsApp', value: s ? s.whatsapp || '' : '', placeholder: '51900123456', attrs: 'inputmode="tel"', hint: 'Solo números, con código de país.' })}
          ${A.fld({ name: 'url', label: 'Sitio web', value: s ? s.url || '' : '', placeholder: 'https://…' })}
          ${A.fld({ type: 'textarea', name: 'notes', label: 'Notas', value: s ? s.notes || '' : '', max: 400, placeholder: 'Condiciones, horarios, cómo se le paga…', full: true, attrs: 'rows="3"' })}
          <div class="full">${A.sw({ name: 'active', label: 'Activo', sub: 'Apágalo si ya no le compras.', checked: s ? s.active : true })}</div>
        </div><p class="field-msg err" data-ferr role="status"></p>`,
      foot: `${s ? `<button class="btn btn-ghost" type="button" data-act="del">${A.ic('delete')}Eliminar</button>` : ''}<button class="btn btn-primary" type="button" data-act="save">${A.ic('check')}${s ? 'Guardar' : 'Agregar'}</button>`,
      acts: {
        save: async (b) => {
          const x = A.read(d.el);
          const err = (t) => ($('[data-ferr]', d.el).textContent = t);
          const name = x.name.trim();
          const wa = A.digits(x.whatsapp);
          const url = x.url.trim();
          if (name.length < 2) return err(A.err('bad_name'));
          if (wa && !/^\d{8,15}$/.test(wa)) return err(A.err('bad_whatsapp'));
          if (url && !HTTPS.test(url)) return err(A.err('bad_url'));
          err('');
          const p = { name, whatsapp: wa, url, notes: x.notes.trim(), active: x.active };
          if (s) p.id = s.id;
          const r = await A.busy(b, () => A.rpc('admin_save_supplier', { p }));
          if (!r.ok) return err(A.err(r.reason));
          const i = SP.rows.findIndex((z) => z.id === r.data.id);
          if (i >= 0) SP.rows[i] = r.data;
          else SP.rows.push(r.data);
          SP.rows.sort((a, c) => (a.active === c.active ? a.name.localeCompare(c.name) : a.active ? -1 : 1));
          paintSp(view);
          ui.toast(s ? 'Proveedor guardado' : 'Proveedor agregado', 'ok');
          d.close();
        },
        del: async (b) => {
          const ok = await A.confirm({ icon: 'delete', tone: 'warn', title: '¿Eliminar este proveedor?', sub: `Se borra «${esc(s.name)}» de tu lista. Esto no afecta a ningún pedido.`, ok: 'Sí, eliminar', danger: true, okIcon: 'delete' });
          if (!ok) return;
          const r = await A.busy(b, () => A.rpc('admin_delete_supplier', { p_id: s.id }));
          if (!r.ok) return ui.toast(A.err(r.reason), 'err');
          SP.rows = SP.rows.filter((z) => z.id !== s.id);
          paintSp(view);
          ui.toast('Proveedor eliminado', 'ok');
          d.close();
        },
      },
    });
  }
  A.section({
    id: 'proveedores',
    title: 'Proveedores',
    icon: 'local_shipping',
    group: 'Socios y API',
    owner: true,
    keys: 'proveedor compras diamantes contactos',
    mount(view) {
      view.innerHTML = `${A.head('Proveedores', 'La lista de a quién le compras. Tenerla aquí te ahorra buscar el WhatsApp o el sitio cada vez que tienes que reponer.', `<button class="btn btn-primary btn-sm" type="button" data-act="new">${A.ic('add')}Agregar proveedor</button>`)}<div id="sp-body"></div>`;
      this._view = view;
      A.acts(view, { new: () => spDrawer(view, null), edit: (b) => spDrawer(view, b.dataset.id), retry: () => loadSp(view) });
      paintSp(view);
      return loadSp(view);
    },
    refresh() {
      if (this._view) return loadSp(this._view);
    },
    unmount() {
      this._view = null;
    },
  });

  /* ============================================================ INTEGRACIONES */
  /* BASE: guarda datos NO secretos y explica qué falta. Ninguna está encendida todavía. */
  const IN = { rows: [], init: false, err: '' };
  const INTS = {
    delivery_auto: {
      icon: 'bolt',
      fields: [['provider', 'Proveedor', 'Nombre de tu proveedor'], ['api_url', 'Dirección de su API', 'https://…']],
      steps: ['Elige un proveedor que ofrezca API de recargas (pregúntale al que usas ahora).', 'Guarda su llave como secreto en Supabase → Edge Functions → Secrets. Nunca en esta pantalla.', 'Crear la función del servidor que entrega el pedido y lo marca «Entregado» (queda pendiente de construir).'],
    },
    id_check: {
      icon: 'badge',
      fields: [['provider', 'Servicio', 'Nombre del servicio'], ['api_url', 'Dirección del servicio', 'https://…']],
      steps: ['Elige un servicio que devuelva el nick a partir del ID de jugador.', 'Guarda su llave como secreto en Supabase → Edge Functions → Secrets.', 'Crear la función del servidor que consulta el ID antes de cobrar (pendiente de construir).'],
    },
    payments_auto: {
      icon: 'payments',
      fields: [['provider', 'Pasarela o banco', 'Nombre'], ['webhook_url', 'Dirección de avisos de pago', 'https://…']],
      steps: ['Abre una cuenta en una pasarela de pagos que acepte Yape o tarjeta.', 'Guarda su llave y el secreto del webhook en Supabase → Edge Functions → Secrets.', 'Crear la función del servidor que recibe el aviso de pago y acredita el saldo (pendiente de construir).'],
    },
    whatsapp_notify: {
      icon: 'chat',
      fields: [['provider', 'Servicio de WhatsApp', 'Nombre'], ['sender', 'Número que envía', '51900123456']],
      steps: ['Elige un servicio de la API oficial de WhatsApp Business.', 'Guarda su token como secreto en Supabase → Edge Functions → Secrets.', 'Crear la función del servidor que avisa al cliente cuando se acredita o entrega (pendiente de construir).'],
    },
    email_smtp: {
      icon: 'mail',
      fields: [['host', 'Servidor SMTP', 'smtp.tuservicio.com'], ['port', 'Puerto', '587'], ['sender_email', 'Correo remitente', 'hola@mitienda.com'], ['sender_name', 'Nombre del remitente', 'Vodka']],
      steps: ['Crea una cuenta en un servicio de correo transaccional (por ejemplo Resend o Brevo) y verifica tu dominio.', 'En Supabase → Authentication → SMTP, pega los datos del servidor y la contraseña (ahí sí van, nunca aquí).', 'Activa «Confirmar correo» para que los clientes verifiquen su cuenta y puedan recuperar la contraseña.'],
    },
  };
  async function loadIn(view) {
    const r = await A.rpc('admin_integrations');
    IN.init = true;
    if (r.ok) {
      IN.rows = r.data;
      IN.err = '';
    } else IN.err = r.reason;
    if ($('#in-body', view)) paintIn(view);
  }
  const inState = (i) => (i.enabled && i.status === 'ok' ? ['Conectada', 'ok', 'check_circle'] : i.status === 'error' ? ['Con error', 'danger', 'error'] : Object.values(i.config || {}).some(Boolean) ? ['En preparación', 'warn', 'engineering'] : ['Pendiente', '', 'schedule']);
  function inCard(i) {
    const meta = INTS[i.id] || { icon: 'hub', fields: [], steps: [] };
    const [txt, tone, ic] = inState(i);
    const saved = meta.fields.filter(([k]) => (i.config || {})[k]).map(([k, l]) => `${l}: ${(i.config || {})[k]}`);
    return `<article class="svc" data-id="${esc(i.id)}">
      <div class="svc-h"><span class="ico-sq">${A.ic(meta.icon)}</span><div><b>${esc(i.name)}</b><p>${esc(i.description || '')}</p></div>${A.chip(txt, tone, ic)}</div>
      ${saved.length ? `<div class="tiny">${saved.map(esc).join(' · ')}</div>` : ''}
      <div class="bar"><span class="grow"></span><button class="btn btn-ghost btn-sm" type="button" data-act="cfg" data-id="${esc(i.id)}">${A.ic('tune')}Ver pasos y datos</button></div></article>`;
  }
  function paintIn(view) {
    const box = $('#in-body', view);
    if (!box) return;
    if (!IN.init) return void (box.innerHTML = A.spin('Cargando integraciones…'));
    if (IN.err && !IN.rows.length) return void (box.innerHTML = A.empty('cloud_off', 'No se pudieron cargar', A.err(IN.err), '<button class="btn btn-ghost" type="button" data-act="retry">Reintentar</button>'));
    box.innerHTML = `<div class="stack"><div class="callout warn">${A.ic('shield')}<span><b>Las llaves secretas nunca se guardan aquí.</b> Esta pantalla solo anota datos que no son secretos (nombre del proveedor, direcciones). Las llaves y contraseñas van en <b>Supabase → Edge Functions → Secrets</b>, donde nadie del panel puede leerlas.</span></div>
      <div class="cols-auto">${IN.rows.map(inCard).join('')}</div></div>`;
  }
  function inDrawer(view, id) {
    const i = IN.rows.find((x) => x.id === id);
    if (!i) return;
    const meta = INTS[i.id] || { icon: 'hub', fields: [], steps: [] };
    const [txt, tone, ic] = inState(i);
    const d = A.drawer({
      title: i.name,
      sub: 'Base lista · todavía no está conectada',
      icon: meta.icon,
      body: `<div class="stack">
          <div class="bar">${A.chip(txt, tone, ic)}<span class="tiny">La integración se enciende cuando se construya su función del servidor.</span></div>
          <p style="color:var(--text-2)">${esc(i.description || '')}</p>
          <section><h3 class="lbl" style="margin-bottom:.6rem">Qué falta para conectarla</h3><ol class="steps">${meta.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol></section>
          <section><h3 class="lbl" style="margin-bottom:.6rem">Datos para cuando se conecte <span class="tiny" style="text-transform:none;letter-spacing:0">(sin llaves ni contraseñas)</span></h3>
            <div class="fgrid">${meta.fields.map(([k, l, ph]) => A.fld({ name: k, label: l, value: (i.config || {})[k] || '', placeholder: ph, max: 200, full: meta.fields.length === 1 })).join('')}
            ${A.fld({ type: 'textarea', name: '__note', label: 'Notas', value: i.note || '', max: 300, placeholder: 'Con quién hablaste, qué plan elegiste, fechas…', full: true, attrs: 'rows="2"' })}</div></section>
          <p class="field-msg err" data-ferr role="status"></p></div>`,
      foot: `<button class="btn btn-primary" type="button" data-act="save">${A.ic('check')}Guardar datos</button>`,
      acts: {
        save: async (b) => {
          const x = A.read(d.el);
          const config = {};
          meta.fields.forEach(([k]) => (config[k] = String(x[k] || '').trim()));
          const bad = meta.fields.find(([k]) => /(url)$/.test(k) && config[k] && !HTTPS.test(config[k]));
          const err = (t) => ($('[data-ferr]', d.el).textContent = t);
          if (bad) return err(`${bad[1]}: tiene que empezar con https://`);
          err('');
          const r = await A.busy(b, () => A.rpc('admin_save_integration', { p: { id: i.id, config, note: String(x.__note || '').trim() } }));
          if (!r.ok) return err(A.err(r.reason));
          const k = IN.rows.findIndex((z) => z.id === i.id);
          if (k >= 0) IN.rows[k] = r.data;
          paintIn(view);
          ui.toast('Datos guardados', 'ok');
          d.close();
        },
      },
    });
  }
  A.section({
    id: 'integraciones',
    title: 'Integraciones',
    icon: 'hub',
    group: 'Socios y API',
    owner: true,
    keys: 'conectar proveedor automatica entrega verificacion id cobros whatsapp correo smtp',
    mount(view) {
      view.innerHTML = `${A.head('Integraciones', 'Lo que se puede conectar a la tienda para que trabaje sola: entrega automática, verificación del ID, cobros y avisos. Aquí queda lista la base y los pasos; cada una se enciende cuando se construye su función.')}<div id="in-body"></div>`;
      this._view = view;
      A.acts(view, { cfg: (b) => inDrawer(view, b.dataset.id), retry: () => loadIn(view) });
      paintIn(view);
      return loadIn(view);
    },
    refresh() {
      if (this._view) return loadIn(this._view);
    },
    unmount() {
      this._view = null;
    },
  });

  /* ================================================================ API SOCIOS */
  const PK = { rows: [], init: false, err: '' };
  async function loadPk(view) {
    const r = await A.rpc('admin_partner_keys');
    PK.init = true;
    if (r.ok) {
      PK.rows = r.data;
      PK.err = '';
    } else PK.err = r.reason;
    if ($('#pk-body', view)) paintPk(view);
  }
  const ENDPOINTS = [
    ['GET', '/v1/catalog', 'Lista de productos con tu precio de socio'],
    ['POST', '/v1/orders', 'Crea un pedido: producto + ID de jugador'],
    ['GET', '/v1/orders/{id}', 'Consulta el estado de un pedido'],
    ['GET', '/v1/balance', 'Saldo disponible del socio'],
  ];
  function paintPk(view) {
    const box = $('#pk-body', view);
    if (!box) return;
    if (!PK.init) return void (box.innerHTML = A.spin('Cargando llaves…'));
    if (PK.err && !PK.rows.length) return void (box.innerHTML = A.empty('cloud_off', 'No se pudieron cargar las llaves', A.err(PK.err), '<button class="btn btn-ghost" type="button" data-act="retry">Reintentar</button>'));
    box.innerHTML = `<div class="stack">
      <div class="callout warn">${A.ic('construction')}<span><b>Base lista, servicio aún apagado.</b> Hoy puedes crear y revocar llaves para tus socios, pero el servicio que las recibe todavía no está encendido: con una llave no se puede pedir nada por ahora. Cuando se construya, el socio podrá hacer pedidos desde su propio sistema.</span></div>
      <section class="card"><div class="card-h"><div class="card-t">${A.ic('vpn_key')}Llaves de socios</div><button class="btn btn-primary btn-sm" type="button" data-act="new">${A.ic('add')}Crear llave</button></div>
        <div class="card-b flush">${
          PK.rows.length
            ? A.table(
                [
                  { h: 'Socio', p: true, td: (k) => `<div class="cell"><span class="ico-sq">${A.ic('vpn_key')}</span><div><b>${esc(k.name)}</b><small>${esc(k.note || 'Sin nota')}</small></div></div>` },
                  { h: 'Llave', hm: true, td: (k) => `<code class="num">${esc(k.prefix)}…</code>` },
                  { h: 'Creada', hm: true, td: (k) => esc(A.dateOnly(Date.parse(k.created_at))) },
                  { h: 'Último uso', hm: true, td: (k) => (k.last_used_at ? esc(A.ago(Date.parse(k.last_used_at))) : 'nunca') },
                  { h: 'Estado', c: true, td: (k) => (k.active ? A.chip('Activa', 'ok') : A.chip('Revocada', 'danger')) },
                  { h: '', end: true, td: (k) => (k.active ? `<button class="btn btn-ghost btn-sm" type="button" data-act="revoke" data-id="${esc(k.id)}">${A.ic('key_off')}Revocar</button>` : '') },
                ],
                PK.rows
              )
            : `<div class="card-b">${A.empty('vpn_key', 'Aún no hay llaves', 'Crea una llave para cada socio. Se muestra una sola vez al crearla.')}</div>`
        }</div></section>
      <section class="card"><div class="card-h"><div class="card-t">${A.ic('menu_book')}Cómo la usará un socio <small>diseño · próximamente</small></div></div><div class="card-b"><div class="stack" style="gap:.8rem">
        <p class="tiny">Estas son las operaciones previstas. Ninguna está activa todavía.</p>
        ${ENDPOINTS.map(([m, p, t]) => `<div class="bar"><span class="chip ${m === 'GET' ? '' : 'ok'}">${m}</span><code class="num">${esc(p)}</code><span class="tiny grow">${esc(t)}</span>${A.chip('Próximamente', 'warn')}</div>`).join('')}
        <code class="code">Authorization: Bearer vk_…tu_llave\n{ "item": "d1166", "player_id": "123456789" }</code></div></div></section></div>`;
  }
  A.section({
    id: 'api',
    title: 'API para socios',
    icon: 'vpn_key',
    group: 'Socios y API',
    owner: true,
    keys: 'llaves api revendedores socios integracion programacion',
    mount(view) {
      view.innerHTML = `${A.head('API para socios', 'Para que un socio o revendedor con sistema propio pueda pedir diamantes por programa, sin entrar a la tienda. Cada socio tiene su propia llave, que puedes revocar cuando quieras.')}<div id="pk-body"></div>`;
      this._view = view;
      A.acts(view, {
        retry: () => loadPk(view),
        new: async () => {
          const v = await A.form({
            icon: 'vpn_key',
            title: 'Nueva llave para un socio',
            sub: 'Se muestra completa una sola vez, al crearla.',
            body: A.fld({ name: 'name', label: 'Nombre del socio', req: true, max: 60, full: true, placeholder: 'Tienda de Juan' }) + A.fld({ name: 'note', label: 'Nota (opcional)', max: 200, full: true, placeholder: 'Contacto, acuerdo, fecha…' }),
            ok: 'Crear llave',
            okIcon: 'vpn_key',
            validate: (x) => (x.name.trim().length >= 2 ? '' : 'Escribe el nombre del socio.'),
          });
          if (!v) return;
          const r = await A.rpc('admin_create_partner_key', { p_name: v.name.trim(), p_note: v.note.trim() || null });
          if (!r.ok) return ui.toast(A.err(r.reason), 'err');
          loadPk(view);
          await ui.dialog({
            icon: 'vpn_key',
            tone: 'ok',
            title: 'Tu llave está lista',
            sub: 'Cópiala ahora y entrégasela al socio. Por seguridad no se vuelve a mostrar: si se pierde, crea otra y revoca esta.',
            cls: 'adm-modal',
            html: `<code class="code" style="user-select:all">${esc(r.data.key)}</code><button type="button" class="btn btn-primary" style="margin-top:.8rem;width:100%" data-copy="${esc(r.data.key)}">${A.ic('content_copy')}Copiar llave</button>`,
            actions: [{ label: 'Ya la guardé', kind: 'ghost', value: true }],
            onOpen(w) {
              w.addEventListener('click', (e) => {
                const c = e.target.closest('[data-copy]');
                if (c) ui.copy(c.dataset.copy, 'Llave copiada');
              });
            },
          });
        },
        revoke: async (b) => {
          const k = PK.rows.find((x) => x.id === b.dataset.id);
          if (!k) return;
          const ok = await A.confirm({ icon: 'key_off', tone: 'warn', title: '¿Revocar esta llave?', sub: `La llave de <b>${esc(k.name)}</b> deja de funcionar desde ahora. No se puede volver a activar: tendrías que crear otra.`, ok: 'Sí, revocar', danger: true, okIcon: 'key_off' });
          if (!ok) return;
          const r = await A.busy(b, () => A.rpc('admin_revoke_partner_key', { p_id: k.id }));
          if (!r.ok) return ui.toast(A.err(r.reason), 'err');
          ui.toast('Llave revocada', 'ok');
          loadPk(view);
        },
      });
      paintPk(view);
      return loadPk(view);
    },
    refresh() {
      if (this._view) return loadPk(this._view);
    },
    unmount() {
      this._view = null;
    },
  });
})();
