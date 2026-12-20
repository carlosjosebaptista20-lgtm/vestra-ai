/* Vestra AI — utilidades puras (formato, DOM, archivos). Sin dependencias. */
(function (V) {
  const MONTHS = (V.i18n && V.i18n.months) || ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
  const numFmt = new Intl.NumberFormat('en-US');

  const U = {
    $: (sel, root = document) => root.querySelector(sel),
    $$: (sel, root = document) => Array.from(root.querySelectorAll(sel)),

    esc(v) {
      return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    },

    uid(prefix = 'id') {
      const r = (crypto && crypto.getRandomValues) ? Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(16).padStart(2, '0')).join('') : Math.random().toString(16).slice(2, 14);
      return `${prefix}_${r}`;
    },

    qs(name) { return new URLSearchParams(location.search).get(name); },

    debounce(fn, ms = 200) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; },

    /** Generador pseudoaleatorio determinista (series estimadas estables) */
    rng(seed) {
      let s = typeof seed === 'number' ? seed : U.hash(String(seed));
      return () => { s |= 0; s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    },
    hash(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; },

    fmt: {
      num: (n) => numFmt.format(Math.round(Number(n) || 0)),
      dec: (n, d = 1) => (Number(n) || 0).toFixed(d),
      pct: (n, d = 1) => `${(Number(n) || 0).toFixed(d)}%`,
      eur: (n) => `€${numFmt.format(Math.round(Number(n) || 0))}`,
      eur2: (n) => `€${(Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      compact(n) {
        n = Number(n) || 0;
        if (Math.abs(n) >= 1e6) return `${(n / 1e6).toFixed(2).replace(/\.?0+$/, '')}M`;
        if (Math.abs(n) >= 1e4) return `${(n / 1e3).toFixed(1).replace(/\.0$/, '')}k`;
        return numFmt.format(Math.round(n));
      },
      bytes(b) {
        b = Number(b) || 0;
        if (b >= 1048576) return `${(b / 1048576).toFixed(1)} MB`;
        if (b >= 1024) return `${Math.round(b / 1024)} KB`;
        return `${b} B`;
      },
      date(iso) { if (!iso) return '—'; const d = new Date(iso); return `${String(d.getDate()).padStart(2, '0')} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`; },
      dateShort(iso) { const d = new Date(iso); return `${String(d.getDate()).padStart(2, '0')} ${MONTHS[d.getMonth()]}`; },
      time(iso) { const d = new Date(iso); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; },
      datetime(iso) { return `${U.fmt.dateShort(iso)} · ${U.fmt.time(iso)}`; },
      ago(iso) {
        if (!iso) return '—';
        const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
        if (s < 60) return 'ahora';
        if (s < 3600) return `${Math.floor(s / 60)} min`;
        if (s < 86400) return `${Math.floor(s / 3600)} h`;
        if (s < 86400 * 30) return `${Math.floor(s / 86400)} d`;
        return U.fmt.date(iso);
      },
      initials(name) { return String(name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase(); },
      months: MONTHS,
    },

    toCSV(rows, columns) {
      const cell = (v) => { const s = String(v ?? ''); return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
      return [columns.map((c) => cell(c.label)).join(','), ...rows.map((r) => columns.map((c) => cell(typeof c.value === 'function' ? c.value(r) : r[c.key])).join(','))].join('\n');
    },

    download(filename, content, mime = 'text/plain;charset=utf-8') {
      const blob = content instanceof Blob ? content : new Blob([mime.startsWith('text/csv') ? '\uFEFF' + content : content], { type: mime });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
    },

    async copy(text) {
      try { await navigator.clipboard.writeText(text); return true; } catch (_) {
        const ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select(); let ok = false; try { ok = document.execCommand('copy'); } catch (e) { ok = false; } ta.remove(); return ok;
      }
    },
  };

  V.utils = U;
})(window.Vestra);
