/* ==========================================================================
   VODKA STORE · admin/boot.js
   Arranque del panel: antes de dibujar nada confirma con el servidor que la persona
   es del equipo (is_admin) y si es titular (is_owner). Sin eso, solo ve un aviso.
   Es una comodidad: quien decide de verdad es el servidor en cada función admin_*.
   ========================================================================== */
(function () {
  'use strict';
  const A = window.ADM;
  const V = A.V;
  const root = A.$('#adm');
  let opened = false;

  const gate = (icon, title, text, actions) => {
    root.innerHTML = A.gateHTML(icon, title, text, actions || '<a class="btn btn-primary" href="index.html">Volver al inicio</a>');
  };

  async function start() {
    if (opened) return;
    root.innerHTML = '<div class="adm-boot"><span class="spinner"></span><span>Verificando tu acceso…</span></div>';
    if (!V.live) {
      return gate('cloud_off', 'El panel necesita la tienda conectada', 'Este panel lee y aprueba movimientos reales. Conecta Supabase en js/config.js para usarlo.');
    }
    try {
      await V.boot;
    } catch (e) {}
    if (!V.auth.user()) {
      V.auth.require(); // lleva a iniciar sesión y vuelve aquí
      return;
    }
    const adm = await A.rpc('is_admin');
    if (!adm.ok) {
      return gate(
        'wifi_off',
        'No pudimos verificar tu acceso',
        A.err(adm.reason),
        `<button class="btn btn-primary" type="button" data-boot-retry>${A.ic('refresh')}Reintentar</button><a class="btn btn-ghost" href="index.html">Volver al inicio</a>`
      );
    }
    if (adm.data !== true) {
      if (V.team && V.team.refresh) V.team.refresh(true);
      return gate('lock', 'Acceso solo para el equipo', `Esta sección es para quienes atienden la tienda. Si eres parte del equipo de ${A.esc(A.brand)}, pide que agreguen tu cuenta.`);
    }
    const own = await A.rpc('is_owner'); // si falla, se abre como «Equipo»: el servidor igual decide
    const u = V.auth.user();
    opened = true;
    A.start({ nick: u.nick, uid: u.id, role: own.ok && own.data === true ? 'owner' : 'admin' });
    if (V.team && V.team.refresh) V.team.refresh(true);
  }

  root.addEventListener('click', (e) => {
    if (!opened && e.target.closest('[data-boot-retry]')) start();
  });
  start();
})();
