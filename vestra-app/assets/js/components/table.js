/* Vestra AI — tabla de datos reutilizable: búsqueda, filtros, orden y paginación.
 * Funciona sobre el <tbody> existente del diseño original (no cambia el estilo de la tabla).
 *
 * const t = new Vestra.DataTable({
 *   tbody: '#contacts-tbody', columns: 5, render: (row) => '<tr>…</tr>',
 *   search: '#contact-search', searchFields: ['name','phone'],
 *   filter: (row, state) => true, pageSize: 8, empty: { title, text, icon }, onRowClick: (row) => {}
 * });
 * t.setRows(rows); t.setFilter('stage', 'qualified');
 */
(function (V) {
  const U = V.utils;

  class DataTable {
    constructor(o) {
      this.o = Object.assign({ pageSize: V.config.pageSize, searchFields: [], filters: {} }, o);
      this.tbody = typeof o.tbody === 'string' ? U.$(o.tbody) : o.tbody;
      this.rows = []; this.page = 1; this.query = ''; this.filters = { ...this.o.filters }; this.sort = o.sort || null;
      const table = this.tbody.closest('table');
      table.classList.add('v-table');
      // Paginador debajo del contenedor con scroll de la tabla
      const scroller = table.parentElement.closest('.overflow-x-auto') || table.parentElement;
      this.pager = document.createElement('div');
      this.pager.className = 'no-print flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-sm px-gutter-lg py-gutter-md border-t border-light-outline dark:border-dark-outline';
      scroller.insertAdjacentElement('afterend', this.pager);
      if (o.search) {
        this.searchEl = typeof o.search === 'string' ? U.$(o.search) : o.search;
        if (this.searchEl) this.searchEl.addEventListener('input', U.debounce(() => { this.query = this.searchEl.value.trim().toLowerCase(); this.page = 1; this.draw(); }, 150));
      }
      if (o.onRowClick) {
        this.tbody.addEventListener('click', (e) => {
          if (e.target.closest('button, a, input, select, label')) return;
          const tr = e.target.closest('tr[data-id]');
          if (tr) { const row = this.rows.find((r) => String(r.id) === tr.dataset.id); if (row) o.onRowClick(row, e); }
        });
        this.tbody.addEventListener('keydown', (e) => {
          if (e.key !== 'Enter') return;
          const tr = e.target.closest('tr[data-id]');
          if (tr) { const row = this.rows.find((r) => String(r.id) === tr.dataset.id); if (row) o.onRowClick(row, e); }
        });
      }
      // Orden por columnas con data-sort en el <th>
      U.$$('th[data-sort]', table).forEach((th) => {
        th.classList.add('cursor-pointer', 'select-none');
        th.setAttribute('aria-sort', 'none');
        th.addEventListener('click', () => {
          const key = th.dataset.sort;
          this.sort = this.sort && this.sort.key === key ? { key, dir: this.sort.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'desc' };
          U.$$('th[data-sort]', table).forEach((x) => x.setAttribute('aria-sort', x === th ? (this.sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'));
          this.draw();
        });
      });
    }

    setRows(rows) { this.rows = rows || []; const max = Math.max(1, Math.ceil(this.filtered().length / this.o.pageSize)); if (this.page > max) this.page = max; this.draw(); }
    setFilter(key, value) { this.filters[key] = value; this.page = 1; this.draw(); }

    filtered() {
      let list = this.rows;
      if (this.query) {
        list = list.filter((r) => (this.o.searchFields.length ? this.o.searchFields.map((f) => (typeof f === 'function' ? f(r) : r[f])) : Object.values(r)).join(' ').toLowerCase().includes(this.query));
      }
      if (this.o.filter) list = list.filter((r) => this.o.filter(r, this.filters));
      if (this.sort) {
        const { key, dir } = this.sort; const m = dir === 'asc' ? 1 : -1;
        list = [...list].sort((a, b) => { const x = a[key]; const y = b[key]; return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x ?? '').localeCompare(String(y ?? ''))) * m; });
      }
      return list;
    }

    draw() {
      const list = this.filtered();
      const size = this.o.pageSize;
      const pages = Math.max(1, Math.ceil(list.length / size));
      this.page = Math.min(this.page, pages);
      const slice = list.slice((this.page - 1) * size, this.page * size);
      const cols = this.o.columns || (this.tbody.closest('table').querySelectorAll('thead th').length);
      this.tbody.innerHTML = slice.length ? slice.map(this.o.render).join('') : V.ui.emptyRow(cols, this.rows.length ? { icon: 'search-x', title: 'Sin coincidencias', text: 'Prueba con otra búsqueda o filtro.' } : (this.o.empty || {}));
      if (this.o.onRowClick) U.$$('tr[data-id]', this.tbody).forEach((tr) => { tr.setAttribute('data-row-link', ''); tr.tabIndex = 0; });
      const from = list.length ? (this.page - 1) * size + 1 : 0;
      const to = Math.min(this.page * size, list.length);
      const btn = 'inline-flex items-center justify-center w-8 h-8 rounded border border-light-outline dark:border-dark-outline text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-subtle dark:hover:bg-dark-surface-subtle disabled:opacity-40 disabled:cursor-not-allowed transition-colors duration-state-change';
      this.pager.hidden = list.length <= size && !this.o.alwaysShowPager;
      this.pager.innerHTML = `<span class="font-mono text-mono-sm text-light-on-surface-muted dark:text-dark-on-surface-muted tabular-nums">${from}–${to} de ${list.length}</span>
        <nav class="flex items-center gap-gutter-xs" aria-label="Paginación">
          <button type="button" class="${btn}" data-p="prev" aria-label="Página anterior" ${this.page <= 1 ? 'disabled' : ''}><i data-lucide="chevron-left" class="w-4 h-4 stroke-[1.75]"></i></button>
          <span class="px-gutter-sm font-mono text-mono-sm text-light-on-surface dark:text-dark-on-surface tabular-nums">${this.page} / ${pages}</span>
          <button type="button" class="${btn}" data-p="next" aria-label="Página siguiente" ${this.page >= pages ? 'disabled' : ''}><i data-lucide="chevron-right" class="w-4 h-4 stroke-[1.75]"></i></button>
        </nav>`;
      this.pager.querySelector('[data-p=prev]').onclick = () => { this.page--; this.draw(); };
      this.pager.querySelector('[data-p=next]').onclick = () => { this.page++; this.draw(); };
      V.ui.icons();
      if (this.o.afterDraw) this.o.afterDraw(slice, list);
    }
  }

  V.DataTable = DataTable;
})(window.Vestra);
