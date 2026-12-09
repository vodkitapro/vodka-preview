/* ==========================================================================
   VODKA STORE · page-misc.js
   Páginas de contenido: ranking, soporte y legal.
   ========================================================================== */
(function () {
  'use strict';
  const V = window.VODKA;
  const DATA = V.data;
  const CFG = V.config;
  const { $, $$, esc, num, ui, auth, wallet } = V;
  const page = document.body.dataset.page;

  /* ======================================================================
     RANKING
     Con Supabase es REAL: lo calcula el servidor con los diamantes de los pedidos ENTREGADOS del mes (hora de
     Lima) y llega con los nicks tapados («Ma***»). Tu propia fila se ve con tu nick y la marca «Tú». Los premios
     y los interruptores los edita la Titular en el panel (Ranking). Sin Supabase (vista previa de diseño) se
     usan los datos de ejemplo de data.js.
     ====================================================================== */
  function initRanking() {
    const TZ = 'America/Lima';
    const RK = () => V.site.ranking;
    const staff = () => !!(V.team && V.team.is && V.team.is());
    let back = 0; // 0 = este mes · 1 = el mes pasado
    let data = null; // lo último que se leyó
    let failed = false;
    let seq = 0; // una respuesta lenta no pisa a una más nueva
    let lastAt = 0;

    const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
    const monthName = (ts) => cap(new Date(ts).toLocaleDateString('es-PE', { month: 'long', year: 'numeric', timeZone: TZ }));
    const initial = (n) => esc(String(n || '?').charAt(0).toUpperCase());
    const nickOf = (x) => (x.me && auth.user() ? auth.user().nick : x.nick);
    const CROWN = '<svg class="crown-ico" viewBox="0 0 32 22" aria-hidden="true"><use href="#crown"/></svg>';

    /* Premios: los del panel; en la demostración, mientras no haya ninguno, los de ejemplo */
    const sampleMode = () => !RK().prizes.length && !!CFG.demo;
    const prizeList = () => (RK().prizes.length ? RK().prizes : CFG.demo ? DATA.prizes : []);

    /* Sin Supabase: ranking de ejemplo + tus compras de este navegador */
    function sampleData() {
      const now = new Date();
      const first = (m) => new Date(now.getFullYear(), now.getMonth() + m, 1).getTime();
      const u = auth.user();
      const rows = DATA.ranking.map((r) => ({ nick: r.nick, diamonds: r.diamonds, me: false }));
      if (u && !back) {
        const d = wallet
          .history()
          .filter((t) => t.type === 'purchase' && t.product === 'diamonds' && t.status !== 'rejected' && new Date(t.ts).getMonth() === now.getMonth() && new Date(t.ts).getFullYear() === now.getFullYear())
          .reduce((a, t) => a + (t.qty || parseInt(t.title, 10) || 0), 0);
        if (d > 0) rows.push({ nick: u.nick, diamonds: d, me: true });
      }
      rows.sort((a, b) => b.diamonds - a.diamonds).forEach((r, i) => (r.pos = i + 1));
      const mine = rows.find((r) => r.me);
      return {
        on: true,
        back,
        from: first(-back),
        to: first(1 - back),
        total: rows.length,
        cutoff: rows[9] ? rows[9].diamonds : null,
        rows: rows.slice(0, 10),
        me: mine ? { pos: mine.pos, diamonds: mine.diamonds, orders: 0, toNext: mine.pos > 1 ? rows[mine.pos - 2].diamonds - mine.diamonds + 1 : null } : null,
      };
    }

    /* ---- pantallas intermedias: cargando, sin conexión o apagado */
    function state(icon, title, text, extra) {
      const box = $('#rank-state');
      box.hidden = false;
      box.innerHTML = `<span class="material-icons-round">${icon}</span><b>${esc(title)}</b>${text ? `<span>${esc(text)}</span>` : ''}${extra || ''}`;
      $('#podium').hidden = true;
      $('#my-rank').innerHTML = '';
      $('#rank-rules').hidden = true;
      $('#top-sec').hidden = true;
    }

    /* ---- periodo: pestañas, mes y días que faltan */
    function paintPeriod() {
      const d = data;
      const when = d && d.from ? d.from : back ? 0 : Date.now();
      let chips = '';
      if (when) chips += `<span class="chip"><span class="material-icons-round">calendar_month</span>${esc(monthName(when))}</span>`;
      if (!back && d && d.to) {
        const left = Math.max(0, Math.ceil((d.to - Date.now()) / 864e5) - 1);
        chips += `<span class="chip"><span class="material-icons-round">timer</span>${left === 0 ? 'Último día del mes' : `Se reinicia en ${left} ${left === 1 ? 'día' : 'días'}`}</span>`;
      } else if (back) chips += '<span class="chip"><span class="material-icons-round">lock_clock</span>Mes cerrado</span>';
      const tabs = [
        [0, 'Este mes'],
        [1, 'Mes pasado'],
      ]
        .map(([v, l]) => `<button type="button" data-back="${v}" aria-pressed="${back === v}">${l}</button>`)
        .join('');
      $('#rank-period').innerHTML = `<div class="rank-tabs" role="group" aria-label="Elegir el mes">${tabs}</div>${chips}`;
    }

    /* ---- podio y lista */
    const pod = (x, place) =>
      x
        ? `<div class="pod p${place} ${x.me ? 'me' : ''}">
             ${place === 1 ? CROWN : ''}
             <span class="pod-av">${initial(nickOf(x))}</span>
             <span class="pod-name">${esc(nickOf(x))}${x.me ? ' <em class="you">Tú</em>' : ''}</span>
             <div class="pod-base"><span class="pod-rank">${place}</span><span class="pod-score num">${num(x.diamonds)}</span><small>diamantes</small></div>
           </div>`
        : `<div class="pod p${place} free" aria-label="Puesto ${place} libre">
             ${place === 1 ? CROWN : ''}
             <span class="pod-av">?</span>
             <span class="pod-name">Puesto libre</span>
             <div class="pod-base"><span class="pod-rank">${place}</span><span class="pod-score num">—</span><small>diamantes</small></div>
           </div>`;

    function paintBoard() {
      const top = data.rows.slice(0, 10);
      const max = Math.max(1, top.length ? top[0].diamonds : 1);
      $('#podium').hidden = false;
      $('#podium').innerHTML = pod(top[1], 2) + pod(top[0], 1) + pod(top[2], 3);
      const rest = top.slice(3);
      $('#top-sec').hidden = !rest.length;
      $('#rank-list').innerHTML = rest
        .map(
          (x) => `
        <div class="rank-row ${x.me ? 'me' : ''}">
          <span class="pos">${x.pos}</span>
          <span class="av">${initial(nickOf(x))}</span>
          <div class="who"><b>${esc(nickOf(x))}${x.me ? ' <em class="you">Tú</em>' : ''}</b><div class="rank-bar"><i style="width:${Math.max(3, Math.round((x.diamonds / max) * 100))}%"></i></div></div>
          <span class="pts">${V.gem()}<span class="num">${num(x.diamonds)}</span></span>
        </div>`
        )
        .join('');
    }

    /* ---- tu posición */
    function paintMine() {
      const box = $('#my-rank');
      const u = auth.user();
      if (!u) {
        box.innerHTML = `
          <div class="my-rank">
            <span class="ico"><span class="material-icons-round">person_add</span></span>
            <div><b>¿Dónde quedarías tú?</b><p>Crea tu cuenta gratis y mira tu posición en tiempo real.</p></div>
            <div class="acts"><a class="btn btn-ice btn-sm" href="register.html?next=ranking.html">Crear cuenta</a><a class="btn btn-ghost btn-sm" href="login.html?next=ranking.html">Entrar</a></div>
          </div>`;
        return;
      }
      const me = data.me;
      const d = me ? me.diamonds : 0;
      let title;
      let msg;
      if (staff()) {
        title = 'Eres parte del equipo';
        msg = 'El equipo de la tienda no participa en el ranking, pero puedes ver cómo va.';
      } else if (V.account.blocked()) {
        title = 'Tu cuenta está suspendida';
        msg = 'Mientras siga así, tus compras no cuentan para el ranking.';
      } else if (back) {
        title = me ? `El mes pasado quedaste ${me.pos}.º` : 'El mes pasado no sumaste diamantes';
        msg = me ? (me.pos <= prizeList().length ? '¡Quedaste en un puesto con premio! Puedes reclamarlo más abajo.' : 'Gracias por jugar. ¡Este mes puedes subir más!') : 'Este mes tu primera compra entregada te pone en carrera.';
      } else if (me) {
        title = `Tu posición: ${me.pos <= 10 ? me.pos + '.º' : 'fuera del top 10'}`;
        if (me.pos === 1) msg = '¡Vas primero! Sigue comprando para defender tu puesto.';
        else if (me.pos <= 3) msg = `¡Estás en el podio del mes! Te faltan ${num(me.toNext)} diamantes para subir al ${me.pos - 1}.º puesto.`;
        else if (me.pos <= 10) msg = `Vas ${me.pos}.º. Te faltan ${num(me.toNext)} diamantes para subir al ${me.pos - 1}.º puesto.`;
        else msg = data.cutoff != null ? `Te faltan ${num(Math.max(1, data.cutoff - me.diamonds + 1))} diamantes para entrar al top 10.` : 'Sigue sumando para entrar al top 10.';
      } else {
        title = 'Tu posición: aún sin puntos';
        msg = `${data.total ? '' : 'Todavía nadie suma diamantes este mes. '}Tu primera compra entregada te pone en carrera.`;
      }
      box.innerHTML = `
        <div class="my-rank ${me ? 'me' : ''}">
          <span class="ico"><span class="material-icons-round">${me ? 'military_tech' : 'flag'}</span></span>
          <div><b>${esc(title)}</b><p>${esc(msg)}</p></div>
          <div class="score"><span class="num">${num(d)}</span><small>${back ? 'diamantes ese mes' : 'diamantes este mes'}</small></div>
        </div>`;
    }

    /* ---- reglas claras, para que nadie dude */
    function paintRules() {
      const els = $('#rank-rules');
      els.hidden = false;
      els.textContent = `Cuentan los diamantes de tus pedidos ya entregados dentro del mes (hora de Lima). Si hay empate, queda arriba quien llegó primero a esa cifra. No participan el equipo de la tienda${RK().resellers ? '' : ', los revendedores'} ni las cuentas suspendidas. Los nombres se muestran con sus primeras letras para cuidar la privacidad.`;
    }

    /* ---- premios y reclamo */
    function paintPrizes() {
      const list = prizeList();
      const sample = sampleMode();
      $('#prize-sec').hidden = !list.length;
      $('#prize-tag').hidden = !sample;
      $('#prize-note').hidden = !sample;
      $('#prize-grid').innerHTML = list
        .map(
          (p, i) => `
      <article class="prize">
        <span class="ico"><span class="material-icons-round">${esc(p.icon || 'emoji_events')}</span></span>
        <span class="place">${i + 1}.º puesto</span>
        <h3>${esc(p.title)}</h3>
        ${p.goal ? `<span class="goal">${esc(p.goal)}</span>` : ''}
        ${p.reward ? `<span class="reward">${esc(p.reward)}</span>` : ''}
      </article>`
        )
        .join('');
      const extra = $('#prize-extra');
      extra.hidden = !RK().note;
      extra.textContent = RK().note || '';
      $('#rank-lead').textContent = list.length
        ? 'Los jugadores que más diamantes compran en el mes llegan al podio y se llevan premios especiales. El ranking se reinicia cada mes: siempre hay una nueva oportunidad de ser leyenda.'
        : 'Los jugadores que más diamantes compran en el mes llegan al podio. El ranking se reinicia cada mes: siempre hay una nueva oportunidad de ser leyenda.';
    }

    /* ---- todo junto */
    function paint() {
      paintPeriod();
      paintPrizes();
      const off = !RK().on || (data && data.on === false);
      $('#how-sec').hidden = !!off;
      $('#rank-period').hidden = !!off;
      if (off) {
        $('#prize-sec').hidden = true;
        return state('visibility_off', 'El ranking no está disponible por ahora', 'Vuelve más tarde: el equipo lo vuelve a abrir pronto.', '<a class="btn btn-ice" href="diamantes.html">Comprar diamantes</a>');
      }
      if (failed && !data) return state('cloud_off', 'No pudimos cargar el ranking', 'Revisa tu conexión e inténtalo otra vez.', '<button class="btn btn-ice" type="button" data-rank-retry><span class="material-icons-round">refresh</span>Reintentar</button>');
      if (!data) return state('hourglass_top', 'Cargando el ranking…', '');
      $('#rank-state').hidden = true;
      paintBoard();
      paintMine();
      paintRules();
    }

    async function load() {
      const mine = ++seq;
      if (!V.ranking) {
        data = sampleData();
        failed = false;
        return paint();
      }
      if (!data) {
        const c = V.ranking.cached(back);
        if (c) data = c; // primero lo último que se supo (sin «tú»), luego lo del servidor
      }
      paint();
      const d = await V.ranking.get(back, 10);
      if (mine !== seq) return;
      lastAt = Date.now();
      if (d) {
        data = d;
        failed = false;
      } else if (!data) failed = true;
      paint();
    }

    /* ---- eventos */
    $('#rank-period').addEventListener('click', (e) => {
      const b = e.target.closest('[data-back]');
      if (!b || Number(b.dataset.back) === back) return;
      back = Number(b.dataset.back);
      data = null;
      failed = false;
      load();
    });
    $('#rank-state').addEventListener('click', (e) => {
      if (e.target.closest('[data-rank-retry]')) {
        failed = false;
        load();
      }
    });
    document.addEventListener('vodka:auth', () => {
      if (data) data.me = null; // lo que se sabía era de otra sesión
      load();
    });
    document.addEventListener('vodka:wallet', () => !V.ranking && load());
    document.addEventListener('vodka:site', paint);
    document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && Date.now() - lastAt > 60000 && load());
    load();

    /* ---- reclamar premio: se verifica el puesto del MES PASADO y se sigue por WhatsApp (nada se envía solo) */
    const form = $('#claim-form');
    const inp = $('#claim-id');
    const err = $('#claim-err');
    const field = inp.closest('.field');
    const saved = V.ff.get();
    if (saved && saved.id) inp.value = String(saved.id).replace(/\D/g, '').slice(0, 12);
    inp.addEventListener('input', () => {
      inp.value = inp.value.replace(/\D/g, '');
      field.classList.remove('has-error');
      err.textContent = '';
    });
    const ok = [{ label: 'Entendido', kind: 'primary', value: 'ok' }];
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!auth.user()) {
        return ui.dialog({
          icon: 'lock',
          title: 'Inicia sesión para reclamar',
          sub: 'Así podemos comprobar tu puesto y tus compras del mes.',
          actions: [
            { label: 'Entrar', kind: 'primary', icon: 'login', href: 'login.html?next=ranking.html' },
            { label: 'Crear cuenta', kind: 'ghost', icon: 'person_add', href: 'register.html?next=ranking.html' },
          ],
        });
      }
      const id = inp.value.trim();
      if (!/^\d{7,12}$/.test(id)) {
        field.classList.add('has-error');
        err.textContent = 'Escribe un ID válido (de 7 a 12 números).';
        inp.focus();
        return;
      }
      if (!V.ranking) {
        /* vista previa de diseño: no hay servidor al que preguntar */
        await ui.dialog({ icon: 'redeem', tone: 'ok', title: 'Recibimos tu solicitud', sub: `Verificaremos tu puesto y te escribiremos por WhatsApp para entregar el premio al ID <b>${esc(id)}</b>. <br><small>(Demostración: no se envía nada todavía.)</small>`, actions: [{ label: 'Listo', kind: 'primary', value: 'ok' }] });
        inp.value = '';
        return;
      }
      const btn = $('button[type="submit"]', form);
      btn.disabled = true;
      const last = await V.ranking.get(1, 10);
      btn.disabled = false;
      if (!last) return ui.dialog({ icon: 'wifi_off', tone: 'warn', title: 'No pudimos comprobar tu puesto', sub: 'Revisa tu conexión e inténtalo otra vez.', actions: ok });
      const prizes = prizeList();
      const me = last.me;
      const month = monthName(last.from);
      if (!me || me.pos > prizes.length) {
        return ui.dialog({
          icon: 'info',
          title: 'Todavía no hay premio para reclamar',
          sub: me
            ? `En ${esc(month)} quedaste ${me.pos}.º y los premios son para los primeros ${prizes.length} puestos. ¡Este mes puedes subir!`
            : `No apareces en el ranking de ${esc(month)}. Compra diamantes este mes y sube al podio.`,
          actions: [{ label: 'Ver el ranking', kind: 'primary', value: 'ok' }],
        });
      }
      const prize = prizes[me.pos - 1];
      const msg = `Hola ${CFG.brand.name} 👋 quedé en el puesto ${me.pos} del ranking de ${month} con ${num(me.diamonds)} diamantes (mi usuario es ${auth.user().nick}). Quiero reclamar mi premio: ${prize.title}${prize.reward ? ' · ' + prize.reward : ''}. Mi ID de Free Fire es ${id}.`;
      await ui.dialog({
        icon: 'emoji_events',
        tone: 'ok',
        title: `¡Felicitaciones! Quedaste ${me.pos}.º en ${month}`,
        sub: `Tu premio: <b>${esc(prize.reward || prize.title)}</b>. ${V.hasWhatsApp() ? `Escríbenos por WhatsApp con tu ID <b>${esc(id)}</b> y lo verificamos para entregártelo.` : 'Entra al centro de soporte y cuéntanos tu ID para entregártelo.'}`,
        actions: V.hasWhatsApp()
          ? [
              { label: 'Reclamar por WhatsApp', kind: 'wa', href: V.waLink(msg), blank: true, icon: 'chat' },
              { label: 'Cerrar', kind: 'ghost', value: 'ok' },
            ]
          : [{ label: 'Ir a soporte', kind: 'primary', href: 'soporte.html', icon: 'support_agent' }],
      });
    });
  }

  /* ======================================================================
     SOPORTE
     ====================================================================== */
  /* El contacto lo carga el negocio en el panel (Ajustes). Sin número de WhatsApp no se ofrece el botón y se muestran las redes. */
  function initSoporte() {
    const T = {
      lead: $('#sup-lead').textContent,
      title: $('#sup-title').textContent,
      text: $('#sup-text').innerHTML,
    };
    function paintContact() {
      const wa = V.hasWhatsApp();
      $('#sup-lead').textContent = wa ? T.lead : 'Resolvemos tus dudas sobre recargas, pagos y pedidos. Un asesor real te responde.';
      $('#sup-title').textContent = wa ? T.title : 'Estamos para ayudarte';
      $('#sup-text').innerHTML = wa ? T.text : 'Ten a mano tu <b>código de confirmación</b> o tu ID de jugador cuando nos escribas.';
      $('#sup-hours').textContent = CFG.hours || 'Escríbenos y te respondemos apenas podamos.';
      const num = $('#sup-number');
      if (wa) {
        num.textContent = CFG.whatsapp.display;
      } else {
        const so = V.site.social;
        const links = [['instagram', 'Instagram'], ['tiktok', 'TikTok'], ['facebook', 'Facebook'], ['youtube', 'YouTube'], ['telegram', 'Telegram']]
          .filter(([k]) => so[k])
          .map(([k, label]) => `<a href="${esc(so[k])}" target="_blank" rel="noopener noreferrer">${label}</a>`);
        if (so.email) links.push(`<a href="mailto:${esc(so.email)}">${esc(so.email)}</a>`);
        num.innerHTML = links.length ? 'También por: ' + links.join(' · ') : 'Muy pronto publicaremos nuestro número.';
      }
      $$('[data-wa]').forEach((a) => {
        a.href = V.waLink('Hola ' + CFG.brand.name + ' 👋 ' + (a.dataset.wa || 'necesito ayuda'));
        (a.classList.contains('btn') ? a : a.parentElement).hidden = !wa;
      });
    }
    paintContact();
    document.addEventListener('vodka:site', paintContact);
    $('#sup-faq').innerHTML = DATA.faq
      .map((f) => `<details><summary>${esc(f.q)}<span class="material-icons-round">expand_more</span></summary><div class="answer">${esc(f.a)}</div></details>`)
      .join('');
    /* Abre la pregunta indicada en el enlace (#faq-2) */
    const m = /^#faq-(\d+)$/.exec(location.hash);
    if (m) {
      const d = $$('#sup-faq details')[Number(m[1])];
      if (d) {
        d.open = true;
        d.scrollIntoView({ block: 'center' });
      }
    }
  }

  /* ======================================================================
     LEGAL (pestañas por #hash)
     ====================================================================== */
  function initLegal() {
    const tabs = $$('[data-tab]');
    const panels = $$('[data-panel]');
    const keys = tabs.map((t) => t.dataset.tab);
    const titles = { terminos: 'Términos de servicio', privacidad: 'Política de privacidad', garantia: 'Garantía de entrega' };
    function show(k, push) {
      if (!keys.includes(k)) k = keys[0];
      tabs.forEach((t) => {
        const on = t.dataset.tab === k;
        t.classList.toggle('active', on);
        t.setAttribute('aria-selected', on ? 'true' : 'false');
        t.tabIndex = on ? 0 : -1;
      });
      panels.forEach((p) => (p.hidden = p.dataset.panel !== k));
      document.title = `${titles[k]} | ${CFG.brand.name}`;
      if (push && location.hash !== '#' + k) history.replaceState(null, '', '#' + k);
    }
    /* si el usuario está más abajo (p. ej. tocó un enlace dentro del texto), vuelve al inicio del documento */
    const bar = $('.legal-tabs');
    const toTop = () => {
      if (bar.getBoundingClientRect().top < 90) bar.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    tabs.forEach((t) =>
      t.addEventListener('click', () => {
        show(t.dataset.tab, true);
        toTop();
      })
    );
    window.addEventListener('hashchange', () => {
      show(location.hash.slice(1));
      toTop();
    });
    show(location.hash.slice(1));

    $$('[data-brand]').forEach((n) => (n.textContent = CFG.brand.name));
    const contact = () => {
      const wa = V.hasWhatsApp();
      $$('[data-wa-number]').forEach((n) => (n.textContent = wa ? CFG.whatsapp.display : 'nuestro centro de ayuda'));
      $$('[data-wa-link]').forEach((a) => {
        a.href = V.waLink('Hola ' + CFG.brand.name + ' 👋 tengo una consulta');
        if (wa) a.setAttribute('target', '_blank');
        else a.removeAttribute('target');
      });
    };
    contact();
    document.addEventListener('vodka:site', contact);
    const up = new Date().toLocaleDateString('es-PE', { day: 'numeric', month: 'long', year: 'numeric' });
    $$('[data-updated]').forEach((n) => (n.textContent = up));
    if (!CFG.demo) $$('.notice[data-demo]').forEach((n) => n.remove());
  }

  if (page === 'ranking') initRanking();
  else if (page === 'soporte') initSoporte();
  else if (page === 'legal') initLegal();

  V.renderMoney && V.renderMoney();
  ui.reveal();
})();
