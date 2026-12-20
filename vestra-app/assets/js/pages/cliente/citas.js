/* Panel del cliente — Agenda de citas: guía de primeros pasos, KPIs, vista semanal y listado. */
Vestra.page(async () => {
  const V = Vestra; const U = V.utils; const UI = V.ui; const $ = U.$; const C = UI.C; const esc = U.esc; const f = U.fmt;
  const S = V.services.appointments;
  const canWrite = V.layout.guardWrite('citas', $('#new-appt-btn'));
  const DAYS = (V.i18n && V.i18n.days) || ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
  const MONTHS = ((V.i18n && V.i18n.months) || ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic']).map((m) => m.toLowerCase());
  let rows = []; let weekStart = null;

  const money = (n) => {
    if (n === null || n === undefined || n === '') return '—';
    try { return new Intl.NumberFormat('es', { style: 'currency', currency: S.settings().currency }).format(Number(n)); } catch (_) { return f.eur(Number(n)); }
  };
  const niceDate = (date) => { const [y, m, d] = date.split('-').map(Number); return `${DAYS[S.weekday(date)]} ${d} ${MONTHS[m - 1]}${y !== Number(S.today().slice(0, 4)) ? ` ${y}` : ''}`; };
  const mondayOf = (date) => S.addDays(date, -S.weekday(date));
  const isActive = (r) => S.ACTIVE.includes(r.status);

  /* ---------------- Guía de primeros pasos ---------------- */
  function renderGuide() {
    const box = $('#guide');
    if (localStorage.getItem('vestra:guide-citas') === 'hidden') { box.hidden = true; return; }
    const orgId = V.session.orgId();
    const agents = V.services._db().all('agents').filter((a) => a.organization_id === orgId);
    const withAgenda = agents.find((a) => a.tools && a.tools.calendar && (a.services || []).length);
    const contacts = V.services._db().all('contacts').filter((c) => c.organization_id === orgId);
    const steps = [
      { done: !!withAgenda, title: 'Configura tu agente', text: 'Servicios con precio y duración, horario y la herramienta "Agenda de citas" activada.', href: withAgenda ? `agente.html?id=${encodeURIComponent(withAgenda.id)}` : (agents[0] ? `agente.html?id=${encodeURIComponent(agents[0].id)}` : 'agente.html'), cta: agents.length ? 'Abrir agente' : 'Crear agente' },
      { done: rows.length > 0, title: 'Haz una reserva de prueba', text: 'En la ficha del agente, escríbele como un cliente ("quiero cita el martes") y confirma.', href: withAgenda ? `agente.html?id=${encodeURIComponent(withAgenda.id)}` : 'agentes.html', cta: 'Probar agente' },
      { done: contacts.length > 0, title: 'Revisa tus clientes', text: 'Cada persona que reserva aparece en Contactos y Leads, sin duplicados.', href: 'contactos.html', cta: 'Ver contactos' },
      { done: false, title: 'Conecta tu WhatsApp', text: 'Último paso: tus clientes reservarán solos desde WhatsApp, a cualquier hora.', href: 'canales.html', cta: 'Ver canales', soon: true },
    ];
    const done = steps.filter((s) => s.done).length;
    box.hidden = false;
    box.innerHTML = `<div class="${C.card} p-gutter-lg flex flex-col gap-gutter-base">
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-md">
        <div class="flex flex-col gap-gutter-xs"><h2 class="font-headline text-headline-md ${C.text}">Primeros pasos con tu agenda</h2>
          <p class="${C.hint}">${done} de ${steps.length} completados. Sigue estos pasos para que tu agente empiece a reservar citas.</p></div>
        <div class="flex items-center gap-gutter-md"><div class="w-40 h-2 rounded-full bg-light-surface-subtle dark:bg-dark-surface-subtle overflow-hidden" role="progressbar" aria-valuemin="0" aria-valuemax="${steps.length}" aria-valuenow="${done}"><div class="h-full bg-light-primary dark:bg-dark-primary rounded-full" style="width:${(done / steps.length) * 100}%"></div></div>
          <button type="button" id="guide-hide" class="${C.btnGhost}">Ocultar</button></div>
      </div>
      <ol class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-gutter-md">${steps.map((s, i) => `
        <li class="p-gutter-md rounded border ${s.done ? 'border-light-outline dark:border-dark-outline bg-light-surface-secondary dark:bg-dark-surface-subtle' : 'border-light-primary/40 dark:border-dark-primary/40'} flex flex-col gap-gutter-sm">
          <div class="flex items-center gap-gutter-sm">
            <span class="w-6 h-6 rounded-full flex items-center justify-center shrink-0 font-label text-label-sm ${s.done ? 'bg-verde-estado text-white' : 'bg-light-primary-container dark:bg-dark-primary-container text-light-primary dark:text-dark-on-primary-container'}">${s.done ? '<i data-lucide="check" class="w-3.5 h-3.5"></i>' : i + 1}</span>
            <span class="font-label text-label-lg ${C.text}">${esc(s.title)}</span>${s.soon ? UI.badge('Al final', 'neutral') : ''}
          </div>
          <p class="${C.hint} flex-1">${esc(s.text)}</p>
          ${s.done ? `<span class="font-label text-label-sm text-verde-estado">Hecho</span>` : `<a href="${esc(s.href)}" class="${C.btnLink}">${esc(s.cta)} →</a>`}
        </li>`).join('')}</ol>
    </div>`;
    $('#guide-hide').addEventListener('click', () => { localStorage.setItem('vestra:guide-citas', 'hidden'); box.hidden = true; });
    UI.icons();
  }

  /* ---------------- KPIs ---------------- */
  function kpis() {
    const today = S.today(); const week = S.addDays(today, 6);
    const active = rows.filter(isActive);
    const todayList = active.filter((r) => r.date === today);
    const next7 = active.filter((r) => r.date >= today && r.date <= week);
    const revenue = next7.reduce((s, r) => s + Number(r.price || 0), 0);
    const last30 = rows.filter((r) => r.date >= S.addDays(today, -30) && r.date <= today);
    const cancelled = last30.filter((r) => r.status === 'cancelada').length;
    const next = active.find((r) => Date.parse(r.starts_at) > Date.now());
    $('#kpis').innerHTML = [
      UI.kpiCard({ label: 'Citas hoy', value: f.num(todayList.length), icon: 'calendar-check', note: next ? `Próxima: ${next.date === today ? 'hoy' : niceDate(next.date)} a las ${next.time} · ${next.contact_name}` : 'No hay próximas citas' }),
      UI.kpiCard({ label: 'Próximos 7 días', value: f.num(next7.length), icon: 'calendar-range', badge: `${next7.filter((r) => r.source === 'IA').length} por IA`, badgeTone: 'primary' }),
      UI.kpiCard({ label: 'Ingresos previstos (7 días)', value: money(revenue), icon: 'wallet', note: 'Suma del precio de los servicios reservados' }),
      UI.kpiCard({ label: 'Cancelaciones (30 días)', value: f.num(cancelled), icon: 'calendar-x', badge: last30.length ? `${f.dec((cancelled / last30.length) * 100)}%` : '—', badgeTone: cancelled ? 'warning' : 'success', iconTone: 'tertiary' }),
    ].join('');
    UI.icons();
  }

  /* ---------------- Vista semanal ---------------- */
  function renderWeek() {
    const today = S.today();
    const days = Array.from({ length: 7 }, (_, i) => S.addDays(weekStart, i));
    const [, m1, d1] = days[0].split('-').map(Number); const [y2, m2, d2] = days[6].split('-').map(Number);
    $('#week-label').textContent = `${d1} ${MONTHS[m1 - 1]} – ${d2} ${MONTHS[m2 - 1]} ${y2} · zona horaria ${S.settings().tz}`;
    $('#week-grid').innerHTML = days.map((day) => {
      const list = rows.filter((r) => r.date === day && r.status !== 'cancelada');
      const isToday = day === today;
      return `<div class="min-h-40 p-gutter-md flex flex-col gap-gutter-sm ${isToday ? 'bg-light-primary-container/40 dark:bg-dark-primary-container/30' : ''}">
        <div class="flex items-baseline justify-between gap-gutter-xs"><span class="font-label text-label-sm ${isToday ? 'text-light-primary dark:text-dark-primary' : C.muted}">${DAYS[S.weekday(day)]}</span><span class="font-headline text-title-sm ${isToday ? 'text-light-primary dark:text-dark-primary' : C.text} tabular-nums">${Number(day.slice(8))}</span></div>
        ${list.length ? list.map((r) => `<button type="button" data-appt="${esc(r.id)}" class="text-left w-full px-gutter-sm py-1.5 rounded border-l-2 ${r.status === 'completada' ? 'border-light-outline-strong opacity-70' : 'border-light-primary dark:border-dark-primary'} bg-light-surface dark:bg-dark-surface border border-light-outline dark:border-dark-outline hover:border-light-primary transition-colors duration-state-change">
            <span class="block font-mono text-mono-sm ${C.text} tabular-nums">${esc(r.time)}–${esc(r.end_time)}</span>
            <span class="block font-label text-label-sm ${C.text} truncate">${esc(r.contact_name)}</span>
            <span class="block font-body text-body-sm ${C.muted} truncate">${esc(r.service)}</span></button>`).join('') : `<span class="${C.hint}">Libre</span>`}
      </div>`;
    }).join('');
  }
  $('#week-grid').addEventListener('click', (e) => { const b = e.target.closest('[data-appt]'); if (b) openDetail(b.dataset.appt); });
  $('#week-prev').addEventListener('click', () => { weekStart = S.addDays(weekStart, -7); renderWeek(); });
  $('#week-next').addEventListener('click', () => { weekStart = S.addDays(weekStart, 7); renderWeek(); });
  $('#week-today').addEventListener('click', () => { weekStart = mondayOf(S.today()); renderWeek(); });

  /* ---------------- Listado ---------------- */
  const table = new V.DataTable({
    tbody: '#appts-tbody',
    search: '#appt-search', searchFields: ['contact_name', 'contact_phone', 'service', 'notes'],
    filter: (r, st) => {
      const v = st.view || 'upcoming'; const today = S.today();
      if (v === 'upcoming') return isActive(r) && Date.parse(r.ends_at) >= Date.now();
      if (v === 'today') return r.date === today && r.status !== 'cancelada';
      if (v === 'past') return Date.parse(r.ends_at) < Date.now() && r.status !== 'cancelada';
      if (v === 'cancelada') return r.status === 'cancelada';
      return true;
    },
    empty: { icon: 'calendar-days', title: 'No hay citas en esta vista', text: 'Las citas que reserve tu agente de IA aparecerán aquí al instante. También puedes añadirlas a mano con "Nueva cita".' },
    onRowClick: (r) => openDetail(r.id),
    render: (r) => `<tr data-id="${esc(r.id)}" class="${C.tr}">
      <td class="${C.tdSm}"><div class="flex flex-col"><span class="font-body text-body-md ${C.text}">${esc(niceDate(r.date))}</span><span class="${C.mono}">${esc(r.time)}–${esc(r.end_time)}</span></div></td>
      <td class="${C.tdSm}"><div class="flex flex-col"><span class="font-body text-body-md ${C.text}">${esc(r.contact_name)}</span><span class="${C.mono}">${esc(r.contact_phone)}</span></div></td>
      <td class="${C.tdSm}"><span class="font-body text-body-sm ${C.text}">${esc(r.service)}</span></td>
      <td class="${C.tdSm}">${r.source === 'IA' ? UI.badge('Agente IA', 'primary') : UI.badge('Manual', 'neutral')}</td>
      <td class="${C.tdSm}">${UI.statusBadge(S.STATUS, r.status)}</td>
      <td class="${C.tdSm} text-right"><span class="font-mono text-mono-md ${C.text} tabular-nums">${esc(money(r.price))}</span></td>
      <td class="${C.tdSm} text-right"><button type="button" data-detail class="${C.btnSm}">Ver</button></td>
    </tr>`,
  });
  $('#appts-tbody').addEventListener('click', (e) => { const b = e.target.closest('[data-detail]'); if (b) openDetail(b.closest('tr').dataset.id); });
  UI.renderPills($('#appt-filters'), [
    { value: 'upcoming', label: 'Próximas' }, { value: 'today', label: 'Hoy' }, { value: 'past', label: 'Pasadas' }, { value: 'cancelada', label: 'Canceladas' }, { value: 'all', label: 'Todas' },
  ], 'upcoming', (v) => table.setFilter('view', v));

  async function load() {
    rows = await S.list();
    if (!weekStart) weekStart = mondayOf(S.today());
    renderGuide(); kpis(); renderWeek(); table.setRows(rows); UI.icons();
  }

  /* ---------------- Detalle y acciones ---------------- */
  async function openDetail(id) {
    const r = rows.find((x) => x.id === id);
    if (!r) { UI.toast('La cita no existe en tu organización.', 'error'); return; }
    const future = Date.parse(r.ends_at) >= Date.now();
    // Recordatorio al cliente (lo programa la base de datos al guardar la cita)
    const rem = V.services._db().all('message_outbox').find((m) => m.appointment_id === r.id && m.kind === 'client_reminder');
    const remAt = rem ? new Intl.DateTimeFormat('es', { timeZone: S.settings().tz, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(rem.send_at)) : '';
    const REM = {
      pendiente: [`Programado para el ${remAt}. Se enviará por WhatsApp cuando esté conectado.`, 'primary'],
      enviado: [`Enviado el ${remAt}.`, 'success'], sin_canal: ['No se envió: WhatsApp no estaba conectado.', 'warning'],
      cancelado: ['Cancelado (la cita se canceló o cambió).', 'neutral'], fallido: [`No se pudo enviar${rem && rem.error ? `: ${rem.error}` : ''}.`, 'error'],
    };
    const remHtml = rem ? `${UI.badge(rem.status === 'pendiente' ? 'Programado' : rem.status === 'sin_canal' ? 'Sin WhatsApp' : rem.status.charAt(0).toUpperCase() + rem.status.slice(1), REM[rem.status][1])} <span class="${C.hint}">${esc(REM[rem.status][0])}</span>`
      : `<span class="${C.hint}">${isActive(r) && future ? 'Sin recordatorio (si acabas de crear la cita, recarga la página; revisa también <a class="underline" href="configuracion.html#avisos">Avisos</a>).' : 'Sin recordatorio.'}</span>`;
    await UI.drawer({
      title: r.service, subtitle: `${niceDate(r.date)} · ${r.time}–${r.end_time}`,
      body: `<div class="flex flex-wrap items-center gap-gutter-sm">${UI.statusBadge(S.STATUS, r.status)}${r.source === 'IA' ? UI.badge(`Reservada por ${r.agent_name}`, 'primary') : UI.badge('Añadida a mano', 'neutral')}</div>
        ${UI.dl([['Cliente', esc(r.contact_name)], ['Teléfono', `<span class="font-mono">${esc(r.contact_phone || '—')}</span>`], ['Precio', esc(money(r.price))], ['Creada', esc(f.date(r.created_at))]])}
        <div class="flex flex-col gap-gutter-xs"><span class="font-label text-label-sm ${C.muted}">Recordatorio al cliente</span><div class="flex flex-wrap items-center gap-gutter-sm">${remHtml}</div></div>
        ${r.notes ? `<div class="flex flex-col gap-gutter-xs"><span class="font-label text-label-sm ${C.muted}">Notas</span><p class="font-body text-body-sm ${C.text} whitespace-pre-wrap">${esc(r.notes)}</p></div>` : ''}
        ${r.contact_id ? `<a href="contactos.html?id=${encodeURIComponent(r.contact_id)}" class="${C.btnSecondary}"><i data-lucide="user" class="w-4 h-4 stroke-[1.75]"></i>Ver ficha del cliente</a>` : ''}`,
      footer: canWrite && isActive(r) ? `${future ? `<button type="button" data-cancel class="${C.btnGhost} text-error mr-auto">Cancelar cita</button>` : '<span class="mr-auto"></span>'}<button type="button" data-done class="${C.btnPrimary}"><i data-lucide="check" class="w-4 h-4"></i>Marcar completada</button>` : '',
      onOpen: (wrap, close) => {
        const c = wrap.querySelector('[data-cancel]');
        if (c) c.addEventListener('click', async () => {
          close();
          if (await UI.confirm({ title: 'Cancelar cita', message: `${r.contact_name} · ${r.service}, ${niceDate(r.date)} a las ${r.time}. El hueco quedará libre para otros clientes.`, confirmLabel: 'Cancelar cita', danger: true })) {
            try { await S.setStatus(r.id, 'cancelada'); UI.toast('Cita cancelada.'); await load(); } catch (err) { UI.error(err); }
          }
        });
        const d = wrap.querySelector('[data-done]');
        if (d) d.addEventListener('click', async () => {
          close();
          try { await S.setStatus(r.id, 'completada'); UI.toast('Cita completada. El contacto pasa a "Cliente".'); await load(); } catch (err) { UI.error(err); }
        });
      },
    });
  }

  async function create() {
    const cat = S.catalog();
    const r = await UI.modal({
      title: 'Nueva cita', size: 'lg',
      description: 'Para reservas que llegan por teléfono o en persona. Si el cliente ya existe (mismo teléfono) se usa su ficha.',
      fields: [
        { name: 'name', label: 'Nombre del cliente', required: true, half: true },
        { name: 'phone', label: 'Teléfono', required: true, placeholder: '+34 600 000 000', half: true, mono: true },
        cat.length
          ? { name: 'service', label: 'Servicio', type: 'select', required: true, options: [{ value: '', label: 'Elige un servicio…' }, ...cat.map((s) => ({ value: s.name, label: `${s.name}${s.price != null ? ` · ${money(s.price)}` : ''}${s.duration_min ? ` · ${s.duration_min} min` : ''}` }))] }
          : { name: 'service', label: 'Servicio', required: true, placeholder: 'Ej. Corte de pelo' },
        { name: 'date', label: 'Fecha', type: 'date', required: true, value: S.today(), half: true },
        { name: 'time', label: 'Hora', type: 'time', required: true, value: '10:00', step: 300, half: true },
        { name: 'duration_min', label: 'Duración (min)', type: 'number', min: 5, max: 600, step: 5, value: 30, half: true },
        { name: 'price', label: 'Precio', type: 'number', min: 0, step: 0.5, value: '', half: true, placeholder: 'opcional' },
        { name: 'notes', label: 'Notas', type: 'textarea', rows: 2, placeholder: 'opcional' },
      ],
      submitLabel: 'Guardar cita',
      onOpen: (form) => {
        const sel = form.querySelector('select[name="service"]');
        if (sel) sel.addEventListener('change', () => {
          const s = cat.find((x) => x.name === sel.value); if (!s) return;
          if (s.duration_min) form.querySelector('[name="duration_min"]').value = s.duration_min;
          form.querySelector('[name="price"]').value = s.price ?? '';
        });
      },
      onSubmit: (v) => S.create(v),
    });
    if (r) { UI.toast('Cita guardada en tu agenda.'); await load(); }
  }

  $('#new-appt-btn').addEventListener('click', () => create());
  $('#export-appts').addEventListener('click', () => {
    const list = table.filtered();
    if (!list.length) { UI.toast('No hay citas para exportar con el filtro actual.', 'warning'); return; }
    U.download(`agenda-${S.today()}.csv`, S.toCSV(list), 'text/csv;charset=utf-8');
    UI.toast(`Exportadas ${list.length} citas.`);
  });

  await load();
});
