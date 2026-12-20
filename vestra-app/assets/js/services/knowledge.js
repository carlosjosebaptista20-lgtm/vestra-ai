/* Vestra AI — base de conocimiento.
 * Solo se registran los metadatos del archivo. La subida real (Supabase Storage) y la
 * indexación (embeddings / vector store) quedan pendientes: el estado es "Pendiente de indexación".
 */
(function (V) {
  const S = V.services;
  const repo = S._scoped('documents');
  const MAX = 25 * 1024 * 1024;
  const TYPES = ['pdf', 'docx', 'txt', 'md', 'csv'];

  const STATUS = {
    pending: { label: 'Pendiente de indexación', tone: 'warning' },
    indexed: { label: 'Indexado', tone: 'success' },
    error: { label: 'Error', tone: 'error' },
  };

  V.services.knowledge = {
    STATUS, TYPES, MAX,
    async list() { return (await repo.list()).sort((a, b) => new Date(b.created_at) - new Date(a.created_at)); },

    async linkedAgents(docId) {
      const org = S._requireOrg();
      return S._db().all('agents').filter((a) => a.organization_id === org && (a.document_ids || []).includes(docId));
    },

    /** Registra archivos. Devuelve { added, rejected: [{name, reason}] } */
    async addFiles(files) {
      const added = []; const rejected = [];
      for (const f of Array.from(files || [])) {
        const ext = (f.name.split('.').pop() || '').toLowerCase();
        if (!TYPES.includes(ext)) { rejected.push({ name: f.name, reason: 'Formato no admitido' }); continue; }
        if (f.size > MAX) { rejected.push({ name: f.name, reason: 'Supera 25 MB' }); continue; }
        const rec = await repo.create({ name: f.name, size: f.size, type: ext, status: 'pending', uploaded_by: S._actor() });
        S._audit('document.upload', f.name, rec.organization_id);
        added.push(rec);
      }
      return { added, rejected };
    },

    async remove(id) {
      const d = await repo.list().then((l) => l.find((x) => x.id === id));
      if (!d) throw new V.ServiceError('Documento no encontrado.');
      // Desvincula el documento de los agentes que lo usaban
      for (const a of await this.linkedAgents(id)) S._db().update('agents', a.id, { document_ids: a.document_ids.filter((x) => x !== id) });
      await repo.remove(id);
      S._audit('document.delete', d.name, d.organization_id);
    },
  };
})(window.Vestra);
