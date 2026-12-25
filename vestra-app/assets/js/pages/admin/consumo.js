/* Panel maestro — Consumo de IA.
 * Arriba: gasto REAL en OpenAI (tokens que el servidor registra en cada respuesta del agente) y aviso de saldo.
 * Abajo: las estimaciones por mensajes de siempre (cuota de cada plan). */
Vestra.page(async () => {
  const V = Vestra; const U = V.utils; const UI = V.ui; const $ = U.$; const C = UI.C; const esc = U.esc; const f = U.fmt;
  const A = V.services.admin;

  /* ---------------- Gasto real en OpenAI ---------------- */
  const usd = (n) => { const v = Number(n) || 0; return `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: v && v < 1 ? 4 : 2 })}`; };
  const monthStart = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1).toISOString(); };
  const host = document.createElement('div');
  host.className = 'flex flex-col gap-gutter-lg';
  $('#kpis').before(host);

  async function renderReal() {
    let r;
    try { r = await A.aiUsage(monthStart()); } catch (e) {
      host.innerHTML = `<section class="${C.card} p-gutter-lg"><p class="${C.hint}">${esc(e.message)}</p></section>`;
      return;
    }
    const b = r.budget || {}; const t = r.totals || {};
    const priced = b.price_in_per_m != null && b.price_out_per_m != null;
    const hasBalance = b.balance_usd != null && Number(b.balance_usd) > 0;
    const spentSince = Number(b.spent_since) || 0;
    const left = hasBalance ? Number(b.balance_usd) - spentSince : null;
    const usedPct = hasBalance ? Math.min(100, (spentSince / Number(b.balance_usd)) * 100) : 0;
    // Ritmo: gasto medio diario de los últimos 7 días (o desde el primer uso, si es más reciente)
    const daysObserved = b.first_at ? Math.min(7, Math.max(1, (Date.now() - Date.parse(b.first_at)) / 86400000)) : 7;
    const perDay = (Number(b.spent_7d) || 0) / daysObserved;
    const daysLeft = hasBalance && perDay > 0 ? Math.max(0, Math.floor(left / perDay)) : null;
    const tone = !hasBalance ? 'neutral' : usedPct >= 100 ? 'error' : usedPct >= (b.alert_pct || 80) ? 'warning' : 'success';
    const recentNoCredit = b.out_of_credit_at && Date.now() - Date.parse(b.out_of_credit_at) < 86400000;
    const tokens = (Number(t.prompt) || 0) + (Number(t.completion) || 0);

    const alerts = [];
    if (recentNoCredit) alerts.push(['error', `OpenAI rechazó respuestas por saldo o límite el ${f.datetime(b.out_of_credit_at)}. Revisa tu cuenta de OpenAI.`]);
    if (!priced) alerts.push(['warning', 'Configura los precios de tu modelo para ver el gasto en dólares (pulsa «Saldo y precios»).']);
    if (!hasBalance) alerts.push(['info', 'Apunta el saldo que cargaste en OpenAI para recibir un aviso antes de que se acabe.']);
    const alertBox = (tn, txt) => `<div class="flex items-start gap-gutter-sm rounded border px-gutter-md py-gutter-sm font-body text-body-sm ${tn === 'error' ? 'border-error bg-error-soft text-error' : tn === 'warning' ? 'border-warning bg-warning-soft text-light-on-surface' : 'border-light-outline dark:border-dark-outline bg-light-surface-secondary dark:bg-dark-surface-subtle ' + C.muted}"><i data-lucide="${tn === 'info' ? 'info' : 'alert-triangle'}" class="w-4 h-4 mt-0.5 shrink-0"></i><span>${esc(txt)}</span></div>`;

    const rows = (r.by_org || []);
    const totalCost = Number(t.cost) || 0;
    host.innerHTML = `
      <section aria-label="Gasto real en OpenAI" class="${C.card} overflow-hidden">
        <div class="flex flex-wrap items-start justify-between gap-gutter-md p-gutter-lg border-b border-light-outline dark:border-dark-outline">
          <div class="flex flex-col gap-1">
            <h2 class="font-headline text-headline-md ${C.text}">Gasto real en OpenAI</h2>
            <p class="${C.hint}">Tokens que tus agentes han usado de verdad este mes, por empresa. Lo registra el servidor en cada respuesta.</p>
          </div>
          <button type="button" data-budget class="${C.btnSecondary}"><i data-lucide="wallet" class="w-4 h-4"></i><span>Saldo y precios</span></button>
        </div>
        <div class="p-gutter-lg flex flex-col gap-gutter-lg">
          ${alerts.length ? `<div class="flex flex-col gap-gutter-sm">${alerts.map(([a, b2]) => alertBox(a, b2)).join('')}</div>` : ''}
          <div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-gutter-lg items-stretch">
            ${UI.kpiCard({ label: 'Gasto este mes', value: priced ? usd(totalCost) : '—', icon: 'dollar-sign', note: priced ? `${f.num(t.calls || 0)} llamadas a OpenAI` : 'Faltan los precios del modelo' })}
            ${UI.kpiCard({ label: 'Tokens reales (mes)', value: f.compact(tokens), icon: 'cpu', note: `Entrada ${f.compact(t.prompt || 0)} · salida ${f.compact(t.completion || 0)}` })}
            ${UI.kpiCard({ label: 'Saldo restante (aprox.)', value: hasBalance ? usd(Math.max(0, left)) : '—', icon: 'wallet', iconTone: 'tertiary', badge: hasBalance ? f.pct(usedPct, 0) : 'Sin saldo apuntado', badgeTone: tone, note: hasBalance ? `Gastado ${usd(spentSince)} de ${usd(b.balance_usd)} desde el ${f.date(b.balance_since)}` : 'Apunta tu última recarga' })}
            ${UI.kpiCard({ label: 'Al ritmo actual', value: daysLeft == null ? '—' : daysLeft > 365 ? '+1 año' : `${f.num(daysLeft)} días`, icon: 'hourglass', badge: perDay ? `${usd(perDay)}/día` : 'Sin datos', badgeTone: daysLeft != null && daysLeft < 7 ? 'error' : daysLeft != null && daysLeft < 15 ? 'warning' : 'neutral', note: 'Calculado con el gasto de los últimos 7 días' })}
          </div>
          ${hasBalance ? `<div class="flex flex-col gap-1"><div class="h-2 rounded-full bg-light-surface-subtle dark:bg-dark-surface-subtle overflow-hidden"><div class="h-full rounded-full ${tone === 'error' ? 'bg-error' : tone === 'warning' ? 'bg-warning' : 'bg-light-primary dark:bg-dark-primary'}" style="width:${usedPct.toFixed(1)}%"></div></div><span class="${C.hint}">Te avisaremos en la campana al ${esc(b.alert_pct || 80)} % y al 100 %.</span></div>` : ''}
        </div>
        <div class="overflow-x-auto border-t border-light-outline dark:border-dark-outline">
          <table class="w-full text-left border-collapse">
            <thead><tr class="border-b border-light-outline dark:border-dark-outline bg-light-surface-secondary dark:bg-dark-surface-subtle">
              <th class="${C.th}">Empresa</th><th class="${C.th} text-right">Llamadas</th><th class="${C.th} text-right">Tokens</th><th class="${C.th} text-right">Gasto (USD)</th><th class="${C.th} text-right">% del gasto</th>
            </tr></thead>
            <tbody class="divide-y divide-light-outline dark:divide-dark-outline">
              ${rows.length ? rows.map((o) => `<tr ${o.id ? `data-id="${esc(o.id)}"` : ''} class="${C.tr} ${o.id ? 'cursor-pointer' : ''}">
                <td class="${C.td} font-body text-body-md ${C.text}">${esc(o.name)}</td>
                <td class="${C.td} text-right font-mono text-mono-sm ${C.muted} tabular-nums">${esc(f.num(o.calls))}</td>
                <td class="${C.td} text-right font-mono text-mono-sm ${C.text} tabular-nums">${esc(f.compact(o.tokens))}</td>
                <td class="${C.td} text-right font-mono text-mono-sm ${C.text} tabular-nums">${priced ? esc(usd(o.cost)) : '—'}</td>
                <td class="${C.td} text-right">${UI.badge(f.pct(totalCost ? (Number(o.cost) / totalCost) * 100 : tokens ? (o.tokens / tokens) * 100 : 0, 0), 'neutral', { mono: true })}</td>
              </tr>`).join('') : `<tr><td colspan="5" class="${C.td} ${C.hint} text-center">Aún no hay consumo este mes. Aparecerá cuando tus agentes respondan.</td></tr>`}
            </tbody>
          </table>
        </div>
      </section>`;
    host.querySelectorAll('tr[data-id]').forEach((tr) => tr.addEventListener('click', () => { location.href = `empresa.html?id=${encodeURIComponent(tr.dataset.id)}`; }));
    host.querySelector('[data-budget]').addEventListener('click', () => editBudget(b));
    if (window.lucide) window.lucide.createIcons();
  }

  async function editBudget(b) {
    const today = new Date().toISOString().slice(0, 10);
    const r = await UI.modal({
      title: 'Saldo y precios de OpenAI',
      description: 'OpenAI no deja consultar tu saldo desde fuera. Apunta lo que cargaste y desde cuándo, y Vestra te avisará según lo que gasten tus agentes. Los precios están en la página de precios de OpenAI para tu modelo.',
      fields: [
        { name: 'price_in_per_m', label: 'Precio entrada (USD / 1M tokens)', type: 'number', min: 0, step: 0.0001, value: b.price_in_per_m ?? '', half: true, mono: true },
        { name: 'price_out_per_m', label: 'Precio salida (USD / 1M tokens)', type: 'number', min: 0, step: 0.0001, value: b.price_out_per_m ?? '', half: true, mono: true },
        { name: 'balance_usd', label: 'Saldo cargado en OpenAI (USD)', type: 'number', min: 0, step: 0.01, value: b.balance_usd ?? '', half: true, mono: true, hint: 'Vacío = sin aviso de saldo.' },
        { name: 'balance_since', label: 'Fecha de esa recarga', type: 'date', value: b.balance_since ? String(b.balance_since).slice(0, 10) : today, half: true },
        { name: 'alert_pct', label: 'Avisarme al (%)', type: 'number', min: 10, max: 100, step: 1, value: b.alert_pct || 80, half: true, mono: true },
      ],
      submitLabel: 'Guardar',
      onSubmit: async (v) => { await A.saveAiBudget(v); return true; },
    });
    if (!r) return;
    UI.toast('Saldo y precios guardados.');
    renderReal();
  }

  await renderReal();

  /* ---------------- Mensajes reales del mes por empresa (cuota de los planes); tokens por empresa estimados ---------------- */
  const orgs = (await A.organizations()).map((o) => ({ ...o, planName: o.metrics.plan.name, messages: o.metrics.messages, usagePct: o.metrics.usagePct, tokens: o.metrics.tokens }));
  const models = await A.models();
  const msgs = orgs.reduce((s, o) => s + o.messages, 0);
  const tokens = orgs.reduce((s, o) => s + o.tokens, 0);
  const agents = (await A.agents()).filter((a) => a.status === 'active');
  const over = orgs.filter((o) => o.usagePct >= 80);

  $('#kpis').innerHTML = [
    UI.kpiCard({ label: 'Mensajes procesados (mes)', value: f.compact(msgs), icon: 'message-square', note: `Entrantes + respuestas IA · ${orgs.length} organizaciones` }),
    UI.kpiCard({ label: 'Tokens estimados', value: f.compact(tokens), icon: 'cpu', note: `${V.services.COST.tokensPerMessage} tokens medios por mensaje (los reales, arriba)` }),
    UI.kpiCard({ label: 'Agentes activos', value: f.num(agents.length), icon: 'bot', iconTone: 'tertiary', note: `${f.num(Math.round(msgs / Math.max(1, agents.length)))} mensajes por agente` }),
    UI.kpiCard({ label: 'Cuentas con cuota ≥ 80 %', value: f.num(over.length), icon: 'gauge', badge: over.length ? 'Revisar' : 'OK', badgeTone: over.length ? 'warning' : 'success', note: over.map((o) => o.name).slice(0, 2).join(', ') || 'Ninguna cerca del límite' }),
  ].join('');

  $('#models-tbody').innerHTML = models.length ? models.map((m) => `<tr class="${C.tr}">
    <td class="${C.td} font-mono text-mono-md ${C.text}">${esc(m.tier)}</td>
    <td class="${C.td} font-body text-body-sm ${C.muted}">${esc(m.use)} · ${esc(f.num(m.calls))} llamadas</td>
    <td class="${C.td} font-mono text-mono-sm ${C.text} text-right tabular-nums">${esc(f.compact(m.tokens))}</td>
    <td class="${C.td} font-mono text-mono-sm ${C.text} text-right tabular-nums">${m.cost == null ? '—' : `$${m.cost.toFixed(2)}`}</td>
    <td class="${C.td} text-right">${UI.badge(f.pct(m.tokenShare * 100), 'neutral', { mono: true })}</td>
  </tr>`).join('') : `<tr><td colspan="5" class="${C.td} ${C.muted} text-center">Aún no hay llamadas a la IA en los últimos 30 días.</td></tr>`;
  const sec = $('#models-tbody').closest('section');
  sec.querySelector('h2').insertAdjacentHTML('afterend', `<p class="${C.hint}">Uso real por modelo en los últimos 30 días (lo registra el servidor en cada respuesta). El costo aparece al configurar los precios en «Saldo y precios».</p>`);

  const table = new V.DataTable({
    tbody: '#usage-tbody', search: '#usage-search', searchFields: ['name', 'planName'], sort: { key: 'messages', dir: 'desc' },
    onRowClick: (o) => { location.href = `empresa.html?id=${encodeURIComponent(o.id)}`; },
    render: (o) => `<tr data-id="${esc(o.id)}" class="${C.tr}">
      <td class="${C.td}"><span class="font-body text-body-md ${C.text}">${esc(o.name)}</span></td>
      <td class="${C.td}">${UI.badge(o.planName, 'primary')}</td>
      <td class="${C.td} text-right font-mono text-mono-sm ${C.text} tabular-nums">${esc(f.num(o.messages))} <span class="${C.muted}">/ ${esc(f.compact(o.message_limit))}</span></td>
      <td class="${C.td} text-right"><div class="flex items-center justify-end gap-gutter-sm"><div class="w-24 h-1.5 rounded-full bg-light-surface-subtle dark:bg-dark-surface-subtle overflow-hidden"><div class="h-full rounded-full ${o.usagePct >= 90 ? 'bg-error' : o.usagePct >= 75 ? 'bg-warning' : 'bg-light-primary dark:bg-dark-primary'}" style="width:${Math.min(100, o.usagePct)}%"></div></div><span class="font-mono text-mono-sm ${C.text} tabular-nums w-12">${f.dec(o.usagePct)}%</span></div></td>
      <td class="${C.td} text-right font-mono text-mono-sm ${C.muted} tabular-nums">${esc(f.compact(o.tokens))}</td>
    </tr>`,
  });
  table.setRows(orgs);
});
