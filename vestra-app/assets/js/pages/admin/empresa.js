/* Panel maestro — Detalle de empresa (?id=org_xxx) */
Vestra.page(async () => {
  const V = Vestra; const U = V.utils; const UI = V.ui; const $ = U.$; const C = UI.C; const esc = U.esc; const f = U.fmt;
  const A = V.services.admin;
  const id = U.qs('id');
  let org = id ? await A.organization(id) : null;
  if (!org) {
    $('main > div').innerHTML = `<div class="${C.card}">${UI.emptyState({ icon: 'building-2', title: 'Empresa no encontrada', text: 'El identificador no existe o fue eliminado.', action: `<a href="clientes.html" class="${C.btnPrimary} mt-gutter-sm">Volver a clientes</a>` })}</div>`;
    UI.icons(); return;
  }
  const PAY = V.services.subscriptions.PAYMENT_STATUS;

  async function render() {
    org = await A.organization(id);
    const m = org.metrics;
    const [agents, channels, payments, events, tickets, team] = await Promise.all([
      A.agents(), A.channels(), A.payments(), A.events(), A.tickets(), Promise.resolve(V.services._db().all('users').filter((u) => u.organization_id === id)),
    ]);
    const oa = agents.filter((a) => a.organization_id === id);
    const oc = channels.filter((c) => c.organization_id === id);
    const op = payments.filter((p) => p.organization_id === id);
    const last = op[0];
    const all = await A.organizations();
    const avgMargin = all.filter((o) => o.metrics.mrr).reduce((s, o, _, arr) => s + o.metrics.marginPct / arr.length, 0);
    document.title = `${org.name} · Vestra AI`;

    $('#org-header').innerHTML = `
      <div class="flex flex-col gap-gutter-xs">
        <div class="flex items-center gap-gutter-sm">
          <a href="clientes.html" class="font-label text-label-sm ${C.muted} hover:text-light-primary">Clientes</a>
          <span class="text-light-on-surface-disabled dark:text-dark-on-surface-disabled">/</span>
          <span class="font-label text-label-sm text-light-primary dark:text-dark-primary">${esc(org.id)}</span>
        </div>
        <div class="flex flex-wrap items-center gap-gutter-md">
          <h1 class="font-headline text-display-lg-mobile lg:text-display-lg ${C.text}">${esc(org.name)}</h1>
          ${UI.statusBadge(A.ORG_STATUS, org.status)}${UI.badge(`Plan ${m.plan.name}`, 'primary')}
        </div>
        <p class="font-body text-body-md ${C.muted} max-w-prose text-pretty">${esc([org.domain, `Sector ${org.sector}`, `Alta desde ${f.date(org.created_at)}`, `Contacto: ${org.contact_name}`].filter(Boolean).join(' · '))}</p>
      </div>
      <div class="flex flex-wrap items-center gap-gutter-md shrink-0">
        <button type="button" id="support-btn" class="${C.btnSecondary}" ${org.status === 'suspended' ? 'disabled title="Reactiva la cuenta para acceder"' : ''}><i data-lucide="external-link" class="w-4 h-4 stroke-[1.75]"></i>Acceder como cliente</button>
        <button type="button" id="quota-btn" class="${C.btnPrimary}"><i data-lucide="sliders-horizontal" class="w-4 h-4 stroke-[1.75]"></i>Ajustar cuota</button>
        <button type="button" id="more-btn" aria-label="Más acciones" class="${C.btnIcon} w-10 h-10"><i data-lucide="more-horizontal" class="w-4 h-4 stroke-[1.75]"></i></button>
      </div>`;

    const usageTone = m.usagePct >= 90 ? 'error' : m.usagePct >= 75 ? 'warning' : 'primary';
    $('#kpis').innerHTML = [
      UI.kpiCard({ label: 'MRR de la cuenta', value: m.mrr ? f.eur(m.mrr) : '—', icon: 'credit-card', badge: last ? PAY[last.status].label : 'Sin facturas', badgeTone: last ? PAY[last.status].tone : 'neutral', note: `${m.special ? (m.price ? `Precio especial ${f.eur(m.price)}/mes · ` : 'Cuenta gratis · ') : ''}${org.status === 'trial' ? `Prueba hasta ${f.date(org.trial_ends_at)}` : `Renovación: ${f.date(org.renews_at)}`}` }),
      UI.kpiCard({ label: 'Consumo de mensajes', value: f.num(m.messages), icon: 'message-square', badge: `${Math.round(m.usagePct)}%`, badgeTone: usageTone, note: `Límite mensual: ${f.num(org.message_limit)}` }),
      UI.kpiCard({ label: 'Costo directo IA + Meta', value: f.eur(m.cost), icon: 'cpu', badge: `${f.compact(m.tokens)} tok`, badgeTone: 'neutral', note: `LLM ${f.eur(m.llm)} + Meta API ${f.eur(m.meta)} (estimado)` }),
      UI.kpiCard({ label: 'Margen de la cuenta', value: m.mrr ? f.pct(m.marginPct) : '—', icon: 'trending-up', badge: m.mrr ? `${f.eur(m.margin)} neto` : '', badgeTone: m.marginPct >= avgMargin ? 'success' : 'warning', note: m.mrr ? `${m.marginPct >= avgMargin ? 'Por encima' : 'Por debajo'} de la media (${f.pct(avgMargin)})` : 'Sin ingresos este ciclo' }),
    ].join('');

    const listCard = (title, rows, empty) => `<article class="${C.card} overflow-hidden flex flex-col">
      <div class="px-gutter-lg py-gutter-base border-b border-light-outline dark:border-dark-outline flex items-center justify-between"><h2 class="font-headline text-headline-md ${C.text}">${title}</h2></div>
      <div class="divide-y divide-light-outline dark:divide-dark-outline">${rows.length ? rows.join('') : `<p class="px-gutter-lg py-gutter-base ${C.hint}">${empty}</p>`}</div></article>`;
    $('#org-assets').innerHTML =
      listCard(`Líneas de WhatsApp (${oc.length} / ${m.plan.max_lines})`, oc.map((c) => `<div class="px-gutter-lg py-gutter-base flex items-center justify-between gap-gutter-md">
        <div class="flex flex-col min-w-0"><span class="font-mono text-mono-md ${C.text} tabular-nums">${esc(c.number)}</span><span class="font-body text-body-sm ${C.muted} truncate">${esc(c.label)}</span></div>
        ${UI.statusBadge(V.services.channels.STATUS, c.status)}</div>`), 'Sin líneas registradas.') +
      listCard(`Agentes de IA (${m.activeAgents} activos / ${oa.length})`, oa.map((a) => `<div data-agent="${esc(a.id)}" class="px-gutter-lg py-gutter-base flex items-center justify-between gap-gutter-md">
        <div class="flex flex-col min-w-0"><span class="font-body text-body-md ${C.text} truncate">${esc(a.name)}</span><span class="${C.mono}">${f.num(a.messages || 0)} msgs · ${a.resolution ? f.pct(a.resolution) : '—'} resolución</span></div>
        <div class="flex items-center gap-gutter-sm shrink-0">${UI.statusBadge(V.services.agents.STATUS, a.status)}
        ${a.status === 'active' ? `<button type="button" data-pause class="${C.btnSm}">Pausar</button>` : ''}</div></div>`), 'Sin agentes creados.');

    $('#org-extra').innerHTML =
      listCard('Facturas recientes', op.slice(0, 5).map((p) => `<div class="px-gutter-lg py-gutter-base flex items-center justify-between gap-gutter-md">
        <div class="flex flex-col"><span class="font-mono text-mono-sm ${C.text}">${esc(p.number)}</span><span class="${C.hint}">${esc(f.date(p.issued_at))} · ${esc(p.concept)}</span></div>
        <div class="flex items-center gap-gutter-sm"><span class="font-mono text-mono-md ${C.text} tabular-nums">${esc(f.eur2(p.amount))}</span>${UI.statusBadge(PAY, p.status)}</div></div>`), 'Sin facturas (cuenta en prueba).') +
      listCard('Actividad y soporte', [
        ...tickets.filter((t) => t.organization_id === id).map((t) => `<a href="soporte.html?id=${encodeURIComponent(t.id)}" class="px-gutter-lg py-gutter-base flex items-center justify-between gap-gutter-md hover:bg-light-surface-secondary dark:hover:bg-dark-surface-subtle"><div class="flex flex-col min-w-0"><span class="font-body text-body-sm ${C.text} truncate">${esc(t.number)} · ${esc(t.subject)}</span><span class="${C.mono}">Ticket · ${esc(f.date(t.created_at))}</span></div>${UI.statusBadge(A.TICKET_STATUS, t.status)}</a>`),
        ...events.filter((e) => e.organization_id === id).slice(0, 5).map((e) => `<div class="px-gutter-lg py-gutter-base flex items-center justify-between gap-gutter-md"><div class="flex flex-col"><span class="font-body text-body-sm ${C.text}">${esc(e.label)}</span><span class="${C.mono}">Suscripción · ${esc(f.date(e.created_at))}</span></div>${e.impact ? UI.badge(`${e.impact > 0 ? '+' : ''}${f.eur(e.impact)}`, e.impact > 0 ? 'success' : 'neutral', { mono: true }) : ''}</div>`),
        `<div class="px-gutter-lg py-gutter-base flex flex-col gap-1"><span class="font-label text-label-sm ${C.muted}">Usuarios de la organización</span>${team.map((u) => `<span class="font-body text-body-sm ${C.text}">${esc(u.name)} <span class="${C.mono}">${esc(u.email)} · ${esc(V.session.ROLES[u.role].label)}${u.status === 'invited' ? ' · invitación pendiente' : ''}</span></span>`).join('')}</div>`,
      ], '');
    bind();
    UI.icons();
  }

  function bind() {
    $('#support-btn').addEventListener('click', () => V.adminActions.enterSupport(org));
    $('#quota-btn').addEventListener('click', async () => {
      const r = await UI.modal({
        title: 'Ajustar cuota', description: `Plan ${org.metrics.plan.name}: ${f.num(org.metrics.plan.max_messages)} mensajes incluidos. Uso actual: ${f.num(org.metrics.messages)}.`,
        fields: [
          { name: 'message_limit', label: 'Límite mensual de mensajes', type: 'number', min: 100, step: 100, value: org.message_limit, required: true, half: true, mono: true },
          { name: 'addon_mrr', label: 'Add-on mensual (€)', type: 'number', min: 0, step: 5, value: org.addon_mrr || 0, half: true, mono: true, hint: 'Se suma al MRR de la cuenta.' },
        ],
        submitLabel: 'Aplicar ajuste', onSubmit: (v) => A.adjustQuota(org.id, v),
      });
      if (r) { UI.toast('Cuota actualizada y registrada en auditoría.'); render(); }
    });
    $('#more-btn').addEventListener('click', (e) => V.layout.menu(e.currentTarget, [
      { label: 'Cambiar de plan', icon: 'layers', onClick: changePlan },
      { label: 'Precio especial / gratis', icon: 'badge-percent', onClick: async () => { if (await V.adminActions.specialPrice(org)) render(); } },
      { label: org.status === 'trial' ? 'Días de prueba' : 'Poner en prueba gratis', icon: 'hourglass', hidden: org.status === 'suspended', onClick: async () => { if (await V.adminActions.trialDays(org)) render(); } },
      { label: 'Editar datos', icon: 'pencil', onClick: editOrg },
      { label: 'Crear ticket de soporte', icon: 'life-buoy', onClick: () => { location.href = `soporte.html?nuevo=${encodeURIComponent(org.id)}`; } },
      { label: 'Activar cuenta', icon: 'check-circle-2', hidden: org.status === 'active', onClick: () => setStatus('active') },
      { label: 'Marcar en revisión', icon: 'alert-triangle', hidden: org.status === 'review' || org.status === 'suspended', onClick: () => setStatus('review') },
      { label: 'Suspender cuenta', icon: 'ban', danger: true, hidden: org.status === 'suspended', onClick: () => setStatus('suspended') },
    ]));
    U.$$('[data-pause]').forEach((b) => b.addEventListener('click', async () => {
      const aid = b.closest('[data-agent]').dataset.agent;
      if (await UI.confirm({ title: 'Pausar agente', message: 'El agente dejará de responder en la cuenta del cliente. Quedará registrado en auditoría.', confirmLabel: 'Pausar' })) {
        await A.setAgentStatus(aid, 'paused'); UI.toast('Agente pausado.'); render();
      }
    }));
  }

  async function changePlan() {
    const plans = (await A.plans()).filter((p) => p.active);
    const r = await UI.modal({
      title: 'Cambiar de plan', description: `Plan actual: ${org.metrics.plan.name}.`,
      fields: [{ name: 'plan_id', label: 'Nuevo plan', type: 'select', value: org.plan_id, options: plans.map((p) => ({ value: p.id, label: `${p.name} · ${f.eur(p.price)}/mes` })) }],
      submitLabel: 'Cambiar plan', onSubmit: (v) => A.changePlan(org.id, v.plan_id),
    });
    if (r) { UI.toast('Plan actualizado.'); render(); }
  }

  async function editOrg() {
    const r = await UI.modal({
      title: 'Editar empresa', size: 'lg',
      fields: [
        { name: 'name', label: 'Nombre', value: org.name, required: true },
        { name: 'domain', label: 'Dominio', value: org.domain, half: true, mono: true },
        { name: 'sector', label: 'Sector', type: 'select', value: org.sector, options: A.SECTORS, half: true },
        { name: 'contact_name', label: 'Contacto', value: org.contact_name, half: true },
        { name: 'contact_email', label: 'Email de contacto', type: 'email', value: org.contact_email, half: true },
      ],
      submitLabel: 'Guardar', onSubmit: (v) => A.updateOrganization(org.id, v),
    });
    if (r) { UI.toast('Datos actualizados.'); render(); }
  }

  async function setStatus(status) {
    const msgs = {
      suspended: ['Suspender cuenta', 'Sus agentes dejarán de responder y el equipo del cliente no podrá operar. El MRR deja de contabilizarse.'],
      active: ['Activar cuenta', 'La cuenta vuelve a operar con normalidad.'],
      review: ['Marcar en revisión', 'Indica que la cuenta necesita revisión de cuota o pago.'],
    };
    if (await UI.confirm({ title: msgs[status][0], message: msgs[status][1], confirmLabel: msgs[status][0], danger: status === 'suspended' })) {
      await A.setStatus(org.id, status); UI.toast('Estado actualizado.'); render();
    }
  }

  await render();
});
