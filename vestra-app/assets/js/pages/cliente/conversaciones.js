/* Panel del cliente — Bandeja de conversaciones de WhatsApp, Messenger e Instagram (?id=cv_xxx abre una conversación) */
Vestra.page(async () => {
  const V = Vestra; const U = V.utils; const UI = V.ui; const $ = U.$; const C = UI.C; const esc = U.esc; const f = U.fmt;
  const S = V.services.conversations;
  const canWrite = V.session.canWrite('conversaciones');
  let list = []; let current = null; let filter = 'all';
  // WhatsApp está conectado si la línea de la conversación está conectada con Meta (lo marca solo el servidor)
  const lineConnected = (c) => { const ch = c && c.channel_id ? V.services._db().get('channels', c.channel_id) : null; return !!(ch && ch.status === 'connected'); };

  const FILTERS = [
    { value: 'all', label: 'Todas', test: () => true },
    { value: 'ai', label: 'IA', test: (c) => c.status === 'ai' },
    { value: 'attention', label: 'Requieren atención', test: (c) => c.status === 'handoff' || c.status === 'human' },
    { value: 'resolved', label: 'Resueltas', test: (c) => c.status === 'resolved' },
  ];
  UI.renderPills($('#conv-filters'), FILTERS, 'all', (v) => { filter = v; renderList(); });
  $('#conv-filters').classList.add('flex-wrap');

  function summary() {
    const ai = list.filter((c) => c.status === 'ai' || c.status === 'resolved').length;
    const hum = list.filter((c) => c.status === 'handoff' || c.status === 'human').length;
    $('#inbox-summary').textContent = `${ai} atendidas por IA · ${hum} con equipo humano`;
  }

  function renderList() {
    const q = ($('#conv-search').value || '').trim().toLowerCase();
    const test = FILTERS.find((x) => x.value === filter).test;
    const rows = list.filter((c) => test(c) && (!q || `${c.contact.name || ''} ${c.contact.phone || ''} ${c.contact.instagram_username || ''} ${c.intent || ''}`.toLowerCase().includes(q)));
    $('#thread-list').innerHTML = rows.length ? rows.map((c) => {
      const on = current && current.id === c.id;
      return `<button type="button" data-id="${esc(c.id)}" ${on ? 'aria-current="true"' : ''} class="p-gutter-base text-left ${on ? 'bg-light-primary-container/40 dark:bg-dark-primary-container/40' : 'hover:bg-light-surface-secondary dark:hover:bg-dark-surface-subtle'} transition-colors duration-state-change flex flex-col gap-gutter-xs">
        <div class="flex items-center justify-between gap-gutter-sm">
          <span class="flex items-center gap-gutter-sm min-w-0"><span class="font-label text-label-lg ${C.text} truncate">${esc(c.contact.name)}</span>${c.unread ? '<span class="w-2 h-2 rounded-full bg-light-primary dark:bg-dark-primary shrink-0" aria-label="No leída"></span>' : ''}</span>
          <span class="${C.mono} shrink-0">${esc(f.time(c.updated_at))}</span>
        </div>
        <p class="font-body text-body-sm ${C.muted} line-clamp-1">${esc(c.last ? c.last.text : '')}</p>
        <div class="flex items-center justify-between gap-gutter-sm pt-1">
          <span class="font-mono text-mono-sm text-light-primary dark:text-dark-primary truncate">${esc(c.agent.name)}${(() => { const ch = c.channel_id ? V.services._db().get('channels', c.channel_id) : null; return ch ? ` · ${esc(V.services.channels.typeOf(ch).label)}` : ''; })()}</span>
          ${UI.statusBadge(S.STATUS, c.status)}
        </div>
      </button>`;
    }).join('') : UI.emptyState(list.length ? { icon: 'search-x', title: 'Sin coincidencias', text: 'Cambia el filtro o la búsqueda.' } : { icon: 'message-circle', title: 'Aún no hay conversaciones', text: 'Llegarán aquí cuando WhatsApp esté conectado y tus agentes empiecen a atender.' });
  }

  function bubble(m, c) {
    const time = f.time(m.at);
    if (m.from === 'system') return `<p class="self-center max-w-[90%] text-center font-mono text-mono-sm ${C.muted} px-gutter-md py-1 rounded-full bg-light-surface-subtle dark:bg-dark-surface-subtle">${esc(m.text)} · ${esc(time)}</p>`;
    if (m.from === 'contact') return `<div class="self-end max-w-[85%] rounded-md rounded-tr-none bg-light-primary text-light-on-primary p-gutter-md">
      <p class="font-body text-body-sm whitespace-pre-wrap">${esc(m.text)}</p><span class="block mt-1 font-mono text-mono-sm text-light-on-primary text-right">${esc(time)}</span></div>`;
    const isAI = m.from === 'ai';
    const delivery = m.delivery === 'queued' ? ' · <span class="text-warning" title="WhatsApp Cloud API no está conectado: el mensaje no se ha enviado">En cola, sin enviar</span>' : m.delivery === 'sent' ? ' · Enviado' : '';
    return `<div class="self-start max-w-[88%] rounded-md rounded-tl-none bg-light-surface dark:bg-dark-surface border ${isAI ? 'border-light-outline dark:border-dark-outline' : 'border-azul-tecnologico/40'} p-gutter-md shadow-[0_1px_2px_rgba(17,24,39,0.03)]">
      <span class="block mb-1 font-mono text-mono-sm ${isAI ? 'text-light-primary dark:text-dark-primary' : 'text-azul-tecnologico dark:text-dark-tertiary'}">${esc(isAI ? `${c.agent.name} · IA` : `${m.author || 'Operador'} · Equipo`)}</span>
      <p class="font-body text-body-sm ${C.text} whitespace-pre-wrap">${esc(m.text)}</p>
      <span class="block mt-1 font-mono text-mono-sm ${C.muted} text-right">${esc(time)}${isAI && m.latency ? ` · ${esc(f.dec(m.latency))} s` : ''}${delivery}</span></div>`;
  }

  function renderChat() {
    const pane = $('#chat-pane');
    const take = $('#takeover-btn');
    const input = $('#chat-input'); const send = $('#chat-send');
    if (!current) {
      $('#chat-name').textContent = 'Selecciona una conversación';
      $('#chat-phone').textContent = '—';
      $('#chat-messages').innerHTML = UI.emptyState({ icon: 'messages-square', title: 'Ninguna conversación abierta', text: 'Elige una conversación de la lista para ver el hilo.' });
      take.hidden = true; input.disabled = true; send.disabled = true;
      $('#contact-pane').innerHTML = '';
      return;
    }
    const c = current;
    $('#chat-name').textContent = c.contact.name;
    const ch = c.channel_id ? V.services._db().get('channels', c.channel_id) : null;
    const who = c.contact.phone || (c.contact.instagram_username ? `@${c.contact.instagram_username}` : '');
    $('#chat-phone').textContent = [who, ch ? V.services.channels.typeOf(ch).label : 'WhatsApp'].filter(Boolean).join(' · ');
    const box = $('#chat-messages');
    box.innerHTML = c.messages.map((m) => bubble(m, c)).join('') + (lineConnected(c) ? '' :`<p class="self-center font-body text-body-sm ${C.muted} text-center max-w-prose">WhatsApp aún no está conectado. Las respuestas manuales se guardan en cola y no llegan al contacto.</p>`);
    box.scrollTop = box.scrollHeight;
    take.hidden = false;
    take.disabled = !canWrite;
    take.textContent = c.status === 'human' ? 'Devolver a la IA' : c.status === 'resolved' ? 'Reabrir con operador' : 'Tomar control';
    input.disabled = !canWrite; send.disabled = !canWrite;
    input.placeholder = canWrite ? 'Escribe una respuesta manual como operador...' : 'Tu rol no permite responder';
    renderContact();
    pane.dataset.id = c.id;
  }

  function renderContact() {
    const c = current; const ct = c.contact; const stage = V.services.contacts.STAGES[ct.stage] || { label: '—' };
    const resolveBtn = c.status !== 'resolved' && canWrite ? `<button type="button" id="resolve-btn" class="${C.btnSecondary} w-full"><i data-lucide="check-circle-2" class="w-4 h-4 stroke-[1.75]"></i>Marcar como resuelta</button>` : '';
    $('#contact-pane').innerHTML = `
      <div class="flex flex-col gap-gutter-xs pb-gutter-md border-b border-light-outline dark:border-dark-outline">
        <span class="font-label text-label-sm ${C.muted}">Ficha del contacto</span>
        <h3 class="font-headline text-headline-md ${C.text}">${esc(ct.name)}</h3>
        <span class="${C.mono}">${esc(stage.label)}${ct.score !== undefined ? ` · Score ${esc(ct.score)}/100` : ''}</span>
      </div>
      <div class="flex flex-col gap-gutter-xs">
        <span class="font-label text-label-sm ${C.muted}">Resumen IA</span>
        <p class="font-body text-body-sm ${C.text}">${esc(ct.summary || 'Sin resumen todavía.')}</p>
      </div>
      ${UI.dl([
        ['Etapa CRM', UI.statusBadge(V.services.contacts.STAGES, ct.stage)],
        ['Interés', esc(ct.interest || '—')],
        ['Valor estimado', esc(f.eur(ct.value || 0))],
        ['Estado', UI.statusBadge(S.STATUS, c.status)],
        ['Agente', esc(c.agent.name)],
        ['Intención', esc(c.intent || '—')],
      ])}
      <div class="flex flex-col gap-gutter-sm">
        ${resolveBtn}
        ${V.session.can('contactos') ? `<a href="contactos.html?id=${encodeURIComponent(ct.id || '')}" class="${C.btnGhost} w-full"><i data-lucide="user" class="w-4 h-4 stroke-[1.75]"></i>Ver contacto en CRM</a>` : ''}
      </div>`;
    const rb = $('#resolve-btn');
    if (rb) rb.addEventListener('click', () => setStatus('resolved', 'Conversación marcada como resuelta.'));
    UI.icons();
  }

  async function open(id, { scroll = false } = {}) {
    current = list.find((c) => c.id === id) || null;
    if (current && current.unread) { await S.markRead(id); current.unread = false; V.layout.refreshBadges(); }
    history.replaceState(null, '', current ? `?id=${encodeURIComponent(id)}` : location.pathname);
    renderList(); renderChat();
    if (scroll && window.innerWidth < 1280) $('#chat-pane').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  async function reload(keepId) {
    list = await S.list();
    if (keepId) current = list.find((c) => c.id === keepId) || null;
    summary(); renderList(); renderChat();
  }

  async function setStatus(status, msg) {
    try { await S.setStatus(current.id, status); UI.toast(msg); await reload(current.id); } catch (e) { UI.error(e); }
  }

  $('#thread-list').addEventListener('click', (e) => { const b = e.target.closest('button[data-id]'); if (b) open(b.dataset.id, { scroll: true }); });
  $('#conv-search').addEventListener('input', U.debounce(renderList, 120));
  $('#takeover-btn').addEventListener('click', () => {
    if (!current) return;
    if (current.status === 'human') setStatus('ai', 'La conversación vuelve al agente de IA.');
    else setStatus('human', 'Has tomado el control. La IA dejará de responder en esta conversación.');
  });

  async function send() {
    const input = $('#chat-input');
    if (!current || !input.value.trim()) return;
    try {
      await S.sendOperatorMessage(current.id, input.value);
      input.value = '';
      if (!lineConnected(current)) UI.toast('Mensaje guardado en cola. Se enviará cuando WhatsApp Cloud API esté conectado.', 'warning');
      await reload(current.id);
    } catch (e) { UI.error(e); }
  }
  $('#chat-send').addEventListener('click', send);
  $('#chat-input').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } });

  list = await S.list();
  summary();
  const wanted = U.qs('id');
  if (wanted && !list.some((c) => c.id === wanted)) UI.toast('La conversación no existe en tu organización.', 'error');
  await open(wanted && list.some((c) => c.id === wanted) ? wanted : (window.innerWidth >= 1280 && list[0] ? list[0].id : null));

  // Mensajes nuevos de WhatsApp: los escribe el servidor, así que se vuelven a leer cada pocos segundos
  const db = V.services._db();
  if (db.refreshInbox) {
    let busy = false;
    setInterval(async () => {
      if (busy || document.hidden) return;
      busy = true;
      try {
        if (await db.refreshInbox()) {
          const box = $('#chat-messages'); const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
          const keepId = current && current.id;
          list = await S.list();
          current = keepId ? list.find((c) => c.id === keepId) || null : current;
          summary(); renderList();
          if (current) {
            const top = box.scrollTop; renderChat(); if (!atBottom) box.scrollTop = top;
            if (current.unread) { await S.markRead(current.id); current.unread = false; renderList(); }
          }
          V.layout.refreshBadges();
        }
      } catch (e) { console.warn('[conversaciones] refresco', e); }
      busy = false;
    }, 6000);
  }
});
