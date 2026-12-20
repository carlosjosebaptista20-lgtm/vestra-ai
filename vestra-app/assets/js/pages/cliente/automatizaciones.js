/* Panel del cliente — Automatizaciones.
 * Webhooks salientes hacia sistemas externos (CRM, etc.). Solo se guarda la configuración; el envío lo hará el servidor. */
Vestra.page(async () => {
  const V = Vestra; const U = V.utils; const UI = V.ui; const $ = U.$; const C = UI.C; const esc = U.esc;
  const A = V.services.automations;
  const canWrite = V.layout.guardWrite('automatizaciones', $('#new-flow-btn'));

  const table = new V.DataTable({
    tbody: '#flows-tbody', searchFields: ['name', 'trigger'],
    empty: { icon: 'workflow', title: 'Sin automatizaciones', text: 'Crea una para decidir qué eventos de tus agentes deben disparar procesos externos.' },
    render: (a) => {
      const st = A.status(a);
      return `<tr data-id="${esc(a.id)}" class="${C.tr}">
        <td class="py-gutter-base px-gutter-base font-body text-body-md ${C.text}">${esc(a.name)}</td>
        <td class="py-gutter-base px-gutter-base font-body text-body-sm ${C.muted}">${esc(a.trigger)}</td>
        <td class="py-gutter-base px-gutter-base font-mono text-mono-sm ${C.muted} max-w-[16rem] truncate" title="${esc(a.webhook_url)}">${esc(a.webhook_url || 'Sin configurar')}</td>
        <td class="py-gutter-base px-gutter-base text-right">${UI.badge(st.label, st.tone)}</td>
        <td class="py-gutter-base px-gutter-base text-right"><div class="inline-flex items-center gap-gutter-xs">
          <button type="button" data-act="toggle" role="switch" aria-checked="${a.enabled}" aria-label="${a.enabled ? 'Deshabilitar' : 'Habilitar'} ${esc(a.name)}" ${canWrite ? '' : 'disabled'} class="relative inline-flex h-5 w-9 items-center rounded-full ${a.enabled ? 'bg-light-primary dark:bg-dark-primary' : 'bg-light-outline-strong dark:bg-dark-outline-strong'} transition-colors duration-state-change disabled:opacity-50"><span class="inline-block h-4 w-4 rounded-full bg-white transform ${a.enabled ? 'translate-x-4' : 'translate-x-0.5'} transition-transform duration-state-change"></span></button>
          <button type="button" data-act="menu" aria-label="Acciones de ${esc(a.name)}" class="${C.btnIcon} border-0"><i data-lucide="more-horizontal" class="w-4 h-4 stroke-[1.75]"></i></button>
        </div></td>
      </tr>`;
    },
  });

  async function load() { table.setRows(await A.list()); }

  async function edit(a) {
    const r = await UI.modal({
      title: a ? 'Editar automatización' : 'Nueva automatización',
      description: 'Define el evento y la URL del webhook que lo recibirá. La ejecución se activará cuando el motor de automatizaciones esté conectado.',
      fields: [
        { name: 'name', label: 'Nombre', value: a?.name, required: true, placeholder: 'Ej. Alta de lead en CRM' },
        { name: 'trigger', label: 'Disparador', type: 'select', value: a?.trigger || A.TRIGGERS[0], options: A.TRIGGERS, required: true },
        { name: 'webhook_url', label: 'URL del webhook (https)', value: a?.webhook_url, placeholder: 'https://', mono: true, hint: 'Opcional por ahora. Se validará desde el backend al conectar.' },
        { name: 'enabled', label: 'Habilitada', type: 'checkbox', value: a ? a.enabled : true },
      ],
      submitLabel: a ? 'Guardar cambios' : 'Crear automatización',
      onSubmit: (v) => A.save({ ...v, id: a?.id }),
    });
    if (r) { UI.toast(a ? 'Automatización actualizada.' : 'Automatización creada (sin conectar).'); await load(); }
  }

  $('#flows-tbody').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-act]'); if (!btn) return;
    const a = table.rows.find((x) => x.id === btn.closest('tr').dataset.id);
    if (btn.dataset.act === 'toggle') {
      try { const r = await A.toggle(a.id); UI.toast(r.enabled ? 'Automatización habilitada. Se ejecutará cuando el motor esté conectado.' : 'Automatización deshabilitada.'); await load(); } catch (err) { UI.error(err); }
      return;
    }
    V.layout.menu(btn, [
      { label: 'Editar', icon: 'pencil', disabled: !canWrite, onClick: () => edit(a) },
      { label: 'Probar webhook', icon: 'send', onClick: () => UI.requiresIntegration('webhooks', 'Probar el webhook') },
      { label: 'Ver ejecuciones', icon: 'history', onClick: () => UI.requiresIntegration('webhooks', 'Consultar ejecuciones') },
      { label: 'Eliminar', icon: 'trash-2', danger: true, disabled: !canWrite, onClick: async () => {
        if (await UI.confirm({ title: `Eliminar "${a.name}"`, message: 'Esta acción no se puede deshacer.', confirmLabel: 'Eliminar', danger: true })) {
          try { await A.remove(a.id); UI.toast('Automatización eliminada.'); await load(); } catch (err) { UI.error(err); }
        } } },
    ]);
  });
  $('#new-flow-btn').addEventListener('click', () => edit(null));
  $('#integration-card').innerHTML = `<div class="grid grid-cols-1 md:grid-cols-2 gap-gutter-lg items-stretch"><article class="h-full ${C.card} p-gutter-lg flex flex-col gap-gutter-sm"><h3 class="font-title text-title-sm ${C.text}">Avisos y recordatorios</h3>
    <p class="${C.hint}">El aviso de cita o cliente nuevo y el recordatorio al cliente ya funcionan solos, sin configurar nada aquí.</p><a href="configuracion.html#avisos" class="${C.btnLink} mt-auto">Configurar avisos →</a></article>
    <article class="h-full ${C.card} p-gutter-lg flex flex-col gap-gutter-sm"><h3 class="font-title text-title-sm ${C.text}">Contrato previsto</h3>
    <p class="${C.hint}">Cada evento se enviará desde el backend (nunca desde el navegador) como POST firmado con <span class="font-mono text-mono-sm">organization_id</span>, tipo de evento y datos de la conversación. Las ejecuciones y errores se mostrarán aquí.</p></article></div>`;

  await load();
});
