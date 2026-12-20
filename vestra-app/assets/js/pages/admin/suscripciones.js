/* Panel maestro — Suscripciones (estado por organización) */
Vestra.page(async () => {
  const V = Vestra; const U = V.utils; const UI = V.ui; const $ = U.$; const C = UI.C; const esc = U.esc; const f = U.fmt;
  const A = V.services.admin;

  async function data() {
    return (await A.organizations()).map((o) => ({ ...o, planName: o.metrics.plan.name, mrr: o.metrics.mrr, usagePct: o.metrics.usagePct, renew: o.status === 'trial' ? o.trial_ends_at : o.renews_at }));
  }
  let rows = await data();

  function kpis() {
    const mrr = rows.reduce((s, o) => s + o.mrr, 0);
    const paying = rows.filter((o) => o.mrr > 0);
    const soon = rows.filter((o) => o.renew && new Date(o.renew) - Date.now() < 7 * 86400000 && new Date(o.renew) > Date.now()).length;
    const over = rows.filter((o) => o.usagePct >= 90).length;
    $('#kpis').innerHTML = [
      UI.kpiCard({ label: 'Suscripciones de pago', value: f.num(paying.length), icon: 'repeat', note: `${rows.filter((o) => o.status === 'trial').length} en prueba · ${rows.filter((o) => o.status === 'suspended').length} suspendidas` }),
      UI.kpiCard({ label: 'MRR total', value: f.eur(mrr), icon: 'trending-up', note: `ARPA ${f.eur(paying.length ? mrr / paying.length : 0)}` }),
      UI.kpiCard({ label: 'Renuevan en 7 días', value: f.num(soon), icon: 'calendar-clock', iconTone: 'tertiary', note: 'Incluye fin de periodos de prueba' }),
      UI.kpiCard({ label: 'Cuota ≥ 90 %', value: f.num(over), icon: 'gauge', badge: over ? 'Revisar' : 'OK', badgeTone: over ? 'warning' : 'success', note: 'Candidatas a upgrade o add-on' }),
    ].join('');
  }

  const table = new V.DataTable({
    tbody: '#subs-tbody', search: '#sub-search', searchFields: ['name', 'planName', 'contact_email'], sort: { key: 'mrr', dir: 'desc' },
    filter: (r, s) => !s.status || s.status === 'all' || r.status === s.status,
    render: (o) => `<tr data-id="${esc(o.id)}" class="${C.tr}">
      <td class="${C.td}"><a href="empresa.html?id=${encodeURIComponent(o.id)}" class="flex flex-col"><span class="font-body text-body-md ${C.text} hover:text-light-primary">${esc(o.name)}</span><span class="${C.mono}">${esc(o.contact_email)}</span></a></td>
      <td class="${C.td}"><span class="inline-flex flex-wrap items-center gap-1">${UI.badge(o.planName, 'primary')}${o.metrics.special ? UI.badge(o.metrics.price ? `Especial ${f.eur(o.metrics.price)}` : 'Gratis', 'success', { mono: true }) : ''}</span></td>
      <td class="${C.td}">${UI.statusBadge(A.ORG_STATUS, o.status)}</td>
      <td class="${C.td} ${C.mono}">${o.status === 'trial' ? 'Fin prueba ' : ''}${esc(f.date(o.renew))}</td>
      <td class="${C.td} text-right"><span class="font-mono text-mono-sm ${o.usagePct >= 90 ? 'text-error' : o.usagePct >= 75 ? 'text-warning' : C.text} tabular-nums">${f.dec(o.usagePct)}%</span></td>
      <td class="${C.td} text-right font-mono text-mono-sm ${C.text} tabular-nums">${o.mrr ? esc(f.eur(o.mrr)) : '—'}</td>
      <td class="${C.td} text-right"><button type="button" data-menu aria-label="Acciones para ${esc(o.name)}" class="${C.btnIcon} ml-auto"><i data-lucide="more-horizontal" class="w-4 h-4 stroke-[1.75]"></i></button></td>
    </tr>`,
  });
  UI.renderPills($('#sub-filters'), [{ value: 'all', label: 'Todas' }, ...Object.entries(A.ORG_STATUS).map(([value, s]) => ({ value, label: s.label }))], 'all', (v) => table.setFilter('status', v));

  const evTable = new V.DataTable({
    tbody: '#events-tbody', pageSize: 6,
    render: (e) => `<tr class="${C.tr}">
      <td class="${C.td} font-body text-body-md ${C.text}">${esc(e.org_name)}</td>
      <td class="${C.td}">${UI.badge(e.label, A.EVENT_TONE[e.type] || 'neutral')}</td>
      <td class="${C.td} ${C.mono}">${esc(f.date(e.created_at))}</td>
      <td class="${C.td} font-mono text-mono-sm ${e.impact > 0 ? 'text-success-text' : e.impact < 0 ? 'text-error' : C.muted} text-right tabular-nums">${e.impact ? `${e.impact > 0 ? '+' : '−'}${esc(f.eur(Math.abs(e.impact)))}` : '—'}</td>
    </tr>`,
  });

  async function refresh() { rows = await data(); kpis(); table.setRows(rows); evTable.setRows(await A.events()); }

  $('#subs-tbody').addEventListener('click', (e) => {
    const b = e.target.closest('[data-menu]'); if (!b) return;
    const o = rows.find((x) => x.id === b.closest('tr').dataset.id);
    V.layout.menu(b, [
      { label: 'Ver empresa', icon: 'building-2', onClick: () => { location.href = `empresa.html?id=${encodeURIComponent(o.id)}`; } },
      { label: 'Cambiar de plan', icon: 'layers', onClick: async () => {
        const plans = (await A.plans()).filter((p) => p.active);
        const r = await UI.modal({ title: `Cambiar plan de ${o.name}`, fields: [{ name: 'plan_id', label: 'Nuevo plan', type: 'select', value: o.plan_id, options: plans.map((p) => ({ value: p.id, label: `${p.name} · ${f.eur(p.price)}/mes` })) }], submitLabel: 'Cambiar', onSubmit: (v) => A.changePlan(o.id, v.plan_id) });
        if (r) { UI.toast('Plan actualizado.'); refresh(); }
      } },
      { label: 'Precio especial / gratis', icon: 'badge-percent', onClick: async () => { if (await V.adminActions.specialPrice(o)) refresh(); } },
      { label: o.status === 'trial' ? 'Días de prueba' : 'Poner en prueba gratis', icon: 'hourglass', hidden: o.status === 'suspended', onClick: async () => { if (await V.adminActions.trialDays(o)) refresh(); } },
      { label: 'Activar (fin de prueba)', icon: 'check-circle-2', hidden: o.status !== 'trial', onClick: async () => { await A.setStatus(o.id, 'active'); UI.toast('Suscripción activada.'); refresh(); } },
      { label: 'Reactivar', icon: 'rotate-ccw', hidden: o.status !== 'suspended', onClick: async () => { await A.setStatus(o.id, 'active'); UI.toast('Cuenta reactivada.'); refresh(); } },
      { label: 'Suspender', icon: 'ban', danger: true, hidden: o.status === 'suspended', onClick: async () => {
        if (await UI.confirm({ title: `Suspender ${o.name}`, message: 'Sus agentes dejarán de responder hasta reactivar la cuenta.', confirmLabel: 'Suspender', danger: true })) { await A.setStatus(o.id, 'suspended'); UI.toast('Cuenta suspendida.'); refresh(); }
      } },
    ]);
  });

  $('#export-subs').addEventListener('click', () => {
    U.download(`suscripciones-${new Date().toISOString().slice(0, 10)}.csv`, U.toCSV(table.filtered(), [
      { label: 'Empresa', key: 'name' }, { label: 'Plan', key: 'planName' }, { label: 'Estado', value: (r) => A.ORG_STATUS[r.status].label },
      { label: 'Renovación', value: (r) => (r.renew || '').slice(0, 10) }, { label: 'Uso cuota %', value: (r) => r.usagePct.toFixed(1) }, { label: 'Precio especial (EUR)', value: (r) => (r.metrics.special ? r.metrics.price : '') }, { label: 'MRR (EUR)', key: 'mrr' },
    ]), 'text/csv;charset=utf-8');
    UI.toast('Suscripciones exportadas.');
  });

  await refresh();
});
