/* Vestra AI — conversaciones (bandeja de WhatsApp, Messenger e Instagram).
 * Los mensajes del operador quedan "En cola" mientras la línea no esté conectada con Meta:
 * no se simula que se hayan entregado.
 */
(function (V) {
  const S = V.services;
  const repo = S._scoped('conversations');

  const STATUS = {
    ai: { label: 'IA activa', tone: 'primary' },
    handoff: { label: 'Derivada', tone: 'warning' },
    human: { label: 'Operador', tone: 'info' },
    resolved: { label: 'Resuelta IA', tone: 'success' },
  };

  async function enrich(list) {
    const contacts = S._db().all('contacts');
    const agents = S._db().all('agents');
    const named = (x) => (x ? { ...x, name: x.name || x.phone || (x.instagram_username ? `@${x.instagram_username}` : 'Cliente sin nombre') } : null);
    return list.map((c) => ({
      ...c,
      contact: named(contacts.find((x) => x.id === c.contact_id)) || { name: 'Contacto desconocido', phone: '' },
      agent: agents.find((x) => x.id === c.agent_id) || { name: 'Sin agente' },
      last: c.messages[c.messages.length - 1] || null,
    }));
  }

  V.services.conversations = {
    STATUS,
    async list() { return (await enrich(await repo.list())).sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at)); },
    async get(id) { const c = await repo.get(id); return c ? (await enrich([c]))[0] : null; },

    async sendOperatorMessage(id, text) {
      text = String(text || '').trim();
      if (!text) throw new V.ServiceError('Escribe un mensaje.');
      if (text.length > 4096) throw new V.ServiceError('El mensaje supera el máximo de 4096 caracteres de WhatsApp.');
      const c = await repo.get(id);
      if (!c) throw new V.ServiceError('Conversación no encontrada.');
      // Se guarda "En cola"; solo el servidor lo marca como enviado cuando Meta lo acepta
      const m = { id: V.utils.uid('msg'), from: 'operator', author: S._actor(), text, at: new Date().toISOString(), delivery: 'queued' };
      const r = await repo.update(id, { messages: [...c.messages, m], status: 'human', updated_at: m.at, unread: false });
      const ch = c.channel_id ? S._db().get('channels', c.channel_id) : null;
      if (ch && ch.status === 'connected') {
        const db = S._db();
        if (db.flush) await db.flush(); // el mensaje tiene que estar guardado antes de enviarlo
        const res = await db.invoke('agent-chat', { action: 'wa_send', conversation_id: id });
        if (res && res.failed) throw new V.ServiceError(`Guardado, pero WhatsApp no lo envió: ${res.error || 'error de Meta'}`);
      }
      return r;
    },

    async setStatus(id, status) {
      const c = await repo.get(id);
      if (!c) throw new V.ServiceError('Conversación no encontrada.');
      const notes = { human: 'Un operador tomó el control de la conversación.', ai: 'La conversación se devolvió al agente de IA.', resolved: 'Conversación marcada como resuelta.' };
      const messages = notes[status] ? [...c.messages, { id: V.utils.uid('msg'), from: 'system', text: notes[status], at: new Date().toISOString() }] : c.messages;
      return repo.update(id, { status, messages, updated_at: new Date().toISOString() });
    },

    async markRead(id) { const c = await repo.get(id); if (c && c.unread) await repo.update(id, { unread: false, updated_at: c.updated_at }); },
  };
})(window.Vestra);
