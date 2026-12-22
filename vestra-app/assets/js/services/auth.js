/* Vestra AI — autenticación con Supabase Auth (email + contraseña).
 * El rol y la organización se leen de la base de datos (organization_members / platform_admins)
 * en adapters/supabase.js, nunca del formulario. La empresa nueva la crea la función SQL
 * create_organization(), que decide plan, prueba gratis y rol en el servidor.
 */
(function (V) {
  const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const sb = () => V.supabaseAdapter.client();

  /** Traduce los errores de Supabase Auth a mensajes claros */
  function authError(e) {
    const m = (e && e.message) || '';
    if (/invalid login credentials/i.test(m)) return new V.ServiceError('Email o contraseña incorrectos.');
    if (/email not confirmed/i.test(m)) return new V.ServiceError('Confirma tu email: te enviamos un enlace al registrarte.');
    if (/already registered|already been registered/i.test(m)) return new V.ServiceError('Ya existe una cuenta con ese email. Inicia sesión.');
    if (/password should be at least/i.test(m)) return new V.ServiceError('La contraseña debe tener al menos 6 caracteres.');
    if (/rate limit|too many/i.test(m)) return new V.ServiceError('Demasiados intentos. Espera unos minutos y vuelve a probar.');
    if (/should be different/i.test(m)) return new V.ServiceError('La nueva contraseña debe ser distinta de la actual.');
    if (/weak|pwned|leaked|easy to guess/i.test(m)) return new V.ServiceError('Esa contraseña es demasiado fácil de adivinar. Usa una más larga, con letras y números.');
    if (/reauthenticat/i.test(m)) return new V.ServiceError('Por seguridad, cierra sesión, vuelve a entrar y repite el cambio.');
    return new V.ServiceError(m || 'No se pudo completar la operación.');
  }

  function validate(email, password) {
    if (!email || !emailRe.test(email)) throw new V.ServiceError('Introduce un email válido.');
    if (!password || password.length < 6) throw new V.ServiceError('La contraseña debe tener al menos 6 caracteres.');
  }

  V.services.auth = {
    /** Sesión actual. Devuelve null si no hay sesión válida. */
    async current() {
      return V.supabaseAdapter.boot();
    },

    async signIn({ email, password }) {
      validate(email, password);
      const { error } = await sb().auth.signInWithPassword({ email, password });
      if (error) throw authError(error);
      let s = await V.supabaseAdapter.reboot();
      // Primera entrada tras confirmar el email: se crea la empresa indicada al registrarse
      if (s && s.needs_org && s.pending_company) { await this.createOrganization({ name: s.pending_company }); s = await V.supabaseAdapter.reboot(); }
      return s;
    },

    /** Registro. Devuelve { session } si entra directo o { confirm: true } si debe confirmar el email. */
    async signUp({ name, company, email, password }) {
      if (!name || name.trim().length < 2) throw new V.ServiceError('Indica tu nombre.');
      if (!company || company.trim().length < 2) throw new V.ServiceError('Indica el nombre de tu empresa.');
      validate(email, password);
      const { data, error } = await sb().auth.signUp({
        email, password,
        options: { data: { full_name: name.trim(), company: company.trim() }, emailRedirectTo: V.url('index.html') },
      });
      if (error) throw authError(error);
      if (!data.session) return { confirm: true };
      await V.supabaseAdapter.reboot();
      await this.createOrganization({ name: company });
      return { session: await V.supabaseAdapter.reboot() };
    },

    /** Crea la empresa del usuario autenticado. Plan, prueba y rol de propietario los decide el servidor. */
    async createOrganization({ name, sector = null, domain = null }) {
      const { data, error } = await sb().rpc('create_organization', { p_name: String(name || '').trim(), p_sector: sector, p_domain: domain });
      if (error) throw new V.ServiceError(error.message);
      return data;
    },

    async signOut() {
      try { await sb().auth.signOut(); } catch (_) { /* sin red: se limpia igual */ }
      V.session.clear();
    },

    async requestPasswordReset(email) {
      if (!email || !emailRe.test(email)) throw new V.ServiceError('Introduce un email válido.');
      const { error } = await sb().auth.resetPasswordForEmail(email, { redirectTo: V.url('index.html?paso=nueva-clave') });
      if (error) throw authError(error);
      return { sent: true };
    },

    async updatePassword(password) {
      if (!password || password.length < 6) throw new V.ServiceError('La contraseña debe tener al menos 6 caracteres.');
      const { error } = await sb().auth.updateUser({ password });
      if (error) throw authError(error);
    },

    /** Mi cuenta: cambia el nombre visible y el cargo del usuario que ha iniciado sesión.
     *  RLS solo deja tocar el perfil propio, y solo esas columnas (migración 0015). */
    async updateProfile({ name, title = '' }) {
      const full = String(name || '').trim();
      if (full.length < 2) throw new V.ServiceError('Indica tu nombre.');
      if (full.length > 120) throw new V.ServiceError('El nombre es demasiado largo (máximo 120 caracteres).');
      const role = String(title || '').trim().slice(0, 80);
      const { data: { user } } = await sb().auth.getUser();
      if (!user) throw new V.ServiceError('Tu sesión ha caducado. Vuelve a iniciar sesión.');
      const { error } = await sb().from('profiles').update({ full_name: full, title: role }).eq('id', user.id);
      if (error) throw new V.ServiceError(/permission denied|42501/i.test(`${error.message} ${error.code}`) ? 'No tienes permiso para esta acción.' : error.message);
      try { await sb().auth.updateUser({ data: { full_name: full } }); } catch (_) { /* el perfil ya está guardado */ }
      const s = V.session.get();
      if (s) localStorage.setItem('vestra:session', JSON.stringify({ ...s, name: full, title: role || s.title }));
      return { name: full, title: role };
    },

    /** Mi cuenta: cambia la contraseña. Antes comprueba la actual, para que nadie con el ordenador
     *  desbloqueado pueda cambiarla sin conocerla. */
    async changePassword({ current, next, confirm }) {
      if (!current) throw new V.ServiceError('Escribe tu contraseña actual.');
      if (!next || next.length < 8) throw new V.ServiceError('La nueva contraseña debe tener al menos 8 caracteres.');
      if (next.length > 72) throw new V.ServiceError('La contraseña es demasiado larga (máximo 72 caracteres).');
      if (next !== confirm) throw new V.ServiceError('Las contraseñas nuevas no coinciden.');
      if (next === current) throw new V.ServiceError('La nueva contraseña debe ser distinta de la actual.');
      const { data: { user } } = await sb().auth.getUser();
      if (!user) throw new V.ServiceError('Tu sesión ha caducado. Vuelve a iniciar sesión.');
      const check = await sb().auth.signInWithPassword({ email: user.email, password: current });
      if (check.error) throw /invalid login credentials/i.test(check.error.message) ? new V.ServiceError('La contraseña actual no es correcta.') : authError(check.error);
      const { error } = await sb().auth.updateUser({ password: next });
      if (error) throw authError(error);
    },

    homeFor(session) {
      if (!session) return V.url('index.html');
      return session.role === 'platform_admin' ? V.url('admin/dashboard.html') : V.url('cliente/dashboard.html');
    },
  };
})(window.Vestra);
