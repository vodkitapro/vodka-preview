/* ==========================================================================
   VODKA STORE · shop.js
   Piezas de catálogo compartidas por la portada y las páginas de compra.
   ========================================================================== */
(function () {
  'use strict';
  const V = window.VODKA;
  const { esc, num, money } = V;

  const total = (p) => p.base + p.bonus;
  const pct = (p) => (p.old ? Math.round((1 - p.price / p.old) * 100) : 0);
  const tiers = (n) => (n >= 6000 ? 4 : n >= 2000 ? 3 : n >= 500 ? 2 : 1);

  /* 1 a 3 gemas según el tamaño del paquete; el más grande suma una corona */
  function gemsHTML(n) {
    const t = tiers(n);
    const crown = t === 4 ? '<svg class="gem" style="color:var(--crown);filter:drop-shadow(0 0 6px rgba(var(--glow),.8))" aria-hidden="true"><use href="#crown"/></svg>' : '';
    return crown + Array.from({ length: Math.min(t, 3) }, () => V.gem()).join('');
  }

  /* Tarjeta de paquete. Con `href` es un enlace (portada); sin él, un botón seleccionable.
     Los diamantes llevan cantidad + bono; las tarjetas y el pase (`p.name`) llevan nombre y una línea de apoyo. */
  function packHTML(p, o) {
    o = o || {};
    const card = !!p.name;
    const tot = card ? 0 : total(p);
    const d = pct(p);
    const tag = o.href ? 'a' : 'button';
    const attrs = o.href ? `href="${o.href}"` : `type="button" aria-pressed="false" data-id="${p.id}"`;
    /* Imagen del paquete (decorativa: el texto de la tarjeta ya lo nombra); sin imagen, gemas dibujadas */
    const art = p.art
      ? `<span class="pack-art"><img src="${esc(p.art)}" alt="" width="480" height="320" loading="lazy" decoding="async"></span>`
      : `<span class="pack-gems">${gemsHTML(tot)}</span>`;
    const head = card
      ? `<span class="pack-amt">${esc(p.name)}</span>
      <span class="pack-unit">${esc(p.tag)}</span>
      <span class="pack-bonus">${esc(p.sub)}</span>`
      : `<span class="pack-amt">${num(tot)}</span>
      <span class="pack-unit">Diamantes</span>
      <span class="pack-bonus">${num(p.base)} + ${num(p.bonus)} extra</span>`;
    /* promo vigente (la define el equipo en el panel → Promo del día) */
    const promo = p.promo ? `<span class="pack-promo"><span class="material-icons-round" aria-hidden="true">local_fire_department</span>${esc(p.promo.label || 'Promo')}</span>` : '';
    return `<${tag} class="pack${card ? ' is-card' : ''}${p.promo ? ' is-promo' : ''}" ${attrs}>
      ${d ? `<span class="pack-badge">-${d}%</span>` : ''}${promo}
      ${art}
      ${head}
      <span class="pack-price">${p.old ? `<s data-money="${p.old}">${money(p.old)}</s>` : ''}<b data-money="${p.price}">${money(p.price)}</b></span>
      ${o.cta ? `<span class="btn btn-primary btn-sm">${esc(o.cta)}</span>` : ''}
    </${tag}>`;
  }

  V.shop = { total, pct, tiers, gemsHTML, packHTML };
})();
