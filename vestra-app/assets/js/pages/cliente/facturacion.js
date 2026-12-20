/* Panel del cliente — Plan y suscripción.
 * El navegador nunca maneja datos de tarjeta: el método de pago se gestionará en la pasarela (checkout / portal). */
Vestra.page(async () => {
  const V = Vestra; const U = V.utils; const UI = V.ui; const $ = U.$; const C = UI.C; const esc = U.esc; const f = U.fmt;
  const S = V.services.subscriptions;
  const canWrite = V.layout.guardWrite('facturacion', $('#change-plan-btn'));
  const ORG_STATUS = { active: ['Activo', 'success'], review: ['En revisión', 'warning'], trial: ['Prueba', 'info'], suspended: ['Suspendido', 'error'] };
  let sub = null;

  async function renderPlan() {
    sub = await S.current();
    const { org, plan, usage } = sub;
    const st = ORG_STATUS[org.status] || ['—', 'neutral'];
    const item = (label, value, mono = true) => `<div class="flex flex-col gap-1"><span class="font-label text-label-sm ${C.muted}">${esc(label)}</span><span class="${mono ? 'font-mono text-mono-md tabular-nums' : 'font-body text-body-md'} ${C.text}">${esc(value)}</span></div>`;
    $('#plan-card').innerHTML = `
      <div class="flex flex-col sm:flex-row sm:items-start justify-between gap-gutter-md">
        <div class="flex flex-col gap-gutter-xs">
          <div class="flex items-center gap-gutter-sm flex-wrap"><span class="font-headline text-headline-md ${C.text}">Plan ${esc(plan.name)}</span>${UI.badge(st[0], st[1])}</div>
          <p class="font-body text-body-sm ${C.muted}">Incluye ${esc(S.planFeatures(plan).join(', ').toLowerCase())}.</p>
        </div>
        <div class="text-left sm:text-right shrink-0">
          <span class="font-headline text-headline-lg ${C.text} tabular-nums">${sub.metrics.special && !sub.metrics.price && !org.addon_mrr ? 'Gratis' : esc(f.eur(sub.metrics.price + (org.addon_mrr || 0)))}</span>${sub.metrics.special && !sub.metrics.price && !org.addon_mrr ? '' : `<span class="font-body text-body-sm ${C.muted}"> / mes</span>`}
          ${sub.metrics.special ? `<p class="${C.mono}">${sub.metrics.price ? 'Precio especial' : 'Cuenta gratis'} · precio del plan <span class="line-through">${esc(f.eur(plan.price))}</span></p>` : ''}
          ${org.addon_mrr ? `<p class="${C.mono}">${esc(f.eur(sub.metrics.price))} + ${esc(f.eur(org.addon_mrr))} extra</p>` : ''}
        </div>
      </div>
      <div class="grid grid-cols-1 sm:grid-cols-3 gap-gutter-base pt-gutter-base border-t border-light-outline dark:border-dark-outline">
        ${item(org.status === 'trial' ? 'Fin de la prueba' : 'Próxima renovación', f.date(org.status === 'trial' ? org.trial_ends_at : org.renews_at))}
        ${item('Líneas WhatsApp', `${usage.lines} / ${usage.lineLimit}`)}
        ${item('Soporte', plan.support || (plan.id === 'pro' ? 'Email · 24 h' : plan.id === 'enterprise' ? 'Dedicado · SLA < 1 h' : 'Prioritario · SLA < 2 h'), false)}
      </div>`;
    const pm = org.payment_method;
    $('#card-label').textContent = pm ? `${pm.brand} •••• ${pm.last4}` : 'Sin método de pago';
    $('#card-exp').textContent = pm ? `Expira ${pm.exp} · Facturación automática` : 'Se añadirá al terminar la prueba';
    $('#billing-nif').textContent = org.tax_id ? `NIF: ${org.tax_id}` : 'NIF sin configurar';
    $('#usage-card').innerHTML = `<article class="lg:col-span-3 ${C.card} p-gutter-lg flex flex-col gap-gutter-base">
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-sm"><h2 class="font-headline text-headline-md ${C.text}">Uso del ciclo actual</h2>${V.session.can('estadisticas') ? `<a href="estadisticas.html" class="${C.btnLink}">Ver estadísticas</a>` : ''}</div>
      <div class="grid grid-cols-1 md:grid-cols-3 gap-gutter-lg">${UI.progress('Mensajes WhatsApp', usage.messages, usage.messageLimit)}${UI.progress('Agentes activos', usage.activeAgents, usage.agentLimit)}${UI.progress('Almacenamiento', usage.storage, usage.storageLimit, undefined, f.bytes)}</div>
    </article>`;
  }

  const table = new V.DataTable({
    tbody: '#invoices-tbody', sort: { key: 'issued_at', dir: 'desc' },
    empty: { icon: 'receipt', title: 'Sin facturas', text: 'Aparecerán aquí cuando se emita el primer cobro.' },
    render: (i) => `<tr data-id="${esc(i.id)}" class="${C.tr}">
      <td class="${C.td}"><span class="font-mono text-mono-sm ${C.text}">${esc(i.number)}</span></td>
      <td class="${C.td}"><span class="${C.mono}">${esc(f.date(i.issued_at))}</span></td>
      <td class="${C.td}"><span class="font-body text-body-sm ${C.text}">${esc(i.concept)}</span></td>
      <td class="${C.td}">${UI.statusBadge(S.PAYMENT_STATUS, i.status)}</td>
      <td class="${C.td} text-right"><span class="font-mono text-mono-md ${C.text} tabular-nums">${esc(f.eur2(i.amount))}</span></td>
      <td class="${C.td} text-right"><div class="inline-flex gap-gutter-xs">
        <button type="button" data-act="view" class="${C.btnSm}">Ver</button>
        <button type="button" data-act="download" aria-label="Descargar ${esc(i.number)}" class="${C.btnSm}"><i data-lucide="download" class="w-3.5 h-3.5 stroke-[1.75] inline"></i></button>
      </div></td>
    </tr>`,
  });

  $('#invoices-tbody').addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const inv = table.rows.find((r) => r.id === b.closest('tr').dataset.id);
    const html = S.invoiceHTML(inv, sub.org);
    if (b.dataset.act === 'download') { U.download(`${inv.number}.html`, html, 'text/html;charset=utf-8'); UI.toast('Factura descargada.'); return; }
    const w = window.open('', '_blank');
    if (!w) { UI.toast('El navegador bloqueó la ventana. Usa el botón de descarga.', 'warning'); return; }
    w.document.write(html); w.document.close();
  });

  $('#change-plan-btn').addEventListener('click', async () => {
    const plans = await S.plans();
    const cardFor = (p) => `<label class="relative flex flex-col gap-gutter-sm p-gutter-base rounded-lg border border-light-outline dark:border-dark-outline cursor-pointer has-[:checked]:border-light-primary has-[:checked]:bg-light-primary-container/40 dark:has-[:checked]:bg-dark-primary-container/40 transition-colors duration-state-change">
        <input type="radio" name="plan_id" value="${esc(p.id)}" ${p.id === sub.plan.id ? 'checked' : ''} class="absolute top-gutter-base right-gutter-base text-light-primary focus:ring-light-primary">
        <span class="font-title text-title-sm ${C.text}">${esc(p.name)} ${p.id === sub.plan.id ? UI.badge('Actual', 'primary') : ''}</span>
        <span><span class="font-headline text-headline-md ${C.text} tabular-nums">${esc(f.eur(p.price))}</span><span class="${C.hint}"> / mes</span></span>
        <ul class="flex flex-col gap-1">${S.planFeatures(p).map((x) => `<li class="flex gap-gutter-xs ${C.hint}"><i data-lucide="check" class="w-4 h-4 text-verde-estado shrink-0 stroke-[1.75]"></i>${esc(x)}</li>`).join('')}</ul>
      </label>`;
    const real = !V.session.isPlatformAdmin();
    const trial = sub.org.status === 'trial';
    const r = await UI.modal({
      title: trial ? 'Elige tu plan' : 'Cambiar de plan', size: 'xl',
      description: real
        ? 'Elige el plan que quieres. Recibiremos tu solicitud y te contactaremos para activarlo (el pago online llegará pronto). Tus datos se conservan.'
        : 'Como administrador de Vestra, el cambio se aplica al instante en esta empresa.',
      body: `<div class="grid grid-cols-1 md:grid-cols-3 gap-gutter-base">${plans.map(cardFor).join('')}</div>`,
      submitLabel: real ? 'Solicitar este plan' : 'Confirmar cambio',
      onSubmit: async (v) => S.changePlan(v.plan_id),
    });
    if (r && r.requested) UI.toast(`Solicitud del plan ${r.name} enviada. Te contactaremos para activarlo.`, 'success');
    else if (r) { UI.toast(`Ahora estás en el plan ${r.name}.`); await renderPlan(); }
  });

  $('#update-card-btn').addEventListener('click', () => UI.requiresIntegration('payments', 'Actualizar el método de pago'));
  if (!canWrite) $('#update-card-btn').hidden = true;

  await renderPlan();
  table.setRows(await S.invoices());
});
