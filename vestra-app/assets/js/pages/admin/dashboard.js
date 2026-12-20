/* Panel maestro — Dashboard general */
Vestra.page(async () => {
  const V = Vestra; const U = V.utils; const UI = V.ui; const $ = U.$; const C = UI.C; const esc = U.esc; const f = U.fmt;
  const A = V.services.admin;
  const orgs = await A.organizations();
  const billable = orgs.filter((o) => o.metrics.mrr > 0);
  const mrr = orgs.reduce((s, o) => s + o.metrics.mrr, 0);
  const cost = orgs.reduce((s, o) => s + o.metrics.cost, 0);
  const msgs = orgs.reduce((s, o) => s + o.metrics.messages, 0);
  const active = orgs.filter((o) => o.status === 'active' || o.status === 'review').length;
  const trial = orgs.filter((o) => o.status === 'trial').length;
  const susp = orgs.filter((o) => o.status === 'suspended').length;
  const margin = mrr ? ((mrr - cost) / mrr) * 100 : 0;

  $('#kpis').innerHTML = [
    UI.kpiCard({ label: 'MRR', value: f.eur(mrr), icon: 'trending-up', note: `ARR estimado ${f.eur(mrr * 12)} · ${billable.length} cuentas facturables` }),
    UI.kpiCard({ label: 'Empresas', value: f.num(orgs.length), icon: 'building-2', badge: `${active} activas`, badgeTone: 'success', note: `${trial} en prueba · ${susp} suspendidas` }),
    UI.kpiCard({ label: 'Mensajes del ciclo', value: f.compact(msgs), icon: 'message-square', note: `${f.compact(msgs * V.services.COST.tokensPerMessage)} tokens estimados` }),
    UI.kpiCard({ label: 'Margen bruto (est.)', value: f.pct(margin), icon: 'percent', iconTone: 'tertiary', badge: f.eur(mrr - cost), badgeTone: margin >= 70 ? 'success' : 'warning', note: `Costo IA + Meta ≈ ${f.eur(cost)}/mes` }),
  ].join('');

  async function chart() {
    const p = await V.services.analytics.platform();
    const pal = V.chart.palette();
    V.chart.line($('#chart'), { labels: p.labels, height: 208, yFormat: f.eur, series: [
      { name: 'MRR', values: p.mrr, color: pal.primary },
      { name: 'Costo LLM', values: p.cost, color: pal.verde, dash: '4 4', width: 1.75 },
    ] });
  }
  await chart();
  V.on('theme:changed', chart);

  $('#infra').innerHTML = V.integrations.all().map((i) => `
    <div class="flex items-center justify-between gap-gutter-sm">
      <span class="flex items-center gap-gutter-sm min-w-0"><i data-lucide="${i.icon}" class="w-4 h-4 stroke-[1.75] ${C.muted} shrink-0"></i><span class="font-body text-body-sm ${C.text} truncate">${esc(i.name)}</span></span>
      ${UI.statusBadge(V.integrations.STATUS, i.status)}
    </div>`).join('') + `<p class="${C.hint} pt-gutter-sm border-t border-light-outline dark:border-dark-outline">Sin métricas de disponibilidad: se mostrarán cuando el backend reporte el estado real de cada servicio. <a href="configuracion.html" class="${C.btnLink}">Ver integraciones</a></p>`;

  const top = [...orgs].sort((a, b) => b.metrics.messages - a.metrics.messages).slice(0, 6);
  $('#top-tbody').innerHTML = top.map((o) => `<tr data-id="${esc(o.id)}" data-row-link tabindex="0" class="${C.tr}">
    <td class="${C.td}"><div class="flex flex-col"><span class="font-body text-body-md ${C.text}">${esc(o.name)}</span><span class="${C.mono}">${esc(o.domain || o.id)}</span></div></td>
    <td class="${C.td}"><span class="font-body text-body-sm ${C.muted}">${esc(o.sector)}</span></td>
    <td class="${C.td}">${UI.badge(o.metrics.plan.name, 'primary')}</td>
    <td class="${C.td} text-right"><span class="font-mono text-mono-md ${C.text} tabular-nums">${esc(f.num(o.metrics.messages))}</span></td>
    <td class="${C.td} text-right">${o.metrics.mrr ? UI.badge(f.pct(o.metrics.marginPct), o.metrics.marginPct >= 70 ? 'success' : 'warning', { mono: true }) : UI.badge('Sin ingresos', 'neutral')}</td>
  </tr>`).join('');
  const go = (tr) => { location.href = `empresa.html?id=${encodeURIComponent(tr.dataset.id)}`; };
  $('#top-tbody').addEventListener('click', (e) => { const tr = e.target.closest('tr[data-id]'); if (tr) go(tr); });
  $('#top-tbody').addEventListener('keydown', (e) => { const tr = e.target.closest('tr[data-id]'); if (tr && e.key === 'Enter') go(tr); });
  U.$$('#top-tbody').forEach((tb) => U.$$('th', tb.closest('table')).slice(3).forEach((th) => th.classList.add('text-right')));

  $('#new-org-btn').addEventListener('click', () => V.adminActions.newOrganization());
});
