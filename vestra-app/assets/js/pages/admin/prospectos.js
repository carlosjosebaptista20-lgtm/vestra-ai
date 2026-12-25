/* Panel maestro — Buscar clientes: negocios de Google Maps (Apify), puntuados y analizados con IA.
 * Todo lo que se ve sale de las tablas leads y lead_searches; las búsquedas las hace la función lead-finder. */
Vestra.page(async () => {
  const V = Vestra; const U = V.utils; const UI = V.ui; const $ = U.$; const C = UI.C; const esc = U.esc; const f = U.fmt;
  const L = V.services.leads;
  const LIVE = ['starting', 'running', 'importing'];
  const usd = (n, d = 2) => `$${(Number(n) || 0).toFixed(d)}`;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  let leads = []; let searches = []; let server = null;
  let analysis = null;      // { done, total, stop } mientras la IA revisa negocios
  let aiAfter = null;       // id de la búsqueda que se analizará con IA al terminar
  let watching = null;      // id de la búsqueda que se está siguiendo

  /* ---------------- Tabla de negocios ---------------- */
  const WEIGHT = { good: 2000, regular: 1000, low: 0 };
  const zone = (l) => [l.neighborhood, l.city].filter(Boolean).join(', ') || l.address || '—';
  const stars = (l) => (l.rating == null ? `<span class="${C.mono}">—</span>` : `<span class="inline-flex items-center gap-1 whitespace-nowrap font-mono text-mono-sm ${C.text} tabular-nums"><i data-lucide="star" class="w-3.5 h-3.5 stroke-[1.75] text-warning" aria-hidden="true"></i><span>${Number(l.rating).toFixed(1)}</span><span class="${C.muted}">(${esc(f.num(l.reviews))})</span></span>`);
  const waLink = (l, text = '') => (l.phone_digits && l.phone_kind !== 'landline' ? `https://wa.me/${l.phone_digits}${text ? `?text=${encodeURIComponent(text)}` : ''}` : '');
  const safeUrl = (u) => (/^https?:\/\//i.test(u || '') ? u : '');

  const table = new V.DataTable({
    tbody: '#leads-tbody', search: '#lead-search', pageSize: 15, sort: { key: 'rank', dir: 'desc' },
    searchFields: ['name', 'category', 'address', 'neighborhood', 'city', 'phone', 'phone_digits'],
    filters: { potential: 'all', web: 'all', stage: 'open', search: 'all', extra: 'all' },
    filter: (l, x) => (x.potential === 'all' || l.potential === x.potential)
      && (x.web === 'all' || l.web_status === x.web)
      && (x.stage === 'open' ? l.stage !== 'discarded' : l.stage === x.stage)
      && (x.search === 'all' || (l.search_ids || []).includes(x.search))
      && (x.extra === 'all' || (x.extra === 'mobile' && l.phone_kind === 'mobile') || (x.extra === 'rating4' && Number(l.rating) >= 4) || (x.extra === 'email' && (l.emails || []).length > 0) || (x.extra === 'no_ai' && !l.ai_at)),
    empty: { icon: 'map-pin', title: 'Aún no has buscado clientes', text: 'Pulsa «Nueva búsqueda», elige el tipo de negocio y la ciudad, y los resultados se guardarán aquí.' },
    onRowClick: (l) => openLead(l.id),
    render: (l) => `<tr data-id="${esc(l.id)}" class="${C.tr}">
      <td class="${C.td}"><div class="flex flex-col min-w-[180px]"><span data-no-i18n class="font-body text-body-md ${C.text}">${esc(l.name)}</span><span data-no-i18n class="font-body text-body-sm ${C.muted}">${esc(l.category || '—')}</span></div></td>
      <td class="${C.td}"><span class="inline-flex items-center gap-gutter-sm">${UI.statusBadge(L.POTENTIAL, l.potential)}<span class="${C.mono}" title="Puntuación de 0 a 100">${esc(l.score)}</span></span></td>
      <td class="${C.td}">${stars(l)}</td>
      <td class="${C.td}">${UI.statusBadge(L.WEB, l.web_status)}</td>
      <td class="${C.td}">${l.phone ? `<span class="flex flex-col"><span class="font-mono text-mono-sm ${C.text} whitespace-nowrap">${esc(l.phone)}</span><span class="font-body text-body-sm ${C.muted}">${esc(L.PHONE[l.phone_kind] || 'Teléfono')}</span></span>` : `<span class="${C.mono}">—</span>`}</td>
      <td class="${C.td}"><span data-no-i18n class="block max-w-[200px] truncate font-body text-body-sm ${C.muted}" title="${esc(l.address || '')}">${esc(zone(l))}</span></td>
      <td class="${C.td} text-right">${UI.statusBadge(L.STAGE, l.stage)}</td>
    </tr>`,
  });

  UI.renderPills($('#potential-filters'), [{ value: 'all', label: 'Todos' }, { value: 'good', label: 'Buenos' }, { value: 'regular', label: 'Regulares' }, { value: 'low', label: 'Bajos' }], 'all', (v) => table.setFilter('potential', v));
  const opts = (list) => list.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('');
  $('#web-filter').innerHTML = opts([['all', 'Con y sin página web'], ['none', 'Sin página web'], ['social', 'Solo redes o directorio'], ['own', 'Tiene página web']]);
  $('#stage-filter').innerHTML = opts([['open', 'Todos menos descartados'], ...Object.entries(L.STAGE).map(([k, s]) => [k, s.label])]);
  $('#extra-filter').innerHTML = opts([['all', 'Más filtros'], ['mobile', 'Con teléfono móvil'], ['rating4', '4 estrellas o más'], ['email', 'Con email'], ['no_ai', 'Sin analizar con IA']]);
  [['#web-filter', 'web'], ['#stage-filter', 'stage'], ['#extra-filter', 'extra'], ['#search-filter', 'search']].forEach(([sel, key]) => $(sel).addEventListener('change', (e) => table.setFilter(key, e.target.value)));

  /* ---------------- Panel de indicadores ---------------- */
  function bars(title, rows, total) {
    return `<article class="h-full ${C.card} p-gutter-lg flex flex-col gap-gutter-md"><h2 class="font-title text-title-sm ${C.text}">${esc(title)}</h2>
      ${rows.length ? `<div class="flex flex-col gap-gutter-md">${rows.map(([label, n, color, raw]) => `<div class="flex flex-col gap-1.5">
        <div class="flex justify-between gap-gutter-sm"><span ${raw ? 'data-no-i18n' : ''} class="font-label text-label-sm ${C.text} truncate">${esc(label)}</span><span class="${C.mono} shrink-0">${esc(f.num(n))} · ${esc(f.pct(total ? (n / total) * 100 : 0, 0))}</span></div>
        <div class="w-full h-2 rounded-full bg-light-surface-subtle dark:bg-dark-surface-subtle overflow-hidden"><div class="h-full rounded-full ${color}" style="width:${total ? ((n / total) * 100).toFixed(1) : 0}%"></div></div>
      </div>`).join('')}</div>` : `<p class="${C.hint}">Sin datos todavía.</p>`}</article>`;
  }
  function drawStats() {
    const open = leads.filter((l) => l.stage !== 'discarded'); const n = open.length;
    const by = (key, v) => open.filter((l) => l[key] === v).length;
    const good = by('potential', 'good'); const noWeb = by('web_status', 'none'); const social = by('web_status', 'social');
    const touched = open.filter((l) => l.stage !== 'new').length; const won = by('stage', 'customer'); const interested = by('stage', 'interested');
    $('#kpis').innerHTML = [
      UI.kpiCard({ label: 'Negocios guardados', value: f.num(n), icon: 'map-pin', note: `${f.num(open.filter((l) => l.phone).length)} con teléfono` }),
      UI.kpiCard({ label: 'Buen potencial', value: f.num(good), icon: 'target', badge: n ? f.pct((good / n) * 100, 0) : '', badgeTone: 'success', note: `${f.num(open.filter((l) => l.ai_at).length)} analizados con IA` }),
      UI.kpiCard({ label: 'Sin página web', value: f.num(noWeb), icon: 'globe', iconTone: 'tertiary', badge: n ? f.pct((noWeb / n) * 100, 0) : '', badgeTone: 'primary', note: `${f.num(social)} más solo tienen redes o directorio` }),
      UI.kpiCard({ label: 'Contactados', value: f.num(touched), icon: 'message-circle', badge: won ? `${f.num(won)} clientes` : '', badgeTone: 'success', note: `${f.num(interested)} interesados` }),
    ].join('');
    const cats = {}; open.forEach((l) => { if (l.category) cats[l.category] = (cats[l.category] || 0) + 1; });
    const primary = 'bg-light-primary dark:bg-dark-primary';
    $('#breakdown').innerHTML = [
      bars('Potencial como cliente', n ? [['Bueno', good, 'bg-verde-estado'], ['Regular', by('potential', 'regular'), 'bg-warning'], ['Bajo', by('potential', 'low'), 'bg-light-outline-strong dark:bg-dark-outline-strong']] : [], n),
      bars('Presencia en internet', n ? [['Sin página web', noWeb, primary], ['Solo redes o directorio', social, 'bg-light-tertiary dark:bg-dark-tertiary'], ['Tiene página web', by('web_status', 'own'), 'bg-light-outline-strong dark:bg-dark-outline-strong']] : [], n),
      bars('Tipos de negocio más encontrados', Object.entries(cats).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, v]) => [k, v, primary, true]), n),
    ].join('');
    $('#breakdown').hidden = !n;
  }

  /* ---------------- Historial de búsquedas ---------------- */
  function drawSearches() {
    $('#searches-tbody').innerHTML = searches.length ? searches.map((s) => `<tr data-id="${esc(s.id)}" class="${C.tr}">
      <td class="${C.td}"><div class="flex flex-col min-w-[180px]"><span data-no-i18n class="font-body text-body-md ${C.text}">${esc(s.queries.join(', '))}</span><span data-no-i18n class="font-body text-body-sm ${C.muted}">${esc(s.location)}</span>${s.error ? `<span class="font-body text-body-sm ${s.status === 'failed' ? 'text-error' : C.muted}">${esc(s.error)}</span>` : ''}</div></td>
      <td class="${C.td}">${UI.statusBadge(L.SEARCH_STATUS, s.status)}</td>
      <td class="${C.td} text-right font-mono text-mono-sm ${C.text} tabular-nums">${esc(f.num(s.found))}</td>
      <td class="${C.td} text-right font-mono text-mono-sm ${C.text} tabular-nums">${esc(f.num(s.new_count))}</td>
      <td class="${C.td} text-right font-mono text-mono-sm ${C.text} tabular-nums">${s.cost_usd == null ? '—' : esc(usd(s.cost_usd, 3))}</td>
      <td class="${C.td} font-mono text-mono-sm ${C.muted} whitespace-nowrap">${esc(f.datetime(s.created_at))}</td>
      <td class="${C.td} text-right"><span class="inline-flex items-center gap-gutter-sm">${LIVE.includes(s.status) ? '' : `<button type="button" data-view="${esc(s.id)}" class="${C.btnSm}">Ver negocios</button><button type="button" data-repeat="${esc(s.id)}" class="${C.btnSm}">Repetir</button><button type="button" data-del="${esc(s.id)}" aria-label="Quitar del historial" title="Quitar del historial" class="${C.btnIcon}"><i data-lucide="trash-2" class="w-4 h-4 stroke-[1.75]"></i></button>`}</span></td>
    </tr>`).join('') : `<tr><td colspan="7" class="${C.td} ${C.hint} text-center">Aún no hay búsquedas.</td></tr>`;
    const sel = $('#search-filter'); const cur = table.filters.search;
    sel.innerHTML = `<option value="all">Todas las búsquedas</option>${searches.filter((s) => s.found).map((s) => `<option data-no-i18n value="${esc(s.id)}">${esc(`${s.queries.join(', ')} · ${s.location}`.slice(0, 60))}</option>`).join('')}`;
    sel.value = [...sel.options].some((o) => o.value === cur) ? cur : 'all';
    if (sel.value !== cur) table.setFilter('search', 'all');
    UI.icons();
  }
  $('#searches-tbody').addEventListener('click', async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.view) {
      const sel = $('#search-filter');
      if (![...sel.options].some((o) => o.value === b.dataset.view)) { UI.toast('Esa búsqueda no encontró negocios.', 'info'); return; }
      sel.value = b.dataset.view; table.setFilter('search', b.dataset.view); $('#lead-toolbar').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    if (b.dataset.repeat) newSearch(searches.find((s) => s.id === b.dataset.repeat));
    if (b.dataset.del && await UI.confirm({ title: '¿Quitar esta búsqueda del historial?', message: 'Los negocios que encontró se conservan.', confirmLabel: 'Quitar' })) {
      try { await L.removeSearch(b.dataset.del); searches = searches.filter((s) => s.id !== b.dataset.del); drawSearches(); } catch (err) { UI.error(err); }
    }
  });

  /* ---------------- Tarjeta de actividad (búsqueda o análisis en curso) ---------------- */
  function drawActivity() {
    const host = $('#activity'); const live = searches.find((s) => LIVE.includes(s.status));
    const pending = leads.filter((l) => !l.ai_at && l.stage !== 'discarded').length;
    const card = (icon, spin, title, text, pct, btn) => `<div class="${C.card} p-gutter-lg flex flex-col gap-gutter-md"><div class="flex flex-wrap items-center justify-between gap-gutter-md">
        <div class="flex items-center gap-gutter-md min-w-0"><span class="w-8 h-8 rounded bg-light-primary-container dark:bg-dark-primary-container text-light-primary dark:text-dark-on-primary-container flex items-center justify-center shrink-0"><i data-lucide="${icon}" class="w-4 h-4 stroke-[1.75] ${spin ? 'animate-spin' : ''}"></i></span>
        <div class="flex flex-col min-w-0"><span class="font-title text-title-sm ${C.text}">${esc(title)}</span><span class="${C.hint}">${esc(text)}</span></div></div>${btn}</div>
        ${pct == null ? '' : `<div class="w-full h-2 rounded-full bg-light-surface-subtle dark:bg-dark-surface-subtle overflow-hidden" role="progressbar" aria-valuenow="${Math.round(pct)}" aria-valuemin="0" aria-valuemax="100"><div class="h-full rounded-full bg-light-primary dark:bg-dark-primary transition-[width] duration-surface-enter" style="width:${Math.max(3, Math.min(100, pct)).toFixed(1)}%"></div></div>`}</div>`;
    let html = '';
    if (live) {
      const max = live.queries.length * live.max_per_query;
      html += card('loader-circle', true, live.status === 'importing' ? 'Guardando los negocios encontrados' : 'Buscando en Google Maps', `${f.num(live.found)} encontrados de ${f.num(max)} como máximo. Puedes cerrar esta página: la búsqueda sigue.`, (live.found / max) * 100,
        live.status === 'running' ? `<button type="button" data-stop-search="${esc(live.id)}" class="${C.btnSecondary}">Detener</button>` : '');
    }
    if (analysis) html += card('sparkles', false, 'La IA está revisando los negocios', `${f.num(analysis.done)} de ${f.num(analysis.total)} analizados`, analysis.total ? (analysis.done / analysis.total) * 100 : 0, `<button type="button" data-stop-ai class="${C.btnSecondary}" ${analysis.stop ? 'disabled' : ''}>Detener</button>`);
    else if (!live && pending && server && server.ai) html += card('sparkles', false, 'Hay negocios sin analizar con IA', `${f.num(pending)} negocios solo tienen la puntuación automática. La IA explica si encajan, qué ofrecerles y qué escribirles.`, null, `<button type="button" data-run-ai class="${C.btnPrimary}"><i data-lucide="sparkles" class="w-4 h-4 stroke-[1.75]"></i><span>Analizar con IA</span></button>`);
    host.innerHTML = html; host.hidden = !html;
    UI.icons();
  }
  $('#activity').addEventListener('click', async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.hasAttribute('data-stop-ai') && analysis) { analysis.stop = true; b.disabled = true; }
    if (b.hasAttribute('data-run-ai')) runAnalysis(null);
    if (b.dataset.stopSearch) {
      b.disabled = true;
      try { await L.stop(b.dataset.stopSearch); UI.toast('Deteniendo la búsqueda. Se guardará lo que ya encontró.', 'info'); } catch (err) { UI.error(err); b.disabled = false; }
    }
  });

  function drawSetup() {
    const host = $('#setup'); let html = '';
    const box = (tone, inner) => `<div class="${C.card} p-gutter-lg flex items-start gap-gutter-md"><i data-lucide="${tone === 'error' ? 'alert-circle' : 'key-round'}" class="w-5 h-5 mt-0.5 shrink-0 stroke-[1.75] ${tone === 'error' ? 'text-error' : 'text-warning'}"></i><div class="flex flex-col gap-gutter-xs min-w-0">${inner}</div></div>`;
    if (server && server.failed) html = box('error', `<h2 class="font-title text-title-sm ${C.text}">No se pudo comprobar el servidor</h2><p class="${C.hint}">${esc(server.failed)}</p>`);
    else if (server && !server.apify) html = box('warning', `<h2 class="font-title text-title-sm ${C.text}">Falta conectar tu cuenta de Apify</h2><p class="${C.hint}">Copia tu clave en Apify (Settings → API &amp; Integrations) y guárdala en Supabase → Edge Functions → Secrets con el nombre APIFY_TOKEN. Hasta entonces no se pueden lanzar búsquedas.</p>`);
    else if (server && server.apify_error) html = box('error', `<h2 class="font-title text-title-sm ${C.text}">Apify no acepta la clave</h2><p class="${C.hint}">${esc(server.apify_error)}</p>`);
    host.innerHTML = html; host.hidden = !html;
    const a = server && server.account; const el = $('#apify-usage');
    el.hidden = !a; el.textContent = a ? `Gasto de Apify este mes: ${usd(a.used_usd)} de ${usd(a.max_usd)}` : '';
    $('#new-search-btn').disabled = !(server && server.apify && !server.apify_error);
    UI.icons();
  }

  /* ---------------- Nueva búsqueda ---------------- */
  function newSearch(from = null) {
    if (!(server && server.apify && !server.apify_error)) { UI.toast('Primero hay que conectar tu cuenta de Apify.', 'warning'); return; }
    if (searches.some((s) => LIVE.includes(s.status))) { UI.toast('Ya hay una búsqueda en marcha. Espera a que termine o detenla.', 'warning'); return; }
    const p = server.prices; const langDefault = { en: 'en', tr: 'tr', ru: 'ru' }[V.i18n ? V.i18n.lang : 'es'] || 'es-419';
    UI.modal({
      title: 'Nueva búsqueda', size: 'lg', submitLabel: 'Buscar clientes',
      description: 'Busca negocios en Google Maps y guárdalos como posibles clientes. Los repetidos no se duplican.',
      fields: [
        { name: 'queries', label: 'Tipos de negocio', type: 'textarea', rows: 3, required: true, value: from ? from.queries.join('\n') : '', placeholder: 'barberías\nsalones de belleza\nclínicas dentales', hint: 'Uno por línea, hasta 10. Escríbelo en el idioma del lugar.' },
        { name: 'location', label: 'Ciudad o zona', required: true, value: from ? from.location : '', placeholder: 'Bogotá, Colombia' },
        { name: 'max_per_query', label: 'Máximo por tipo de negocio', type: 'number', min: 1, max: 200, step: 1, required: true, half: true, value: from ? from.max_per_query : 40 },
        { name: 'language', label: 'Idioma de los resultados', type: 'select', options: L.LANGUAGES, half: true, value: from ? from.language : langDefault },
        { name: 'with_contacts', label: 'Buscar también email y redes sociales', type: 'checkbox', value: from ? from.with_contacts : false, hint: 'Los saca de la página web del negocio. Cuesta un poco más y puede incluir datos personales: úsalos solo para contactos legítimos.' },
        ...(server.ai ? [{ name: 'ai', label: 'Analizar con IA al terminar', type: 'checkbox', value: true, hint: 'Dice si es buen cliente, qué ofrecerle y propone el primer mensaje. Usa tu saldo de OpenAI.' }] : []),
      ],
      onOpen: (form) => {
        const est = document.createElement('p');
        est.className = `rounded border border-light-outline dark:border-dark-outline bg-light-surface-secondary dark:bg-dark-surface-subtle px-gutter-md py-gutter-sm ${C.hint}`;
        form.querySelector('footer').before(est);
        const calc = () => {
          const v = UI.formValues(form); const n = new Set(v.queries.split(/[\n,;]+/).map((x) => x.trim()).filter(Boolean)).size * (Number(v.max_per_query) || 0);
          const cost = n * (p.place + (v.with_contacts ? p.contacts : 0)) + p.start;
          est.textContent = !n ? 'Escribe un tipo de negocio para ver el costo.' : n > server.max_places ? `Son ${f.num(n)} resultados y el máximo por búsqueda es ${f.num(server.max_places)}.` : `Hasta ${f.num(n)} negocios. Costo máximo aproximado en Apify: ${usd(cost)}.`;
        };
        form.addEventListener('input', calc); calc();
      },
      onSubmit: async (v) => {
        const s = await L.start(v);
        searches = [s, ...searches.filter((x) => x.id !== s.id)];
        aiAfter = v.ai ? s.id : null;
        drawSearches(); drawActivity(); watch(s.id);
      },
    });
  }

  /** Sigue una búsqueda hasta que termina; el servidor guarda los resultados en la base de datos */
  async function watch(id) {
    if (watching === id) return;
    watching = id; let errors = 0;
    while (watching === id) {
      await wait(5000);
      let s;
      try { s = await L.sync(id); errors = 0; } catch (err) {
        errors += 1;
        if (errors >= 3) { UI.error(err); watching = null; return; }
        continue;
      }
      if (!s) continue;
      searches = searches.map((x) => (x.id === id ? s : x));
      drawActivity();
      if (LIVE.includes(s.status)) continue;
      watching = null;
      await reload();
      if (s.status === 'failed') UI.toast(s.error || 'La búsqueda falló.', 'error', { timeout: 9000 });
      else UI.toast(s.found ? `Búsqueda terminada: ${f.num(s.new_count)} negocios nuevos y ${f.num(s.updated_count)} actualizados.` : 'La búsqueda terminó sin encontrar negocios. Prueba con otro nombre o una zona más amplia.', s.found ? 'success' : 'warning', { timeout: 8000 });
      // Apify cierra el costo final unos segundos después
      setTimeout(async () => { try { const x = await L.sync(id); searches = searches.map((y) => (y.id === id ? x : y)); drawSearches(); server = { ...server, ...(await L.status()) }; drawSetup(); } catch (_) { /* se verá al recargar */ } }, 12000);
      if (aiAfter === id && s.found) { aiAfter = null; runAnalysis(id); }
      return;
    }
  }

  async function runAnalysis(searchId) {
    if (analysis) return;
    const total = leads.filter((l) => !l.ai_at && l.stage !== 'discarded' && (!searchId || (l.search_ids || []).includes(searchId))).length;
    if (!total) return;
    analysis = { done: 0, total, stop: false }; drawActivity();
    try {
      while (!analysis.stop) {
        const r = await L.analyze({ searchId });
        analysis.done += r.analyzed;
        if (!r.remaining || !r.analyzed) { analysis.done = Math.min(analysis.done, total); break; }
        drawActivity();
      }
      const { done } = analysis; analysis = null; await reload();
      UI.toast(`${f.num(done)} negocios analizados con IA.`, 'success');
    } catch (err) { analysis = null; await reload().catch(() => {}); UI.error(err); }
  }

  /* ---------------- Ficha de un negocio ---------------- */
  function openLead(id) {
    const l = leads.find((x) => x.id === id); if (!l) return;
    const link = (href, icon, label, cls = C.btnSecondary) => (href ? `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer" class="${cls}"><i data-lucide="${icon}" class="w-4 h-4 stroke-[1.75]"></i><span>${esc(label)}</span></a>` : '');
    const h3 = (t) => `<h3 class="font-title text-title-sm ${C.text}">${esc(t)}</h3>`;
    const raw = (v) => `<span data-no-i18n>${esc(v)}</span>`;
    const NAMES = { instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok', linkedin: 'LinkedIn', youtube: 'YouTube', x: 'X' };
    const socials = Object.entries(l.socials || {}).filter(([k, u]) => NAMES[k] && safeUrl(u)).map(([k, u]) => `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer" class="${C.btnLink}">${esc(NAMES[k])}</a>`).join(' · ');
    UI.drawer({
      title: l.name, subtitle: l.category || '',
      body: `
        <div class="flex flex-wrap items-center gap-gutter-sm">${UI.statusBadge(L.POTENTIAL, l.potential)}${UI.badge(`${l.score}/100`, 'neutral', { mono: true })}${UI.statusBadge(L.WEB, l.web_status)}${stars(l)}</div>
        <div class="flex flex-wrap gap-gutter-sm">${waLink(l) ? `<a data-wa href="${esc(waLink(l, l.ai_message || ''))}" target="_blank" rel="noopener noreferrer" class="${C.btnPrimary}"><i data-lucide="message-circle" class="w-4 h-4 stroke-[1.75]"></i><span>Abrir WhatsApp</span></a>` : ''}${link(safeUrl(l.maps_url), 'map-pin', 'Google Maps')}${link(safeUrl(l.website), 'globe', l.web_status === 'own' ? 'Página web' : 'Ver enlace')}</div>
        <section class="flex flex-col gap-gutter-sm">${h3('Análisis')}
          ${l.ai_at ? `<p data-no-i18n class="font-body text-body-md ${C.text}">${esc(l.ai_summary || '')}</p>${l.ai_offer ? `<div class="rounded bg-light-surface-secondary dark:bg-dark-surface-subtle border border-light-outline dark:border-dark-outline p-gutter-md flex flex-col gap-1"><span class="${C.label}">Qué ofrecerle</span><span data-no-i18n class="font-body text-body-sm ${C.text}">${esc(l.ai_offer)}</span></div>` : ''}` : `<p class="${C.hint}">Todavía sin analizar con IA. El potencial sale de la puntuación automática.</p>`}
          <div class="flex flex-wrap gap-gutter-xs">${(l.score_reasons || []).filter((r) => L.REASON[r]).map((r) => UI.badge(L.REASON[r], 'neutral')).join('')}</div>
          ${server && server.ai ? `<button type="button" data-ai class="${C.btnLink} self-start">${l.ai_at ? 'Volver a analizar con IA' : 'Analizar con IA'}</button>` : ''}
        </section>
        ${l.ai_message ? `<section class="flex flex-col gap-gutter-sm"><div class="flex items-center justify-between gap-gutter-sm">${h3('Primer mensaje sugerido')}<button type="button" data-copy class="${C.btnLink}">Copiar</button></div><textarea data-message rows="5" aria-label="Primer mensaje sugerido" class="${C.input}">${esc(l.ai_message)}</textarea><p class="${C.hint}">Revísalo antes de enviarlo. Vestra no escribe a nadie por su cuenta.</p></section>` : ''}
        <section class="flex flex-col gap-gutter-sm">${h3('Datos del negocio')}${UI.dl([
          ['Teléfono', l.phone ? `<span class="font-mono text-mono-sm">${esc(l.phone)}</span>` : '—'],
          ['Email', (l.emails || []).length ? raw(l.emails.join(', ')) : '—'],
          ['Redes sociales', socials || '—'],
          ['Dirección', l.address ? raw(l.address) : '—'],
          ['Encontrado', esc(f.date(l.created_at))],
        ])}
        ${(l.hours || []).length ? `<details class="group"><summary class="cursor-pointer ${C.btnLink}">Ver horario</summary><div data-no-i18n class="mt-gutter-sm">${UI.dl(l.hours.map((h) => [h.day, esc(h.hours)]))}</div></details>` : ''}</section>
        <section class="flex flex-col gap-gutter-base">${h3('Seguimiento')}
          <label class="flex flex-col gap-gutter-xs"><span class="${C.label}">Etapa</span><select data-stage class="${C.input}">${Object.entries(L.STAGE).map(([k, s]) => `<option value="${k}" ${k === l.stage ? 'selected' : ''}>${esc(s.label)}</option>`).join('')}</select></label>
          ${l.contacted_at ? `<p class="${C.hint}">Contactado el ${esc(f.date(l.contacted_at))}</p>` : ''}
          <label class="flex flex-col gap-gutter-xs"><span class="${C.label}">Notas</span><textarea data-notes rows="3" maxlength="4000" placeholder="Con quién hablaste, qué le interesa, cuándo volver a llamar…" class="${C.input}">${esc(l.notes || '')}</textarea></label>
        </section>`,
      footer: `<button type="button" data-remove class="${C.btnGhost} text-error mr-auto">Eliminar</button><button type="button" data-close class="${C.btnGhost}">Cerrar</button><button type="button" data-save class="${C.btnPrimary}">Guardar</button>`,
      onOpen: (wrap, close) => {
        const q = (s) => wrap.querySelector(s); const msg = q('[data-message]'); const wa = q('[data-wa]');
        if (msg && wa) msg.addEventListener('input', () => { wa.href = waLink(l, msg.value.trim()); });
        const copy = q('[data-copy]'); if (copy) copy.addEventListener('click', async () => { UI.toast(await U.copy(msg.value) ? 'Mensaje copiado.' : 'No se pudo copiar.', 'info'); });
        const ai = q('[data-ai]');
        if (ai) ai.addEventListener('click', async () => {
          ai.disabled = true; ai.textContent = 'Analizando…';
          try { await L.analyze({ ids: [l.id] }); await reload(); close(null); openLead(l.id); } catch (err) { UI.error(err); ai.disabled = false; ai.textContent = 'Analizar con IA'; }
        });
        q('[data-save]').addEventListener('click', async (e) => {
          e.currentTarget.disabled = true; const btn = e.currentTarget;
          try {
            const saved = await L.update(l.id, { stage: q('[data-stage]').value, notes: q('[data-notes]').value });
            setLeads(leads.map((x) => (x.id === l.id ? saved : x))); close(null); UI.toast('Cambios guardados.');
          } catch (err) { UI.error(err); btn.disabled = false; }
        });
        q('[data-remove]').addEventListener('click', async () => {
          if (!(await UI.confirm({ title: '¿Eliminar este negocio?', message: 'Se borra de tu lista con sus notas. Si vuelve a salir en otra búsqueda, aparecerá como nuevo. Para no verlo más, usa la etapa «Descartado».', confirmLabel: 'Eliminar', danger: true }))) return;
          try { await L.remove(l.id); setLeads(leads.filter((x) => x.id !== l.id)); close(null); UI.toast('Negocio eliminado.'); } catch (err) { UI.error(err); }
        });
      },
    });
  }

  /* ---------------- Exportar ---------------- */
  $('#export-leads').addEventListener('click', () => {
    const rows = table.filtered();
    if (!rows.length) { UI.toast('No hay negocios que exportar.', 'info'); return; }
    // Un texto que empieza por = @ + - se ejecutaría como fórmula en Excel
    const t = (v) => { const s = String(v ?? ''); return /^[=@+\-\t]/.test(s) ? `'${s}` : s; };
    const tr = (s) => (V.i18n ? V.i18n.t(s) : s);
    const cols = [['Negocio', (l) => t(l.name)], ['Categoría', (l) => t(l.category)], ['Potencial', (l) => tr(L.POTENTIAL[l.potential].label)], ['Puntuación', (l) => l.score], ['Valoración', (l) => l.rating], ['Reseñas', (l) => l.reviews],
      ['Teléfono', (l) => t(l.phone)], ['Email', (l) => t((l.emails || []).join('; '))], ['Presencia web', (l) => tr(L.WEB[l.web_status].label)], ['Página web', (l) => l.website], ['Dirección', (l) => t(l.address)], ['Ciudad', (l) => t(l.city)],
      ['Etapa', (l) => tr(L.STAGE[l.stage].label)], ['Análisis', (l) => t(l.ai_summary)], ['Qué ofrecerle', (l) => t(l.ai_offer)], ['Notas', (l) => t(l.notes)], ['Google Maps', (l) => l.maps_url]];
    U.download(`vestra-clientes-${new Date().toISOString().slice(0, 10)}.csv`, U.toCSV(rows, cols.map(([label, value]) => ({ label: tr(label), value }))), 'text/csv;charset=utf-8');
  });
  $('#new-search-btn').addEventListener('click', () => newSearch());

  /* ---------------- Carga ---------------- */
  function setLeads(rows) {
    leads = rows.map((l) => ({ ...l, rating: l.rating == null ? null : Number(l.rating), rank: WEIGHT[l.potential] + l.score }));
    table.setRows(leads); drawStats(); drawActivity(); UI.icons();
  }
  async function reload() {
    const [a, b] = await Promise.all([L.list(), L.searches()]);
    searches = b; drawSearches(); setLeads(a);
  }
  $('#new-search-btn').disabled = true;
  await reload();
  try { server = await L.status(); } catch (err) { server = { failed: err.message }; }
  drawSetup(); drawActivity();
  const live = searches.find((s) => LIVE.includes(s.status));
  if (live && server.apify) watch(live.id);
});
