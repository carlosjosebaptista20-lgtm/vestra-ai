/* Inicio de sesión, registro (prueba gratis), alta de empresa y recuperación de contraseña (Supabase Auth). */
(async function (V) {
  const U = V.utils; const $ = U.$;
  const Auth = V.services.auth;

  const next = U.qs('next');
  const step = U.qs('paso');
  const safeNext = next && /^(cliente|admin)\/[a-z]+\.html(\?[\w=&%.-]*)?$/.test(next) ? next : null;
  const go = (s) => { location.href = safeNext && (s.role === 'platform_admin') === safeNext.startsWith('admin/') ? V.url(safeNext) : Auth.homeFor(s); };

  document.querySelector('[data-version]').textContent = V.config.version;
  // Selector de idioma (español, inglés, ruso, turco)
  $('#lang-box').insertAdjacentHTML('beforeend', V.i18n.selectHTML('rounded border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface px-gutter-sm py-1 font-body text-body-sm text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:ring-1 focus:ring-light-primary'));
  V.i18n.bind($('#lang-box'));

  const form = $('#login-form'); const signup = $('#signup-form'); const company = $('#company-form');
  const newpass = $('#newpass-form'); const reset = $('#reset-form');
  const FORMS = { login: form, signup, company, newpass, reset };
  const TITLES = {
    login: ['Iniciar sesión', 'Accede a tu panel de agentes de IA.'],
    signup: ['Prueba Vestra gratis', 'Crea tu cuenta en un minuto, sin tarjeta. Dentro te espera un agente de ejemplo listo para probar.'],
    company: ['Tu empresa', 'Un último paso: indica el nombre de tu empresa para crear tu espacio.'],
    newpass: ['Nueva contraseña', 'Elige la contraseña con la que entrarás a partir de ahora.'],
    reset: ['Recuperar contraseña', 'Te enviaremos un enlace para crear una nueva contraseña.'],
  };
  function show(name) {
    Object.entries(FORMS).forEach(([k, el]) => { el.hidden = k !== name; });
    $('#form-title').textContent = TITLES[name][0];
    $('#form-sub').textContent = TITLES[name][1];
    const sw = $('#auth-switch');
    if (name === 'login') sw.innerHTML = '¿No tienes cuenta? <button type="button" data-show="signup" class="font-label text-label-sm text-light-primary dark:text-dark-primary hover:underline">Prueba gratis</button>';
    else if (name === 'signup') sw.innerHTML = '¿Ya tienes cuenta? <button type="button" data-show="login" class="font-label text-label-sm text-light-primary dark:text-dark-primary hover:underline">Iniciar sesión</button>';
    else sw.innerHTML = '';
    U.$$('[data-show]', sw).forEach((b) => b.addEventListener('click', () => show(b.dataset.show)));
    if (name === 'reset') { reset.email.value = form.email.value; $('#reset-msg').hidden = true; }
    const first = FORMS[name].querySelector('input:not([type=hidden])'); if (first && name !== 'login') first.focus();
  }
  const say = (el, text, ok) => { el.className = `font-body text-body-sm ${ok ? 'text-light-on-surface-muted dark:text-dark-on-surface-muted' : 'text-error'}`; el.textContent = text; el.hidden = false; };

  /* ---------- ¿Ya hay sesión? ---------- */
  let recovering = step === 'nueva-clave';
  V.supabaseAdapter.client().auth.onAuthStateChange((evt) => { if (evt === 'PASSWORD_RECOVERY') { recovering = true; show('newpass'); } });
  let current = null;
  try { current = await Auth.current(); } catch (e) { console.error(e); }
  if (recovering && current) { show('newpass'); }
  else if (current && current.needs_org) { if (current.pending_company) company.company.value = current.pending_company; show('company'); }
  else if (current) { go(current); return; }
  else show(step === 'registro' || step === 'prueba' ? 'signup' : 'login');

  $('#toggle-pw').addEventListener('click', () => {
    const showPw = form.password.type === 'password';
    form.password.type = showPw ? 'text' : 'password';
    $('#toggle-pw').setAttribute('aria-label', showPw ? 'Ocultar contraseña' : 'Mostrar contraseña');
    $('#toggle-pw').innerHTML = `<i data-lucide="${showPw ? 'eye-off' : 'eye'}" class="w-4 h-4 stroke-[1.75]"></i>`;
    V.ui.icons();
  });

  // Envía un formulario deshabilitando su botón mientras trabaja
  function handle(el, fn) {
    el.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = el.querySelector('[type=submit]'); btn.disabled = true;
      try { await fn(); } finally { btn.disabled = false; }
    });
  }

  /* ---------- Entrar ---------- */
  handle(form, async () => {
    const err = $('#login-error'); err.hidden = true;
    try {
      const s = await Auth.signIn({ email: form.email.value.trim(), password: form.password.value });
      form.password.value = '';
      if (s && s.needs_org) { show('company'); return; }
      go(s);
    } catch (ex) { err.textContent = ex.message; err.hidden = false; }
  });

  /* ---------- Registro ---------- */
  handle(signup, async () => {
    const msg = $('#signup-msg'); msg.hidden = true;
    try {
      const r = await Auth.signUp({ name: signup.name.value, company: signup.company.value, email: signup.email.value.trim(), password: signup.password.value });
      signup.password.value = '';
      if (r.confirm) { say(msg, `Te enviamos un email a ${signup.email.value.trim()}. Abre el enlace para confirmar tu cuenta y después inicia sesión: tu empresa se creará automáticamente.`, true); return; }
      go(r.session);
    } catch (ex) { say(msg, ex.message, false); }
  });

  /* ---------- Alta de empresa (cuenta sin empresa) ---------- */
  handle(company, async () => {
    const msg = $('#company-msg'); msg.hidden = true;
    try {
      await Auth.createOrganization({ name: company.company.value });
      go(await V.supabaseAdapter.reboot());
    } catch (ex) { say(msg, ex.message, false); }
  });

  /* ---------- Nueva contraseña (enlace de recuperación) ---------- */
  handle(newpass, async () => {
    const msg = $('#newpass-msg'); msg.hidden = true;
    try {
      await Auth.updatePassword(newpass.password.value);
      newpass.password.value = '';
      const s = await V.supabaseAdapter.reboot();
      if (s && s.needs_org) { show('company'); return; }
      go(s);
    } catch (ex) { say(msg, ex.message, false); }
  });

  /* ---------- Recuperación ---------- */
  $('#forgot-btn').addEventListener('click', () => show('reset'));
  $('#back-login').addEventListener('click', () => show('login'));
  handle(reset, async () => {
    const msg = $('#reset-msg');
    try {
      await Auth.requestPasswordReset(reset.email.value.trim());
      say(msg, 'Si existe una cuenta con ese email, recibirás un enlace para crear una nueva contraseña.', true);
    } catch (ex) { say(msg, ex.message, false); }
  });

  V.ui.icons();
})(window.Vestra);
