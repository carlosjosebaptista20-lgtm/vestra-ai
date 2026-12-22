/* Vestra AI — gráfico de líneas SVG minimalista (sin librerías), compatible con modo oscuro.
 * Vestra.chart.line(container, { labels, series:[{ name, values, color, dash, width }], height })
 */
(function (V) {
  const fmt = V.utils.fmt;

  function nice(max) {
    if (max <= 0) return 4;
    const pow = Math.pow(10, Math.floor(Math.log10(max)));
    const n = max / pow;
    return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * pow;
  }

  function smooth(points) {
    if (points.length < 2) return '';
    let d = `M ${points[0][0]} ${points[0][1]}`;
    for (let i = 1; i < points.length; i++) {
      const [x0, y0] = points[i - 1]; const [x1, y1] = points[i];
      const cx = (x0 + x1) / 2;
      d += ` C ${cx} ${y0}, ${cx} ${y1}, ${x1} ${y1}`;
    }
    return d;
  }

  function line(container, { labels, series, height = 220, yFormat = fmt.compact }) {
    const W = 720; const H = height; const L = 58; const R = 12; const T = 14; const B = 30;
    const all = series.flatMap((s) => s.values);
    // Mínimo 4: con valores casi en cero, las 5 marcas del eje quedan en enteros distintos (0, 1, 2, 3, 4)
    const max = Math.max(4, nice(Math.max(...all, 1) * 1.1));
    const n = labels.length;
    const x = (i) => L + (n <= 1 ? 0 : (i * (W - L - R)) / (n - 1));
    const y = (v) => T + (H - T - B) * (1 - v / max);
    const grid = [0, 0.25, 0.5, 0.75, 1].map((f) => {
      const yy = y(max * f);
      return `<line class="grid" x1="${L}" y1="${yy}" x2="${W - R}" y2="${yy}" stroke-width="1" ${f ? 'stroke-dasharray="3 3"' : ''}></line><text x="${L - 8}" y="${yy + 4}" text-anchor="end">${yFormat(max * f)}</text>`;
    }).join('');
    const step = Math.max(1, Math.ceil(n / 6));
    const xl = labels.map((l, i) => ((i % step === 0 || i === n - 1) && !(i !== n - 1 && n - 1 - i < step / 2) ? `<text x="${x(i)}" y="${H - 8}" text-anchor="middle">${V.utils.esc(l)}</text>` : '')).join('');
    const paths = series.map((s) => {
      const pts = s.values.map((v, i) => [x(i), y(v)]);
      const last = pts[pts.length - 1];
      return `<path d="${smooth(pts)}" fill="none" stroke="${s.color}" stroke-width="${s.width || 2}" stroke-linecap="round" stroke-linejoin="round" ${s.dash ? 'stroke-dasharray="5 4"' : ''}></path>
        ${last ? `<circle class="dot" cx="${last[0]}" cy="${last[1]}" r="4" fill="${s.color}" stroke-width="2"></circle>` : ''}`;
    }).join('');
    // Capa interactiva: tooltip por índice
    const hit = labels.map((l, i) => `<rect x="${x(i) - (W - L - R) / Math.max(1, n - 1) / 2}" y="${T}" width="${(W - L - R) / Math.max(1, n - 1)}" height="${H - T - B}" fill="transparent" data-i="${i}"></rect>`).join('');
    container.innerHTML = `<div class="relative w-full"><svg viewBox="0 0 ${W} ${H}" class="v-chart w-full h-auto" role="img" aria-label="${V.utils.esc(series.map((s) => s.name).join(' vs '))}">${grid}${paths}${xl}<line class="grid cursor-line" x1="0" x2="0" y1="${T}" y2="${H - B}" stroke-width="1" opacity="0"></line>${hit}</svg>
      <div class="v-tip pointer-events-none absolute hidden px-gutter-md py-gutter-sm rounded bg-azul-noche text-white font-mono text-mono-sm shadow-[0_8px_24px_rgba(17,24,39,0.12)] whitespace-nowrap z-10"></div></div>`;
    const svg = container.querySelector('svg'); const tip = container.querySelector('.v-tip'); const cursor = container.querySelector('.cursor-line');
    container.querySelectorAll('rect[data-i]').forEach((r) => {
      r.addEventListener('mouseenter', () => {
        const i = Number(r.dataset.i);
        cursor.setAttribute('x1', x(i)); cursor.setAttribute('x2', x(i)); cursor.setAttribute('opacity', '1');
        tip.innerHTML = `<div class="text-lavanda">${V.utils.esc(labels[i])}</div>${series.map((s) => `<div><span style="color:${s.color}">●</span> ${V.utils.esc(s.name)}: ${fmt.num(s.values[i])}</div>`).join('')}`;
        tip.classList.remove('hidden');
        const rect = svg.getBoundingClientRect(); const px = (x(i) / W) * rect.width;
        tip.style.left = `${Math.min(Math.max(px - tip.offsetWidth / 2, 0), rect.width - tip.offsetWidth)}px`; tip.style.top = '0px';
      });
      r.addEventListener('mouseleave', () => { tip.classList.add('hidden'); cursor.setAttribute('opacity', '0'); });
    });
  }

  /** Colores de serie del design system según el modo claro/oscuro */
  function palette() {
    const dark = document.documentElement.classList.contains('dark');
    return { primary: dark ? '#A99AF5' : '#6555D9', tertiary: dark ? '#8DA8FF' : '#496BCE', azul: '#496BCE', verde: '#16A085', muted: dark ? '#8B93A7' : '#9AA1B2', error: '#D64545' };
  }

  V.chart = { line, palette };
})(window.Vestra);
