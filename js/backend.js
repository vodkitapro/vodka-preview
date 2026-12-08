/* ==========================================================================
   VODKA STORE · backend.js
   Conecta la tienda con Supabase: cuenta, saldo, recargas, compras y cupones.

   Si config.js no tiene la URL y la clave del proyecto, o la librería no cargó,
   este archivo no hace nada y la tienda sigue en modo demostración (core.js).

   Cómo está pensado:
   · Las pantallas leen saldo, historial y datos de la persona de forma
     SINCRÓNICA desde una copia guardada en el navegador (`vodka:user`,
     `vodka:wallet`); eso hace que carguen al instante.
   · Esa copia se refresca desde Supabase al abrir cada página, al volver a la
     pestaña y mientras haya movimientos pendientes (`loadAll`).
   · Todo lo que mueve dinero (comprar, recargar, cupones) se hace con funciones
     del servidor (RPC): el navegador nunca calcula precios ni toca el saldo.
   · La clave "publishable" es pública por diseño. Lo que protege los datos son las
     políticas RLS y las funciones de la carpeta supabase/.
   ========================================================================== */
(function () {
  'use strict';
  const V = window.VODKA;
  const CFG = V.config;
  const SB = CFG.supabase || {};
  V.live = !!(SB.url && SB.key && window.supabase && window.supabase.createClient);
  if (!V.live) return;

  const { store, emit, sleep, auth, wallet, api } = V;
  document.documentElement.classList.add('is-live');

  const SESSION_KEY = 'vodka:sb';
  const sb = window.supabase.createClient(SB.url, SB.key, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: SESSION_KEY },
  });
  V.sb = sb;

  /* ------------------------------------------------------------ sesión (sincrónica) */
  const readSession = () => {
    try {
      const s = JSON.parse(localStorage.getItem(SESSION_KEY));
      return s && s.user && s.access_token ? s : null;
    } catch (e) {
      return null;
    }
  };
  let cur = readSession();
  const hadSessionAtStart = !!cur;
  const uid = () => (cur && cur.user ? cur.user.id : null);
  const clearCaches = () => {
    store.del('user');
    store.del('wallet');
    store.del('ff');
    store.del('team');
  };

  /* Traduce los errores de Supabase a motivos simples que entienden las pantallas */
  const reasonOf = (err) => {
    if (!err) return 'error';
    const code = String(err.code || err.error_code || '').toLowerCase();
    const msg = String(err.message || '').toLowerCase();
    if (code === 'invalid_credentials' || code === 'current_password_invalid' || code === 'current_password_mismatch' || msg.includes('invalid login credentials')) return 'credentials';
    if (code === 'user_already_exists' || code === 'email_exists' || msg.includes('already registered')) return 'exists';
    if (code === 'weak_password' || msg.includes('password should be')) return 'weak';
    if (code === 'same_password' || msg.includes('different from the old')) return 'same';
    if (code === 'email_address_invalid' || code === 'validation_failed' || msg.includes('unable to validate email')) return 'email';
    if (code.includes('rate_limit') || err.status === 429) return 'rate';
    if (code === 'email_not_confirmed') return 'unconfirmed';
    if (code === 'otp_expired' || code === 'invalid_otp' || msg.includes('token has expired') || msg.includes('otp')) return 'otp';
    if (err.name === 'AuthRetryableFetchError' || err.name === 'TypeError' || msg.includes('failed to fetch') || msg.includes('network')) return 'network';
    return 'error';
  };

  const mapTx = (r) => ({
    id: r.id,
    type: r.type,
    status: r.status,
    title: r.title,
    product: r.product || undefined,
    qty: r.qty,
    amount: Number(r.amount),
    method: r.method,
    game: r.game || undefined,
    playerId: r.player_id || '',
    nick: r.nick || '',
    coupon: r.coupon || '',
    op: r.op || '',
    ts: Date.parse(r.created_at),
    code: r.code,
    points: r.points || 0,
    note: r.note || '',
  });

  /* ------------------------------------------------- copia local ⇄ servidor */
  const saveWallet = (next) => {
    const old = store.get('wallet', null);
    if (old && JSON.stringify(old) === JSON.stringify(next)) return;
    wallet._save(next);
  };

  /* Lee perfil, saldo y movimientos de la persona y actualiza la copia local. true si salió bien. */
  async function loadAll() {
    const id = uid();
    if (!id) return false;
    try {
      const [p, w, t] = await Promise.all([
        sb.from('profiles').select('nick,cc,phone,ff_id,ff_nick,created_at').eq('id', id).maybeSingle(),
        sb.from('wallets').select('balance,points').eq('user_id', id).maybeSingle(),
        sb.from('transactions').select('*').eq('user_id', id).order('created_at', { ascending: false }).limit(300),
      ]);
      if (p.error || w.error || t.error || !p.data || !w.data || uid() !== id) return false;

      const user = { id, email: (cur.user && cur.user.email) || '', nick: p.data.nick, cc: p.data.cc, phone: p.data.phone, createdAt: Date.parse(p.data.created_at) };
      const prev = store.get('user', null);
      store.set('user', user);
      saveWallet({ uid: id, balance: Number(w.data.balance), points: w.data.points, tx: t.data.map(mapTx) });

      /* El ID de Free Fire guardado en el perfil se recuerda en cualquier dispositivo */
      const local = store.get('ff', null);
      if (p.data.ff_id && (!local || local.id !== p.data.ff_id)) store.set('ff', { id: p.data.ff_id, nick: p.data.ff_nick || '', level: '', region: '' });
      /* Si lo escribió antes de entrar a su cuenta, se guarda en su perfil para no pedirlo otra vez */
      else if (!p.data.ff_id && local && local.id) saveFF({ ff_id: local.id, ff_nick: local.nick || null });

      if (!prev || prev.id !== user.id || prev.nick !== user.nick || prev.cc !== user.cc || prev.phone !== user.phone) emit('vodka:auth', user);
      return true;
    } catch (e) {
      return false;
    }
  }

  /* ------------------------------------------------ equipo (acceso al panel de admin)
     Solo decide si el menú muestra "Panel del equipo" y cuántos pendientes hay.
     Quien manda es el servidor: is_admin() y las funciones admin_* exigen estar en la
     tabla admins, así que editar esta copia local no da ningún permiso. */
  const team = (V.team = {
    _get() {
      const a = store.get('team', null);
      return a && a.uid === uid() ? a : null;
    },
    is() {
      const a = team._get();
      return !!(a && a.v);
    },
    pending() {
      const a = team._get();
      return a && a.v ? a.n || 0 : 0;
    },
    /* Guarda el estado y avisa a la barra (insignia del menú) solo si algo cambió */
    _set(v, n) {
      const id = uid();
      if (!id) return;
      const old = team._get();
      store.set('team', { uid: id, v, n, t: Date.now() });
      if (!old || old.v !== v || old.n !== n) emit('vodka:team', { v, n });
    },
    /* Pregunta al servidor si la persona es del equipo. A quien no lo es solo se le vuelve a
       preguntar cada 10 minutos (o al iniciar sesión); al equipo, cada vez, para el contador. */
    async refresh(force) {
      const id = uid();
      if (!id) return null;
      const old = team._get();
      if (!force && old && !old.v && Date.now() - old.t < 600000) return false;
      try {
        const r = await sb.rpc('is_admin');
        if (r.error || uid() !== id) return old ? old.v : null;
        const isTeam = r.data === true;
        let n = 0;
        if (isTeam) {
          const s = await sb.rpc('admin_stats');
          if (!s.error && s.data) n = Number(s.data.pending_topups || 0) + Number(s.data.pending_purchases || 0);
          else if (old) n = old.n || 0;
        }
        if (uid() === id) team._set(isTeam, n);
        return isTeam;
      } catch (e) {
        return old ? old.v : null;
      }
    },
    /* El panel avisa el contador cuando ya lo conoce (así no se pide dos veces) */
    setPending(n) {
      if (team.is()) team._set(true, n);
    },
  });

  /* ------------------------------------------------------------------ cuenta */
  Object.assign(auth, {
    user() {
      if (!cur || !cur.user) return null;
      const c = store.get('user', null);
      if (c && c.id === cur.user.id) return c;
      /* aún no se leyó el perfil: se usan los datos con los que se registró */
      const m = cur.user.user_metadata || {};
      return { id: cur.user.id, email: cur.user.email || '', nick: m.nick || 'Jugador', cc: m.cc || '+51', phone: m.phone || '', createdAt: Date.parse(cur.user.created_at) || Date.now() };
    },

    async signIn(email, password) {
      try {
        const { data, error } = await sb.auth.signInWithPassword({ email: String(email).trim().toLowerCase(), password });
        if (error) return { ok: false, reason: reasonOf(error) };
        cur = data.session;
        await loadAll();
        team.refresh(true);
        return { ok: true };
      } catch (e) {
        return { ok: false, reason: 'network' };
      }
    },

    async signUp({ nick, email, password, cc, phone }) {
      try {
        const { data, error } = await sb.auth.signUp({
          email: String(email).trim().toLowerCase(),
          password,
          options: { data: { nick, cc, phone } },
        });
        if (error) return { ok: false, reason: reasonOf(error) };
        if (!data.session) {
          /* con "confirmar correo" activo, un correo ya registrado vuelve sin identidades */
          if (data.user && data.user.identities && data.user.identities.length === 0) return { ok: false, reason: 'exists' };
          return { ok: true, needsOtp: true };
        }
        cur = data.session;
        await loadAll();
        return { ok: true, needsOtp: false };
      } catch (e) {
        return { ok: false, reason: 'network' };
      }
    },

    async verifyOtp(email, token) {
      try {
        const { data, error } = await sb.auth.verifyOtp({ email: String(email).trim().toLowerCase(), token, type: 'signup' });
        if (error || !data.session) return { ok: false, reason: error ? reasonOf(error) : 'otp' };
        cur = data.session;
        await loadAll();
        return { ok: true };
      } catch (e) {
        return { ok: false, reason: 'network' };
      }
    },

    async resendOtp(email) {
      try {
        const { error } = await sb.auth.resend({ type: 'signup', email: String(email).trim().toLowerCase() });
        return error ? { ok: false, reason: reasonOf(error) } : { ok: true };
      } catch (e) {
        return { ok: false, reason: 'network' };
      }
    },

    /* Necesita correo saliente (SMTP) configurado en Supabase: se activa con config.supabase.emailReady */
    async resetPassword(email) {
      if (!SB.emailReady) return { ok: false, reason: 'no_email' };
      try {
        const { error } = await sb.auth.resetPasswordForEmail(String(email).trim().toLowerCase(), {
          redirectTo: new URL('restablecer.html', location.href).href,
        });
        return error ? { ok: false, reason: reasonOf(error) } : { ok: true };
      } catch (e) {
        return { ok: false, reason: 'network' };
      }
    },

    async saveProfile({ nick, cc, phone }) {
      const id = uid();
      if (!id) return { ok: false, reason: 'session' };
      try {
        const { error } = await sb.from('profiles').update({ nick, cc, phone }).eq('id', id);
        if (error) return { ok: false, reason: error.code === '23514' ? 'invalid' : 'error' };
        await loadAll();
        return { ok: true };
      } catch (e) {
        return { ok: false, reason: 'network' };
      }
    },

    async changePassword(current, next) {
      if (!uid()) return { ok: false, reason: 'session' };
      try {
        const { error } = await sb.auth.updateUser({ password: next, current_password: current });
        return error ? { ok: false, reason: reasonOf(error) } : { ok: true };
      } catch (e) {
        return { ok: false, reason: 'network' };
      }
    },

    /* Se borra primero lo local (la pantalla cambia al instante) y luego se cierra la sesión en el servidor */
    async logout() {
      cur = null;
      clearCaches();
      emit('vodka:auth', null);
      try {
        await Promise.race([sb.auth.signOut({ scope: 'local' }), sleep(2500)]);
      } catch (e) {}
      try {
        localStorage.removeItem(SESSION_KEY);
      } catch (e) {}
    },
  });

  /* ---------------------------------------------------------- saldo y compras */
  const addTx = (tx, balance) => {
    const w = wallet._get();
    if (!w) return;
    if (balance !== undefined) w.balance = Number(balance);
    w.tx = [tx].concat(w.tx.filter((t) => t.id !== tx.id));
    wallet._save(w);
  };

  Object.assign(wallet, {
    _get() {
      const w = store.get('wallet', null);
      return w && w.uid === uid() ? w : null;
    },
    ensure() {},
    reset() {
      auth.logout();
    },
    async refresh() {
      return loadAll();
    },

    /* Compra con saldo. El precio, el cupón y el saldo los valida el servidor. */
    async purchase({ product, itemId, qty, playerId, nick, coupon, reqId }) {
      if (!uid()) return { ok: false, reason: 'session' };
      try {
        const { data, error } = await sb.rpc('create_purchase', {
          p_kind: product,
          p_item: itemId,
          p_qty: qty || null,
          p_player: playerId,
          p_nick: nick || null,
          p_coupon: coupon || null,
          p_request: reqId || null,
        });
        if (error) return { ok: false, reason: error.message === 'no_session' ? 'session' : 'error' };
        if (!data.ok) return Object.assign({}, data);
        const tx = mapTx(data.tx);
        addTx(tx, data.balance);
        return { ok: true, tx };
      } catch (e) {
        return { ok: false, reason: 'network' };
      }
    },

    /* Recarga: sube el comprobante a Storage (carpeta privada de la persona) y crea la solicitud PENDIENTE. */
    async topup({ pen, methodId, op, file, reqId }) {
      const id = uid();
      if (!id) return { ok: false, reason: 'session' };
      try {
        const ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }[file.type] || 'jpg';
        const path = `${id}/${Date.now()}-${V.newId().slice(0, 8)}.${ext}`;
        const up = await sb.storage.from('receipts').upload(path, file, { contentType: file.type, upsert: false });
        if (up.error) return { ok: false, reason: 'upload' };
        const { data, error } = await sb.rpc('create_topup', {
          p_amount: pen,
          p_method: methodId,
          p_op: op || null,
          p_receipt: path,
          p_request: reqId || null,
        });
        if (error) return { ok: false, reason: error.message === 'no_session' ? 'session' : 'error' };
        if (!data.ok) return Object.assign({}, data);
        const tx = mapTx(data.tx);
        addTx(tx);
        return { ok: true, tx };
      } catch (e) {
        return { ok: false, reason: 'network' };
      }
    },
  });

  /* ---------------------------------------------------- ID de jugador y cupones */
  /* PENDIENTE: consultar el nick real con un proveedor (función de Supabase). Mientras tanto
     solo se valida el formato y NO se muestra ningún nick inventado. */
  api.validatePlayerId = async (raw) => {
    const id = String(raw).replace(/\D/g, '');
    if (id.length < 7 || id.length > 12) return { ok: false, error: 'Revisa tu ID: debe tener entre 7 y 12 dígitos.' };
    return { ok: true, id, nick: '', level: '', region: '', unverified: true };
  };

  V.checkCoupon = async (code, subtotal) => {
    if (!uid()) return { ok: false, reason: 'session' };
    try {
      const { data, error } = await sb.rpc('validate_coupon', { p_code: code, p_total: subtotal || 0 });
      return error ? { ok: false, reason: 'error' } : data;
    } catch (e) {
      return { ok: false, reason: 'network' };
    }
  };

  /* El ID guardado también vive en el perfil (para recordarlo en otros dispositivos) */
  const saveFF = (patch) => {
    const id = uid();
    if (id) sb.from('profiles').update(patch).eq('id', id).then(() => {}, () => {});
  };
  Object.assign(V.ff, {
    set(a) {
      store.set('ff', a);
      saveFF({ ff_id: a.id, ff_nick: a.nick || null });
    },
    clear() {
      store.del('ff');
      saveFF({ ff_id: null, ff_nick: null });
    },
  });

  /* ------------------------------------------------------ catálogo (precios vigentes)
     Los precios y los límites de compra viven en la tabla catalog_items y el equipo los cambia desde el
     panel (admin.html → «Precios»). Aquí se leen (es público) y se aplican sobre V.data, que trae los
     mismos valores como respaldo para la primera visita y para cuando no hay conexión. Igual que el saldo,
     la última lectura se guarda en el navegador (`vodka:catalog`): cada página arranca al instante con los
     últimos precios que se conocían y los confirma con el servidor; si algo cambió, avisa con el evento
     `vodka:catalog` para que la pantalla se vuelva a dibujar. Esto solo decide lo que se MUESTRA: lo que se
     cobra lo calcula siempre el servidor con esta misma tabla (create_purchase). */
  const D = V.data;
  const FULL = { diamonds: D.diamonds.slice(), cards: D.cards.slice() }; // todo lo de js/data.js (para volver a mostrar lo que se reactive)
  const CHIPS = { fragments: D.fragments.chips.slice(), boxes: D.boxes.chips.slice() };
  let catSig = '';
  let catAt = 0;

  /* Aplica las filas del catálogo sobre V.data. true si algo cambió respecto a lo ya aplicado. */
  function applyCatalog(rows) {
    if (!Array.isArray(rows) || !rows.length) return false;
    if (!rows.every((r) => r && typeof r.id === 'string' && Number(r.price_pen) > 0)) return false; // copia dañada: se ignora
    const list = rows.slice().sort((a, b) => (a.id < b.id ? -1 : 1));
    const sig = JSON.stringify(list);
    if (sig === catSig) return false;
    catSig = sig;
    const by = new Map(list.map((r) => [r.id, r]));
    ['diamonds', 'cards'].forEach((k) => {
      /* lo desactivado no llega (el servidor solo entrega lo activo) y deja de mostrarse */
      const keep = FULL[k].filter((p) => by.has(p.id));
      keep.forEach((p) => {
        const r = by.get(p.id);
        p.price = Number(r.price_pen);
        if (r.old_pen != null && Number(r.old_pen) > p.price) p.old = Number(r.old_pen);
        else delete p.old;
      });
      D[k].splice(0, D[k].length, ...keep);
    });
    ['fragments', 'boxes'].forEach((k) => {
      const r = by.get(k);
      const c = D[k];
      if (!r) return;
      c.unit = Number(r.price_pen);
      if (r.min_qty > 0 && r.max_qty >= r.min_qty && r.step_qty > 0) {
        c.min = r.min_qty;
        c.max = r.max_qty;
        c.step = r.step_qty;
        c.chips = CHIPS[k].filter((q) => q >= c.min && q <= c.max && q % c.step === 0);
        c.def = V.clamp(Math.round(c.def / c.step) * c.step, c.min, c.max);
      }
    });
    return true;
  }

  async function refreshCatalog() {
    catAt = Date.now();
    try {
      const { data, error } = await sb.from('catalog_items').select('id,kind,mode,price_pen,old_pen,min_qty,max_qty,step_qty').eq('active', true);
      if (error || !Array.isArray(data) || !data.length) return false;
      store.set('catalog', data);
      if (applyCatalog(data)) V.ready(() => emit('vodka:catalog')); // cuando las pantallas ya registraron sus escuchas
      return true;
    } catch (e) {
      return false;
    }
  }
  V.catalog = {
    refresh: refreshCatalog,
    /* La ficha de js/data.js de un paquete (nombre, bono, imagen…) aunque esté oculto; el panel la usa */
    info: (id) => FULL.diamonds.concat(FULL.cards).find((p) => p.id === id) || null,
  };
  applyCatalog(store.get('catalog', null)); // al instante, con lo último que se supo
  refreshCatalog(); // y se confirma con el servidor

  /* ------------------------------------------------------------ arranque y avisos */
  sb.auth.onAuthStateChange((event, session) => {
    const had = !!cur;
    cur = session || null;
    /* cierre de sesión desde otra pestaña o sesión vencida */
    if (event === 'SIGNED_OUT' && had) {
      clearCaches();
      emit('vodka:auth', null);
    }
  });

  let lastSync = Date.now();
  const sync = () => {
    if (!uid() || document.visibilityState !== 'visible') return;
    lastSync = Date.now();
    loadAll();
    if (team.is()) team.refresh();
  };

  /* V.boot: se resuelve cuando ya se confirmó la sesión y se leyeron los datos del servidor */
  V.boot = (async () => {
    let session = null;
    let offline = false;
    try {
      const r = await sb.auth.getSession();
      session = r.data && r.data.session;
      offline = !!r.error && reasonOf(r.error) === 'network';
    } catch (e) {
      offline = true;
    }
    await new Promise((r) => V.ready(r)); // las pantallas ya registraron sus escuchas de eventos
    if (offline) return; // sin conexión se conserva lo guardado
    cur = session || null;
    if (!cur) {
      if (hadSessionAtStart || store.get('user', null) || store.get('wallet', null)) {
        clearCaches();
        emit('vodka:auth', null);
      }
      return;
    }
    lastSync = Date.now();
    await loadAll();
    team.refresh();
  })();

  /* Al volver a la pestaña, y mientras haya algo pendiente, se actualiza el saldo y el historial */
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - lastSync > 15000) sync();
    if (document.visibilityState === 'visible' && Date.now() - catAt > 60000) refreshCatalog(); // por si el equipo cambió precios
  });
  setInterval(() => {
    const w = wallet._get();
    if (w && w.tx.some((t) => t.status === 'pending') && Date.now() - lastSync > 40000) sync();
  }, 20000);
})();
