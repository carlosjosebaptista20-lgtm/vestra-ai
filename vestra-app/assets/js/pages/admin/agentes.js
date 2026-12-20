/* Panel maestro — Agentes de todas las organizaciones */
Vestra.page(async () => {
  const V = Vestra; const U = V.utils; const UI = V.ui; const $ = U.$; const C = UI.C; const esc = U.esc; const f = U.fmt;
  const A = V.services.admin; const ST = V.services.agents.STATUS;
  let rows = [];

  const table = new V.DataTable({
    tbody: '#agents-tbody', search: '#agent-search', searchFields: ['name', 'org_name', 'objective'], sort: { key: 'messages', dir: 'desc' }, pageSize: 10,
    filter: (r, s) => (!s.status || s.status === 'all' || r.status === s.status) && (!s.org || s.org === 'all' || r.organization_id === s.org),
    render: (a) => `<tr data-id="${esc(a.id)}" class="${C.tr}">
      <td class="${C.td}"><div class="flex items-center gap-gutter-md"><div class="w-8 h-8 rounded-md bg-light-primary-container dark:bg-dark-primary-container text-light-primary dark:text-dark-on-primary-container flex items-center justify-center shrink-0"><i data-lucide="${esc(a.icon || 'bot')}" class="w-4 h-4 stroke-[1.75]"></i></div>
        <div class="flex flex-col min-w-0"><span class="font-body text-body-md ${C.text}">${esc(a.name)}</span><span class="${C.mono}">${esc(a.objective || '')}</span></div></div></td>
      <td class="${C.td}"><a href="empresa.html?id=${encodeURIComponent(a.organization_id)}" class="font-body text-body-sm ${C.text} hover:text-light-primary">${esc(a.org_name)}</a></td>
      <td class="${C.td}">${UI.statusBadge(ST, a.status)}</td>
      <td class="${C.td} text-right font-mono text-mono-sm ${C.text} tabular-nums">${esc(f.num(a.messages || 0))}</td>
      <td class="${C.td} text-right font-mono text-mono-sm ${C.text} tabular-nums">${a.resolution ? esc(f.pct(a.resolution)) : '—'}</td>
      <td class="${C.td} text-right font-mono text-mono-sm ${C.muted} tabular-nums">${a.latency ? `${esc(f.dec(a.latency))} s` : '—'}</td>
      <td class="${C.td} text-right">${a.status === 'active' ? `<button type="button" data-act="paused" class="${C.btnSm}">Pausar</button>` : a.status === 'paused' && a.channel_id ? `<button type="button" data-act="active" class="${C.btnSm}">Reanudar</button>` : `<span class="${C.mono}">—</span>`}</td>
    </tr>`,
  });

  async function load() {
    rows = await A.agents();
    const act = rows.filter((a) => a.status === 'active');
    const withRes = rows.filter((a) => a.resolution);
    const withLat = rows.filter((a) => a.latency);
    $('#kpis').innerHTML = [
      UI.kpiCard({ label: 'Agentes totales', value: f.num(rows.length), icon: 'bot', note: `${new Set(rows.map((a) => a.organization_id)).size} organizaciones` }),
      UI.kpiCard({ label: 'Activos', value: f.num(act.length), icon: 'play', badge: `${rows.filter((a) => a.status === 'paused').length} en pausa`, badgeTone: 'neutral' }),
      UI.kpiCard({ label: 'Resolución media', value: f.pct(withRes.reduce((s, a) => s + a.resolution, 0) / Math.max(1, withRes.length)), icon: 'check-circle-2' }),
      UI.kpiCard({ label: 'Latencia media', value: `${f.dec(withLat.reduce((s, a) => s + a.latency, 0) / Math.max(1, withLat.length))} s`, icon: 'zap', iconTone: 'tertiary' }),
    ].join('');
    table.setRows(rows);
  }

  const orgs = await A.organizations();
  $('#org-filter').innerHTML = `<option value="all">Todas las empresas</option>${orgs.map((o) => `<option value="${esc(o.id)}">${esc(o.name)}</option>`).join('')}`;
  $('#org-filter').addEventListener('change', (e) => table.setFilter('org', e.target.value));
  UI.renderPills($('#status-filters'), [{ value: 'all', label: 'Todos' }, ...Object.entries(ST).map(([value, s]) => ({ value, label: s.label }))], 'all', (v) => table.setFilter('status', v));

  $('#agents-tbody').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const a = rows.find((x) => x.id === b.closest('tr').dataset.id);
    const pause = b.dataset.act === 'paused';
    if (await UI.confirm({ title: `${pause ? 'Pausar' : 'Reanudar'} "${a.name}"`, message: `Afecta a la cuenta de ${a.org_name}. La acción queda registrada en auditoría.`, confirmLabel: pause ? 'Pausar' : 'Reanudar', danger: pause })) {
      await A.setAgentStatus(a.id, b.dataset.act); UI.toast(pause ? 'Agente pausado.' : 'Agente reanudado.'); load();
    }
  });

  await load();
});
