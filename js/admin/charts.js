/* ==========================================================================
   VODKA STORE · admin/charts.js
   Gráficas del panel hechas a mano con SVG (sin librerías):
     · line  → líneas/áreas por día con cursor, mensaje flotante, leyenda que apaga
               series y vista de tabla (para leer los números exactos)
     · hbars → barras horizontales con el valor escrito en cada una
     · spark → mini línea para las tarjetas de números
   Colores por orden fijo (css/panel.css): --c1 azul = ventas · --c2 naranja = costos ·
   --c3 aqua = lo que entra a favor (ganancia, recargas). Nunca solo por color: cada
   serie tiene nombre en la leyenda y en el mensaje flotante.
   ========================================================================== */
(function () {
  'use strict';
  const A = window.ADM;
  const { esc } = A;

  const compact = (n) => {
    const a = Math.abs(n);
    if (a >= 1e6) return (n / 1e6).toFixed(a % 1e6 ? 1 : 0).replace('.0', '') + ' M';
    if (a >= 1e4) return Math.round(n / 1e3) + ' k';
    if (a >= 1e3) return (n / 1e3).toFixed(1).replace('.0', '') + ' k';
    return String(Math.round(n * 100) / 100);
  };
  const nice = (max) => {
    if (!(max > 0)) return 4;
    const exp = Math.pow(10, Math.floor(Math.log10(max)));
    const f = max / exp;
    return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * exp;
  };

  /* ------------------------------------------------------------------ líneas */
  function line(host, o) {
    const st = { off: new Set(), idx: -1, table: false, w: 0 };
    const n = o.x.length;
    host.classList.add('ch');
    host.innerHTML = '<div class="ch-leg"></div><div class="ch-plot" tabindex="0"></div><div class="ch-tip" aria-hidden="true"></div>';
    const leg = A.$('.ch-leg', host);
    const plot = A.$('.ch-plot', host);
    const tip = A.$('.ch-tip', host);
    plot.style.touchAction = 'pan-y';
    plot.style.position = 'relative';
    const fmt = o.fmt || ((v) => String(v));
    const live = () => o.series.filter((s) => !st.off.has(s.id));

    function legend() {
      leg.innerHTML =
        o.series
          .map((s) => `<button type="button" data-s="${s.id}" class="${st.off.has(s.id) ? 'off' : ''}" aria-pressed="${!st.off.has(s.id)}" style="--c:var(--${s.cls})"><i></i>${esc(s.name)}</button>`)
          .join('') +
        '<span class="grow"></span>' +
        `<button type="button" class="link" data-t>${A.ic(st.table ? 'show_chart' : 'table_chart')}${st.table ? 'Ver gráfica' : 'Ver como tabla'}</button>`;
    }

    function table() {
      plot.innerHTML = `<div class="ch-tbl"><table><thead><tr><th>Día</th>${o.series.map((s) => `<th class="r">${esc(s.name)}</th>`).join('')}</tr></thead><tbody>${o.x
        .map((d, i) => `<tr><td>${esc(o.xfull ? o.xfull(d) : d)}</td>${o.series.map((s) => `<td class="r num">${fmt(s.data[i])}</td>`).join('')}</tr>`)
        .join('')}</tbody></table></div>`;
      tip.classList.remove('on');
    }

    function draw() {
      if (st.table) return table();
      const W = Math.max(280, Math.floor(plot.clientWidth || host.clientWidth || 600));
      st.w = W;
      const H = o.height || (W < 480 ? 220 : 280);
      const vis = live();
      if (!n || !o.series.length || o.series.every((s) => s.data.every((v) => !v))) {
        plot.innerHTML = `<div class="empty" style="padding:2rem 1rem">${A.ic('insights')}<b>${esc(o.emptyTitle || 'Sin datos todavía')}</b><span class="tiny">${esc(o.empty || 'Cuando haya movimientos en este período, se verán aquí.')}</span></div>`;
        return;
      }
      const maxV = Math.max(1, ...vis.flatMap((s) => s.data.map((v) => Number(v) || 0)));
      const top = nice(maxV);
      const ticks = [0, 1, 2, 3, 4].map((i) => (top / 4) * i);
      const lw = Math.max(...ticks.map((t) => compact(t).length)) * 6.6 + 14;
      const L = Math.round(lw);
      const R = 12;
      const T = 12;
      const B = 28;
      const iw = W - L - R;
      const ih = H - T - B;
      const X = (i) => L + (n === 1 ? iw / 2 : (i * iw) / (n - 1));
      const Y = (v) => T + ih - (Math.max(0, v) / top) * ih;
      const every = Math.max(1, Math.ceil(64 / (n === 1 ? 64 : iw / (n - 1))));
      let g = '';
      ticks.forEach((t) => {
        g += `<line class="${t === 0 ? 'ax' : 'gl'}" x1="${L}" x2="${W - R}" y1="${Y(t)}" y2="${Y(t)}"/><text x="${L - 8}" y="${Y(t) + 4}" text-anchor="end">${compact(t)}</text>`;
      });
      for (let i = 0; i < n; i += every) {
        if (i + every > n && i !== n - 1 && n - 1 - i < every * 0.6 && i !== 0) continue;
        g += `<text x="${X(i)}" y="${H - 8}" text-anchor="${i === 0 && n > 1 ? 'start' : 'middle'}">${esc(o.xlabel ? o.xlabel(o.x[i]) : o.x[i])}</text>`;
      }
      vis.forEach((s) => {
        const pts = s.data.map((v, i) => `${X(i).toFixed(1)},${Y(Number(v) || 0).toFixed(1)}`);
        if (n === 1) {
          g += `<circle class="dot" style="--c:var(--${s.cls})" cx="${X(0)}" cy="${Y(Number(s.data[0]) || 0)}" r="4.5"/>`;
          return;
        }
        if (s.area) g += `<path class="ar" style="--c:var(--${s.cls})" d="M${pts.join('L')}L${X(n - 1).toFixed(1)},${Y(0)}L${X(0).toFixed(1)},${Y(0)}Z"/>`;
        g += `<path class="ln" style="--c:var(--${s.cls})" d="M${pts.join('L')}"/>`;
      });
      g += '<g class="hov" style="display:none"></g>';
      g += `<rect class="hit" x="${L}" y="${T}" width="${iw}" height="${ih}"/>`;
      plot.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(o.label || 'Gráfica')}">${g}</svg>`;
      st.geo = { L, T, iw, ih, X, Y, W, H };
      if (st.idx >= 0) show(st.idx);
    }

    function show(i) {
      const gm = st.geo;
      if (!gm || st.table) return;
      i = Math.max(0, Math.min(n - 1, i));
      st.idx = i;
      const hov = A.$('.hov', plot);
      if (!hov) return;
      const vis = live();
      const x = gm.X(i);
      hov.style.display = '';
      hov.innerHTML =
        `<line class="cross" x1="${x}" x2="${x}" y1="${gm.T}" y2="${gm.T + gm.ih}"/>` +
        vis.map((s) => `<circle class="dot" style="--c:var(--${s.cls})" cx="${x}" cy="${gm.Y(Number(s.data[i]) || 0)}" r="4.5"/>`).join('');
      tip.innerHTML =
        `<b>${esc(o.xfull ? o.xfull(o.x[i]) : o.x[i])}</b>` +
        vis.map((s) => `<div><span style="--c:var(--${s.cls})"><i></i>${esc(s.name)}</span><strong>${fmt(s.data[i])}</strong></div>`).join('');
      tip.classList.add('on');
      const tw = tip.offsetWidth || 160;
      const px = plot.offsetLeft + x;
      let left = px + 14;
      if (left + tw > host.clientWidth) left = px - tw - 14;
      tip.style.left = Math.max(0, left) + 'px';
      tip.style.top = leg.offsetHeight + 16 + 'px';
    }
    function hide() {
      st.idx = -1;
      tip.classList.remove('on');
      const hov = A.$('.hov', plot);
      if (hov) hov.style.display = 'none';
    }

    plot.addEventListener('pointermove', (e) => {
      const gm = st.geo;
      if (!gm || st.table) return;
      const r = plot.getBoundingClientRect();
      const px = ((e.clientX - r.left) / r.width) * gm.W;
      show(n === 1 ? 0 : Math.round(((px - gm.L) / gm.iw) * (n - 1)));
    });
    plot.addEventListener('pointerleave', hide);
    plot.addEventListener('blur', hide);
    plot.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        show(st.idx < 0 ? 0 : st.idx + 1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        show(st.idx < 0 ? n - 1 : st.idx - 1);
      } else if (e.key === 'Escape') hide();
    });
    leg.addEventListener('click', (e) => {
      const t = e.target.closest('[data-t]');
      if (t) {
        st.table = !st.table;
        legend();
        draw();
        return;
      }
      const b = e.target.closest('[data-s]');
      if (!b) return;
      const id = b.dataset.s;
      if (st.off.has(id)) st.off.delete(id);
      else if (o.series.length - st.off.size > 1) st.off.add(id);
      legend();
      draw();
    });

    legend();
    draw();
    if (window.ResizeObserver) {
      const ro = new ResizeObserver(() => {
        if (!document.body.contains(host)) return ro.disconnect();
        const w = Math.floor(plot.clientWidth);
        if (!st.table && w && Math.abs(w - st.w) > 2) draw();
      });
      ro.observe(plot);
    }
    return { redraw: draw };
  }

  /* ---------------------------------------------------------- barras horizontales */
  /* rows: [{label, sub, value, tip}] → HTML. Cada barra lleva su valor escrito. */
  function hbars(rows, o) {
    o = o || {};
    const fmt = o.fmt || ((v) => A.pen(v));
    const max = Math.max(1, ...rows.map((r) => Number(r.value) || 0));
    if (!rows.length) return A.empty('bar_chart', o.emptyTitle || 'Sin datos todavía', o.empty || '');
    return `<div class="hb">${rows
      .map(
        (r) =>
          `<div class="hb-row" title="${esc(r.tip || '')}"><div class="hb-t"><span>${esc(r.label)}${r.sub ? `<small>${esc(r.sub)}</small>` : ''}</span><strong>${fmt(r.value)}</strong></div><div class="hb-b"><i style="width:${Math.max(1, ((Number(r.value) || 0) / max) * 100).toFixed(1)}%;--c:var(--${o.cls || 'c1'})"></i></div></div>`
      )
      .join('')}</div>`;
  }

  /* ------------------------------------------------------------------ mini línea */
  function spark(values, cls) {
    const v = (values || []).map((x) => Number(x) || 0);
    if (v.length < 2 || v.every((x) => x === 0)) return '';
    const max = Math.max(...v);
    const min = Math.min(...v);
    const span = max - min || 1;
    const pts = v.map((x, i) => `${((i / (v.length - 1)) * 84).toFixed(1)},${(26 - ((x - min) / span) * 22).toFixed(1)}`).join(' ');
    return `<svg class="spark" viewBox="0 0 84 30" aria-hidden="true" style="--c:var(--${cls || 'c1'})"><polyline points="${pts}" fill="none" stroke="var(--c)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  }

  A.charts = { line, hbars, spark, compact };
})();
