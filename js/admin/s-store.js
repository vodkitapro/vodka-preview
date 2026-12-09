/* ==========================================================================
   VODKA STORE · admin/s-store.js
   Lo que ve el cliente en la tienda, y que la persona titular maneja desde aquí:
     · Cuentas en venta   (fotos, precio y estado; salen en cuentas.html)
     · Avisos             (franja sobre la cabecera, con fechas)
     · Mantenimiento      (pausar la tienda, las recargas o solo algunos productos)
     · Ranking            (el ranking del mes sin tapar para entregar premios; la titular elige premios y qué se muestra)
     · Ajustes            (contacto, recargas, puntos, dólar y métodos de pago con QR)
   Todo se escribe con funciones del servidor que exigen ser titular (is_owner()).
   ========================================================================== */
(function () {
  'use strict';
  const A = window.ADM;
  const V = A.V;
  const sb = A.sb;
  const { esc, ui, $, $$ } = A;

  const HTTPS = /^https:\/\/[^\s]+$/;
  const URL_OR_PAGE = /^(https:\/\/[^\s]+|[A-Za-z0-9_][A-Za-z0-9_.\/?#=&%-]*)$/;
  const MAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
  /* Número con hasta `d` decimales, aceptando coma o punto; '' → null; algo raro → NaN */
  const parseDec = (s, d) => {
    const t = String(s == null ? '' : s).trim();
    if (!t) return null;
    return new RegExp(`^\\d{1,6}([.,]\\d{1,${d}})?$`).test(t) ? Number(t.replace(',', '.')) : NaN;
  };

  /* Sube varias imágenes seguidas y devuelve las rutas que sí se subieron */
  async function uploadMany(files, folder, room, opts, note) {
    const list = Array.from(files).slice(0, Math.max(0, room));
    const out = [];
    for (let i = 0; i < list.length; i++) {
      if (note) note(list.length > 1 ? `Subiendo ${i + 1} de ${list.length}…` : 'Subiendo…');
      const r = await A.upload(list[i], folder, opts);
      if (r.ok) out.push(r.path);
      else ui.toast(A.uploadMsg[r.reason] || A.uploadMsg.upload, 'err');
    }
    if (note) note('');
    return out;
  }
  /* Los elementos con role="button" también se activan con Enter o Espacio */
  const kbd = (root) =>
    root.addEventListener('keydown', (e) => {
      if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('[role="button"][data-act]')) {
        e.preventDefault();
        e.target.click();
      }
    });

  /* Ajustes de la tienda (store_settings es de lectura pública; solo la titular escribe) */
  const DEF = { contact: {}, topup: { min: 5, max: 1000 }, points_per_sol: 10, usdt_rate: 3.7, maintenance: { on: false, topups: false, cats: [], msg: '' }, ranking: { on: true, ticker: true, resellers: false, note: '', prizes: [] } };
  const ST = { map: null, err: '' };
  async function loadSettings() {
    const r = await A.run(sb.from('store_settings').select('key,value'));
    if (r.ok) {
      ST.map = Object.fromEntries(r.data.map((x) => [x.key, x.value]));
      ST.err = '';
    } else ST.err = r.reason;
    return r;
  }
  const getSet = (k) => (ST.map && ST.map[k] != null ? ST.map[k] : DEF[k]);
  async function saveSet(key, value) {
    const r = await A.rpc('admin_set_setting', { p_key: key, p_value: value });
    if (r.ok) {
      ST.map = Object.assign(ST.map || {}, { [key]: r.data });
      if (V.shopData && V.shopData.refresh) V.shopData.refresh(); // la tienda de esta misma pestaña también lo ve
    }
    return r;
  }

  /* ================================================================== CUENTAS */
  const ACC = { rows: [], loading: false, err: '', init: false };
  const ACC_ST = { available: ['Disponible', 'ok', 'check_circle'], reserved: ['Reservada', 'warn', 'schedule'], sold: ['Vendida', '', 'sell'] };

  function accTile(a) {
    const img = a.images && a.images[0] ? A.imgUrl(a.images[0]) : '';
    const s = ACC_ST[a.status] || ACC_ST.available;
    const n = (a.images || []).length;
    return `<article class="tile acc${a.active ? '' : ' off'}" data-act="edit" data-id="${esc(a.id)}" tabindex="0" role="button" aria-label="Editar ${esc(a.title)}">
      <div class="tile-img">${img ? `<img src="${esc(img)}" alt="" loading="lazy">` : A.ic('image')}<span class="chip ${s[1]}">${A.ic(s[2])}${s[0]}</span></div>
      <div class="tile-b"><b>${esc(a.title)}</b><span class="num amt">${A.pen(a.price_pen)}</span>
        <small class="tiny">${n} ${n === 1 ? 'foto' : 'fotos'}${a.active ? '' : ' · oculta en la tienda'}</small></div></article>`;
  }
  function paintAcc(view) {
    const box = $('#acc-body', view);
    if (!box) return;
    if (!ACC.init) return void (box.innerHTML = A.spin('Cargando cuentas…'));
    if (ACC.err && !ACC.rows.length) return void (box.innerHTML = A.empty('cloud_off', 'No se pudieron cargar las cuentas', A.err(ACC.err), '<button class="btn btn-ghost" type="button" data-act="retry">Reintentar</button>'));
    if (!ACC.rows.length)
      return void (box.innerHTML = A.empty('badge', 'Todavía no vendes cuentas', 'Publica una cuenta de Free Fire con sus fotos y su precio. Sale en la página «Cuentas» de la tienda y el cliente te consulta por WhatsApp.', `<button class="btn btn-primary" type="button" data-act="new">${A.ic('add')}Publicar una cuenta</button>`));
    const n = (s) => ACC.rows.filter((r) => r.status === s).length;
    box.innerHTML = `<div class="bar" style="margin-bottom:1rem">${A.chip(`${n('available')} disponibles`, 'ok', 'check_circle')}${n('reserved') ? A.chip(`${n('reserved')} reservadas`, 'warn', 'schedule') : ''}${n('sold') ? A.chip(`${n('sold')} vendidas`, '', 'sell') : ''}</div>
      <div class="cols-auto">${ACC.rows.map(accTile).join('')}</div>`;
  }
  async function loadAcc(view) {
    ACC.loading = true;
    ACC.err = '';
    const r = await A.run(sb.from('sale_accounts').select('*').order('sort', { ascending: true }).order('created_at', { ascending: false }));
    ACC.loading = false;
    ACC.init = true;
    if (r.ok) ACC.rows = r.data;
    else ACC.err = r.reason;
    if ($('#acc-body', view)) paintAcc(view);
  }

  function accDrawer(view, id) {
    const a = id ? ACC.rows.find((x) => x.id === id) : null;
    if (id && !a) return;
    const orig = a ? a.images.slice() : [];
    let imgs = orig.slice();
    const added = new Set(); // subidas en esta ventana: si no se guarda, se borran del almacenamiento
    let saved = false;
    let uploading = false;
    const thumbs = () =>
      imgs
        .map(
          (p, i) =>
            `<div class="thumb"><img src="${esc(A.imgUrl(p))}" alt="Foto ${i + 1}" ${i ? `data-act="img-cover" data-i="${i}" title="Tocar para hacerla portada" style="cursor:pointer"` : ''}>${i === 0 ? '<span class="cv">Portada</span>' : ''}<button type="button" data-act="img-rm" data-i="${i}" aria-label="Quitar la foto ${i + 1}">${A.ic('close')}</button></div>`
        )
        .join('') + (imgs.length < 6 ? `<label class="thumb add" role="button" tabindex="0" aria-label="Agregar fotos">${A.ic('add_a_photo')}<input type="file" accept="image/png,image/jpeg,image/webp" multiple hidden></label>` : '');
    const d = A.drawer({
      title: a ? 'Editar cuenta' : 'Nueva cuenta en venta',
      sub: a ? 'Los cambios se ven en la tienda al guardar' : 'Aparecerá en la página «Cuentas» de la tienda',
      icon: 'badge',
      onClose: () => {
        if (!saved) A.rmImages([...added]);
      },
      body: `<div class="fgrid">
          ${A.fld({ name: 'title', label: 'Título', value: a ? a.title : '', req: true, max: 80, placeholder: 'Cuenta nivel 70 con Elite Pass', full: true })}
          ${A.fld({ type: 'textarea', name: 'description', label: 'Descripción', value: a ? a.description || '' : '', max: 600, placeholder: 'Nivel, personajes, skins, diamantes… lo que el cliente quiere saber.', full: true })}
          ${A.fld({ name: 'price', label: 'Precio (S/)', value: a ? A.f2(a.price_pen) : '', req: true, attrs: 'inputmode="decimal"', placeholder: '85.00' })}
          ${A.fld({ type: 'select', name: 'status', label: 'Estado', value: a ? a.status : 'available', options: [['available', 'Disponible'], ['reserved', 'Reservada'], ['sold', 'Vendida']] })}
          <div class="field full"><label>Fotos <small class="tiny">· hasta 6 · la primera es la portada · toca una foto para hacerla portada</small></label>
            <div class="thumbs" id="acc-thumbs">${thumbs()}</div><span class="hint" data-up></span></div>
          <div class="full">${A.sw({ name: 'active', label: 'Visible en la tienda', sub: 'Si lo apagas, la cuenta no aparece en la página «Cuentas».', checked: a ? a.active : true })}</div>
        </div><p class="field-msg err" data-ferr role="status"></p>`,
      foot: `${a ? `<button class="btn btn-ghost" type="button" data-act="del">${A.ic('delete')}Eliminar</button>` : ''}<button class="btn btn-primary" type="button" data-act="save">${A.ic('check')}${a ? 'Guardar' : 'Publicar'}</button>`,
      acts: {
        'img-rm': (b) => {
          imgs.splice(+b.dataset.i, 1);
          $('#acc-thumbs', d.el).innerHTML = thumbs();
        },
        'img-cover': (b) => {
          imgs.unshift(imgs.splice(+b.dataset.i, 1)[0]);
          $('#acc-thumbs', d.el).innerHTML = thumbs();
        },
        save: async (b) => {
          const x = A.read(d.el);
          const err = (m) => ($('[data-ferr]', d.el).textContent = m);
          const title = x.title.trim();
          const price = A.parseMoney(x.price);
          if (title.length < 3) return err('El título tiene que tener al menos 3 letras.');
          if (price === null || Number.isNaN(price) || price <= 0) return err('Escribe el precio (ejemplo: 85 u 85.50).');
          if (uploading) return err('Espera a que terminen de subir las fotos.');
          err('');
          const p = { title, description: x.description.trim(), price, status: x.status, active: x.active, images: imgs };
          if (a) p.id = a.id;
          const r = await A.busy(b, () => A.rpc('admin_save_account', { p }));
          if (!r.ok) return err(A.err(r.reason));
          saved = true;
          const keep = new Set(imgs);
          A.rmImages([...orig, ...added].filter((q) => !keep.has(q)));
          const i = ACC.rows.findIndex((z) => z.id === r.data.id);
          if (i >= 0) ACC.rows[i] = r.data;
          else ACC.rows.unshift(r.data);
          paintAcc(view);
          ui.toast(a ? 'Cuenta guardada' : 'Cuenta publicada', 'ok');
          d.close();
        },
        del: async (b) => {
          const ok = await A.confirm({ icon: 'delete', tone: 'warn', title: '¿Eliminar esta cuenta?', sub: `Se borra «${esc(a.title)}» con sus fotos, para siempre. Si solo quieres que no se vea, márcala como vendida o apaga «Visible».`, ok: 'Sí, eliminar', danger: true, okIcon: 'delete' });
          if (!ok) return;
          const r = await A.busy(b, () => A.rpc('admin_delete_account', { p_id: a.id }));
          if (!r.ok) return ui.toast(A.err(r.reason), 'err');
          A.rmImages(r.data.images || []);
          ACC.rows = ACC.rows.filter((z) => z.id !== a.id);
          paintAcc(view);
          ui.toast('Cuenta eliminada', 'ok');
          d.close();
        },
      },
      onOpen(ctl) {
        ctl.el.addEventListener('change', async (e) => {
          if (!e.target.matches('.thumbs input[type="file"]')) return;
          const files = Array.from(e.target.files || []);
          e.target.value = '';
          if (!files.length || uploading) return;
          uploading = true;
          const hint = $('[data-up]', ctl.el);
          const got = await uploadMany(files, 'cuentas', 6 - imgs.length, { max: 1280, q: 0.82 }, (t) => (hint.textContent = t));
          uploading = false;
          if (ctl.closed) return A.rmImages(got); // se cerró la ventana mientras subían
          got.forEach((p) => {
            imgs.push(p);
            added.add(p);
          });
          $('#acc-thumbs', ctl.el).innerHTML = thumbs();
        });
        kbd(ctl.el);
        ctl.el.addEventListener('keydown', (e) => {
          if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('.thumb.add')) {
            e.preventDefault();
            $('input', e.target).click();
          }
        });
      },
    });
  }

  A.section({
    id: 'cuentas',
    title: 'Cuentas en venta',
    icon: 'badge',
    group: 'Tienda',
    owner: true,
    keys: 'vender cuentas free fire fotos publicar',
    mount(view, params, alive) {
      view.innerHTML = `${A.head('Cuentas en venta', 'Cuentas de Free Fire que vendes aparte de las recargas. El cliente las ve en la página «Cuentas» de la tienda y te escribe por WhatsApp para comprarla.', `<button class="btn btn-primary btn-sm" type="button" data-act="new">${A.ic('add')}Nueva cuenta</button>`)}
        <div id="acc-body"></div>`;
      this._view = view;
      A.acts(view, { new: () => accDrawer(view, null), edit: (b) => accDrawer(view, b.dataset.id), retry: () => loadAcc(view) });
      kbd(view);
      paintAcc(view);
      return loadAcc(view);
    },
    refresh() {
      if (this._view) return loadAcc(this._view);
    },
    unmount() {
      this._view = null;
    },
  });

  /* =================================================================== AVISOS */
  const AN = { rows: [], loading: false, err: '', init: false };
  const AKIND = { info: ['Información', 'info'], promo: ['Promoción', 'local_fire_department'], warning: ['Importante', 'warning'], success: ['Buena noticia', 'celebration'] };
  const anState = (a) => {
    const now = Date.now();
    if (!a.active) return ['Apagado', ''];
    if (a.ends_at && Date.parse(a.ends_at) <= now) return ['Terminó', 'danger'];
    if (a.starts_at && Date.parse(a.starts_at) > now) return ['Programado', 'warn'];
    return ['Visible ahora', 'ok'];
  };
  const annHTML = (a) =>
    `<div class="ann ${a.kind === 'info' ? '' : esc(a.kind)}">${A.ic((AKIND[a.kind] || AKIND.info)[1])}<span>${esc(a.message || 'Así se verá tu aviso')}</span>${a.link_url ? `<a role="presentation">${esc(a.link_label || 'Ver más')}</a>` : ''}</div>`;
  function anCard(a) {
    const [txt, tone] = anState(a);
    const when = [a.starts_at ? 'desde ' + A.date(Date.parse(a.starts_at)) : '', a.ends_at ? 'hasta ' + A.date(Date.parse(a.ends_at)) : ''].filter(Boolean).join(' ') || 'sin fecha de fin';
    return `<article class="svc" data-id="${esc(a.id)}">${annHTML(a)}
      <div class="bar"><span class="chip ${tone}">${txt}</span><span class="tiny">${esc(when)}</span><span class="grow"></span>
        <label class="switch" title="Encender o apagar"><input type="checkbox" data-tg="${esc(a.id)}" ${a.active ? 'checked' : ''} aria-label="Aviso visible"></label>
        <button class="btn btn-ghost btn-sm" type="button" data-act="edit" data-id="${esc(a.id)}">${A.ic('edit')}Editar</button></div></article>`;
  }
  function paintAn(view) {
    const box = $('#an-body', view);
    if (!box) return;
    if (!AN.init) return void (box.innerHTML = A.spin('Cargando avisos…'));
    if (AN.err && !AN.rows.length) return void (box.innerHTML = A.empty('cloud_off', 'No se pudieron cargar los avisos', A.err(AN.err), '<button class="btn btn-ghost" type="button" data-act="retry">Reintentar</button>'));
    if (!AN.rows.length)
      return void (box.innerHTML = A.empty('campaign', 'No hay avisos', 'Crea uno para anunciar una promo, un cambio de horario o una novedad. Sale como una franja sobre la cabecera de la tienda.', `<button class="btn btn-primary" type="button" data-act="new">${A.ic('add')}Crear un aviso</button>`));
    box.innerHTML = `<div class="stack" style="gap:.8rem">${AN.rows.map(anCard).join('')}</div>`;
  }
  async function loadAn(view) {
    AN.loading = true;
    AN.err = '';
    const r = await A.rpc('admin_announcements');
    AN.loading = false;
    AN.init = true;
    if (r.ok) AN.rows = r.data;
    else AN.err = r.reason;
    if ($('#an-body', view)) paintAn(view);
  }
  function anCheck(x) {
    if (x.message.trim().length < 3) return 'Escribe el mensaje del aviso (mínimo 3 letras).';
    const u = x.link_url.trim();
    if (u && !URL_OR_PAGE.test(u)) return A.err('bad_link');
    if (x.starts_at && x.ends_at && Date.parse(A.fromInput(x.ends_at)) <= Date.parse(A.fromInput(x.starts_at))) return A.err('bad_dates');
    return '';
  }
  function anDrawer(view, id) {
    const a = id ? AN.rows.find((x) => x.id === id) : null;
    if (id && !a) return;
    const kind = a ? a.kind : 'info';
    const d = A.drawer({
      title: a ? 'Editar aviso' : 'Nuevo aviso',
      sub: 'Franja sobre la cabecera de la tienda',
      icon: 'campaign',
      body: `<div class="fgrid">
          <div class="field full"><label>Vista previa</label><div id="an-prev">${annHTML(a || { kind, message: '' })}</div></div>
          <div class="field full"><label>Tipo de aviso</label><div class="opts" role="radiogroup">${Object.entries(AKIND)
            .map(([k, [n, i]]) => `<label class="opt"><input type="radio" name="kind" value="${k}" ${k === kind ? 'checked' : ''}>${A.ic(i)}${n}</label>`)
            .join('')}</div></div>
          ${A.fld({ type: 'textarea', name: 'message', label: 'Mensaje', value: a ? a.message : '', req: true, max: 200, placeholder: '¡Doble de puntos este fin de semana en todas tus compras!', full: true, attrs: 'rows="2"' })}
          ${A.fld({ name: 'link_label', label: 'Texto del botón (opcional)', value: a ? a.link_label || '' : '', max: 30, placeholder: 'Ver ofertas' })}
          ${A.fld({ name: 'link_url', label: 'A dónde lleva (opcional)', value: a ? a.link_url || '' : '', placeholder: 'diamantes.html  o  https://…', hint: 'Una página de la tienda (diamantes.html) o un enlace que empiece con https://' })}
          ${A.fld({ name: 'starts_at', type: 'datetime-local', label: 'Empieza (opcional)', value: a ? A.toInput(a.starts_at) : '' })}
          ${A.fld({ name: 'ends_at', type: 'datetime-local', label: 'Termina (opcional)', value: a ? A.toInput(a.ends_at) : '' })}
          <div class="full">${A.sw({ name: 'active', label: 'Encendido', sub: 'Si lo apagas, no se muestra aunque esté dentro de las fechas.', checked: a ? a.active : true })}</div>
        </div><p class="field-msg err" data-ferr role="status"></p>`,
      foot: `${a ? `<button class="btn btn-ghost" type="button" data-act="del">${A.ic('delete')}Eliminar</button>` : ''}<button class="btn btn-primary" type="button" data-act="save">${A.ic('check')}${a ? 'Guardar' : 'Crear aviso'}</button>`,
      acts: {
        save: async (b) => {
          const x = A.read(d.el);
          const msg = anCheck(x);
          $('[data-ferr]', d.el).textContent = msg;
          if (msg) return;
          const p = { kind: x.kind, message: x.message.trim(), link_label: x.link_label.trim(), link_url: x.link_url.trim(), starts_at: A.fromInput(x.starts_at) || '', ends_at: A.fromInput(x.ends_at) || '', active: x.active };
          if (a) p.id = a.id;
          const r = await A.busy(b, () => A.rpc('admin_save_announcement', { p }));
          if (!r.ok) return ($('[data-ferr]', d.el).textContent = A.err(r.reason));
          const i = AN.rows.findIndex((z) => z.id === r.data.id);
          if (i >= 0) AN.rows[i] = r.data;
          else AN.rows.unshift(r.data);
          paintAn(view);
          ui.toast(a ? 'Aviso guardado' : 'Aviso creado', 'ok');
          if (V.shopData && V.shopData.refresh) V.shopData.refresh();
          d.close();
        },
        del: async (b) => {
          const ok = await A.confirm({ icon: 'delete', tone: 'warn', title: '¿Eliminar este aviso?', sub: 'Se quita de la tienda y no se puede recuperar. Si solo quieres pausarlo, apágalo con el interruptor.', ok: 'Sí, eliminar', danger: true, okIcon: 'delete' });
          if (!ok) return;
          const r = await A.busy(b, () => A.rpc('admin_delete_announcement', { p_id: a.id }));
          if (!r.ok) return ui.toast(A.err(r.reason), 'err');
          AN.rows = AN.rows.filter((z) => z.id !== a.id);
          paintAn(view);
          ui.toast('Aviso eliminado', 'ok');
          if (V.shopData && V.shopData.refresh) V.shopData.refresh();
          d.close();
        },
      },
      onOpen(ctl) {
        const upd = () => {
          const x = A.read(ctl.el);
          $('#an-prev', ctl.el).innerHTML = annHTML({ kind: x.kind, message: x.message.trim(), link_label: x.link_label.trim(), link_url: x.link_url.trim() });
        };
        ctl.el.addEventListener('input', upd);
        ctl.el.addEventListener('change', upd);
      },
    });
  }

  A.section({
    id: 'avisos',
    title: 'Avisos',
    icon: 'campaign',
    group: 'Tienda',
    owner: true,
    keys: 'anuncio banner franja promocion noticia',
    mount(view) {
      view.innerHTML = `${A.head('Avisos de la tienda', 'Un mensaje corto que se ve arriba de toda la tienda: una promo, un cambio de horario, una novedad. Puedes programar cuándo empieza y cuándo termina.', `<button class="btn btn-primary btn-sm" type="button" data-act="new">${A.ic('add')}Nuevo aviso</button>`)}
        <div id="an-body"></div>`;
      this._view = view;
      A.acts(view, { new: () => anDrawer(view, null), edit: (b) => anDrawer(view, b.dataset.id), retry: () => loadAn(view) });
      view.addEventListener('change', async (e) => {
        const t = e.target.closest && e.target.closest('[data-tg]');
        if (!t) return;
        const a = AN.rows.find((x) => x.id === t.dataset.tg);
        if (!a) return;
        const want = t.checked;
        t.disabled = true;
        const r = await A.rpc('admin_save_announcement', { p: { id: a.id, active: want } });
        if (!r.ok) {
          ui.toast(A.err(r.reason), 'err');
        } else {
          Object.assign(a, r.data);
          ui.toast(want ? 'Aviso encendido' : 'Aviso apagado', 'ok');
          if (V.shopData && V.shopData.refresh) V.shopData.refresh();
        }
        if (this._view) paintAn(view);
      });
      paintAn(view);
      return loadAn(view);
    },
    refresh() {
      if (this._view) return loadAn(this._view);
    },
    tick() {
      if (this._view && AN.init && AN.rows.length) paintAn(this._view);
    },
    unmount() {
      this._view = null;
    },
  });

  /* ============================================================ MANTENIMIENTO */
  const CATS = [
    ['diamonds', 'Diamantes', 'diamond'],
    ['fragments', 'Fragmentos', 'auto_awesome'],
    ['boxes', 'Cajas', 'inventory_2'],
    ['cards', 'Tarjetas y pase', 'card_membership'],
  ];
  const MA_PRESETS = ['Estamos actualizando precios. Volvemos en unos minutos.', 'Mantenimiento programado. Gracias por tu paciencia.', 'Estamos descansando. Volvemos mañana desde las 9 a. m.'];
  const maNorm = (m) => ({ on: !!m.on, topups: !!m.topups, cats: (m.cats || []).filter((c) => CATS.some((k) => k[0] === c)).sort(), msg: String(m.msg || '').trim() });
  function maSummary(m) {
    if (m.on) return ['construction', 'La tienda está en mantenimiento', 'Nadie puede comprar ni recargar. Tú y tu equipo siguen pudiendo entrar.', 'danger', 'Pausada'];
    const bits = [];
    if (m.topups) bits.push('las recargas');
    if (m.cats.length) bits.push(m.cats.map((c) => (CATS.find((k) => k[0] === c) || [0, c])[1].toLowerCase()).join(', '));
    if (bits.length) return ['pause_circle', 'Hay partes de la tienda en pausa', `En pausa: ${bits.join(' y ')}. Lo demás funciona normal.`, 'warn', 'Pausa parcial'];
    return ['storefront', 'La tienda está abierta', 'Todo funciona con normalidad: tus clientes pueden comprar y recargar.', 'ok', 'Abierta'];
  }
  function maPaint(view) {
    const box = $('#ma-body', view);
    if (!box) return;
    if (!ST.map) return void (box.innerHTML = ST.err ? A.empty('cloud_off', 'No se pudieron cargar los ajustes', A.err(ST.err), '<button class="btn btn-ghost" type="button" data-act="retry">Reintentar</button>') : A.spin());
    const cur = maNorm(getSet('maintenance'));
    const [icon, title, sub, tone, chip] = maSummary(cur);
    box.innerHTML = `<div class="stack">
      <section class="card ma-state ${tone}" id="ma-state"><div class="card-b ma-hero"><span class="ico-sq ${tone === 'ok' ? 'ok' : tone}">${A.ic(icon)}</span><div class="grow"><b>${esc(title)}</b><p>${esc(sub)}</p></div>${A.chip(chip, tone)}</div></section>
      <div class="cols-7-5">
        <section class="card"><div class="card-h"><div class="card-t">${A.ic('pause_circle')}Qué quieres pausar</div></div><div class="card-b" id="ma-form"><div class="stack" style="gap:.8rem">
          ${A.sw({ name: 'on', label: 'Pausar toda la tienda', sub: 'Nadie puede comprar ni recargar. Tú y tu equipo sí.', checked: cur.on })}
          ${A.sw({ name: 'topups', label: 'Pausar solo las recargas', sub: 'Se puede comprar con el saldo que ya tienen, pero no recargar.', checked: cur.topups })}
          <div class="field"><label>Pausar solo estos productos</label><div class="opts">${CATS.map(([k, n, i]) => `<label class="opt"><input type="checkbox" name="cat_${k}" ${cur.cats.includes(k) ? 'checked' : ''}>${A.ic(i)}${n}</label>`).join('')}</div>
            <span class="hint">Los demás productos se siguen vendiendo.</span></div></div></div></section>
        <section class="card"><div class="card-h"><div class="card-t">${A.ic('chat')}Mensaje para tus clientes</div></div><div class="card-b"><div class="stack" style="gap:.8rem">
          <div class="reason-chips">${MA_PRESETS.map((p) => `<button type="button" class="chip-btn" data-act="preset" data-m="${esc(p)}">${esc(p)}</button>`).join('')}</div>
          <div class="field"><textarea class="textarea" name="msg" maxlength="160" rows="3" placeholder="Qué les quieres decir (opcional)">${esc(cur.msg)}</textarea><span class="hint"><span data-n>${cur.msg.length}</span>/160 · si lo dejas vacío, se muestra un mensaje estándar.</span></div>
          <div><span class="lbl">Así lo verá el cliente</span><div id="ma-prev" style="margin-top:.4rem"></div></div></div></div></section></div>
      <div class="bar"><span class="field-msg warn" id="ma-dirty" role="status"></span><span class="grow"></span>
        <button class="btn btn-primary" type="button" data-act="save" disabled>${A.ic('check')}Guardar cambios</button></div></div>`;
    maSync(view);
  }
  const maRead = (view) => {
    const root = $('#ma-body', view);
    const x = A.read(root);
    return { on: !!x.on, topups: !!x.topups, cats: CATS.filter(([k]) => x['cat_' + k]).map(([k]) => k).sort(), msg: String(x.msg || '').trim() };
  };
  function maSync(view) {
    const d = maRead(view);
    const cur = maNorm(getSet('maintenance'));
    const dirty = JSON.stringify(d) !== JSON.stringify(cur);
    const root = $('#ma-body', view);
    $('[data-act="save"]', root).disabled = !dirty;
    $('#ma-dirty', root).textContent = dirty ? 'Tienes cambios sin guardar.' : '';
    const n = $('[data-n]', root);
    if (n) n.textContent = d.msg.length;
    const paused = d.on || d.topups || d.cats.length;
    $('#ma-prev', root).innerHTML = paused
      ? `<div class="ann warning">${A.ic('construction')}<span>${esc(d.msg || (d.on ? 'Estamos en mantenimiento. Volvemos pronto.' : 'Una parte de la tienda está en pausa por ahora.'))}</span></div>`
      : '<span class="tiny">La tienda está abierta: no se muestra ningún mensaje.</span>';
  }
  A.section({
    id: 'mantenimiento',
    title: 'Mantenimiento',
    icon: 'construction',
    group: 'Tienda',
    owner: true,
    keys: 'pausar cerrar tienda recargas vacaciones',
    mount(view) {
      view.innerHTML = `${A.head('Mantenimiento', 'Pausa la tienda cuando necesites ordenar algo: cambiar precios, atender un problema o descansar. Tú y tu equipo siguen pudiendo entrar al panel y comprar.')}<div id="ma-body">${A.spin()}</div>`;
      this._view = view;
      const body = $('#ma-body', view);
      A.acts(view, {
        retry: async () => {
          await loadSettings();
          maPaint(view);
        },
        preset: (b) => {
          $('[name="msg"]', body).value = b.dataset.m;
          maSync(view);
        },
        save: async (b) => {
          const d = maRead(view);
          const was = maNorm(getSet('maintenance'));
          if (d.on && !was.on) {
            const ok = await A.confirm({ icon: 'construction', tone: 'warn', title: '¿Pausar toda la tienda?', sub: 'Desde que guardes, ningún cliente podrá comprar ni recargar hasta que la vuelvas a abrir.', ok: 'Sí, pausarla', okIcon: 'pause' });
            if (!ok) return;
          }
          const r = await A.busy(b, () => saveSet('maintenance', d));
          if (!r.ok) return ui.toast(A.err(r.reason), 'err');
          ui.toast(d.on || d.topups || d.cats.length ? 'Pausa guardada' : 'La tienda quedó abierta', 'ok');
          maPaint(view);
        },
      });
      body.addEventListener('input', () => $('[data-act="save"]', body) && maSync(view));
      body.addEventListener('change', () => $('[data-act="save"]', body) && maSync(view));
      return loadSettings().then(() => this._view && maPaint(view));
    },
    unmount() {
      this._view = null;
    },
  });

  /* ================================================================= RANKING */
  /* El ranking del mes SIN tapar los nombres (para escribirles a los ganadores y entregar los premios) y, solo para la
     persona titular, lo que la tienda muestra: los premios y los interruptores del ranking y de las compras en vivo.
     El ranking lo calcula el servidor (admin_ranking: diamantes de pedidos ENTREGADOS, mes de Lima); lo que se
     muestra en la tienda se guarda como el ajuste «ranking» (admin_set_setting, solo titular). */
  const RK_ICONS = [
    ['emoji_events', 'Trofeo'],
    ['military_tech', 'Medalla'],
    ['workspace_premium', 'Insignia'],
    ['diamond', 'Diamante'],
    ['redeem', 'Regalo'],
    ['card_giftcard', 'Tarjeta de regalo'],
    ['star', 'Estrella'],
    ['local_fire_department', 'Fuego'],
    ['bolt', 'Rayo'],
    ['sports_esports', 'Videojuego'],
  ];
  const RK_NEW_ICON = ['emoji_events', 'military_tech', 'workspace_premium', 'star', 'redeem']; // ícono sugerido para un premio nuevo, según su puesto
  const RK_MAX = 5;
  const RK_PAGE = 20;
  const RK = { tab: 'now', limit: RK_PAGE, data: { 0: null, 1: null }, err: '', seq: 0 };

  /* Lo guardado, ya limpio (mismas reglas que el servidor), para comparar con lo escrito en el formulario */
  const rkNorm = (x) => {
    x = x && typeof x === 'object' ? x : {};
    const s = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
    return {
      on: x.on !== false,
      ticker: x.ticker !== false,
      resellers: x.resellers === true,
      note: s(x.note, 200),
      prizes: (Array.isArray(x.prizes) ? x.prizes : []).slice(0, RK_MAX).map((p) => ({
        title: s(p && p.title, 40),
        goal: s(p && p.goal, 80),
        reward: s(p && p.reward, 80),
        icon: p && /^[a-z0-9_]{2,30}$/.test(p.icon || '') ? p.icon : 'emoji_events',
      })),
    };
  };
  const rkCfg = () => rkNorm(getSet('ranking'));
  const rkRead = (root) => {
    const x = A.read(root);
    const prizes = [];
    for (let i = 0; i < RK_MAX && 'title_' + i in x; i++) prizes.push({ title: x['title_' + i], goal: x['goal_' + i], reward: x['reward_' + i], icon: x['icon_' + i] });
    return rkNorm({ on: x.on, ticker: x.ticker, resellers: x.resellers, note: x.note, prizes });
  };
  const rkMonth = (ts) => {
    const t = new Date(ts).toLocaleDateString('es-PE', { month: 'long', year: 'numeric', timeZone: 'America/Lima' });
    return t.charAt(0).toUpperCase() + t.slice(1);
  };

  /* ---- pestañas */
  function rkTabs(view) {
    const tabs = [['now', 'Este mes'], ['last', 'Mes pasado']].concat(A.isOwner() ? [['set', 'Configurar']] : []);
    $('#rk-tabs', view).innerHTML = tabs.map(([k, l]) => `<button type="button" data-t="${k}" class="${RK.tab === k ? 'active' : ''}">${l}</button>`).join('');
  }

  /* ---- la tabla del ranking */
  function rkMsg(r, back, month) {
    const cfg = rkCfg();
    const prize = cfg.prizes[r.pos - 1];
    const who = `Hola ${r.nick} 👋 soy del equipo de ${A.brand}.`;
    if (!back) return `${who} Vas en el puesto ${r.pos} del ranking de este mes con ${A.num(r.diamonds)} diamantes. ¡Sigue así!`;
    if (prize) return `${who} Quedaste en el puesto ${r.pos} del ranking de ${month} con ${A.num(r.diamonds)} diamantes. Tu premio: ${prize.title}${prize.reward ? ' · ' + prize.reward : ''}. ¿Me confirmas tu ID de Free Fire para entregártelo?`;
    return `${who} Quedaste en el puesto ${r.pos} del ranking de ${month}. ¡Gracias por jugar con nosotros!`;
  }
  function rkPaintTable(view) {
    const box = $('#rk-body', view);
    if (!box) return;
    const back = RK.tab === 'last' ? 1 : 0;
    const d = RK.data[back];
    if (!d) {
      box.innerHTML = RK.err ? A.empty('cloud_off', 'No se pudo cargar el ranking', A.err(RK.err), '<button class="btn btn-ghost" type="button" data-act="rk-retry">Reintentar</button>') : A.spin('Cargando el ranking…');
      return;
    }
    const cfg = rkCfg();
    const from = Date.parse(d.from);
    const month = rkMonth(from);
    const left = Math.max(0, Math.ceil((Date.parse(d.to) - Date.now()) / 864e5) - 1);
    const chips = [A.chip(month, '', 'calendar_month'), A.chip(`${A.num(d.total)} ${Number(d.total) === 1 ? 'comprador' : 'compradores'}`, '', 'groups'), A.chip(`${A.num(d.diamonds)} diamantes`, '', 'diamond')];
    chips.push(back ? A.chip('Mes cerrado', 'ok', 'lock_clock') : A.chip(left === 0 ? 'Último día del mes' : `Se reinicia en ${left} ${left === 1 ? 'día' : 'días'}`, 'warn', 'timer'));
    if (!cfg.on) chips.push(A.chip('Oculto en la tienda', 'warn', 'visibility_off'));
    const rows = d.rows || [];
    const rules = `Cuentan los diamantes de los pedidos ya entregados dentro del mes (hora de Lima). Quedan fuera el equipo${cfg.resellers ? '' : ', los revendedores'} y las cuentas bloqueadas. Si hay empate, queda arriba quien llegó primero a esa cifra.`;
    const help = back && cfg.prizes.length ? `<div class="ann">${A.ic('redeem')}<span>Los primeros ${cfg.prizes.length} puestos tienen premio. Escríbeles por WhatsApp, confirma su ID de Free Fire y entrega el premio.</span></div>` : '';
    let table;
    if (!rows.length) {
      table = `<div class="card"><div class="card-b">${A.empty('leaderboard', back ? 'Ese mes nadie sumó diamantes' : 'Todavía nadie suma diamantes este mes', 'Una persona entra al ranking cuando uno de sus pedidos de diamantes queda entregado.')}</div></div>`;
    } else {
      const cols = [
        { h: 'Puesto', c: true, td: (r) => `<span class="rk-pos${r.pos <= 3 ? ' p' + r.pos : ''}">${r.pos}</span>` },
        { h: 'Cliente', p: true, td: (r) => `<div class="cell">${A.av(r.nick)}<div><b>${esc(r.nick)}</b><small>${esc(r.ff_nick || 'Sin nick de juego')}${r.tier === 'revendedor' ? ' · revendedor' : ''}</small></div></div>` },
        { h: 'Diamantes', r: true, td: (r) => `<b class="num">${A.num(r.diamonds)}</b><br><small class="tiny">${A.num(r.orders)} ${Number(r.orders) === 1 ? 'pedido' : 'pedidos'}</small>` },
        {
          h: 'ID de Free Fire',
          td: (r) => {
            const ids = (r.players && r.players.length ? r.players : r.ff_id ? [r.ff_id] : []).slice(0, 3);
            return ids.length ? `<div class="rk-ids">${ids.map((i) => `<span class="rk-id num">${esc(i)}${A.copyBtn(i)}</span>`).join('')}</div>` : '<span class="tiny">—</span>';
          },
        },
        { h: 'Última compra', hm: true, td: (r) => esc(A.date(Date.parse(r.last_at))) },
        {
          h: 'Premio',
          td: (r) => {
            const p = cfg.prizes[r.pos - 1];
            return p ? `<span class="chip ok">${A.ic(p.icon)}${esc(p.title)}</span>` : '<span class="tiny">—</span>';
          },
        },
        { h: '', end: true, td: (r) => A.waBtn(A.waTo(r, rkMsg(r, back, month)), 'Escribir') || '<span class="tiny">Sin WhatsApp</span>' },
      ];
      table = `<div class="card"><div class="card-b flush">${A.table(cols, rows, (r) => (back && r.pos <= cfg.prizes.length ? 'class="rk-win"' : ''))}</div></div>`;
      if (Number(d.total) > rows.length && RK.limit < 100) table += `<div class="more-wrap"><button class="btn btn-ghost" type="button" data-act="rk-more">${A.ic('expand_more')}Ver más puestos</button></div>`;
    }
    box.innerHTML = `<div class="stack"><div class="bar rk-chips">${chips.join('')}</div>${help}${table}<p class="tiny">${esc(rules)}</p></div>`;
  }
  async function rkLoad(view, silent) {
    const back = RK.tab === 'last' ? 1 : 0;
    const mine = ++RK.seq;
    if (!silent) {
      RK.err = '';
      if (!RK.data[back]) rkPaintTable(view);
    }
    const r = await A.rpc('admin_ranking', { p_back: back, p_limit: RK.limit });
    if (mine !== RK.seq) return; // llegó otra respuesta más nueva
    if (r.ok) {
      const same = silent && JSON.stringify(RK.data[back]) === JSON.stringify(r.data);
      RK.data[back] = r.data;
      RK.err = '';
      if (same) return; // el sondeo no encontró nada nuevo: no se vuelve a pintar
    } else if (!silent || !RK.data[back]) RK.err = r.reason;
    if (RK.tab !== 'set' && $('#rk-body', view)) rkPaintTable(view);
  }

  /* ---- premios y ajustes (solo la persona titular) */
  function rkPrizeRow(p, i) {
    const icons = RK_ICONS.some(([k]) => k === p.icon) ? RK_ICONS : RK_ICONS.concat([[p.icon, p.icon]]);
    return `<div class="rk-prize" data-i="${i}">
      <div class="rk-prize-h"><span class="ico-sq">${A.ic(p.icon)}</span><b>${i + 1}.º puesto</b><span class="grow"></span>
        <button type="button" class="btn btn-ghost btn-sm" data-act="rk-del" data-i="${i}" aria-label="Quitar el premio del puesto ${i + 1}">${A.ic('delete')}Quitar</button></div>
      <div class="fgrid">
        ${A.fld({ name: 'title_' + i, label: 'Título', value: p.title, req: true, max: 40, placeholder: 'Ej.: Campeón del mes', full: true })}
        ${A.fld({ name: 'goal_' + i, label: 'Meta (opcional)', value: p.goal, max: 80, placeholder: 'Ej.: Comprar más diamantes en el mes', full: true })}
        ${A.fld({ name: 'reward_' + i, label: 'Premio', value: p.reward, max: 80, placeholder: 'Ej.: 1,000 diamantes de regalo', hint: 'Es lo que se destaca en la tarjeta del premio.' })}
        ${A.fld({ type: 'select', name: 'icon_' + i, label: 'Ícono', value: p.icon, options: icons })}
      </div></div>`;
  }
  function rkPrizesPaint(view, prizes) {
    const box = $('#rk-prizes', view);
    if (!box) return;
    box.innerHTML = prizes.length ? prizes.map(rkPrizeRow).join('') : `<div class="rk-none">${A.ic('info')}<span>Todavía no hay premios: la tienda no muestra esa sección. Agrega el primero abajo.</span></div>`;
    const add = $('[data-act="rk-add"]', view);
    if (add) add.disabled = prizes.length >= RK_MAX;
  }
  function rkPaintSet(view) {
    const box = $('#rk-body', view);
    if (!box) return;
    if (!ST.map) {
      box.innerHTML = ST.err ? A.empty('cloud_off', 'No se pudieron cargar los ajustes', A.err(ST.err), '<button class="btn btn-ghost" type="button" data-act="rk-retry">Reintentar</button>') : A.spin();
      return;
    }
    const cur = rkCfg();
    box.innerHTML = `<div class="stack" id="rk-set">
      <section class="card"><div class="card-h"><div class="card-t">${A.ic('visibility')}Qué se muestra en la tienda</div></div><div class="card-b"><div class="stack" style="gap:.8rem">
        ${A.sw({ name: 'on', label: 'Mostrar el ranking', sub: 'Si lo apagas, desaparecen la página Ranking, su enlace en el menú y la franja de la portada. Las compras se siguen contando.', checked: cur.on })}
        ${A.sw({ name: 'ticker', label: 'Mostrar las compras en vivo', sub: 'La franja con las últimas compras entregadas. El nombre del jugador y su ID salen tapados.', checked: cur.ticker })}
        ${A.sw({ name: 'resellers', label: 'Incluir a los revendedores en el ranking', sub: 'Por defecto no participan: sus compras al por mayor ganarían siempre. El equipo nunca participa.', checked: cur.resellers })}
      </div></div></section>
      <section class="card"><div class="card-h"><div class="card-t">${A.ic('emoji_events')}Premios del mes</div></div><div class="card-b"><div class="stack" style="gap:.8rem">
        <p class="tiny">El 1.er premio es para el puesto 1, el 2.º para el puesto 2, y así. Puedes poner hasta ${RK_MAX}. Quienes quedan en un puesto con premio lo reclaman por WhatsApp y tú lo entregas.</p>
        <div class="stack" id="rk-prizes" style="gap:.8rem"></div>
        <div><button class="btn btn-ghost" type="button" data-act="rk-add">${A.ic('add')}Agregar premio</button></div>
      </div></div></section>
      <section class="card"><div class="card-h"><div class="card-t">${A.ic('sticky_note_2')}Nota para tus clientes (opcional)</div></div><div class="card-b"><div class="field">
        <textarea class="textarea" name="note" maxlength="200" rows="3" placeholder="Ej.: Los premios se entregan en los primeros 3 días de cada mes.">${esc(cur.note)}</textarea>
        <span class="hint"><span data-n>${cur.note.length}</span>/200 · se muestra debajo de los premios.</span></div></div></section>
      <div class="bar"><span class="field-msg warn" id="rk-dirty" role="status"></span><span class="grow"></span>
        <button class="btn btn-primary" type="button" data-act="rk-save" disabled>${A.ic('check')}Guardar cambios</button></div></div>`;
    rkPrizesPaint(view, cur.prizes);
    rkSync(view);
  }
  const rkDirty = (view) => {
    const root = $('#rk-set', view);
    return !!root && JSON.stringify(rkRead(root)) !== JSON.stringify(rkCfg());
  };
  function rkSync(view) {
    const root = $('#rk-set', view);
    if (!root) return;
    const d = rkRead(root);
    const dirty = JSON.stringify(d) !== JSON.stringify(rkCfg());
    const missing = d.prizes.findIndex((p) => !p.title);
    $('[data-act="rk-save"]', root).disabled = !dirty || missing >= 0;
    $('#rk-dirty', root).textContent = missing >= 0 ? `Falta el título del premio del puesto ${missing + 1}.` : dirty ? 'Tienes cambios sin guardar.' : '';
    const n = $('[data-n]', root);
    if (n) n.textContent = d.note.length;
  }
  /* Muestra lo que toca según la pestaña */
  async function rkShow(view) {
    if (RK.tab === 'set') {
      rkPaintSet(view);
      if (!ST.map && !ST.err) {
        await loadSettings();
        if (RK.tab === 'set') rkPaintSet(view);
      }
      return;
    }
    if (RK.data[RK.tab === 'last' ? 1 : 0]) rkPaintTable(view);
    return rkLoad(view);
  }

  A.section({
    id: 'ranking',
    title: 'Ranking',
    icon: 'leaderboard',
    group: 'Clientes',
    keys: 'ranking podio premios ganadores top mes compras en vivo diamantes',
    mount(view) {
      RK.tab = 'now';
      RK.limit = RK_PAGE;
      RK.data = { 0: null, 1: null };
      RK.err = '';
      view.innerHTML = `${A.head('Ranking', 'Quienes más diamantes compran cada mes, con su nombre completo para que les escribas y entregues el premio' + (A.isOwner() ? '. Aquí también eliges los premios y qué se muestra en la tienda.' : '.'))}
        <div class="stack"><div class="pills" id="rk-tabs" role="group" aria-label="Ranking"></div><div id="rk-body">${A.spin('Cargando el ranking…')}</div></div>`;
      this._view = view;
      rkTabs(view);
      const body = $('#rk-body', view);
      $('#rk-tabs', view).addEventListener('click', async (e) => {
        const b = e.target.closest('[data-t]');
        if (!b || b.dataset.t === RK.tab) return;
        if (RK.tab === 'set' && rkDirty(view)) {
          const ok = await A.confirm({ icon: 'edit_off', tone: 'warn', title: '¿Descartar los cambios?', sub: 'Cambiaste los premios o los interruptores y todavía no los guardaste.', ok: 'Sí, descartar', cancel: 'Seguir editando', okIcon: 'delete' });
          if (!ok) return;
        }
        RK.tab = b.dataset.t;
        RK.limit = RK_PAGE;
        rkTabs(view);
        rkShow(view);
      });
      body.addEventListener('input', () => $('#rk-set', view) && rkSync(view));
      body.addEventListener('change', () => $('#rk-set', view) && rkSync(view));
      A.acts(view, {
        'rk-retry': async () => {
          if (RK.tab === 'set') {
            await loadSettings();
            return rkPaintSet(view);
          }
          return rkLoad(view);
        },
        'rk-more': (b) => {
          RK.limit = Math.min(100, RK.limit + RK_PAGE);
          A.busy(b, () => rkLoad(view, true));
        },
        'rk-add': () => {
          const d = rkRead($('#rk-set', view));
          if (d.prizes.length >= RK_MAX) return;
          d.prizes.push({ title: '', goal: '', reward: '', icon: RK_NEW_ICON[d.prizes.length] });
          rkPrizesPaint(view, d.prizes);
          rkSync(view);
          const t = $(`[name="title_${d.prizes.length - 1}"]`, view);
          if (t) t.focus();
        },
        'rk-del': (b) => {
          const d = rkRead($('#rk-set', view));
          d.prizes.splice(Number(b.dataset.i), 1);
          rkPrizesPaint(view, d.prizes);
          rkSync(view);
        },
        'rk-save': async (b) => {
          const d = rkRead($('#rk-set', view));
          if (d.prizes.some((p) => !p.title)) return;
          if (!d.on && rkCfg().on) {
            const ok = await A.confirm({ icon: 'visibility_off', tone: 'warn', title: '¿Ocultar el ranking?', sub: 'Desaparecen la página Ranking, su enlace en el menú y la franja de la portada. Las compras de tus clientes se siguen contando.', ok: 'Sí, ocultarlo', okIcon: 'visibility_off' });
            if (!ok) return;
          }
          const r = await A.busy(b, () => saveSet('ranking', d));
          if (!r.ok) return ui.toast(A.err(r.reason), 'err');
          ui.toast('Ranking guardado', 'ok');
          rkPaintSet(view);
        },
      });
      return Promise.all([loadSettings(), rkLoad(view)]).then(() => {
        if (this._view === view && RK.tab !== 'set') rkPaintTable(view); // los premios vienen de los ajustes
      });
    },
    poll() {
      if (this._view && RK.tab !== 'set' && $('#rk-body', this._view)) rkLoad(this._view, true);
    },
    unmount() {
      this._view = null;
    },
  });

  /* ================================================================= AJUSTES */
  const CONTACT = [
    { k: 'whatsapp', label: 'WhatsApp de atención', ph: '51900123456', hint: 'Solo números y con código de país (Perú es 51). Aquí te escriben tus clientes.', attrs: 'inputmode="tel"' },
    { k: 'display', label: 'Cómo se muestra el número', ph: '+51 900 123 456', max: 100 },
    { k: 'hours', label: 'Horario de atención', ph: 'Todos los días, de 9 a. m. a 11 p. m.', max: 120, full: true },
    { k: 'email', label: 'Correo de contacto', ph: 'hola@mitienda.com', max: 100, attrs: 'inputmode="email"', full: true },
    { k: 'instagram', label: 'Instagram', ph: 'https://instagram.com/mi_tienda', url: true },
    { k: 'tiktok', label: 'TikTok', ph: 'https://tiktok.com/@mi_tienda', url: true },
    { k: 'facebook', label: 'Facebook', ph: 'https://facebook.com/mitienda', url: true },
    { k: 'youtube', label: 'YouTube', ph: 'https://youtube.com/@mitienda', url: true },
    { k: 'telegram', label: 'Telegram', ph: 'https://t.me/mitienda', url: true },
  ];
  const MT = { rows: [], err: '', init: false };
  const M_ICONS = [['', 'Automático'], ['account_balance_wallet', 'Billetera'], ['smartphone', 'Celular'], ['qr_code_2', 'Código QR'], ['currency_bitcoin', 'Cripto'], ['credit_card', 'Tarjeta'], ['account_balance', 'Banco'], ['savings', 'Alcancía']];
  async function loadMethods(view) {
    const r = await A.run(sb.from('payment_methods').select('*').order('sort', { ascending: true }));
    MT.init = true;
    if (r.ok) {
      MT.rows = r.data;
      MT.err = '';
    } else MT.err = r.reason;
    if ($('#mt-body', view)) paintMethods(view);
  }
  const mIcon = (m) => m.icon || (m.currency === 'USDT' ? 'currency_bitcoin' : 'account_balance_wallet');
  function mCard(m) {
    const miss = !m.account && !m.qr_path;
    return `<article class="svc${m.active ? '' : ' off'}" data-id="${esc(m.id)}">
      <div class="svc-h"><span class="ico-sq">${A.ic(mIcon(m))}</span>
        <div><b>${esc(m.name)}</b><p>${m.holder || m.account ? esc([m.holder, m.account].filter(Boolean).join(' · ')) : 'Sin datos de pago todavía'}</p></div>
        <label class="switch" title="Mostrar en la tienda"><input type="checkbox" data-tg="${esc(m.id)}" ${m.active ? 'checked' : ''} aria-label="Mostrar ${esc(m.name)} en la tienda"></label></div>
      <div class="bar">${A.chip(m.currency === 'USDT' ? 'Dólares (USDT)' : 'Soles', '')}${m.qr_path ? A.chip('Con QR', 'ok', 'qr_code_2') : ''}${miss ? A.chip('Faltan datos', 'warn', 'warning') : ''}<span class="grow"></span>
        <button class="btn btn-ghost btn-sm" type="button" data-act="m-edit" data-id="${esc(m.id)}">${A.ic('edit')}Editar</button></div></article>`;
  }
  function paintMethods(view) {
    const box = $('#mt-body', view);
    if (!box) return;
    if (!MT.init) return void (box.innerHTML = A.spin('Cargando métodos…'));
    if (MT.err && !MT.rows.length) return void (box.innerHTML = A.empty('cloud_off', 'No se pudieron cargar', A.err(MT.err)));
    box.innerHTML = MT.rows.length ? `<div class="cols-auto">${MT.rows.map(mCard).join('')}</div>` : A.empty('payments', 'No hay métodos de pago', 'Agrega Yape, Plin, un banco o Binance Pay para que tus clientes puedan recargar.');
  }
  function slugId(name) {
    let s = String(name).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 20);
    if (s.length < 2) s = 'metodo';
    let id = s;
    let n = 2;
    while (MT.rows.some((m) => m.id === id)) {
      const suf = '_' + n++;
      id = s.slice(0, 20 - suf.length) + suf;
    }
    return id;
  }
  function methodDrawer(view, id) {
    const m = id ? MT.rows.find((x) => x.id === id) : null;
    if (id && !m) return;
    const origQr = m ? m.qr_path || '' : '';
    let qr = origQr;
    let addedQr = '';
    let saved = false;
    let uploading = false;
    const qrHTML = () =>
      (qr
        ? `<img class="qr-prev" src="${esc(A.imgUrl(qr))}" alt="Código QR de ${esc(m ? m.name : 'pago')}"><div class="stack" style="gap:.5rem"><button class="btn btn-ghost btn-sm" type="button" data-act="qr-pick">${A.ic('sync')}Cambiar</button><button class="btn btn-ghost btn-sm" type="button" data-act="qr-rm">${A.ic('delete')}Quitar</button></div>`
        : `<button class="btn btn-ghost" type="button" data-act="qr-pick">${A.ic('qr_code_2')}Subir el código QR</button><span class="tiny">Una captura o foto del QR de cobro. El cliente lo escanea para pagarte.</span>`) +
      '<input type="file" id="m-qr-file" accept="image/png,image/jpeg,image/webp" hidden>';
    const d = A.drawer({
      title: m ? `Editar ${m.name}` : 'Nuevo método de pago',
      sub: 'Esto es lo que ve el cliente al recargar',
      icon: mIcon(m || { currency: 'PEN' }),
      onClose: () => {
        if (!saved && addedQr) A.rmImages([addedQr]);
      },
      body: `<div class="fgrid">
          ${A.fld({ name: 'name', label: 'Nombre', value: m ? m.name : '', req: true, max: 30, placeholder: 'Yape', hint: m ? '' : 'Cómo lo verá el cliente: Yape, Plin, BCP, Binance Pay…' })}
          ${A.fld({ type: 'select', name: 'currency', label: 'Se paga en', value: m ? m.currency : 'PEN', options: [['PEN', 'Soles (S/)'], ['USDT', 'Dólares digitales (USDT)']] })}
          ${A.fld({ name: 'holder', label: 'A nombre de', value: m ? m.holder || '' : '', max: 60, placeholder: 'María Pérez R.' })}
          ${A.fld({ name: 'account', label: 'Número o cuenta', value: m ? m.account || '' : '', max: 60, placeholder: '900 123 456' })}
          ${A.fld({ type: 'textarea', name: 'instructions', label: 'Instrucciones para el cliente (opcional)', value: m ? m.instructions || '' : '', max: 300, placeholder: 'Envía el monto exacto y guarda la captura. Escribe el n.º de operación al enviar el comprobante.', full: true, attrs: 'rows="2"' })}
          <div class="field full"><label>Código QR (opcional)</label><div class="row" id="m-qr" style="gap:1rem;align-items:center">${qrHTML()}</div><span class="hint" data-up></span></div>
          ${A.fld({ type: 'select', name: 'icon', label: 'Ícono', value: m ? m.icon || '' : '', options: M_ICONS })}
          <div class="full">${A.sw({ name: 'active', label: 'Mostrar en la tienda', sub: 'Si lo apagas, el cliente no ve este método (no se borra nada).', checked: m ? m.active : true })}</div>
        </div><p class="field-msg err" data-ferr role="status"></p>`,
      foot: `${m ? `<button class="btn btn-ghost" type="button" data-act="del">${A.ic('delete')}Eliminar</button>` : ''}<button class="btn btn-primary" type="button" data-act="save">${A.ic('check')}${m ? 'Guardar' : 'Agregar'}</button>`,
      acts: {
        'qr-pick': () => $('#m-qr-file', d.el).click(),
        'qr-rm': () => {
          if (addedQr && qr === addedQr) {
            A.rmImages([addedQr]);
            addedQr = '';
          }
          qr = '';
          $('#m-qr', d.el).innerHTML = qrHTML();
        },
        save: async (b) => {
          const x = A.read(d.el);
          const err = (t) => ($('[data-ferr]', d.el).textContent = t);
          const name = x.name.trim();
          if (name.length < 2) return err('Escribe el nombre del método (mínimo 2 letras).');
          if (uploading) return err('Espera a que termine de subir el QR.');
          err('');
          const p = { id: m ? m.id : slugId(name), name, currency: x.currency, holder: x.holder.trim(), account: x.account.trim(), instructions: x.instructions.trim(), qr_path: qr || null, icon: x.icon || null, active: x.active };
          if (!m) p.sort = MT.rows.reduce((n, z) => Math.max(n, Number(z.sort) || 0), 0) + 1;
          const r = await A.busy(b, () => A.rpc('admin_save_method', { p, p_create: !m }));
          if (!r.ok) return err(A.err(r.reason));
          saved = true;
          if (origQr && origQr !== qr) A.rmImages([origQr]);
          if (addedQr && addedQr !== qr) A.rmImages([addedQr]);
          const i = MT.rows.findIndex((z) => z.id === r.data.id);
          if (i >= 0) MT.rows[i] = r.data;
          else MT.rows.push(r.data);
          MT.rows.sort((a, c) => (a.sort || 0) - (c.sort || 0));
          paintMethods(view);
          ui.toast(m ? 'Método guardado' : 'Método agregado', 'ok');
          if (V.shopData && V.shopData.refresh) V.shopData.refresh();
          d.close();
        },
        del: async (b) => {
          const ok = await A.confirm({ icon: 'delete', tone: 'warn', title: '¿Eliminar este método?', sub: `Se borra «${esc(m.name)}». Si ya se usó en algún movimiento, no se podrá borrar: en ese caso apágalo con «Mostrar en la tienda».`, ok: 'Sí, eliminar', danger: true, okIcon: 'delete' });
          if (!ok) return;
          const r = await A.busy(b, () => A.rpc('admin_delete_method', { p_id: m.id }));
          if (!r.ok) return ui.toast(A.err(r.reason), 'err');
          if (origQr) A.rmImages([origQr]);
          MT.rows = MT.rows.filter((z) => z.id !== m.id);
          paintMethods(view);
          ui.toast('Método eliminado', 'ok');
          if (V.shopData && V.shopData.refresh) V.shopData.refresh();
          d.close();
        },
      },
      onOpen(ctl) {
        ctl.el.addEventListener('change', async (e) => {
          if (e.target.id !== 'm-qr-file') return;
          const f = e.target.files && e.target.files[0];
          e.target.value = '';
          if (!f || uploading) return;
          uploading = true;
          const hint = $('[data-up]', ctl.el);
          const got = await uploadMany([f], 'qr', 1, { max: 900, q: 0.9 }, (t) => (hint.textContent = t));
          uploading = false;
          if (!got.length) return;
          if (ctl.closed) return A.rmImages(got);
          if (addedQr) A.rmImages([addedQr]);
          addedQr = got[0];
          qr = addedQr;
          $('#m-qr', ctl.el).innerHTML = qrHTML();
        });
      },
    });
  }

  /* Una tarjeta de ajustes con su propio botón «Guardar» (se enciende solo si hay cambios) */
  const card = (id, icon, title, sub, body) =>
    `<section class="card" data-card="${id}"><div class="card-h"><div class="card-t">${A.ic(icon)}${title}</div></div>
      <div class="card-b"><p class="tiny" style="margin-bottom:.9rem">${sub}</p>${body}<p class="field-msg err" data-cerr role="status" style="margin-top:.6rem"></p></div>
      <div class="card-f bar"><span class="field-msg warn" data-cdirty role="status"></span><span class="grow"></span><button class="btn btn-primary btn-sm" type="button" data-act="save-${id}" disabled>${A.ic('check')}Guardar</button></div></section>`;
  const snaps = new WeakMap();
  const snap = (c) => {
    const x = A.read(c);
    return JSON.stringify(x);
  };
  const arm = (c) => snaps.set(c, snap(c));
  const dirtyOf = (c) => snaps.get(c) !== snap(c);
  const syncCard = (c) => {
    const d = dirtyOf(c);
    $('[data-act^="save-"]', c).disabled = !d;
    $('[data-cdirty]', c).textContent = d ? 'Tienes cambios sin guardar.' : '';
  };

  function ajPaint(view) {
    const box = $('#aj-body', view);
    if (!box) return;
    if (!ST.map) return void (box.innerHTML = ST.err ? A.empty('cloud_off', 'No se pudieron cargar los ajustes', A.err(ST.err), '<button class="btn btn-ghost" type="button" data-act="retry">Reintentar</button>') : A.spin());
    const c = Object.assign({}, DEF.contact, getSet('contact'));
    const t = getSet('topup');
    box.innerHTML = `<div class="stack">
      ${card(
        'contact',
        'contact_phone',
        'Contacto y redes',
        'Lo que el cliente ve en el pie de la tienda y en los botones de WhatsApp. Todo es opcional.',
        `<div class="fgrid">${CONTACT.map((f) => A.fld({ name: f.k, label: f.label, value: c[f.k] || '', placeholder: f.ph, hint: f.hint, max: f.max || 100, attrs: f.attrs || '', full: f.full })).join('')}</div>`
      )}
      ${card(
        'money',
        'tune',
        'Recargas, puntos y dólar',
        'Cuánto se puede recargar, cuántos puntos gana el cliente por comprar y cuánto vale el dólar digital (USDT) en soles.',
        `<div class="fgrid">
          ${A.fld({ name: 'min', label: 'Recarga mínima (S/)', value: A.f2(t.min), attrs: 'inputmode="decimal"' })}
          ${A.fld({ name: 'max', label: 'Recarga máxima (S/)', value: A.f2(t.max), attrs: 'inputmode="decimal"' })}
          ${A.fld({ name: 'presets', label: 'Montos rápidos', value: (t.presets || []).join(', '), placeholder: '10, 20, 50, 100', hint: 'Hasta 8 montos enteros, separados por comas. Salen como botones al recargar.', full: true })}
          ${A.fld({ name: 'pps', label: 'Puntos por cada S/ 1', value: String(getSet('points_per_sol')), attrs: 'inputmode="decimal"', hint: 'Pon 0 si no quieres dar puntos.' })}
          ${A.fld({ name: 'usdt', label: '1 USDT vale (S/)', value: String(getSet('usdt_rate')), attrs: 'inputmode="decimal"', hint: 'Para cobrar con Binance Pay.' })}
        </div>`
      )}
      <section class="card"><div class="card-h"><div class="card-t">${A.ic('payments')}Métodos de pago</div>
        <button class="btn btn-primary btn-sm" type="button" data-act="m-new">${A.ic('add')}Agregar método</button></div>
        <div class="card-b"><p class="tiny" style="margin-bottom:.9rem">Aquí van los datos reales de cobro (Yape, Plin, banco, Binance…). El cliente los ve al recargar, con el QR si lo subes.</p><div id="mt-body"></div></div></section></div>`;
    $$('[data-card]', box).forEach(arm);
    paintMethods(view);
  }

  /* Valida y arma lo que hay que guardar en cada tarjeta */
  function contactRead(c) {
    const x = A.read(c);
    const out = {};
    for (const f of CONTACT) {
      let v = String(x[f.k] || '').trim();
      if (f.k === 'whatsapp') v = A.digits(v);
      if (f.k === 'whatsapp' && v && !/^\d{8,15}$/.test(v)) return { err: A.err('bad_whatsapp') };
      if (f.url && v && !HTTPS.test(v)) return { err: `${f.label}: usa el enlace completo, que empiece con https://` };
      if (f.k === 'email' && v && !MAIL.test(v)) return { err: A.err('bad_email') };
      out[f.k] = v;
    }
    return { value: out };
  }
  function moneyRead(c) {
    const x = A.read(c);
    const min = parseDec(x.min, 2);
    const max = parseDec(x.max, 2);
    if (min === null || Number.isNaN(min) || min < 1) return { err: 'La recarga mínima tiene que ser de S/ 1 o más.' };
    if (max === null || Number.isNaN(max) || max > 100000) return { err: 'La recarga máxima no puede pasar de S/ 100,000.' };
    if (max <= min) return { err: 'La recarga máxima tiene que ser mayor que la mínima.' };
    const toks = String(x.presets || '').split(/[,;\s]+/).filter(Boolean);
    if (toks.length > 8) return { err: 'Puedes poner hasta 8 montos rápidos.' };
    if (toks.some((s) => !/^\d{1,6}$/.test(s))) return { err: 'Los montos rápidos son números enteros separados por comas (ejemplo: 10, 20, 50).' };
    const presets = [...new Set(toks.map(Number))].sort((a, b) => a - b);
    if (presets.some((n) => n < min || n > max)) return { err: `Cada monto rápido tiene que estar entre S/ ${A.n2(min)} y S/ ${A.n2(max)}.` };
    const pps = parseDec(x.pps, 4);
    if (pps === null || Number.isNaN(pps) || pps > 1000) return { err: 'Los puntos por sol son un número de 0 a 1,000.' };
    const usdt = parseDec(x.usdt, 4);
    if (usdt === null || Number.isNaN(usdt) || usdt < 0.1 || usdt > 100) return { err: 'El valor del USDT en soles tiene que estar entre 0.1 y 100.' };
    return { value: { topup: { min, max, presets }, pps, usdt } };
  }

  A.section({
    id: 'ajustes',
    title: 'Ajustes',
    icon: 'settings',
    group: 'Tienda',
    owner: true,
    keys: 'whatsapp contacto redes sociales horario recargas minimo maximo puntos dolar usdt metodos pago yape plin binance qr',
    mount(view) {
      view.innerHTML = `${A.head('Ajustes de la tienda', 'Tu WhatsApp, los límites de recarga, los puntos y los métodos de pago con sus QR. Se guardan al instante y la tienda los usa de inmediato.')}<div id="aj-body">${A.spin()}</div>`;
      this._view = view;
      const body = $('#aj-body', view);
      const sync = (e) => {
        const c = e.target.closest && e.target.closest('[data-card]');
        if (c) syncCard(c);
      };
      body.addEventListener('input', sync);
      body.addEventListener('change', async (e) => {
        sync(e);
        const t = e.target.closest && e.target.closest('[data-tg]');
        if (!t) return;
        const m = MT.rows.find((x) => x.id === t.dataset.tg);
        if (!m) return;
        t.disabled = true;
        const r = await A.rpc('admin_save_method', { p: { id: m.id, active: t.checked }, p_create: false });
        if (!r.ok) ui.toast(A.err(r.reason), 'err');
        else {
          Object.assign(m, r.data);
          ui.toast(t.checked ? `${m.name} visible en la tienda` : `${m.name} oculto de la tienda`, 'ok');
          if (V.shopData && V.shopData.refresh) V.shopData.refresh();
        }
        if (this._view) paintMethods(view);
      });
      const saveCard = async (b, id, read, run) => {
        const c = $(`[data-card="${id}"]`, body);
        const x = read(c);
        const err = $('[data-cerr]', c);
        err.textContent = x.err || '';
        if (x.err) return;
        const r = await A.busy(b, () => run(x.value));
        if (!r.ok) {
          err.textContent = A.err(r.reason);
          return;
        }
        ui.toast('Ajustes guardados', 'ok');
        ajPaint(view);
      };
      A.acts(view, {
        retry: async () => {
          await loadSettings();
          ajPaint(view);
        },
        'save-contact': (b) => saveCard(b, 'contact', contactRead, (v) => saveSet('contact', v)),
        'save-money': (b) =>
          saveCard(b, 'money', moneyRead, async (v) => {
            const was = { topup: JSON.stringify(getSet('topup')), pps: Number(getSet('points_per_sol')), usdt: Number(getSet('usdt_rate')) };
            let r = { ok: true };
            if (JSON.stringify(v.topup) !== was.topup) r = await saveSet('topup', v.topup);
            if (r.ok && v.pps !== was.pps) r = await saveSet('points_per_sol', v.pps);
            if (r.ok && v.usdt !== was.usdt) r = await saveSet('usdt_rate', v.usdt);
            return r;
          }),
        'm-new': () => methodDrawer(view, null),
        'm-edit': (b) => methodDrawer(view, b.dataset.id),
      });
      return Promise.all([loadSettings(), loadMethods(view)]).then(() => this._view && ajPaint(view));
    },
    refresh() {
      if (this._view) return loadMethods(this._view);
    },
    unmount() {
      this._view = null;
    },
  });
})();
