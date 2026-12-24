/* Panel del cliente — Crear / editar agente de IA (?id=ag_xxx) */
Vestra.page(async () => {
  const V = Vestra; const U = V.utils; const UI = V.ui; const $ = U.$; const C = UI.C; const esc = U.esc;
  const A = V.services.agents;
  const id = U.qs('id');
  const main = $('main');
  const [channels, docs, settings] = await Promise.all([V.services.channels.list(), V.services.knowledge.list(), Promise.resolve(V.services._db().getObject('settings'))]);
  let agent = id ? await A.get(id) : null;
  if (id && !agent) { UI.toast('El agente no existe o no pertenece a tu organización.', 'error'); setTimeout(() => { location.href = 'agentes.html'; }, 1200); return; }

  const els = {
    name: $('#agent-name-input'), objective: $('#agent-objective'), channel: $('#agent-channel'), prompt: $('#agent-prompt'),
    welcome: $('#welcome-input'), temp: $('#temp-slider'), tempValue: $('#temp-value'), human: $('#rule-human'), urgency: $('#rule-urgency'),
  };
  const canWrite = V.layout.guardWrite('agentes', $('#save-draft-btn'), $('#save-activate-btn'), $('#delete-agent-btn'));
  if (!canWrite) U.$$('input, select, textarea, .tone-btn', main).forEach((el) => { el.disabled = true; });

  // Opciones reales: canales y objetivos de la organización
  els.objective.innerHTML = A.OBJECTIVES.map((o) => `<option>${esc(o)}</option>`).join('');
  els.channel.innerHTML = `<option value="">Sin asignar (no se puede activar)</option>${channels.map((c) => `<option value="${esc(c.id)}">${esc(V.services.channels.typeOf(c).label)} · ${esc(c.number)} · ${esc(c.label)}${c.status !== 'connected' ? ` (${esc(V.services.channels.STATUS[c.status].label.toLowerCase())})` : ''}</option>`).join('')}`;
  els.channel.insertAdjacentHTML('afterend', `<span data-error-for="channel_id" hidden class="font-body text-body-sm text-error"></span>${channels.length ? '' : `<span class="${C.hint}">No tienes canales registrados. <a href="canales.html" class="${C.btnLink}">Añadir canal</a></span>`}`);
  els.name.insertAdjacentHTML('afterend', '<span data-error-for="name" hidden class="font-body text-body-sm text-error"></span>');
  els.welcome.insertAdjacentHTML('afterend', '<span data-error-for="welcome" hidden class="font-body text-body-sm text-error"></span>');
  els.welcome.maxLength = 1024;

  let tone = 'Profesional cercano';
  let selectedDocs = [];

  /* ---------- Sección 4: tipo de agente, herramientas, servicios y horario ---------- */
  const sectionCls = $('#agent-docs').closest('section').className;
  $('#agent-docs').closest('section').insertAdjacentHTML('afterend', `
    <section id="herramientas" class="${sectionCls}">
      <header class="flex flex-col gap-gutter-xs pb-gutter-md border-b border-light-outline dark:border-dark-outline">
        <h2 class="font-headline text-headline-md ${C.text}">4. Tipo, herramientas, servicios y horario</h2>
        <p class="${C.hint}">El tipo define qué puede hacer el agente. Todos usan el mismo motor de Vestra: solo cambian las herramientas activas y los datos del negocio.</p>
      </header>
      <div class="flex flex-col gap-gutter-sm">
        <span class="${C.label}">Tipo de agente</span>
        <div id="agent-type" class="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm"></div>
      </div>
      <div class="flex flex-col gap-gutter-sm">
        <span class="${C.label}">Herramientas activas</span>
        <div id="agent-tools" class="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm"></div>
        <p class="${C.hint}"><i data-lucide="check-circle-2" class="inline w-3.5 h-3.5 -mt-0.5 text-success"></i> Las citas se guardan en tu <a href="citas.html" class="${C.btnLink}">Agenda</a> y los clientes en <a href="contactos.html" class="${C.btnLink}">Contactos y Leads</a>, solo visibles para tu negocio.</p>
      </div>
      <div class="flex flex-col gap-gutter-sm">
        <div class="flex items-center justify-between gap-gutter-sm"><span class="${C.label}">Servicios y precios</span><button type="button" id="add-service" class="${C.btnLink} inline-flex items-center gap-1"><i data-lucide="plus" class="w-3.5 h-3.5"></i>Añadir servicio</button></div>
        <div id="agent-services" class="flex flex-col gap-gutter-sm"></div>
        <span data-error-for="services" hidden class="font-body text-body-sm text-error"></span>
      </div>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-gutter-base">
        <div class="flex flex-col gap-gutter-sm sm:col-span-2">
          <span class="${C.label}">Días de atención</span>
          <div id="agent-days" class="flex flex-wrap gap-gutter-xs"></div>
        </div>
        <label class="flex flex-col gap-gutter-xs"><span class="${C.label}">Abre</span><input id="hours-open" type="time" class="${C.input} font-mono"></label>
        <label class="flex flex-col gap-gutter-xs"><span class="${C.label}">Cierra</span><input id="hours-close" type="time" class="${C.input} font-mono"><span data-error-for="hours" hidden class="font-body text-body-sm text-error"></span></label>
        <label class="flex flex-col gap-gutter-xs"><span class="${C.label}">Zona horaria</span><select id="agent-tz" class="${C.input}">${['Europe/Madrid', 'America/Bogota', 'America/Mexico_City', 'America/Lima', 'America/Santiago', 'America/Argentina/Buenos_Aires', 'America/Caracas', 'America/New_York'].map((z) => `<option>${z}</option>`).join('')}</select></label>
        <label class="flex flex-col gap-gutter-xs"><span class="${C.label}">Moneda</span><select id="agent-currency" class="${C.input}">${['EUR', 'COP', 'MXN', 'USD', 'PEN', 'CLP', 'ARS'].map((z) => `<option>${z}</option>`).join('')}</select></label>
      </div>
    </section>`);

  let agentType = 'citas'; let tools = {}; let services = []; let hours = A.DEFAULT_HOURS;
  const pill = (on) => on ? 'border-light-primary bg-light-primary-container dark:bg-dark-primary-container text-light-primary dark:text-dark-on-primary-container' : `border-light-outline dark:border-dark-outline ${C.muted}`;

  function renderType() {
    $('#agent-type').innerHTML = Object.entries(A.TYPES).map(([k, t]) => `
      <button type="button" data-type="${k}" ${canWrite ? '' : 'disabled'} aria-pressed="${k === agentType}" class="text-left p-gutter-md rounded border ${k === agentType ? 'border-light-primary ring-1 ring-light-primary' : 'border-light-outline dark:border-dark-outline hover:border-light-outline-strong'} flex gap-gutter-md transition-colors duration-state-change">
        <i data-lucide="${t.icon}" class="w-5 h-5 shrink-0 ${k === agentType ? 'text-light-primary dark:text-dark-primary' : C.muted}"></i>
        <span class="flex flex-col"><span class="font-label text-label-lg ${C.text}">${esc(t.label)}</span><span class="${C.hint}">${esc(t.description)}</span></span>
      </button>`).join('');
    UI.icons();
  }
  function renderTools() {
    $('#agent-tools').innerHTML = Object.entries(A.TOOLS).map(([k, t]) => `
      <label class="flex items-start gap-gutter-md p-gutter-md rounded border border-light-outline dark:border-dark-outline cursor-pointer">
        <input type="checkbox" data-tool="${k}" ${tools[k] ? 'checked' : ''} ${canWrite ? '' : 'disabled'} class="mt-0.5 rounded-sm border-light-outline-strong text-light-primary focus:ring-light-primary">
        <span class="flex flex-col min-w-0"><span class="flex items-center gap-gutter-xs font-label text-label-sm ${C.text}"><i data-lucide="${t.icon}" class="w-4 h-4"></i>${esc(t.label)}</span>
        <span class="${C.hint}">${esc(t.hint)}</span></span>
      </label>`).join('');
    UI.icons();
  }
  function renderServices() {
    const cur = A.withDefaults({ currency: $('#agent-currency').value }).currency;
    $('#agent-services').innerHTML = services.length ? services.map((s, i) => `
      <div class="grid grid-cols-12 gap-gutter-sm items-center" data-i="${i}">
        <input data-f="name" value="${esc(s.name)}" placeholder="Servicio (ej. Corte clásico)" aria-label="Nombre del servicio" class="${C.input} col-span-12 sm:col-span-6">
        <input data-f="duration_min" type="number" min="5" step="5" value="${esc(s.duration_min || '')}" placeholder="Min" aria-label="Duración en minutos" class="${C.input} font-mono col-span-5 sm:col-span-2">
        <input data-f="price" type="number" min="0" step="0.01" value="${s.price ?? ''}" placeholder="Precio ${esc(cur)}" aria-label="Precio" class="${C.input} font-mono col-span-5 sm:col-span-3">
        <button type="button" data-remove="${i}" aria-label="Quitar servicio" class="col-span-2 sm:col-span-1 inline-flex justify-center ${C.muted} hover:text-error"><i data-lucide="trash-2" class="w-4 h-4"></i></button>
      </div>`).join('') : `<p class="${C.hint}">Sin servicios. ${tools.calendar ? 'Un agente con agenda necesita al menos uno para calcular la duración de cada cita.' : 'Añádelos si quieres que el agente informe precios.'}</p>`;
    if (!canWrite) U.$$('#agent-services input, #agent-services button').forEach((el) => { el.disabled = true; });
    UI.icons();
  }
  function renderHours() {
    $('#agent-days').innerHTML = A.DAYS.map((d, i) => `<button type="button" data-day="${i}" ${canWrite ? '' : 'disabled'} aria-pressed="${hours.days.includes(i)}" class="px-gutter-md py-1.5 rounded-full border font-label text-label-sm ${pill(hours.days.includes(i))}">${d}</button>`).join('');
    $('#hours-open').value = hours.open; $('#hours-close').value = hours.close;
  }

  $('#agent-type').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-type]'); if (!b || b.disabled || b.dataset.type === agentType) return;
    const t = A.TYPES[b.dataset.type];
    agentType = b.dataset.type; tools = { ...t.tools };
    if (t.prompt && (!els.prompt.value.trim() || await UI.confirm({ title: `Usar instrucciones de "${t.label}"`, message: 'Puedes reemplazar las instrucciones actuales por la plantilla de este tipo de agente, o conservar las tuyas.', confirmLabel: 'Usar plantilla', cancelLabel: 'Conservar las mías' }))) els.prompt.value = t.prompt;
    els.objective.value = t.objective;
    renderType(); renderTools(); renderServices(); markDirty();
  });
  $('#agent-tools').addEventListener('change', (e) => { const k = e.target.dataset.tool; if (k) { tools[k] = e.target.checked; renderTools(); renderServices(); } });
  $('#add-service').addEventListener('click', () => { services.push({ name: '', duration_min: 30, price: null }); renderServices(); markDirty(); const last = U.$$('#agent-services [data-f="name"]').pop(); if (last) last.focus(); });
  $('#agent-services').addEventListener('input', (e) => { const row = e.target.closest('[data-i]'); if (row) services[Number(row.dataset.i)][e.target.dataset.f] = e.target.value; });
  $('#agent-services').addEventListener('click', (e) => { const b = e.target.closest('[data-remove]'); if (b) { services.splice(Number(b.dataset.remove), 1); renderServices(); markDirty(); } });
  $('#agent-days').addEventListener('click', (e) => { const b = e.target.closest('[data-day]'); if (!b || b.disabled) return; const d = Number(b.dataset.day); hours = { ...hours, days: hours.days.includes(d) ? hours.days.filter((x) => x !== d) : [...hours.days, d].sort() }; renderHours(); markDirty(); });
  $('#hours-open').addEventListener('change', (e) => { hours = { ...hours, open: e.target.value }; });
  $('#hours-close').addEventListener('change', (e) => { hours = { ...hours, close: e.target.value }; });
  $('#agent-currency').addEventListener('change', renderServices);

  /* ---- Guías de estilo: indicaciones rápidas de tono que el agente cumple por encima de todo (se guardan en rules.guidelines) ---- */
  const GUIDE_CHIPS = ['Sé más amable y cercano', 'Respuestas más cortas (2-3 frases)', 'Usa emojis con moderación', 'No uses emojis', 'Trata al cliente de usted', 'Tutea al cliente', 'Termina con una pregunta para avanzar', 'Ofrece reservar cita cuando encaje'];
  els.prompt.closest('label').insertAdjacentHTML('afterend', `<div class="flex flex-col gap-gutter-xs">
      <span class="font-label text-label-sm ${C.text}">Guías de estilo</span>
      <div id="guide-chips" class="flex flex-wrap gap-gutter-xs">${GUIDE_CHIPS.map((g) => `<button type="button" data-guide="${esc(g)}" class="inline-flex items-center gap-1 px-gutter-sm py-1 rounded-full border border-light-outline dark:border-dark-outline font-body text-body-sm text-light-on-surface-muted dark:text-dark-on-surface-muted hover:border-light-primary hover:text-light-primary transition-colors duration-state-change"><i data-lucide="plus" class="w-3.5 h-3.5"></i>${esc(g)}</button>`).join('')}</div>
      <textarea id="agent-guidelines" rows="3" maxlength="2000" placeholder="Ej. Sé más amable. Respuestas más cortas. No hables de la competencia." class="w-full rounded border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface px-gutter-md py-gutter-sm font-body text-body-md text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:ring-1 focus:ring-light-primary transition-colors duration-state-change"></textarea>
      <span class="font-body text-body-sm text-light-on-surface-muted dark:text-dark-on-surface-muted">Indicaciones de tono y estilo que el agente cumple siempre. Pulsa una sugerencia para añadirla o escribe las tuyas, una por línea.</span>
    </div>`);
  U.$$('[data-guide]').forEach((b) => b.addEventListener('click', () => {
    const ta = $('#agent-guidelines'); const line = `- ${b.dataset.guide}`;
    if (!ta.value.split('\n').some((l) => l.trim() === line)) { ta.value = `${ta.value.trim()}${ta.value.trim() ? '\n' : ''}${line}`; ta.dispatchEvent(new Event('input', { bubbles: true })); }
  }));
  if (!canWrite) { $('#agent-guidelines').disabled = true; U.$$('[data-guide]').forEach((b) => { b.disabled = true; }); }

  /* ---- Adjuntos del chat de prueba: imagen (se reduce en el navegador) y nota de voz (se transcribe en el servidor) ---- */
  const MEDIA_BTN = 'inline-flex items-center justify-center w-8 h-8 rounded border border-light-outline dark:border-dark-outline text-light-on-surface-muted dark:text-dark-on-surface-muted hover:text-light-primary hover:border-light-primary transition-colors duration-state-change shrink-0 disabled:opacity-50';
  const imgTag = (src) => `<img src="${esc(src)}" alt="Imagen enviada" class="block mt-gutter-xs rounded max-h-40 max-w-full">`;
  function readImage(file) {
    return new Promise((resolve, reject) => {
      if (!file || !/^image\//.test(file.type)) return reject(new V.ServiceError('Elige un archivo de imagen.'));
      if (file.size > 15 * 1024 * 1024) return reject(new V.ServiceError('La imagen pesa demasiado (máx. 15 MB).'));
      const url = URL.createObjectURL(file); const img = new Image();
      img.onload = () => {
        const k = Math.min(1, 1280 / Math.max(img.width, img.height));
        const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
        resolve(c.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new V.ServiceError('No se pudo leer la imagen.')); };
      img.src = url;
    });
  }
  const blobToB64 = (blob) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] || ''); r.onerror = rej; r.readAsDataURL(blob); });
  /* Las pruebas usan lo que hay en el formulario, esté guardado o no (sin número de WhatsApp también).
     El servidor comprueba con RLS que el agente/la organización son del usuario; el borrador nunca se escribe en la base de datos. */
  function testTarget() {
    const d = collect();
    return {
      ...(agent ? { agent_id: agent.id } : { organization_id: V.session.orgId() }),
      draft: { name: d.name, tone: d.tone, temperature: Number(d.temperature), system_prompt: d.system_prompt, welcome: d.welcome, rules: d.rules, tools: d.tools, services: d.services, hours: d.hours, timezone: d.timezone, currency: d.currency },
    };
  }
  async function transcribeBlob(blob) {
    const d = await V.supabaseAdapter.invoke('agent-chat', { action: 'transcribe', ...testTarget(), audio: await blobToB64(blob), mime: blob.type || 'audio/webm' });
    if (!d.text) throw new V.ServiceError('No se entendió el audio. Prueba a hablar más cerca del micrófono.');
    return d.text;
  }
  /** Botones de imagen y micrófono delante de un campo de texto. Devuelve { peek, take } para la imagen pendiente. */
  function mediaControls(inputEl, { onVoice, onError, onState }) {
    const row = inputEl.parentElement;
    inputEl.insertAdjacentHTML('beforebegin', `<input type="file" accept="image/*" hidden data-media-file>
      <button type="button" data-media-img class="${MEDIA_BTN}" aria-label="Adjuntar imagen" title="Adjuntar imagen"><i data-lucide="image-plus" class="w-4 h-4"></i></button>
      <button type="button" data-media-mic class="${MEDIA_BTN}" aria-label="Grabar nota de voz" title="Grabar nota de voz (máx. 1 min)"><i data-lucide="mic" class="w-4 h-4"></i></button>`);
    const file = row.querySelector('[data-media-file]'); const imgBtn = row.querySelector('[data-media-img]'); const mic = row.querySelector('[data-media-mic]');
    let pending = null; let rec = null; let timer = null;
    const preview = () => {
      const old = row.parentElement.querySelector('[data-media-preview]'); if (old) old.remove();
      if (!pending) return;
      row.insertAdjacentHTML('beforebegin', `<div data-media-preview class="flex items-center gap-gutter-sm px-gutter-md pt-gutter-sm"><img src="${esc(pending)}" alt="" class="h-12 w-12 object-cover rounded border border-light-outline dark:border-dark-outline"><span class="font-body text-body-sm ${C.muted} flex-1">Imagen lista: escribe tu pregunta (opcional) y envía.</span><button type="button" data-media-clear class="${MEDIA_BTN}" aria-label="Quitar imagen"><i data-lucide="x" class="w-4 h-4"></i></button></div>`);
      row.parentElement.querySelector('[data-media-clear]').addEventListener('click', () => { pending = null; preview(); });
      UI.icons();
    };
    const usable = () => true;
    imgBtn.addEventListener('click', () => { if (usable()) file.click(); });
    file.addEventListener('change', async () => {
      const f = file.files[0]; file.value = '';
      try { pending = await readImage(f); preview(); inputEl.focus(); } catch (err) { onError(err); }
    });
    const setMic = (on) => {
      mic.innerHTML = `<i data-lucide="${on ? 'square' : 'mic'}" class="w-4 h-4"></i>`;
      ['text-error', 'border-error'].forEach((c) => mic.classList.toggle(c, on));
      mic.setAttribute('aria-label', on ? 'Detener y enviar nota de voz' : 'Grabar nota de voz');
      UI.icons();
    };
    mic.addEventListener('click', async () => {
      if (rec) { rec.stop(); return; }
      if (!usable()) return;
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) { onError(new V.ServiceError('Este navegador no permite grabar audio.')); return; }
      let stream;
      try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch (_) { onError(new V.ServiceError('Permite el acceso al micrófono para grabar la nota de voz.')); return; }
      const chunks = []; rec = new MediaRecorder(stream);
      rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
      rec.onstop = async () => {
        clearTimeout(timer); stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks, { type: (rec && rec.mimeType) || 'audio/webm' }); rec = null; setMic(false);
        if (blob.size < 1500) { onError(new V.ServiceError('El audio es demasiado corto.')); return; }
        onState('Transcribiendo nota de voz…'); mic.disabled = true;
        try { onVoice(await transcribeBlob(blob)); } catch (err) { onError(err); } finally { onState(''); mic.disabled = false; }
      };
      rec.start(); setMic(true); onState('Grabando… pulsa ■ para enviar');
      timer = setTimeout(() => { if (rec) rec.stop(); }, 60000);
    });
    UI.icons();
    return { peek: () => pending, take: () => { const p = pending; pending = null; preview(); return p; } };
  }

  /* Chat de prueba: conversa con el agente usando la IA real (Edge Function agent-chat). No guarda nada ni usa WhatsApp. */
  $('#summary-webhook').closest('div').insertAdjacentHTML('afterend', `<div class="pt-gutter-md"><button type="button" id="test-agent" class="${C.btnPrimary} w-full justify-center"><i data-lucide="message-circle" class="w-4 h-4"></i>Probar agente</button></div>`);
  $('#test-agent').addEventListener('click', async () => {
    const history = [];
    const testName = els.name.value.trim() || 'Nuevo agente'; const testWelcome = els.welcome.value.trim();
    const bubble = (role, text, extra = '') => `<div class="flex ${role === 'user' ? 'justify-end' : 'justify-start'}"><div class="max-w-[85%] px-gutter-md py-gutter-sm rounded-lg whitespace-pre-wrap font-body text-body-md ${role === 'user' ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary' : role === 'error' ? 'bg-error-soft text-error' : 'bg-light-surface-secondary dark:bg-dark-surface-subtle ' + C.text}">${esc(text)}${extra}</div></div>`;
    await UI.modal({
      title: `Probar "${testName}"`, size: 'lg', hideFooter: true,
      description: 'Escríbele como lo haría un cliente por WhatsApp. Responde la IA real con lo que tienes ahora en el formulario (instrucciones, guías, servicios, precios y horario), aunque no lo hayas guardado ni tengas número. Es una prueba: la conversación no se guarda ni se envía a WhatsApp.' + (tools.calendar || tools.sheets ? ' Ojo: las citas y clientes que cree SÍ se guardan en tu Agenda y en Contactos.' : ''),
      body: `<div class="flex flex-col gap-gutter-md">
        <div id="tc-log" class="h-[46vh] overflow-y-auto v-scroll flex flex-col gap-gutter-sm p-gutter-md rounded border border-light-outline dark:border-dark-outline">${testWelcome ? bubble('assistant', testWelcome) : `<p class="${C.hint} text-center">Escribe el primer mensaje para empezar.</p>`}</div>
        <div class="flex gap-gutter-sm"><input id="tc-input" maxlength="2000" autocomplete="off" placeholder="Ej. Hola, ¿cuánto cuesta…?" class="${C.input} flex-1">
        <button type="submit" id="tc-send" class="${C.btnPrimary}"><i data-lucide="send" class="w-4 h-4"></i><span class="sr-only sm:not-sr-only">Enviar</span></button></div>
        <p id="tc-meta" class="${C.hint}"></p></div>`,
      onOpen(form) {
        const log = $('#tc-log', form); const input = $('#tc-input', form); const send = $('#tc-send', form);
        if (testWelcome) history.push({ role: 'assistant', content: testWelcome });
        const add = (role, text, image) => { log.insertAdjacentHTML('beforeend', bubble(role, text, image ? imgTag(image) : '')); log.scrollTop = log.scrollHeight; };
        const placeholder = input.placeholder;
        const media = mediaControls(input, {
          onVoice: (t) => ask(t, true),
          onError: (err) => add('error', err.message || 'No se pudo procesar el adjunto.'),
          onState: (m) => { input.placeholder = m || placeholder; },
        });
        form.addEventListener('submit', (e) => { e.preventDefault(); e.stopImmediatePropagation(); ask(input.value); });
        const ask = async (raw, voice = false) => {
          const text = String(raw || '').trim(); const image = voice ? null : media.peek();
          if ((!text && !image) || send.disabled) return;
          if (!voice) { input.value = ''; media.take(); }
          add('user', voice ? `🎤 ${text}` : text, image);
          history.push({ role: 'user', content: voice ? `[Nota de voz] ${text}` : text, ...(image ? { image } : {}) });
          send.disabled = true; input.disabled = true;
          log.insertAdjacentHTML('beforeend', `<div id="tc-typing" class="${C.hint}">Escribiendo…</div>`); log.scrollTop = log.scrollHeight;
          try {
            const { data, error } = await V.supabaseAdapter.client().functions.invoke('agent-chat', { body: { ...testTarget(), messages: history } });
            if (error) {
              let msg = error.message;
              try { const b = await error.context.json(); if (b && b.error) msg = b.error; } catch (_) { /* respuesta sin JSON */ }
              if (/Failed to send|not found|404/i.test(msg) && !/Agente/.test(msg)) msg = 'La función agent-chat no está publicada en Supabase todavía.';
              throw new Error(msg);
            }
            (data.actions || []).forEach((act) => {
              log.insertAdjacentHTML('beforeend', `<div class="flex justify-center"><span class="inline-flex items-center gap-gutter-xs px-gutter-sm py-1 rounded-full font-mono text-mono-sm ${act.ok ? 'bg-success-soft text-success' : 'bg-warning-soft text-warning'}"><i data-lucide="${act.ok ? 'table-2' : 'alert-triangle'}" class="w-3.5 h-3.5"></i>${esc(act.label)}</span></div>`);
            });
            UI.icons();
            history.push({ role: 'assistant', content: data.reply });
            add('assistant', data.reply);
            const toolsTxt = data.tools && data.tools.length ? `herramientas: ${data.tools.length} (agenda y contactos)` : 'sin herramientas activas';
            $('#tc-meta', form).textContent = `Modelo ${data.model} · ${(data.latency_ms / 1000).toFixed(1)} s${data.usage ? ` · ${data.usage.total_tokens} tokens` : ''} · ${toolsTxt}`;
          } catch (err) {
            history.pop(); add('error', err.message || 'No se pudo obtener respuesta.');
          } finally {
            const t = $('#tc-typing', form); if (t) t.remove();
            send.disabled = false; input.disabled = false; input.focus();
          }
        };
      },
    });
  });

  function fill(a) {
    els.name.value = a ? a.name : '';
    els.name.placeholder = 'Ej. Asistente de Implantes y Estética';
    els.objective.value = a ? a.objective : A.OBJECTIVES[0];
    els.channel.value = a && a.channel_id ? a.channel_id : '';
    els.prompt.value = a ? a.system_prompt : '';
    els.prompt.placeholder = 'Describe el rol, los límites y cuándo debe proponer una cita o derivar a una persona.';
    els.welcome.value = a ? a.welcome : '';
    els.welcome.placeholder = 'Hola, soy el asistente de… ¿En qué puedo ayudarte?';
    els.temp.value = a ? a.temperature : 0.3;
    $('#agent-guidelines').value = a && a.rules && a.rules.guidelines ? a.rules.guidelines : '';
    els.human.checked = a ? a.rules?.human_handoff !== false : true;
    els.urgency.checked = a ? a.rules?.urgency !== false : true;
    tone = a ? a.tone : 'Profesional cercano';
    selectedDocs = a ? [...(a.document_ids || [])] : [];
    agentType = a ? a.type : (A.TYPES[U.qs('tipo')] ? U.qs('tipo') : 'citas');
    tools = a ? { ...a.tools } : { ...A.TYPES[agentType].tools };
    services = a ? a.services.map((s) => ({ ...s })) : [];
    hours = a ? { ...a.hours, days: [...a.hours.days] } : { ...A.DEFAULT_HOURS, days: [...A.DEFAULT_HOURS.days] };
    $('#agent-tz').value = a ? a.timezone : 'Europe/Madrid';
    $('#agent-currency').value = a ? a.currency : 'EUR';
  }

  function header() {
    $('#page-title').textContent = agent ? agent.name : 'Crear nuevo agente de IA';
    $('#crumb').textContent = agent ? 'Editar agente' : 'Crear y configurar';
    document.title = `${agent ? agent.name : 'Nuevo agente'} · Vestra AI`;
    $('#delete-agent-btn').hidden = !agent;
    const act = $('#save-activate-btn span:last-child') || $('#save-activate-btn');
    if (agent && agent.status === 'active') act.textContent = 'Guardar cambios';
    else act.textContent = 'Guardar y activar';
    const draft = $('#save-draft-btn span:last-child') || $('#save-draft-btn');
    draft.textContent = agent && agent.status === 'active' ? 'Guardar y pausar' : 'Guardar borrador';
    const st = $('#agent-status-badge');
    const html = agent ? UI.statusBadge(A.STATUS, agent.status) : UI.badge('Nuevo', 'neutral');
    if (st) st.innerHTML = html; else $('#page-title').insertAdjacentHTML('afterend', `<div id="agent-status-badge">${html}</div>`);
  }

  function setTone(t) {
    tone = t;
    U.$$('.tone-btn').forEach((b) => {
      const on = b.dataset.tone === t;
      ['border-light-primary', 'bg-light-primary-container', 'dark:bg-dark-primary-container', 'text-light-primary', 'dark:text-dark-on-primary-container'].forEach((c) => b.classList.toggle(c, on));
      ['border-light-outline', 'dark:border-dark-outline', 'bg-light-surface', 'dark:bg-dark-surface', 'text-light-on-surface-muted', 'dark:text-dark-on-surface-muted'].forEach((c) => b.classList.toggle(c, !on));
      b.setAttribute('aria-pressed', String(on));
    });
    $('#summary-tone').textContent = t;
  }

  function tempLabel() {
    const v = Number(els.temp.value);
    els.tempValue.textContent = `${v.toFixed(1)} · ${v <= 0.3 ? 'Preciso' : v <= 0.6 ? 'Equilibrado' : 'Creativo'}`;
  }

  function renderDocs() {
    const box = $('#agent-docs');
    box.innerHTML = docs.length ? docs.map((d) => `
      <label class="flex items-center gap-gutter-md p-gutter-md rounded border border-light-outline dark:border-dark-outline hover:border-light-outline-strong dark:hover:border-dark-outline-strong cursor-pointer transition-colors duration-state-change">
        <input type="checkbox" value="${esc(d.id)}" ${selectedDocs.includes(d.id) ? 'checked' : ''} ${canWrite ? '' : 'disabled'} class="rounded-sm border-light-outline-strong text-light-primary focus:ring-light-primary">
        <span class="flex flex-col min-w-0"><span class="font-body text-body-sm ${C.text} truncate">${esc(d.name)}</span><span class="${C.mono}">${esc(U.fmt.bytes(d.size))} · ${esc(V.services.knowledge.STATUS[d.status].label)}</span></span>
      </label>`).join('') : `<div class="sm:col-span-2 p-gutter-md rounded border border-dashed border-light-outline-strong dark:border-dark-outline-strong ${C.hint}">Aún no hay documentos. <a href="conocimiento.html" class="${C.btnLink}">Subir a la base de conocimiento</a></div>`;
    U.$$('input', box).forEach((cb) => cb.addEventListener('change', () => { selectedDocs = U.$$('input:checked', box).map((x) => x.value); }));
  }

  // Vista previa de WhatsApp: muestra el saludo configurado. Las respuestas de prueba requieren el proveedor de IA.
  const bubble = (text, mine, extra = '') => `<div class="flex ${mine ? 'justify-end' : 'justify-start'}"><div class="max-w-[85%] px-gutter-md py-gutter-sm rounded-lg ${mine ? 'bg-light-primary text-light-on-primary rounded-br-sm' : `bg-light-surface dark:bg-dark-surface border border-light-outline dark:border-dark-outline ${C.text} rounded-bl-sm`} font-body text-body-sm whitespace-pre-wrap">${esc(text)}${extra}</div></div>`;
  const sandbox = [];
  // Altura máxima con scroll propio: en charlas largas la caja de escribir sigue a la vista
  $('#sandbox-messages').classList.add('max-h-[46vh]', 'overflow-y-auto', 'v-scroll');
  function renderPreview() {
    $('#preview-agent-name').textContent = els.name.value.trim() || 'Nuevo agente';
    const ch = channels.find((c) => c.id === els.channel.value);
    $('#preview-sub').textContent = ch ? `${V.services.channels.typeOf(ch).label} · ${ch.number} · Vista previa` : 'WhatsApp · Vista previa';
    const welcome = els.welcome.value.trim();
    $('#sandbox-messages').innerHTML = (welcome ? bubble(welcome, false) : `<p class="${C.hint} text-center">Escribe un mensaje de bienvenida para verlo aquí.</p>`) +
      sandbox.map((m) => (m.system ? `<p class="font-mono text-mono-sm ${C.muted} text-center">${esc(m.text)}</p>` : bubble(m.voice ? `🎤 ${m.text}` : m.text, !m.bot, m.image ? imgTag(m.image) : ''))).join('');
  }

  // El modelo lo gestiona Vestra en el servidor (agent-chat); el cliente solo lo ve
  $('#summary-model').textContent = settings.ai_default_model || 'IA de Vestra';
  // Resumen: canal asignado y su estado (Automatizaciones ya no está en el menú)
  const wh = $('#summary-webhook');
  if (wh.previousElementSibling) wh.previousElementSibling.textContent = 'Canal';
  const showChannel = () => {
    const ch = channels.find((c) => c.id === els.channel.value);
    const on = ch && ch.status === 'connected';
    wh.textContent = ch ? `${V.services.channels.typeOf(ch).label} · ${on ? 'conectado' : 'sin conectar'}` : 'Sin asignar';
    wh.className = `font-mono text-mono-sm ${on ? 'text-success-text' : 'text-warning'}`;
  };
  showChannel();
  els.channel.addEventListener('change', showChannel);

  // La vista previa conversa con la IA real (misma Edge Function que "Probar agente")
  $('#summary-model').textContent = 'IA real (servidor)';
  let sandboxBusy = false;
  async function sendSandbox(voiceText) {
    const input = $('#sandbox-input');
    const voice = typeof voiceText === 'string'; const text = voice ? voiceText.trim() : input.value.trim();
    const image = voice ? null : sbMedia.peek();
    if ((!text && !image) || sandboxBusy) return;
    if (!voice) { input.value = ''; sbMedia.take(); }
    sandbox.push({ text, voice, ...(image ? { image } : {}) });
    const scroll = () => { const box = $('#sandbox-messages'); box.scrollTop = box.scrollHeight; };
    sandbox.push({ system: true, text: 'Escribiendo…', typing: true });
    renderPreview(); scroll();
    sandboxBusy = true;
    const welcome = els.welcome.value.trim();
    const history = [...(welcome ? [{ role: 'assistant', content: welcome }] : []),
      ...sandbox.filter((m) => !m.system).map((m) => ({ role: m.bot ? 'assistant' : 'user', content: m.voice ? `[Nota de voz] ${m.text}` : m.text, ...(m.image ? { image: m.image } : {}) }))];
    try {
      const data = await V.supabaseAdapter.invoke('agent-chat', { ...testTarget(), messages: history });
      (data.actions || []).forEach((a) => sandbox.push({ system: true, text: `${a.ok ? '✓' : '⚠'} ${a.label}` }));
      sandbox.push({ text: data.reply, bot: true });
    } catch (err) {
      let msg = err.message || 'No se pudo obtener respuesta.';
      if (/Agente no encontrado/i.test(msg)) msg = 'Este agente no está guardado (o se eliminó). Vuelve a Agentes de IA, recarga con Ctrl+Shift+R y ábrelo o créalo de nuevo.';
      sandbox.push({ system: true, text: msg });
    } finally {
      const i = sandbox.findIndex((m) => m.typing); if (i >= 0) sandbox.splice(i, 1);
      sandboxBusy = false; renderPreview(); scroll();
    }
  }
  const sbPlaceholder = $('#sandbox-input').placeholder;
  const sbMedia = mediaControls($('#sandbox-input'), {
    onVoice: (t) => sendSandbox(t),
    onError: (err) => { sandbox.push({ system: true, text: err.message || 'No se pudo procesar el adjunto.' }); renderPreview(); },
    onState: (m) => { $('#sandbox-input').placeholder = m || sbPlaceholder; },
  });
  $('#sandbox-send').addEventListener('click', () => sendSandbox());
  $('#sandbox-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); sendSandbox(); } });

  // Cambios sin guardar
  let dirty = false;
  const markDirty = () => { dirty = true; $('#save-banner').hidden = true; };
  main.addEventListener('input', (e) => { if (!e.target.closest('#sandbox-input, [data-media-file]')) markDirty(); });
  main.addEventListener('change', (e) => { if (!e.target.closest('#sandbox-input, [data-media-file]')) markDirty(); });
  window.addEventListener('beforeunload', (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });

  els.name.addEventListener('input', renderPreview);
  els.welcome.addEventListener('input', renderPreview);
  els.channel.addEventListener('change', renderPreview);
  els.temp.addEventListener('input', tempLabel);
  U.$$('.tone-btn').forEach((b) => b.addEventListener('click', () => { setTone(b.dataset.tone); markDirty(); }));

  function collect() {
    return {
      id: agent ? agent.id : undefined, name: els.name.value, objective: els.objective.value, channel_id: els.channel.value,
      tone, temperature: els.temp.value, system_prompt: els.prompt.value.trim(), welcome: els.welcome.value.trim(),
      document_ids: selectedDocs, rules: { human_handoff: els.human.checked, urgency: els.urgency.checked, guidelines: $('#agent-guidelines').value.trim().slice(0, 2000) },
      icon: agent ? agent.icon : A.TYPES[agentType].icon, description: agent ? agent.description : '', tagline: agent && agent.tagline && !agent.tagline.startsWith('Tono') ? agent.tagline : undefined,
      type: agentType, tools, services, hours, timezone: $('#agent-tz').value, currency: $('#agent-currency').value,
    };
  }

  async function save(activate) {
    UI.showFieldErrors(main, {});
    const btns = [$('#save-draft-btn'), $('#save-activate-btn')];
    btns.forEach((b) => { b.disabled = true; });
    try {
      const wasActive = agent && agent.status === 'active';
      let rec = await A.save(collect(), { activate });
      if (!activate && wasActive) rec = await A.setStatus(rec.id, 'paused');
      const isNew = !agent;
      agent = rec; dirty = false;
      if (isNew) history.replaceState(null, '', `agente.html?id=${encodeURIComponent(rec.id)}`);
      header();
      // Estado real del canal asignado (no el registro genérico de integraciones)
      const ch = channels.find((c) => c.id === rec.channel_id);
      const live = ch && ch.status === 'connected';
      $('#save-banner-text').textContent = activate
        ? (live ? `Agente guardado y activado: ya responde en ${V.services.channels.typeOf(ch).label} (${ch.number}).` : 'Agente guardado y marcado como activo. Empezará a responder cuando su canal esté conectado (Canales → Conectar).')
        : (wasActive ? 'Cambios guardados. El agente queda en pausa.' : 'Borrador guardado. Actívalo cuando tenga un canal asignado.');
      showChannel();
      $('#save-banner').hidden = false;
      $('#save-banner').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      UI.icons();
    } catch (err) {
      UI.error(err, main);
      const first = main.querySelector('.ring-error'); if (first) first.focus();
    } finally { btns.forEach((b) => { b.disabled = !canWrite; }); }
  }
  $('#save-draft-btn').addEventListener('click', () => save(false));
  $('#save-activate-btn').addEventListener('click', () => save(true));
  const bannerClose = $('#save-banner button'); if (bannerClose) bannerClose.addEventListener('click', () => { $('#save-banner').hidden = true; });

  $('#delete-agent-btn').addEventListener('click', async () => {
    if (!agent) return;
    if (await UI.confirm({ title: `Eliminar "${agent.name}"`, message: 'El agente dejará de responder y se perderá su configuración. Las conversaciones se conservan.', confirmLabel: 'Eliminar', danger: true })) {
      try { await A.remove(agent.id); dirty = false; UI.toast('Agente eliminado.'); const db = V.services._db(); if (db.flush) await db.flush(); location.href = 'agentes.html'; } catch (err) { UI.error(err); }
    }
  });

  fill(agent); header(); setTone(tone); tempLabel(); renderDocs(); renderPreview(); showChannel();
  renderType(); renderTools(); renderServices(); renderHours();
  if (U.qs('nuevo')) UI.toast('Borrador creado. Completa la personalidad y el conocimiento.', 'info');
  if (['#personalidad', '#herramientas'].includes(location.hash)) setTimeout(() => $(location.hash).scrollIntoView({ behavior: 'smooth' }), 100);
});
