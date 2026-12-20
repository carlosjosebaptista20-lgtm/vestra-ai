/* Panel maestro — Equipo administrativo */
Vestra.page(async ({ session }) => {
  const V = Vestra; const U = V.utils; const UI = V.ui; const $ = U.$; const C = UI.C; const esc = U.esc; const f = U.fmt;
  const A = V.services.admin;
  const roleLabel = (r) => (A.ADMIN_ROLES.find((x) => x.value === r) || { label: r }).label;

  const table = new V.DataTable({
    tbody: '#team-tbody',
    render: (m) => `<tr data-id="${esc(m.id)}" class="${C.tr}">
      <td class="${C.td}"><div class="flex items-center gap-gutter-md">${UI.avatar(m.name, { dark: true })}<div class="flex flex-col min-w-0"><span class="font-body text-body-md ${C.text}">${esc(m.name)}${m.id === session.user_id ? ` <span class="${C.mono}">(tú)</span>` : ''}</span><span class="${C.mono}">${esc(m.email)}</span></div></div></td>
      <td class="${C.td}">${UI.badge(roleLabel(m.role), m.role === 'owner' ? 'primary' : 'neutral')}</td>
      <td class="${C.td}">${m.status === 'invited' ? UI.badge('Invitación pendiente', 'warning') : UI.badge('Activo', 'success')}</td>
      <td class="${C.td} text-right ${C.mono}">${m.last_seen_at ? `Hace ${esc(f.ago(m.last_seen_at))}` : '—'}</td>
      <td class="${C.td} text-right">${m.role !== 'owner' && m.id !== session.user_id ? `<button type="button" data-menu aria-label="Acciones para ${esc(m.name)}" class="${C.btnIcon} ml-auto"><i data-lucide="more-horizontal" class="w-4 h-4 stroke-[1.75]"></i></button>` : ''}</td>
    </tr>`,
  });
  async function load() { table.setRows(await A.team()); }

  $('#team-tbody').addEventListener('click', (e) => {
    const b = e.target.closest('[data-menu]'); if (!b) return;
    const m = table.rows.find((x) => x.id === b.closest('tr').dataset.id);
    V.layout.menu(b, [
      { label: 'Cambiar rol', icon: 'shield', onClick: async () => {
        const r = await UI.modal({ title: `Rol de ${m.name}`, fields: [{ name: 'role', label: 'Rol', type: 'select', value: m.role, options: A.ADMIN_ROLES.filter((x) => x.value !== 'owner') }], submitLabel: 'Guardar', onSubmit: (v) => A.updateAdmin(m.id, v.role) });
        if (r) { UI.toast('Rol actualizado.'); load(); }
      } },
      { label: 'Quitar acceso', icon: 'user-x', danger: true, onClick: async () => {
        if (await UI.confirm({ title: `Quitar acceso a ${m.name}`, message: 'Perderá el acceso a la consola maestra.', confirmLabel: 'Quitar acceso', danger: true })) {
          try { await A.removeAdmin(m.id); UI.toast('Acceso retirado.'); load(); } catch (err) { UI.error(err); }
        } } },
    ]);
  });

  $('#invite-admin-btn').addEventListener('click', async () => {
    const r = await UI.modal({
      title: 'Invitar administrador', description: 'El acceso real se concederá con Supabase Auth y requerirá doble factor. Por ahora queda como invitación pendiente.',
      fields: [
        { name: 'name', label: 'Nombre', required: true },
        { name: 'email', label: 'Email corporativo', type: 'email', required: true },
        { name: 'role', label: 'Rol', type: 'select', value: 'support', options: A.ADMIN_ROLES.filter((x) => x.value !== 'owner') },
      ],
      submitLabel: 'Crear invitación', onSubmit: (v) => A.inviteAdmin(v),
    });
    if (r) { UI.toast('Invitación creada.'); load(); }
  });

  const perms = [
    ['Propietario', 'Acceso total, incluida la configuración global y el equipo.'],
    ['Operaciones', 'Clientes, planes, suscripciones, cuotas y modo soporte.'],
    ['Soporte', 'Tickets, agentes, canales y modo soporte (auditado).'],
    ['Finanzas', 'Pagos, facturas, costos y márgenes.'],
  ];
  $('#roles-card').innerHTML = `<div><h2 class="font-headline text-headline-md ${C.text}">Roles de la consola</h2><p class="${C.hint}">Referencia de permisos previstos. En producción se aplicarán en el backend, no solo en la interfaz.</p></div>
    ${UI.dl(perms.map(([r, d]) => [r, `<span class="${C.muted}">${esc(d)}</span>`]))}`;

  await load();
});
