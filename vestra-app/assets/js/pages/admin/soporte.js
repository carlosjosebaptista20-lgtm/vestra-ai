/* Panel maestro — Soporte y tickets. ?id=tk_xxx abre un ticket; ?nuevo=org_xxx abre el alta con la empresa elegida. */
Vestra.page(async () => {
  const V = Vestra; const U = V.utils; const UI = V.ui; const $ = U.$; const C = UI.C; const esc = U.esc; const f = U.fmt;
  const A = V.services.admin;
  let rows = [];
  const team = await A.team();

  function sla(t) {
    if (t.status === 'resolved') return `<span class="${C.mono}">Cerrado</span>`;
    const ms = new Date(t.sla_due_at) - Date.now();
    const abs = Math.abs(ms) / 60000;
    const txt = abs < 60 ? `${Math.round(abs)} min` : abs < 1440 ? `${Math.round(abs / 60)} h` : `${Math.round(abs / 1440)} d`;
    return `<span class="font-mono text-mono-sm tabular-nums ${ms < 0 ? 'text-error' : ms < 3600000 ? 'text-warning' : C.text}">${ms < 0 ? `Vencido ${txt}` : txt}</span>`;
  }

  const table = new V.DataTable({
    tbody: '#tickets-tbody', pageSize: 10,
    filter: (r, s) => (s.status === 'all' ? true : s.status === 'active' || !s.status ? r.status !== 'resolved' : r.status === s.status),
    empty: { icon: 'life-buoy', title: 'Sin tickets', text: 'No hay incidencias con este filtro.' },
    onRowClick: (t) => open(t.id),
    render: (t) => `<tr data-id="${esc(t.id)}" class="${C.tr}">
      <td class="${C.td} font-mono text-mono-sm ${C.text} tabular-nums">#${esc(t.number)}</td>
      <td class="${C.td} font-body text-body-md ${C.text}">${esc(t.org_name)}</td>
      <td class="${C.td} font-body text-body-sm ${C.muted}">${esc(t.subject)}${t.assignee ? `<span class="block ${C.mono}">${esc(t.assignee)}</span>` : ''}</td>
      <td class="${C.td}">${UI.statusBadge(A.PRIORITY, t.priority)}</td>
      <td class="${C.td}">${UI.statusBadge(A.TICKET_STATUS, t.status)}</td>
      <td class="${C.td} text-right">${sla(t)}</td>
    </tr>`,
  });
  UI.renderPills($('#ticket-filters'), [{ value: 'active', label: 'Abiertos' }, { value: 'open', label: 'Sin responder' }, { value: 'pending', label: 'Esperando cliente' }, { value: 'resolved', label: 'Resueltos' }, { value: 'all', label: 'Todos' }], 'active', (v) => table.setFilter('status', v));
  U.$$('#tickets-tbody').forEach((tb) => { const ths = U.$$('th', tb.closest('table')); ths[ths.length - 1].classList.add('text-right'); });

  async function load() {
    rows = await A.tickets();
    $('#tickets-count').textContent = rows.filter((t) => t.status !== 'resolved').length;
    table.setRows(rows);
    V.layout.refreshBadges();
  }

  async function open(id) {
    const t = await A.ticket(id);
    if (!t) { UI.toast('Ticket no encontrado.', 'error'); return; }
    history.replaceState(null, '', `?id=${encodeURIComponent(id)}`);
    await UI.drawer({
      title: `${t.number} · ${t.subject}`, subtitle: t.org_name,
      body: `<div class="flex flex-wrap gap-gutter-sm">${UI.statusBadge(A.PRIORITY, t.priority)}${UI.statusBadge(A.TICKET_STATUS, t.status)}<span class="${C.mono}">Creado ${esc(f.datetime(t.created_at))}</span></div>
        <div class="grid grid-cols-2 gap-gutter-base">
          <label class="flex flex-col gap-gutter-xs"><span class="${C.label}">Responsable</span><select data-f="assignee" class="${C.input}"><option value="">Sin asignar</option>${team.map((m) => `<option ${m.name === t.assignee ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select></label>
          <label class="flex flex-col gap-gutter-xs"><span class="${C.label}">Prioridad</span><select data-f="priority" class="${C.input}">${Object.entries(A.PRIORITY).map(([k, p]) => `<option value="${k}" ${k === t.priority ? 'selected' : ''}>${esc(p.label)}</option>`).join('')}</select></label>
        </div>
        <div class="flex flex-col gap-gutter-md">${t.messages.length ? t.messages.map((m) => `<div class="p-gutter-md rounded-md border border-light-outline dark:border-dark-outline ${m.from === t.assignee || team.some((x) => x.name === m.from) ? 'bg-light-primary-container/30 dark:bg-dark-primary-container/30' : 'bg-light-surface-secondary dark:bg-dark-surface-subtle'}">
          <div class="flex justify-between gap-gutter-sm mb-1"><span class="font-label text-label-sm ${C.text}">${esc(m.from)}</span><span class="${C.mono}">${esc(f.datetime(m.at))}</span></div>
          <p class="font-body text-body-sm ${C.text} whitespace-pre-wrap">${esc(m.text)}</p></div>`).join('') : `<p class="${C.hint}">Sin mensajes.</p>`}</div>
        <label class="flex flex-col gap-gutter-xs"><span class="${C.label}">Responder</span><textarea data-reply rows="3" class="${C.input}" placeholder="Escribe la respuesta al cliente..."></textarea>
        <span class="${C.hint}">Se guardará en el ticket. El envío por email al cliente se activará con el backend.</span></label>
        <a href="empresa.html?id=${encodeURIComponent(t.organization_id)}" class="${C.btnLink}">Ver ficha de ${esc(t.org_name)}</a>`,
      footer: `${t.status !== 'resolved' ? `<button type="button" data-resolve class="${C.btnGhost} mr-auto">Marcar resuelto</button>` : `<button type="button" data-reopen class="${C.btnGhost} mr-auto">Reabrir</button>`}<button type="button" data-send class="${C.btnPrimary}">Enviar respuesta</button>`,
      onOpen: (wrap, close) => {
        U.$$('[data-f]', wrap).forEach((s) => s.addEventListener('change', async () => {
          await A.updateTicket(t.id, { [s.dataset.f]: s.value }); UI.toast('Ticket actualizado.'); load();
        }));
        wrap.querySelector('[data-send]').addEventListener('click', async () => {
          try { await A.replyTicket(t.id, wrap.querySelector('[data-reply]').value); UI.toast('Respuesta registrada.'); close(); await load(); open(t.id); } catch (e) { UI.error(e); }
        });
        const r = wrap.querySelector('[data-resolve]');
        if (r) r.addEventListener('click', async () => { await A.updateTicket(t.id, { status: 'resolved' }); UI.toast('Ticket resuelto.'); close(); load(); });
        const ro = wrap.querySelector('[data-reopen]');
        if (ro) ro.addEventListener('click', async () => { await A.updateTicket(t.id, { status: 'open' }); UI.toast('Ticket reabierto.'); close(); await load(); open(t.id); });
      },
    });
    history.replaceState(null, '', location.pathname);
  }

  async function create(orgId) {
    const orgs = await A.organizations();
    const r = await UI.modal({
      title: 'Nuevo ticket', size: 'lg',
      fields: [
        { name: 'organization_id', label: 'Empresa', type: 'select', value: orgId || '', required: true, options: [{ value: '', label: 'Selecciona…' }, ...orgs.map((o) => ({ value: o.id, label: o.name }))] },
        { name: 'subject', label: 'Asunto', required: true },
        { name: 'priority', label: 'Prioridad', type: 'select', value: 'medium', options: Object.entries(A.PRIORITY).map(([value, p]) => ({ value, label: `${p.label} (SLA ${{ high: '1 h', medium: '4 h', low: '24 h' }[value]})` })), half: true },
        { name: 'assignee', label: 'Responsable', type: 'select', options: [{ value: '', label: 'Sin asignar' }, ...team.map((m) => ({ value: m.name, label: m.name }))], half: true },
        { name: 'description', label: 'Descripción', type: 'textarea', rows: 4 },
      ],
      submitLabel: 'Crear ticket', onSubmit: (v) => A.createTicket(v),
    });
    if (r) { UI.toast(`Ticket ${r.number} creado.`); await load(); }
  }

  $('#new-ticket-btn').addEventListener('click', () => create());
  await load();
  if (U.qs('id')) open(U.qs('id'));
  if (U.qs('nuevo')) { const o = U.qs('nuevo'); history.replaceState(null, '', location.pathname); create(o); }
});
