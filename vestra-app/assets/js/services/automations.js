/* Vestra AI — automatizaciones.
 * Aquí solo se guarda la configuración (nombre, disparador, URL del webhook y si está habilitada).
 * El envío lo hará el servidor (webhook firmado); las ejecuciones las reportará el backend.
 */
(function (V) {
  const S = V.services;
  const repo = S._scoped('automations');

  const TRIGGERS = [
    'Confirmación de reserva por IA', 'Etiqueta de triaje prioridad alta', 'Evento programado en agenda',
    'Lead cualificado por IA', 'Conversación derivada a humano', 'Conversación resuelta',
  ];

  function validate(d) {
    const errors = {};
    if (!d.name || d.name.trim().length < 3) errors.name = 'El nombre debe tener al menos 3 caracteres.';
    if (!d.trigger) errors.trigger = 'Elige un disparador.';
    if (d.webhook_url && !/^https:\/\/[^\s]+$/.test(d.webhook_url.trim())) errors.webhook_url = 'La URL debe empezar por https://';
    return errors;
  }

  V.services.automations = {
    TRIGGERS,
    async list() { return (await repo.list()).sort((a, b) => a.name.localeCompare(b.name)); },
    get: (id) => repo.get(id),

    status(a) {
      if (!a.enabled) return { label: 'Deshabilitada', tone: 'neutral' };
      if (V.integrations.status('webhooks') !== 'connected') return { label: 'Habilitada · sin conectar', tone: 'warning' };
      return { label: 'Activa', tone: 'success' };
    },

    async save(d) {
      const errors = validate(d);
      if (Object.keys(errors).length) { const e = new V.ServiceError('Revisa los campos marcados.', 'validation'); e.fields = errors; throw e; }
      const payload = { name: d.name.trim(), trigger: d.trigger, webhook_url: (d.webhook_url || '').trim(), enabled: !!d.enabled };
      const rec = d.id ? await repo.update(d.id, payload) : await repo.create(payload);
      S._audit(d.id ? 'automation.update' : 'automation.create', rec.name, rec.organization_id);
      return rec;
    },

    async toggle(id) { const a = await repo.get(id); return repo.update(id, { enabled: !a.enabled }); },

    async remove(id) {
      const a = await repo.get(id);
      await repo.remove(id);
      S._audit('automation.delete', a.name, a.organization_id);
    },
  };
})(window.Vestra);
