/* Vestra AI — contactos y leads (CRM). */
(function (V) {
  const S = V.services;
  const repo = S._scoped('contacts');

  const STAGES = {
    new: { label: 'Nuevo', tone: 'neutral' },
    qualified: { label: 'Cualificado', tone: 'primary' },
    appointment: { label: 'Cita agendada', tone: 'success' },
    pending: { label: 'Pendiente', tone: 'warning' },
    customer: { label: 'Cliente', tone: 'success' },
    lost: { label: 'Perdido', tone: 'error' },
  };
  const phoneRe = /^\+?[0-9\s]{8,18}$/;

  function validate(d) {
    const errors = {};
    if (!d.name || d.name.trim().length < 2) errors.name = 'Indica el nombre del contacto.';
    // Los clientes que llegan por Messenger / Instagram pueden no tener teléfono
    const social = d.id && (() => { const c = V.services._db().get('contacts', d.id); return !!(c && (c.messenger_id || c.instagram_id)); })();
    if (!(social && !String(d.phone || '').trim()) && !phoneRe.test(String(d.phone || '').trim())) errors.phone ='Teléfono no válido. Usa formato internacional, ej. +34 600 000 000.';
    if (d.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email)) errors.email = 'Email no válido.';
    if (d.value !== undefined && d.value !== '' && Number(d.value) < 0) errors.value = 'El valor no puede ser negativo.';
    return errors;
  }

  V.services.contacts = {
    STAGES,
    async list() { return (await repo.list()).sort((a, b) => new Date(b.created_at) - new Date(a.created_at)); },
    get: (id) => repo.get(id),

    async save(d) {
      const errors = validate(d);
      if (Object.keys(errors).length) { const e = new V.ServiceError('Revisa los campos marcados.', 'validation'); e.fields = errors; throw e; }
      const payload = { name: d.name.trim(), phone: String(d.phone || '').trim() || null, email: (d.email || '').trim(), interest: (d.interest || '').trim(), stage: d.stage || 'new', value: Number(d.value) || 0, notes: d.notes || '' };
      if (d.id) return repo.update(d.id, payload);
      const all = await repo.list();
      if (all.some((c) => c.phone && c.phone.replace(/\s/g, '') === payload.phone.replace(/\s/g, '')))throw new V.ServiceError('Ya existe un contacto con ese teléfono.');
      return repo.create({ ...payload, score: 0, summary: '', source: 'Manual' });
    },

    async remove(id) {
      const convs = S._db().all('conversations').filter((c) => c.contact_id === id);
      if (convs.length) throw new V.ServiceError('El contacto tiene conversaciones asociadas. Cámbialo a "Perdido" en lugar de eliminarlo.');
      await repo.remove(id);
    },

    async conversationFor(id) { return S._db().all('conversations').find((c) => c.contact_id === id && c.organization_id === S._requireOrg()) || null; },

    toCSV(rows) {
      return V.utils.toCSV(rows, [
        { label: 'Nombre', key: 'name' }, { label: 'Teléfono', key: 'phone' }, { label: 'Email', key: 'email' },
        { label: 'Interés', key: 'interest' }, { label: 'Etapa', value: (r) => (STAGES[r.stage] || {}).label },
        { label: 'Valor estimado (EUR)', key: 'value' }, { label: 'Score', key: 'score' }, { label: 'Origen', key: 'source' },
      ]);
    },
  };
})(window.Vestra);
