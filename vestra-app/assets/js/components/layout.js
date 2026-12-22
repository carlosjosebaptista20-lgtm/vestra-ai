/* Vestra AI — layout compartido: barra lateral, barra móvil, tema, notificaciones,
 * menú de usuario, modo soporte y protección de rutas. Una sola fuente para las 2 consolas.
 * Cada página declara en <body>: data-panel="cliente|admin" y data-page="<clave>".
 */
(function (V) {
  const U = V.utils; const esc = U.esc;
  const UI = () => V.ui;

  const NAV = {
    cliente: [
      { group: 'Operación', items: [
        { key: 'dashboard', label: 'Dashboard', icon: 'layout-dashboard', href: 'cliente/dashboard.html' },
        { key: 'agentes', label: 'Agentes de IA', icon: 'bot', href: 'cliente/agentes.html', also: ['agente'] },
        { key: 'conversaciones', label: 'Conversaciones', icon: 'message-circle', href: 'cliente/conversaciones.html', badge: 'conversations' },
        { key: 'citas', label: 'Agenda de citas', icon: 'calendar-days', href: 'cliente/citas.html' },
        { key: 'contactos', label: 'Contactos y Leads', icon: 'users', href: 'cliente/contactos.html' },
      ] },
      // Automatizaciones se quitó del menú (la página sigue existiendo, sin enlace)
      { group: 'Conocimiento y Canales', items: [
        { key: 'conocimiento', label: 'Base de conocimiento', icon: 'book-open', href: 'cliente/conocimiento.html' },
        { key: 'canales', label: 'Canales', icon: 'plug', href: 'cliente/canales.html' },
      ] },
      { group: 'Analítica y Cuenta', items: [
        { key: 'estadisticas', label: 'Estadísticas y Consumo', icon: 'bar-chart-3', href: 'cliente/estadisticas.html' },
        { key: 'facturacion', label: 'Plan y Suscripción', icon: 'credit-card', href: 'cliente/facturacion.html' },
        { key: 'configuracion', label: 'Configuración', icon: 'settings', href: 'cliente/configuracion.html' },
      ] },
    ],
    admin: [
      { group: 'Plataforma', items: [
        { key: 'dashboard', label: 'Dashboard general', icon: 'layout-dashboard', href: 'admin/dashboard.html' },
        { key: 'clientes', label: 'Clientes', icon: 'building-2', href: 'admin/clientes.html', badge: 'orgs', also: ['empresa'] },
        { key: 'agentes', label: 'Agentes', icon: 'bot', href: 'admin/agentes.html' },
        { key: 'canales', label: 'Canales e integraciones', icon: 'plug', href: 'admin/canales.html' },
      ] },
      { group: 'Negocio', items: [
        { key: 'planes', label: 'Planes', icon: 'layers', href: 'admin/planes.html' },
        { key: 'suscripciones', label: 'Suscripciones', icon: 'repeat', href: 'admin/suscripciones.html' },
        { key: 'pagos', label: 'Pagos', icon: 'receipt', href: 'admin/pagos.html', badge: 'payments' },
      ] },
      { group: 'Economía IA', items: [
        { key: 'consumo', label: 'Consumo de IA', icon: 'cpu', href: 'admin/consumo.html' },
        { key: 'costos', label: 'Costos y márgenes', icon: 'trending-up', href: 'admin/costos.html' },
      ] },
      { group: 'Operaciones', items: [
        { key: 'modo-soporte', label: 'Modo soporte', icon: 'eye', action: 'support' },
        { key: 'soporte', label: 'Soporte y tickets', icon: 'life-buoy', href: 'admin/soporte.html', badge: 'tickets', badgeTone: 'warning' },
        { key: 'equipo', label: 'Equipo administrativo', icon: 'shield-check', href: 'admin/equipo.html' },
        { key: 'auditoria', label: 'Auditoría', icon: 'lock', href: 'admin/auditoria.html' },
        { key: 'configuracion', label: 'Configuración global', icon: 'settings', href: 'admin/configuracion.html' },
      ] },
    ],
  };

  const linkBase = 'flex items-center gap-gutter-md px-gutter-md py-gutter-sm rounded transition-colors duration-state-change';
  const linkOn = 'bg-light-primary-container dark:bg-dark-primary-container text-light-primary dark:text-dark-on-primary-container';
  const linkOff = 'text-light-on-surface-muted dark:text-dark-on-surface-muted hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-subtle dark:hover:bg-dark-surface-subtle';

  function navHTML(panel, page) {
    return NAV[panel].map((g) => {
      const items = g.items.filter((it) => V.session.can(it.key, panel));
      if (!items.length) return '';
      return `<div class="flex flex-col gap-gutter-xs">
        <span class="px-gutter-md font-label text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted">${esc(g.group)}</span>
        ${items.map((it) => {
          const on = it.key === page || (it.also || []).includes(page);
          if (it.action) {
            return `<button type="button" data-nav-action="${esc(it.action)}" class="${linkBase} w-full text-left ${linkOff}">
              <span class="flex items-center gap-gutter-md min-w-0"><i data-lucide="${it.icon}" class="w-4 h-4 stroke-[1.75] shrink-0" aria-hidden="true"></i><span class="font-label text-label-lg truncate">${esc(it.label)}</span></span></button>`;
          }
          return `<a href="${V.url(it.href)}" ${on ? 'aria-current="page"' : ''} class="${linkBase} justify-between ${on ? linkOn : linkOff}">
            <span class="flex items-center gap-gutter-md min-w-0"><i data-lucide="${it.icon}" class="w-4 h-4 stroke-[1.75] shrink-0" aria-hidden="true"></i><span class="font-label text-label-lg truncate">${esc(it.label)}</span></span>
            ${it.badge ? `<span data-nav-badge="${it.badge}" hidden class="font-mono text-mono-sm px-1.5 py-0.5 rounded-full ${it.badgeTone === 'warning' ? 'bg-warning-soft text-light-on-surface' : 'bg-light-surface-subtle dark:bg-dark-surface-subtle text-light-on-surface dark:text-dark-on-surface'} tabular-nums"></span>` : ''}
          </a>`;
        }).join('')}</div>`;
    }).join('');
  }

  function shellHTML(panel, page, s, org) {
    const isAdmin = panel === 'admin';
    const brandIcon = isAdmin ? 'shield-check' : 'sparkles';
    const brandBg = isAdmin ? 'bg-azul-noche dark:bg-dark-primary' : 'bg-light-primary dark:bg-dark-primary';
    const bell = (id) => `<button id="${id}" type="button" data-notif-toggle aria-label="Notificaciones" class="relative inline-flex items-center justify-center w-9 h-9 rounded border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface text-light-on-surface-muted dark:text-dark-on-surface-muted hover:text-light-on-surface dark:hover:text-dark-on-surface transition-colors duration-state-change">
        <i data-lucide="bell" class="w-4 h-4 stroke-[1.75]"></i><span data-notif-dot hidden class="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-light-primary dark:bg-dark-primary text-white font-mono text-[10px] leading-[18px] text-center"></span></button>`;
    const workspace = isAdmin
      ? `<div class="w-full flex items-center justify-between gap-gutter-sm px-gutter-md py-gutter-sm rounded bg-light-surface-secondary dark:bg-dark-surface-subtle border border-light-outline dark:border-dark-outline">
          <div class="flex flex-col min-w-0"><span class="font-label text-label-sm text-light-on-surface dark:text-dark-on-surface truncate">Consola Maestra</span><span class="font-body text-body-sm text-light-on-surface-muted dark:text-dark-on-surface-muted truncate">Entorno global · Datos reales</span></div>
          <span class="w-2 h-2 rounded-full bg-verde-estado shrink-0" title="Conectado a la base de datos (Supabase)" aria-hidden="true"></span></div>`
      : `<button type="button" id="workspace-btn" class="w-full flex items-center justify-between gap-gutter-sm px-gutter-md py-gutter-sm rounded bg-light-surface-secondary dark:bg-dark-surface-subtle border border-light-outline dark:border-dark-outline hover:border-light-outline-strong dark:hover:border-dark-outline-strong transition-colors duration-state-change text-left">
          <div class="flex flex-col min-w-0"><span class="font-label text-label-sm text-light-on-surface dark:text-dark-on-surface truncate" data-org-name>${esc(org ? org.name : '')}</span><span class="font-body text-body-sm text-light-on-surface-muted dark:text-dark-on-surface-muted truncate" data-org-plan>${esc(org ? `Plan ${org.metrics.plan.name}` : '')}</span></div>
          <i data-lucide="chevrons-up-down" class="w-4 h-4 text-light-on-surface-muted dark:text-dark-on-surface-muted shrink-0 stroke-[1.75]" aria-hidden="true"></i></button>`;
    return `
    <header id="mobile-topbar" class="lg:hidden flex items-center justify-between px-gutter-base py-gutter-md bg-light-surface dark:bg-dark-surface border-b border-light-outline dark:border-dark-outline sticky top-0 z-30">
      <a href="${V.url(isAdmin ? 'admin/dashboard.html' : 'cliente/dashboard.html')}" class="flex items-center gap-gutter-sm">
        <div class="w-8 h-8 rounded ${brandBg} flex items-center justify-center text-light-on-primary dark:text-dark-on-primary"><i data-lucide="${brandIcon}" class="w-4 h-4 stroke-[1.75]" aria-hidden="true"></i></div>
        <span class="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">${isAdmin ? 'Vestra Admin' : 'Vestra AI'}</span>
      </a>
      <div class="flex items-center gap-gutter-sm">${bell('notif-btn-mobile')}
        <button id="mobile-menu-btn" type="button" aria-label="Abrir menú" aria-controls="app-sidebar" aria-expanded="false" class="inline-flex items-center justify-center w-9 h-9 rounded border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface"><i data-lucide="menu" class="w-4 h-4 stroke-[1.75]"></i></button>
      </div>
    </header>
    <div id="sidebar-backdrop" hidden class="v-backdrop lg:hidden fixed inset-0 z-40 bg-azul-noche/40"></div>
    <aside id="app-sidebar" class="hidden lg:flex flex-col w-sidebar shrink-0 h-screen lg:sticky top-0 overflow-y-auto v-scroll bg-light-surface dark:bg-dark-surface border-r border-light-outline dark:border-dark-outline justify-between">
      <div class="flex flex-col">
        <div class="px-gutter-lg py-gutter-lg border-b border-light-outline dark:border-dark-outline flex items-center justify-between gap-gutter-sm">
          <div class="flex items-center gap-gutter-sm min-w-0">
            <div class="w-8 h-8 rounded ${brandBg} flex items-center justify-center text-light-on-primary dark:text-dark-on-primary shrink-0"><i data-lucide="${brandIcon}" class="w-4 h-4 stroke-[1.75]" aria-hidden="true"></i></div>
            <div class="flex flex-col min-w-0"><span class="font-headline text-title-sm text-light-on-surface dark:text-dark-on-surface leading-tight">Vestra AI</span>
              <span class="font-mono text-mono-sm whitespace-nowrap ${isAdmin ? 'text-light-primary dark:text-dark-primary' : 'text-light-on-surface-muted dark:text-dark-on-surface-muted'}">v${esc(V.config.version)} · ${isAdmin ? 'Master Admin' : 'Client'}</span></div>
          </div>
          <button type="button" id="sidebar-close" aria-label="Cerrar menú" class="lg:hidden inline-flex items-center justify-center w-8 h-8 rounded text-light-on-surface-muted"><i data-lucide="x" class="w-4 h-4 stroke-[1.75]"></i></button>
        </div>
        <div class="px-gutter-base pt-gutter-base pb-gutter-sm">${workspace}</div>
        <nav aria-label="${isAdmin ? 'Navegación maestra' : 'Navegación principal'}" class="px-gutter-base py-gutter-sm flex flex-col gap-gutter-lg">${navHTML(panel, page)}</nav>
      </div>
      <div class="p-gutter-base border-t border-light-outline dark:border-dark-outline flex items-center justify-between gap-gutter-sm">
        <button type="button" id="user-menu-btn" class="flex items-center gap-gutter-md min-w-0 text-left rounded hover:bg-light-surface-subtle dark:hover:bg-dark-surface-subtle p-1 -m-1 transition-colors duration-state-change" aria-haspopup="menu">
          ${UI().avatar(s.name, { dark: isAdmin })}
          <div class="flex flex-col min-w-0"><span class="font-label text-label-sm text-light-on-surface dark:text-dark-on-surface truncate">${esc(s.name)}</span><span class="font-body text-body-sm text-light-on-surface-muted dark:text-dark-on-surface-muted truncate">${esc(s.title || V.session.ROLES[s.role].label)}</span></div>
        </button>
        <div class="flex items-center gap-gutter-xs shrink-0"><div class="hidden lg:block">${bell('notif-btn').replace('w-9 h-9', 'w-8 h-8')}</div>
        <button id="theme-toggle" type="button" aria-label="Cambiar modo claro u oscuro" class="inline-flex items-center justify-center w-8 h-8 rounded border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface text-light-on-surface-muted dark:text-dark-on-surface-muted hover:text-light-on-surface dark:hover:text-dark-on-surface transition-colors duration-state-change shrink-0">
          <i data-lucide="${document.documentElement.classList.contains('dark') ? 'sun' : 'moon'}" class="w-4 h-4 stroke-[1.75]"></i></button></div>
      </div>
    </aside>`;
  }

  /* ---------------- Popovers ---------------- */
  let openPopover = null;
  function closePopover() { if (openPopover) { openPopover.remove(); openPopover = null; } }
  function popover(anchor, html, { width = 320, align = 'left' } = {}) {
    closePopover();
    const el = document.createElement('div');
    el.className = 'v-popover fixed z-[55] bg-light-surface dark:bg-dark-surface border border-light-outline dark:border-dark-outline rounded-md shadow-[0_8px_24px_rgba(17,24,39,0.08)] overflow-hidden';
    el.style.width = `${Math.min(width, window.innerWidth - 16)}px`;
    el.innerHTML = html;
    document.body.appendChild(el);
    const r = anchor.getBoundingClientRect();
    let left = align === 'right' ? r.right - el.offsetWidth : r.left;
    left = Math.max(8, Math.min(left, window.innerWidth - el.offsetWidth - 8));
    let top = r.bottom + 6;
    if (top + el.offsetHeight > window.innerHeight - 8) top = Math.max(8, r.top - el.offsetHeight - 6);
    el.style.left = `${left}px`; el.style.top = `${top}px`;
    openPopover = el;
    UI().icons();
    setTimeout(() => {
      const away = (e) => { if (!el.contains(e.target) && !anchor.contains(e.target)) { closePopover(); document.removeEventListener('mousedown', away); } };
      document.addEventListener('mousedown', away);
    });
    return el;
  }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closePopover(); });
  window.addEventListener('resize', closePopover);

  async function showNotifications(anchor) {
    const list = await V.services.notifications.list();
    const toneDot = { warning: 'bg-warning', error: 'bg-error', success: 'bg-verde-estado', primary: 'bg-light-primary', neutral: 'bg-light-outline-strong' };
    const el = popover(anchor, `
      <div class="px-gutter-base py-gutter-md border-b border-light-outline dark:border-dark-outline flex items-center justify-between">
        <span class="font-title text-title-sm text-light-on-surface dark:text-dark-on-surface">Notificaciones</span>
        <button type="button" data-mark-all class="${UI().C.btnLink}" ${list.some((n) => !n.read) ? '' : 'disabled'}>Marcar todo como leído</button>
      </div>
      <div class="max-h-[60vh] overflow-y-auto v-scroll divide-y divide-light-outline dark:divide-dark-outline">
        ${list.length ? list.map((n) => `<button type="button" data-notif="${esc(n.id)}" class="w-full text-left px-gutter-base py-gutter-md flex gap-gutter-md hover:bg-light-surface-secondary dark:hover:bg-dark-surface-subtle transition-colors duration-state-change ${n.read ? 'opacity-70' : ''}">
          <span class="mt-1.5 w-2 h-2 rounded-full shrink-0 ${n.read ? 'bg-transparent' : toneDot[n.tone] || toneDot.neutral}"></span>
          <span class="flex flex-col min-w-0 gap-0.5"><span class="font-label text-label-sm text-light-on-surface dark:text-dark-on-surface">${esc(n.title)}</span>
          <span class="font-body text-body-sm text-light-on-surface-muted dark:text-dark-on-surface-muted">${esc(n.body)}</span>
          <span class="font-mono text-mono-sm text-light-on-surface-muted dark:text-dark-on-surface-muted">${esc(U.fmt.ago(n.created_at))}</span></span></button>`).join('') : UI().emptyState({ icon: 'bell-off', title: 'Sin notificaciones' })}
      </div>`, { width: 360, align: 'right' });
    el.querySelector('[data-mark-all]').addEventListener('click', async () => { await V.services.notifications.markAllRead(); closePopover(); refreshBadges(); UI().toast('Notificaciones marcadas como leídas.'); });
    U.$$('[data-notif]', el).forEach((b) => b.addEventListener('click', async () => {
      const n = list.find((x) => String(x.id) === b.dataset.notif);
      if (!n) return;
      await V.services.notifications.markRead(n.id);
      closePopover(); refreshBadges();
      if (n.href) location.href = V.url(n.href);
    }));
  }

  function showUserMenu(anchor, panel) {
    const s = V.session.get();
    const item = (attr, icon, label, extra = '') => `<button type="button" ${attr} class="w-full flex items-center gap-gutter-md px-gutter-base py-gutter-sm text-left font-body text-body-md ${extra || 'text-light-on-surface dark:text-dark-on-surface'} hover:bg-light-surface-secondary dark:hover:bg-dark-surface-subtle transition-colors duration-state-change" role="menuitem"><i data-lucide="${icon}" class="w-4 h-4 stroke-[1.75] shrink-0"></i>${esc(label)}</button>`;
    const el = popover(anchor, `
      <div class="px-gutter-base py-gutter-md border-b border-light-outline dark:border-dark-outline"><p class="font-label text-label-sm text-light-on-surface dark:text-dark-on-surface truncate">${esc(s.name)}</p><p class="font-mono text-mono-sm text-light-on-surface-muted dark:text-dark-on-surface-muted truncate">${esc(s.email)}</p>
      <p class="mt-1">${UI().badge(V.session.ROLES[s.role].label, 'primary')}</p></div>
      <div class="py-1" role="menu">
        ${item('data-profile', 'user-round', 'Mi perfil')}
        ${item('data-password', 'key-round', 'Cambiar contraseña')}
        ${panel === 'cliente' && V.session.can('configuracion') ? item('data-go="cliente/configuracion.html"', 'settings', 'Configuración de la cuenta') : ''}
        ${panel === 'admin' ? item('data-go="admin/configuracion.html"', 'settings', 'Configuración global') : ''}
        <label class="w-full flex items-center gap-gutter-md px-gutter-base py-gutter-sm font-body text-body-md text-light-on-surface dark:text-dark-on-surface"><i data-lucide="languages" class="w-4 h-4 stroke-[1.75] shrink-0"></i><span class="sr-only">Idioma</span>
          ${V.i18n ? V.i18n.selectHTML('flex-1 min-w-0 rounded border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface px-gutter-sm py-1 font-body text-body-sm text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:ring-1 focus:ring-light-primary') : ''}</label>
        ${item('data-logout', 'log-out', 'Cerrar sesión', 'text-error')}
      </div>`, { width: 260 });
    if (V.i18n) V.i18n.bind(el);
    U.$$('[data-go]', el).forEach((b) => b.addEventListener('click', () => { location.href = V.url(b.dataset.go); }));
    el.querySelector('[data-profile]').addEventListener('click', () => { closePopover(); editProfile(); });
    el.querySelector('[data-password]').addEventListener('click', () => { closePopover(); changePassword(); });
    el.querySelector('[data-logout]').addEventListener('click', async () => { await V.services.auth.signOut(); location.href = V.url('index.html'); });
  }

  /* ---------------- Mi cuenta (cualquier usuario, en las 2 consolas) ---------------- */
  async function editProfile() {
    const s = V.session.get();
    const r = await UI().modal({
      title: 'Mi perfil', size: 'sm',
      description: 'Tu nombre es el que ven tu equipo y el administrador de Vestra.',
      fields: [
        { name: 'name', label: 'Nombre completo', value: s.name, required: true, autocomplete: 'name' },
        { name: 'title', label: 'Cargo (opcional)', value: s.title && s.title !== V.session.ROLES[s.role].label && s.title !== 'Admin maestro' ? s.title : '', placeholder: 'Ej.: Gerente, Recepción…' },
        { name: 'email', label: 'Email de acceso', value: s.email, disabled: true, hint: 'Es tu usuario para iniciar sesión.' },
      ],
      submitLabel: 'Guardar cambios',
      onSubmit: (v) => V.services.auth.updateProfile({ name: v.name, title: v.title }),
    });
    if (!r) return;
    const btn = U.$('#user-menu-btn');
    if (btn) {
      const now = V.session.get();
      const spans = btn.querySelectorAll('span');
      if (spans[0]) spans[0].textContent = now.name;
      if (spans[1]) spans[1].textContent = now.title || V.session.ROLES[now.role].label;
    }
    UI().toast('Perfil actualizado.');
  }

  async function changePassword() {
    const r = await UI().modal({
      title: 'Cambiar contraseña', size: 'sm',
      description: 'Por seguridad te pedimos tu contraseña actual. Usa al menos 8 caracteres y no la repitas en otras webs.',
      fields: [
        { name: 'current', label: 'Contraseña actual', type: 'password', required: true, autocomplete: 'current-password' },
        { name: 'next', label: 'Nueva contraseña', type: 'password', required: true, autocomplete: 'new-password' },
        { name: 'confirm', label: 'Repite la nueva contraseña', type: 'password', required: true, autocomplete: 'new-password' },
      ],
      submitLabel: 'Cambiar contraseña',
      onSubmit: async (v) => { await V.services.auth.changePassword(v); return true; },
    });
    if (r) UI().toast('Contraseña cambiada. Úsala la próxima vez que inicies sesión.');
  }

  async function showWorkspaceMenu(anchor) {
    const s = V.session.get();
    const org = await V.services.organization.current();
    const el = popover(anchor, `
      <div class="p-gutter-base flex flex-col gap-gutter-sm">
        <span class="font-label text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted">Espacio de trabajo</span>
        <span class="font-title text-title-sm text-light-on-surface dark:text-dark-on-surface">${esc(org.name)}</span>
        <span class="font-mono text-mono-sm text-light-on-surface-muted dark:text-dark-on-surface-muted">${esc(org.id)} · Plan ${esc(org.metrics.plan.name)}</span>
        ${UI().progress('Mensajes del ciclo', org.metrics.messages, org.message_limit)}
      </div>
      <div class="border-t border-light-outline dark:border-dark-outline py-1">
        ${V.session.can('facturacion') ? `<a href="${V.url('cliente/facturacion.html')}" class="flex items-center gap-gutter-md px-gutter-base py-gutter-sm font-body text-body-md text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-secondary dark:hover:bg-dark-surface-subtle"><i data-lucide="credit-card" class="w-4 h-4 stroke-[1.75]"></i>Plan y suscripción</a>` : ''}
        ${s.role === 'platform_admin' ? `<button type="button" data-exit class="w-full flex items-center gap-gutter-md px-gutter-base py-gutter-sm text-left font-body text-body-md text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-secondary dark:hover:bg-dark-surface-subtle"><i data-lucide="log-out" class="w-4 h-4 stroke-[1.75]"></i>Volver al panel maestro</button>` : ''}
      </div>`, { width: 300 });
    const exit = el.querySelector('[data-exit]');
    if (exit) exit.addEventListener('click', exitSupport);
  }

  async function exitSupport() {
    const id = V.session.orgId();
    await V.services.admin.stopImpersonation();
    location.href = V.url(id ? `admin/empresa.html?id=${encodeURIComponent(id)}` : 'admin/dashboard.html');
  }

  /* ---------------- Badges de navegación ---------------- */
  async function refreshBadges() {
    const set = (key, n) => U.$$(`[data-nav-badge="${key}"]`).forEach((el) => { el.textContent = n; el.hidden = !n; });
    try {
      const unread = await V.services.notifications.unreadCount();
      U.$$('[data-notif-dot]').forEach((d) => { d.textContent = unread > 9 ? '9+' : unread; d.hidden = !unread; });
      if (document.body.dataset.panel === 'admin') {
        set('orgs', (await V.services.admin.organizations()).length);
        set('tickets', (await V.services.admin.tickets()).filter((t) => t.status !== 'resolved').length);
        set('payments', (await V.services.admin.payments()).filter((p) => p.status !== 'paid' && p.status !== 'refunded').length);
      } else if (V.session.can('conversaciones')) {
        set('conversations', (await V.services.conversations.list()).filter((c) => c.status === 'handoff' || c.unread).length);
      }
    } catch (e) { console.warn(e); }
  }

  /* ---------------- Tema ---------------- */
  function setTheme(dark) {
    document.documentElement.classList.toggle('dark', dark);
    localStorage.setItem('vestra:theme', dark ? 'dark' : 'light');
    U.$$('#theme-toggle').forEach((b) => { b.innerHTML = `<i data-lucide="${dark ? 'sun' : 'moon'}" class="w-4 h-4 stroke-[1.75]"></i>`; });
    UI().icons();
    V.emit('theme:changed', dark);
  }

  /* ---------------- Menú móvil ---------------- */
  function setDrawer(open) {
    const sb = U.$('#app-sidebar'); const bd = U.$('#sidebar-backdrop'); const btn = U.$('#mobile-menu-btn');
    if (!sb) return;
    sb.classList.toggle('hidden', !open);
    ['flex', 'fixed', 'inset-y-0', 'left-0', 'z-50', 'v-drawer', 'shadow-[0_8px_24px_rgba(17,24,39,0.12)]'].forEach((c) => sb.classList.toggle(c, open));
    if (!open) sb.classList.add('lg:flex');
    bd.hidden = !open;
    if (btn) btn.setAttribute('aria-expanded', String(open));
    document.body.classList.toggle('overflow-hidden', open);
  }

  /* ---------------- Inicialización ---------------- */
  async function init() {
    const body = document.body;
    const panel = body.dataset.panel; const page = body.dataset.page;
    const here = location.pathname.split('/').slice(-2).join('/') + location.search;
    // Supabase: la sesión y el rol se leen de la base de datos (no del navegador) antes de pintar nada
    const real = await V.supabaseAdapter.boot();
    if (real && real.needs_org) { location.replace(V.url('index.html?paso=empresa')); return null; }
    const s = V.session.get();
    if (!s) { location.replace(V.url(`index.html?next=${encodeURIComponent(here)}`)); return null; }
    if (panel === 'admin' && s.role !== 'platform_admin') { location.replace(V.url('sin-acceso.html')); return null; }
    if (panel === 'cliente' && s.role === 'platform_admin' && !s.impersonating) { location.replace(V.url('admin/dashboard.html')); return null; }
    if (panel === 'cliente' && !V.session.can(page)) { location.replace(V.url('sin-acceso.html')); return null; }

    const org = panel === 'cliente' ? await V.services.organization.current() : null;
    const root = U.$('#app');
    root.insertAdjacentHTML('afterbegin', shellHTML(panel, page, s, org));

    // Banner de modo soporte (admin viendo el panel de un cliente)
    const main = U.$('main');
    if (panel === 'cliente' && s.impersonating) {
      main.insertAdjacentHTML('afterbegin', `<div class="max-w-7xl mx-auto mb-gutter-lg flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-md px-gutter-base py-gutter-md rounded-md bg-azul-noche text-white">
        <div class="flex items-center gap-gutter-sm"><i data-lucide="eye" class="w-4 h-4 stroke-[1.75] shrink-0"></i><span class="font-body text-body-sm">Modo soporte: estás viendo el espacio de <strong class="font-label">${esc(s.impersonating.name)}</strong>. Las acciones quedan registradas en auditoría.</span></div>
        <button type="button" id="exit-support" class="shrink-0 px-gutter-md py-1.5 rounded bg-white/10 hover:bg-white/20 font-label text-label-sm transition-colors duration-state-change">Volver al panel maestro</button></div>`);
      U.$('#exit-support').addEventListener('click', exitSupport);
    }
    // Prueba gratis: días restantes y, al caducar, solo lectura (el servidor ya rechaza los cambios)
    if (panel === 'cliente' && org && org.status === 'trial' && org.trial_ends_at) trialNotice(main, page, org, s);

    // Eventos del shell
    U.$('#theme-toggle').addEventListener('click', () => setTheme(!document.documentElement.classList.contains('dark')));
    U.$('#mobile-menu-btn').addEventListener('click', () => setDrawer(true));
    U.$('#sidebar-close').addEventListener('click', () => setDrawer(false));
    U.$('#sidebar-backdrop').addEventListener('click', () => setDrawer(false));
    window.addEventListener('resize', () => { if (window.innerWidth >= 1024 && !U.$('#sidebar-backdrop').hidden) setDrawer(false); });
    U.$$('[data-notif-toggle]').forEach((b) => b.addEventListener('click', () => (openPopover ? closePopover() : showNotifications(b))));
    U.$('#user-menu-btn').addEventListener('click', (e) => (openPopover ? closePopover() : showUserMenu(e.currentTarget, panel)));
    const ws = U.$('#workspace-btn'); if (ws) ws.addEventListener('click', () => (openPopover ? closePopover() : showWorkspaceMenu(ws)));

    U.$$('[data-nav-action="support"]').forEach((b) => b.addEventListener('click', () => { setDrawer(false); adminActions.pickSupport(); }));

    // Navegación declarativa: <button data-href="cliente/agente.html">
    document.addEventListener('click', (e) => {
      const el = e.target.closest('[data-href]');
      if (!el || el.disabled) return;
      e.preventDefault();
      location.href = /^(https?:|\/|\.)/.test(el.dataset.href) ? el.dataset.href : V.url(el.dataset.href);
    });

    V.on('data:changed', U.debounce(refreshBadges, 100));
    V.on('data:changed', (t) => { if (t === 'organizations' && org) V.services.organization.current().then((o) => { U.$$('[data-org-name]').forEach((e) => { e.textContent = o.name; }); U.$$('[data-org-plan]').forEach((e) => { e.textContent = `Plan ${o.metrics.plan.name}`; }); }); });
    refreshBadges();
    UI().icons();
    return s;
  }

  /** Aviso de prueba gratis: banner con los días que quedan; al terminar, pantalla para elegir plan */
  function trialNotice(main, page, org, s) {
    const msLeft = Date.parse(org.trial_ends_at) - Date.now();
    const canBill = V.session.can('facturacion');
    let support = '';
    try { support = (V.services._db().getObject('settings') || {}).support_email || ''; } catch (_) { /* sin ajustes */ }
    const contact = support ? ` o escríbenos a <a class="underline" href="mailto:${esc(support)}">${esc(support)}</a>` : '';
    if (msLeft > 0) {
      const days = Math.ceil(msLeft / 86400000);
      const left = msLeft < 86400000 ? `${Math.max(1, Math.ceil(msLeft / 3600000))} h` : `${days} ${days === 1 ? 'día' : 'días'}`;
      const urgent = days <= 1; // fondo claro de aviso: texto oscuro en ambos temas (como el resto de avisos)
      main.insertAdjacentHTML('afterbegin', `<div class="no-print max-w-7xl mx-auto mb-gutter-lg flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-md px-gutter-base py-gutter-md rounded-md border ${urgent ? 'border-warning bg-warning-soft' : 'border-light-primary/40 dark:border-dark-primary/40 bg-light-primary-container/40 dark:bg-dark-primary-container/30'}">
        <div class="flex items-center gap-gutter-sm"><i data-lucide="hourglass" class="w-4 h-4 stroke-[1.75] shrink-0 ${urgent ? 'text-warning' : 'text-light-primary dark:text-dark-primary'}"></i>
          <span class="font-body text-body-sm ${urgent ? 'text-light-on-surface' : 'text-light-on-surface dark:text-dark-on-surface'}"><strong class="font-label">Prueba gratis: te quedan ${left}.</strong> Termina el ${esc(U.fmt.date(org.trial_ends_at))}. Todo lo que configures se conserva al elegir un plan.</span></div>
        ${canBill && page !== 'facturacion' ? `<a href="${V.url('cliente/facturacion.html')}" class="shrink-0 ${UI().C.btnPrimary}">Elegir plan</a>` : ''}</div>`);
      return;
    }
    if (s.role === 'platform_admin') {
      main.insertAdjacentHTML('afterbegin', `<div class="no-print max-w-7xl mx-auto mb-gutter-lg px-gutter-base py-gutter-md rounded-md border border-warning bg-warning-soft font-body text-body-sm text-light-on-surface">La prueba de esta empresa terminó el ${esc(U.fmt.date(org.trial_ends_at))}. Puedes activarla desde Suscripciones en el panel maestro.</div>`);
      return;
    }
    // Prueba terminada: los datos se pueden ver, pero no cambiar. La página del plan queda accesible.
    main.insertAdjacentHTML('afterbegin', `<div class="no-print max-w-7xl mx-auto mb-gutter-lg flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-md px-gutter-base py-gutter-md rounded-md border border-error bg-light-surface dark:bg-dark-surface">
      <span class="font-body text-body-sm text-light-on-surface dark:text-dark-on-surface"><strong class="font-label text-error">Tu prueba gratis terminó.</strong> Tus datos siguen aquí en solo lectura y el agente no responde. ${canBill ? `Elige un plan para seguir${contact}.` : 'Pide al propietario de la cuenta que active un plan.'}</span>
      ${canBill && page !== 'facturacion' ? `<a href="${V.url('cliente/facturacion.html')}" class="shrink-0 ${UI().C.btnPrimary}">Elegir plan</a>` : ''}</div>`);
    if (page === 'facturacion' || sessionStorage.getItem('vestra:trial-ended-seen') === org.id) return;
    sessionStorage.setItem('vestra:trial-ended-seen', org.id);
    setTimeout(() => UI().modal({
      title: 'Tu prueba gratis ha terminado',
      description: `Gracias por probar Vestra. Tus agentes, citas y clientes están guardados: elige un plan para seguir usándolos${support ? ` o escríbenos a ${support}` : ''}.`,
      body: '', cancelLabel: 'Ver mis datos', submitLabel: canBill ? 'Elegir plan' : 'Entendido',
      onSubmit: () => { if (canBill) location.href = V.url('cliente/facturacion.html'); return true; },
    }), 300);
  }

  /** Deshabilita controles de escritura si el rol no lo permite (la API también lo rechazará en el backend) */
  function guardWrite(area, ...els) {
    if (V.session.canWrite(area)) return true;
    els.flat().filter(Boolean).forEach((el) => { el.disabled = true; el.title = 'Tu rol no tiene permiso para esta acción'; el.classList.add('opacity-50', 'cursor-not-allowed'); });
    return false;
  }

  /** Punto de entrada de cada página */
  V.page = function (fn) {
    const run = async () => {
      try {
        const s = await init();
        if (!s) return;
        await fn({ session: s, panel: document.body.dataset.panel });
        UI().icons();
        if (window.performance && performance.mark) performance.mark('vestra:ready'); // tiempo de carga medible
      } catch (e) { console.error(e); UI().error(e); }
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run); else run();
  };

  /** Menú contextual: items = [{ label, icon, onClick, danger, disabled, hidden }] */
  function menu(anchor, items) {
    if (openPopover) { closePopover(); return; }
    const list = items.filter((i) => !i.hidden);
    const el = popover(anchor, `<div class="py-1" role="menu">${list.map((it, i) => `<button type="button" data-i="${i}" role="menuitem" ${it.disabled ? 'disabled title="' + esc(it.disabledReason || 'No disponible') + '"' : ''}
      class="w-full flex items-center gap-gutter-md px-gutter-base py-gutter-sm text-left font-body text-body-md ${it.danger ? 'text-error' : 'text-light-on-surface dark:text-dark-on-surface'} hover:bg-light-surface-secondary dark:hover:bg-dark-surface-subtle disabled:opacity-40 disabled:cursor-not-allowed transition-colors duration-state-change">
      ${it.icon ? `<i data-lucide="${it.icon}" class="w-4 h-4 stroke-[1.75] shrink-0"></i>` : ''}${esc(it.label)}</button>`).join('')}</div>`, { width: 230, align: 'right' });
    U.$$('[data-i]', el).forEach((b) => b.addEventListener('click', () => { closePopover(); list[Number(b.dataset.i)].onClick(); }));
  }

  /** Acciones compartidas por varias pantallas del panel maestro */
  const adminActions = {
    async newOrganization() {
      const A = V.services.admin;
      const plans = (await A.plans()).filter((p) => p.active);
      const settings = await A.settings();
      const org = await UI().modal({
        title: 'Alta de cliente', size: 'lg',
        description: 'Elige cuántos días de prueba gratis tiene y, si quieres, un precio especial. Su responsable queda como invitación pendiente.',
        fields: [
          { name: 'name', label: 'Nombre de la empresa', required: true },
          { name: 'domain', label: 'Dominio', placeholder: 'empresa.com', half: true, mono: true },
          { name: 'sector', label: 'Sector', type: 'select', options: A.SECTORS, half: true },
          { name: 'contact_name', label: 'Persona de contacto', required: true, half: true },
          { name: 'contact_email', label: 'Email de contacto', type: 'email', required: true, half: true },
          { name: 'plan_id', label: 'Plan', type: 'select', value: settings.default_plan_id, options: plans.map((p) => ({ value: p.id, label: `${p.name} · ${U.fmt.eur(p.price)}/mes` })) },
          { name: 'trial_days', label: 'Días de prueba gratis', type: 'number', min: 0, max: 365, step: 1, value: settings.trial_days, half: true, mono: true, hint: '0 = sin prueba (activa desde hoy).' },
          { name: 'price_override', label: 'Precio especial (€/mes)', type: 'number', min: 0, step: 0.01, value: '', half: true, mono: true, hint: 'Vacío = precio del plan · 0 = gratis.' },
        ],
        submitLabel: 'Crear empresa',
        onSubmit: (v) => A.createOrganization(v),
      });
      if (org) {
        UI().toast(org.status === 'trial' ? `${org.name} creada en periodo de prueba.` : `${org.name} creada y activa.`);
        location.href = V.url(`admin/empresa.html?id=${encodeURIComponent(org.id)}`);
      }
      return org;
    },
    /** Precio especial de una empresa: precio del plan, gratis o un precio pactado. Devuelve true si cambió. */
    async specialPrice(o) {
      const A = V.services.admin; const f = U.fmt;
      const plan = o.metrics.plan;
      const cur = o.price_override == null ? 'plan' : Number(o.price_override) === 0 ? 'free' : 'custom';
      const r = await UI().modal({
        title: `Precio de ${o.name}`,
        description: `Plan ${plan.name}: ${f.eur(plan.price)}/mes. Puedes dejar la cuenta gratis o cobrarle menos (por ejemplo, a amigos o clientes fundadores). Solo tú puedes cambiarlo.`,
        fields: [
          { name: 'mode', label: 'Qué paga', type: 'select', value: cur, options: [
            { value: 'plan', label: `Precio del plan (${f.eur(plan.price)}/mes)` },
            { value: 'free', label: 'Gratis (0 €)' },
            { value: 'custom', label: 'Precio especial' },
          ] },
          { name: 'price', label: 'Precio especial (€/mes)', type: 'number', min: 0, step: 0.01, value: cur === 'custom' ? o.price_override : '', half: true, mono: true, hint: 'Solo si eliges «Precio especial».' },
          { name: 'reason', label: 'Motivo (queda en auditoría)', placeholder: 'Amigo, cliente fundador…', half: true },
        ],
        submitLabel: 'Guardar precio',
        onSubmit: async (v) => {
          if (v.mode === 'custom' && String(v.price ?? '').trim() === '') throw new V.ServiceError('Indica el precio especial.');
          const value = v.mode === 'plan' ? null : v.mode === 'free' ? 0 : v.price;
          return { price: await A.setSpecialPrice(o.id, value, v.reason) };
        },
      });
      if (!r) return false;
      UI().toast(r.price == null ? 'Vuelve a pagar el precio del plan.' : r.price === 0 ? `${o.name} queda gratis.` : `Precio especial: ${f.eur(r.price)}/mes.`);
      return true;
    },
    /** Días de prueba gratis que le quedan a una empresa (desde hoy). Devuelve true si cambió. */
    async trialDays(o) {
      const A = V.services.admin; const f = U.fmt;
      const left = o.trial_ends_at ? Math.max(0, Math.ceil((Date.parse(o.trial_ends_at) - Date.now()) / 86400000)) : 0;
      const r = await UI().modal({
        title: `Prueba gratis de ${o.name}`,
        description: o.status === 'trial' ? (left ? `Ahora le quedan ${left} ${left === 1 ? 'día' : 'días'} (termina el ${f.date(o.trial_ends_at)}).` : 'Su prueba ya terminó.') : 'La cuenta pasará a estar en prueba gratis durante los días que indiques.',
        fields: [{ name: 'days', label: 'Días de prueba desde hoy', type: 'number', min: 0, max: 365, step: 1, value: left || 7, required: true, mono: true, hint: '0 = la prueba termina ahora.' }],
        submitLabel: 'Guardar',
        onSubmit: async (v) => ({ end: await A.setTrialDays(o.id, v.days), days: Number(v.days) }),
      });
      if (!r) return false;
      UI().toast(r.days ? `Prueba gratis hasta el ${f.date(r.end)}.` : 'La prueba ha terminado.');
      return true;
    },
    /** Elegir una empresa y entrar a su panel en modo soporte */
    async pickSupport() {
      const orgs = (await V.services.admin.organizations()).sort((a, b) => a.name.localeCompare(b.name));
      const r = await UI().modal({
        title: 'Modo soporte',
        description: 'Entra al panel de un cliente para ver y operar su cuenta como administrador de su organización. El acceso y todas las acciones quedan registrados en la auditoría.',
        fields: [
          { name: 'org', label: 'Empresa', type: 'select', required: true, options: orgs.map((o) => ({ value: o.id, label: `${o.name} · Plan ${o.metrics.plan.name}${o.status === 'suspended' ? ' (suspendida)' : ''}` })) },
          { name: 'reason', label: 'Motivo del acceso', placeholder: 'Ej. Revisar configuración del agente (ticket #1042)', required: true },
        ],
        submitLabel: 'Entrar en modo soporte',
        onSubmit: async (v) => {
          if (!v.reason || v.reason.length < 4) throw new V.ServiceError('Indica el motivo del acceso (queda en auditoría).');
          await V.services.admin.impersonate(v.org, v.reason);
          return v;
        },
      });
      if (r) location.href = V.url('cliente/dashboard.html');
    },
    async enterSupport(org) {
      if (!(await UI().confirm({ title: `Entrar al panel de ${org.name}`, message: 'Verás y podrás operar el panel del cliente como administrador de su organización. El acceso queda registrado en la auditoría.', confirmLabel: 'Entrar en modo soporte' }))) return;
      await V.services.admin.impersonate(org.id);
      location.href = V.url('cliente/dashboard.html');
    },
  };

  V.layout = { NAV, refreshBadges, guardWrite, setTheme, closePopover, popover, menu };
  V.adminActions = adminActions;
})(window.Vestra);
