/* ==========================================================================
   VODKA STORE · admin/s-catalog.js
   Catálogo (precios, «antes», costo y visibilidad) · Promo del día · Cupones ·
   Ganancias (ventas, costos y ganancia por período).

   Qué puede hacer cada rol (lo exige el servidor, no esta pantalla):
   · Equipo: ver precios y mostrar/ocultar productos.
   · Titular: cambiar precios, costos, límites, promos, cupones y ver las ganancias.
   Los costos jamás llegan al navegador de una persona que no es titular.
   ========================================================================== */
(function () {
  'use strict';
  const A = window.ADM;
  const V = A.V;
  const { esc, ui, $, $$ } = A;

  /* Nombre bonito de un producto: la ficha de js/data.js (cantidad + bono, nombre de la tarjeta…) o, si no está, la de la base */
  A.itemName = (r) => {
    const id = r.id || r.item_id;
    const i = V.catalog && V.catalog.info ? V.catalog.info(id) : null;
    if (i && i.base != null) return [`${A.num(i.base + i.bonus)} Diamantes`, `${A.num(i.base)} + ${A.num(i.bonus)} extra`];
    if (i && i.name) return [i.name, i.tag || ''];
    const generic = r.label || (A.PROD[id] || {}).name || id || 'Producto';
    if (r.mode === 'unit') return [generic, r.min_qty ? `Precio por unidad · de ${A.num(r.min_qty)} a ${A.num(r.max_qty)} · de ${A.num(r.step_qty)} en ${A.num(r.step_qty)}` : 'Precio por unidad'];
    if (r.quantity) return [`${A.num(r.quantity)} ${r.label || ''}`.trim(), ''];
    return [generic, ''];
  };
  const promoOn = (r) => r.promo_price != null && (!r.promo_until || Date.parse(r.promo_until) > Date.now());
  const untilText = (iso) => {
    if (!iso) return 'sin fecha de fin';
    const ms = Date.parse(iso) - Date.now();
    if (ms <= 0) return 'terminó';
    return 'termina en ' + A.waitText(Date.now() - ms);
  };

  /* Catálogo completo (con costos si eres titular). Se comparte entre Catálogo y Promo. */
  const CAT = { rows: [], loading: false, err: '', init: false, saving: new Set() };
  async function loadCat() {
    CAT.loading = true;
    CAT.err = '';
    const r = await A.rpc('admin_catalog');
    CAT.loading = false;
    CAT.init = true;
    if (r.ok) CAT.rows = r.data;
    else CAT.err = r.reason;
    return r;
  }

  /* ================================================================== CATÁLOGO */
  const KIND_ORDER = ['diamonds', 'cards', 'fragments', 'boxes'];

  function prRow(r) {
    const [name, sub] = A.itemName(r);
    const unit = r.mode === 'unit';
    const owner = A.isOwner();
    const id = esc(r.id);
    const pr = promoOn(r);
    return `<article class="pr${owner ? '' : ' ro'}${r.active ? '' : ' off'}" data-id="${id}">
      <div class="pr-name"><b>${esc(name)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}
        ${pr ? `<a class="chip warn" href="#/promo" style="margin-top:.35rem">${A.ic('local_fire_department')}Promo ${A.pen(r.promo_price)}</a>` : ''}<span data-tag></span></div>
      <div class="field"><label for="pr-${id}-p">${unit ? 'Precio por unidad' : 'Precio (S/)'}</label>
        <input class="input" id="pr-${id}-p" data-f="price" type="text" inputmode="decimal" autocomplete="off" maxlength="9" value="${A.f2(r.price_pen)}" ${owner ? '' : 'readonly'}></div>
      <div class="field">${
        unit
          ? ''
          : `<label for="pr-${id}-o">Antes, tachado</label><input class="input" id="pr-${id}-o" data-f="old" type="text" inputmode="decimal" autocomplete="off" maxlength="9" placeholder="Sin descuento" value="${A.f2(r.old_pen)}" ${owner ? '' : 'readonly'}>`
      }</div>
      ${
        owner
          ? `<div class="field"><label for="pr-${id}-c">Mi costo (S/)</label><input class="input" id="pr-${id}-c" data-f="cost" type="text" inputmode="decimal" autocomplete="off" maxlength="9" placeholder="Sin cargar" value="${A.f2(r.cost_pen)}"></div>
             <div class="pr-m"><small>Ganas</small><b data-m>—</b></div>`
          : ''
      }
      <label class="switch"><input type="checkbox" data-f="active" ${r.active ? 'checked' : ''}><span>Visible</span></label>
      <div class="pr-act">${owner ? `<button class="btn btn-primary btn-sm" type="button" data-act="save" data-id="${id}" aria-label="Guardar ${esc(name)}" disabled>${A.ic('check')}Guardar</button>` : ''}</div>
      ${
        unit && owner
          ? `<div class="pr-lim"><div class="field"><label>Mínimo</label><input class="input" data-f="min" inputmode="numeric" value="${r.min_qty}"></div>
              <div class="field"><label>Máximo</label><input class="input" data-f="max" inputmode="numeric" value="${r.max_qty}"></div>
              <div class="field"><label>De cuánto en cuánto</label><input class="input" data-f="step" inputmode="numeric" value="${r.step_qty}"></div></div>`
          : ''
      }
      <p class="field-msg" data-msg role="status" aria-live="polite"></p>
    </article>`;
  }

  /* Lo que hay escrito en un producto, validado igual que lo valida el servidor */
  function prRead(el) {
    const row = CAT.rows.find((x) => x.id === el.dataset.id);
    const g = (k) => $(`[data-f="${k}"]`, el);
    const price = A.parseMoney(g('price').value);
    const o = g('old') ? A.parseMoney(g('old').value) : null;
    const old = o === 0 ? null : o;
    const cost = g('cost') ? A.parseMoney(g('cost').value) : row ? row.cost_pen : null;
    const active = g('active').checked;
    const lim = g('min') ? { min: A.parseInt(g('min').value), max: A.parseInt(g('max').value), step: A.parseInt(g('step').value) } : null;
    let err = '';
    if (price === null || Number.isNaN(price) || price < 0.01 || price > 100000) err = 'Escribe un precio entre S/ 0.01 y S/ 100,000, con hasta 2 decimales.';
    else if (Number.isNaN(old)) err = 'El precio de antes no es válido. Escribe un monto o déjalo vacío.';
    else if (old !== null && old <= price) err = 'El precio de antes tiene que ser mayor que el precio. Si no hay descuento, déjalo vacío.';
    else if (g('cost') && Number.isNaN(cost)) err = 'El costo no es válido. Escribe un monto o déjalo vacío.';
    else if (g('cost') && cost !== null && cost > 100000) err = 'El costo no puede pasar de S/ 100,000.';
    else if (lim && [lim.min, lim.max, lim.step].some((n) => n === null || Number.isNaN(n) || n < 1)) err = 'Los límites son números enteros de 1 en adelante.';
    else if (lim && lim.max < lim.min) err = 'El máximo tiene que ser mayor o igual que el mínimo.';
    const base = row || {};
    const cur = row ? Number(row.cost_pen == null ? NaN : row.cost_pen) : NaN;
    const dirty =
      !!row &&
      (price !== Number(row.price_pen) ||
        (old === null ? row.old_pen != null : row.old_pen == null || old !== Number(row.old_pen)) ||
        active !== row.active ||
        (g('cost') ? (cost === null ? !Number.isNaN(cur) : Number.isNaN(cur) || cost !== cur) : false) ||
        (lim ? lim.min !== base.min_qty || lim.max !== base.max_qty || lim.step !== base.step_qty : false));
    return { row, price, old, cost, active, lim, err, dirty };
  }
  function prSync(el) {
    const d = prRead(el);
    const busy = CAT.saving.has(el.dataset.id);
    const owner = A.isOwner();
    const bad = !!d.err;
    $$('[data-f]', el).forEach((i) => {
      i.disabled = busy || (!owner && i.dataset.f === 'active');
    });
    ['price', 'old', 'cost', 'min', 'max', 'step'].forEach((k) => {
      const i = $(`[data-f="${k}"]`, el);
      if (i) i.classList.toggle('invalid', bad && ((k === 'price' && /precio entre/.test(d.err)) || (k === 'old' && /de antes/.test(d.err)) || (k === 'cost' && /costo/.test(d.err)) || (['min', 'max', 'step'].includes(k) && /límites|máximo/.test(d.err))));
    });
    const msg = $('[data-msg]', el);
    msg.textContent = d.err || (d.dirty ? 'Cambios sin guardar.' : d.row && d.row.updated_at ? `Último cambio ${A.ago(Date.parse(d.row.updated_at))}` : '');
    msg.className = 'field-msg' + (bad ? ' err' : d.dirty ? ' warn' : '');
    el.classList.toggle('dirty', d.dirty);
    el.classList.toggle('off', !d.active);
    el.classList.toggle('is-busy', busy);
    const btn = $('[data-act="save"]', el);
    if (btn) btn.disabled = busy || bad || !d.dirty;
    const pct = d.old && !bad ? Math.round((1 - d.price / d.old) * 100) : 0;
    $('[data-tag]', el).innerHTML = !d.active ? '<span class="chip warn" style="margin-top:.35rem">Oculto</span>' : pct ? `<span class="chip ok" style="margin-top:.35rem">−${pct} %</span>` : '';
    const m = $('[data-m]', el);
    if (m) {
      if (bad || d.cost === null || Number.isNaN(d.cost)) {
        m.textContent = '—';
        m.title = 'Carga tu costo para ver cuánto ganas';
        m.className = '';
      } else {
        const g = d.price - d.cost;
        m.textContent = `${g >= 0 ? '' : '−'}${A.pen(Math.abs(g))} · ${A.pct((g / d.price) * 100)}`;
        m.title = 'Lo que te queda por cada unidad vendida';
        m.className = g < 0 ? 'neg' : 'pos';
      }
    }
  }

  function summaryChips(view) {
    const box = $('#cat-sum', view);
    if (!box) return;
    const rows = CAT.rows;
    const off = rows.filter((r) => !r.active).length;
    const noCost = A.isOwner() ? rows.filter((r) => r.cost_pen == null).length : 0;
    const promos = rows.filter(promoOn).length;
    box.innerHTML = [
      A.chip(`${rows.length - off} visibles`, 'ok', 'visibility'),
      off ? A.chip(`${off} ocultos`, 'warn', 'visibility_off') : '',
      promos ? `<a class="chip warn" href="#/promo">${A.ic('local_fire_department')}${promos} en promo</a>` : '',
      noCost ? A.chip(`${noCost} sin costo cargado`, 'warn', 'savings') : '',
    ].join('');
  }
  function paintCat(view) {
    const box = $('#cat-body', view);
    if (!box) return;
    if (!CAT.rows.length) {
      box.innerHTML = CAT.loading
        ? A.spin('Cargando productos…')
        : CAT.err
          ? A.empty('cloud_off', 'No se pudo cargar el catálogo', A.err(CAT.err), `<button class="btn btn-ghost" type="button" data-act="retry">Reintentar</button>`)
          : A.empty('sell', 'Aún no hay productos', 'Corre las partes 1 a 6 de supabase/ para crear el catálogo.');
      return;
    }
    const keep = new Map();
    $$('.pr.dirty', box).forEach((el) => {
      const h = {};
      $$('[data-f]', el).forEach((i) => (h[i.dataset.f] = i.type === 'checkbox' ? i.checked : i.value));
      keep.set(el.dataset.id, h);
    });
    box.innerHTML = KIND_ORDER.map((k) => {
      const rows = CAT.rows.filter((r) => r.kind === k);
      if (!rows.length) return '';
      return `<section class="pr-group" aria-label="${esc(A.PROD[k].name)}"><h2>${A.ic(A.PROD[k].icon)}${esc(A.PROD[k].name)} <small>${rows.length} ${rows.length === 1 ? 'producto' : 'productos'}</small></h2><div class="pr-list">${rows.map(prRow).join('')}</div></section>`;
    }).join('');
    $$('.pr', box).forEach((el) => {
      const k = keep.get(el.dataset.id);
      if (k) $$('[data-f]', el).forEach((i) => k[i.dataset.f] !== undefined && (i.type === 'checkbox' ? (i.checked = k[i.dataset.f]) : (i.value = k[i.dataset.f])));
      prSync(el);
    });
    summaryChips(view);
  }

  async function savePr(view, id) {
    const el = $(`.pr[data-id="${id}"]`, view);
    if (!el || CAT.saving.has(id)) return;
    const d = prRead(el);
    if (!d.row || !d.dirty || d.err) return prSync(el);
    const [name] = A.itemName(d.row);
    const cur = Number(d.row.price_pen);
    const jump = cur > 0 ? Math.abs(d.price - cur) / cur : 0;
    if (jump > 0.5) {
      const ok = await A.confirm({
        icon: 'warning',
        tone: 'warn',
        title: '¿Cambiar el precio tanto?',
        sub: `<b>${esc(name)}</b> pasa de ${A.pen(cur)} a ${A.pen(d.price)} (${d.price > cur ? '+' : '−'}${Math.round(jump * 100)} %). Desde que guardes, así se cobra.`,
        cancel: 'Revisar',
        ok: 'Sí, guardar',
      });
      if (!ok) return;
    }
    CAT.saving.add(id);
    prSync(el);
    const p = { id, price: d.price, old: d.old, active: d.active, cost: d.cost };
    if (d.lim) Object.assign(p, { min_qty: d.lim.min, max_qty: d.lim.max, step_qty: d.lim.step });
    const r = await A.rpc('admin_save_item', { p });
    CAT.saving.delete(id);
    const now = $(`.pr[data-id="${id}"]`, view);
    if (!r.ok) {
      ui.toast(A.err(r.reason), 'err');
      if (now) prSync(now);
      return;
    }
    const i = CAT.rows.findIndex((x) => x.id === id);
    if (i >= 0) CAT.rows[i] = r.data;
    if (now && i >= 0) {
      now.outerHTML = prRow(CAT.rows[i]);
      const fresh = $(`.pr[data-id="${id}"]`, view);
      if (fresh) prSync(fresh);
    }
    summaryChips(view);
    ui.toast(`${name}: ${d.active ? 'ahora ' + A.pen(d.price) : 'oculto de la tienda'}`, 'ok');
    if (V.catalog) V.catalog.refresh(); // esta misma pestaña también ve el precio nuevo
  }
  /* Equipo (no titular): solo mostrar u ocultar, y se guarda al instante */
  async function toggleOnly(view, el) {
    const id = el.dataset.id;
    const sw = $('[data-f="active"]', el);
    const want = sw.checked;
    sw.disabled = true;
    const r = await A.rpc('admin_save_item', { p: { id, active: want } });
    sw.disabled = false;
    if (!r.ok) {
      sw.checked = !want;
      return ui.toast(A.err(r.reason), 'err');
    }
    const i = CAT.rows.findIndex((x) => x.id === id);
    if (i >= 0) CAT.rows[i] = Object.assign(CAT.rows[i], r.data);
    el.classList.toggle('off', !want);
    prSync(el);
    summaryChips(view);
    ui.toast(want ? 'Producto visible en la tienda' : 'Producto oculto de la tienda', 'ok');
    if (V.catalog) V.catalog.refresh();
  }

  A.section({
    id: 'catalogo',
    title: 'Catálogo',
    icon: 'sell',
    group: 'Catálogo y ventas',
    keys: 'precios productos costos diamantes tarjetas fragmentos cajas visible ocultar',
    async mount(view, params, alive) {
      const owner = A.isOwner();
      view.innerHTML = `${A.head(
        'Catálogo y precios',
        owner
          ? 'Lo que pongas aquí es lo que cobra la tienda, <b>desde que guardas</b>. «Antes» es el precio tachado que muestra el descuento (vacío = sin descuento). Tu <b>costo</b> solo lo ves tú: sirve para calcular tus ganancias.'
          : 'Estos son los precios actuales de la tienda. Puedes <b>mostrar u ocultar</b> un producto (un producto oculto no se ve ni se puede comprar). Para cambiar precios, pídeselo a la persona titular.'
      )}
        <div class="stack"><div class="bar" id="cat-sum"></div><div id="cat-body"></div></div>`;
      this._view = view;
      paintCat(view);
      A.acts(view, { save: (b) => savePr(view, b.dataset.id), retry: () => this.refresh() });
      const edit = (e) => {
        const el = e.target.closest && e.target.closest('.pr');
        if (!el || !e.target.matches('[data-f]')) return;
        if (!owner && e.target.dataset.f === 'active') return toggleOnly(view, el);
        prSync(el);
      };
      view.addEventListener('input', edit);
      view.addEventListener('change', edit);
      view.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && e.target.matches && e.target.matches('.pr input[type="text"], .pr input[inputmode]')) {
          e.preventDefault();
          savePr(view, e.target.closest('.pr').dataset.id);
        }
      });
      if (!CAT.rows.length) {
        CAT.loading = true;
        paintCat(view);
      }
      await loadCat();
      if (alive()) paintCat(view);
      if (owner && !CAT.err && CAT.rows.length && CAT.rows.every((r) => r.cost_pen == null)) {
        $('#cat-sum', view).insertAdjacentHTML('afterend', `<div class="callout">${A.ic('savings')}<span><b>Carga tu costo</b> en cada producto (lo que te cuesta a ti, por ejemplo lo que le pagas a tu proveedor). Con eso el panel calcula cuánto ganas en cada venta. Nadie más que tú puede verlo.</span></div>`);
      }
    },
    async refresh() {
      await loadCat();
      if (this._view) paintCat(this._view);
    },
    unmount() {
      this._view = null;
    },
  });

  /* ================================================================ PROMO DEL DÍA */
  const PROMO_UNTIL = [
    ['today', 'Hasta hoy a las 11:59 p. m.'],
    ['3h', 'Por 3 horas'],
    ['24h', 'Por 24 horas'],
    ['sun', 'Hasta el domingo'],
    ['none', 'Sin fecha de fin'],
    ['custom', 'Elegir fecha y hora…'],
  ];
  function untilISO(kind, custom) {
    if (kind === 'none') return null;
    if (kind === '3h') return new Date(Date.now() + 3 * 3600e3).toISOString();
    if (kind === '24h') return new Date(Date.now() + 24 * 3600e3).toISOString();
    if (kind === 'today') return A.fromInput(`${A.today()}T23:59`);
    if (kind === 'sun') {
      const [y, m, d] = A.today().split('-').map(Number);
      const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
      return A.fromInput(`${A.addDays(A.today(), (7 - dow) % 7)}T23:59`);
    }
    return A.fromInput(custom);
  }
  function promoCard(r) {
    const [name] = A.itemName(r);
    const off = Math.round((1 - Number(r.promo_price) / Number(r.price_pen)) * 100);
    return `<article class="promo-card" data-id="${esc(r.id)}">
      <span class="ico-sq warn">${A.ic('local_fire_department')}</span>
      <div class="grow"><b>${esc(name)}</b>${r.promo_label ? ` ${A.chip(r.promo_label, 'warn')}` : ''}
        <div><b class="num amt">${A.pen(r.promo_price)}</b> <span class="price-old amt">${A.pen(r.price_pen)}</span> ${A.chip(`−${off} %`, 'ok')}</div>
        <small class="tiny" data-until="${esc(r.promo_until || '')}">${esc(untilText(r.promo_until))}</small></div>
      <button class="btn btn-ghost btn-sm" type="button" data-act="edit" data-id="${esc(r.id)}">${A.ic('edit')}Cambiar</button>
      <button class="btn btn-ghost btn-sm" type="button" data-act="stop" data-id="${esc(r.id)}">${A.ic('close')}Quitar</button>
    </article>`;
  }
  function paintPromo(view) {
    const box = $('#promo-list', view);
    if (!box) return;
    if (CAT.loading && !CAT.rows.length) return void (box.innerHTML = A.spin());
    if (CAT.err && !CAT.rows.length) return void (box.innerHTML = A.empty('cloud_off', 'No se pudo cargar', A.err(CAT.err)));
    const on = CAT.rows.filter(promoOn);
    box.innerHTML = on.length ? `<div class="stack" style="gap:.7rem">${on.map(promoCard).join('')}</div>` : A.empty('local_fire_department', 'No hay ninguna promo activa', 'Crea una: la tienda mostrará el precio especial con el normal tachado.');
  }
  async function promoForm(view, id) {
    const rows = CAT.rows.filter((r) => r.active);
    const cur = id ? CAT.rows.find((r) => r.id === id) : null;
    const opts = rows.map((r) => [r.id, `${A.itemName(r)[0]} · ${A.pen(r.price_pen)}`]);
    const v = await A.form({
      icon: 'local_fire_department',
      tone: 'warn',
      title: cur ? 'Cambiar la promo' : 'Nueva promo del día',
      sub: 'Un precio especial por un rato. La tienda lo muestra con el precio normal tachado.',
      wide: true,
      body: `${A.fld({ type: 'select', name: 'id', label: 'Producto', value: id || (opts[0] && opts[0][0]), options: opts, full: true, attrs: cur ? 'disabled' : '' })}
        ${A.fld({ name: 'price', label: 'Precio de la promo (S/)', value: cur ? A.f2(cur.promo_price) : '', attrs: 'inputmode="decimal"', hint: '<span data-normal></span>' })}
        ${A.fld({ name: 'label', label: 'Etiqueta (opcional)', value: cur ? cur.promo_label || '' : '', placeholder: 'Oferta del día', max: 40 })}
        ${A.fld({ type: 'select', name: 'until', label: 'Cuándo termina', value: cur && cur.promo_until ? 'custom' : cur ? 'none' : 'today', options: PROMO_UNTIL, full: true })}
        <div class="field full hidden" data-custom>${A.fld({ name: 'custom', type: 'datetime-local', label: 'Fecha y hora de fin (hora de Perú)', value: cur ? A.toInput(cur.promo_until) : '' })}</div>`,
      ok: cur ? 'Guardar promo' : 'Activar promo',
      okIcon: 'local_fire_department',
      onOpen(root, sync) {
        const upd = () => {
          const it = CAT.rows.find((r) => r.id === $('[name="id"]', root).value);
          $('[data-normal]', root).textContent = it ? `Precio normal: ${A.pen(it.price_pen)}. La promo tiene que ser menor.` : '';
          $('[data-custom]', root).classList.toggle('hidden', $('[name="until"]', root).value !== 'custom');
          sync();
        };
        $('[name="id"]', root).addEventListener('change', upd);
        $('[name="until"]', root).addEventListener('change', upd);
        upd();
      },
      validate: (x) => {
        const it = CAT.rows.find((r) => r.id === (id || x.id));
        const p = A.parseMoney(x.price);
        if (p === null || Number.isNaN(p) || p <= 0) return 'Escribe el precio de la promo (ejemplo: 9.90).';
        if (it && p >= Number(it.price_pen)) return `La promo tiene que ser menor que el precio normal (${A.pen(it.price_pen)}).`;
        if (x.until === 'custom') {
          if (!x.custom) return 'Elige la fecha y hora de fin.';
          if (Date.parse(A.fromInput(x.custom)) <= Date.now()) return 'La hora de fin tiene que ser en el futuro.';
        }
        return '';
      },
    });
    if (!v) return;
    const itemId = id || v.id;
    const r = await A.rpc('admin_set_promo', { p_id: itemId, p_price: A.parseMoney(v.price), p_until: untilISO(v.until, v.custom), p_label: v.label.trim() || null });
    if (!r.ok) return ui.toast(A.err(r.reason), 'err');
    ui.toast('Promo activada: ya se ve en la tienda', 'ok');
    if (V.catalog) V.catalog.refresh();
    await loadCat();
    paintPromo(view);
  }
  A.section({
    id: 'promo',
    title: 'Promo del día',
    icon: 'local_fire_department',
    group: 'Catálogo y ventas',
    owner: true,
    keys: 'oferta descuento especial temporal flash',
    async mount(view, params, alive) {
      view.innerHTML = `${A.head('Promo del día', 'Pon un precio especial a un producto por unas horas (o días). Cuando termina, vuelve solo al precio normal. No hace falta acordarse de quitarla.', `<button class="btn btn-primary btn-sm" type="button" data-act="new">${A.ic('add')}Nueva promo</button>`)}
        <div class="stack"><section class="card"><div class="card-h"><div class="card-t">${A.ic('bolt')}Promos activas</div></div><div class="card-b" id="promo-list">${A.spin()}</div></section>
        <div class="callout">${A.ic('info')}<span>La promo es distinta del «Antes» del catálogo: el «Antes» es un descuento permanente (precio tachado fijo) y la promo es <b>temporal</b>. El servidor cobra el precio de la promo mientras esté vigente, y si hay un cupón o el cliente es revendedor, se aplica sobre ese precio.</span></div></div>`;
      this._view = view;
      A.acts(view, {
        new: () => (CAT.rows.length ? promoForm(view) : ui.toast('Espera un momento: el catálogo todavía está cargando.', 'info')),
        edit: (b) => promoForm(view, b.dataset.id),
        stop: async (b) => {
          const r = CAT.rows.find((x) => x.id === b.dataset.id);
          if (!r) return;
          const ok = await A.confirm({ icon: 'close', title: '¿Quitar la promo?', sub: `<b>${esc(A.itemName(r)[0])}</b> vuelve a ${A.pen(r.price_pen)} desde ahora.`, ok: 'Sí, quitar' });
          if (!ok) return;
          const res = await A.busy(b, () => A.rpc('admin_set_promo', { p_id: r.id, p_price: null, p_until: null, p_label: null }));
          if (!res.ok) return ui.toast(A.err(res.reason), 'err');
          ui.toast('Promo quitada', 'ok');
          if (V.catalog) V.catalog.refresh();
          await loadCat();
          paintPromo(view);
        },
      });
      await loadCat();
      if (alive()) paintPromo(view);
    },
    tick() {
      if (!this._view) return;
      $$('[data-until]', this._view).forEach((n) => (n.textContent = untilText(n.dataset.until)));
    },
    unmount() {
      this._view = null;
    },
  });

  /* ==================================================================== CUPONES */
  const CP = { rows: [], loading: false, err: '' };
  function cpState(c) {
    const now = Date.now();
    if (!c.active) return ['Desactivado', ''];
    if (c.expires_at && Date.parse(c.expires_at) <= now) return ['Vencido', 'danger'];
    if (c.starts_at && Date.parse(c.starts_at) > now) return ['Programado', 'warn'];
    if (c.max_uses && c.uses >= c.max_uses) return ['Agotado', 'warn'];
    return ['Activo', 'ok'];
  }
  function paintCp(view) {
    const box = $('#cp-body', view);
    if (!box) return;
    if (CP.loading && !CP.rows.length) return void (box.innerHTML = A.spin('Cargando cupones…'));
    if (CP.err) return void (box.innerHTML = A.empty('cloud_off', 'No se pudieron cargar', A.err(CP.err)));
    if (!CP.rows.length) return void (box.innerHTML = A.empty('confirmation_number', 'Todavía no hay cupones', 'Crea uno para regalar un descuento a tus clientes.', `<button class="btn btn-primary" type="button" data-act="new">${A.ic('add')}Crear cupón</button>`));
    box.innerHTML = A.table(
      [
        { h: 'Cupón', p: true, td: (c) => `<div class="cell"><span class="ico-sq">${A.ic('confirmation_number')}</span><div><b class="num">${esc(c.code)}</b><small>${esc(c.label)}</small></div></div>` },
        { h: 'Descuento', c: true, td: (c) => A.chip(`${c.pct} %`, '') },
        { h: 'Usos', r: true, td: (c) => `${A.num(c.uses)}${c.max_uses ? ' / ' + A.num(c.max_uses) : ''}` },
        { h: 'Ventas con el cupón', r: true, hm: true, td: (c) => `<span class="amt">${A.pen(c.sales)}</span> <small class="tiny">(${A.num(c.orders)})</small>` },
        { h: 'Vigencia', hm: true, td: (c) => (c.starts_at || c.expires_at ? `${c.starts_at ? 'desde ' + esc(A.dateOnly(Date.parse(c.starts_at))) : ''} ${c.expires_at ? 'hasta ' + esc(A.dateOnly(Date.parse(c.expires_at))) : ''}`.trim() : 'sin fecha') },
        { h: 'Estado', c: true, end: true, td: (c) => `<span class="chip ${cpState(c)[1]}">${cpState(c)[0]}</span>` },
      ],
      CP.rows,
      (c) => `data-act="edit" data-id="${esc(c.code)}"`
    );
  }
  async function loadCp(view) {
    CP.loading = true;
    CP.err = '';
    paintCp(view);
    const r = await A.rpc('admin_coupons');
    CP.loading = false;
    if (r.ok) CP.rows = r.data;
    else CP.err = r.reason;
    if ($('#cp-body', view)) paintCp(view);
  }
  function couponDrawer(view, code) {
    const c = code ? CP.rows.find((x) => x.code === code) : null;
    const isNew = !c;
    const d = A.drawer({
      title: isNew ? 'Nuevo cupón' : `Cupón ${c.code}`,
      sub: isNew ? 'Un código que da un descuento al comprar' : cpState(c)[0],
      icon: 'confirmation_number',
      body: `<div class="fgrid">
          ${A.fld({ name: 'code', label: 'Código', value: c ? c.code : '', req: true, max: 24, placeholder: 'VODKA10', attrs: `${isNew ? '' : 'readonly'} style="text-transform:uppercase"`, hint: isNew ? 'De 3 a 24 letras o números, sin espacios. Quien lo escriba en la tienda obtiene el descuento.' : '' })}
          ${A.fld({ name: 'pct', label: 'Descuento (%)', value: c ? c.pct : 10, req: true, attrs: 'inputmode="numeric"', hint: 'De 1 a 90.' })}
          ${A.fld({ name: 'label', label: 'Texto que ve el cliente', value: c ? c.label : '', max: 60, placeholder: '10% de descuento', full: true })}
          ${A.fld({ name: 'starts_at', type: 'datetime-local', label: 'Empieza (opcional)', value: c ? A.toInput(c.starts_at) : '' })}
          ${A.fld({ name: 'expires_at', type: 'datetime-local', label: 'Termina (opcional)', value: c ? A.toInput(c.expires_at) : '' })}
          ${A.fld({ name: 'max_uses', label: 'Usos en total', value: c && c.max_uses ? c.max_uses : '', attrs: 'inputmode="numeric"', placeholder: 'Sin límite' })}
          ${A.fld({ name: 'per_user', label: 'Usos por persona', value: c && c.per_user ? c.per_user : '', attrs: 'inputmode="numeric"', placeholder: 'Sin límite' })}
          ${A.fld({ name: 'min_total', label: 'Compra mínima (S/)', value: c && Number(c.min_total) ? A.f2(c.min_total) : '', attrs: 'inputmode="decimal"', placeholder: 'Sin mínimo', full: true })}
          <div class="full">${A.sw({ name: 'active', label: 'Activo', sub: 'Si lo apagas, nadie puede usarlo', checked: c ? c.active : true })}</div>
        </div>
        <p class="field-msg err" data-ferr></p>
        ${c ? `<section class="drw-sec"><h3>Quién lo usó</h3><div id="cp-uses">${A.spin('Cargando…')}</div></section>` : ''}`,
      foot: `${c ? `<button class="btn btn-ghost" type="button" data-act="del" ${Number(c.uses) ? 'disabled title="Ya se usó: desactívalo en vez de borrarlo"' : ''}>${A.ic('delete')}Eliminar</button>` : ''}<button class="btn btn-primary" type="button" data-act="save">${A.ic('check')}${isNew ? 'Crear cupón' : 'Guardar'}</button>`,
      acts: {
        save: async (b) => {
          const x = A.read(d.el);
          const err = (m) => ($('[data-ferr]', d.el).textContent = m);
          const code = x.code.trim().toUpperCase();
          const pct = A.parseInt(x.pct);
          if (!/^[A-Z0-9_-]{3,24}$/.test(code)) return err(A.err('bad_code'));
          if (pct === null || Number.isNaN(pct) || pct < 1 || pct > 90) return err('El descuento es un número entero de 1 a 90.');
          const nInt = (s) => (s.trim() ? A.parseInt(s) : null);
          const mx = nInt(x.max_uses);
          const pu = nInt(x.per_user);
          const mn = x.min_total.trim() ? A.parseMoney(x.min_total) : 0;
          if ([mx, pu].some((n) => Number.isNaN(n) || (n !== null && n < 1))) return err('Los usos son números enteros de 1 en adelante, o vacío si no hay límite.');
          if (Number.isNaN(mn)) return err('La compra mínima no es válida.');
          err('');
          const p = { code, pct, label: x.label.trim(), active: x.active, starts_at: A.fromInput(x.starts_at) || '', expires_at: A.fromInput(x.expires_at) || '', max_uses: mx, per_user: pu, min_total: mn };
          const r = await A.busy(b, () => A.rpc('admin_save_coupon', { p, p_create: isNew }));
          if (!r.ok) return err(A.err(r.reason));
          ui.toast(isNew ? `Cupón ${code} creado` : 'Cupón guardado', 'ok');
          d.close();
          loadCp(view);
        },
        del: async (b) => {
          const ok = await A.confirm({ icon: 'delete', tone: 'warn', title: '¿Eliminar este cupón?', sub: `Se borra <b>${esc(c.code)}</b> para siempre. Como nadie lo usó, no afecta a ningún pedido.`, ok: 'Sí, eliminar', danger: true, okIcon: 'delete' });
          if (!ok) return;
          const r = await A.busy(b, () => A.rpc('admin_delete_coupon', { p_code: c.code }));
          if (!r.ok) return ui.toast(A.err(r.reason), 'err');
          ui.toast('Cupón eliminado', 'ok');
          d.close();
          loadCp(view);
        },
        tx: (b) => A.openTx(b.dataset.id),
      },
    });
    if (c)
      A.rpc('admin_coupon_uses', { p_code: c.code }).then((r) => {
        const box = $('#cp-uses', d.el);
        if (!box) return;
        if (!r.ok) return (box.innerHTML = A.empty('cloud_off', 'No se pudo cargar', A.err(r.reason)));
        box.innerHTML = r.data.length
          ? `<div class="card"><div class="tl">${r.data
              .map(
                (u) => `<button type="button" class="tl-row" data-act="tx" data-id="${esc(u.tx)}" style="width:100%;text-align:left"><span class="ico-sq ${u.status === 'rejected' ? 'danger' : ''}">${A.ic('receipt_long')}</span><span><b>${esc(u.nick)}</b><small>${esc(u.tx)} · ${esc(A.ago(Date.parse(u.created_at)))}</small></span><b class="num amt">${A.pen(u.amount)}</b></button>`
              )
              .join('')}</div></div>`
          : '<p class="tiny">Nadie lo ha usado todavía.</p>';
      });
  }
  A.section({
    id: 'cupones',
    title: 'Cupones',
    icon: 'confirmation_number',
    group: 'Catálogo y ventas',
    owner: true,
    keys: 'descuento codigo promocion',
    mount(view) {
      view.innerHTML = `${A.head('Cupones', 'Códigos de descuento que tus clientes escriben al comprar. Tú decides cuánto descuentan, hasta cuándo valen y cuántas veces se pueden usar.', `<button class="btn btn-primary btn-sm" type="button" data-act="new">${A.ic('add')}Nuevo cupón</button>`)}
        <section class="card"><div class="card-b flush" id="cp-body"></div></section>`;
      A.acts(view, { new: () => couponDrawer(view, null), edit: (b) => couponDrawer(view, b.dataset.id) });
      loadCp(view);
    },
  });

  /* =================================================================== GANANCIAS */
  const GA = { preset: '30', from: '', to: '', rep: null, loading: false, err: '' };
  const PRESETS = [
    ['today', 'Hoy'],
    ['7', '7 días'],
    ['30', '30 días'],
    ['month', 'Este mes'],
    ['prev', 'Mes pasado'],
    ['custom', 'Elegir fechas'],
  ];
  function range() {
    const t = A.today();
    if (GA.preset === 'today') return [t, t];
    if (GA.preset === '7') return [A.addDays(t, -6), t];
    if (GA.preset === '30') return [A.addDays(t, -29), t];
    if (GA.preset === 'month') return [t.slice(0, 8) + '01', t];
    if (GA.preset === 'prev') {
      const first = t.slice(0, 8) + '01';
      const last = A.addDays(first, -1);
      return [last.slice(0, 8) + '01', last];
    }
    return [GA.from || A.addDays(t, -29), GA.to || t];
  }
  const profitOf = (t) => (Number(t.sales_with_cost) || 0) - (Number(t.cost) || 0);
  function dlt(cur, prev) {
    cur = Number(cur) || 0;
    prev = Number(prev) || 0;
    if (!cur && !prev) return '';
    if (!prev) return `<span class="delta up">${A.ic('arrow_upward')}nuevo</span>`;
    const p = ((cur - prev) / Math.abs(prev)) * 100;
    if (Math.abs(p) < 0.5) return `<span class="delta">${A.ic('trending_flat')}igual</span>`;
    return `<span class="delta ${p > 0 ? 'up' : 'down'}">${A.ic(p > 0 ? 'arrow_upward' : 'arrow_downward')}${A.pct(Math.abs(p))}</span>`;
  }
  function tile(icon, label, value, sub, tone) {
    return `<div class="kpi ${tone || ''}"><div class="kpi-top"><span class="kpi-ico">${A.ic(icon)}</span><span class="kpi-l">${esc(label)}</span></div><div class="kpi-v">${value}</div><div class="kpi-s">${sub || ''}</div></div>`;
  }
  function paintGa(view) {
    const box = $('#ga-body', view);
    if (!box) return;
    if (GA.loading && !GA.rep) return void (box.innerHTML = A.spin('Calculando…'));
    if (GA.err && !GA.rep) return void (box.innerHTML = A.empty('cloud_off', 'No se pudo cargar el reporte', A.err(GA.err)));
    const rep = GA.rep;
    if (!rep) return;
    const t = rep.totals;
    const p = rep.prev;
    const sales = Number(t.sales) || 0;
    const swc = Number(t.sales_with_cost) || 0;
    const cost = Number(t.cost) || 0;
    const profit = swc - cost;
    const margin = swc > 0 ? (profit / swc) * 100 : null;
    const orders = Number(t.orders) || 0;
    const hasCost = swc > 0;
    const partial = sales > 0 && swc < sales - 0.005;
    const days = rep.daily;
    const rows = rep.by_item;
    box.innerHTML = `<div class="stack">
      ${
        sales > 0 && !hasCost
          ? `<div class="callout warn">${A.ic('savings')}<span><b>Todavía no cargaste costos.</b> Sin ellos no se puede calcular tu ganancia. Ve a <a href="#/catalogo" style="text-decoration:underline">Catálogo</a> y escribe cuánto te cuesta cada producto. Aplica a las ventas nuevas.</span></div>`
          : partial
            ? `<div class="callout warn">${A.ic('info')}<span>El <b>${A.pct(((sales - swc) / sales) * 100)}</b> de tus ventas de este período no tiene costo cargado (pedidos anteriores a cargar el costo), así que la ganancia solo cuenta las ventas que sí lo tienen.</span></div>`
            : ''
      }
      <div class="kpis">
        ${tile('shopping_bag', 'Ventas', A.amt(sales), `${A.num(orders)} ${orders === 1 ? 'pedido' : 'pedidos'} ${dlt(sales, p.sales)}`)}
        ${tile('savings', 'Ganancia', hasCost ? A.amt(profit) : '—', hasCost ? `${margin !== null ? 'margen ' + A.pct(margin, 1) : ''} ${dlt(profit, profitOf(p))}` : 'carga tus costos', profit < 0 ? 'danger' : 'ok')}
        ${tile('payments', 'Costo de lo vendido', hasCost ? A.amt(cost) : '—', hasCost ? `${dlt(cost, p.cost)}` : '')}
        ${tile('receipt', 'Ticket promedio', orders ? A.amt(sales / orders) : '—', `${A.num(t.buyers)} ${Number(t.buyers) === 1 ? 'comprador' : 'compradores'}`)}
        ${tile('account_balance_wallet', 'Recargado', A.amt(t.topups), `${A.num(t.topup_count)} ${Number(t.topup_count) === 1 ? 'recarga' : 'recargas'} ${dlt(t.topups, p.topups)}`)}
        ${tile('person_add', 'Clientes nuevos', A.num(t.new_customers), `${dlt(t.new_customers, p.new_customers)} ${Number(t.rejected) ? `· ${A.num(t.rejected)} rechazados` : ''}`)}
      </div>
      <section class="card"><div class="card-h"><div class="card-t">${A.ic('show_chart')}${hasCost ? 'Ventas, costo y ganancia' : 'Ventas'}<small>por día</small></div>
        <button class="btn btn-ghost btn-sm" type="button" data-act="csv">${A.ic('download')}Exportar CSV</button></div>
        <div class="card-b"><div id="ga-chart"></div></div></section>
      <div class="cols-7-5">
        <section class="card"><div class="card-h"><div class="card-t">${A.ic('inventory_2')}Por producto</div></div><div class="card-b flush">${
          rows.length
            ? A.table(
                [
                  { h: 'Producto', p: true, td: (r) => `<div class="cell"><span class="ico-sq">${A.ic((A.PROD[r.kind] || A.PROD.diamonds).icon)}</span><div><b>${esc(A.itemName(r)[0])}</b><small>${A.num(r.orders)} ${Number(r.orders) === 1 ? 'pedido' : 'pedidos'}${r.mode === 'unit' ? ' · ' + A.num(r.qty) + ' u.' : ''}</small></div></div>` },
                  { h: 'Ventas', r: true, td: (r) => `<b class="num amt">${A.pen(r.sales)}</b>` },
                  { h: 'Ganancia', r: true, td: (r) => (Number(r.sales_with_cost) > 0 ? `<span class="amt ${profitOf(r) < 0 ? 'neg' : 'pos'}">${A.pen(profitOf(r))}</span>` : A.chip('sin costo', 'warn')) },
                  { h: 'Margen', r: true, hm: true, td: (r) => (Number(r.sales_with_cost) > 0 ? A.pct((profitOf(r) / Number(r.sales_with_cost)) * 100, 1) : '—') },
                ],
                rows
              )
            : `<div class="card-b">${A.empty('inventory_2', 'Sin ventas en este período', 'Cambia las fechas para ver otro rango.')}</div>`
        }</div></section>
        <div class="stack">
          <section class="card"><div class="card-h"><div class="card-t">${A.ic('workspace_premium')}Mejores clientes</div></div><div class="card-b">${A.charts.hbars(
            rep.top_customers.map((c) => ({ label: c.nick, sub: `${A.num(c.orders)} ped.`, value: Number(c.sales) })),
            { cls: 'c1', empty: 'Aún no hay compras en este período.' }
          )}</div></section>
          <section class="card"><div class="card-h"><div class="card-t">${A.ic('payments')}Recargas por método</div></div><div class="card-b">${A.charts.hbars(
            rep.topup_methods.map((m) => ({ label: m.method, sub: `${A.num(m.n)} ${Number(m.n) === 1 ? 'recarga' : 'recargas'}`, value: Number(m.amount) })),
            { cls: 'c3', empty: 'Aún no hay recargas en este período.' }
          )}</div></section>
          <section class="card"><div class="card-h"><div class="card-t">${A.ic('confirmation_number')}Cupones</div></div><div class="card-b">${A.kv([
            ['Pedidos con cupón', A.num(rep.coupons.orders)],
            ['Vendido con cupón', A.amt(rep.coupons.sales)],
            ['Saldo total de clientes', A.amt(rep.balance_total)],
          ])}</div></section>
        </div>
      </div></div>`;
    const x = days.map((d) => d.day);
    const series = [{ id: 'sales', name: 'Ventas', cls: 'c1', area: !hasCost, data: days.map((d) => Number(d.sales)) }];
    if (hasCost) {
      series.push({ id: 'cost', name: 'Costo', cls: 'c2', data: days.map((d) => Number(d.cost)) });
      series.push({ id: 'profit', name: 'Ganancia', cls: 'c3', data: days.map((d) => Number(d.sales_with_cost) - Number(d.cost)) });
    }
    A.charts.line($('#ga-chart', view), { x, xlabel: A.dayShort, xfull: (d) => A.dayLabel(d, true), fmt: (v) => A.pen(v), series, label: 'Ventas, costo y ganancia por día' });
  }
  async function loadGa(view) {
    const [from, to] = range();
    GA.loading = true;
    GA.err = '';
    paintGa(view);
    const r = await A.rpc('admin_report', { p_from: from, p_to: to });
    GA.loading = false;
    if (r.ok) GA.rep = r.data;
    else GA.err = r.reason;
    if ($('#ga-body', view)) paintGa(view);
  }
  A.section({
    id: 'ganancias',
    title: 'Ganancias',
    icon: 'savings',
    group: 'Catálogo y ventas',
    owner: true,
    keys: 'reportes ventas costos margen utilidad ingresos finanzas',
    mount(view) {
      Object.assign(GA, { preset: '30', from: '', to: '', rep: null, loading: false, err: '' });
      view.innerHTML = `${A.head('Ganancias', 'Cuánto vendes, cuánto te cuesta y cuánto te queda, por día y por producto. Las fechas usan la hora de Perú.')}
        <div class="stack"><div class="bar"><div class="pills" id="ga-pre" role="group" aria-label="Período">${PRESETS.map(([k, l]) => `<button type="button" data-p="${k}" class="${GA.preset === k ? 'active' : ''}">${l}</button>`).join('')}</div>
          <span class="bar hidden" id="ga-custom"><input class="input" id="ga-from" type="date" aria-label="Desde"><span class="tiny">a</span><input class="input" id="ga-to" type="date" aria-label="Hasta"></span></div>
        <div id="ga-body"></div></div>`;
      $('#ga-pre', view).addEventListener('click', (e) => {
        const b = e.target.closest('[data-p]');
        if (!b) return;
        GA.preset = b.dataset.p;
        $$('#ga-pre button', view).forEach((x) => x.classList.toggle('active', x === b));
        $('#ga-custom', view).classList.toggle('hidden', GA.preset !== 'custom');
        if (GA.preset === 'custom') {
          const [f, t] = range();
          $('#ga-from', view).value = GA.from || f;
          $('#ga-to', view).value = GA.to || t;
        }
        loadGa(view);
      });
      ['from', 'to'].forEach((k) =>
        $(`#ga-${k}`, view).addEventListener('change', (e) => {
          GA[k] = e.target.value;
          if (GA.from && GA.to && GA.from > GA.to) [GA.from, GA.to] = [GA.to, GA.from];
          loadGa(view);
        })
      );
      A.acts(view, {
        csv: () => {
          const rep = GA.rep;
          if (!rep) return;
          A.csv(
            `vodka-ganancias-${rep.from}_a_${rep.to}.csv`,
            ['Fecha', 'Pedidos', 'Ventas (S/)', 'Costo (S/)', 'Ganancia (S/)', 'Recargas (S/)'],
            rep.daily.map((d) => [d.day, d.orders, Number(d.sales).toFixed(2), Number(d.cost).toFixed(2), (Number(d.sales_with_cost) - Number(d.cost)).toFixed(2), Number(d.topups).toFixed(2)])
          );
        },
      });
      this._view = view;
      loadGa(view);
    },
    unmount() {
      this._view = null;
    },
  });
})();
