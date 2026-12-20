/* Vestra AI — canales (líneas de WhatsApp Business).
 * Registrar un número aquí NO lo conecta con Meta: queda "pending". La conexión real la hace el servidor
 * (función agent-chat, acción wa_connect) tras comprobar el token con Meta; la base de datos impide
 * que el navegador marque una línea como conectada o cambie su phone_number_id.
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

    /** Conecta la línea con Meta. Los datos van al servidor, que los comprueba con Meta y guarda el token
     *  donde el navegador no puede leerlo. Aquí no se marca nada como conectado. */
    async connect(id, { phone_number_id, waba_id, access_token, pin }) {
      const clean = (v) => String(v || '').replace(/\D/g, '');
      if (clean(phone_number_id).length < 8) throw new V.ServiceError('Pega el identificador del número de teléfono (Phone number ID).');
      if (clean(waba_id).length < 8) throw new V.ServiceError('Pega el identificador de la cuenta de WhatsApp Business (WhatsApp Business Account ID).');
      if (String(access_token || '').trim().length < 50) throw new V.ServiceError('Pega el token de acceso completo.');
      if (pin && clean(pin).length !== 6) throw new V.ServiceError('El PIN tiene 6 dígitos.');
      return S._db().invoke('agent-chat', { action: 'wa_connect', channel_id: id, phone_number_id: clean(phone_number_id), waba_id: clean(waba_id), access_token: String(access_token).trim(), pin: clean(pin) || undefined });
    },

    async setPaused(id, paused) {
      const c = await repo.get(id);
      if (!c) throw new V.ServiceError('Línea no encontrada.');
      // Al reactivar: vuelve a "conectada" si el servidor ya la verificó con Meta; si no, queda pendiente
      const r = await repo.update(id, { status: paused ? 'paused' : (c.phone_number_id ? 'connected' : 'pending') });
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
