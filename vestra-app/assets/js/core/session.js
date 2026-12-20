/* Vestra AI — sesión y permisos en el cliente.
 * IMPORTANTE: esto solo controla la experiencia de usuario (qué se muestra).
 * La seguridad real (quién puede leer/escribir qué organización) la imponen el backend
 * y las políticas RLS de PostgreSQL usando el JWT de Supabase Auth. El organization_id
 * nunca debe aceptarse desde el navegador como prueba de pertenencia.
 */
(function (V) {
  const KEY = 'vestra:session';

  const ROLES = {
    org_owner: { label: 'Propietario', panel: 'cliente' },
    org_admin: { label: 'Administrador', panel: 'cliente' },
    supervisor: { label: 'Supervisor de inbox', panel: 'cliente' },
    operator: { label: 'Operador', panel: 'cliente' },
    viewer: { label: 'Solo lectura', panel: 'cliente' },
    platform_admin: { label: 'Admin maestro', panel: 'admin' },
  };

  // Secciones visibles por rol (clave = data-page de cada pantalla)
  const PERMS = {
    org_owner: ['*'],
    org_admin: ['*'],
    supervisor: ['dashboard', 'agentes', 'agente', 'conversaciones', 'citas', 'contactos', 'conocimiento', 'estadisticas'],
    operator: ['dashboard', 'conversaciones', 'citas', 'contactos'],
    viewer: ['dashboard', 'conversaciones', 'citas', 'contactos', 'estadisticas'],
    platform_admin: ['*', 'admin:*'],
  };

  const Session = {
    ROLES,
    get() { try { return JSON.parse(localStorage.getItem(KEY)) || null; } catch (_) { return null; } },
    set(s) { localStorage.setItem(KEY, JSON.stringify(s)); V.emit('session:changed', s); return s; },
    clear() { localStorage.removeItem(KEY); },

    isPlatformAdmin() { const s = Session.get(); return !!s && s.role === 'platform_admin'; },

    /** Organización activa: la del usuario, o la que el admin maestro está inspeccionando. */
    orgId() {
      const s = Session.get();
      if (!s) return null;
      if (s.role === 'platform_admin') return s.impersonating ? s.impersonating.org_id : null;
      return s.org_id;
    },

    /** Rol efectivo dentro del panel del cliente (el admin maestro en modo soporte actúa como org_admin) */
    clientRole() {
      const s = Session.get();
      if (!s) return null;
      return s.role === 'platform_admin' ? 'org_admin' : s.role;
    },

    can(page, panel = 'cliente') {
      const s = Session.get();
      if (!s) return false;
      if (panel === 'admin') return s.role === 'platform_admin';
      const role = Session.clientRole();
      const list = PERMS[role] || [];
      return list.includes('*') || list.includes(page);
    },

    /** Acciones de escritura (crear/editar/borrar) en el panel del cliente */
    canWrite(area) {
      const role = Session.clientRole();
      if (role === 'viewer') return false;
      if (role === 'operator') return ['conversaciones', 'citas', 'contactos'].includes(area);
      if (role === 'supervisor') return !['facturacion', 'configuracion', 'canales', 'automatizaciones'].includes(area);
      return true;
    },
  };

  V.session = Session;
})(window.Vestra);
