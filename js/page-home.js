/* ==========================================================================
   VODKA STORE · page-home.js
   Portada: paquetes destacados, ranking, reseñas, preguntas y banner final.
   ========================================================================== */
(function () {
  'use strict';
  const V = window.VODKA;
  const DATA = V.data;
  const CFG = V.config;
  const { $, $$, esc, num, ui } = V;

  /* Paquetes destacados. Se dibujan con los precios vigentes (V.data) y se vuelven a dibujar si el equipo los cambia. */
  const grid = $('#home-packs');
  function paintPacks(again) {
    grid.innerHTML = '';
    DATA.diamonds.forEach((p, i) => {
      grid.insertAdjacentHTML('beforeend', V.shop.packHTML(p, { href: `diamantes.html?pack=${p.id}`, cta: 'Comprar' }));
      const n = grid.lastElementChild;
      n.classList.add('reveal');
      if (again) n.classList.add('in'); // al repintar no se repite la animación de entrada
      n.style.setProperty('--d', (i % 4) * 0.07 + 's');
    });
  }
  /* «Desde S/ …» de cada categoría: el precio más bajo (por unidad en fragmentos y cajas) */
  function paintFrom() {
    const low = {
      diamonds: Math.min(...DATA.diamonds.map((p) => p.price)),
      cards: Math.min(...DATA.cards.map((p) => p.price)),
      fragments: DATA.fragments.unit,
      boxes: DATA.boxes.unit,
    };
    $$('[data-from]').forEach((n) => {
      const v = low[n.dataset.from];
      if (isFinite(v) && v > 0) n.dataset.money = String(v); // sin precio vigente se queda el de respaldo
    });
    V.renderMoney();
  }
  paintPacks(false);
  paintFrom();
  document.addEventListener('vodka:catalog', () => {
    paintPacks(true);
    paintFrom();
  });

  /* Mini podio del ranking. Con Supabase es el real del mes (el servidor ya tapa los nicks: «Ma***»); sin Supabase, el de
     ejemplo. Los puestos que nadie ocupó se ven libres. Si el equipo apagó el ranking en el panel, la franja desaparece. */
  const CROWN = '<svg class="crown-ico" viewBox="0 0 32 22" aria-hidden="true"><use href="#crown"/></svg>';
  const pm = (x, place) => {
    const nick = x && x.me && V.auth.user() ? V.auth.user().nick : x && x.nick; // tú te ves con tu nick; los demás, tapados
    return x
      ? `<div class="pm p${place}">
           ${place === 1 ? CROWN : ''}
           <span class="av">${esc(nick.charAt(0).toUpperCase())}</span>
           <b>${esc(nick)}</b>
           <div class="bar">${place}</div>
         </div>`
      : `<div class="pm p${place} free" aria-label="Puesto ${place} libre">
           ${place === 1 ? CROWN : ''}
           <span class="av">?</span>
           <b>Libre</b>
           <div class="bar">${place}</div>
         </div>`;
  };
  let rankData = V.ranking ? V.ranking.cached(0) : { on: true, rows: DATA.ranking.slice(0, 3) };
  function paintMini() {
    const off = !V.site.ranking.on || (rankData && rankData.on === false);
    $('#rank-home').hidden = !!off;
    if (off) return;
    const rows = rankData ? rankData.rows : [];
    $('#podium-mini').innerHTML = pm(rows[1], 2) + pm(rows[0], 1) + pm(rows[2], 3);
    $('#rank-home-text').textContent =
      V.site.ranking.prizes.length || CFG.demo
        ? 'Los compradores más activos se llevan el podio y premios especiales. El ranking se reinicia cada mes: siempre hay una nueva oportunidad de ser leyenda.'
        : 'Los compradores más activos llegan al podio. El ranking se reinicia cada mes: siempre hay una nueva oportunidad de ser leyenda.';
  }
  paintMini();
  if (V.ranking) {
    V.ranking.get(0, 3).then((d) => {
      if (d) {
        rankData = d;
        paintMini();
      }
    });
  }
  document.addEventListener('vodka:site', paintMini);

  /* Reseñas. Con Supabase son las que el equipo aprobó en el panel (solo se ven las primeras letras del nombre).
     Mientras todavía no haya ninguna, en la demo se muestran las de ejemplo (marcadas «Ejemplo») y, con demo: false,
     la sección se oculta en vez de mostrar opiniones inventadas. */
  const stars = (n) =>
    `<span class="stars" aria-label="${n} de 5 estrellas">${[1, 2, 3, 4, 5].map((i) => `<span class="material-icons-round ${i <= n ? '' : 'off'}">star</span>`).join('')}</span>`;
  const sample = () => {
    const dist = DATA.ratingDist;
    const count = Object.values(dist).reduce((a, b) => a + b, 0);
    return { sample: true, count, avg: Object.entries(dist).reduce((a, [s, n]) => a + s * n, 0) / count, dist, list: DATA.reviews };
  };
  function paintReviews(d) {
    const sec = $('#resenas');
    if (!d) {
      sec.hidden = true;
      return;
    }
    sec.hidden = false;
    $('#rev-demo-tag').hidden = !d.sample;
    $('#rev-sum').innerHTML = `
    <div class="rev-score"><b>${d.avg.toLocaleString('es-PE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}</b><span>/ 5</span></div>
    ${stars(Math.round(d.avg))}
    <p class="tiny">${num(d.count)} ${d.count === 1 ? 'reseña' : 'reseñas'}</p>
    <div class="dist">
      ${[5, 4, 3, 2, 1]
        .map((s) => {
          const pc = d.count ? Math.round(((d.dist[s] || 0) / d.count) * 100) : 0;
          return `<div class="dist-row"><span>${s} <span class="material-icons-round" style="font-size:13px;color:var(--accent)">star</span></span><span class="dist-bar"><i style="width:${pc}%"></i></span><span>${pc}%</span></div>`;
        })
        .join('')}
    </div>`;
    $('#rev-track').innerHTML = d.list
      .map(
        (v) => `
      <article class="rev-card">
        <div class="rev-top">
          <span class="rev-av">${esc(v.nick.charAt(0).toUpperCase())}</span>
          <div><b>${esc(v.nick)}</b>${stars(v.rating)}</div>
          <span class="chip" style="margin-left:auto">${V.gem()}${esc(v.item)}</span>
        </div>
        <p>${esc(v.text)}</p>
        ${v.reply ? `<p class="rev-reply"><span class="material-icons-round">reply</span><span><b>${esc(CFG.brand.name)}:</b> ${esc(v.reply)}</span></p>` : ''}
        <div class="rev-foot"><span class="rev-ver"><span class="material-icons-round">verified</span>Compra verificada</span><span>${esc(v.when)}</span></div>
      </article>`
      )
      .join('');
  }
  const track = $('#rev-track');
  $$('[data-rev]').forEach((b) =>
    b.addEventListener('click', () => track.scrollBy({ left: (b.dataset.rev === 'next' ? 1 : -1) * track.clientWidth * 0.8, behavior: 'smooth' }))
  );
  /* Lo que llega del servidor, listo para dibujar */
  function realReviews(list, st) {
    if (!Array.isArray(list) || !list.length || !st || !(st.count > 0)) return null;
    const dist = {};
    [1, 2, 3, 4, 5].forEach((i) => (dist[i] = Number((st.dist || {})[i]) || 0));
    return {
      sample: false,
      count: Number(st.count),
      avg: Number(st.avg) || 0,
      dist,
      list: list.map((r) => ({
        nick: String(r.nick || 'Jugador'),
        rating: Math.min(5, Math.max(1, Number(r.rating) || 5)),
        text: String(r.body || ''),
        reply: String(r.reply || ''),
        item: String(r.product || 'Compra'),
        when: V.ago(Date.parse(r.created_at)),
      })),
    };
  }
  if (V.reviews) {
    /* Con Supabase: primero lo último que se supo (si lo hay) y luego lo que diga el servidor */
    const cached = V.store.get('reviews', null);
    if (cached) paintReviews(realReviews(cached.list, cached.stats) || (CFG.demo ? sample() : null));
    else $('#resenas').hidden = true;
    Promise.all([V.reviews.list(12), V.reviews.stats()]).then(([list, st]) => {
      if (list === null || st === null) return paintReviews(cached ? realReviews(cached.list, cached.stats) || (CFG.demo ? sample() : null) : CFG.demo ? sample() : null); // sin conexión
      V.store.set('reviews', { list, stats: st });
      paintReviews(realReviews(list, st) || (CFG.demo ? sample() : null));
    });
  } else {
    paintReviews(sample());
  }

  /* Promo del día: lo que el equipo puso en promoción desde el panel (solo con Supabase) */
  let promoClock = 0;
  const left = (until) => {
    const ms = until - Date.now();
    if (ms <= 0) return '';
    const m = Math.floor(ms / 60000);
    if (m < 1) return 'Termina en menos de 1 min';
    if (m < 60) return `Termina en ${m} min`;
    const h = Math.floor(m / 60);
    if (h < 24) return `Termina en ${h} h${m % 60 ? ' ' + (m % 60) + ' min' : ''}`;
    return 'Hasta el ' + new Date(until).toLocaleDateString('es-PE', { day: 'numeric', month: 'long' });
  };
  function paintPromos() {
    const sec = $('#promo-day');
    const list = V.catalog && V.catalog.promos ? V.catalog.promos().filter((p) => !p.until || p.until > Date.now()) : [];
    sec.hidden = !list.length;
    clearInterval(promoClock);
    if (!list.length) return;
    $('#promo-day-body').innerHTML = `<div class="promo-row">${list
      .slice(0, 3)
      .map((p) => {
        const off = p.old > p.price ? Math.round((1 - p.price / p.old) * 100) : 0;
        return `<a class="promo-card" href="${esc(p.href)}">
          <span class="ico"><span class="material-icons-round">local_fire_department</span></span>
          <span class="t"><small>${esc(p.label || 'Promo del día')}</small><b>${esc(p.title)}</b>
            <span class="pr">${p.old > p.price ? `<s data-money="${p.old}">${V.money(p.old)}</s>` : ''}<b data-money="${p.price}">${V.money(p.price)}</b>${p.unit ? ' c/u' : ''}${off ? `<em>−${off}%</em>` : ''}</span>
            <span class="left" data-until="${p.until || 0}">${p.until ? esc(left(p.until)) : ''}</span></span>
          <span class="btn btn-primary btn-sm">Aprovechar</span>
        </a>`;
      })
      .join('')}</div>`;
    if (list.some((p) => p.until)) {
      promoClock = setInterval(() => {
        $$('#promo-day .left[data-until]').forEach((n) => {
          const u = +n.dataset.until;
          if (u) n.textContent = left(u);
        });
      }, 30000);
    }
  }
  paintPromos();
  document.addEventListener('vodka:catalog', paintPromos);

  /* Preguntas frecuentes */
  $('#home-faq').innerHTML = DATA.faq
    .map((f) => `<details><summary>${esc(f.q)}<span class="material-icons-round">expand_more</span></summary><div class="answer">${esc(f.a)}</div></details>`)
    .join('');

  /* Banner final según la sesión */
  function cta() {
    const u = V.auth.user();
    $('#cta-title').textContent = u ? `Tu saldo te espera, ${u.nick}` : 'Crea tu cuenta gratis y recarga en segundos';
    $('#cta-text').textContent = u
      ? 'Recarga saldo con Yape o Plin y compra tus diamantes, fragmentos, cajas y tarjetas cuando quieras.'
      : 'Guarda tu saldo, mira tu historial y compra más rápido cada vez. Solo necesitas tu ID de jugador.';
    $('#cta-actions').innerHTML = u
      ? `<a class="btn btn-ice btn-lg" href="recargar.html"><span class="material-icons-round">add_card</span>Recargar saldo</a><a class="btn btn-ghost btn-lg" href="diamantes.html">Comprar ahora</a>`
      : `<a class="btn btn-ice btn-lg" href="register.html"><span class="material-icons-round">person_add</span>Crear cuenta</a><a class="btn btn-ghost btn-lg" href="login.html">Ya tengo cuenta</a>`;
  }
  cta();
  document.addEventListener('vodka:auth', cta);

  ui.reveal();
})();
