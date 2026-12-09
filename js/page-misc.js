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
     ====================================================================== */
  function initRanking() {
    const now = new Date();
    const monthName = now.toLocaleDateString('es-PE', { month: 'long', year: 'numeric' });
    const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    const left = lastDay - now.getDate();
    $('#rank-period').innerHTML = `
      <span class="chip"><span class="material-icons-round">calendar_month</span>${esc(monthName.charAt(0).toUpperCase() + monthName.slice(1))}</span>
      <span class="chip"><span class="material-icons-round">timer</span>${left === 0 ? 'Último día del mes' : `Se reinicia en ${left} ${left === 1 ? 'día' : 'días'}`}</span>`;

    /* Diamantes comprados este mes por la persona con sesión (compras completadas). */
    function mine() {
      if (!auth.user()) return 0;
      return wallet
        .history()
        .filter((t) => t.type === 'purchase' && t.product === 'diamonds' && t.status !== 'rejected' && new Date(t.ts).getMonth() === now.getMonth() && new Date(t.ts).getFullYear() === now.getFullYear())
        .reduce((a, t) => a + (t.qty || parseInt(t.title, 10) || 0), 0);
    }

    /* Mezcla el ranking de ejemplo con la persona con sesión (se marca como "tú"). */
    function board() {
      const u = auth.user();
      const base = DATA.ranking.map((r) => ({ nick: r.nick, diamonds: r.diamonds, me: false }));
      if (!u) return base;
      const diamonds = mine();
      const rest = base.filter((r) => r.nick.toLowerCase() !== u.nick.toLowerCase());
      rest.push({ nick: u.nick, diamonds, me: true });
      return rest.sort((a, b) => b.diamonds - a.diamonds);
    }

    const initial = (n) => esc(n.charAt(0).toUpperCase());
    const pod = (x, place) =>
      `<div class="pod p${place} ${x.me ? 'me' : ''}">
         ${place === 1 ? '<svg class="crown-ico" viewBox="0 0 32 22" aria-hidden="true"><use href="#crown"/></svg>' : ''}
         <span class="pod-av">${initial(x.nick)}</span>
         <span class="pod-name">${esc(x.nick)}${x.me ? ' <em class="you">Tú</em>' : ''}</span>
         <div class="pod-base"><span class="pod-rank">${place}</span><span class="pod-score num">${num(x.diamonds)}</span><small>diamantes</small></div>
       </div>`;

    function render() {
      const b = board();
      const top = b.slice(0, 10);
      const max = Math.max(1, top[0].diamonds);

      $('#podium').innerHTML = pod(top[1], 2) + pod(top[0], 1) + pod(top[2], 3);

      $('#rank-list').innerHTML = top
        .slice(3)
        .map(
          (x, i) => `
        <div class="rank-row ${x.me ? 'me' : ''}">
          <span class="pos">${i + 4}</span>
          <span class="av">${initial(x.nick)}</span>
          <div class="who"><b>${esc(x.nick)}${x.me ? ' <em class="you">Tú</em>' : ''}</b><div class="rank-bar"><i style="width:${Math.max(3, Math.round((x.diamonds / max) * 100))}%"></i></div></div>
          <span class="pts">${V.gem()}<span class="num">${num(x.diamonds)}</span></span>
        </div>`
        )
        .join('');

      /* Tu posición */
      const u = auth.user();
      const box = $('#my-rank');
      if (!u) {
        box.innerHTML = `
          <div class="my-rank">
            <span class="ico"><span class="material-icons-round">person_add</span></span>
            <div><b>¿Dónde quedarías tú?</b><p>Crea tu cuenta gratis y mira tu posición en tiempo real.</p></div>
            <div class="acts"><a class="btn btn-ice btn-sm" href="register.html?next=ranking.html">Crear cuenta</a><a class="btn btn-ghost btn-sm" href="login.html?next=ranking.html">Entrar</a></div>
          </div>`;
        return;
      }
      const pos = b.findIndex((x) => x.me) + 1;
      const d = mine();
      let msg;
      if (pos <= 3) msg = '¡Estás en el podio del mes! Sigue comprando para defender tu puesto.';
      else if (pos <= 10) msg = `Vas ${pos}.º. Te faltan ${num(b[pos - 2].diamonds - d + 1)} diamantes para subir al ${pos - 1}.º puesto.`;
      else msg = d > 0 ? `Te faltan ${num(top[9].diamonds - d + 1)} diamantes para entrar al top 10.` : 'Aún no sumas diamantes este mes. ¡Tu primera compra te pone en carrera!';
      box.innerHTML = `
        <div class="my-rank me">
          <span class="ico"><span class="material-icons-round">military_tech</span></span>
          <div><b>Tu posición: ${pos <= 10 ? pos + '.º' : 'fuera del top 10'}</b><p>${esc(msg)}</p></div>
          <div class="score"><span class="num">${num(d)}</span><small>diamantes este mes</small></div>
        </div>`;
    }
    render();
    document.addEventListener('vodka:auth', render);
    document.addEventListener('vodka:wallet', render);

    /* Premios */
    $('#prize-grid').innerHTML = DATA.prizes
      .map(
        (p, i) => `
      <article class="prize reveal" style="--d:${i * 0.08}s">
        <span class="ico"><span class="material-icons-round">${esc(p.icon)}</span></span>
        <h3>${esc(p.title)}</h3>
        <span class="goal">${esc(p.goal)}</span>
        <span class="reward">${esc(p.reward)}</span>
      </article>`
      )
      .join('');
    if (CFG.demo) $('#prize-note').hidden = false;

    /* Reclamar premio */
    const form = $('#claim-form');
    const inp = $('#claim-id');
    const err = $('#claim-err');
    const field = inp.closest('.field');
    inp.addEventListener('input', () => {
      inp.value = inp.value.replace(/\D/g, '');
      field.classList.remove('has-error');
      err.textContent = '';
    });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!auth.user()) {
        const go = await ui.dialog({
          icon: 'lock',
          title: 'Inicia sesión para reclamar',
          sub: 'Así podemos comprobar tu puesto y tus compras del mes.',
          actions: [
            { label: 'Entrar', kind: 'primary', icon: 'login', href: 'login.html?next=ranking.html' },
            { label: 'Crear cuenta', kind: 'ghost', icon: 'person_add', href: 'register.html?next=ranking.html' },
          ],
        });
        return go;
      }
      const id = inp.value.trim();
      if (!/^\d{6,12}$/.test(id)) {
        field.classList.add('has-error');
        err.textContent = 'Escribe un ID válido (de 6 a 12 números).';
        inp.focus();
        return;
      }
      await ui.dialog({
        icon: 'redeem',
        tone: 'ok',
        title: 'Recibimos tu solicitud',
        sub: `Verificaremos tu puesto y te escribiremos por WhatsApp para entregar el premio al ID <b>${esc(id)}</b>.${CFG.demo ? ' <br><small>(Demostración: no se envía nada todavía.)</small>' : ''}`,
        actions: [{ label: 'Listo', kind: 'primary', value: 'ok' }],
      });
      inp.value = '';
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
