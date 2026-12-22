/* Panel maestro — Equipo administrativo.
 * Altas reales en el servidor (agent-chat · admin_invite). Solo el administrador PROPIETARIO gestiona el equipo;
 * la base de datos lo exige también (0016), así que ocultar botones aquí es solo comodidad. */
Vestra.page(async ({ session }) => {
  const V = Vestra; const U = V.utils; const UI = V.ui; const $ = U.$; const C = UI.C; const esc = U.esc; const f = U.fmt;
  const A = V.services.admin;
  const owner = A.isOwner();
  const roleLabel = (r) => (A.ADMIN_ROLES.find((x) => x.value === r) || { label: r }).label;

  const table = new V.DataTable({
    tbody: '#team-tbody',
    render: (m) => `<tr data-id="${esc(m.id)}" class="${C.tr}">
      <td class="${C.td}"><div class="flex items-center gap-gutter-md">${UI.avatar(m.name, { dark: true })}<div class="flex flex-col min-w-0"><span class="font-body text-body-md ${C.text}">${esc(m.name)}${m.id === session.user_id ? ` <span class="${C.mono}">(tú)</span>` : ''}</span><span class="${C.mono}">${esc(m.email)}</span></div></div></td>
      <td class="${C.td}">${UI.badge(roleLabel(m.role), m.role === 'owner' ? 'primary' : 'neutral')}</td>
      <td class="${C.td}">${m.status === 'invited' ? UI.badge('Aún no ha entrado', 'warning') : UI.badge('Activo', 'success')}</td>
      <td class="${C.td} text-right ${C.mono}">${m.last_seen_at ? `Hace ${esc(f.ago(m.last_seen_at))}` : '—'}</td>
      <td class="${C.td} text-right">${owner && m.id !== session.user_id ? `<button type="button" data-menu aria-label="Acciones para ${esc(m.name)}" class="${C.btnIcon} ml-auto"><i data-lucide="more-horizontal" class="w-4 h-4 stroke-[1.75]"></i></button>` : ''}</td>
    </tr>`,
  });
  async function load() { table.setRows(await A.team()); UI.icons(); }

  /** Muestra el enlace de un solo uso para que la persona ponga su contraseña */
  async function showLink(name, link) {
    await UI.modal({
      title: 'Enlace de acceso', size: 'md',
      description: `Envíale este enlace a ${name} (por WhatsApp, por ejemplo). Al abrirlo pondrá su propia contraseña y entrará al panel maestro. Funciona una sola vez y caduca en 1 hora; si caduca, genera otro desde el menú ⋯.`,
      body: `<div class="flex flex-col gap-gutter-sm">
        <textarea readonly rows="4" id="invite-link" class="${C.input} font-mono text-mono-sm break-all">${esc(link)}</textarea>
        <button type="button" id="copy-link" class="${C.btnPrimary} self-start"><i data-lucide="copy" class="w-4 h-4 stroke-[1.75]"></i>Copiar enlace</button>
        <p class="${C.hint}">No lo compartas con nadie más: quien lo abra podrá poner la contraseña de esa cuenta.</p></div>`,
      cancelLabel: 'Listo',
      onOpen: (form) => {
        const ta = form.querySelector('#invite-link');
        form.querySelector('#copy-link').addEventListener('click', async () => {
          try { await navigator.clipboard.writeText(link); } catch (_) { ta.select(); document.execCommand('copy'); }
          UI.toast('Enlace copiado.');
        });
      },
    });
  }

  $('#team-tbody').addEventListener('click', (e) => {
    const b = e.target.closest('[data-menu]'); if (!b) return;
    const m = table.rows.find((x) => x.id === b.closest('tr').dataset.id);
    V.layout.menu(b, [
      { label: 'Cambiar rol', icon: 'shield', onClick: async () => {
        const r = await UI.modal({ title: `Rol de ${m.name}`, fields: [{ name: 'role', label: 'Rol', type: 'select', value: m.role, options: A.ADMIN_ROLES }], submitLabel: 'Guardar', onSubmit: (v) => A.updateAdmin(m.id, v.role) });
        if (r) { UI.toast('Rol actualizado.'); load(); }
      } },
      { label: 'Nuevo enlace de acceso', icon: 'link', hidden: m.status !== 'invited', onClick: async () => {
        try { const r = await A.resendAdminLink(m.email); if (r && r.link) showLink(m.name, r.link); else UI.toast('No se pudo generar el enlace.', 'error'); } catch (err) { UI.error(err); }
      } },
      { label: 'Quitar acceso', icon: 'user-x', danger: true, onClick: async () => {
        if (await UI.confirm({ title: `Quitar acceso a ${m.name}`, message: 'Perderá el acceso a la consola maestra. Su cuenta no se borra.', confirmLabel: 'Quitar acceso', danger: true })) {
          try { await A.removeAdmin(m.id); UI.toast('Acceso retirado.'); load(); } catch (err) { UI.error(err); }
        } } },
    ]);
  });

  const inviteBtn = $('#invite-admin-btn');
  if (!owner) {
    inviteBtn.disabled = true;
    inviteBtn.title = 'Solo el administrador propietario puede añadir administradores.';
  }
  inviteBtn.addEventListener('click', async () => {
    let result = null; let who = '';
    const r = await UI.modal({
      title: 'Añadir administrador',
      description: 'Tendrá acceso al panel maestro con su propia cuenta. Si el email aún no tiene cuenta en Vestra, te daremos un enlace para que ponga su contraseña. Si ya la tiene, entrará con su contraseña de siempre.',
      fields: [
        { name: 'name', label: 'Nombre', required: true, autocomplete: 'name' },
        { name: 'email', label: 'Email', type: 'email', required: true, autocomplete: 'email' },
        { name: 'role', label: 'Rol', type: 'select', value: 'operations', options: A.ADMIN_ROLES, hint: 'Propietario: acceso total, incluido añadir o quitar administradores.' },
      ],
      submitLabel: 'Añadir administrador',
      onSubmit: async (v) => { who = v.name; result = await A.inviteAdmin(v); return true; },
    });
    if (!r || !result) return;
    await load();
    if (result.link) showLink(who, result.link);
    else if (result.existing) UI.toast(`${who} ya tenía cuenta: ahora es administrador. Que entre con su contraseña de siempre.`);
    else UI.toast('Administrador añadido.');
  });

  const perms = [
    ['Propietario', 'Acceso total, incluida la configuración global y el equipo.'],
    ['Operaciones', 'Clientes, planes, suscripciones, cuotas y modo soporte.'],
    ['Soporte', 'Tickets, agentes, canales y modo soporte (auditado).'],
    ['Finanzas', 'Pagos, facturas, costos y márgenes.'],
  ];
  $('#roles-card').innerHTML = `<div><h2 class="font-headline text-headline-md ${C.text}">Roles de la consola</h2><p class="${C.hint}">Hoy todos los roles ven la consola completa; solo el propietario gestiona el equipo (lo exige la base de datos). Los permisos por rol se aplicarán en el backend más adelante.</p></div>
    ${UI.dl(perms.map(([r, d]) => [r, `<span class="${C.muted}">${esc(d)}</span>`]))}`;

  await load();
});
