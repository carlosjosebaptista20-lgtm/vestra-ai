/* Panel del cliente — Canales de WhatsApp.
 * Registrar un número guarda la línea como "Pendiente de conexión". La verificación real con Meta
 * (Embedded Signup, phone_number_id, token) se hará en el backend. */
Vestra.page(async () => {
  const V = Vestra; const U = V.utils; const UI = V.ui; const $ = U.$; const C = UI.C; const esc = U.esc;
  const CH = V.services.channels;
  const canWrite = V.layout.guardWrite('canales', $('#connect-btn'));
  let list = []; let agents = []; let limit = 0;

  function card(c) {
    const linked = agents.filter((a) => a.channel_id === c.id);
    return `<article data-id="${esc(c.id)}" class="h-full ${C.card} p-gutter-lg flex flex-col justify-between gap-gutter-md">
      <div class="flex flex-col gap-gutter-sm">
        <header class="flex items-center justify-between gap-gutter-sm">
          <span class="font-mono text-mono-md ${C.text} tabular-nums">${esc(c.number)}</span>
          ${UI.statusBadge(CH.STATUS, c.status)}
        </header>
        <p class="font-body text-body-sm ${C.muted}">${esc(c.label)}</p>
        <p class="font-body text-body-sm ${C.muted}">${linked.length ? `Agentes: <span class="${C.text}">${linked.map((a) => esc(a.name)).join(', ')}</span>` : 'Sin agentes asignados'}</p>
      </div>
      <footer class="pt-gutter-sm border-t border-light-outline dark:border-dark-outline flex items-center justify-between gap-gutter-sm">
        <span class="font-mono text-mono-sm ${C.muted}">Meta Cloud API</span>
        <div class="flex items-center gap-gutter-sm">
          <button type="button" data-act="config" class="font-label text-label-sm text-light-primary dark:text-dark-primary hover:underline">Configurar</button>
          <button type="button" data-act="menu" aria-label="Más acciones para ${esc(c.number)}" class="inline-flex items-center justify-center w-7 h-7 rounded ${C.muted} hover:bg-light-surface-subtle dark:hover:bg-dark-surface-subtle"><i data-lucide="more-horizontal" class="w-4 h-4 stroke-[1.75]"></i></button>
        </div>
      </footer>
    </article>`;
  }

  function render() {
    const grid = $('#channels-grid');
    grid.innerHTML = list.length ? list.map(card).join('') + (list.length < limit && canWrite ? `<button type="button" data-act="add" class="h-full min-h-40 rounded-lg border border-dashed border-light-outline-strong dark:border-dark-outline-strong ${C.muted} hover:border-light-primary hover:text-light-primary flex flex-col items-center justify-center gap-gutter-sm transition-colors duration-state-change"><i data-lucide="plus" class="w-5 h-5 stroke-[1.75]"></i><span class="font-label text-label-sm">Añadir número (${list.length}/${limit})</span></button>` : '')
      : `<div class="md:col-span-3 ${C.card}">${UI.emptyState({ icon: 'phone', title: 'Sin líneas de WhatsApp', text: 'Registra el número de WhatsApp Business de tu negocio para asignarlo a tus agentes.', action: canWrite ? `<button type="button" data-act="add" class="${C.btnPrimary} mt-gutter-sm">Añadir número</button>` : '' })}</div>`;
    UI.icons();
  }

  async function load() {
    [list, agents] = await Promise.all([CH.list(), V.services.agents.list()]);
    const sub = await V.services.subscriptions.current();
    limit = sub.usage.lineLimit;
    render();
  }

  async function add() {
    const r = await UI.modal({
      title: 'Añadir número de WhatsApp',
      description: 'Se registrará como pendiente de conexión. La verificación con Meta (WhatsApp Cloud API) se completa desde el backend cuando la integración esté activa.',
      fields: [
        { name: 'number', label: 'Número con prefijo internacional', placeholder: '+34 612 345 678', required: true, mono: true },
        { name: 'label', label: 'Uso de la línea', placeholder: 'Ej. Línea principal · Citas', required: true },
      ],
      submitLabel: 'Registrar número',
      onSubmit: (v) => CH.register(v),
    });
    if (r) { UI.toast('Número registrado. Pendiente de conexión con Meta.'); await load(); }
  }

  async function configure(c) {
    const linked = agents.filter((a) => a.channel_id === c.id);
    const r = await UI.modal({
      title: `Configurar ${c.number}`,
      body: `<div class="flex flex-col gap-gutter-sm">${UI.dl([
        ['Estado', UI.statusBadge(CH.STATUS, c.status)], ['Proveedor', esc(c.provider)], ['Registrada', esc(U.fmt.date(c.created_at))],
        ['Agentes asignados', linked.length ? linked.map((a) => esc(a.name)).join(', ') : 'Ninguno'],
      ])}${c.status === 'pending' ? `<p class="${C.hint}">Para recibir y enviar mensajes falta conectar la cuenta de WhatsApp Business con Meta. Esto se hará desde el backend (no se guardan tokens en el navegador).</p>` : ''}</div>`,
      fields: [{ name: 'label', label: 'Uso de la línea', value: c.label, required: true, disabled: !canWrite }],
      submitLabel: canWrite ? 'Guardar' : undefined,
      onSubmit: canWrite ? (v) => CH.update(c.id, v) : undefined,
    });
    if (r && canWrite) { UI.toast('Línea actualizada.'); await load(); }
  }

  $('#channels-grid').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-act]'); if (!btn) return;
    if (btn.dataset.act === 'add') return add();
    const c = list.find((x) => x.id === btn.closest('[data-id]').dataset.id);
    if (btn.dataset.act === 'config') return configure(c);
    V.layout.menu(btn, [
      { label: 'Conectar con Meta', icon: 'plug', hidden: c.status !== 'pending', onClick: () => UI.requiresIntegration('whatsapp', 'Conectar la línea') },
      { label: 'Pausar línea', icon: 'pause', hidden: c.status === 'paused', disabled: !canWrite, onClick: async () => { try { await CH.setPaused(c.id, true); UI.toast('Línea en pausa.'); load(); } catch (err) { UI.error(err); } } },
      { label: 'Reanudar línea', icon: 'play', hidden: c.status !== 'paused', disabled: !canWrite, onClick: async () => { try { await CH.setPaused(c.id, false); UI.toast('Línea reanudada. Queda pendiente de conexión hasta que el backend la confirme.'); load(); } catch (err) { UI.error(err); } } },
      { label: 'Eliminar línea', icon: 'trash-2', danger: true, disabled: !canWrite, onClick: async () => {
        const linked = agents.filter((a) => a.channel_id === c.id);
        if (await UI.confirm({ title: `Eliminar ${c.number}`, message: linked.length ? `Los agentes ${linked.map((a) => a.name).join(', ')} quedarán sin número y se pausarán.` : 'La línea dejará de estar disponible para tus agentes.', confirmLabel: 'Eliminar', danger: true })) {
          try { await CH.remove(c.id); UI.toast('Línea eliminada.'); load(); } catch (err) { UI.error(err); }
        } } },
    ]);
  });
  $('#connect-btn').addEventListener('click', add);

  $('#integration-card').innerHTML = `<div class="grid grid-cols-1 md:grid-cols-2 gap-gutter-lg items-stretch">${UI.integrationCard('whatsapp')}
    <article class="h-full ${C.card} p-gutter-lg flex flex-col gap-gutter-sm"><h3 class="font-title text-title-sm ${C.text}">Cómo se conectará</h3>
    <ol class="list-decimal pl-5 flex flex-col gap-1 ${C.hint}"><li>Registras aquí tus números y los asignas a agentes.</li><li>El backend completa el alta con Meta (Embedded Signup) y guarda el token de forma segura.</li><li>Meta envía los mensajes entrantes al webhook del backend, que los asocia a tu organización.</li></ol></article></div>`;

  await load();
});
