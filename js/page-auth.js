/* ==========================================================================
   VODKA STORE · page-auth.js
   Inicio de sesión y registro (con verificación por código).

   Hoy todo es de DEMOSTRACIÓN: no se guarda ninguna contraseña y el código de
   verificación es fijo. En la fase Supabase se reemplazan los dos puntos marcados
   "PRODUCCIÓN" (signInWithPassword / signUp + verifyOtp); el resto no cambia.
   ========================================================================== */
(function () {
  'use strict';
  const V = window.VODKA;
  const { $, $$, esc, ui, auth } = V;

  const page = document.body.dataset.page; // login | register
  const params = new URLSearchParams(location.search);
  const rawNext = params.get('next');
  const next = auth.safeNext(rawNext, 'perfil.html');

  /* Mensajes para cada motivo de error que devuelven las operaciones de auth (core.js / backend.js) */
  const MSG = {
    credentials: 'Correo o contraseña incorrectos.',
    unconfirmed: 'Falta confirmar tu correo. Revisa tu bandeja de entrada.',
    exists: 'Ese correo ya tiene una cuenta. Inicia sesión.',
    weak: 'Esa contraseña es muy débil. Mezcla letras, números o símbolos.',
    email: 'Ese correo no es válido.',
    rate: 'Demasiados intentos. Espera un momento y vuelve a intentarlo.',
    network: 'No pudimos conectar. Revisa tu internet e inténtalo de nuevo.',
    error: 'Algo salió mal. Inténtalo de nuevo en unos segundos.',
  };
  const msgOf = (reason) => MSG[reason] || MSG.error;

  /* Si ya hay sesión, no tiene sentido ver esta pantalla */
  if (auth.user()) {
    location.replace(next);
    return;
  }

  /* Los enlaces entre login y registro conservan a dónde volver */
  if (rawNext) {
    $$('[data-keep-next]').forEach((a) => (a.href = a.getAttribute('href').split('?')[0] + '?next=' + encodeURIComponent(rawNext)));
  }

  /* --------------------------------------------------------------- utilidades */
  const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  function setErr(input, msg) {
    const f = input.closest('.field');
    if (!f) return;
    f.classList.toggle('has-error', !!msg);
    const e = $('.field-error', f);
    if (e) e.textContent = msg || '';
  }
  function busy(btn, on, label) {
    if (on) {
      btn.dataset.label = btn.innerHTML;
      btn.innerHTML = `<span class="spinner"></span>${esc(label)}`;
    } else if (btn.dataset.label) {
      btn.innerHTML = btn.dataset.label;
    }
    btn.disabled = on;
  }
  /* Mientras no haya correo saliente, el cambio de contraseña se resuelve por WhatsApp */
  function helpByWhatsApp(email) {
    return ui.dialog({
      icon: 'support_agent',
      title: 'Te ayudamos por WhatsApp',
      sub: 'Por ahora el cambio de contraseña lo hace nuestro equipo. Escríbenos desde tu número registrado y verificamos tu cuenta.',
      actions: [
        { label: 'Cerrar', kind: 'ghost', value: false },
        V.hasWhatsApp()
          ? { label: 'Escribir por WhatsApp', kind: 'wa', icon: 'chat', href: V.waLink(`Hola ${V.config.brand.name} 👋 Olvidé mi contraseña.${email ? ' Mi correo es ' + email + '.' : ''}`), blank: true }
          : { label: 'Ir al centro de ayuda', kind: 'primary', icon: 'support_agent', href: 'soporte.html' },
      ],
    });
  }

  /* Mostrar / ocultar contraseña */
  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-pw]');
    if (!t) return;
    const i = $('#' + t.dataset.pw);
    const show = i.type === 'password';
    i.type = show ? 'text' : 'password';
    $('.material-icons-round', t).textContent = show ? 'visibility_off' : 'visibility';
    t.setAttribute('aria-label', show ? 'Ocultar contraseña' : 'Mostrar contraseña');
  });
  /* Al escribir se quita el error del campo */
  document.addEventListener('input', (e) => {
    if (e.target.matches('.field .input, .field .select')) setErr(e.target, '');
  });
  $('#google').addEventListener('click', () => ui.toast('El acceso con Google se activará al conectar la cuenta real de la tienda.', 'info'));

  /* ------------------------------------------------------------------- login */
  if (page === 'login') {
    $('#login-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = $('#email');
      const pass = $('#password');
      const btn = $('#submit');
      let first = null;
      if (!EMAIL.test(email.value.trim())) {
        setErr(email, 'Escribe un correo válido.');
        first = email;
      }
      if (pass.value.length < 6) {
        setErr(pass, 'Tu contraseña debe tener al menos 6 caracteres.');
        first = first || pass;
      }
      if (first) return first.focus();

      busy(btn, true, 'Entrando…');
      const r = await auth.signIn(email.value, pass.value);
      if (!r.ok) {
        busy(btn, false);
        if (r.reason === 'credentials' || r.reason === 'unconfirmed') {
          setErr(pass, msgOf(r.reason));
          return pass.focus();
        }
        return ui.toast(msgOf(r.reason), 'err');
      }
      ui.toast(`¡Hola, ${auth.user().nick}!`, 'ok');
      setTimeout(() => location.replace(next), 450);
    });

    $('#forgot').addEventListener('click', () => {
      let val = $('#email').value.trim();
      ui
        .dialog({
          icon: 'lock_reset',
          title: 'Recupera tu contraseña',
          sub: 'Escribe tu correo y te enviaremos un enlace para crear una nueva.',
          html: `<div class="field"><label for="fp-email">Correo electrónico</label><input class="input" id="fp-email" type="email" autocomplete="email" placeholder="tucorreo@ejemplo.com" value="${esc(val)}"></div>`,
          actions: [
            { label: 'Cancelar', kind: 'ghost', value: false },
            { label: 'Enviar enlace', kind: 'primary', icon: 'send', value: true },
          ],
          onOpen(w) {
            const i = $('#fp-email', w);
            i.addEventListener('input', () => (val = i.value.trim()));
            setTimeout(() => i.focus(), 150);
          },
        })
        .then(async (ok) => {
          if (!ok) return;
          if (!EMAIL.test(val)) return ui.toast('Escribe un correo válido para enviarte el enlace.', 'err');
          const r = await auth.resetPassword(val);
          if (r.ok) return ui.toast(r.demo ? 'Listo: si el correo existe, te enviamos un enlace (demo).' : 'Listo: si el correo existe, te enviamos un enlace.', 'ok');
          if (r.reason === 'no_email') return helpByWhatsApp(val);
          ui.toast(msgOf(r.reason), 'err');
        });
    });
  }

  /* ---------------------------------------------------------------- registro */
  if (page === 'register') {
    const COUNTRIES = V.data.countries;
    $('#cc').innerHTML = COUNTRIES.map(([c, f]) => `<option value="${c}">${f} ${c}</option>`).join('');

    /* Medidor de seguridad de la contraseña */
    const pw = $('#password');
    const LABELS = ['', 'Débil', 'Regular', 'Buena', 'Excelente'];
    const score = (p) => {
      if (!p) return 0;
      let s = 0;
      if (p.length >= 8) s++;
      if (/[a-z]/.test(p) && /[A-Z]/.test(p)) s++;
      if (/\d/.test(p)) s++;
      if (/[^A-Za-z0-9]/.test(p) || p.length >= 12) s++;
      return Math.max(1, s);
    };
    pw.addEventListener('input', () => {
      const s = score(pw.value);
      $('#strength').dataset.s = s;
      $('#strength-label').textContent = s ? 'Seguridad: ' + LABELS[s] : '';
    });

    let data = null;

    $('#reg-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const nick = $('#nick');
      const mail = $('#email');
      const phone = $('#phone');
      const p2 = $('#password2');
      const terms = $('#terms');
      const btn = $('#submit');
      let first = null;
      const bad = (el, msg) => {
        setErr(el, msg);
        first = first || el;
      };
      if (!/^[A-Za-z0-9_.-]{3,16}$/.test(nick.value.trim())) bad(nick, 'Usa de 3 a 16 caracteres: letras, números, _ . -');
      if (!EMAIL.test(mail.value.trim())) bad(mail, 'Escribe un correo válido.');
      const ph = phone.value.replace(/\D/g, '');
      if (ph.length < 6 || ph.length > 12) bad(phone, 'Escribe tu número de WhatsApp (solo dígitos).');
      if (pw.value.length < 8) bad(pw, 'Usa al menos 8 caracteres.');
      else if (score(pw.value) < 2) bad(pw, 'Hazla más segura: mezcla mayúsculas, números o símbolos.');
      if (p2.value !== pw.value) bad(p2, 'Las contraseñas no coinciden.');
      if (!terms.checked) {
        ui.toast('Acepta los términos para crear tu cuenta.', 'err');
        first = first || terms;
      }
      if (first) return first.focus();

      busy(btn, true, 'Creando tu cuenta…');
      data = { nick: nick.value.trim(), email: mail.value.trim().toLowerCase(), cc: $('#cc').value, phone: ph };
      const r = await auth.signUp(Object.assign({ password: pw.value }, data));
      busy(btn, false);
      if (!r.ok) {
        if (r.reason === 'exists' || r.reason === 'email') {
          setErr(mail, msgOf(r.reason));
          return mail.focus();
        }
        if (r.reason === 'weak') {
          setErr(pw, msgOf(r.reason));
          return pw.focus();
        }
        return ui.toast(msgOf(r.reason), 'err');
      }
      /* Con verificación de correo activa se pide el código; si no, la cuenta ya quedó iniciada */
      if (r.needsOtp) return showOtp();
      ui.toast(`¡Cuenta creada! Bienvenido, ${data.nick}`, 'ok');
      setTimeout(() => location.replace(next), 650);
    });

    /* ---- código de verificación ---- */
    const box = $('#otp');
    const cells = $$('input', box);
    const code = () => cells.map((c) => c.value).join('');
    const msg = $('#otp-msg');
    let timer = null;

    function countdown() {
      let n = 30;
      const b = $('#resend');
      b.disabled = true;
      b.textContent = `Reenviar en ${n} s`;
      clearInterval(timer);
      timer = setInterval(() => {
        n--;
        if (n <= 0) {
          clearInterval(timer);
          b.disabled = false;
          b.textContent = 'Reenviar código';
        } else b.textContent = `Reenviar en ${n} s`;
      }, 1000);
    }
    function showOtp() {
      $('#pane-form').hidden = true;
      $('#pane-otp').hidden = false;
      $('#otp-mail').textContent = data.email;
      cells.forEach((c) => (c.value = ''));
      msg.classList.remove('show');
      box.classList.remove('bad');
      window.scrollTo({ top: 0 });
      cells[0].focus();
      countdown();
    }
    $('#otp-back').addEventListener('click', () => {
      clearInterval(timer);
      $('#pane-otp').hidden = true;
      $('#pane-form').hidden = false;
    });
    $('#resend').addEventListener('click', async () => {
      const r = await auth.resendOtp(data.email);
      if (!r.ok) return ui.toast(msgOf(r.reason), 'err');
      ui.toast('Te enviamos un código nuevo.', 'ok');
      countdown();
    });

    cells.forEach((c, i) => {
      c.addEventListener('input', () => {
        c.value = c.value.replace(/\D/g, '').slice(-1);
        box.classList.remove('bad');
        msg.classList.remove('show');
        if (c.value && cells[i + 1]) cells[i + 1].focus();
        if (code().length === 6) $('#otp-form').requestSubmit();
      });
      c.addEventListener('keydown', (e) => {
        if (e.key === 'Backspace' && !c.value && cells[i - 1]) {
          cells[i - 1].value = '';
          cells[i - 1].focus();
        } else if (e.key === 'ArrowLeft' && cells[i - 1]) cells[i - 1].focus();
        else if (e.key === 'ArrowRight' && cells[i + 1]) cells[i + 1].focus();
      });
      c.addEventListener('paste', (e) => {
        const t = ((e.clipboardData && e.clipboardData.getData('text')) || '').replace(/\D/g, '').slice(0, 6);
        if (!t) return;
        e.preventDefault();
        t.split('').forEach((d, k) => (cells[k].value = d));
        cells[Math.min(t.length, 5)].focus();
        if (t.length === 6) $('#otp-form').requestSubmit();
      });
      c.addEventListener('focus', () => c.select());
    });

    $('#otp-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = $('#otp-btn');
      if (btn.disabled) return;
      if (code().length < 6) {
        msg.classList.add('show');
        $('span:last-child', msg).textContent = 'Escribe los 6 dígitos del código.';
        return;
      }
      busy(btn, true, 'Verificando…');
      const r = await auth.verifyOtp(data.email, code());
      if (!r.ok) {
        busy(btn, false);
        if (r.reason !== 'otp') return ui.toast(msgOf(r.reason), 'err');
        box.classList.remove('bad');
        void box.offsetWidth; // reinicia la animación
        box.classList.add('bad');
        $('span:last-child', msg).textContent = 'Ese código no es correcto o ya venció. Revísalo e inténtalo otra vez.';
        msg.classList.add('show');
        cells[5].focus();
        return;
      }
      ui.toast(`¡Cuenta creada! Bienvenido, ${data.nick}`, 'ok');
      setTimeout(() => location.replace(next), 650);
    });
  }
})();
