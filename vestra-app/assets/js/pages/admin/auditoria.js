/* Panel maestro — Registro de auditoría (solo lectura) */
Vestra.page(async () => {
  const V = Vestra; const U = V.utils; const UI = V.ui; const $ = U.$; const C = UI.C; const esc = U.esc; const f = U.fmt;
  const A = V.services.admin;
  const rows = await A.audit();
  const TYPE = { platform_admin: ['Admin', 'primary'], org_user: ['Cliente', 'info'], system: ['Sistema', 'neutral'] };

  const table = new V.DataTable({
    tbody: '#audit-tbody', search: '#audit-search', searchFields: ['actor', 'action', 'resource', 'org_name'], pageSize: 12,
    filter: (r, s) => !s.type || s.type === 'all' || r.actor_type === s.type,
    empty: { icon: 'lock', title: 'Sin registros', text: 'Las acciones relevantes quedarán registradas aquí.' },
    render: (a) => `<tr class="${C.tr}">
      <td class="${C.td}"><div class="flex flex-col gap-0.5"><span class="font-body text-body-md ${C.text}">${esc(a.actor)}</span>${UI.badge((TYPE[a.actor_type] || TYPE.system)[0], (TYPE[a.actor_type] || TYPE.system)[1])}</div></td>
      <td class="${C.td} font-mono text-mono-sm ${C.text}">${esc(a.action)}</td>
      <td class="${C.td} font-body text-body-sm ${C.muted}">${esc(a.resource)}</td>
      <td class="${C.td} font-body text-body-sm">${a.organization_id ? `<a href="empresa.html?id=${encodeURIComponent(a.organization_id)}" class="${C.text} hover:text-light-primary">${esc(a.org_name)}</a>` : `<span class="${C.muted}">Plataforma</span>`}</td>
      <td class="${C.td} font-mono text-mono-sm ${C.muted} text-right tabular-nums">${esc(f.datetime(a.created_at))}</td>
    </tr>`,
  });
  const ths = U.$$('th', $('#audit-tbody').closest('table')); ths[ths.length - 1].classList.add('text-right');
  UI.renderPills($('#audit-filters'), [{ value: 'all', label: 'Todos' }, { value: 'platform_admin', label: 'Admin' }, { value: 'org_user', label: 'Clientes' }, { value: 'system', label: 'Sistema' }], 'all', (v) => table.setFilter('type', v));
  table.setRows(rows);

  $('#export-audit').addEventListener('click', () => {
    U.download(`auditoria-${new Date().toISOString().slice(0, 10)}.csv`, U.toCSV(table.filtered(), [
      { label: 'Fecha', key: 'created_at' }, { label: 'Operador', key: 'actor' }, { label: 'Tipo', key: 'actor_type' },
      { label: 'Acción', key: 'action' }, { label: 'Recurso', key: 'resource' }, { label: 'Empresa', key: 'org_name' },
    ]), 'text/csv;charset=utf-8');
    UI.toast('Registro exportado.');
  });
});
