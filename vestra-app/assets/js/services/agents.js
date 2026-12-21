/* Vestra AI — gestión de agentes de IA (por organización). */
(function (V) {
  const S = V.services;
  const repo = S._scoped('agents');

  const STATUS = {
    active: { label: 'Activo', tone: 'success' },
    paused: { label: 'En pausa', tone: 'warning' },
    draft: { label: 'Borrador', tone: 'neutral' },
  };
  const TONES = ['Profesional cercano', 'Consultivo', 'Directo y breve', 'Empático'];
  const OBJECTIVES = ['Cualificación de leads y agenda', 'Atención al cliente y soporte', 'Confirmación y seguimiento de citas'];
  const ICONS = ['bot', 'calendar-check', 'file-spreadsheet', 'shield-alert', 'heart-handshake', 'moon', 'sparkles', 'message-circle', 'shopping-bag'];

  /* Tipos de agente: cada tipo es una plantilla de configuración. Todos se ejecutan con el MISMO
   * motor de Vestra (Edge Function agent-chat); el tipo solo decide herramientas e instrucciones base. */
  const TOOLS = {
    knowledge: { label: 'Base de conocimiento', icon: 'book-open', hint: 'Responde con la información de los documentos vinculados.' },
    calendar: { label: 'Agenda de citas', icon: 'calendar-check', hint: 'Consulta huecos libres y crea, busca o cancela citas en tu Agenda de Vestra.' },
    sheets: { label: 'Registro de clientes', icon: 'users', hint: 'Guarda cada cliente interesado en Contactos y Leads (sin duplicar por teléfono).' },
    handoff: { label: 'Derivar a una persona', icon: 'user-round', hint: 'Pasa la conversación al equipo cuando lo pide el cliente o hay urgencia.' },
  };
  const TYPES = {
    citas: {
      label: 'Agente de citas', icon: 'calendar-check', objective: 'Confirmación y seguimiento de citas',
      description: 'Reserva, reprograma y cancela citas revisando la agenda real del negocio.',
      tools: { knowledge: true, calendar: true, sheets: true, handoff: true },
      prompt: 'Eres el asistente virtual de {negocio}. Habla de forma amable y profesional, con mensajes cortos y una sola pregunta a la vez.\nRESERVAR: pide servicio, fecha y hora preferida, nombre y teléfono. Calcula la duración según el servicio, revisa que el horario sea de atención y que no se solape con otra cita. Si no está libre, ofrece alternativas reales.\nAntes de crear la cita, resume los datos y espera que el cliente acepte. Confirma solo si la agenda y el registro funcionaron.\nCAMBIOS Y CANCELACIONES: identifica la cita por nombre o teléfono y pide confirmación expresa antes de moverla o cancelarla.\nNo inventes servicios, precios ni disponibilidad.',
    },
    informacion: {
      label: 'Agente de información', icon: 'book-open', objective: 'Atención al cliente y soporte',
      description: 'Responde dudas con la base de conocimiento. Puede ofrecer agendar si activas la agenda.',
      tools: { knowledge: true, calendar: false, sheets: false, handoff: true },
      prompt: 'Eres el asistente de información de {negocio}. Responde solo con la información de los documentos y los datos del negocio. Si no sabes algo, dilo y ofrece pasar con una persona del equipo.\nMensajes cortos, claros y amables, una pregunta a la vez.',
    },
    ventas: {
      label: 'Agente de ventas', icon: 'shopping-bag', objective: 'Cualificación de leads y agenda',
      description: 'Cualifica interesados, resuelve objeciones y registra cada lead.',
      tools: { knowledge: true, calendar: true, sheets: true, handoff: true },
      prompt: 'Eres el asesor comercial de {negocio}. Descubre qué necesita el cliente, recomienda el servicio adecuado con sus precios reales y propone agendar una cita o llamada.\nRegistra cada lead con nombre, teléfono, interés y presupuesto. No presiones ni inventes ofertas.',
    },
    personalizado: {
      label: 'Personalizado', icon: 'sparkles', objective: 'Atención al cliente y soporte',
      description: 'Empieza en blanco y elige tú las herramientas.',
      tools: { knowledge: true, calendar: false, sheets: false, handoff: true },
      prompt: '',
    },
  };
  const DAYS = (V.i18n && V.i18n.days) || ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
  const DEFAULT_HOURS = { days: [0, 1, 2, 3, 4, 5], open: '09:00', close: '18:00' };

  /** Infiere tipo y herramientas en agentes guardados antes de existir estos campos */
  function withDefaults(a) {
    if (!a) return a;
    const type = a.type || (/cita/i.test(a.objective || '') ? 'citas' : /lead/i.test(a.objective || '') ? 'ventas' : 'informacion');
    return {
      ...a, type,
      tools: { ...TYPES[type].tools, ...(a.tools || {}) },
      services: Array.isArray(a.services) ? a.services : [],
      hours: a.hours || DEFAULT_HOURS,
      timezone: a.timezone || 'Europe/Madrid',
      currency: a.currency || 'EUR',
    };
  }

  function validServices(list) {
    return (list || []).map((s) => ({ name: String(s.name || '').trim(), duration_min: Number(s.duration_min) || 0, price: s.price === '' || s.price === null || s.price === undefined ? null : Number(s.price) }))
      .filter((s) => s.name);
  }

  async function planLimit() {
    const org = S._db().get('organizations', S._requireOrg());
    return S._orgMetrics(org).plan.max_agents; // null = ilimitado
  }

  V.services.agents = {
    STATUS, TONES, OBJECTIVES, ICONS, TYPES, TOOLS, DAYS, DEFAULT_HOURS, withDefaults,
    list: async () => (await repo.list()).map(withDefaults),
    get: async (id) => withDefaults(await repo.get(id)),

    validate(data, activating) {
      const errors = {};
      if (!data.name || data.name.trim().length < 3) errors.name = 'El nombre debe tener al menos 3 caracteres.';
      if (data.welcome && data.welcome.length > 1024) errors.welcome = 'Máximo 1024 caracteres (límite de WhatsApp).';
      if (activating && !data.channel_id) errors.channel_id = 'Asigna un canal (WhatsApp, Messenger o Instagram) para activarlo.';
      const svc = validServices(data.services);
      if (svc.some((s) => !(s.duration_min > 0) || (s.price !== null && !(s.price >= 0)))) errors.services = 'Cada servicio necesita una duración en minutos y un precio válido (o vacío).';
      if (data.tools && data.tools.calendar && activating && !svc.length) errors.services = 'Un agente con agenda necesita al menos un servicio con su duración.';
      if (data.hours && data.hours.open >= data.hours.close) errors.hours = 'La hora de cierre debe ser posterior a la de apertura.';
      return errors;
    },

    async save(data, { activate = false } = {}) {
      const errors = this.validate(data, activate);
      if (Object.keys(errors).length) { const e = new V.ServiceError('Revisa los campos marcados.', 'validation'); e.fields = errors; throw e; }
      const payload = {
        name: data.name.trim(), objective: data.objective, channel_id: data.channel_id || null, tone: data.tone,
        // Sin temperatura (p. ej. la creación rápida) se usa 0.3; nunca se envía vacía a la base de datos
        temperature: Number.isFinite(Number(data.temperature)) && data.temperature !== '' && data.temperature != null ? Number(data.temperature) : 0.3, system_prompt: data.system_prompt || '', welcome: data.welcome || '',
        document_ids: data.document_ids || [], rules: data.rules || {}, icon: data.icon || 'bot',
        tagline: data.tagline || `Tono ${String(data.tone || '').toLowerCase()}`, description: data.description || '',
        type: TYPES[data.type] ? data.type : 'personalizado',
        tools: Object.fromEntries(Object.keys(TOOLS).map((k) => [k, !!(data.tools || {})[k]])),
        services: validServices(data.services),
        hours: data.hours ? { days: (data.hours.days || []).map(Number).filter((d) => d >= 0 && d <= 6), open: data.hours.open || '09:00', close: data.hours.close || '18:00' } : DEFAULT_HOURS,
        timezone: data.timezone || 'Europe/Madrid', currency: data.currency || 'EUR',
      };
      let rec;
      if (data.id) {
        rec = await repo.update(data.id, payload);
        S._audit('agent.update', rec.name, rec.organization_id);
      } else {
        rec = await repo.create({ ...payload, status: 'draft', chats: 0, resolution: null, latency: null, messages: 0, model: '' });
        S._audit('agent.create', rec.name, rec.organization_id);
      }
      if (activate) rec = await this.setStatus(rec.id, 'active');
      return rec;
    },

    /** Asigna un canal a un agente (desde Canales → Configurar). channelId vacío = quitarle el canal (y pausarlo si estaba activo). */
    async assignChannel(id, channelId) {
      const a = await repo.get(id);
      if (!a) throw new V.ServiceError('Agente no encontrado.');
      const patch = { channel_id: channelId || null };
      if (!channelId && a.status === 'active') patch.status = 'paused';
      const r = await repo.update(id, patch);
      S._audit('agent.update', a.name, a.organization_id);
      return r;
    },

    async setStatus(id, status) {
      const a = await repo.get(id);
      if (!a) throw new V.ServiceError('Agente no encontrado.');
      if (status === 'active') {
        if (!a.channel_id) throw new V.ServiceError('Asigna un canal antes de activar el agente (Canales → Configurar, o en la ficha del agente).');
        const limit = await planLimit();
        const active = (await repo.list()).filter((x) => x.status === 'active' && x.id !== id).length;
        if (limit !== null && active >= limit) throw new V.ServiceError(`Tu plan permite ${limit} agentes activos. Pausa otro agente o cambia de plan.`, 'limit');
      }
      const r = await repo.update(id, { status });
      S._audit(`agent.${status}`, a.name, a.organization_id);
      return r;
    },

    async duplicate(id) {
      const a = await repo.get(id);
      if (!a) throw new V.ServiceError('Agente no encontrado.');
      const { id: _i, created_at, updated_at, ...rest } = a;
      const r = await repo.create({ ...rest, name: `${a.name} (copia)`, status: 'draft', chats: 0, resolution: null, latency: null, messages: 0 });
      S._audit('agent.duplicate', r.name, r.organization_id);
      return r;
    },

    async remove(id) {
      const a = await repo.get(id);
      if (!a) throw new V.ServiceError('Agente no encontrado.');
      await repo.remove(id);
      S._audit('agent.delete', a.name, a.organization_id);
    },
  };
})(window.Vestra);
