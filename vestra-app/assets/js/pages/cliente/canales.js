/* Panel del cliente — Canales: WhatsApp, Messenger e Instagram (según el paquete).
 * Registrar una línea la guarda como "Pendiente de conexión". «Conectar con Meta» envía los datos
 * de la cuenta al servidor, que los verifica con Meta y guarda el token fuera del alcance del navegador. */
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
          <span class="flex items-center gap-gutter-sm min-w-0"><i data-lucide="${CH.typeOf(c).icon}" class="w-4 h-4 stroke-[1.75] shrink-0 text-light-primary dark:text-dark-primary" aria-hidden="true"></i><span class="font-mono text-mono-md ${C.text} tabular-nums truncate">${esc(c.number)}</span></span>
          ${UI.statusBadge(CH.STATUS, c.status)}
        </header>
        <p class="font-body text-body-sm ${C.muted}">${esc(c.label)}</p>
        <p class="font-body text-body-sm ${C.muted}">${linked.length ? `Agentes: <span class="${C.text}">${linked.map((a) => esc(a.name)).join(', ')}</span>` : 'Sin agentes asignados'}</p>
      </div>
      <footer class="pt-gutter-sm border-t border-light-outline dark:border-dark-outline flex items-center justify-between gap-gutter-sm">
        <span class="font-mono text-mono-sm ${C.muted}">${esc(CH.typeOf(c).label)} · Meta</span>
        <div class="flex items-center gap-gutter-sm">
          <button type="button" data-act="config" class="font-label text-label-sm text-light-primary dark:text-dark-primary hover:underline">Configurar</button>
          <button type="button" data-act="menu" aria-label="Más acciones para ${esc(c.number)}" class="inline-flex items-center justify-center w-7 h-7 rounded ${C.muted} hover:bg-light-surface-subtle dark:hover:bg-dark-surface-subtle"><i data-lucide="more-horizontal" class="w-4 h-4 stroke-[1.75]"></i></button>
        </div>
      </footer>
    </article>`;
  }

  function render() {
    const grid = $('#channels-grid');
    grid.innerHTML = list.length ? list.map(card).join('') + (list.length < limit && canWrite ? `<button type="button" data-act="add" class="h-full min-h-40 rounded-lg border border-dashed border-light-outline-strong dark:border-dark-outline-strong ${C.muted} hover:border-light-primary hover:text-light-primary flex flex-col items-center justify-center gap-gutter-sm transition-colors duration-state-change"><i data-lucide="plus" class="w-5 h-5 stroke-[1.75]"></i><span class="font-label text-label-sm">Añadir canal (${list.length}/${limit})</span></button>` : '')
      : `<div class="md:col-span-3 ${C.card}">${UI.emptyState({ icon: 'phone', title: 'Sin canales todavía', text: 'Añade el WhatsApp Business, la página de Facebook (Messenger) o la cuenta de Instagram de tu negocio para asignarlos a tus agentes.', action: canWrite ? `<button type="button" data-act="add" class="${C.btnPrimary} mt-gutter-sm">Añadir canal</button>` : '' })}</div>`;
    UI.icons();
  }

  async function load() {
    [list, agents] = await Promise.all([CH.list(), V.services.agents.list()]);
    const sub = await V.services.subscriptions.current();
    limit = sub.usage.lineLimit;
    render();
    renderHelp();
  }

  async function add() {
    const allowed = CH.allowedTypes();
    const missing = Object.keys(CH.TYPES).filter((k) => !allowed.includes(k)).map((k) => CH.TYPES[k].label);
    const r = await UI.modal({
      title: 'Añadir canal',
      description: `Se registrará como pendiente de conexión; después lo conectas con Meta desde el menú ⋯.${missing.length ? ` Tu paquete no incluye ${missing.join(' ni ')}.` : ''}`,
      fields: [
        { name: 'type', label: 'Canal', type: 'select', value: allowed[0], options: allowed.map((k) => ({ value: k, label: CH.TYPES[k].label === 'Messenger' ? 'Messenger (página de Facebook)' : CH.TYPES[k].label })) },
        { name: 'number', label: 'Número, página o usuario', placeholder: '+34 612 345 678 · Mi Negocio · @minegocio', required: true, mono: true, hint: 'WhatsApp: el número con prefijo internacional. Messenger: el nombre de tu página de Facebook. Instagram: tu usuario (@…). Al conectar, Vestra lo actualiza con el nombre real que da Meta.' },
        { name: 'label', label: 'Uso de la línea', placeholder: 'Ej. Línea principal · Citas', required: true },
      ],
      submitLabel: 'Registrar canal',
      onSubmit: (v) => CH.register(v),
    });
    if (r) { UI.toast(`${CH.typeOf(r).label} registrado. Pendiente de conexión con Meta.`); await load(); }
  }

  async function connectMeta(c) {
    const ig = c.type === 'instagram';
    const r = await UI.modal({
      title: `Conectar ${CH.typeOf(c).label}`,
      description: ig
        ? 'Tu cuenta de Instagram debe ser profesional (empresa o creador). Puedes conectarla sola, con su token de Instagram, o a través de la página de Facebook vinculada. Vestra comprueba los datos con Meta y guarda el token en el servidor: nunca queda en el navegador.'
        : 'Messenger se conecta con tu página de Facebook. Vestra comprueba los datos con Meta y guarda el token en el servidor: nunca queda en el navegador.',
      fields: [
        ig
          ? { name: 'page_id', label: 'Identificador de la página de Facebook (opcional)', placeholder: 'Déjalo vacío si conectas solo con Instagram', required: false, mono: true, hint: 'Solo si tu Instagram está vinculado a una página de Facebook y usas el token de esa página.' }
          : { name: 'page_id', label: 'Identificador de la página de Facebook (Page ID)', placeholder: '123456789012345', required: true, mono: true, hint: 'Lo ves en tu página de Facebook → Información → Transparencia de la página, o en Meta Business Suite → Configuración.' },
        { name: 'access_token', label: 'Token de acceso', type: 'password', placeholder: ig ? 'IGAA… o EAAG…' : 'EAAG…', required: true, mono: true, hint: ig
          ? 'Sin página: el token de usuario del sistema con tu cuenta de Instagram asignada (Meta Business → Usuarios del sistema → Generar token, permisos instagram_basic e instagram_manage_messages), o un token de Instagram (IGAA…). Con página: el token de la página.'
          : 'Token de la página, o de un usuario del sistema con permisos pages_messaging y pages_manage_metadata. Vestra obtiene y guarda solo el token de la página.' },
      ],
      submitLabel: 'Conectar',
      onSubmit: (v) => CH.connectMeta(c.id, v),
    });
    if (r) {
      UI.toast(`${CH.typeOf(c).label} conectado${r.name ? ` (${r.name})` : ''}. Asigna un agente activo y ya responderá.`);
      setTimeout(() => location.reload(), 1200);
    }
  }

  async function connect(c) {
    if (c.type === 'messenger' || c.type === 'instagram') return connectMeta(c);
    const r = await UI.modal({
      title: `Conectar ${c.number} con WhatsApp`,
      description: 'Copia estos datos de tu cuenta de Meta (developers.facebook.com → tu app → WhatsApp → Configuración de la API). Vestra los comprueba con Meta y guarda el token en el servidor: nunca queda en el navegador.',
      fields: [
        { name: 'phone_number_id', label: 'Identificador del número (Phone number ID)', placeholder: '123456789012345', required: true, mono: true },
        { name: 'waba_id', label: 'Identificador de la cuenta de WhatsApp Business (WABA ID)', placeholder: '123456789012345', required: true, mono: true },
        { name: 'access_token', label: 'Token de acceso permanente', type: 'password', placeholder: 'EAAG…', required: true, mono: true, hint: 'Usa un token de usuario del sistema (System User) con permisos whatsapp_business_messaging y whatsapp_business_management. El token temporal de prueba caduca en 24 h.' },
        { name: 'pin', label: 'PIN de 6 dígitos (opcional)', placeholder: 'Solo si Meta pide registrar el número', mono: true, hint: 'Necesario para números reales nuevos (verificación en dos pasos). Déjalo vacío con el número de prueba de Meta.' },
      ],
      submitLabel: 'Conectar',
      onSubmit: (v) => CH.connect(c.id, v),
    });
    if (r) {
      UI.toast(`Línea conectada${r.verified_name ? ` (${r.verified_name})` : ''}. Asigna un agente activo y ya responderá por WhatsApp.`);
      setTimeout(() => location.reload(), 1200);
    }
  }

  async function configure(c) {
    const linked = agents.filter((a) => a.channel_id === c.id);
    const r = await UI.modal({
      title: `Configurar ${c.number}`,
      body: `<div class="flex flex-col gap-gutter-sm">${UI.dl([
        ['Estado', UI.statusBadge(CH.STATUS, c.status)], ['Proveedor', esc(c.provider)], ['Registrada', esc(U.fmt.date(c.created_at))],
        ['Agentes asignados', linked.length ? linked.map((a) => esc(a.name)).join(', ') : 'Ninguno'],
      ].concat(c.phone_number_id ? [['Phone number ID', `<span class="font-mono">${esc(c.phone_number_id)}</span>`]] : [])
        .concat(c.page_id ? [['Página de Facebook (ID)', `<span class="font-mono">${esc(c.page_id)}</span>`]] : [])
        .concat(c.ig_account_id ? [['Cuenta de Instagram (ID)', `<span class="font-mono">${esc(c.ig_account_id)}</span>`]] : []))}${c.status === 'pending' || c.status === 'error' ? `<p class="${C.hint}">Para recibir y responder mensajes falta conectar la línea con Meta: menú ⋯ → «Conectar con Meta». El token se guarda en el servidor, nunca en el navegador.</p>` : ''}${c.status === 'connected' && !linked.some((a) => a.status === 'active') ? `<p class="${C.hint}">La línea está conectada, pero ningún agente activo la tiene asignada: los mensajes se guardarán en Conversaciones sin respuesta automática.</p>` : ''}</div>`,
      fields: [
        { name: 'label', label: 'Uso de la línea', value: c.label, required: true, disabled: !canWrite },
        { name: 'agent_id', label: 'Agente que responde por esta línea', type: 'select', value: linked[0] ? linked[0].id : '', disabled: !canWrite,
          options: [{ value: '', label: 'Ninguno' }].concat(agents.map((a) => ({ value: a.id, label: `${a.name}${a.status === 'active' ? '' : ` (${a.status === 'draft' ? 'borrador' : 'pausado'})`}${a.channel_id && a.channel_id !== c.id ? ' · ahora en otra línea' : ''}` }))),
          hint: agents.length ? 'El agente queda asignado a esta línea. Para que responda tiene que estar activo (Agentes de IA → Activar).' : 'Aún no tienes agentes: créalo en Agentes de IA.' },
      ],
      submitLabel: canWrite ? 'Guardar' : undefined,
      onSubmit: canWrite ? async (v) => {
        await CH.update(c.id, { label: v.label });
        const A = V.services.agents;
        // Los que tenían esta línea y ya no la tienen quedan sin canal; el elegido pasa a esta línea
        for (const a of linked) if (a.id !== v.agent_id) await A.assignChannel(a.id, null);
        if (v.agent_id && !linked.some((a) => a.id === v.agent_id)) await A.assignChannel(v.agent_id, c.id);
        return v;
      } : undefined,
    });
    if (r && canWrite) {
      const chosen = agents.find((a) => a.id === r.agent_id);
      UI.toast(chosen && chosen.status !== 'active' ? `Línea actualizada. Activa a ${chosen.name} para que responda.` : 'Línea actualizada.');
      await load();
    }
  }

  $('#channels-grid').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-act]'); if (!btn) return;
    if (btn.dataset.act === 'add') return add();
    const c = list.find((x) => x.id === btn.closest('[data-id]').dataset.id);
    if (btn.dataset.act === 'config') return configure(c);
    V.layout.menu(btn, [
      { label: c.status === 'connected' ? 'Volver a conectar (cambiar token)' : 'Conectar con Meta', icon: 'plug', hidden: c.status === 'paused', disabled: !canWrite, onClick: () => connect(c) },
      { label: 'Pausar línea', icon: 'pause', hidden: c.status === 'paused', disabled: !canWrite, onClick: async () => { try { await CH.setPaused(c.id, true); UI.toast('Línea en pausa: el agente deja de responder por ella.'); load(); } catch (err) { UI.error(err); } } },
      { label: 'Reanudar línea', icon: 'play', hidden: c.status !== 'paused', disabled: !canWrite, onClick: async () => { try { await CH.setPaused(c.id, false); UI.toast(c.phone_number_id ? 'Línea reanudada.' : 'Línea reanudada. Falta conectarla con Meta.'); load(); } catch (err) { UI.error(err); } } },
      { label: 'Eliminar línea', icon: 'trash-2', danger: true, disabled: !canWrite, onClick: async () => {
        const linked = agents.filter((a) => a.channel_id === c.id);
        if (await UI.confirm({ title: `Eliminar ${c.number}`, message: linked.length ? `Los agentes ${linked.map((a) => a.name).join(', ')} quedarán sin número y se pausarán.` : 'La línea dejará de estar disponible para tus agentes.', confirmLabel: 'Eliminar', danger: true })) {
          try { await CH.remove(c.id); UI.toast('Línea eliminada.'); load(); } catch (err) { UI.error(err); }
        } } },
    ]);
  });
  $('#connect-btn').addEventListener('click', add);

  // Estado real de los canales de la empresa (no el registro técnico de integraciones)
  function renderSummary() {
    const live = list.filter((c) => c.status === 'connected');
    const byType = Object.keys(CH.TYPES).map((k) => {
      const all = list.filter((c) => (c.type || 'whatsapp') === k);
      if (!all.length) return '';
      const on = all.filter((c) => c.status === 'connected').length;
      return `<li class="flex items-center justify-between gap-gutter-sm"><span class="${C.text} font-body text-body-sm">${U.esc(CH.TYPES[k].label)}</span><span class="font-mono text-mono-sm ${on ? 'text-success-text' : C.muted}">${on} / ${all.length} conectados</span></li>`;
    }).join('');
    return `<article class="h-full ${C.card} p-gutter-lg flex flex-col justify-between gap-gutter-md">
      <div class="flex flex-col gap-gutter-sm">
        <header class="flex items-center justify-between gap-gutter-sm">
          <span class="flex items-center gap-gutter-sm"><span class="w-8 h-8 rounded bg-light-surface-subtle dark:bg-dark-surface-subtle flex items-center justify-center ${C.muted}"><i data-lucide="plug" class="w-4 h-4 stroke-[1.75]"></i></span>
          <span class="font-title text-title-sm ${C.text}">Estado de tus canales</span></span>
          ${UI.statusBadge(V.integrations.STATUS, live.length ? 'connected' : 'not_connected')}
        </header>
        ${byType ? `<ul class="flex flex-col gap-1">${byType}</ul>` : `<p class="${C.hint}">Aún no tienes canales. Pulsa «Añadir canal» para empezar.</p>`}
      </div>
      <footer class="pt-gutter-sm border-t border-light-outline dark:border-dark-outline"><span class="font-mono text-mono-sm ${C.muted}">${list.length} / ${limit ?? '∞'} canales de tu plan</span></footer>
    </article>`;
  }
  function renderHelp() {
    $('#integration-card').innerHTML = `<div class="grid grid-cols-1 md:grid-cols-2 gap-gutter-lg items-stretch">${renderSummary()}
    <article class="h-full ${C.card} p-gutter-lg flex flex-col gap-gutter-sm"><h3 class="font-title text-title-sm ${C.text}">Cómo conectar tus canales</h3>
    <ol class="list-decimal pl-5 flex flex-col gap-1 ${C.hint}"><li>Añade el canal: tu número de WhatsApp Business, tu página de Facebook (Messenger) o tu cuenta de Instagram.</li><li>Menú ⋯ → «Conectar con Meta». WhatsApp: Phone number ID, WABA ID y token. Messenger: el ID de la página de Facebook y su token. Instagram: el token de tu cuenta (sin página).</li><li>Menú ⋯ → «Configurar»: elige el agente que responde por ese canal y actívalo.</li><li>Listo: cada mensaje que llegue lo responde tu agente, y lo ves en Conversaciones.</li></ol></article></div>`;
    UI.icons();
  }

  await load();
});
