/* Vestra AI — idiomas de la interfaz (español, inglés, ruso, turco).
 * La app está escrita en español. Este módulo traduce lo que se ve en pantalla sin tocar el diseño:
 *   - textos completos de cada nodo de texto y los atributos placeholder / aria-label / title;
 *   - plantillas con huecos ({0}, {1}…) para textos con datos (p. ej. "Te quedan {0}.");
 *   - vigila los cambios del DOM (modales, avisos, tablas) y traduce lo nuevo.
 * Lo que no tiene traducción se queda en español. Los datos del cliente (nombres, mensajes) no se tocan:
 * solo se traduce un nodo si su texto COMPLETO coincide con una entrada del diccionario.
 * Diccionarios: assets/js/i18n/<idioma>.js (generados por tools/build-i18n.ps1 desde tools/i18n/*.tsv).
 */
(function (V) {
  const LANGS = {
    es: { label: 'Español', locale: 'es-ES', months: ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'], days: ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'] },
    en: { label: 'English', locale: 'en-GB', months: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] },
    ru: { label: 'Русский', locale: 'ru-RU', months: ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'], days: ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'] },
    tr: { label: 'Türkçe', locale: 'tr-TR', months: ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'], days: ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'] },
  };
  const KEY = 'vestra:lang';

  function detect() {
    try { const saved = localStorage.getItem(KEY); if (saved && LANGS[saved]) return saved; } catch (_) { /* sin almacenamiento */ }
    const nav = String((navigator.languages && navigator.languages[0]) || navigator.language || 'es').slice(0, 2).toLowerCase();
    return LANGS[nav] ? nav : 'es';
  }

  const lang = detect();
  const exact = new Map();   // texto en español → traducción
  let patterns = [];         // [{ re, out }] para textos con datos
  const ORIGINAL = new WeakMap(); // nodo → texto original en español (para no traducir dos veces)

  /** Convierte "Te quedan {0}." en una expresión regular y su salida "$1 left." */
  function compile(es, out) {
    const parts = es.split(/\{(\d+)\}/);
    const order = [];
    let src = '^';
    parts.forEach((p, i) => {
      if (i % 2) { order.push(Number(p)); src += '([\\s\\S]+?)'; } else src += p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    });
    src += '$';
    const lits = parts.filter((_, i) => !(i % 2)).join('').length;
    return { re: new RegExp(src), out, order, weight: lits };
  }

  /** Traduce un texto (sin espacios de los bordes). Devuelve null si no hay traducción. */
  function lookup(s) {
    if (exact.has(s)) return exact.get(s);
    for (const p of patterns) {
      const m = p.re.exec(s);
      if (m) return p.out.replace(/\{(\d+)\}/g, (_, n) => { const k = p.order.indexOf(Number(n)); return k >= 0 ? (lookup(m[k + 1]) ?? m[k + 1]) : ''; });
    }
    return null;
  }

  function t(s) {
    if (lang === 'es' || s == null) return s;
    const str = String(s); const trim = str.trim();
    if (!trim) return str;
    const r = lookup(trim);
    // Una abreviatura con punto al final de frase ("3 дн.." ) deja solo un punto
    return r == null ? str : str.replace(trim, r.replace(/(?<!\.)\.\.(?!\.)/g, '.'));
  }

  const SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'CODE', 'PRE', 'NOSCRIPT']);
  const ATTRS = ['placeholder', 'aria-label', 'title'];

  function translateText(node) {
    const cur = node.nodeValue;
    const known = ORIGINAL.get(node);
    // Si el texto cambió desde nuestra última traducción, el nuevo valor es el original
    const orig = known && known.out === cur ? known.src : cur;
    const out = t(orig);
    ORIGINAL.set(node, { src: orig, out });
    if (out !== cur) node.nodeValue = out;
  }

  function translateAttrs(el) {
    for (const a of ATTRS) {
      if (!el.hasAttribute(a)) continue;
      const k = `data-i18n-${a}`; const cur = el.getAttribute(a);
      const orig = el.getAttribute(`${k}-out`) === cur ? el.getAttribute(k) : cur;
      const out = t(orig);
      if (out !== orig) { el.setAttribute(k, orig); el.setAttribute(`${k}-out`, out); }
      if (out !== cur) el.setAttribute(a, out);
    }
  }

  function translateTree(root) {
    if (!root) return;
    if (root.nodeType === 3) { if (root.parentElement && !skipped(root.parentElement)) translateText(root); return; }
    if (root.nodeType !== 1) return;
    if (skipped(root)) { fieldAttrs(root); return; }
    translateAttrs(root);
    const w = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => { if (n.nodeType !== 1 || !skipped(n)) return NodeFilter.FILTER_ACCEPT; fieldAttrs(n); return NodeFilter.FILTER_REJECT; },
    });
    let n = w.nextNode();
    while (n) { if (n.nodeType === 3) translateText(n); else translateAttrs(n); n = w.nextNode(); }
  }
  function skipped(el) { return SKIP.has(el.tagName) || el.isContentEditable || (el.closest && el.closest('[data-no-i18n]')); }

  // Lo que se escribe en un <textarea> no se traduce, pero su texto de ejemplo y su etiqueta sí
  function fieldAttrs(el) { if (el.tagName === 'TEXTAREA' && !el.closest('[data-no-i18n]')) translateAttrs(el); }

  let observer = null; let queued = new Set(); let scheduled = false;
  function collect(muts) {
    muts.forEach((m) => {
      if (m.type === 'childList') m.addedNodes.forEach((n) => queued.add(n));
      else queued.add(m.target);
    });
  }
  function flush() {
    scheduled = false;
    // Cambios hechos entre el aviso y este momento: disconnect() los descartaría y se quedarían sin traducir
    collect(observer.takeRecords());
    const list = [...queued]; queued = new Set();
    observer.disconnect();
    list.forEach((n) => { if (n.isConnected) translateTree(n); });
    if (document.title) document.title = t(document.title);
    observe();
  }
  function observe() { observer.observe(document.body, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ATTRS }); }

  function start() {
    document.documentElement.lang = lang;
    if (lang === 'es' || !document.body) return;
    translateTree(document.body);
    document.title = t(document.title);
    observer = new MutationObserver((muts) => {
      collect(muts);
      if (!scheduled) { scheduled = true; queueMicrotask(flush); }
    });
    observe();
  }

  V.i18n = {
    LANGS, lang, t,
    locale: LANGS[lang].locale,
    months: LANGS[lang].months,
    days: LANGS[lang].days,
    /** Lo llaman los diccionarios: add('en', { 'Hola': 'Hello' }, { 'Te quedan {0}.': '{0} left.' }) */
    add(code, words, templates) {
      if (code !== lang) return;
      Object.entries(words || {}).forEach(([k, v]) => exact.set(k, v));
      patterns = patterns.concat(Object.entries(templates || {}).map(([k, v]) => compile(k, v))).sort((a, b) => b.weight - a.weight);
    },
    /** Cambia el idioma y recarga para que todo (gráficos, fechas) se pinte de nuevo */
    set(code) {
      if (!LANGS[code]) return;
      try { localStorage.setItem(KEY, code); } catch (_) { /* sin almacenamiento */ }
      location.reload();
    },
    /** Selector listo para insertar: <select> con los 4 idiomas */
    selectHTML(cls = '') {
      return `<select data-lang-select data-no-i18n aria-label="Idioma / Language" class="${cls}">${Object.entries(LANGS).map(([k, l]) => `<option value="${k}"${k === lang ? ' selected' : ''}>${l.label}</option>`).join('')}</select>`;
    },
    bind(root = document) { root.querySelectorAll('[data-lang-select]').forEach((s) => s.addEventListener('change', () => V.i18n.set(s.value))); },
    start,
  };
  if (V.config) V.config.locale = LANGS[lang].locale;

  // Carga el diccionario del idioma (si no es español) antes de pintar la página
  if (lang !== 'es' && V.config && V.config.root) document.write(`<script src="${V.config.root}assets/js/i18n/${lang}.js"><\/script>`);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})(window.Vestra = window.Vestra || {});
