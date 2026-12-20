/* Panel maestro — Planes (catálogo de suscripciones) */
Vestra.page(async () => {
  const V = Vestra; const U = V.utils; const UI = V.ui; const $ = U.$; const C = UI.C; const esc = U.esc; const f = U.fmt;
  const A = V.services.admin; const SUB = V.services.subscriptions;
  let plans = [];

  function card(p) {
    const hl = p.highlighted && p.active;
    return `<article data-id="${esc(p.id)}" class="${C.card.replace('border border-light-outline dark:border-dark-outline', hl ? 'border-2 border-light-primary dark:border-dark-primary' : 'border border-light-outline dark:border-dark-outline')} p-gutter-lg flex flex-col justify-between gap-gutter-lg ${p.active ? '' : 'opacity-60'}">
      <div class="flex flex-col gap-gutter-md">
        <div class="flex items-center justify-between gap-gutter-sm">
          <span class="font-headline text-headline-md ${C.text}">Plan ${esc(p.name)}</span>
          ${p.active ? UI.badge(`${p.customers} ${p.customers === 1 ? 'cliente' : 'clientes'}`, hl ? 'primary' : 'neutral', { mono: true }) : UI.badge('Archivado', 'neutral')}
        </div>
        ${hl ? `<div>${UI.badge('Recomendado', 'primary')}</div>` : ''}
        ${p.description ? `<p class="font-body text-body-sm ${C.muted}">${esc(p.description)}</p>` : ''}
        <div class="flex flex-col gap-1">
          <div class="flex items-baseline gap-1"><span class="font-headline text-headline-lg ${C.text} tabular-nums">${esc(f.eur(p.price))}</span><span class="font-body text-body-sm ${C.muted}">/ mes</span></div>
          ${p.price_yearly ? `<span class="${C.mono}">${esc(f.eur(p.price_yearly))} / año${p.price ? ` · ahorro ${Math.max(0, Math.round((1 - p.price_yearly / (p.price * 12)) * 100))}%` : ''}</span>` : ''}
          ${p.overage_price !== null && p.overage_price !== undefined ? `<span class="${C.mono}">Exceso: ${esc(f.eur(p.overage_price))} / 1.000 msgs</span>` : ''}
          ${p.trial_days ? `<span class="${C.mono}">Prueba gratis: ${p.trial_days} días</span>` : ''}
        </div>
        <ul class="flex flex-col gap-2 font-body text-body-sm ${C.muted}">${SUB.planFeatures(p).map((x) => `<li class="flex items-center gap-2"><i data-lucide="check" class="w-4 h-4 text-verde-estado shrink-0"></i> ${esc(x)}</li>`).join('')}</ul>
      </div>
      <div class="pt-gutter-base border-t border-light-outline dark:border-dark-outline flex items-center justify-between gap-gutter-sm">
        <span class="${C.mono}">MRR: ${esc(f.eur(p.mrr))}</span>
        <div class="flex items-center gap-gutter-sm">
          <button type="button" data-act="edit" class="inline-flex items-center gap-1 font-label text-label-sm text-light-primary dark:text-dark-primary hover:underline"><i data-lucide="pencil" class="w-3.5 h-3.5"></i>Editar precio y plan</button>
          <button type="button" data-act="more" aria-label="Más acciones" class="inline-flex items-center justify-center w-7 h-7 rounded ${C.muted} hover:bg-light-surface-subtle dark:hover:bg-dark-surface-subtle"><i data-lucide="more-horizontal" class="w-4 h-4"></i></button>
        </div>
      </div>
    </article>`;
  }

  async function load() {
    plans = await A.plans();
    const grid = $('#plans-grid');
    grid.className = `grid grid-cols-1 md:grid-cols-2 ${plans.length > 3 ? 'xl:grid-cols-4' : 'lg:grid-cols-3'} gap-gutter-lg items-stretch`;
    grid.innerHTML = plans.map(card).join('');
    UI.icons();
  }

  /** Formulario completo del plan. `copy` = duplicar a partir de otro plan */
  async function edit(p, copy = false) {
    const src = p || {};
    const editing = p && !copy;
    const r = await UI.modal({
      title: editing ? `Editar plan ${p.name}` : copy ? `Duplicar plan ${p.name}` : 'Crear nuevo plan', size: 'lg',
      description: editing && p.customers
        ? `${p.customers} ${p.customers === 1 ? 'cliente usa' : 'clientes usan'} este plan. Los nuevos límites se aplican al momento; el nuevo precio se cobrará desde su próxima renovación. En producción el precio también debe actualizarse en la pasarela de pagos.`
        : 'En producción el precio también debe crearse o actualizarse en la pasarela de pagos.',
      fields: [
        { name: 'name', label: 'Nombre del plan', value: copy ? `${src.name} (copia)` : src.name, required: true },
        { name: 'description', label: 'Descripción corta', value: src.description, placeholder: 'Ej. Para clínicas con varias sedes' },
        { name: 'price', label: 'Precio mensual (€)', type: 'number', min: 0, step: 1, value: src.price, required: true, half: true, mono: true },
        { name: 'price_yearly', label: 'Precio anual (€, opcional)', type: 'number', min: 0, step: 1, value: src.price_yearly ?? '', half: true, mono: true },
        { name: 'overage_price', label: 'Precio por 1.000 mensajes extra (€)', type: 'number', min: 0, step: 0.5, value: src.overage_price ?? '', half: true, mono: true },
        { name: 'trial_days', label: 'Días de prueba gratis', type: 'number', min: 0, step: 1, value: src.trial_days ?? '', half: true, mono: true },
        { name: 'max_messages', label: 'Mensajes / mes', type: 'number', min: 100, step: 100, value: src.max_messages, required: true, half: true, mono: true },
        { name: 'max_lines', label: 'Líneas (canales) en total', type: 'number', min: 1, step: 1, value: src.max_lines, required: true, half: true, mono: true },
        { name: 'max_agents', label: 'Agentes (vacío = ilimitado)', type: 'number', min: 1, step: 1, value: p ? src.max_agents ?? '' : '', half: true, mono: true },
        { name: 'storage_mb', label: 'Almacenamiento de documentos (MB)', type: 'number', min: 10, step: 10, value: src.storage_mb ?? 500, half: true, mono: true },
        ...[['whatsapp', 'WhatsApp'], ['messenger', 'Messenger (Facebook)'], ['instagram', 'Instagram']].map(([k, l]) => ({
          name: `ch_${k}`, label: `Incluye chatbot de ${l}`, type: 'checkbox', half: true,
          value: p ? (src.channel_types || ['whatsapp', 'messenger', 'instagram']).includes(k) : true,
        })),
        { name: 'extra', label: 'Extra destacado', value: src.extra, placeholder: 'Ej. Soporte dedicado' },
        { name: 'features', label: 'Ventajas adicionales (una por línea)', type: 'textarea', rows: 3, value: (src.features || []).join('\n'), placeholder: 'Onboarding guiado\nInformes mensuales' },
        { name: 'highlighted', label: 'Marcar como plan recomendado', type: 'checkbox', value: editing ? !!src.highlighted : false, hint: 'Se resalta en el catálogo y en la página de cambio de plan del cliente. Solo puede haber uno.' },
      ],
      submitLabel: editing ? 'Guardar cambios' : 'Crear plan',
      onSubmit: (v) => A.savePlan({ ...v, id: editing ? p.id : undefined }),
    });
    if (r !== null && r !== undefined && r !== false) { UI.toast(editing ? 'Plan actualizado.' : 'Plan creado.'); await load(); }
  }

  async function toggle(p) {
    if (p.active && !(await UI.confirm({ title: `Archivar plan ${p.name}`, message: 'No estará disponible para nuevas altas ni cambios de plan.', confirmLabel: 'Archivar' }))) return;
    try { await A.togglePlan(p.id); UI.toast(p.active ? 'Plan archivado.' : 'Plan restaurado.'); await load(); } catch (err) { UI.error(err); }
  }

  $('#plans-grid').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const p = plans.find((x) => x.id === b.closest('[data-id]').dataset.id);
    if (b.dataset.act === 'edit') return edit(p);
    if (b.dataset.act === 'more') {
      return V.layout.menu(b, [
        { label: 'Editar precio y plan', icon: 'pencil', onClick: () => edit(p) },
        { label: 'Duplicar plan', icon: 'copy', onClick: () => edit(p, true) },
        { label: 'Ver clientes del plan', icon: 'building-2', onClick: () => { location.href = `clientes.html?plan=${encodeURIComponent(p.id)}`; } },
        { label: p.active ? 'Archivar plan' : 'Restaurar plan', icon: p.active ? 'archive' : 'archive-restore', danger: p.active, onClick: () => toggle(p) },
      ]);
    }
  });
  $('#new-plan-btn').addEventListener('click', () => edit(null));

  const events = await A.events();
  const table = new V.DataTable({
    tbody: '#events-tbody', pageSize: 6,
    empty: { icon: 'repeat', title: 'Sin movimientos', text: 'Las altas, upgrades y bajas aparecerán aquí.' },
    render: (e) => `<tr class="${C.tr}">
      <td class="${C.td}"><a href="empresa.html?id=${encodeURIComponent(e.organization_id)}" class="font-body text-body-md ${C.text} hover:text-light-primary">${esc(e.org_name)}</a></td>
      <td class="${C.td}">${UI.badge(e.label, A.EVENT_TONE[e.type] || 'neutral')}</td>
      <td class="${C.td} ${C.mono}">${esc(f.date(e.created_at))}</td>
      <td class="${C.td} font-mono text-mono-sm ${e.impact > 0 ? 'text-success-text' : e.impact < 0 ? 'text-error' : C.muted} text-right tabular-nums">${e.impact ? `${e.impact > 0 ? '+' : '−'}${esc(f.eur(Math.abs(e.impact)))}` : '—'}</td>
    </tr>`,
  });
  table.setRows(events);
  await load();
});
