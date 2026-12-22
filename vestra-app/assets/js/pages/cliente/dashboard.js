/* Panel del cliente — Dashboard */
Vestra.page(async () => {
  const V = Vestra; const U = V.utils; const UI = V.ui; const f = U.fmt; const $ = U.$; const C = UI.C;
  const S = V.services;
  let period = '30d';

  const newBtn = $('#new-agent-btn');
  if (!V.session.can('agentes')) newBtn.hidden = true; else V.layout.guardWrite('agentes', newBtn);
  if (!V.session.can('conocimiento')) $('#kb-shortcut').hidden = true;

  async function renderStats() {
    const s = await S.analytics.client(period);
    const k = s.kpis;
    const label = { '7d': '7 días', '30d': '30 días', '90d': '90 días' }[period];
    const d1 = UI.deltaBadge(k.conversationsDelta); const d2 = UI.deltaBadge(k.resolutionDelta, { suffix: ' pts' }); const d4 = UI.deltaBadge(k.leadsDelta);
    $('#kpis').innerHTML = [
      UI.kpiCard({ label: 'Conversaciones totales', value: f.num(k.conversations), icon: 'messages-square', badge: d1.text, badgeTone: d1.tone, note: `Respecto a los ${label} anteriores` }),
      UI.kpiCard({ label: 'Resolución autónoma IA', value: f.pct(k.resolution), icon: 'cpu', badge: d2.text, badgeTone: d2.tone, note: `${f.num(k.aiClosed)} cerradas sin agente humano` }),
      UI.kpiCard({ label: 'Primera respuesta', value: k.firstResponse ? `${f.dec(k.firstResponse)} s` : '—', icon: 'zap', iconTone: 'tertiary', note: 'Latencia media de los agentes' }),
      UI.kpiCard({ label: 'Leads cualificados', value: f.num(k.leads), icon: 'user-check', badge: d4.text, badgeTone: d4.tone, note: 'Contactos nuevos del periodo' }),
    ].join('');
    V.chart.line($('#chart'), {
      labels: s.labels,
      series: [
        { name: 'Resueltas IA', values: s.days.map((d) => d.ai), color: V.chart.palette().primary },
        { name: 'Derivadas', values: s.days.map((d) => d.handoff), color: V.chart.palette().tertiary, width: 1.75 },
      ],
    });
    UI.icons();
  }

  U.$$('.period-btn').forEach((b) => b.addEventListener('click', () => { UI.setPill(b.parentElement, b); period = b.dataset.period; renderStats(); }));

  async function renderStatus() {
    const sub = await S.subscriptions.current();
    const channels = await S.channels.list();
    const docs = await S.knowledge.list();
    // Estado real: hay al menos un canal (WhatsApp, Messenger o Instagram) conectado
    const live = channels.filter((c) => c.status === 'connected');
    const waConnected = live.length > 0;
    const wa = waConnected ? 'connected' : 'not_connected';
    const pct = sub.usage.messageLimit ? Math.round((sub.usage.messages / sub.usage.messageLimit) * 100) : 0;
    const TYPE = { whatsapp: 'WhatsApp', messenger: 'Messenger', instagram: 'Instagram' };
    const types = [...new Set(live.map((c) => TYPE[c.type] || c.type))].join(', ');
    $('#status-banner').innerHTML = `
      <div class="flex items-center gap-gutter-md">
        <span class="w-2 h-2 rounded-full ${waConnected ? 'bg-verde-estado' : 'bg-warning'} shrink-0" aria-hidden="true"></span>
        <p class="font-body text-body-sm ${C.text}">${waConnected ? `${live.length === 1 ? '1 canal conectado' : `${live.length} canales conectados`} (${U.esc(types)})` : 'Ningún canal conectado todavía'} · ${channels.length} ${channels.length === 1 ? 'canal registrado' : 'canales registrados'}.
        ${V.session.can('canales') ? `<a href="canales.html" class="${C.btnLink}">Ver canales</a>` : ''}</p>
      </div>
      <span class="font-mono text-mono-sm ${C.muted} shrink-0 tabular-nums">Consumo mensual: ${pct}% de ${f.num(sub.usage.messageLimit)} msgs</span>`;
    const row = (label, value, tone = '') => `<div class="py-gutter-sm flex items-center justify-between gap-gutter-sm"><span class="font-body text-body-sm ${C.text}">${label}</span><span class="font-mono text-mono-sm ${tone || C.muted} tabular-nums">${value}</span></div>`;
    $('#ops-status').innerHTML = [
      row('Canales', `${live.length} / ${channels.length} · ${V.integrations.STATUS[wa].label.toLowerCase()}`, waConnected ? 'text-success-text' : 'text-warning'),
      row('Base de conocimiento', `${docs.length} archivos`),
      row('Agentes activos', `${sub.usage.activeAgents} / ${sub.usage.agentLimit ?? '∞'}`),
    ].join('');
    const badge = $('#ops-badge');
    badge.className = `inline-flex items-center gap-1.5 px-gutter-sm py-0.5 rounded-full font-label text-label-sm ${waConnected ? UI.TONES.success : UI.TONES.warning}`;
    badge.textContent = waConnected ? 'En línea' : 'Sin conectar';
  }

  async function renderRecent() {
    const tbody = $('#recent-tbody');
    if (!V.session.can('conversaciones')) { tbody.closest('section').hidden = true; return; }
    const list = (await S.conversations.list()).slice(0, 5);
    tbody.innerHTML = list.length ? list.map((c) => `
      <tr data-id="${U.esc(c.id)}" data-row-link tabindex="0" class="${C.tr}">
        <td class="${C.tdSm}"><div class="flex flex-col"><span class="font-body text-body-md ${C.text}">${U.esc(c.contact.name)}</span><span class="${C.mono}">${U.esc(c.contact.phone)}</span></div></td>
        <td class="${C.tdSm}"><span class="font-body text-body-md ${C.text}">${U.esc(c.agent.name)}</span></td>
        <td class="${C.tdSm}"><span class="font-body text-body-sm ${C.muted}">${U.esc(c.intent)}</span></td>
        <td class="${C.tdSm}">${UI.statusBadge(S.conversations.STATUS, c.status)}</td>
        <td class="${C.tdSm} text-right"><span class="${C.mono}">${U.esc(f.ago(c.updated_at))}</span></td>
      </tr>`).join('') : UI.emptyRow(5, { icon: 'message-circle', title: 'Aún no hay conversaciones', text: 'Aparecerán aquí cuando tus agentes empiecen a atender por WhatsApp.' });
    const open = (tr) => { location.href = `conversaciones.html?id=${encodeURIComponent(tr.dataset.id)}`; };
    tbody.onclick = (e) => { const tr = e.target.closest('tr[data-id]'); if (tr) open(tr); };
    tbody.onkeydown = (e) => { const tr = e.target.closest('tr[data-id]'); if (tr && e.key === 'Enter') open(tr); };
    UI.icons();
  }

  await Promise.all([renderStats(), renderStatus(), renderRecent()]);
  V.on('theme:changed', renderStats);
});
