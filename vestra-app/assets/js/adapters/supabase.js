/* Vestra AI — adaptador Supabase.
 * Única fuente de datos de la app. Interfaz que usan los servicios:
 *   all(table) · get(table, id) · insert(table, row) · update(table, id, patch) · remove(table, id)
 *   getObject(key) · setObject(key, value)
 * Cómo funciona:
 *   - boot() comprueba la sesión de Supabase Auth, arma la sesión de la UI a partir de la BASE DE DATOS
 *     (platform_admins / organization_members), y carga en memoria SOLO las filas que RLS deja ver a ese usuario.
 *   - Las lecturas son síncronas sobre esa copia; las escrituras se aplican en la copia y se envían a Supabase.
 *     Si Supabase las rechaza (RLS, validación), se avisa y se recarga la página con los datos reales.
 *   - El organization_id que viaja en las escrituras NO es una prueba de pertenencia: las políticas RLS
 *     lo comprueban contra auth.uid() en PostgreSQL.
 *   - Lo que requiere privilegios (invitar usuarios, generar claves API, conectar WhatsApp, cobros)
 *     se rechaza aquí con un mensaje claro: debe hacerse en Edge Functions con service_role, nunca en el navegador.
 */
(function (V) {
  let client = null;
  let cache = null;
  let booting = null;
  const pending = new Set();
  const knownMsgIds = new Set();

  function sb() {
    if (client) return client;
    const cfg = V.config.supabase;
    if (!window.supabase || !cfg.url || !cfg.anonKey) throw new Error('Supabase no está configurado (falta la librería o la URL/clave pública).');
    // keepalive: las escrituras terminan aunque la página navegue justo después de guardar
    const keepaliveFetch = (url, opts = {}) => {
      const method = (opts.method || 'GET').toUpperCase();
      const small = !opts.body || (typeof opts.body === 'string' && opts.body.length < 60000);
      return fetch(url, method !== 'GET' && small ? { ...opts, keepalive: true } : opts);
    };
    client = window.supabase.createClient(cfg.url, cfg.anonKey, {
      auth: { persistSession: true, autoRefreshToken: true, storageKey: 'vestra:auth', detectSessionInUrl: true },
      global: { fetch: keepaliveFetch },
    });
    return client;
  }

  const clone = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = (Math.random() * 16) | 0; return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16); }));

  /* ---------------- Mapeo tabla de la UI ↔ tabla de PostgreSQL ---------------- */
  // cols: columnas que se envían a la base de datos (todo lo demás son métricas o datos derivados de la UI)
  // rename: { campoUI: columnaBD }   serial: id generado por la BD (bigserial)
  const SPEC = {
    plans: { cols: ['id', 'name', 'description', 'price', 'price_yearly', 'overage_price', 'trial_days', 'max_agents', 'max_messages', 'max_lines', 'storage_mb', 'extra', 'features', 'highlighted', 'active', 'channel_types'], clientId: true },
    organizations: { cols: ['id', 'name', 'domain', 'sector', 'plan_id', 'status', 'message_limit', 'addon_mrr', 'price_override', 'tax_id', 'timezone', 'language', 'contact_name', 'contact_email', 'renews_at', 'trial_ends_at', 'notify'],
      read: (r) => ({ payment_method: null, ...r }) },
    channels: { cols: ['id', 'organization_id', 'type', 'number', 'label', 'status', 'waba_id', 'phone_number_id', 'page_id', 'ig_account_id'],
      read: (r) => ({ ...r, type: r.type || 'whatsapp', provider: { messenger: 'Messenger (Meta)', instagram: 'Instagram (Meta)' }[r.type] || 'WhatsApp Cloud API' }) },
    agents: { cols: ['id', 'organization_id', 'name', 'type', 'objective', 'channel_id', 'tone', 'temperature', 'system_prompt', 'welcome', 'rules', 'tools', 'services', 'hours', 'timezone', 'currency', 'icon', 'description', 'status', 'tagline', 'model', 'updated_at'],
      read: (r) => ({ chats: 0, resolution: null, latency: null, messages: 0, document_ids: [], ...r }) },
    documents: { cols: ['id', 'organization_id', 'name', 'size', 'type', 'storage_path', 'status', 'uploaded_by_name'], rename: { uploaded_by: 'uploaded_by_name' } },
    contacts: { cols: ['id', 'organization_id', 'name', 'phone', 'email', 'interest', 'stage', 'value', 'score', 'summary', 'source', 'notes'] },
    appointments: { cols: ['id', 'organization_id', 'agent_id', 'contact_id', 'service', 'price', 'starts_at', 'ends_at', 'status', 'notes', 'updated_at'] },
    automations: { cols: ['id', 'organization_id', 'name', 'trigger', 'webhook_url', 'enabled'] },
    payments: { cols: ['id', 'organization_id', 'number', 'concept', 'amount', 'status', 'provider_invoice_id', 'issued_at', 'method'] },
    subscription_events: { cols: ['organization_id', 'type', 'label', 'impact'], serial: true },
    tickets: { cols: ['id', 'organization_id', 'number', 'subject', 'priority', 'status', 'assignee_name', 'sla_due_at', 'messages'], rename: { assignee: 'assignee_name' } },
    audit_logs: { cols: [], serial: true, rename: { actor: 'actor_name' } },
    notifications: { cols: ['scope', 'organization_id', 'tone', 'title', 'body', 'href', 'read'], serial: true },
    api_keys: { cols: ['id', 'organization_id', 'label', 'prefix', 'last_used_at'] },
    conversations: { cols: ['id', 'organization_id', 'contact_id', 'agent_id', 'channel_id', 'status', 'intent', 'unread', 'updated_at'] },
  };

  function toRow(table, obj) {
    const spec = SPEC[table]; const ren = spec.rename || {}; const row = {};
    Object.keys(obj).forEach((k) => { const col = ren[k] || k; if (spec.cols.includes(col)) row[col] = obj[k]; });
    if (table === 'conversations' && 'unread' in row) row.unread = row.unread ? 1 : 0;
    return row;
  }
  function fromRow(table, row) {
    const spec = SPEC[table] || {}; const ren = spec.rename || {}; const out = { ...row };
    Object.entries(ren).forEach(([ui, col]) => { if (col in out) { out[ui] = out[col]; delete out[col]; } });
    ['price', 'price_yearly', 'overage_price', 'addon_mrr', 'price_override', 'amount', 'impact', 'value', 'temperature'].forEach((k) => { if (out[k] != null && typeof out[k] === 'string') out[k] = Number(out[k]); });
    return spec.read ? spec.read(out) : out;
  }

  const SENDER_TO_UI = (m) => ({ id: `m_${m.id}`, from: m.sender, text: m.text, at: m.created_at, author: m.author_name || undefined, delivery: m.delivery, latency: m.latency_ms != null ? m.latency_ms / 1000 : undefined });

  const SETTINGS_DEFAULTS = {
    platform_name: 'Vestra AI', support_email: '', currency: 'EUR', timezone: 'Europe/Madrid', language: 'es',
    default_plan_id: 'pro', trial_days: 3, maintenance_mode: false, allow_signups: true, ai_default_model: '', ai_fallback_model: '',
  };

  /* ---------------- Carga inicial (filtrada por RLS) ---------------- */
  async function q(promise) { const { data, error } = await promise; if (error) throw error; return data || []; }
  // Los 5000 mensajes MÁS RECIENTES (en orden cronológico): con más historial, lo nuevo nunca se queda fuera
  const recentMessages = (c) => q(c.from('messages').select('*').order('created_at', { ascending: false }).limit(5000)).then((r) => r.reverse());
  const monthStart = () => { const d = new Date(); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)).toISOString(); };

  /** Métricas reales por agente a partir de sus conversaciones y mensajes */
  function agentStats(agentId, conversations, msgsByConv, since) {
    const convs = conversations.filter((cv) => cv.agent_id === agentId);
    let messages = 0; const lat = [];
    convs.forEach((cv) => (msgsByConv[cv.id] || []).forEach((m) => {
      if ((m.from === 'contact' || m.from === 'ai') && m.at >= since) messages += 1;
      if (m.from === 'ai' && m.latency) lat.push(m.latency);
    }));
    const closedByAI = convs.filter((cv) => cv.status === 'ai' || cv.status === 'resolved').length;
    return {
      chats: convs.length, messages,
      resolution: convs.length ? (closedByAI / convs.length) * 100 : null,
      latency: lat.length ? lat.reduce((a, b) => a + b, 0) / lat.length : null,
    };
  }

  async function loadAll(session) {
    const c = sb();
    const isAdmin = session.role === 'platform_admin';
    const [plans, organizations, channels, agents, agentDocs, documents, contacts, conversations, messages, automations,
      payments, events, tickets, audit, notifications, apiKeys, members, profiles, admins, settingsRows, integrations, appointments, outbox, usage] = await Promise.all([
      q(c.from('plans').select('*').order('price')),
      q(c.from('organizations').select('*').order('created_at')),
      q(c.from('channels').select('*')),
      q(c.from('agents').select('*').order('created_at')),
      q(c.from('agent_documents').select('*')),
      q(c.from('documents').select('*').order('created_at', { ascending: false })),
      q(c.from('contacts').select('*').order('created_at', { ascending: false })),
      q(c.from('conversations').select('*')),
      recentMessages(c),
      q(c.from('automations').select('*')),
      q(c.from('payments').select('*')),
      q(c.from('subscription_events').select('*').order('created_at', { ascending: false }).limit(500)),
      q(c.from('tickets').select('*')),
      isAdmin ? q(c.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(500)) : Promise.resolve([]),
      q(c.from('notifications').select('*').order('created_at', { ascending: false }).limit(200)),
      q(c.from('api_keys').select('id, organization_id, label, prefix, last_used_at, created_at')),
      q(c.from('organization_members').select('*')),
      q(c.from('profiles').select('*')),
      isAdmin ? q(c.from('platform_admins').select('*')) : Promise.resolve([]),
      q(c.from('platform_settings').select('data').eq('id', 1)),
      q(c.from('org_integrations').select('organization_id, provider, status, settings')),
      // Agenda: desde hace 60 días en adelante (el histórico completo se consultará bajo demanda)
      q(c.from('appointments').select('*').gte('starts_at', new Date(Date.now() - 60 * 86400000).toISOString()).order('starts_at').limit(5000)),
      // Avisos y recordatorios (solo lectura: los escriben los disparadores de la base de datos)
      q(c.from('message_outbox').select('id, organization_id, appointment_id, contact_id, kind, recipient, send_at, status, error, sent_at').order('send_at', { ascending: false }).limit(1000)),
      // Uso real del mes (entrantes + respuestas IA) por empresa; es lo que cuenta para el límite del plan
      q(c.rpc('message_usage', { p_since: monthStart() })).catch(() => []),
    ]);
    const usageByOrg = Object.fromEntries(usage.map((u) => [u.organization_id, u]));
    const prof = Object.fromEntries(profiles.map((p) => [p.id, p]));
    const msgsByConv = {};
    knownMsgIds.clear();
    messages.forEach((m) => { knownMsgIds.add(`m_${m.id}`); (msgsByConv[m.conversation_id] = msgsByConv[m.conversation_id] || []).push(SENDER_TO_UI(m)); });

    cache = {
      plans: plans.map((r) => fromRow('plans', r)),
      organizations: organizations.map((r) => {
        const mine = integrations.filter((i) => i.organization_id === r.id);
        const u = usageByOrg[r.id];
        return { ...fromRow('organizations', r), month_messages: u ? Number(u.messages) : 0, month_ai_messages: u ? Number(u.ai_messages) : 0, integrations: Object.fromEntries(mine.map((i) => [i.provider, i.status])), integration_settings: Object.fromEntries(mine.map((i) => [i.provider, i.settings || {}])) };
      }),
      channels: channels.map((r) => fromRow('channels', r)),
      agents: agents.map((r) => ({ ...fromRow('agents', r), ...agentStats(r.id, conversations, msgsByConv, monthStart()), document_ids: agentDocs.filter((d) => d.agent_id === r.id).map((d) => d.document_id) })),
      documents: documents.map((r) => fromRow('documents', r)),
      contacts: contacts.map((r) => fromRow('contacts', r)),
      appointments: appointments.map((r) => fromRow('appointments', r)),
      message_outbox: outbox,
      conversations: conversations.map((r) => ({ ...r, unread: r.unread > 0, messages: msgsByConv[r.id] || [] })),
      automations: automations.map((r) => fromRow('automations', r)),
      payments: payments.map((r) => fromRow('payments', r)),
      subscription_events: events.map((r) => fromRow('subscription_events', r)),
      tickets: tickets.map((r) => fromRow('tickets', r)),
      audit_logs: audit.map((r) => fromRow('audit_logs', r)),
      notifications: notifications.map((r) => fromRow('notifications', r)),
      api_keys: apiKeys.map((r) => ({ ...r, last4: '····', created_by: '' })),
      users: members.map((m) => {
        const p = prof[m.user_id] || {};
        return { id: m.user_id, organization_id: m.organization_id, role: m.role, status: m.status, name: p.full_name || p.email || 'Usuario', email: p.email || '', title: p.title || '', last_seen_at: p.last_seen_at || null, created_at: m.created_at };
      }),
      admin_team: admins.map((a) => {
        const p = prof[a.user_id] || {};
        const titles = { owner: 'Propietario', operations: 'Operaciones', support: 'Soporte', finance: 'Finanzas' };
        // Sin última conexión = aún no ha entrado nunca (invitación pendiente)
        return { id: a.user_id, role: a.role, title: p.title || titles[a.role] || '', name: p.full_name || p.email || 'Admin', email: p.email || '', status: p.last_seen_at ? 'active' : 'invited', last_seen_at: p.last_seen_at || null };
      }),
      settings: { ...SETTINGS_DEFAULTS, ...((settingsRows[0] && settingsRows[0].data) || {}),
        // Estado de integraciones a partir de hechos que escribe el servidor (nunca de un interruptor del navegador):
        //  · Meta: hay canales que el servidor verificó y marcó como conectados (guard_channel_connection)
        //  · IA: el servidor generó respuestas de IA este mes (mensajes con remitente 'ai')
        integrations: {
          supabase: 'connected',
          whatsapp: channels.some((ch) => ch.status === 'connected') ? 'connected' : 'not_connected',
          webhooks: 'not_connected', payments: 'not_connected',
          ai: usage.some((u) => Number(u.ai_messages) > 0) ? 'connected' : 'not_connected',
        } },
    };
  }

  /* ---------------- Escrituras ---------------- */
  function fail(err, what) {
    console.error(`[supabase] ${what}`, err);
    const msg = (err && (err.message || err.error_description)) || 'Error desconocido';
    const friendly = /row-level security|permission denied/i.test(msg) ? 'No tienes permiso para esta acción (la base de datos la rechazó).' : msg;
    if (V.ui && V.ui.toast) V.ui.toast(`No se guardó: ${friendly}`, 'error', { timeout: 7000 });
    // Volver a los datos reales para no mostrar un cambio que no existe
    setTimeout(() => { if (!pending.size) location.reload(); }, 2500);
  }
  // Las escrituras van en cola, en orden: una fila hija nunca llega antes que su empresa/conversación.
  let chain = Promise.resolve();
  function track(work, what) {
    const p = chain.then(() => work()).then((res) => { if (res && res.error) throw res.error; return res; }).catch((e) => fail(e, what)).finally(() => pending.delete(p));
    chain = p;
    pending.add(p);
    return p;
  }
  function serverOnly(msg) { throw new V.ServiceError(msg, 'server_only'); }

  function writeInsert(table, rec) {
    const c = sb();
    switch (table) {
      case 'conversations': {
        const { messages = [], ...rest } = rec;
        return track(async () => {
          const r = await c.from('conversations').insert(toRow('conversations', rest)); if (r.error) throw r.error;
          await insertMessages(rec, messages);
        }, 'conversations.insert');
      }
      case 'agents': {
        const docs = rec.document_ids || [];
        return track(async () => {
          const r = await c.from('agents').insert(toRow('agents', rec)); if (r.error) throw r.error;
          if (docs.length) { const d = await c.from('agent_documents').insert(docs.map((document_id) => ({ agent_id: rec.id, document_id, organization_id: rec.organization_id }))); if (d.error) throw d.error; }
        }, 'agents.insert');
      }
      case 'audit_logs':
        return track(() => c.rpc('log_audit', { p_action: rec.action, p_resource: String(rec.resource || ''), p_org: rec.organization_id || null }), 'audit');
      default: {
        const spec = SPEC[table];
        const row = toRow(table, rec);
        if (spec.serial) delete row.id;
        if (table === 'documents') { const s = V.session.get(); row.uploaded_by = s ? s.user_id : null; }
        return track(async () => {
          const r = await c.from(table).insert(row).select('id').single(); if (r.error) throw r.error;
          if (spec.serial && cache) { const local = cache[table].find((x) => x.id === rec.id); if (local) local.id = r.data.id; }
        }, `${table}.insert`);
      }
    }
  }

  async function insertMessages(conv, list) {
    const fresh = list.filter((m) => !knownMsgIds.has(m.id));
    if (!fresh.length) return;
    const s = V.session.get();
    const rows = fresh.map((m) => ({ organization_id: conv.organization_id, conversation_id: conv.id, sender: m.from, text: m.text, author_id: m.from === 'operator' && s ? s.user_id : null, author_name: m.author || null, delivery: m.delivery || 'queued', created_at: m.at }));
    const r = await sb().from('messages').insert(rows).select('id');
    if (r.error) throw r.error;
    fresh.forEach((m, i) => { const newId = `m_${r.data[i].id}`; knownMsgIds.add(newId); m.id = newId; });
  }

  function writeUpdate(table, id, patch, full) {
    const c = sb();
    switch (table) {
      case 'users': {
        const row = {}; if (patch.role) row.role = patch.role; if (patch.status) row.status = patch.status;
        if (!Object.keys(row).length) return null;
        return track(() => c.from('organization_members').update(row).eq('user_id', id).eq('organization_id', full.organization_id), 'members.update');
      }
      case 'admin_team':
        if (!patch.role) return null;
        return track(() => c.from('platform_admins').update({ role: patch.role }).eq('user_id', id), 'admins.update');
      case 'conversations':
        return track(async () => {
          const row = toRow('conversations', patch); delete row.id; delete row.organization_id;
          if (Object.keys(row).length) { const r = await c.from('conversations').update(row).eq('id', id); if (r.error) throw r.error; }
          if (patch.messages) await insertMessages(full, full.messages);
        }, 'conversations.update');
      case 'agents':
        return track(async () => {
          const row = toRow('agents', patch); delete row.id; delete row.organization_id;
          if (Object.keys(row).length) { const r = await c.from('agents').update(row).eq('id', id); if (r.error) throw r.error; }
          if (patch.document_ids) {
            const del = await c.from('agent_documents').delete().eq('agent_id', id); if (del.error) throw del.error;
            if (patch.document_ids.length) { const ins = await c.from('agent_documents').insert(patch.document_ids.map((document_id) => ({ agent_id: id, document_id, organization_id: full.organization_id }))); if (ins.error) throw ins.error; }
          }
        }, 'agents.update');
      default: {
        if (!SPEC[table]) return null;
        const row = toRow(table, patch); delete row.id; if (table !== 'organizations') delete row.organization_id;
        if (!Object.keys(row).length) return null;
        return track(() => c.from(table).update(row).eq('id', id), `${table}.update`);
      }
    }
  }

  function writeRemove(table, id, full) {
    const c = sb();
    if (table === 'users') return track(() => c.from('organization_members').delete().eq('user_id', id).eq('organization_id', full.organization_id), 'members.remove');
    if (table === 'admin_team') return track(() => c.from('platform_admins').delete().eq('user_id', id), 'admins.remove');
    if (!SPEC[table]) return null;
    return track(() => c.from(table).delete().eq('id', id), `${table}.remove`);
  }

  function need() { if (!cache) throw new Error('Los datos de Supabase aún no están cargados.'); return cache; }

  /* ---------------- Sesión de la UI construida desde la base de datos ---------------- */
  async function buildSession() {
    const c = sb();
    const { data: { session } } = await c.auth.getSession();
    if (!session) { V.session.clear(); cache = null; return null; }
    const u = session.user;
    const [admin, mem, prof] = await Promise.all([
      c.from('platform_admins').select('role').eq('user_id', u.id).maybeSingle(),
      c.from('organization_members').select('organization_id, role').eq('user_id', u.id).eq('status', 'active').limit(1),
      c.from('profiles').select('*').eq('id', u.id).maybeSingle(),
    ]);
    const p = prof.data || {};
    const name = p.full_name || (u.user_metadata && u.user_metadata.full_name) || u.email.split('@')[0];
    const prev = V.session.get();
    const base = { user_id: u.id, name, email: u.email, title: p.title || '', started_at: (prev && prev.user_id === u.id && prev.started_at) || new Date().toISOString() };
    let s;
    if (admin.data) {
      s = { ...base, role: 'platform_admin', admin_role: admin.data.role, org_id: null, title: base.title || 'Admin maestro', impersonating: prev && prev.user_id === u.id ? prev.impersonating || null : null };
    } else if (mem.data && mem.data.length) {
      s = { ...base, role: mem.data[0].role, org_id: mem.data[0].organization_id, title: base.title || V.session.ROLES[mem.data[0].role].label };
    } else {
      s = { ...base, role: 'org_owner', org_id: null, needs_org: true, pending_company: (u.user_metadata && u.user_metadata.company) || '' };
    }
    localStorage.setItem('vestra:session', JSON.stringify(s));
    c.from('profiles').update({ last_seen_at: new Date().toISOString() }).eq('id', u.id).then(() => {});
    return s;
  }

  V.supabaseAdapter = {
    mode: 'supabase',
    client: sb,

    /** Comprueba la sesión real, arma la sesión de la UI y carga los datos visibles. Devuelve la sesión o null. */
    boot() {
      if (!booting) {
        booting = (async () => {
          const s = await buildSession();
          if (s && !s.needs_org) await loadAll(s);
          return s;
        })();
        booting.catch(() => { booting = null; });
      }
      return booting;
    },
    reboot() { booting = null; cache = null; return this.boot(); },
    /** Llama a una Edge Function con la sesión del usuario y devuelve su JSON (o lanza un ServiceError legible) */
    async invoke(name, body) {
      const { data, error } = await sb().functions.invoke(name, { body });
      if (error) {
        let msg = error.message;
        try { const b = await error.context.json(); if (b && b.error) msg = b.error; } catch (_) { /* sin cuerpo JSON */ }
        throw new V.ServiceError(msg);
      }
      return data;
    },
    /** Llama a una función SQL (RPC) con la sesión del usuario; los permisos los decide la base de datos */
    async rpc(name, args) {
      const { data, error } = await sb().rpc(name, args || {});
      if (error) {
        const msg = /permission denied|42501/i.test(`${error.message} ${error.code}`) ? 'No tienes permiso para esta acción (la base de datos la rechazó).' : error.message;
        throw new V.ServiceError(msg);
      }
      return data;
    },
    /** Vuelve a leer conversaciones, mensajes y contactos (los escribe el webhook de WhatsApp en el servidor).
     *  Devuelve true si algo cambió. No pisa nada mientras haya escrituras propias en curso. */
    async refreshInbox() {
      if (!cache || pending.size) return false;
      const c = sb();
      const [conversations, messages, contacts, channels] = await Promise.all([
        q(c.from('conversations').select('*')),
        recentMessages(c),
        q(c.from('contacts').select('*').order('created_at', { ascending: false })),
        q(c.from('channels').select('*')),
      ]);
      if (pending.size) return false;
      const msgsByConv = {};
      messages.forEach((m) => { knownMsgIds.add(`m_${m.id}`); (msgsByConv[m.conversation_id] = msgsByConv[m.conversation_id] || []).push(SENDER_TO_UI(m)); });
      const next = {
        conversations: conversations.map((r) => ({ ...r, unread: r.unread > 0, messages: msgsByConv[r.id] || [] })),
        contacts: contacts.map((r) => fromRow('contacts', r)),
        channels: channels.map((r) => fromRow('channels', r)),
      };
      const sig = (x) => JSON.stringify(x);
      const changed = sig(next.conversations) !== sig(cache.conversations) || next.contacts.length !== cache.contacts.length;
      Object.assign(cache, next);
      if (changed) V.emit('data:changed', 'conversations');
      return changed;
    },
    /** Espera a que terminen las escrituras en curso (antes de navegar a otra página) */
    flush() { return Promise.all([...pending]); },

    all(table) { const c = need(); return clone(c[table] || []); },
    get(table, id) { const r = (need()[table] || []).find((x) => x.id === id); return r ? clone(r) : null; },

    insert(table, row) {
      const c = need();
      if (table === 'users') serverOnly('Invitar miembros requiere el servidor (envío de email de invitación). Esta función se conectará con una Edge Function.');
      if (table === 'admin_team') serverOnly('Añadir administradores requiere el servidor. Por ahora se da de alta desde el SQL de Supabase.');
      if (table === 'api_keys') serverOnly('Las claves API se generan y se guardan cifradas en el servidor. Esta función se conectará con una Edge Function.');
      if (!SPEC[table]) throw new Error(`Tabla no soportada en Supabase: ${table}`);
      const spec = SPEC[table];
      const id = spec.serial ? `tmp_${uuid()}` : row.id && spec.clientId ? row.id : uuid();
      const s = V.session.get();
      const rec = { created_at: new Date().toISOString(), ...row, id, ...(table === 'audit_logs' && s ? { actor: s.name } : {}) };
      if (table === 'conversations' && !rec.messages) rec.messages = [];
      c[table] = c[table] || []; c[table].unshift(rec);
      writeInsert(table, rec);
      V.emit('data:changed', table);
      return clone(rec);
    },

    update(table, id, patch) {
      const c = need();
      const r = (c[table] || []).find((x) => x.id === id);
      if (!r) throw new Error('Registro no encontrado');
      Object.assign(r, patch, { updated_at: patch.updated_at || new Date().toISOString() });
      if (table === 'admin_team' && patch.status) serverOnly('El estado de un administrador se gestiona desde Supabase Auth.');
      writeUpdate(table, id, { ...patch, updated_at: r.updated_at }, r);
      V.emit('data:changed', table);
      return clone(r);
    },

    remove(table, id) {
      const c = need();
      const r = (c[table] || []).find((x) => x.id === id);
      c[table] = (c[table] || []).filter((x) => x.id !== id);
      if (r) writeRemove(table, id, r);
      V.emit('data:changed', table);
    },

    getObject(key) { return clone(need()[key]); },
    setObject(key, value) {
      const c = need();
      if (key !== 'settings') throw new Error(`Objeto no soportado en Supabase: ${key}`);
      const { integrations, ...data } = value || {};
      c.settings = { ...c.settings, ...data };
      track(() => sb().from('platform_settings').upsert({ id: 1, data }), 'settings');
      V.emit('data:changed', key);
    },
    reset() { serverOnly('En modo Supabase los datos son reales: no se pueden restablecer desde el navegador.'); },
  };
})(window.Vestra);
