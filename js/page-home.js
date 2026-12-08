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

  /* Mini podio del ranking */
  const r = DATA.ranking;
  const pm = (x, place) =>
    `<div class="pm p${place}">
       ${place === 1 ? '<svg class="crown-ico" viewBox="0 0 32 22" aria-hidden="true"><use href="#crown"/></svg>' : ''}
       <span class="av">${esc(x.nick.charAt(0).toUpperCase())}</span>
       <b>${esc(x.nick)}</b>
       <div class="bar">${place}</div>
     </div>`;
  $('#podium-mini').innerHTML = pm(r[1], 2) + pm(r[0], 1) + pm(r[2], 3);

  /* Reseñas */
  const dist = DATA.ratingDist;
  const count = Object.values(dist).reduce((a, b) => a + b, 0);
  const avg = Object.entries(dist).reduce((a, [s, n]) => a + s * n, 0) / count;
  const stars = (n) =>
    `<span class="stars" aria-label="${n} de 5 estrellas">${[1, 2, 3, 4, 5].map((i) => `<span class="material-icons-round ${i <= n ? '' : 'off'}">star</span>`).join('')}</span>`;
  $('#rev-sum').innerHTML = `
    <div class="rev-score"><b>${avg.toLocaleString('es-PE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}</b><span>/ 5</span></div>
    ${stars(Math.round(avg))}
    <p class="tiny">${count} reseñas</p>
    <div class="dist">
      ${[5, 4, 3, 2, 1]
        .map(
          (s) => `<div class="dist-row"><span>${s} <span class="material-icons-round" style="font-size:13px;color:var(--accent)">star</span></span><span class="dist-bar"><i style="width:${Math.round((dist[s] / count) * 100)}%"></i></span><span>${Math.round((dist[s] / count) * 100)}%</span></div>`
        )
        .join('')}
    </div>`;
  $('#rev-track').innerHTML = DATA.reviews
    .map(
      (v) => `
      <article class="rev-card">
        <div class="rev-top">
          <span class="rev-av">${esc(v.nick.charAt(0).toUpperCase())}</span>
          <div><b>${esc(v.nick)}</b>${stars(v.rating)}</div>
          <span class="chip" style="margin-left:auto">${V.gem()}${esc(v.item)}</span>
        </div>
        <p>${esc(v.text)}</p>
        <div class="rev-foot"><span class="rev-ver"><span class="material-icons-round">verified</span>Compra verificada</span><span>${esc(v.when)}</span></div>
      </article>`
    )
    .join('');
  const track = $('#rev-track');
  $$('[data-rev]').forEach((b) =>
    b.addEventListener('click', () => track.scrollBy({ left: (b.dataset.rev === 'next' ? 1 : -1) * track.clientWidth * 0.8, behavior: 'smooth' }))
  );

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
