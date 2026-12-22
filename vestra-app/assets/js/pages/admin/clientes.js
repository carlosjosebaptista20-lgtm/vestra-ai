/* Panel maestro — Directorio de empresas */
Vestra.page(async () => {
  const V = Vestra; const U = V.utils; const UI = V.ui; const $ = U.$; const C = UI.C; const esc = U.esc; const f = U.fmt;
  const A = V.services.admin;
  const orgs = (await A.organizations()).map((o) => ({ ...o, mrr: o.metrics.mrr, planName: o.metrics.plan.name }));
  const plans = await A.plans();

  const table = new V.DataTable({
    tbody: '#clients-tbody', search: '#client-search', searchFields: ['name', 'sector', 'domain', 'contact_name', 'id'],
    filter: (r, s) => (!s.plan || s.plan === 'all' || r.plan_id === s.plan) && (!s.status || s.status === 'all' || r.status === s.status),
    sort: { key: 'mrr', dir: 'desc' }, pageSize: 10,
    onRowClick: (r) => { location.href = `empresa.html?id=${encodeURIComponent(r.id)}`; },
    render: (o) => `<tr data-id="${esc(o.id)}" class="${C.tr}">
      <td class="${C.td}"><div class="flex flex-col"><span class="font-body text-body-md ${C.text}">${esc(o.name)}</span><span class="${C.mono}">${esc(o.domain || o.id)}</span></div></td>
      <td class="${C.td} font-body text-body-sm ${C.muted}">${esc(o.sector)}</td>
      <td class="${C.td}">${UI.badge(o.planName, 'primary')}</td>
      <td class="${C.td} font-mono text-mono-sm ${C.text} tabular-nums">${o.metrics.lines} ${o.metrics.lines === 1 ? 'canal' : 'canales'}</td>
      <td class="${C.td}">${UI.statusBadge(A.ORG_STATUS, o.status)}</td>
      <td class="${C.td} font-mono text-mono-sm ${C.text} text-right tabular-nums">${o.mrr ? esc(f.eur(o.mrr)) : '—'}</td>
    </tr>`,
  });

  const box = $('#plan-filters');
  const items = [{ value: 'all', label: `Todos (${orgs.length})` }, ...plans.map((p) => ({ value: p.id, label: `${p.name} (${orgs.filter((o) => o.plan_id === p.id).length})` }))];
  UI.renderPills(box, items, 'all', (v) => table.setFilter('plan', v), { rounded: 'rounded-full' });
  U.$$('button', box).forEach((b) => b.classList.add('border', 'border-light-outline', 'dark:border-dark-outline'));
  box.insertAdjacentHTML('beforeend', `<select id="status-filter" aria-label="Filtrar por estado" class="rounded-full border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface px-gutter-md py-1.5 pr-8 font-label text-label-sm ${C.text}">
    <option value="all">Todos los estados</option>${Object.entries(A.ORG_STATUS).map(([k, s]) => `<option value="${k}">${esc(s.label)}</option>`).join('')}</select>`);
  $('#status-filter').addEventListener('change', (e) => table.setFilter('status', e.target.value));

  // Exportar el directorio filtrado
  $('#new-org-btn').insertAdjacentHTML('beforebegin', `<button id="export-orgs" type="button" class="${C.btnSecondary} shrink-0"><i data-lucide="download" class="w-4 h-4 stroke-[1.75]"></i>Exportar CSV</button>`);
  const hdr = $('#new-org-btn').parentElement;
  if (hdr.tagName === 'HEADER') { const wrap = document.createElement('div'); wrap.className = 'flex flex-wrap items-center gap-gutter-sm shrink-0'; hdr.appendChild(wrap); wrap.append($('#export-orgs'), $('#new-org-btn')); }
  $('#export-orgs').addEventListener('click', () => {
    const csv = U.toCSV(table.filtered(), [
      { label: 'ID', key: 'id' }, { label: 'Empresa', key: 'name' }, { label: 'Dominio', key: 'domain' }, { label: 'Sector', key: 'sector' },
      { label: 'Plan', key: 'planName' }, { label: 'Estado', value: (r) => A.ORG_STATUS[r.status].label }, { label: 'Canales', value: (r) => r.metrics.lines },
      { label: 'Mensajes ciclo', value: (r) => r.metrics.messages }, { label: 'MRR (EUR)', key: 'mrr' }, { label: 'Contacto', key: 'contact_email' },
    ]);
    U.download(`clientes-${new Date().toISOString().slice(0, 10)}.csv`, csv, 'text/csv;charset=utf-8');
    UI.toast('Directorio exportado.');
  });
  $('#new-org-btn').addEventListener('click', () => V.adminActions.newOrganization());

  table.setRows(orgs);
  if (U.qs('plan')) { const pill = U.$$('button', box).find((b) => b.dataset.value === U.qs('plan')); if (pill) pill.click(); }
  if (U.qs('q')) { $('#client-search').value = U.qs('q'); $('#client-search').dispatchEvent(new Event('input')); }
});
