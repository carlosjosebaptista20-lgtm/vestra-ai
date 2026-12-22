/* Panel maestro — Costos y márgenes. Uso por modelo y gasto de OpenAI: reales (ai_usage).
 * Costo LLM/Meta por cliente: estimación con tarifas de referencia (así se indica). */
Vestra.page(async () => {
  const V = Vestra; const U = V.utils; const UI = V.ui; const $ = U.$; const C = UI.C; const esc = U.esc; const f = U.fmt;
  const A = V.services.admin; const COST = V.services.COST;
  const orgs = (await A.organizations()).map((o) => ({ ...o, planName: o.metrics.plan.name, mrr: o.metrics.mrr, cost: o.metrics.cost, margin: o.metrics.margin, marginPct: o.metrics.mrr ? o.metrics.marginPct : -Infinity }));
  const models = await A.models();
  const mrr = orgs.reduce((s, o) => s + o.mrr, 0);
  const llm = orgs.reduce((s, o) => s + o.metrics.llm, 0);
  const meta = orgs.reduce((s, o) => s + o.metrics.meta, 0);
  const cost = llm + meta;
  const unpaidCost = orgs.filter((o) => !o.mrr).reduce((s, o) => s + o.cost, 0);

  $('#kpis').innerHTML = [
    UI.kpiCard({ label: 'Costo LLM (est.)', value: f.eur(llm), icon: 'cpu', note: `${f.eur2(COST.llmPerMessage)} por mensaje de referencia` }),
    UI.kpiCard({ label: 'Costo Meta Cloud API (est.)', value: f.eur(meta), icon: 'message-circle', note: `${f.eur2(COST.metaPerMessage)} por mensaje de referencia` }),
    UI.kpiCard({ label: 'Margen bruto', value: f.pct(mrr ? ((mrr - cost) / mrr) * 100 : 0), icon: 'trending-up', badge: f.eur(mrr - cost), badgeTone: 'success', note: `Sobre ${f.eur(mrr)} de MRR` }),
    UI.kpiCard({ label: 'Costo sin ingreso', value: f.eur(unpaidCost), icon: 'alert-triangle', iconTone: 'tertiary', badge: `${orgs.filter((o) => !o.mrr).length} cuentas`, badgeTone: unpaidCost ? 'warning' : 'success', note: 'Pruebas y cuentas suspendidas' }),
  ].join('');

  // Gasto REAL en OpenAI este mes (registrado por el servidor); el detalle está en Consumo de IA
  try {
    const d = new Date(); const r = await A.aiUsage(new Date(d.getFullYear(), d.getMonth(), 1).toISOString());
    const priced = r.budget && r.budget.price_in_per_m != null && r.budget.price_out_per_m != null;
    const txt = priced ? `Gasto real en OpenAI este mes: $${(Number(r.totals.cost) || 0).toFixed(2)} (${f.compact((Number(r.totals.prompt) || 0) + (Number(r.totals.completion) || 0))} tokens).` : 'Para ver el gasto real en OpenAI, configura los precios del modelo en Consumo de IA.';
    $('#kpis').insertAdjacentHTML('afterend', `<div class="flex flex-wrap items-center justify-between gap-gutter-sm ${C.card} px-gutter-lg py-gutter-md"><span class="font-body text-body-md ${C.text}">${esc(txt)}</span><a href="consumo.html" class="${C.btnLink}">Ver detalle</a></div>`);
  } catch (_) { /* sin datos de consumo real */ }
  // Uso real por modelo (30 días), registrado por el servidor en cada llamada a OpenAI
  $('#models-tbody').innerHTML = models.length ? models.map((m) => `<tr class="${C.tr}">
    <td class="${C.td} font-mono text-mono-md ${C.text}">${esc(m.tier)}</td>
    <td class="${C.td} font-body text-body-sm ${C.muted}">${esc(m.use)} · ${esc(f.num(m.calls))} llamadas</td>
    <td class="${C.td} font-mono text-mono-sm ${C.text} text-right tabular-nums">${esc(f.compact(m.tokens))}</td>
    <td class="${C.td} font-mono text-mono-sm ${C.text} text-right tabular-nums">${m.cost == null ? '—' : `$${m.cost.toFixed(2)}`}</td>
    <td class="${C.td} text-right">${UI.badge(f.pct((m.cost == null ? m.tokenShare : m.costShare) * 100), 'neutral', { mono: true })}</td>
  </tr>`).join('') : `<tr><td colspan="5" class="${C.td} ${C.muted} text-center">Aún no hay llamadas a la IA en los últimos 30 días.</td></tr>`;

  const table = new V.DataTable({
    tbody: '#margins-tbody', search: '#margin-search', searchFields: ['name', 'planName'], sort: { key: 'marginPct', dir: 'asc' }, pageSize: 10,
    onRowClick: (o) => { location.href = `empresa.html?id=${encodeURIComponent(o.id)}`; },
    render: (o) => `<tr data-id="${esc(o.id)}" class="${C.tr}">
      <td class="${C.td}"><div class="flex flex-col"><span class="font-body text-body-md ${C.text}">${esc(o.name)}</span><span class="${C.mono}">${esc(A.ORG_STATUS[o.status].label)}</span></div></td>
      <td class="${C.td}">${UI.badge(o.planName, 'primary')}</td>
      <td class="${C.td} text-right font-mono text-mono-sm ${C.text} tabular-nums">${o.mrr ? esc(f.eur(o.mrr)) : '—'}</td>
      <td class="${C.td} text-right font-mono text-mono-sm ${C.text} tabular-nums">${esc(f.eur(o.cost))}</td>
      <td class="${C.td} text-right font-mono text-mono-sm ${o.margin < 0 ? 'text-error' : C.text} tabular-nums">${esc(f.eur(o.margin))}</td>
      <td class="${C.td} text-right">${o.mrr ? UI.badge(f.pct(o.metrics.marginPct), o.metrics.marginPct >= 70 ? 'success' : o.metrics.marginPct >= 50 ? 'warning' : 'error', { mono: true }) : UI.badge('Sin ingreso', 'neutral')}</td>
    </tr>`,
  });
  table.setRows(orgs);
});
