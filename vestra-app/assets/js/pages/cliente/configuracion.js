/* Panel del cliente — Equipo y configuración: perfil de la organización, claves API, equipo e integraciones */
Vestra.page(async ({ session }) => {
  const V = Vestra; const U = V.utils; const UI = V.ui; const $ = U.$; const C = UI.C; const esc = U.esc; const f = U.fmt;
  const O = V.services.organization;
  const canWrite = V.layout.guardWrite('configuracion', $('#invite-btn'), $('#save-org-btn'));
  const ROLES = V.session.ROLES;

  /* ---- Perfil ---- */
  const TZ = [['Europe/Madrid', 'Europe/Madrid (GMT+1)'], ['Europe/London', 'Europe/London (GMT+0)'], ['America/Mexico_City', 'America/Mexico_City (GMT-6)'], ['America/Bogota', 'America/Bogota (GMT-5)'], ['America/Argentina/Buenos_Aires', 'America/Buenos_Aires (GMT-3)']];
  const LANG = [['es', 'Español (ES)'], ['en', 'English (US)'], ['pt', 'Português (BR)']];
  $('#org-tz').innerHTML = TZ.map(([v, l]) => `<option value="${v}">${l}</option>`).join('');
  $('#org-lang').innerHTML = LANG.map(([v, l]) => `<option value="${v}">${l}</option>`).join('');
  $('#org-name').closest('div').insertAdjacentHTML('afterend', `<div class="flex flex-col gap-gutter-xs"><label for="org-tax" class="${C.label}">NIF / CIF de facturación</label><input id="org-tax" type="text" class="${C.input} font-mono" placeholder="B-00000000"></div>`);
  const org = await O.current();
  $('#org-name').value = org.name; $('#org-tz').value = org.timezone || 'Europe/Madrid'; $('#org-lang').value = org.language || 'es'; $('#org-tax').value = org.tax_id || '';
  if (!canWrite) ['#org-name', '#org-tz', '#org-lang', '#org-tax'].forEach((s) => { $(s).disabled = true; });
  $('#save-org-btn').addEventListener('click', async () => {
    try {
      await O.update({ name: $('#org-name').value, timezone: $('#org-tz').value, language: $('#org-lang').value, tax_id: $('#org-tax').value });
      UI.toast('Perfil de la organización guardado.');
    } catch (e) { UI.error(e); }
  });

  /* ---- Claves API ---- */
  async function renderKeys() {
    const keys = await O.apiKeys();
    $('#api-keys').innerHTML = `${keys.length ? keys.map((k) => `
      <div data-id="${esc(k.id)}" class="flex items-center justify-between gap-gutter-md p-gutter-md rounded-md bg-light-surface-secondary dark:bg-dark-surface-subtle border border-light-outline dark:border-dark-outline">
        <div class="flex flex-col min-w-0"><span class="font-label text-label-sm ${C.text} truncate">${esc(k.label)}</span>
        <span class="${C.mono} truncate">${esc(k.prefix)}••••${esc(k.last4)} · creada ${esc(f.date(k.created_at))}</span></div>
        ${canWrite ? `<button type="button" data-revoke class="${C.btnSm} text-error shrink-0">Revocar</button>` : ''}
      </div>`).join('') : `<p class="${C.hint}">No hay claves activas.</p>`}
      ${canWrite ? `<button type="button" id="new-key-btn" class="${C.btnSecondary} self-start"><i data-lucide="key-round" class="w-4 h-4 stroke-[1.75]"></i>Generar clave</button>` : ''}
      <p class="${C.hint}">Las claves todavía no dan acceso a ninguna API: la API pública de Vestra está en preparación.</p>`;
    const nb = $('#new-key-btn');
    if (nb) nb.addEventListener('click', createKey);
    U.$$('[data-revoke]', $('#api-keys')).forEach((b) => b.addEventListener('click', async () => {
      const id = b.closest('[data-id]').dataset.id;
      if (await UI.confirm({ title: 'Revocar clave', message: 'Las integraciones que la usen dejarán de funcionar de inmediato.', confirmLabel: 'Revocar', danger: true })) {
        try { await O.revokeApiKey(id); UI.toast('Clave revocada.'); renderKeys(); } catch (e) { UI.error(e); }
      }
    }));
    UI.icons();
  }
  async function createKey() {
    const r = await UI.modal({ title: 'Generar clave API', fields: [{ name: 'label', label: 'Nombre de la clave', placeholder: 'Ej. CRM HubSpot', required: true }], submitLabel: 'Generar', onSubmit: (v) => O.createApiKey(v.label) });
    if (!r) return;
    await renderKeys();
    await UI.modal({
      title: 'Copia tu clave ahora', description: 'Por seguridad no volverás a ver el secreto completo.', cancelLabel: 'Hecho',
      body: `<div class="flex items-center gap-gutter-sm"><code class="flex-1 min-w-0 break-all p-gutter-md rounded bg-light-surface-secondary dark:bg-dark-surface-subtle border border-light-outline dark:border-dark-outline font-mono text-mono-sm ${C.text}">${esc(r.secret)}</code><button type="button" data-copy class="${C.btnSecondary}">Copiar</button></div>`,
      onOpen: (form) => form.querySelector('[data-copy]').addEventListener('click', async () => { UI.toast(await U.copy(r.secret) ? 'Clave copiada.' : 'No se pudo copiar. Selecciónala manualmente.', 'success'); }),
    });
  }

  /* ---- Equipo ---- */
  const table = new V.DataTable({
    tbody: '#team-tbody',
    render: (m) => `<tr data-id="${esc(m.id)}" class="${C.tr}">
      <td class="${C.td}"><div class="flex items-center gap-gutter-md">${UI.avatar(m.name)}<div class="flex flex-col min-w-0"><span class="font-body text-body-md ${C.text}">${esc(m.name)}${m.id === session.user_id ? ` <span class="${C.mono}">(tú)</span>` : ''}</span><span class="${C.mono}">${esc(m.email)}</span></div></div></td>
      <td class="${C.td}">${UI.badge(ROLES[m.role] ? ROLES[m.role].label : m.role, m.role === 'org_owner' ? 'primary' : 'neutral')}</td>
      <td class="${C.td}">${m.status === 'invited' ? UI.badge('Invitación pendiente', 'warning') : UI.badge('Activo', 'success')}</td>
      <td class="${C.td} text-right"><span class="${C.mono}">${m.last_seen_at ? `Hace ${esc(f.ago(m.last_seen_at))}` : '—'}</span></td>
      <td class="${C.td} text-right">${canWrite && m.role !== 'org_owner' && m.id !== session.user_id ? `<button type="button" data-menu aria-label="Acciones para ${esc(m.name)}" class="${C.btnIcon} ml-auto"><i data-lucide="more-horizontal" class="w-4 h-4 stroke-[1.75]"></i></button>` : ''}</td>
    </tr>`,
  });
  async function loadTeam() { table.setRows(await O.members()); }
  $('#team-tbody').addEventListener('click', (e) => {
    const b = e.target.closest('[data-menu]'); if (!b) return;
    const m = table.rows.find((x) => x.id === b.closest('tr').dataset.id);
    V.layout.menu(b, [
      { label: 'Cambiar rol', icon: 'shield', onClick: async () => {
        const r = await UI.modal({ title: `Rol de ${m.name}`, fields: [{ name: 'role', label: 'Rol', type: 'select', value: m.role, options: O.ROLE_OPTIONS }], submitLabel: 'Guardar', onSubmit: (v) => O.updateRole(m.id, v.role) });
        if (r) { UI.toast('Rol actualizado.'); loadTeam(); }
      } },
      { label: 'Reenviar invitación', icon: 'mail', hidden: m.status !== 'invited', onClick: () => UI.requiresIntegration('supabase', 'Enviar invitaciones por email') },
      { label: 'Quitar acceso', icon: 'user-x', danger: true, onClick: async () => {
        if (await UI.confirm({ title: `Quitar acceso a ${m.name}`, message: 'Dejará de poder entrar al panel de tu organización.', confirmLabel: 'Quitar acceso', danger: true })) {
          try { await O.removeMember(m.id); UI.toast('Acceso retirado.'); loadTeam(); } catch (err) { UI.error(err); }
        } } },
    ]);
  });
  $('#invite-btn').addEventListener('click', async () => {
    const r = await UI.modal({
      title: 'Invitar miembro', description: 'Quedará como invitación pendiente. El email de invitación se enviará cuando la autenticación (Supabase) esté conectada.',
      fields: [
        { name: 'name', label: 'Nombre', required: true },
        { name: 'email', label: 'Email', type: 'email', required: true },
        { name: 'role', label: 'Rol', type: 'select', value: 'operator', options: O.ROLE_OPTIONS, hint: 'Operador: bandeja y contactos. Supervisor: además agentes, conocimiento y estadísticas. Administrador: todo salvo la propiedad de la cuenta.' },
      ],
      submitLabel: 'Crear invitación', onSubmit: (v) => O.invite(v),
    });
    if (r) { UI.toast('Invitación creada (pendiente de envío).'); loadTeam(); }
  });

  /* ---- Integraciones (solo estado; se conectan desde el backend) ---- */
  $('#integrations').id = 'integraciones';
  $('#integraciones').innerHTML = `<div class="flex flex-col gap-gutter-base"><div><h2 class="font-headline text-headline-md ${C.text}">Integraciones</h2><p class="${C.hint}">Estado de los servicios externos de tu espacio. Ninguna credencial se guarda en el navegador.</p></div>
    <div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-gutter-lg items-stretch">${['whatsapp', 'ai', 'payments'].map(UI.integrationCard).join('')}</div>
    <p class="${C.hint}">La agenda de citas y los contactos se guardan en la base de datos de Vestra, separados por negocio: no necesitas conectar ningún servicio externo.</p></div>`;
  if (location.hash === '#integraciones') setTimeout(() => $('#integraciones').scrollIntoView({ behavior: 'smooth' }), 150);

  /* ---- Avisos y recordatorios (los ejecuta la base de datos; aquí solo se eligen) ---- */
  $('#integraciones').insertAdjacentHTML('beforebegin', '<section id="avisos" class="flex flex-col gap-gutter-base"></section>');
  async function renderNotify() {
    const n = await O.notifySettings();
    const out = await O.outbox();
    const waOn = !!(org.integrations && org.integrations.whatsapp === 'connected');
    const pending = out.filter((m) => m.kind === 'client_reminder' && m.status === 'pendiente').length;
    const noChannel = out.filter((m) => m.status === 'sin_canal').length;
    const dis = canWrite ? '' : 'disabled';
    const check = (name, title, text) => `<label class="flex items-start gap-gutter-md p-gutter-md rounded-md border border-light-outline dark:border-dark-outline bg-light-surface-secondary dark:bg-dark-surface-subtle cursor-pointer">
        <input type="checkbox" name="${name}" ${n[name] ? 'checked' : ''} ${dis} class="mt-1 w-4 h-4 accent-current text-light-primary dark:text-dark-primary">
        <span class="flex flex-col gap-gutter-xs"><span class="font-label text-label-lg ${C.text}">${title}</span><span class="${C.hint}">${text}</span></span></label>`;
    $('#avisos').innerHTML = `<div><h2 class="font-headline text-headline-md ${C.text}">Avisos y recordatorios</h2>
        <p class="${C.hint}">Funcionan solos, sin herramientas externas: cada cita o cliente nuevo genera el aviso y el recordatorio se programa automáticamente.</p></div>
      <form id="notify-form" class="${C.card} p-gutter-lg flex flex-col gap-gutter-base" novalidate>
        <div class="grid grid-cols-1 md:grid-cols-3 gap-gutter-md">
          ${check('owner_new_booking', 'Avisarme de cada cita nueva', 'Aparece en la campana del panel con cliente, servicio y hora.')}
          ${check('owner_new_contact', 'Avisarme de cada cliente nuevo', 'Cuando alguien nuevo escribe o reserva por primera vez.')}
          ${check('client_reminder', 'Recordar la cita al cliente', 'Mensaje automático por WhatsApp antes de su cita.')}
        </div>
        <div class="grid grid-cols-1 md:grid-cols-2 gap-gutter-md">
          <div class="flex flex-col gap-gutter-xs"><label for="notify-when" class="${C.label}">Cuándo enviar el recordatorio</label>
            <select id="notify-when" name="reminder_minutes" class="${C.input}" ${dis}>${O.REMINDER_OPTIONS.map((o) => `<option value="${o.value}" ${o.value === Number(n.reminder_minutes) ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select></div>
          <div class="flex flex-col gap-gutter-xs"><label for="notify-phone" class="${C.label}">Tu WhatsApp para recibir los avisos (opcional)</label>
            <input id="notify-phone" name="owner_phone" type="tel" class="${C.input} font-mono" placeholder="+34 600 000 000" value="${esc(n.owner_phone || '')}" ${dis}></div>
        </div>
        <div class="flex flex-col md:flex-row md:items-center justify-between gap-gutter-md">
          <p class="${C.hint}">${waOn
            ? `WhatsApp conectado: los recordatorios y avisos se envían a su hora. ${pending} recordatorio${pending === 1 ? '' : 's'} programado${pending === 1 ? '' : 's'}.`
            : `<strong class="${C.text}">Los avisos en el panel ya funcionan.</strong> Los mensajes por WhatsApp (recordatorio al cliente y aviso a tu móvil) se quedan programados y empezarán a enviarse cuando conectes WhatsApp. ${pending} recordatorio${pending === 1 ? '' : 's'} programado${pending === 1 ? '' : 's'}${noChannel ? ` · ${noChannel} no enviado${noChannel === 1 ? '' : 's'} por falta de WhatsApp` : ''}.`}</p>
          ${canWrite ? `<button type="submit" class="${C.btnPrimary} shrink-0"><i data-lucide="bell-ring" class="w-4 h-4 stroke-[1.75]"></i>Guardar avisos</button>` : ''}
        </div>
      </form>`;
    $('#notify-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        await O.updateNotify({
          owner_new_booking: fd.has('owner_new_booking'), owner_new_contact: fd.has('owner_new_contact'), client_reminder: fd.has('client_reminder'),
          reminder_minutes: Number(fd.get('reminder_minutes')), owner_phone: fd.get('owner_phone') || '',
        });
        UI.toast('Avisos guardados. Se aplican a las citas nuevas y a las que cambien.');
        renderNotify();
      } catch (err) { UI.error(err); }
    });
    UI.icons();
  }
  if (location.hash === '#avisos') setTimeout(() => $('#avisos').scrollIntoView({ behavior: 'smooth' }), 300);

  await Promise.all([renderKeys(), loadTeam(), renderNotify()]);
});
