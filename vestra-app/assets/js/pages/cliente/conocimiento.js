/* Panel del cliente — Base de conocimiento.
 * Solo se registran los metadatos de los archivos (pendiente). La subida a Storage y la
 * indexación vectorial se conectarán en el backend: el estado queda "Pendiente de indexación". */
Vestra.page(async () => {
  const V = Vestra; const U = V.utils; const UI = V.ui; const $ = U.$; const C = UI.C; const esc = U.esc; const f = U.fmt;
  const K = V.services.knowledge;
  const canWrite = V.layout.guardWrite('conocimiento', $('#upload-btn'));
  let agents = [];

  // Selector de archivos oculto
  const picker = document.createElement('input');
  picker.type = 'file'; picker.multiple = true; picker.hidden = true;
  picker.accept = K.TYPES.map((t) => `.${t}`).join(',');
  document.body.appendChild(picker);

  const iconFor = { pdf: 'file-text', docx: 'file-type', txt: 'file', md: 'file-code', csv: 'file-spreadsheet' };
  const table = new V.DataTable({
    tbody: '#docs-tbody', search: '#doc-search', searchFields: ['name', (r) => r.agentNames],
    empty: { icon: 'book-open', title: 'Tu base de conocimiento está vacía', text: 'Sube tarifas, protocolos o FAQs para que tus agentes respondan con información verificada.' },
    render: (d) => `<tr data-id="${esc(d.id)}" class="${C.tr}">
      <td class="py-gutter-base px-gutter-base"><span class="flex items-center gap-gutter-sm"><i data-lucide="${iconFor[d.type] || 'file'}" class="w-4 h-4 stroke-[1.75] ${C.muted} shrink-0"></i><span class="font-body text-body-md ${C.text}">${esc(d.name)}</span></span>
        <span class="block ${C.mono} mt-0.5">${esc(d.uploaded_by || '—')} · ${esc(f.date(d.created_at))}</span></td>
      <td class="py-gutter-base px-gutter-base font-body text-body-sm ${C.muted}">${esc(d.agentNames || 'Sin vincular')}</td>
      <td class="py-gutter-base px-gutter-base">${UI.statusBadge(K.STATUS, d.status)}</td>
      <td class="py-gutter-base px-gutter-base text-right font-mono text-mono-sm ${C.muted} tabular-nums">${esc(f.bytes(d.size))}</td>
      <td class="py-gutter-base px-gutter-base text-right"><button type="button" data-menu aria-label="Acciones de ${esc(d.name)}" class="${C.btnIcon} ml-auto"><i data-lucide="more-horizontal" class="w-4 h-4 stroke-[1.75]"></i></button></td>
    </tr>`,
  });

  async function load() {
    const [docs, ag] = await Promise.all([K.list(), V.services.agents.list()]);
    agents = ag;
    const rows = docs.map((d) => ({ ...d, agentNames: agents.filter((a) => (a.document_ids || []).includes(d.id)).map((a) => a.name).join(', ') }));
    $('#docs-count').textContent = rows.length;
    table.setRows(rows);
  }

  async function upload(files) {
    if (!canWrite) { UI.toast('Tu rol no permite subir documentos.', 'error'); return; }
    if (!files || !files.length) return;
    try {
      const { added, rejected } = await K.addFiles(files);
      if (added.length) UI.toast(`${added.length} ${added.length === 1 ? 'documento registrado' : 'documentos registrados'}. Quedan pendientes de indexación hasta conectar el proveedor de IA.`, 'success', { title: 'Documentos añadidos' });
      if (rejected.length) UI.toast(rejected.map((r) => `${r.name}: ${r.reason}`).join(' · '), 'error', { title: 'Archivos rechazados', timeout: 7000 });
      await load();
    } catch (e) { UI.error(e); }
  }

  picker.addEventListener('change', () => { upload(picker.files); picker.value = ''; });
  $('#upload-btn').addEventListener('click', () => picker.click());
  const dz = $('#dropzone');
  dz.addEventListener('click', () => { if (canWrite) picker.click(); });
  dz.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && canWrite) { e.preventDefault(); picker.click(); } });
  const hl = (on) => { ['border-light-primary', 'dark:border-dark-primary', 'bg-light-primary-container/30'].forEach((c) => dz.classList.toggle(c, on)); };
  ['dragenter', 'dragover'].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); hl(true); }));
  ['dragleave', 'dragend'].forEach((ev) => dz.addEventListener(ev, () => hl(false)));
  dz.addEventListener('drop', (e) => { e.preventDefault(); hl(false); upload(e.dataTransfer.files); });
  // Evita que soltar un archivo fuera de la zona lo abra en el navegador
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => { if (!dz.contains(e.target)) e.preventDefault(); });

  $('#docs-tbody').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-menu]'); if (!btn) return;
    const d = table.rows.find((r) => r.id === btn.closest('tr').dataset.id);
    V.layout.menu(btn, [
      { label: 'Vincular a agentes', icon: 'link', disabled: !canWrite, onClick: () => linkAgents(d) },
      { label: 'Reindexar', icon: 'refresh-cw', disabled: !canWrite, onClick: () => UI.requiresIntegration('ai', 'Indexar documentos') },
      { label: 'Eliminar', icon: 'trash-2', danger: true, disabled: !canWrite, onClick: async () => {
        if (await UI.confirm({ title: `Eliminar "${d.name}"`, message: d.agentNames ? `Se desvinculará de: ${d.agentNames}. Esta acción no se puede deshacer.` : 'Esta acción no se puede deshacer.', confirmLabel: 'Eliminar', danger: true })) {
          try { await K.remove(d.id); UI.toast('Documento eliminado.'); await load(); } catch (err) { UI.error(err); }
        } } },
    ]);
  });

  async function linkAgents(d) {
    if (!agents.length) { UI.toast('Primero crea un agente.', 'warning'); return; }
    const r = await UI.modal({
      title: 'Vincular documento', description: d.name, submitLabel: 'Guardar',
      fields: agents.map((a) => ({ name: a.id, label: a.name, type: 'checkbox', value: (a.document_ids || []).includes(d.id), hint: V.services.agents.STATUS[a.status].label })),
      onSubmit: async (v) => {
        for (const a of agents) {
          const has = (a.document_ids || []).includes(d.id);
          if (v[a.id] !== has) await V.services.agents.save({ ...a, document_ids: v[a.id] ? [...(a.document_ids || []), d.id] : a.document_ids.filter((x) => x !== d.id) });
        }
      },
    });
    if (r) { UI.toast('Vínculos actualizados.'); await load(); }
  }

  await load();
});
