/* Vestra AI — canales (líneas de WhatsApp Business).
 * Registrar un número aquí NO lo conecta con Meta. La conexión real (Embedded Signup,
 * phone_number_id, token de sistema) se hará en el backend. Por eso el estado inicial es "pending".
 */
(function (V) {
  const S = V.services;
  const repo = S._scoped('channels');

  const STATUS = {
    pending: { label: 'Pendiente de conexión', tone: 'warning' },
    connected: { label: 'Conectada', tone: 'success' },
    paused: { label: 'En pausa', tone: 'neutral' },
    error: { label: 'Error de conexión', tone: 'error' },
  };
  const phoneRe = /^\+[1-9][0-9\s]{7,17}$/;

  V.services.channels = {
    STATUS,
    list: () => repo.list(),
    get: (id) => repo.get(id),

    async agentsFor(channelId) {
      const org = S._requireOrg();
      return S._db().all('agents').filter((a) => a.organization_id === org && a.channel_id === channelId);
    },

    async register({ number, label }) {
      number = String(number || '').trim();
      if (!phoneRe.test(number)) throw new V.ServiceError('Usa formato internacional con prefijo, ej. +34 612 345 678.');
      if (!label || label.trim().length < 3) throw new V.ServiceError('Describe el uso de la línea.');
      const list = await repo.list();
      if (list.some((c) => c.number.replace(/\s/g, '') === number.replace(/\s/g, ''))) throw new V.ServiceError('Ese número ya está registrado.');
      const org = S._db().get('organizations', S._requireOrg());
      const max = S._orgMetrics(org).plan.max_lines;
      if (list.length >= max) throw new V.ServiceError(`Tu plan permite ${max} líneas. Cambia de plan para añadir más.`, 'limit');
      const rec = await repo.create({ number, label: label.trim(), status: 'pending', provider: 'WhatsApp Cloud API' });
      S._audit('channel.register', number, rec.organization_id);
      return rec;
    },

    async update(id, { label }) {
      if (!label || label.trim().length < 3) throw new V.ServiceError('Describe el uso de la línea.');
      return repo.update(id, { label: label.trim() });
    },

    async setPaused(id, paused) {
      const c = await repo.get(id);
      if (!c) throw new V.ServiceError('Línea no encontrada.');
      // Al reactivar vuelve a "pendiente" hasta que el backend confirme la conexión real
      const r = await repo.update(id, { status: paused ? 'paused' : 'pending' });
      S._audit(paused ? 'channel.pause' : 'channel.resume', c.number, c.organization_id);
      return r;
    },

    async remove(id) {
      const c = await repo.get(id);
      if (!c) throw new V.ServiceError('Línea no encontrada.');
      for (const a of await this.agentsFor(id)) S._db().update('agents', a.id, { channel_id: null, status: a.status === 'active' ? 'paused' : a.status });
      await repo.remove(id);
      S._audit('channel.delete', c.number, c.organization_id);
    },
  };
})(window.Vestra);
