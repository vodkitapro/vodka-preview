/* ==========================================================================
   VODKA STORE · data.js
   Catálogo y contenido de EJEMPLO. Los precios son el respaldo del catálogo real
   (tabla catalog_items en Supabase, editable desde el panel del equipo). Las
   reseñas, las compras recientes, el ranking y los premios de abajo son datos de
   muestra para ver el diseño SIN Supabase; con Supabase la tienda usa los reales
   (reseñas aprobadas, pedidos entregados y premios del panel) y, de estos, solo
   los premios de ejemplo se ven mientras `demo: true` y el panel no tenga los suyos.
   ========================================================================== */
window.VODKA = window.VODKA || {};

VODKA.data = {
  /* Códigos de país para el WhatsApp (registro y perfil) */
  countries: [
    ['+51', '🇵🇪'], ['+52', '🇲🇽'], ['+57', '🇨🇴'], ['+56', '🇨🇱'], ['+54', '🇦🇷'],
    ['+593', '🇪🇨'], ['+591', '🇧🇴'], ['+58', '🇻🇪'], ['+598', '🇺🇾'], ['+595', '🇵🇾'],
    ['+507', '🇵🇦'], ['+1', '🇺🇸'], ['+34', '🇪🇸'],
  ],

  /* Categorías de la tienda */
  catalog: {
    diamonds: {
      key: 'diamonds',
      page: 'diamantes.html',
      title: 'Diamantes',
      icon: 'diamond',
      art: 'img/cat-diamantes.webp',
      tagline: 'Recarga por ID y recibe en minutos',
      unit: 'Diamantes',
      question: 'Elige tu paquete de diamantes',
      packsLabel: 'Paquetes de diamantes',
    },
    fragments: {
      key: 'fragments',
      page: 'fragmentos.html',
      title: 'Fragmentos',
      icon: 'auto_awesome',
      art: 'img/cat-fragmentos.webp',
      tagline: 'Mejora tus armas con fragmentos universales',
      unit: 'Fragmentos',
      question: '¿Cuántos fragmentos quieres?',
    },
    boxes: {
      key: 'boxes',
      page: 'cajas.html',
      title: 'Cajas',
      icon: 'inventory_2',
      art: 'img/cat-cajas.webp',
      tagline: 'Cajas evolutivas para llevar tus armas al máximo',
      unit: 'Cajas',
      question: '¿Cuántas cajas quieres?',
    },
    cards: {
      key: 'cards',
      page: 'tarjetas.html',
      title: 'Tarjetas y pase',
      icon: 'card_membership',
      art: 'img/cat-tarjetas.webp',
      tagline: 'Tarjeta semanal, tarjeta mensual y Pase Booyah',
      unit: 'Tarjetas',
      question: 'Elige tu tarjeta o pase',
      packsLabel: 'Tarjetas y pase',
    },
  },

  /* PRECIOS. Con Supabase conectado, los que valen son los de la tabla catalog_items (el equipo los cambia en
     admin.html → «Precios»; js/backend.js los aplica sobre estos objetos al abrir cada página y el servidor cobra
     SIEMPRE con la tabla). Los de aquí son el RESPALDO para la primera visita, la demostración y cuando no hay
     conexión, y salen de carzadcross.com (catálogo de Free Fire, rol «Cliente», 2026-12-08): mantenerlos
     parecidos a la tabla (supabase/08_precios_de_referencia.sql). `old` es el precio anterior que se ve tachado. */

  /* Paquetes de diamantes: base + bonus extra. Precios en soles (PEN).
     `art` es la imagen del paquete (img/<id>.webp, 480×320, fondo transparente). Los paquetes de
     4796 y 12320 son exactamente el doble de otros (2×2398 y 2×6160) y usan una pareja de esos mismos
     cofres (y su precio es el doble exacto: carzadcross.com ya no los lista); cuando haya arte propio para
     ellos, solo hay que cambiar el archivo. Sin `art` se dibujan gemas. */
  diamonds: [
    { id: 'd110', base: 100, bonus: 10, price: 2.8, old: 3.8, art: 'img/d110.webp' },
    { id: 'd341', base: 310, bonus: 31, price: 8.5, old: 12, art: 'img/d341.webp' },
    { id: 'd572', base: 520, bonus: 52, price: 13.5, old: 15, art: 'img/d572.webp' },
    { id: 'd1166', base: 1060, bonus: 106, price: 23.8, old: 28, art: 'img/d1166.webp' },
    { id: 'd2398', base: 2180, bonus: 218, price: 45.4, old: 48, art: 'img/d2398.webp' },
    { id: 'd4796', base: 4360, bonus: 436, price: 90.8, old: 96, art: 'img/d4796.webp' },
    { id: 'd6160', base: 5600, bonus: 560, price: 112.4, old: 120, art: 'img/d6160.webp' },
    { id: 'd12320', base: 11200, bonus: 1120, price: 224.8, old: 240, art: 'img/d12320.webp' },
  ],

  /* Fragmentos y cajas: cantidad libre. Precio por unidad en soles (PEN). Los límites (min, max, step) también
     los valida el servidor: si se cambian en la tabla, js/backend.js los aplica aquí. */
  fragments: { unit: 0.1, min: 10, max: 1000, step: 10, def: 100, chips: [50, 100, 200, 300, 500, 1000] },
  boxes: { unit: 0.55, min: 5, max: 500, step: 5, def: 10, chips: [10, 25, 50, 100, 200, 300, 500] },

  /* Tarjetas de membresía y pase: precio fijo por producto, sin bono. `art` = img/<id>.webp (480×320, fondo
     transparente); `tag` es la línea corta de la tarjeta, `sub` el texto de apoyo (textos genéricos: confirmar
     con el cliente qué incluye cada una). Precios de entrega manual de carzadcross.com; el `old` de las tarjetas se
     deduce de su «-25 %» y «-23 %». */
  cards: [
    { id: 'semanal', name: 'Tarjeta semanal', tag: 'VIP · 7 días', sub: 'Recompensas cada día', price: 6, old: 8, art: 'img/semanal.webp' },
    { id: 'mensual', name: 'Tarjeta mensual', tag: 'VIP · 30 días', sub: 'Recompensas cada día', price: 27, old: 35, art: 'img/mensual.webp' },
    { id: 'booyah', name: 'Pase Booyah', tag: 'Pase de temporada', sub: 'Recompensas premium', price: 4, old: 6, art: 'img/booyah.webp' },
  ],

  /* Compras recientes (ticker). Datos de ejemplo: solo se usan sin Supabase. */
  ticker: [
    { nick: 'Kenji_FF', item: '2398 Diamantes', id: '4024****' },
    { nick: 'ValeGamer', item: '572 Diamantes', id: '1994****' },
    { nick: 'DinoAzul', item: '200 Fragmentos', id: '9013****' },
    { nick: 'Shadow_Pro', item: '6160 Diamantes', id: '5806****' },
    { nick: 'LunaFF', item: '20 Cajas', id: '1098****' },
    { nick: 'Max_Ventas', item: '110 Diamantes', id: '4533****' },
    { nick: 'Axel77', item: '1166 Diamantes', id: '3304****' },
    { nick: 'KiraNinja', item: '100 Fragmentos', id: '7721****' },
    { nick: 'Rolo_YT', item: '341 Diamantes', id: '2085****' },
    { nick: 'Nico_Gamer', item: '50 Cajas', id: '6619****' },
    { nick: 'ZoeFF', item: 'Tarjeta mensual', id: '7742****' },
  ],

  /* Reseñas de ejemplo */
  reviews: [
    { nick: 'Kenji_FF', rating: 5, item: '1166 Diamantes', text: 'Entrega rápida, en menos de 5 minutos me llegaron los diamantes.', when: 'ayer' },
    { nick: 'ValeGamer', rating: 5, item: '572 Diamantes', text: 'Buen precio y atención excelente. Seguro vuelvo a comprar.', when: 'ayer' },
    { nick: 'DinoAzul', rating: 5, item: '200 Fragmentos', text: 'Pedí fragmentos por primera vez y todo salió perfecto.', when: 'hace 2 días' },
    { nick: 'Shadow_Pro', rating: 5, item: '6160 Diamantes', text: 'Súper confiable. Solo me pidieron mi ID, nada más.', when: 'hace 2 días' },
    { nick: 'LunaFF', rating: 4, item: '20 Cajas', text: 'Todo bien, llegó rápido. Ojalá agreguen más métodos de pago.', when: 'hace 3 días' },
    { nick: 'Rolo_YT', rating: 5, item: '341 Diamantes', text: 'Atención por WhatsApp muy amable y rápida.', when: 'hace 4 días' },
  ],
  /* Distribución de estrellas de ejemplo (para el resumen de reseñas) */
  ratingDist: { 5: 38, 4: 3, 3: 0, 2: 0, 1: 0 },

  /* Ranking mensual de ejemplo (diamantes comprados): solo se usa sin Supabase. */
  ranking: [
    { nick: 'ShadowDino', diamonds: 48210 },
    { nick: 'KiraNinja', diamonds: 39870 },
    { nick: 'Axel77', diamonds: 31450 },
    { nick: 'Kenji_FF', diamonds: 24980 },
    { nick: 'ValeGamer', diamonds: 19320 },
    { nick: 'Rolo_YT', diamonds: 15600 },
    { nick: 'LunaFF', diamonds: 12240 },
    { nick: 'Nico_Gamer', diamonds: 9870 },
    { nick: 'DinoAzul', diamonds: 7430 },
    { nick: 'Max_Ventas', diamonds: 5120 },
  ],
  /* Premios de ejemplo: solo se ven en la demostración mientras el panel no tenga los suyos (Ranking → Configurar). */
  prizes: [
    { place: 1, title: 'Campeón del mes', goal: 'Meta por definir', reward: 'Premio por definir', icon: 'emoji_events' },
    { place: 2, title: 'Subcampeón', goal: 'Meta por definir', reward: 'Premio por definir', icon: 'military_tech' },
    { place: 3, title: 'Tercer lugar', goal: 'Meta por definir', reward: 'Premio por definir', icon: 'workspace_premium' },
  ],

  /* Preguntas frecuentes (también alimentan al asistente del chat) */
  faq: [
    {
      q: '¿Cuánto demora mi recarga?',
      a: 'En cuanto validamos tu pago, tu pedido se entrega en minutos (normalmente menos de 5). Si hay mucha demanda puede tardar un poco más, pero te avisamos por WhatsApp.',
      keys: ['demora', 'tarda', 'tiempo', 'minutos', 'entrega', 'llega'],
    },
    {
      q: '¿Qué datos necesitan de mi cuenta?',
      a: 'Solo tu ID de jugador de Free Fire. Nunca te pedimos correo, contraseña ni acceso a tus redes: tu cuenta está segura.',
      keys: ['datos', 'id', 'cuenta', 'contraseña', 'password', 'seguro', 'correo'],
    },
    {
      q: '¿Cómo recargo saldo?',
      a: 'Entra a «Recargar saldo», elige el monto, paga por Yape o Plin y sube tu comprobante. Lo validamos y el saldo se acredita en tu cuenta para comprar cuando quieras.',
      keys: ['recargar', 'saldo', 'yape', 'plin', 'pagar', 'pago', 'comprobante', 'binance'],
    },
    {
      q: '¿Qué pasa si me equivoco de ID?',
      a: 'Verifica bien tu ID y tu nick antes de confirmar. Las entregas se hacen al ID indicado y no se pueden revertir; si te equivocaste, escríbenos de inmediato por WhatsApp.',
      keys: ['equivoco', 'equivoqué', 'error', 'incorrecto', 'otro id'],
    },
    {
      q: '¿Qué pasa si mi pedido no llega?',
      a: 'Escríbenos por WhatsApp con tu voucher y lo resolvemos. Cada compra queda registrada en tu historial con su código de confirmación.',
      keys: ['no llegó', 'no llego', 'reclamo', 'problema', 'garantía', 'garantia', 'voucher'],
    },
    {
      q: '¿Tienen horario de atención?',
      a: 'Atendemos todos los días de 8:00 a. m. a 11:00 p. m. (hora Perú). Fuera de ese horario tu mensaje queda registrado y lo respondemos apenas volvemos.',
      keys: ['horario', 'atienden', 'abierto', 'hora', 'soporte', 'whatsapp'],
    },
  ],
};
