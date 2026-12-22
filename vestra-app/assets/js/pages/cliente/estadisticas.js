/* Panel del cliente — Estadísticas y consumo: mensajes, conversaciones y resolución reales de la empresa.
 * Tokens y horas ahorradas son estimaciones (así se indica en cada tarjeta). */
Vestra.page(async () => {
  const V = Vestra; const U = V.utils; const UI = V.ui; const $ = U.$; const C = UI.C; const esc = U.esc; const f = U.fmt;
  let period = '30d'; let stats = null;
  const settings = V.services._db().getObject('settings');
  // El modelo lo decide el servidor (agent-chat); aquí solo se muestra el configurado por el administrador
  const model = settings.ai_default_model || 'IA de Vestra';

  const table = new V.DataTable({
    tbody: '#agents-tbody', pageSize: 10,
    empty: { icon: 'bot', title: 'Sin agentes', text: 'Crea agentes para ver su consumo.' },
    render: (a) => `<tr class="${C.tr}">
      <td class="${C.tdSm}"><div class="flex flex-col"><span class="font-body text-body-md ${C.text}">${esc(a.name)}</span><span class="${C.mono}">${esc(V.services.agents.STATUS[a.status].label)}</span></div></td>
      <td class="${C.tdSm}"><span class="${C.mono}">${esc(a.model || model)}</span></td>
      <td class="${C.tdSm}"><span class="font-mono text-mono-md ${C.text} tabular-nums">${esc(f.num(a.messages || 0))}</span></td>
      <td class="${C.tdSm}"><span class="font-mono text-mono-md ${C.text} tabular-nums">${esc(f.compact((a.messages || 0) * V.services.COST.tokensPerMessage))}</span></td>
      <td class="${C.tdSm}">${a.resolution ? UI.badge(f.pct(a.resolution), a.resolution >= 90 ? 'success' : 'primary', { mono: true }) : `<span class="${C.mono}">—</span>`}</td>
    </tr>`,
  });

  async function render() {
    stats = await V.services.analytics.client(period);
    const k = stats.kpis;
    const sub = await V.services.subscriptions.current();
    const d = UI.deltaBadge(k.messagesDelta);
    $('#kpis').innerHTML = [
      UI.kpiCard({ label: 'Mensajes procesados', value: f.num(k.messages), icon: 'message-square', badge: d.text, badgeTone: d.tone, note: 'Entrantes + respuestas del periodo' }),
      UI.kpiCard({ label: 'Tokens consumidos (est.)', value: f.compact(k.tokens), icon: 'cpu', note: `${V.services.COST.tokensPerMessage} tokens medios por mensaje` }),
      UI.kpiCard({ label: 'Resolución IA', value: f.pct(k.resolution), icon: 'check-circle-2', badge: UI.deltaBadge(k.resolutionDelta, { suffix: ' pts' }).text, badgeTone: UI.deltaBadge(k.resolutionDelta).tone, note: `${f.num(k.aiClosed)} conversaciones cerradas por IA` }),
      UI.kpiCard({ label: 'Horas de equipo ahorradas', value: f.dec(k.savedHours), icon: 'clock', iconTone: 'tertiary', note: `≈ ${f.eur(k.savedEur)} a 15 €/h (estimación: 1,5 min por respuesta)` }),
    ].join('');
    const p = V.chart.palette();
    V.chart.line($('#chart'), {
      labels: stats.labels, height: 224,
      series: [
        { name: 'Respuestas IA', values: stats.days.map((x) => x.responses), color: p.primary },
        { name: 'Entrantes', values: stats.days.map((x) => x.incoming), color: p.azul, width: 1.75 },
      ],
    });
    const u = sub.usage;
    $('#quotas').innerHTML = [
      UI.progress('Mensajes del mes', u.messages, u.messageLimit),
      UI.progress('Agentes activos', u.activeAgents, u.agentLimit),
      UI.progress('Canales', u.lines, u.lineLimit),
      UI.progress('Almacenamiento de documentos', u.storage, u.storageLimit, undefined, f.bytes),
    ].join('');
    const o = sub.org;
    $('#renewal-note').textContent = o.status === 'trial' && o.trial_ends_at ? `Plan ${sub.plan.name} · Prueba gratis hasta el ${f.date(o.trial_ends_at)}`
      : o.renews_at ? `Plan ${sub.plan.name} · Renovación el ${f.date(o.renews_at)}` : `Plan ${sub.plan.name}`;
    $('#autorecharge').textContent = sub.org.addon_mrr ? `Paquete extra contratado · ${f.eur(sub.org.addon_mrr)}/mes` : 'Sin paquetes extra contratados';
    table.setRows([...stats.agents].sort((a, b) => (b.messages || 0) - (a.messages || 0)));
    UI.icons();
  }

  U.$$('[data-period]').forEach((b) => b.addEventListener('click', () => { UI.setPill(b.parentElement, b); period = b.dataset.period; render(); }));
  UI.setPill($('[data-period="30d"]').parentElement, $('[data-period="30d"]'));
  if (!V.session.can('facturacion')) { const a = $('a[href="facturacion.html"]'); if (a) a.hidden = true; }

  $('#export-report').addEventListener('click', () => {
    const csv = U.toCSV(stats.days, [
      { label: 'Fecha', value: (r) => r.date.slice(0, 10) }, { label: 'Conversaciones', key: 'conv' }, { label: 'Resueltas IA', key: 'ai' },
      { label: 'Derivadas', key: 'handoff' }, { label: 'Mensajes entrantes', key: 'incoming' }, { label: 'Respuestas IA', key: 'responses' },
    ]);
    U.download(`estadisticas-${period}-${new Date().toISOString().slice(0, 10)}.csv`, csv, 'text/csv;charset=utf-8');
    UI.toast('Informe exportado.');
  });

  await render();
  V.on('theme:changed', render);
});
