/* Panel del cliente — Contactos y leads (CRM). ?id=ct_xxx abre la ficha. */
Vestra.page(async () => {
  const V = Vestra; const U = V.utils; const UI = V.ui; const $ = U.$; const C = UI.C; const esc = U.esc; const f = U.fmt;
  const S = V.services.contacts;
  const canWrite = V.layout.guardWrite('contactos', $('#new-contact-btn'));
  let rows = [];

  const fields = (c = {}) => [
    { name: 'name', label: 'Nombre completo', value: c.name, required: true },
    { name: 'phone', label: 'Teléfono (WhatsApp)', value: c.phone || '', required: !(c.messenger_id || c.instagram_id), placeholder: '+34 600 000 000', half: true, mono: true },
    { name: 'email', label: 'Email', type: 'email', value: c.email, placeholder: 'opcional', half: true },
    { name: 'interest', label: 'Interés detectado', value: c.interest, placeholder: 'Ej. Ortodoncia invisible' },
    { name: 'stage', label: 'Etapa', type: 'select', value: c.stage || 'new', options: Object.entries(S.STAGES).map(([value, s]) => ({ value, label: s.label })), half: true },
    { name: 'value', label: 'Valor estimado (€)', type: 'number', min: 0, step: 1, value: c.value ?? '', half: true },
    { name: 'notes', label: 'Notas internas', type: 'textarea', rows: 3, value: c.notes },
  ];

  function kpis() {
    const qualified = rows.filter((r) => ['qualified', 'appointment', 'customer'].includes(r.stage)).length;
    const appts = rows.filter((r) => r.stage === 'appointment').length;
    const pipeline = rows.filter((r) => !['customer', 'lost'].includes(r.stage)).reduce((s, r) => s + (r.value || 0), 0);
    const won = rows.filter((r) => r.stage === 'customer').reduce((s, r) => s + (r.value || 0), 0);
    $('#kpis').innerHTML = [
      UI.kpiCard({ label: 'Leads cualificados', value: f.num(qualified), badge: `${rows.length ? f.dec((qualified / rows.length) * 100) : 0}% del total`, badgeTone: 'primary', note: `${f.num(rows.length)} contactos en total` }),
      UI.kpiCard({ label: 'Citas agendadas', value: f.num(appts), badge: qualified ? `${f.dec((appts / qualified) * 100)}% conv.` : '—', badgeTone: 'neutral' }),
      UI.kpiCard({ label: 'Pipeline estimado', value: f.eur(pipeline), badge: `${f.eur(won)} ganado`, badgeTone: 'success' }),
    ].join('');
  }

  const table = new V.DataTable({
    tbody: '#contacts-tbody',
    search: '#contact-search', searchFields: ['name', 'phone', 'interest', 'email'],
    filter: (r, st) => !st.stage || st.stage === 'all' || r.stage === st.stage,
    empty: { icon: 'users', title: 'Aún no hay contactos', text: 'Se crean automáticamente con cada conversación de WhatsApp, o puedes añadirlos a mano.' },
    onRowClick: (r) => openDetail(r.id),
    render: (r) => `<tr data-id="${esc(r.id)}" class="${C.tr}">
      <td class="${C.tdSm}"><div class="flex flex-col"><span class="font-body text-body-md ${C.text}">${esc(r.name || (r.instagram_username ? `@${r.instagram_username}` : 'Cliente sin nombre'))}</span><span class="${C.mono}">${esc(r.phone || (r.instagram_id ? `Instagram${r.instagram_username ? ` · @${r.instagram_username}` : ''}` : r.messenger_id ? 'Messenger' : ''))}</span></div></td>
      <td class="${C.tdSm}"><span class="font-body text-body-sm ${C.text}">${esc(r.interest || '—')}</span></td>
      <td class="${C.tdSm}">${UI.statusBadge(S.STAGES, r.stage)}</td>
      <td class="${C.tdSm} text-right"><span class="font-mono text-mono-md ${C.text} tabular-nums">${esc(f.eur(r.value || 0))}</span></td>
      <td class="${C.tdSm} text-right"><button type="button" data-detail class="${C.btnSm}">Ver detalle</button></td>
    </tr>`,
  });
  $('#contacts-tbody').addEventListener('click', (e) => { const b = e.target.closest('[data-detail]'); if (b) openDetail(b.closest('tr').dataset.id); });

  const stageItems = [{ value: 'all', label: 'Todos' }, ...Object.entries(S.STAGES).map(([value, s]) => ({ value, label: s.label }))];
  UI.renderPills($('#stage-filters'), stageItems, 'all', (v) => table.setFilter('stage', v));

  async function load() { rows = await S.list(); kpis(); table.setRows(rows); }

  async function edit(c) {
    const r = await UI.modal({
      title: c ? `Editar ${c.name}` : 'Nuevo contacto', size: 'lg',
      description: c ? '' : 'Los contactos que escriben por WhatsApp se crean solos. Usa este formulario para leads de otros canales.',
      fields: fields(c || {}), submitLabel: c ? 'Guardar cambios' : 'Crear contacto',
      onSubmit: (v) => S.save({ ...v, id: c ? c.id : undefined }),
    });
    if (r) { UI.toast(c ? 'Contacto actualizado.' : 'Contacto creado.'); await load(); }
    return r;
  }

  async function openDetail(id) {
    const c = rows.find((x) => x.id === id);
    if (!c) { UI.toast('El contacto no existe en tu organización.', 'error'); return; }
    history.replaceState(null, '', `?id=${encodeURIComponent(id)}`);
    const conv = await S.conversationFor(id);
    await UI.drawer({
      title: c.name || (c.instagram_username ? `@${c.instagram_username}` : 'Cliente sin nombre'), subtitle: c.phone || (c.instagram_id ? 'Instagram' : c.messenger_id ? 'Messenger' : ''),
      body: `<div class="flex flex-wrap items-center gap-gutter-sm">${UI.statusBadge(S.STAGES, c.stage)}${UI.badge(`Score ${c.score || 0}/100`, 'neutral', { mono: true })}${UI.badge(c.source || 'Manual', 'info')}</div>
        <div class="flex flex-col gap-gutter-xs"><span class="font-label text-label-sm ${C.muted}">Resumen IA</span><p class="font-body text-body-sm ${C.text}">${esc(c.summary || 'Sin resumen. Se generará a partir de las conversaciones cuando la IA esté conectada.')}</p></div>
        ${UI.dl([['Interés', esc(c.interest || '—')], ['Valor estimado', esc(f.eur(c.value || 0))], ['Email', esc(c.email || '—')], ['Alta', esc(f.date(c.created_at))]])}
        ${c.notes ? `<div class="flex flex-col gap-gutter-xs"><span class="font-label text-label-sm ${C.muted}">Notas internas</span><p class="font-body text-body-sm ${C.text} whitespace-pre-wrap">${esc(c.notes)}</p></div>` : ''}
        ${conv && V.session.can('conversaciones') ? `<a href="conversaciones.html?id=${encodeURIComponent(conv.id)}" class="${C.btnSecondary}"><i data-lucide="message-circle" class="w-4 h-4 stroke-[1.75]"></i>Abrir conversación</a>` : ''}`,
      footer: canWrite ? `<button type="button" data-del class="${C.btnGhost} text-error mr-auto">Eliminar</button><button type="button" data-edit class="${C.btnPrimary}">Editar</button>` : '',
      onOpen: (wrap, close) => {
        const e = wrap.querySelector('[data-edit]');
        if (e) e.addEventListener('click', async () => { close(); await edit(c); });
        const d = wrap.querySelector('[data-del]');
        if (d) d.addEventListener('click', async () => {
          close();
          if (await UI.confirm({ title: `Eliminar a ${c.name}`, message: 'Se borrará el contacto del CRM. Esta acción no se puede deshacer.', confirmLabel: 'Eliminar', danger: true })) {
            try { await S.remove(c.id); UI.toast('Contacto eliminado.'); await load(); } catch (err) { UI.error(err); }
          }
        });
      },
    });
    history.replaceState(null, '', location.pathname);
  }

  $('#new-contact-btn').addEventListener('click', () => edit(null));
  $('#export-csv').addEventListener('click', () => {
    const list = table.filtered();
    if (!list.length) { UI.toast('No hay contactos para exportar con el filtro actual.', 'warning'); return; }
    U.download(`contactos-${new Date().toISOString().slice(0, 10)}.csv`, S.toCSV(list), 'text/csv;charset=utf-8');
    UI.toast(`Exportados ${list.length} contactos.`);
  });

  await load();
  if (U.qs('id')) openDetail(U.qs('id'));
});
