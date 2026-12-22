/* Vestra AI — componentes de interfaz compartidos (con las clases del design system).
 * toast · modal (formularios con validación) · confirm · drawer · badge · kpiCard · emptyState · pills
 */
(function (V) {
  const U = V.utils;
  const esc = U.esc;

  /* Clases canónicas del design system (copiadas de las pantallas originales) */
  const C = {
    card: 'bg-light-surface dark:bg-dark-surface border border-light-outline dark:border-dark-outline rounded-lg shadow-[0_1px_2px_rgba(17,24,39,0.03)]',
    input: 'w-full rounded border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface px-gutter-md py-gutter-sm font-body text-body-md text-light-on-surface dark:text-dark-on-surface placeholder:text-light-on-surface-disabled dark:placeholder:text-dark-on-surface-disabled focus:border-light-primary dark:focus:border-dark-primary focus:ring-1 focus:ring-light-primary transition-colors duration-state-change',
    label: 'font-label text-label-sm text-light-on-surface dark:text-dark-on-surface',
    hint: 'font-body text-body-sm text-light-on-surface-muted dark:text-dark-on-surface-muted',
    btnPrimary: 'inline-flex items-center justify-center gap-gutter-sm px-gutter-base py-gutter-sm rounded bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary hover:bg-primary-hover active:scale-[0.99] font-label text-label-lg transition-colors duration-state-change disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary focus-visible:ring-offset-2',
    btnSecondary: 'inline-flex items-center justify-center gap-gutter-sm px-gutter-base py-gutter-sm rounded bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface border border-light-outline dark:border-dark-outline hover:bg-light-surface-secondary dark:hover:bg-dark-surface-subtle font-label text-label-lg transition-colors duration-state-change disabled:opacity-50 disabled:cursor-not-allowed',
    btnGhost: 'inline-flex items-center justify-center gap-gutter-xs px-gutter-md py-gutter-sm rounded text-light-on-surface-muted dark:text-dark-on-surface-muted hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-subtle dark:hover:bg-dark-surface-subtle font-label text-label-lg transition-colors duration-state-change',
    btnDanger: 'inline-flex items-center justify-center gap-gutter-sm px-gutter-base py-gutter-sm rounded bg-error text-white hover:opacity-90 font-label text-label-lg transition-colors duration-state-change',
    btnSm: 'px-gutter-sm py-1 rounded border border-light-outline dark:border-dark-outline font-label text-label-sm text-light-on-surface dark:text-dark-on-surface hover:border-light-primary dark:hover:border-dark-primary transition-colors duration-state-change disabled:opacity-50 disabled:cursor-not-allowed',
    btnLink: 'font-label text-label-sm text-light-primary dark:text-dark-primary hover:underline disabled:opacity-50 disabled:no-underline disabled:cursor-not-allowed',
    btnIcon: 'inline-flex items-center justify-center w-8 h-8 rounded border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface text-light-on-surface-muted dark:text-dark-on-surface-muted hover:text-light-on-surface dark:hover:text-dark-on-surface transition-colors duration-state-change shrink-0',
    tr: 'hover:bg-light-surface-secondary dark:hover:bg-dark-surface-subtle transition-colors duration-state-change',
    td: 'py-gutter-base px-gutter-lg',
    tdSm: 'py-gutter-base px-gutter-base',
    th: 'py-gutter-md px-gutter-lg font-label text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted',
    text: 'text-light-on-surface dark:text-dark-on-surface',
    muted: 'text-light-on-surface-muted dark:text-dark-on-surface-muted',
    mono: 'font-mono text-mono-sm text-light-on-surface-muted dark:text-dark-on-surface-muted tabular-nums',
    pillOn: ['bg-light-primary-container', 'dark:bg-dark-primary-container', 'text-light-primary', 'dark:text-dark-on-primary-container'],
    pillOff: ['text-light-on-surface-muted', 'dark:text-dark-on-surface-muted'],
  };

  const TONES = {
    success: 'bg-success-soft text-success-text',
    primary: 'bg-light-primary-container dark:bg-dark-primary-container text-light-primary dark:text-dark-on-primary-container',
    warning: 'bg-warning-soft text-light-on-surface',
    error: 'bg-error-soft text-error',
    info: 'bg-[#E8EDFA] dark:bg-[#1E2A4A] text-azul-tecnologico dark:text-dark-tertiary',
    neutral: 'bg-light-surface-subtle dark:bg-dark-surface-subtle text-light-on-surface dark:text-dark-on-surface',
  };

  const UI = {
    C, TONES,
    icons() { if (window.lucide) window.lucide.createIcons(); },

    badge(text, tone = 'neutral', { mono = false } = {}) {
      return `<span class="inline-flex items-center px-gutter-sm py-0.5 rounded-full whitespace-nowrap ${TONES[tone] || TONES.neutral} ${mono ? 'font-mono text-mono-sm tabular-nums' : 'font-label text-label-sm'}">${esc(text)}</span>`;
    },
    statusBadge(map, key) { const s = map[key] || { label: key, tone: 'neutral' }; return UI.badge(s.label, s.tone); },

    avatar(name, { dark = false } = {}) {
      return `<div class="w-8 h-8 rounded-full ${dark ? 'bg-azul-noche dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary' : 'bg-light-primary-container dark:bg-dark-primary-container text-light-primary dark:text-dark-on-primary-container'} flex items-center justify-center font-label text-label-sm shrink-0">${esc(U.fmt.initials(name))}</div>`;
    },

    /** Tarjeta KPI (card-elevated del design system) */
    kpiCard({ label, value, icon, badge, badgeTone = 'success', note = '', iconTone = 'primary' }) {
      return `<article class="h-full ${C.card} p-gutter-lg flex flex-col justify-between gap-gutter-md">
        <header class="flex items-center justify-between gap-gutter-sm">
          <span class="font-label text-label-sm ${C.muted}">${esc(label)}</span>
          ${icon ? `<i data-lucide="${icon}" class="w-4 h-4 ${iconTone === 'tertiary' ? 'text-light-tertiary dark:text-dark-tertiary' : 'text-light-primary dark:text-dark-primary'} stroke-[1.75]" aria-hidden="true"></i>` : ''}
        </header>
        <div class="flex items-baseline justify-between gap-gutter-sm">
          <span class="font-headline text-headline-lg ${C.text} tabular-nums">${esc(value)}</span>
          ${badge !== undefined && badge !== null && badge !== '' ? UI.badge(badge, badgeTone, { mono: true }) : ''}
        </div>
        ${note ? `<p class="font-body text-body-sm ${C.muted}">${esc(note)}</p>` : ''}
      </article>`;
    },
    deltaBadge(n, { suffix = '%', invert = false, digits = 1 } = {}) {
      if (n === null || n === undefined || !Number.isFinite(Number(n))) return { text: '', tone: 'primary' }; // sin periodo previo con qué comparar
      const good = invert ? n <= 0 : n >= 0;
      return { text: `${n >= 0 ? '+' : ''}${Number(n).toFixed(digits)}${suffix}`, tone: good ? 'success' : 'error' };
    },

    emptyState({ icon = 'inbox', title = 'Sin resultados', text = '', action = '' } = {}) {
      return `<div class="flex flex-col items-center justify-center text-center gap-gutter-sm py-section px-gutter-lg">
        <div class="w-10 h-10 rounded-full bg-light-surface-subtle dark:bg-dark-surface-subtle ${C.muted} flex items-center justify-center"><i data-lucide="${icon}" class="w-5 h-5 stroke-[1.75]"></i></div>
        <h3 class="font-title text-title-sm ${C.text}">${esc(title)}</h3>
        ${text ? `<p class="${C.hint} max-w-prose">${esc(text)}</p>` : ''}${action}
      </div>`;
    },
    emptyRow(colspan, opts) { return `<tr><td colspan="${colspan}">${UI.emptyState(opts)}</td></tr>`; },

    /** Activa visualmente un botón dentro de un grupo de pills (selector de periodo, filtros) */
    setPill(group, active) {
      U.$$('button', group).forEach((b) => {
        const on = b === active;
        C.pillOn.forEach((c) => b.classList.toggle(c, on));
        C.pillOff.forEach((c) => b.classList.toggle(c, !on));
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    },
    /** Renderiza un grupo de pills: items = [{value,label}] */
    renderPills(container, items, active, onChange, { rounded = 'rounded-sm' } = {}) {
      container.innerHTML = items.map((it) => `<button type="button" data-value="${esc(it.value)}" class="px-gutter-md py-1.5 ${rounded} font-label text-label-sm hover:text-light-on-surface dark:hover:text-dark-on-surface transition-colors duration-state-change">${esc(it.label)}</button>`).join('');
      const btns = U.$$('button', container);
      UI.setPill(container, btns.find((b) => b.dataset.value === active) || btns[0]);
      btns.forEach((b) => b.addEventListener('click', () => { UI.setPill(container, b); onChange(b.dataset.value); }));
    },

    /* ---------------- Toasts ---------------- */
    toast(message, tone = 'success', { title = '', timeout = 4200 } = {}) {
      let host = document.getElementById('toast-host');
      if (!host) {
        host = document.createElement('div');
        host.id = 'toast-host';
        host.className = 'fixed z-[70] bottom-gutter-base right-gutter-base left-gutter-base sm:left-auto flex flex-col gap-gutter-sm sm:w-96';
        host.setAttribute('role', 'status'); host.setAttribute('aria-live', 'polite');
        document.body.appendChild(host);
      }
      const icon = { success: 'check-circle-2', error: 'alert-circle', warning: 'alert-triangle', info: 'info', primary: 'info', neutral: 'info' }[tone] || 'info';
      const color = { success: 'text-verde-estado', error: 'text-error', warning: 'text-warning' }[tone] || 'text-light-primary dark:text-dark-primary';
      const el = document.createElement('div');
      el.className = `v-toast ${C.card} shadow-[0_8px_24px_rgba(17,24,39,0.08)] p-gutter-md flex items-start gap-gutter-md`;
      el.innerHTML = `<i data-lucide="${icon}" class="w-4 h-4 mt-0.5 shrink-0 stroke-[1.75] ${color}"></i>
        <div class="flex-1 min-w-0">${title ? `<p class="font-label text-label-lg ${C.text}">${esc(title)}</p>` : ''}<p class="font-body text-body-sm ${title ? C.muted : C.text}">${esc(message)}</p></div>
        <button type="button" aria-label="Cerrar aviso" class="${C.muted} hover:text-light-on-surface"><i data-lucide="x" class="w-4 h-4 stroke-[1.75]"></i></button>`;
      host.appendChild(el);
      UI.icons();
      const close = () => el.remove();
      el.querySelector('button').addEventListener('click', close);
      if (timeout) setTimeout(close, timeout);
    },
    /** Muestra el error de un servicio y marca los campos inválidos si los hay */
    error(err, form) {
      console.warn(err);
      if (form && err && err.fields) UI.showFieldErrors(form, err.fields);
      UI.toast(err && err.message ? err.message : 'Ha ocurrido un error inesperado.', 'error');
    },
    showFieldErrors(form, fields) {
      U.$$('[data-error-for]', form).forEach((el) => { el.textContent = ''; el.hidden = true; });
      U.$$('.ring-error', form).forEach((el) => el.classList.remove('ring-1', 'ring-error', 'border-error'));
      Object.entries(fields || {}).forEach(([name, msg]) => {
        const input = form.querySelector(`[name="${name}"]`) || form.querySelector(`#${name}`);
        if (input) input.classList.add('ring-1', 'ring-error', 'border-error');
        const slot = form.querySelector(`[data-error-for="${name}"]`);
        if (slot) { slot.textContent = msg; slot.hidden = false; }
      });
    },

    /* ---------------- Modal ---------------- */
    /**
     * UI.modal({ title, description, fields:[{name,label,type,options,value,required,placeholder,hint,min,max,step,rows,full}],
     *            body, submitLabel, cancelLabel, danger, size, onSubmit(values, form) → throw para mantener abierto })
     * Devuelve Promise<values|null>
     */
    modal(opts) {
      return new Promise((resolve) => {
        const prev = document.activeElement;
        const id = U.uid('dlg');
        const wrap = document.createElement('div');
        wrap.className = 'v-backdrop fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-gutter-base bg-azul-noche/40';
        const width = { sm: 'sm:max-w-md', md: 'sm:max-w-lg', lg: 'sm:max-w-2xl', xl: 'sm:max-w-4xl' }[opts.size || 'md'];
        const fields = (opts.fields || []).map(UI.field).join('');
        const hasForm = !!(opts.fields && opts.fields.length) || opts.onSubmit;
        wrap.innerHTML = `<div role="dialog" aria-modal="true" aria-labelledby="${id}-t" class="v-dialog w-full ${width} max-h-[92vh] overflow-y-auto v-scroll bg-light-surface dark:bg-dark-surface border border-light-outline dark:border-dark-outline rounded-t-lg sm:rounded-lg p-gutter-lg sm:p-gutter-xl shadow-[0_8px_24px_rgba(17,24,39,0.08)]">
          <form novalidate class="flex flex-col gap-gutter-lg">
            <header class="flex items-start justify-between gap-gutter-md">
              <div class="flex flex-col gap-gutter-xs min-w-0">
                <h2 id="${id}-t" class="font-headline text-headline-md ${C.text}">${esc(opts.title || '')}</h2>
                ${opts.description ? `<p class="${C.hint}">${esc(opts.description)}</p>` : ''}
              </div>
              <button type="button" data-close aria-label="Cerrar ventana" class="${C.btnIcon}"><i data-lucide="x" class="w-4 h-4 stroke-[1.75]"></i></button>
            </header>
            ${opts.body || ''}
            ${fields ? `<div class="grid grid-cols-1 sm:grid-cols-2 gap-gutter-base">${fields}</div>` : ''}
            ${opts.hideFooter ? '' : `<footer class="flex flex-col-reverse sm:flex-row sm:items-center justify-end gap-gutter-sm pt-gutter-md border-t border-light-outline dark:border-dark-outline">
              ${opts.cancelLabel === false ? '' : `<button type="button" data-close class="${C.btnGhost}">${esc(opts.cancelLabel || (hasForm ? 'Cancelar' : 'Cerrar'))}</button>`}
              ${hasForm || opts.submitLabel ? `<button type="submit" class="${opts.danger ? C.btnDanger : C.btnPrimary}">${esc(opts.submitLabel || 'Guardar')}</button>` : ''}
            </footer>`}
          </form></div>`;
        document.body.appendChild(wrap);
        document.body.classList.add('overflow-hidden');
        UI.icons();
        const form = wrap.querySelector('form');
        const close = (val) => {
          wrap.remove();
          if (!document.querySelector('[role="dialog"]')) document.body.classList.remove('overflow-hidden');
          document.removeEventListener('keydown', onKey);
          if (prev && prev.focus) prev.focus();
          resolve(val);
        };
        const onKey = (e) => { if (e.key === 'Escape') close(null); };
        document.addEventListener('keydown', onKey);
        wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) close(null); });
        U.$$('[data-close]', wrap).forEach((b) => b.addEventListener('click', () => close(null)));
        if (opts.onOpen) opts.onOpen(form, close);
        const first = form.querySelector('input:not([type=hidden]):not([disabled]), select, textarea');
        (first || form.querySelector('[type=submit]') || form).focus();
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const values = UI.formValues(form);
          const missing = (opts.fields || []).filter((f) => f.required && (values[f.name] === '' || values[f.name] === undefined || values[f.name] === null));
          if (missing.length) { UI.showFieldErrors(form, Object.fromEntries(missing.map((f) => [f.name, 'Este campo es obligatorio.']))); return; }
          const btn = form.querySelector('[type=submit]');
          if (opts.onSubmit) {
            btn.disabled = true;
            try { const r = await opts.onSubmit(values, form); close(r === undefined ? values : r); } catch (err) { UI.error(err, form); btn.disabled = false; }
          } else close(values);
        });
      });
    },

    field(f) {
      const id = `f_${f.name}_${Math.random().toString(36).slice(2, 7)}`;
      const full = f.full !== false && !['number', 'select-half', 'half'].includes(f.width) ? 'sm:col-span-2' : '';
      const req = f.required ? ' <span class="text-error" aria-hidden="true">*</span>' : '';
      let control;
      const common = `id="${id}" name="${esc(f.name)}" ${f.required ? 'required' : ''} ${f.disabled ? 'disabled' : ''}`;
      if (f.type === 'select') {
        control = `<select ${common} class="${C.input}">${(f.options || []).map((o) => { const v = typeof o === 'object' ? o.value : o; const l = typeof o === 'object' ? o.label : o; return `<option value="${esc(v)}" ${String(v) === String(f.value ?? '') ? 'selected' : ''}>${esc(l)}</option>`; }).join('')}</select>`;
      } else if (f.type === 'textarea') {
        control = `<textarea ${common} rows="${f.rows || 4}" placeholder="${esc(f.placeholder || '')}" class="${C.input}">${esc(f.value ?? '')}</textarea>`;
      } else if (f.type === 'checkbox') {
        return `<label class="${full} flex items-start gap-gutter-md cursor-pointer"><input ${common} type="checkbox" ${f.value ? 'checked' : ''} class="mt-0.5 rounded-sm border-light-outline-strong text-light-primary focus:ring-light-primary"><span class="flex flex-col"><span class="${C.label}">${esc(f.label)}</span>${f.hint ? `<span class="${C.hint}">${esc(f.hint)}</span>` : ''}</span></label>`;
      } else {
        control = `<input ${common} type="${f.type || 'text'}" value="${esc(f.value ?? '')}" placeholder="${esc(f.placeholder || '')}" ${f.min !== undefined ? `min="${f.min}"` : ''} ${f.max !== undefined ? `max="${f.max}"` : ''} ${f.step !== undefined ? `step="${f.step}"` : ''} autocomplete="${f.autocomplete || 'off'}" class="${C.input} ${f.mono ? 'font-mono' : ''}">`;
      }
      return `<label for="${id}" class="${f.half ? '' : full} flex flex-col gap-gutter-xs"><span class="${C.label}">${esc(f.label)}${req}</span>${control}
        ${f.hint ? `<span class="${C.hint}">${esc(f.hint)}</span>` : ''}<span data-error-for="${esc(f.name)}" hidden class="font-body text-body-sm text-error"></span></label>`;
    },

    formValues(form) {
      const out = {};
      U.$$('input[name], select[name], textarea[name]', form).forEach((el) => {
        if (el.type === 'checkbox') out[el.name] = el.checked;
        else if (el.type === 'radio') { if (el.checked) out[el.name] = el.value; } else out[el.name] = el.value.trim();
      });
      return out;
    },

    confirm({ title = '¿Confirmar acción?', message = '', confirmLabel = 'Confirmar', cancelLabel, danger = false } = {}) {
      return UI.modal({ title, description: message, submitLabel: confirmLabel, cancelLabel, danger, onSubmit: () => true }).then((r) => !!r);
    },

    /** Aviso honesto para acciones que dependen de una integración aún no conectada */
    requiresIntegration(key, action) {
      const d = V.integrations.DEFS[key];
      return UI.modal({
        title: `${action} requiere ${d.name}`,
        description: 'Esta acción se habilitará cuando la integración esté conectada desde el backend.',
        body: `<div class="p-gutter-md rounded bg-light-surface-secondary dark:bg-dark-surface-subtle border border-light-outline dark:border-dark-outline flex flex-col gap-gutter-sm">
          <div class="flex items-center justify-between gap-gutter-sm"><span class="${C.label}">${esc(d.name)}</span>${UI.statusBadge(V.integrations.STATUS, V.integrations.status(key))}</div>
          <p class="${C.hint}">${esc(d.description)}</p>
          <p class="${C.hint}">Necesitará: <span class="font-mono text-mono-sm">${d.needs.map(esc).join(' · ')}</span></p></div>`,
        cancelLabel: 'Entendido',
      });
    },

    /** Tarjeta de estado de una integración (sin acciones de conexión desde el navegador) */
    integrationCard(key) {
      const d = V.integrations.DEFS[key];
      const st = V.integrations.status(key);
      return `<article class="h-full ${C.card} p-gutter-lg flex flex-col justify-between gap-gutter-md">
        <div class="flex flex-col gap-gutter-sm">
          <header class="flex items-center justify-between gap-gutter-sm">
            <span class="flex items-center gap-gutter-sm"><span class="w-8 h-8 rounded bg-light-surface-subtle dark:bg-dark-surface-subtle flex items-center justify-center ${C.muted}"><i data-lucide="${d.icon}" class="w-4 h-4 stroke-[1.75]"></i></span>
            <span class="font-title text-title-sm ${C.text}">${esc(d.name)}</span></span>
            ${UI.statusBadge(V.integrations.STATUS, st)}
          </header>
          <p class="${C.hint}">${esc(d.description)}</p>
        </div>
        <footer class="pt-gutter-sm border-t border-light-outline dark:border-dark-outline"><span class="font-mono text-mono-sm ${C.muted}">Requiere: ${d.needs.map(esc).join(' · ')}</span></footer>
      </article>`;
    },

    /** Panel lateral (detalle) */
    drawer({ title, subtitle = '', body = '', footer = '', onOpen }) {
      return new Promise((resolve) => {
        const wrap = document.createElement('div');
        wrap.className = 'v-backdrop fixed inset-0 z-[60] flex justify-end bg-azul-noche/40';
        wrap.innerHTML = `<aside role="dialog" aria-modal="true" class="v-drawer-right w-full sm:max-w-md h-full overflow-y-auto v-scroll bg-light-surface dark:bg-dark-surface border-l border-light-outline dark:border-dark-outline flex flex-col">
          <header class="px-gutter-lg py-gutter-base border-b border-light-outline dark:border-dark-outline flex items-start justify-between gap-gutter-md sticky top-0 bg-light-surface dark:bg-dark-surface z-10">
            <div class="flex flex-col min-w-0"><h2 class="font-headline text-headline-md ${C.text} truncate">${esc(title)}</h2>${subtitle ? `<span class="${C.mono}">${esc(subtitle)}</span>` : ''}</div>
            <button type="button" data-close aria-label="Cerrar panel" class="${C.btnIcon}"><i data-lucide="x" class="w-4 h-4 stroke-[1.75]"></i></button>
          </header>
          <div class="flex-1 p-gutter-lg flex flex-col gap-gutter-lg" data-body>${body}</div>
          ${footer ? `<footer class="px-gutter-lg py-gutter-base border-t border-light-outline dark:border-dark-outline flex flex-wrap justify-end gap-gutter-sm sticky bottom-0 bg-light-surface dark:bg-dark-surface">${footer}</footer>` : ''}
        </aside>`;
        document.body.appendChild(wrap);
        document.body.classList.add('overflow-hidden');
        UI.icons();
        const close = (v) => { wrap.remove(); document.body.classList.remove('overflow-hidden'); document.removeEventListener('keydown', onKey); resolve(v); };
        const onKey = (e) => { if (e.key === 'Escape') close(null); };
        document.addEventListener('keydown', onKey);
        wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) close(null); });
        U.$$('[data-close]', wrap).forEach((b) => b.addEventListener('click', () => close(null)));
        if (onOpen) onOpen(wrap, close);
      });
    },

    /** Lista de definición (pares etiqueta/valor) como en las tarjetas originales */
    dl(rows) {
      return `<div class="flex flex-col divide-y divide-light-outline dark:divide-dark-outline">${rows.map(([k, v]) => `<div class="py-gutter-sm flex items-center justify-between gap-gutter-md"><span class="font-body text-body-sm ${C.muted}">${esc(k)}</span><span class="font-body text-body-sm ${C.text} text-right">${v}</span></div>`).join('')}</div>`;
    },

    /** Barra de progreso de cuota */
    progress(label, used, total, color = 'bg-light-primary dark:bg-dark-primary', fmt = U.fmt.num) {
      const pct = total ? Math.min(100, (used / total) * 100) : 0;
      const tone = pct >= 90 ? 'bg-error' : pct >= 75 && color.includes('primary') ? 'bg-warning' : color;
      return `<div class="flex flex-col gap-1.5">
        <div class="flex justify-between gap-gutter-sm font-label text-label-sm"><span class="${C.text}">${esc(label)}</span><span class="${C.mono}">${esc(fmt(used))} / ${total === null ? 'Ilimitado' : esc(fmt(total))}</span></div>
        <div class="w-full h-2 rounded-full bg-light-surface-subtle dark:bg-dark-surface-subtle overflow-hidden" role="progressbar" aria-valuenow="${Math.round(pct)}" aria-valuemin="0" aria-valuemax="100"><div class="h-full ${tone} rounded-full transition-[width] duration-surface-enter" style="width:${total === null ? 4 : pct}%"></div></div>
      </div>`;
    },
  };

  V.ui = UI;
})(window.Vestra);
