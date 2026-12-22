/* Panel del cliente — Agentes de IA */
Vestra.page(async () => {
  const V = Vestra; const U = V.utils; const UI = V.ui; const f = U.fmt; const $ = U.$; const C = UI.C;
  const A = V.services.agents;
  const canWrite = V.layout.guardWrite('agentes', $('#open-create-modal'));
  let filter = 'all';
  const search = $('#agent-search');
  let agents = []; let channels = [];

  function card(a) {
    const ch = channels.find((c) => c.id === a.channel_id);
    const on = a.status === 'active';
    const metric = (label, v) => `<div class="flex flex-col"><span class="font-label text-label-sm ${C.muted}">${label}</span><span class="font-mono text-mono-md ${a.status === 'draft' ? C.muted : C.text} tabular-nums">${v}</span></div>`;
    return `<article data-id="${U.esc(a.id)}" class="agent-card h-full ${C.card} p-gutter-lg flex flex-col justify-between gap-gutter-lg">
      <div class="flex flex-col gap-gutter-base">
        <header class="flex items-start justify-between gap-gutter-sm">
          <div class="flex items-center gap-gutter-md min-w-0">
            <div class="w-10 h-10 rounded-md ${on ? 'bg-light-primary-container dark:bg-dark-primary-container text-light-primary dark:text-dark-on-primary-container' : 'bg-light-surface-subtle dark:bg-dark-surface-subtle text-light-on-surface-muted dark:text-dark-on-surface-muted'} flex items-center justify-center shrink-0"><i data-lucide="${U.esc(a.icon || 'bot')}" class="w-5 h-5 stroke-[1.75]" aria-hidden="true"></i></div>
            <div class="flex flex-col min-w-0"><h2 class="font-title text-title-sm ${C.text} truncate">${U.esc(a.name)}</h2><span class="font-body text-body-sm ${C.muted} truncate">${U.esc(a.channel_id ? a.tagline : 'Pendiente de canal')}</span></div>
          </div>
          <span class="shrink-0">${UI.statusBadge(A.STATUS, a.status)}</span>
        </header>
        <p class="font-body text-body-sm ${C.muted}">${U.esc(a.description || 'Sin descripción. Edita el agente para definir su objetivo.')}</p>
        <div class="grid grid-cols-3 gap-gutter-sm pt-gutter-sm border-t border-light-outline dark:border-dark-outline">
          ${metric('Chats', f.num(a.chats))}${metric('Resolución', a.resolution ? f.pct(a.resolution) : '—')}${metric('Latencia', a.latency ? `${f.dec(a.latency)} s` : '—')}
        </div>
      </div>
      <footer class="flex items-center justify-between gap-gutter-sm pt-gutter-md border-t border-light-outline dark:border-dark-outline">
        <span class="${ch ? C.mono : `font-body text-body-sm ${C.muted}`} truncate">${ch ? U.esc(ch.number) : 'Sin número asignado'}</span>
        <div class="flex items-center gap-gutter-xs shrink-0">
          ${a.status === 'draft'
            ? `<button type="button" data-act="activate" class="px-gutter-md py-1.5 rounded bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary hover:bg-primary-hover font-label text-label-sm transition-colors duration-state-change" ${canWrite ? '' : 'disabled'}>Activar</button>`
            : `<a href="agente.html?id=${encodeURIComponent(a.id)}#personalidad" class="px-gutter-sm py-1.5 rounded ${C.muted} hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-subtle dark:hover:bg-dark-surface-subtle font-label text-label-sm transition-colors duration-state-change">Personalidad</a>`}
          <a href="agente.html?id=${encodeURIComponent(a.id)}" class="px-gutter-md py-1.5 rounded bg-light-surface dark:bg-dark-surface ${C.text} border border-light-outline dark:border-dark-outline hover:bg-light-surface-secondary dark:hover:bg-dark-surface-subtle font-label text-label-sm transition-colors duration-state-change">Editar</a>
          <button type="button" data-act="menu" aria-label="Más acciones de ${U.esc(a.name)}" class="inline-flex items-center justify-center w-8 h-8 rounded ${C.muted} hover:bg-light-surface-subtle dark:hover:bg-dark-surface-subtle"><i data-lucide="more-horizontal" class="w-4 h-4 stroke-[1.75]"></i></button>
        </div>
      </footer>
    </article>`;
  }

  function render() {
    const q = (search.value || '').trim().toLowerCase();
    const counts = { all: agents.length, active: 0, paused: 0, draft: 0 };
    agents.forEach((a) => { counts[a.status]++; });
    const names = { all: 'Todos', active: 'Activos', paused: 'En pausa', draft: 'Borrador' };
    U.$$('.filter-btn').forEach((b) => { b.textContent = `${names[b.dataset.filter]} (${counts[b.dataset.filter]})`; });
    const list = agents.filter((a) => (filter === 'all' || a.status === filter) && (!q || `${a.name} ${a.tagline} ${(channels.find((c) => c.id === a.channel_id) || {}).number || ''}`.toLowerCase().includes(q)));
    const grid = $('#agents-grid');
    grid.innerHTML = list.length ? list.map(card).join('') : `<div class="md:col-span-2 xl:col-span-3 ${C.card}">${UI.emptyState(agents.length
      ? { icon: 'search-x', title: 'Ningún agente coincide', text: 'Cambia el filtro o la búsqueda.' }
      : { icon: 'bot', title: 'Todavía no tienes agentes', text: 'Crea tu primer agente de IA para atender por WhatsApp.', action: canWrite ? `<button type="button" data-href="cliente/agente.html" class="${C.btnPrimary} mt-gutter-sm">Crear agente</button>` : '' })}</div>`;
    UI.icons();
  }

  async function load() { [agents, channels] = await Promise.all([A.list(), V.services.channels.list()]); render(); }

  async function setStatus(a, status) {
    try { await A.setStatus(a.id, status); UI.toast(status === 'active' ? `"${a.name}" activado. Responderá cuando su canal de WhatsApp esté conectado.` : `"${a.name}" en pausa.`); await load(); } catch (e) { UI.error(e); }
  }

  $('#agents-grid').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-act]'); if (!btn) return;
    const a = agents.find((x) => x.id === btn.closest('[data-id]').dataset.id);
    if (btn.dataset.act === 'activate') {
      if (!a.channel_id) { UI.toast('Asigna un número de WhatsApp para activarlo.', 'warning'); location.href = `agente.html?id=${encodeURIComponent(a.id)}`; return; }
      setStatus(a, 'active');
    }
    if (btn.dataset.act === 'menu') {
      V.layout.menu(btn, [
        { label: 'Editar configuración', icon: 'pencil', onClick: () => { location.href = `agente.html?id=${encodeURIComponent(a.id)}`; } },
        { label: 'Activar', icon: 'play', hidden: a.status === 'active', disabled: !canWrite, onClick: () => setStatus(a, 'active') },
        { label: 'Pausar', icon: 'pause', hidden: a.status !== 'active', disabled: !canWrite, onClick: () => setStatus(a, 'paused') },
        { label: 'Duplicar', icon: 'copy', disabled: !canWrite, onClick: async () => { try { const d = await A.duplicate(a.id); UI.toast(`Creado "${d.name}" como borrador.`); load(); } catch (err) { UI.error(err); } } },
        { label: 'Eliminar', icon: 'trash-2', danger: true, disabled: !canWrite, onClick: async () => {
          if (await UI.confirm({ title: `Eliminar "${a.name}"`, message: 'El agente dejará de responder y se perderá su configuración. Las conversaciones se conservan.', confirmLabel: 'Eliminar', danger: true })) {
            try { await A.remove(a.id); UI.toast('Agente eliminado.'); load(); } catch (err) { UI.error(err); }
          } } },
      ]);
    }
  });

  U.$$('.filter-btn').forEach((b) => b.addEventListener('click', () => { filter = b.dataset.filter; UI.setPill(b.parentElement, b); render(); }));
  search.addEventListener('input', U.debounce(render, 120));

  // Creación rápida: crea el borrador y abre la configuración completa
  $('#open-create-modal').addEventListener('click', () => UI.modal({
    title: 'Crear nuevo agente de IA',
    description: 'Define el rol inicial y el canal (WhatsApp, Messenger o Instagram). Podrás completar la personalidad y el conocimiento a continuación.',
    submitLabel: 'Crear y configurar',
    fields: [
      { name: 'type', label: 'Tipo de agente', type: 'select', options: Object.entries(A.TYPES).map(([k, t]) => ({ value: k, label: `${t.label} — ${t.description}` })) },
      { name: 'name', label: 'Nombre del agente', placeholder: 'Ej. Asistente de Implantes', required: true },
      { name: 'channel_id', label: 'Canal', type: 'select', options: [{ value: '', label: 'Asignar más tarde' }, ...channels.map((c) => ({ value: c.id, label: `${V.services.channels.typeOf(c).label} · ${c.number} (${c.label})` }))] },
      { name: 'tone', label: 'Tono de personalidad', type: 'select', options: A.TONES },
    ],
    onSubmit: async (v) => {
      const t = A.TYPES[v.type] || A.TYPES.personalizado;
      const rec = await A.save({ ...v, objective: t.objective, tools: t.tools, system_prompt: t.prompt, icon: t.icon });
      // Esperar a que la base de datos guarde el agente antes de abrir su ficha (si no, la ficha no lo encuentra)
      const db = V.services._db();
      if (db.flush) await db.flush();
      // Comprobar en el servidor que el agente existe de verdad: si la base de datos lo rechazó, no abrir una ficha fantasma
      const cli = V.supabaseAdapter && V.supabaseAdapter.client && V.supabaseAdapter.client();
      if (cli) {
        const { data: saved } = await cli.from('agents').select('id').eq('id', rec.id).maybeSingle();
        if (!saved) throw new V.ServiceError('No se pudo crear el agente: la base de datos lo rechazó. Recarga la página (Ctrl+Shift+R) e inténtalo de nuevo.');
      }
      location.href = `agente.html?id=${encodeURIComponent(rec.id)}&nuevo=1#herramientas`;
    },
  }));

  await load();
});
