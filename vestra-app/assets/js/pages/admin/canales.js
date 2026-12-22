/* Panel maestro — Canales (WhatsApp, Messenger e Instagram de todas las organizaciones) e integraciones */
Vestra.page(async () => {
  const V = Vestra; const U = V.utils; const UI = V.ui; const $ = U.$; const C = UI.C; const esc = U.esc;
  const A = V.services.admin; const ST = V.services.channels.STATUS;
  const [lines, agents] = await Promise.all([A.channels(), A.agents()]);
  const rows = lines.map((c) => ({ ...c, agentCount: agents.filter((a) => a.channel_id === c.id).length }));
  const integ = V.integrations.all();

  $('#kpis').innerHTML = [
    UI.kpiCard({ label: 'Canales registrados', value: String(rows.length), icon: 'phone', note: `${new Set(rows.map((r) => r.organization_id)).size} organizaciones` }),
    UI.kpiCard({ label: 'Conectadas con Meta', value: String(rows.filter((r) => r.status === 'connected').length), icon: 'plug', badge: V.integrations.STATUS[V.integrations.status('whatsapp')].label, badgeTone: V.integrations.STATUS[V.integrations.status('whatsapp')].tone }),
    UI.kpiCard({ label: 'Pendientes de conexión', value: String(rows.filter((r) => r.status === 'pending').length), icon: 'clock', iconTone: 'tertiary' }),
    UI.kpiCard({ label: 'Integraciones conectadas', value: `${integ.filter((i) => i.status === 'connected').length} / ${integ.length}`, icon: 'shield-check', note: 'Se conectan desde el backend' }),
  ].join('');

  $('#integrations').innerHTML = integ.map((i) => UI.integrationCard(i.key)).join('');

  const table = new V.DataTable({
    tbody: '#lines-tbody', search: '#line-search', searchFields: ['number', 'org_name', 'label'], pageSize: 10,
    filter: (r, s) => !s.status || s.status === 'all' || r.status === s.status,
    render: (c) => `<tr class="${C.tr}">
      <td class="${C.td} font-mono text-mono-md ${C.text} tabular-nums">${esc(c.number)}</td>
      <td class="${C.td}"><a href="empresa.html?id=${encodeURIComponent(c.organization_id)}" class="font-body text-body-md ${C.text} hover:text-light-primary">${esc(c.org_name)}</a></td>
      <td class="${C.td} font-body text-body-sm ${C.muted}">${esc({ whatsapp: 'WhatsApp', messenger: 'Messenger', instagram: 'Instagram' }[c.type] || 'WhatsApp')}${c.label ? ` · ${esc(c.label)}` : ''}</td>
      <td class="${C.td} text-right font-mono text-mono-sm ${C.text} tabular-nums">${c.agentCount}</td>
      <td class="${C.td} text-right">${UI.statusBadge(ST, c.status)}</td>
    </tr>`,
  });
  UI.renderPills($('#line-filters'), [{ value: 'all', label: 'Todas' }, ...Object.entries(ST).map(([value, s]) => ({ value, label: s.label }))], 'all', (v) => table.setFilter('status', v));
  table.setRows(rows);
});
