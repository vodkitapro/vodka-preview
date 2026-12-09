/* ==========================================================================
   VODKA STORE · admin/core.js
   Base del panel del equipo (admin.html): utilidades, acceso al servidor, barra
   lateral, rutas, cajones de detalle, diálogos, buscador rápido y avisos.
   Cada pantalla (Resumen, Clientes, Precios…) vive en su propio archivo js/admin/s-*.js
   y se registra con ADM.section({...}).

   Seguridad: esto es solo comodidad. Quien decide es el servidor: cada función admin_*
   exige estar en la tabla `admins` (y las delicadas, ser titular: is_owner()). Las
   políticas RLS dejan leer movimientos, perfiles y comprobantes ajenos solo al equipo.
   Los costos, notas internas, llaves de socios y el registro de actividad están en tablas
   sin ningún permiso para el navegador: solo se leen con funciones que revisan el rol.
   ========================================================================== */
(function () {
  'use strict';
  const V = window.VODKA;
  const { esc, ui } = V;
  const sb = V.sb;

  const A = (window.ADM = {
    V,
    sb,
    S: { role: 'admin', nick: '', uid: '', stats: null, last: 0, err: false, dead: false },
    sections: [],
    by: {},
    cur: null,
    params: {},
  });

  /* ------------------------------------------------------------------ utilidades */
  A.$ = (s, r) => (r || document).querySelector(s);
  A.$$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  A.esc = esc;
  A.ui = ui;
  A.isOwner = () => A.S.role === 'owner';
  A.debounce = V.debounce;
  A.num = (n) => Number(n || 0).toLocaleString('es-PE');
  A.n2 = (n) => Number(n || 0).toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  A.pen = (n) => 'S/ ' + A.n2(n);
  A.amt = (n) => `<span class="amt">${A.pen(n)}</span>`; // se desenfoca con «Ocultar montos»
  A.pct = (n, d) => (Number(n) || 0).toLocaleString('es-PE', { maximumFractionDigits: d == null ? 0 : d }) + ' %';
  A.digits = (s) => String(s || '').replace(/\D/g, '');
  A.clean = (s) => String(s || '').replace(/[^A-Za-z0-9_\- ]/g, '').trim().slice(0, 40);
  A.f2 = (n) => (n == null || n === '' ? '' : Number(n).toFixed(2));
  /* "2,80" · "2.8" · "S/ 3" → número · "" → null (vacío) · cualquier otra cosa → NaN */
  A.parseMoney = (s) => {
    const t = String(s == null ? '' : s).trim().replace(/^S\/\s*/i, '');
    if (!t) return null;
    return /^\d{1,6}([.,]\d{1,2})?$/.test(t) ? Number(t.replace(',', '.')) : NaN;
  };
  A.parseInt = (s) => {
    const t = String(s == null ? '' : s).trim().replace(/\s/g, '');
    if (!t) return null;
    return /^-?\d{1,9}$/.test(t) ? Number(t) : NaN;
  };

  /* Fechas: el negocio trabaja en hora de Perú (America/Lima, UTC-5 todo el año) */
  A.ago = V.ago;
  A.dateFull = V.fmtDate;
  A.date = (ts) => (ts ? new Date(ts).toLocaleString('es-PE', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
  A.dateOnly = (ts) => (ts ? new Date(ts).toLocaleDateString('es-PE', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
  const limaParts = (d) => {
    const p = {};
    new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(d)
      .forEach((x) => (p[x.type] = x.value));
    return p;
  };
  A.today = () => {
    const p = limaParts(new Date());
    return `${p.year}-${p.month}-${p.day}`;
  };
  A.hourLima = () => Number(limaParts(new Date()).hour);
  A.addDays = (str, n) => {
    const [y, m, d] = str.split('-').map(Number);
    const t = new Date(Date.UTC(y, m - 1, d + n));
    return t.toISOString().slice(0, 10);
  };
  /* 'YYYY-MM-DD' → «lun 9 nov» */
  A.dayLabel = (str, long) => {
    const [y, m, d] = str.split('-').map(Number);
    return new Date(y, m - 1, d, 12).toLocaleDateString('es-PE', long ? { weekday: 'long', day: 'numeric', month: 'long' } : { weekday: 'short', day: 'numeric', month: 'short' });
  };
  A.dayShort = (str) => {
    const [y, m, d] = str.split('-').map(Number);
    return new Date(y, m - 1, d, 12).toLocaleDateString('es-PE', { day: 'numeric', month: 'short' });
  };
  /* Valor de un <input type="datetime-local"> (hora de Lima) ⇄ fecha ISO del servidor */
  A.toInput = (iso) => {
    if (!iso) return '';
    const p = limaParts(new Date(iso));
    return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
  };
  A.fromInput = (v) => (v ? `${v}:00-05:00` : null);
  A.waitText = (ts) => {
    const m = Math.max(0, Math.floor((Date.now() - ts) / 60000));
    if (m < 1) return 'menos de 1 min';
    if (m < 60) return `${m} min`;
    const h = Math.floor(m / 60);
    if (h < 24) return `${h} h${m % 60 ? ` ${m % 60} min` : ''}`;
    const d = Math.floor(h / 24);
    return `${d} ${d === 1 ? 'día' : 'días'}`;
  };
  /* Color según cuánto lleva esperando: normal < 15 min · amarillo < 1 h · rojo desde 1 h */
  A.waitTone = (ts) => {
    const m = (Date.now() - ts) / 60000;
    return m >= 60 ? 'danger' : m >= 15 ? 'warn' : '';
  };
  A.greet = () => {
    const h = A.hourLima();
    return h < 12 ? 'Buenos días' : h < 19 ? 'Buenas tardes' : 'Buenas noches';
  };

  /* Piezas de HTML */
  A.ic = (n, cls) => `<span class="material-icons-round${cls ? ' ' + cls : ''}">${n}</span>`;
  A.chip = (text, tone, icon) => `<span class="chip ${tone || ''}">${icon ? A.ic(icon) : ''}${esc(text)}</span>`;
  A.empty = (icon, title, text, extra) => `<div class="empty">${A.ic(icon)}<b>${esc(title)}</b>${text ? `<span class="tiny">${esc(text)}</span>` : ''}${extra || ''}</div>`;
  A.spin = (text) => `<div class="adm-loading"><span class="spinner"></span><span>${esc(text || 'Cargando…')}</span></div>`;
  A.copyBtn = (text) => `<button type="button" class="copy-btn" data-copy="${esc(text)}" aria-label="Copiar"><span class="material-icons-round">content_copy</span></button>`;
  A.kv = (rows) => `<div class="kv">${rows.filter(Boolean).map(([k, v]) => `<div><span class="k">${k}</span><span class="v">${v}</span></div>`).join('')}</div>`;
  A.av = (nick, size) => {
    const s = String(nick || '?');
    const g = ['', 'g2', 'g3', 'g4'][(s.charCodeAt(0) + s.length) % 4];
    return `<span class="av ${g} ${size || ''}">${esc(s.charAt(0).toUpperCase())}</span>`;
  };
  A.stars = (n) => `<span class="stars" role="img" aria-label="${n} de 5">${[1, 2, 3, 4, 5].map((i) => A.ic('star', i <= n ? '' : 'off')).join('')}</span>`;
  A.phoneText = (p) => (p && p.phone ? `${p.cc || ''} ${p.phone}`.trim() : '');
  A.waTo = (p, text) => {
    const ph = A.digits(p && p.phone);
    return ph ? `https://wa.me/${A.digits(p.cc) || '51'}${ph}?text=${encodeURIComponent(text)}` : '';
  };
  A.waBtn = (url, label) => (url ? `<a class="btn btn-wa btn-sm" href="${esc(url)}" target="_blank" rel="noopener">${A.ic('chat')}${esc(label || 'WhatsApp')}</a>` : '');
  A.brand = V.config.brand.name;

  /* ----------------------------------------------------------------- servidor */
  const ERR = {
    forbidden: 'Tu cuenta no tiene permiso para esto. Si crees que es un error, vuelve a iniciar sesión.',
    not_found: 'No encontramos eso. Quizá otra persona lo cambió: actualizamos la lista.',
    already_reviewed: 'Otra persona del equipo ya lo revisó. Actualizamos la lista.',
    own_tx: 'Es un movimiento tuyo: lo tiene que revisar otra persona del equipo o la titular.',
    bad_status: 'Estado no válido.',
    note_required: 'Escribe el motivo para poder continuar.',
    bad_price: 'El precio tiene que estar entre S/ 0.01 y S/ 100,000.',
    bad_old: 'El precio de antes (tachado) tiene que ser mayor que el precio. Si no hay descuento, déjalo vacío.',
    bad_cost: 'El costo tiene que estar entre S/ 0 y S/ 100,000.',
    bad_limits: 'Revisa los límites: mínimo, máximo y salto tienen que ser números enteros positivos (máximo ≥ mínimo).',
    bad_sort: 'El orden tiene que ser un número entre 0 y 9999.',
    bad_active: 'Valor no válido.',
    bad_promo: 'El precio de la promo tiene que ser menor que el precio normal.',
    bad_until: 'La hora de fin de la promo tiene que ser en el futuro.',
    bad_amount: 'Escribe un monto o unos puntos distintos de cero (hasta ± S/ 10,000 y ± 1,000,000 puntos).',
    insufficient: 'El saldo o los puntos de la persona no alcanzan para ese descuento.',
    is_team: 'A una persona del equipo no se le bloquea la compra: quítale el acceso desde «Equipo».',
    bad_pct: 'El porcentaje no es válido (revendedores: de 1 a 50 %).',
    bad_code: 'El código usa de 3 a 24 letras, números, guion o guion bajo, sin espacios.',
    exists: 'Ya existe uno con ese nombre o código.',
    bad_label: 'Revisa el texto de la etiqueta.',
    bad_dates: 'La fecha de fin tiene que ser posterior a la de inicio.',
    bad_limit: 'Revisa los límites: tienen que ser números positivos.',
    in_use: 'Ya se usó, así que no se puede borrar. Desactívalo en su lugar.',
    bad_name: 'Escribe un nombre (mínimo 2 letras).',
    bad_points: 'Los puntos tienen que ser un número entero entre 1 y 1,000,000.',
    bad_kind: 'Tipo no válido.',
    bad_value: 'Revisa el valor: no es válido.',
    bad_prize: 'Revisa los premios: cada uno necesita un título (hasta 40 letras); la meta y el premio, hasta 80. Máximo 5.',
    bad_stock: 'El stock tiene que ser un número entero (0 o más), o vacío si no hay límite.',
    bad_message: 'El mensaje tiene que tener al menos 3 letras (máximo 200).',
    bad_link: 'El enlace tiene que empezar con https:// o ser una página de la tienda (por ejemplo: diamantes.html).',
    bad_email: 'Escribe un correo válido.',
    user_not_found: 'Esa persona todavía no tiene cuenta en la tienda. Pídele que se registre primero con ese correo.',
    bad_role: 'Rol no válido.',
    last_owner: 'Tiene que quedar al menos una persona titular.',
    bad_key: 'Ajuste no reconocido.',
    bad_whatsapp: 'El WhatsApp va solo con números y código de país, de 8 a 15 dígitos (ejemplo: 51900123456).',
    bad_id: 'El identificador usa de 2 a 20 letras minúsculas, números o guion bajo.',
    bad_currency: 'Moneda no válida.',
    bad_qr: 'La imagen del QR no es válida. Súbela de nuevo.',
    bad_url: 'El enlace tiene que empezar con https://',
    bad_config: 'Revisa los datos: cada campo es un texto corto.',
    no_secrets: 'Eso parece una llave secreta. No la guardes aquí: va en Supabase → Edge Functions → Secrets.',
    bad_images: 'Las imágenes no son válidas (máximo 6).',
    bad_title: 'El título tiene que tener al menos 3 letras.',
    missing_fn: 'Falta correr una parte de la carpeta supabase/ en tu proyecto (09 a 16). Mira supabase/LEEME.md.',
    network: 'Sin conexión. Revisa tu internet e inténtalo otra vez.',
    error: 'No se pudo completar la acción. Inténtalo otra vez.',
  };
  A.ERR = ERR;
  A.err = (r) => ERR[r] || ERR.error;
  const fail = (err) => {
    const m = String((err && err.message) || '');
    if (ERR[m]) return { ok: false, reason: m };
    if (err && (err.code === 'PGRST202' || err.code === '42883')) return { ok: false, reason: 'missing_fn' };
    if ((err && err.name === 'TypeError') || /failed to fetch|network|load failed/i.test(m)) return { ok: false, reason: 'network' };
    return { ok: false, reason: 'error', raw: m };
  };
  A.rpc = async (fn, args) => {
    try {
      const { data, error } = await sb.rpc(fn, args);
      return error ? fail(error) : { ok: true, data };
    } catch (e) {
      return { ok: false, reason: 'network' };
    }
  };
  A.run = async (query) => {
    try {
      const { data, error } = await query;
      return error ? fail(error) : { ok: true, data };
    } catch (e) {
      return { ok: false, reason: 'network' };
    }
  };
  /* Si el servidor dice que ya no hay permiso, se corta todo */
  A.guard = (r) => {
    if (!r.ok && r.reason === 'forbidden' && !A.isOwner()) {
      /* puede ser una acción solo de la titular: se avisa con el mensaje normal */
    }
    return r;
  };

  /* Tablas de movimientos */
  A.PROD = {
    diamonds: { icon: 'diamond', name: 'Diamantes' },
    fragments: { icon: 'auto_awesome', name: 'Fragmentos' },
    boxes: { icon: 'inventory_2', name: 'Cajas' },
    cards: { icon: 'card_membership', name: 'Tarjetas y pase' },
  };
  A.tx = {
    COLS: 'id,user_id,type,status,title,product,item_id,qty,amount,method,game,player_id,nick,coupon,op,receipt,points,code,note,created_at,reviewed_at,reviewed_by,profiles(nick,cc,phone)',
    map(r) {
      const p = Array.isArray(r.profiles) ? r.profiles[0] : r.profiles;
      return {
        id: r.id,
        uid: r.user_id,
        type: r.type,
        status: r.status,
        title: r.title,
        product: r.product || '',
        itemId: r.item_id || '',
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
    },
    label(t) {
      if (t.type === 'adjust') return 'Ajuste';
      if (t.status === 'ok') return t.type === 'topup' ? 'Acreditada' : 'Entregado';
      if (t.status === 'pending') return t.type === 'topup' ? 'Por revisar' : 'Por entregar';
      return t.type === 'topup' ? 'Rechazada' : 'Rechazado';
    },
    tone: (t) => (t.type === 'adjust' ? '' : { ok: 'ok', pending: 'warn', rejected: 'danger' }[t.status] || ''),
    icon: (t) => (t.type === 'topup' ? 'account_balance_wallet' : t.type === 'adjust' ? 'tune' : (A.PROD[t.product] || {}).icon || 'shopping_bag'),
    kind: (t) => (t.type === 'topup' ? 'Recarga' : t.type === 'adjust' ? 'Ajuste' : 'Pedido'),
    /* Monto con signo para mostrar */
    signed(t) {
      const v = t.amount;
      if (t.type === 'adjust' && !v) return t.points ? `${t.points > 0 ? '+' : '−'}${A.num(Math.abs(t.points))} pts` : '—';
      return `${v >= 0 ? '+' : '−'}${A.pen(Math.abs(v))}`;
    },
  };

  /* ----------------------------------------------------------------- eventos */
  /* Un solo escucha de clic por contenedor: copia al portapapeles y acciones data-act */
  A.acts = (root, map) => {
    root.addEventListener('click', (e) => {
      const cp = e.target.closest('[data-copy]');
      if (cp && root.contains(cp)) {
        ui.copy(cp.dataset.copy, 'Copiado');
        return;
      }
      const b = e.target.closest('[data-act]');
      if (!b || !root.contains(b)) return;
      const fn = map[b.dataset.act];
      if (!fn) return;
      e.preventDefault();
      fn(b, e);
    });
  };
  /* Desactiva un botón mientras corre una acción */
  A.busy = async (btn, fn) => {
    if (btn) {
      if (btn.disabled) return;
      btn.disabled = true;
    }
    try {
      return await fn();
    } finally {
      if (btn) btn.disabled = false;
    }
  };

  /* ---------------------------------------------------------------- formularios */
  A.fld = (o) => {
    const id = 'f-' + (o.id || o.name);
    const name = o.name || o.id;
    let ctl;
    if (o.type === 'select') {
      ctl = `<select class="select" id="${id}" name="${name}" ${o.attrs || ''}>${o.options.map(([v, l]) => `<option value="${esc(v)}"${String(v) === String(o.value) ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
    } else if (o.type === 'textarea') {
      ctl = `<textarea class="textarea" id="${id}" name="${name}" maxlength="${o.max || 300}" placeholder="${esc(o.placeholder || '')}" ${o.attrs || ''}>${esc(o.value == null ? '' : o.value)}</textarea>`;
    } else {
      ctl = `<input class="input" id="${id}" name="${name}" type="${o.type || 'text'}" value="${esc(o.value == null ? '' : o.value)}" placeholder="${esc(o.placeholder || '')}" autocomplete="off" ${o.max ? `maxlength="${o.max}"` : ''} ${o.attrs || ''}>`;
    }
    return `<div class="field${o.full ? ' full' : ''}"><label for="${id}">${esc(o.label)}${o.req ? ' <span class="req">*</span>' : ''}</label>${ctl}${o.hint ? `<span class="hint">${o.hint}</span>` : ''}<span class="field-msg" data-msg="${name}" role="status"></span></div>`;
  };
  A.sw = (o) =>
    `<label class="sw-row"><span><b>${o.label}</b>${o.sub ? `<small>${o.sub}</small>` : ''}</span><span class="switch"><input type="checkbox" name="${o.name}" ${o.checked ? 'checked' : ''} ${o.attrs || ''}></span></label>`;
  A.read = (root) => {
    const out = {};
    A.$$('[name]', root).forEach((i) => {
      if (i.type === 'checkbox') out[i.name] = i.checked;
      else if (i.type === 'radio') {
        if (i.checked) out[i.name] = i.value;
      } else out[i.name] = i.value;
    });
    return out;
  };
  A.setMsg = (root, name, text, tone) => {
    const m = A.$(`[data-msg="${name}"]`, root);
    if (m) {
      m.textContent = text || '';
      m.className = 'field-msg' + (tone ? ' ' + tone : '');
    }
    const i = A.$(`[name="${name}"]`, root);
    if (i) i.classList.toggle('invalid', tone === 'err');
  };

  /* --------------------------------------------------------------- tablas y CSV */
  /* cols: [{h:'Cliente', p:true, r:true, c:true, hm:true (oculta en celular), cls:'', td:(row)=>html}] */
  A.table = (cols, rows, rowAttr) =>
    `<div class="tbl-wrap"><table class="tbl"><thead><tr>${cols.map((c) => `<th class="${c.r ? 'r' : c.c ? 'c' : ''}">${esc(c.h || '')}</th>`).join('')}</tr></thead><tbody>${rows
      .map(
        (r) =>
          `<tr ${rowAttr ? rowAttr(r) : ''}>${cols
            .map(
              (c) =>
                `<td class="${[c.r ? 'r' : c.c ? 'c' : '', c.p ? 'p' : '', c.hm ? 'hide-m' : '', c.end ? 'end' : '', c.cls || ''].filter(Boolean).join(' ')}" ${c.h && !c.p ? `data-label="${esc(c.h)}"` : ''}>${c.td(r)}</td>`
            )
            .join('')}</tr>`
      )
      .join('')}</tbody></table></div>`;
  A.csv = (name, header, rows) => {
    const q = (v) => {
      v = v == null ? '' : String(v);
      return /[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
    };
    const text = '﻿' + [header].concat(rows).map((r) => r.map(q).join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  };

  /* ----------------------------------------------------------- imágenes (Storage) */
  /* Reduce la foto antes de subirla (la tienda no necesita más de 1280 px) y la sube al bucket público «store».
     Solo la titular puede subir: lo exige la política de Storage, no esta pantalla. */
  A.compress = async (file, max, quality) => {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, (max || 1280) / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * k));
    c.height = Math.max(1, Math.round(bmp.height * k));
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(bmp, 0, 0, c.width, c.height);
    if (bmp.close) bmp.close();
    const blob = await new Promise((res) => c.toBlob(res, 'image/webp', quality || 0.85));
    if (!blob) throw new Error('no_image');
    return blob;
  };
  A.upload = async (file, folder, opts) => {
    opts = opts || {};
    if (!/^image\/(png|jpe?g|webp)$/.test(file.type)) return { ok: false, reason: 'type' };
    if (file.size > 12 * 1024 * 1024) return { ok: false, reason: 'size' };
    try {
      const blob = await A.compress(file, opts.max, opts.q);
      const path = `${folder}/${Date.now().toString(36)}${V.newId().slice(0, 6)}.webp`;
      const up = await sb.storage.from('store').upload(path, blob, { contentType: 'image/webp', upsert: false });
      if (up.error) return { ok: false, reason: 'upload' };
      return { ok: true, path };
    } catch (e) {
      return { ok: false, reason: 'image' };
    }
  };
  A.imgUrl = (path) => (path ? sb.storage.from('store').getPublicUrl(path).data.publicUrl : '');
  A.rmImages = (paths) => {
    const list = (paths || []).filter(Boolean);
    if (list.length) sb.storage.from('store').remove(list).then(() => {}, () => {});
  };
  A.uploadMsg = { type: 'Usa una imagen PNG, JPG o WebP.', size: 'La imagen pesa demasiado (máximo 12 MB).', upload: 'No se pudo subir. Solo la persona titular puede subir imágenes.', image: 'No se pudo leer esa imagen. Prueba con otra.' };

  /* ----------------------------------------------------------- diálogos y cajones */
  A.confirm = async (o) => {
    const v = await ui.dialog({
      icon: o.icon || 'help',
      tone: o.tone || '',
      title: o.title,
      sub: o.sub,
      html: o.html || '',
      cls: 'adm-modal',
      onOpen: o.onOpen,
      actions: [
        { label: o.cancel || 'Cancelar', kind: 'ghost', value: false },
        { label: o.ok || 'Confirmar', kind: o.danger ? 'danger' : 'primary', icon: o.okIcon || 'check', value: true },
      ],
    });
    return v === true;
  };
  /* Pide un texto (motivo, nota…). Devuelve el texto o null si se cancela. */
  A.ask = async (o) => {
    let ta = null;
    const v = await ui.dialog({
      icon: o.icon || 'edit_note',
      tone: o.tone || '',
      title: o.title,
      sub: o.sub,
      cls: 'adm-modal',
      html: `<div class="reason">
        ${o.label ? `<label class="label" for="adm-ask">${o.label}</label>` : ''}
        ${o.presets && o.presets.length ? `<div class="reason-chips">${o.presets.map((p) => `<button type="button" class="chip-btn" data-r="${esc(p)}">${esc(p)}</button>`).join('')}</div>` : ''}
        <textarea class="textarea" id="adm-ask" maxlength="${o.max || 300}" placeholder="${esc(o.placeholder || 'Escribe aquí…')}"></textarea>
        <div class="tiny"><span data-n>0</span>/${o.max || 300}</div>
      </div>`,
      actions: [
        { label: o.cancel || 'Volver', kind: 'ghost', value: null },
        { label: o.ok || 'Guardar', kind: o.danger ? 'danger' : 'primary', icon: o.okIcon || 'check', value: 'go', disabled: o.required !== false },
      ],
      onOpen(el) {
        ta = A.$('#adm-ask', el);
        const go = A.$('[data-i="1"]', el);
        const sync = () => {
          if (o.required !== false) go.disabled = !ta.value.trim();
          A.$('[data-n]', el).textContent = ta.value.length;
        };
        el.addEventListener('click', (e) => {
          const b = e.target.closest('[data-r]');
          if (!b) return;
          ta.value = b.dataset.r;
          sync();
          ta.focus();
        });
        ta.addEventListener('input', sync);
        if (o.value) {
          ta.value = o.value;
          sync();
        }
        setTimeout(() => ta.focus(), 150);
      },
    });
    return v === 'go' && ta ? ta.value.trim() : null;
  };

  /* Diálogo con un formulario corto. validate(valores, root) devuelve '' si todo está bien o el texto del problema;
     el botón principal queda apagado mientras haya un problema. Devuelve los valores (A.read) o null si se cancela. */
  A.form = async (o) => {
    let root = null;
    const v = await ui.dialog({
      icon: o.icon || 'edit_note',
      tone: o.tone || '',
      title: o.title,
      sub: o.sub,
      cls: 'adm-modal',
      wide: !!o.wide,
      html: `<div class="fgrid" data-form>${o.body}</div><p class="field-msg err" data-ferr style="margin-top:.6rem"></p>`,
      actions: [
        { label: o.cancel || 'Volver', kind: 'ghost', value: null },
        { label: o.ok || 'Guardar', kind: o.danger ? 'danger' : 'primary', icon: o.okIcon || 'check', value: 'go', disabled: true },
      ],
      onOpen(el) {
        root = A.$('[data-form]', el);
        const go = A.$('[data-i="1"]', el);
        const sync = () => {
          const msg = o.validate ? o.validate(A.read(root), root) : '';
          go.disabled = !!msg;
          const m = A.$('[data-ferr]', el);
          m.textContent = msg && msg !== true && root.dataset.touched ? msg : '';
        };
        root.addEventListener('input', () => {
          root.dataset.touched = '1';
          sync();
        });
        root.addEventListener('change', sync);
        A.acts(el, o.acts ? Object.fromEntries(Object.entries(o.acts).map(([k, f]) => [k, (b, e) => f(b, e, root, sync)])) : {});
        if (o.onOpen) o.onOpen(root, sync);
        sync();
        setTimeout(() => {
          const f = A.$('input:not([type=hidden]),textarea,select', root);
          if (f && !o.noFocus) f.focus();
        }, 160);
      },
    });
    return v === 'go' && root ? A.read(root) : null;
  };

  const drawers = [];
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !drawers.length) return;
    if (A.$('.modal.open') || A.$('.cmd')) return; // un diálogo encima se cierra primero
    drawers[drawers.length - 1].close();
  });
  /* title y sub son texto (se escapan); body y foot son HTML ya preparado */
  A.drawer = (o) => {
    const el = V.el(`<div class="drw${o.wide ? ' wide' : ''}">
      <div class="drw-ov" data-x></div>
      <aside class="drw-card" role="dialog" aria-modal="true" tabindex="-1">
        <header class="drw-head"><span data-lead></span><div><h2></h2><small></small></div>
          <button type="button" class="icon-btn" data-x aria-label="Cerrar"><span class="material-icons-round">close</span></button></header>
        <div class="drw-body"></div>
        <footer class="drw-foot"></footer>
      </aside></div>`);
    const prev = document.activeElement;
    let done;
    const ctl = {
      el,
      body: A.$('.drw-body', el),
      foot: A.$('.drw-foot', el),
      closed: false,
      done: new Promise((r) => (done = r)),
      head(title, sub, lead) {
        A.$('h2', el).textContent = title || '';
        A.$('small', el).textContent = sub || '';
        if (lead !== undefined) A.$('[data-lead]', el).innerHTML = lead;
        A.$('.drw-card', el).setAttribute('aria-label', title || 'Detalle');
      },
      html(body, foot) {
        if (body != null) ctl.body.innerHTML = body;
        if (foot != null) ctl.foot.innerHTML = foot;
      },
      close(v) {
        if (ctl.closed) return;
        ctl.closed = true;
        const i = drawers.indexOf(ctl);
        if (i >= 0) drawers.splice(i, 1);
        el.classList.remove('open');
        ui.lockScroll(false);
        setTimeout(() => el.remove(), 330);
        if (prev && prev.focus && document.body.contains(prev)) prev.focus({ preventScroll: true });
        if (o.onClose) o.onClose(v);
        done(v === undefined ? null : v);
      },
    };
    ctl.head(o.title, o.sub, o.lead || (o.icon ? `<span class="ico-sq ${o.tone || ''}">${A.ic(o.icon)}</span>` : ''));
    if (!o.lead && !o.icon) A.$('[data-lead]', el).remove();
    ctl.html(o.body || '', o.foot || '');
    el.addEventListener('click', (e) => {
      if (e.target.closest('[data-x]')) ctl.close();
    });
    A.acts(el, o.acts || {});
    document.body.appendChild(el);
    drawers.push(ctl);
    ui.lockScroll(true);
    requestAnimationFrame(() => {
      el.classList.add('open');
      A.$('.drw-card', el).focus({ preventScroll: true });
    });
    if (o.onOpen) o.onOpen(ctl);
    return ctl;
  };
  A.closeDrawers = () => drawers.slice().forEach((d) => d.close());

  /* ------------------------------------------------------------- estado en vivo */
  A.sync = (state) => {
    const n = A.$('#adm-sync');
    if (!n) return;
    n.className = 'adm-sync' + (state === 'ok' ? '' : ' ' + state);
    n.lastElementChild.textContent = state === 'busy' ? 'Actualizando…' : state === 'err' ? 'Sin conexión' : `Al día · ${A.ago(A.S.last)}`;
  };
  const BADGES = {
    solicitudes: (s) => (Number(s.pending_topups) || 0) + (Number(s.pending_purchases) || 0),
    canjes: (s) => Number(s.pending_redemptions) || 0,
    resenas: (s) => Number(s.pending_reviews) || 0,
  };
  A.badge = (id) => (A.S.stats && BADGES[id] ? BADGES[id](A.S.stats) : 0);
  const paintBadges = () => {
    A.$$('[data-badge]').forEach((n) => {
      const v = A.badge(n.dataset.badge);
      n.textContent = v > 99 ? '99+' : v;
      n.classList.toggle('zero', !v);
    });
    const pend = A.badge('solicitudes');
    const sec = A.cur ? A.cur.title : 'Panel';
    document.title = `${pend ? `(${pend}) ` : ''}${sec} | Panel ${A.brand}`;
    if (V.team && V.team.setPending) V.team.setPending(pend);
  };
  A.loadStats = async () => {
    const r = await A.rpc('admin_stats');
    if (r.ok) {
      A.S.stats = r.data;
      A.S.last = Date.now();
      A.S.err = false;
      paintBadges();
    } else if (r.reason === 'forbidden') {
      A.lost();
    } else {
      A.S.err = true;
    }
    return r;
  };
  let polling = false;
  A.poll = async (manual) => {
    if (A.S.dead || polling) return;
    polling = true;
    A.sync('busy');
    const before = A.S.stats ? A.badge('solicitudes') : null;
    const r = await A.loadStats();
    polling = false;
    A.sync(r.ok ? 'ok' : 'err');
    if (r.ok && before != null) {
      const now = A.badge('solicitudes');
      if (now > before) ui.toast(now - before === 1 ? 'Llegó 1 solicitud nueva por atender' : `Llegaron ${now - before} solicitudes nuevas por atender`, 'info');
    }
    if (r.ok && A.cur && A.cur.poll) A.cur.poll(manual === true);
    if (A.cur && A.cur.tick) A.cur.tick();
  };

  /* ----------------------------------------------------------------- secciones */
  const GROUPS = ['Principal', 'Clientes', 'Catálogo y ventas', 'Tienda', 'Socios y API', 'Sistema'];
  A.section = (def) => {
    A.sections.push(def);
    A.by[def.id] = def;
  };
  const visible = (d) => !d.owner || A.isOwner();

  function navHTML() {
    return GROUPS.map((g) => {
      const items = A.sections.filter((d) => d.group === g && visible(d));
      if (!items.length) return '';
      return `<div class="adm-grp">${esc(g)}</div>${items
        .map(
          (d) =>
            `<a class="adm-link" href="#/${d.id}" data-id="${d.id}">${A.ic(d.icon)}<span>${esc(d.title)}</span>${d.badge ? `<span class="adm-n zero" data-badge="${d.id}">0</span>` : ''}</a>`
        )
        .join('')}`;
    }).join('');
  }

  A.shell = () => {
    const root = A.$('#adm');
    const role = A.isOwner() ? 'Titular' : 'Equipo';
    root.innerHTML = `
      <div class="adm-app" id="adm-app">
        <aside class="adm-side" id="adm-side" aria-label="Menú del panel">
          <a class="adm-brand" href="#/resumen" aria-label="Ir al resumen">
            <img src="img/avatar-sm.webp" alt="" width="42" height="42">
            <span><b>${esc(A.brand)}</b><small>Panel del equipo</small></span>
          </a>
          <nav class="adm-nav" id="adm-nav">${navHTML()}</nav>
          <div class="adm-tools">
            <button type="button" class="btn btn-ghost btn-sm" data-act="refresh">${A.ic('refresh')}Actualizar</button>
            <button type="button" class="btn btn-ghost btn-sm" data-act="mask">${A.ic('visibility')}Montos</button>
            <button type="button" class="btn btn-ghost btn-sm" data-act="theme">${A.ic('contrast')}Tema</button>
            <a class="btn btn-ghost btn-sm" href="index.html" target="_blank" rel="noopener">${A.ic('storefront')}Tienda</a>
          </div>
          <div class="adm-me">
            ${A.av(A.S.nick)}
            <div><b>${esc(A.S.nick || 'Equipo')}</b><small>${role}</small></div>
            <button type="button" class="icon-btn" data-act="logout" aria-label="Cerrar sesión" title="Cerrar sesión">${A.ic('logout')}</button>
          </div>
        </aside>
        <div class="adm-scrim" data-act="nav-close"></div>
        <div class="adm-main">
          <header class="adm-top">
            <button type="button" class="icon-btn adm-burger" data-act="nav-open" aria-label="Abrir el menú">${A.ic('menu')}</button>
            <div class="adm-crumb"><small id="adm-grp"></small><b id="adm-ttl"></b></div>
            <button type="button" class="adm-find" data-act="find" aria-label="Buscar en el panel">${A.ic('search')}<span class="grow">Buscar…</span><kbd>${/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl'} K</kbd></button>
            <span class="adm-sync busy" id="adm-sync" role="status" aria-live="polite"><i></i><span>Actualizando…</span></span>
            <button type="button" class="icon-btn adm-tool" data-act="refresh" aria-label="Actualizar ahora" title="Actualizar ahora">${A.ic('refresh')}</button>
            <button type="button" class="icon-btn adm-tool" data-act="mask" aria-label="Ocultar o mostrar montos" title="Ocultar o mostrar montos">${A.ic('visibility')}</button>
            <button type="button" class="icon-btn adm-tool" data-act="theme" aria-label="Cambiar entre tema claro y oscuro" title="Tema claro / oscuro">${A.ic('contrast')}</button>
            <a class="icon-btn adm-tool" href="index.html" target="_blank" rel="noopener" aria-label="Ver la tienda" title="Ver la tienda">${A.ic('storefront')}</a>
          </header>
          <main class="adm-view" id="adm-view" tabindex="-1"></main>
        </div>
        <nav class="adm-bnav" aria-label="Accesos rápidos">
          <a href="#/resumen" data-id="resumen">${A.ic('space_dashboard')}Resumen</a>
          <a href="#/solicitudes" data-id="solicitudes">${A.ic('inbox')}Solicitudes<span class="adm-n zero" data-badge="solicitudes">0</span></a>
          <a href="#/movimientos" data-id="movimientos">${A.ic('receipt_long')}Movimientos</a>
          <a href="#/clientes" data-id="clientes">${A.ic('group')}Clientes</a>
          <button type="button" data-act="nav-open">${A.ic('apps')}Más</button>
        </nav>
      </div>`;
    const app = A.$('#adm-app');
    A.acts(app, {
      'nav-open': () => app.classList.add('nav-open'),
      'nav-close': () => app.classList.remove('nav-open'),
      find: () => A.cmd.open(),
      refresh: () => A.refresh(),
      theme: () => V.theme.toggle(),
      mask: () => {
        V.ui.mask.set(!V.ui.mask.get());
        paintMask();
      },
      logout: async () => {
        await V.auth.logout();
        location.replace('index.html');
      },
    });
    A.$('#adm-nav').addEventListener('click', (e) => {
      if (e.target.closest('a')) app.classList.remove('nav-open');
    });
    paintMask();
  };
  function paintMask() {
    A.$$('[data-act="mask"] .material-icons-round').forEach((b) => (b.textContent = V.ui.mask.get() ? 'visibility_off' : 'visibility'));
  }

  /* Rutas: #/clientes · #/movimientos?uid=…&name=… */
  function parseHash() {
    const h = (location.hash || '').replace(/^#\/?/, '');
    const [path, qs] = h.split('?');
    const params = {};
    new URLSearchParams(qs || '').forEach((v, k) => (params[k] = v));
    return { id: (path || '').split('/')[0] || 'resumen', params };
  }
  A.go = (id, params) => {
    const q = params && Object.keys(params).length ? '?' + new URLSearchParams(params).toString() : '';
    const next = `#/${id}${q}`;
    if (location.hash === next) route();
    else location.hash = next;
  };
  A.gateHTML = (icon, title, text, actions) =>
    `<div class="gate">${A.ic(icon)}<h2>${title}</h2><p>${text}</p><div class="row">${actions || '<a class="btn btn-primary" href="#/resumen">Ir al resumen</a>'}</div></div>`;

  let seq = 0;
  function route() {
    if (A.S.dead) return;
    const { id, params } = parseHash();
    let def = A.by[id];
    if (!def) def = A.by.resumen;
    const stale = A.$('#adm-view');
    if (!stale) return;
    if (A.cur && A.cur.unmount) {
      try {
        A.cur.unmount();
      } catch (e) {}
    }
    A.closeDrawers();
    /* Cada pantalla recibe un contenedor nuevo: así no se acumulan los escuchas de clics de las pantallas anteriores */
    const view = stale.cloneNode(false);
    stale.replaceWith(view);
    A.cur = def;
    A.params = params;
    const mine = ++seq;
    A.$$('.adm-link, .adm-bnav a').forEach((a) => {
      const on = a.dataset.id === def.id;
      a.classList.toggle('active', on);
      if (on) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
    A.$('#adm-grp').textContent = def.group;
    A.$('#adm-ttl').textContent = def.title;
    paintBadges();
    A.$('#adm-app').classList.remove('nav-open');
    if (def.owner && !A.isOwner()) {
      view.innerHTML = A.gateHTML('lock', 'Solo para la persona titular', `La sección «${esc(def.title)}» maneja dinero y ajustes de la tienda, así que solo la ve quien es titular. Si necesitas entrar, pídele que te dé ese permiso.`);
      return;
    }
    view.innerHTML = '';
    view.classList.remove('hidden');
    window.scrollTo(0, 0);
    if (def.pad === false) view.style.paddingTop = '';
    Promise.resolve(def.mount(view, params, () => mine === seq)).catch((e) => {
      if (mine !== seq) return;
      console.error(e);
      view.innerHTML = A.gateHTML('error_outline', 'No pudimos abrir esta sección', 'Ocurrió un error inesperado. Actualiza la página e inténtalo otra vez.', '<button class="btn btn-primary" type="button" onclick="location.reload()">Actualizar</button>');
    });
  }
  A.refresh = async () => {
    await A.poll(true);
    if (A.cur && A.cur.refresh) A.cur.refresh();
  };
  /* Cabecera estándar de una sección */
  A.head = (title, lead, actions) =>
    `<div class="adm-head"><div><h1>${esc(title)}</h1>${lead ? `<p>${lead}</p>` : ''}</div>${actions ? `<div class="acts">${actions}</div>` : ''}</div>`;

  /* ---------------------------------------------------------- acceso perdido */
  A.lost = () => {
    A.S.dead = true;
    document.title = `Panel del equipo | ${A.brand}`;
    A.$('#adm').innerHTML = A.gateHTML(
      'lock',
      'Acceso solo para el equipo',
      'Tu cuenta ya no tiene permiso para usar el panel. Si crees que es un error, vuelve a iniciar sesión o pide que te agreguen de nuevo.',
      '<a class="btn btn-primary" href="index.html">Volver al inicio</a>'
    );
    if (V.team && V.team.refresh) V.team.refresh(true);
  };

  /* --------------------------------------------------------- buscador rápido (⌘K) */
  A.cmd = {
    open() {
      if (A.$('.cmd')) return;
      const el = V.el(`<div class="cmd" role="dialog" aria-modal="true" aria-label="Buscar en el panel">
        <div class="cmd-card">
          <div class="cmd-in">${A.ic('search')}<input type="text" placeholder="Busca una sección, un cliente o un movimiento (VDK-000123)…" autocomplete="off" aria-label="Buscar"><kbd>Esc</kbd></div>
          <div class="cmd-list" role="listbox"></div>
        </div></div>`);
      document.body.appendChild(el);
      ui.lockScroll(true);
      const input = A.$('input', el);
      const list = A.$('.cmd-list', el);
      let items = [];
      let sel = 0;
      let tok = 0;
      const close = () => {
        el.remove();
        ui.lockScroll(false);
        document.removeEventListener('keydown', onKey, true);
      };
      const paint = () => {
        list.innerHTML = items.length
          ? items
              .map((it, i) =>
                it.sec
                  ? `<div class="cmd-sec lbl">${esc(it.sec)}</div>`
                  : `<button type="button" class="cmd-item${i === sel ? ' sel' : ''}" data-i="${i}" role="option">${A.ic(it.icon)}<span>${esc(it.label)}</span>${it.hint ? `<small>${esc(it.hint)}</small>` : ''}</button>`
              )
              .join('')
          : A.empty('search_off', 'Sin resultados', 'Prueba con otra palabra.');
        const s = A.$('.cmd-item.sel', list);
        if (s) s.scrollIntoView({ block: 'nearest' });
      };
      const run = (it) => {
        close();
        if (it && it.go) it.go();
      };
      const base = (q) => {
        const t = q.trim().toLowerCase();
        const secs = A.sections
          .filter((d) => visible(d) && (!t || (d.title + ' ' + d.group + ' ' + (d.keys || '')).toLowerCase().includes(t)))
          .map((d) => ({ icon: d.icon, label: d.title, hint: d.group, go: () => A.go(d.id) }));
        const out = [];
        if (secs.length) out.push({ sec: 'Ir a' }, ...secs);
        return out;
      };
      const refresh = async () => {
        const q = input.value;
        items = base(q);
        sel = items.findIndex((x) => !x.sec);
        if (sel < 0) sel = 0;
        paint();
        const my = ++tok;
        const t = q.trim();
        const extra = [];
        if (/^vdk-?\d{1,6}$/i.test(t)) {
          const id = 'VDK-' + t.replace(/\D/g, '').padStart(6, '0');
          extra.push({ icon: 'receipt_long', label: `Abrir el movimiento ${id}`, hint: 'Movimiento', go: () => A.openTx && A.openTx(id) });
        }
        if (t.length >= 2) {
          const r = await A.rpc('admin_customers', { p_q: t, p_filter: 'all', p_sort: 'recent', p_limit: 5, p_offset: 0 });
          if (my !== tok) return;
          if (r.ok && r.data && r.data.rows.length) {
            extra.push({ sec: 'Clientes' }, ...r.data.rows.map((c) => ({ icon: 'person', label: c.nick, hint: c.email, go: () => A.openCustomer && A.openCustomer(c.id) })));
          }
        }
        if (my !== tok) return;
        items = (extra.length ? extra.filter((x) => !x.sec || true) : []).concat(items);
        sel = items.findIndex((x) => !x.sec);
        if (sel < 0) sel = 0;
        paint();
      };
      const onKey = (e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          return close();
        }
        const sels = items.map((x, i) => (x.sec ? -1 : i)).filter((i) => i >= 0);
        const pos = sels.indexOf(sel);
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          sel = sels[Math.min(sels.length - 1, pos + 1)] ?? sel;
          paint();
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          sel = sels[Math.max(0, pos - 1)] ?? sel;
          paint();
        } else if (e.key === 'Enter') {
          e.preventDefault();
          run(items[sel]);
        }
      };
      document.addEventListener('keydown', onKey, true);
      el.addEventListener('click', (e) => {
        if (e.target === el) return close();
        const b = e.target.closest('[data-i]');
        if (b) run(items[+b.dataset.i]);
      });
      input.addEventListener('input', A.debounce(refresh, 200));
      refresh();
      input.focus();
    },
  };
  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k' && A.$('#adm-app')) {
      e.preventDefault();
      A.cmd.open();
    }
  });

  /* ---------------------------------------------------------------- arranque */
  A.start = (info) => {
    Object.assign(A.S, info, { dead: false });
    A.shell();
    window.addEventListener('hashchange', route);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && !A.S.dead && Date.now() - A.S.last > 10000) A.poll();
    });
    /* Cada 10 s: avanzan los tiempos de espera y, si ya pasaron 20 s, se vuelve a leer del servidor */
    setInterval(() => {
      if (A.S.dead || document.visibilityState !== 'visible') return;
      if (A.cur && A.cur.tick) A.cur.tick();
      if (Date.now() - A.S.last >= 20000) A.poll();
      else if (!A.S.err && A.S.last) A.sync('ok');
    }, 10000);
    document.addEventListener('vodka:theme', () => A.cur && A.cur.theme && A.cur.theme());
    route();
    A.poll();
  };
})();
