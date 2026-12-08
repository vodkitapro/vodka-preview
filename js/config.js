/* ==========================================================================
   VODKA STORE · config.js
   Ajustes de la tienda. Cuando conectemos Supabase, la mayor parte de esto
   pasará a la base de datos; por ahora se edita aquí, en un solo lugar.
   ========================================================================== */
window.VODKA = window.VODKA || {};

VODKA.config = {
  brand: {
    name: 'Vodka',
    slogan: 'Free Fire Store',
    game: 'Free Fire',
  },

  /* true  = muestra la franja "vista previa" y las etiquetas "Ejemplo".
     false = para publicar con datos reales (precios, reseñas, ranking, etc.). */
  demo: true,

  /* Backend real (Supabase del cliente). Si `url` o `key` quedan vacíos, la tienda funciona en
     modo demostración (todo en este navegador). La clave "publishable" es pública por diseño:
     lo que protege los datos son las políticas RLS y las funciones del servidor (carpeta supabase/).
     NUNCA pongas aquí la clave secreta (sb_secret_…) ni la service_role. */
  supabase: {
    url: 'https://rjsujpjklbcuouhxlbny.supabase.co',
    key: 'sb_publishable_quusYD_rQsSJXmPhU0QToQ_Z32MXZVl',
    /* PENDIENTE: pasar a true cuando la tienda envíe correos (SMTP propio en Supabase). Con eso se
       activan la verificación del correo por código y la recuperación de contraseña. */
    emailReady: false,
  },

  /* PENDIENTE: WhatsApp real del negocio. Formato internacional, sin "+" ni espacios. */
  whatsapp: {
    number: '51900000000',
    display: '+51 900 000 000',
  },
  hours: 'Todos los días de 8:00 a. m. a 11:00 p. m. (hora Perú)',

  /* Moneda base de los precios del catálogo. Las demás son solo referenciales. */
  currencyDefault: 'PEN',
  /* true = consulta tasas reales (open.er-api.com) para mostrar precios en otras monedas. */
  fxLive: true,

  /* Cada S/ 1.00 recargado suma estos puntos (canje de premios: fase posterior). */
  pointsPerSol: 10,
  /* Tipo de cambio referencial USDT → soles para recargas por Binance Pay (demo). */
  usdtToPen: 3.7,

  /* Límites y montos rápidos de recarga de saldo (en soles). PENDIENTE: confirmar con el cliente. */
  topup: { min: 5, max: 1000, presets: [10, 20, 50, 100, 200] },

  /* PENDIENTE: datos de pago reales del cliente. */
  payments: [
    { id: 'yape', name: 'Yape', cur: 'PEN', holder: 'Titular por definir', number: '900 000 000', icon: 'smartphone' },
    { id: 'plin', name: 'Plin', cur: 'PEN', holder: 'Titular por definir', number: '900 000 000', icon: 'smartphone' },
    { id: 'binance', name: 'Binance Pay', cur: 'USDT', holder: 'Vodka', number: 'Pay ID 000000000', icon: 'currency_bitcoin' },
  ],

  /* Cupones de ejemplo (en producción se validan en el servidor). */
  coupons: {
    VODKA10: { pct: 10, label: '10% de descuento' },
  },
};
