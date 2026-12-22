/* Vestra AI — servicios del panel de administración maestra.
 * Todas las funciones exigen rol platform_admin. En producción se ejecutan en el servidor
 * (Edge Functions con service_role) porque cruzan datos de varias organizaciones.
 */
(function (V) {
  const S = V.services;
  const D = () => S._db();
  const guard = () => S._assertAdmin();
  const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  const ORG_STATUS = {
    active: { label: 'Activa', tone: 'success' },
    trial: { label: 'En prueba', tone: 'primary' },
    review: { label: 'Revisión cuota', tone: 'warning' },
    suspended: { label: 'Suspendida', tone: 'error' },
  };
  const PRIORITY = { high: { label: 'Alta', tone: 'warning' }, medium: { label: 'Media', tone: 'primary' }, low: { label: 'Baja', tone: 'neutral' } };
  const TICKET_STATUS = { open: { label: 'Abierto', tone: 'warning' }, pending: { label: 'Esperando cliente', tone: 'info' }, resolved: { label: 'Resuelto', tone: 'success' } };
  const ADMIN_ROLES = [{ value: 'owner', label: 'Propietario' }, { value: 'operations', label: 'Operaciones' }, { value: 'support', label: 'Soporte' }, { value: 'finance', label: 'Finanzas' }];
  const EVENT_TONE = { upgrade: 'success', new: 'primary', addon: 'warning', downgrade: 'neutral', suspend: 'error', reactivate: 'success', cancel: 'error' };

  /** Precio especial: vacío/null = precio del plan; si no, un número ≥ 0 con 2 decimales (0 = gratis) */
  function parsePrice(v) {
    if (v === null || v === undefined || String(v).trim() === '') return null;
    const n = Number(String(v).replace(',', '.'));
    if (!Number.isFinite(n) || n < 0 || n > 100000) throw new V.ServiceError('Indica un precio válido (0 = gratis).');
    return Math.round(n * 100) / 100;
  }

  const orgName = (id) =>(D().get('organizations', id) || {}).name || '—';
  const withOrg = (rows) => rows.map((r) => ({ ...r, org_name: orgName(r.organization_id) }));

  V.services.admin = {
    ORG_STATUS, PRIORITY, TICKET_STATUS, ADMIN_ROLES, EVENT_TONE,
    SECTORS: ['Clínica / Salud', 'E-commerce', 'Inmobiliaria', 'Restauración', 'Servicios profesionales', 'Hostelería', 'Fitness', 'Retail / Salud', 'Educación', 'Automoción', 'Otro'],

    /* ---------- Organizaciones ---------- */
    async organizations() { guard(); return D().all('organizations').map((o) => ({ ...o, metrics: S._orgMetrics(o) })); },
    async organization(id) { guard(); const o = D().get('organizations', id); return o ? { ...o, metrics: S._orgMetrics(o) } : null; },

    async createOrganization(d) {
      guard();
      if (!d.name || d.name.trim().length < 2) throw new V.ServiceError('Indica el nombre de la empresa.');
      if (!d.contact_name || d.contact_name.trim().length < 2) throw new V.ServiceError('Indica la persona de contacto.');
      if (!emailRe.test(d.contact_email || '')) throw new V.ServiceError('Email de contacto no válido.');
      const plan = D().get('plans', d.plan_id) || D().all('plans')[0];
      const settings = D().getObject('settings');
      // Días de prueba de ESTA empresa (por defecto, los de la configuración global). 0 = sin prueba: activa desde hoy.
      const trialDays = d.trial_days === undefined || d.trial_days === '' ? Number(settings.trial_days) : Number(d.trial_days);
      if (!(trialDays >= 0 && trialDays <= 365)) throw new V.ServiceError('Los días de prueba deben estar entre 0 y 365.');
      const special = parsePrice(d.price_override);
      const trialEnd = trialDays ? new Date(Date.now() + trialDays * 86400000).toISOString() : null;
      const slug = d.name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '').slice(0, 10);
      const org = D().insert('organizations', {
        id: `org_${slug}_${String(Math.floor(Math.random() * 900) + 100)}`, name: d.name.trim(), domain: (d.domain || '').trim(), sector: d.sector || 'Otro',
        plan_id: plan.id, status: trialDays ? 'trial' : 'active', message_limit: plan.max_messages, addon_mrr: 0, price_override: special, contact_name: d.contact_name.trim(), contact_email: d.contact_email.trim().toLowerCase(),
        timezone: settings.timezone, language: settings.language, tax_id: '', payment_method: null,
        renews_at: trialEnd || new Date(Date.now() + 30 * 86400000).toISOString(), trial_ends_at: trialEnd,
      });
      // Con Supabase la invitación del responsable (email + cuenta) la hará una Edge Function; aquí no se simula.
      D().insert('subscription_events', { organization_id: org.id, type: 'new', label: `Nueva alta ${plan.name}${trialDays ? ` (prueba ${trialDays} días)` : ''}${special != null ? ` · ${special ? `precio especial ${V.utils.fmt.eur(special)}` : 'gratis'}` : ''}`, impact: trialDays ? 0 : (special ?? plan.price) });
      S._audit('tenant.create', `${org.name} (${plan.name})`, org.id);
      return org;
    },

    async updateOrganization(id, patch) {
      guard();
      const clean = {};
      ['name', 'domain', 'sector', 'contact_name', 'contact_email'].forEach((k) => { if (patch[k] !== undefined) clean[k] = String(patch[k]).trim(); });
      if (clean.contact_email && !emailRe.test(clean.contact_email)) throw new V.ServiceError('Email de contacto no válido.');
      const o = D().update('organizations', id, clean);
      S._audit('tenant.update', o.name, id);
      return o;
    },

    async changePlan(id, planId) {
      guard();
      const o = D().get('organizations', id); const plans = D().all('plans');
      const from = plans.find((p) => p.id === o.plan_id); const to = plans.find((p) => p.id === planId);
      if (!to || to.id === from.id) throw new V.ServiceError('Selecciona un plan distinto al actual.');
      D().update('organizations', id, { plan_id: to.id, message_limit: Math.max(to.max_messages, o.message_limit > from.max_messages ? o.message_limit : 0) });
      const type = to.price > from.price ? 'upgrade' : 'downgrade';
      D().insert('subscription_events', { organization_id: id, type, label: `${type === 'upgrade' ? 'Upgrade' : 'Downgrade'} a ${to.name}`, impact: to.price - from.price });
      S._audit(`plan.${type}`, `${o.name} → ${to.name}`, id);
    },

    async adjustQuota(id, { message_limit, addon_mrr }) {
      guard();
      const limit = Number(message_limit); const addon = Number(addon_mrr) || 0;
      if (!Number.isFinite(limit) || limit < 100) throw new V.ServiceError('El límite debe ser un número mayor o igual a 100.');
      if (addon < 0) throw new V.ServiceError('El add-on no puede ser negativo.');
      const o = D().get('organizations', id);
      D().update('organizations', id, { message_limit: Math.round(limit), addon_mrr: addon });
      if (addon !== (o.addon_mrr || 0)) D().insert('subscription_events', { organization_id: id, type: 'addon', label: `Ajuste de cuota a ${V.utils.fmt.num(limit)} mensajes`, impact: addon - (o.addon_mrr || 0) });
      S._audit('quota.override', `${o.name} (${V.utils.fmt.num(o.message_limit)} → ${V.utils.fmt.num(limit)} msgs)`, id);
    },

    async setStatus(id, status) {
      guard();
      const o = D().get('organizations', id);
      D().update('organizations', id, { status });
      if (status === 'suspended' || o.status === 'suspended') D().insert('subscription_events', { organization_id: id, type: status === 'suspended' ? 'suspend' : 'reactivate', label: status === 'suspended' ? 'Suspensión manual' : 'Reactivación', impact: 0 });
      S._audit(status === 'suspended' ? 'tenant.suspend' : 'tenant.status', `${o.name} → ${ORG_STATUS[status].label}`, id);
    },

    /** Fija los días de prueba gratis que le quedan a la empresa, contados desde hoy (0 = la prueba termina ya) */
    async setTrialDays(id, days) {
      guard();
      const n = Number(days);
      if (!(Number.isInteger(n) && n >= 0 && n <= 365)) throw new V.ServiceError('Indica un número de días entre 0 y 365.');
      const o = D().get('organizations', id);
      const end = new Date(Date.now() + n * 86400000).toISOString();
      D().update('organizations', id, { status: 'trial', trial_ends_at: end, renews_at: end });
      S._audit('tenant.trial_days', `${o.name} → ${n} días de prueba`, id);
      return end;
    },

    /** Precio especial de la empresa: null = precio del plan, 0 = gratis, otro valor = precio mensual pactado */
    async setSpecialPrice(id, value, reason = '') {
      guard();
      const price = parsePrice(value);
      const o = D().get('organizations', id);
      const before = S._orgMetrics(o).price;
      D().update('organizations', id, { price_override: price });
      const after = S._orgMetrics({ ...o, price_override: price }).price;
      const label = price == null ? 'Vuelve al precio del plan' : price === 0 ? 'Cuenta gratis' : `Precio especial ${V.utils.fmt.eur(price)}/mes`;
      if (after !== before) D().insert('subscription_events', { organization_id: id, type: after > before ? 'upgrade' : 'downgrade', label, impact: (o.status === 'active' || o.status === 'review') ? after - before : 0 });
      S._audit('tenant.price', `${o.name}: ${label}${reason ? ` · ${String(reason).trim().slice(0, 120)}` : ''}`, id);
      return price;
    },

    /** Modo soporte: el admin ve el panel del cliente. Queda auditado. */
    async impersonate(id, reason = '') {
      guard();
      const o = D().get('organizations', id);
      if (!o) throw new V.ServiceError('La empresa no existe.');
      const s = V.session.get();
      V.session.set({ ...s, impersonating: { org_id: o.id, name: o.name, since: new Date().toISOString() } });
      S._audit('support.impersonate', reason ? `${o.name} · ${String(reason).slice(0, 140)}` : o.name, o.id);
    },
    async stopImpersonation() { const s = V.session.get(); if (s) V.session.set({ ...s, impersonating: null }); },

    /* ---------- Planes y suscripciones ---------- */
    async plans() {
      guard();
      const orgs = D().all('organizations');
      return D().all('plans').map((p) => {
        const subs = orgs.filter((o) => o.plan_id === p.id);
        return { ...p, customers: subs.length, mrr: subs.reduce((s, o) => s + S._orgMetrics(o).mrr, 0) };
      });
    },
    async savePlan(d) {
      guard();
      const price = Number(d.price); const msgs = Number(d.max_messages); const lines = Number(d.max_lines);
      const agents = d.max_agents === '' || d.max_agents === null ? null : Number(d.max_agents);
      if (!d.name || d.name.trim().length < 2) throw new V.ServiceError('Indica el nombre del plan.');
      if (!(price >= 0) || !(msgs > 0) || !(lines > 0) || (agents !== null && !(agents > 0))) throw new V.ServiceError('Revisa precio y límites (números positivos).');
      const optNum = (v) => (v === '' || v === null || v === undefined ? null : Number(v));
      const yearly = optNum(d.price_yearly); const trial = optNum(d.trial_days); const overage = optNum(d.overage_price); const storage = optNum(d.storage_mb);
      if ([yearly, trial, overage, storage].some((n) => n !== null && !(n >= 0))) throw new V.ServiceError('Revisa los precios opcionales (números positivos o vacío).');
      const features = String(d.features || '').split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 8);
      const channelTypes = ['whatsapp', 'messenger', 'instagram'].filter((k) => d[`ch_${k}`] === undefined ? true : !!d[`ch_${k}`]);
      if (!channelTypes.length) throw new V.ServiceError('El plan debe incluir al menos un canal (WhatsApp, Messenger o Instagram).');
      const payload = {
        channel_types: channelTypes,
        name: d.name.trim(), description: (d.description || '').trim(), price, price_yearly: yearly, trial_days: trial, overage_price: overage,
        max_messages: msgs, max_lines: lines, max_agents: agents, storage_mb: storage, extra: (d.extra || '').trim(), features, highlighted: !!d.highlighted,
      };
      // Solo un plan puede ser el "Recomendado"
      if (payload.highlighted) D().all('plans').filter((p) => p.highlighted && p.id !== d.id).forEach((p) => D().update('plans', p.id, { highlighted: false }));
      if (d.id) {
        const before = D().get('plans', d.id);
        D().update('plans', d.id, payload);
        // Los clientes del plan sin cuota personalizada heredan el nuevo límite de mensajes
        if (before.max_messages !== msgs) D().all('organizations').filter((o) => o.plan_id === d.id && o.message_limit === before.max_messages).forEach((o) => D().update('organizations', o.id, { message_limit: msgs }));
        S._audit('plan.update', before.price !== price ? `${payload.name} (precio ${before.price} → ${price} €)` : payload.name);
        return;
      }
      const id = payload.name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-');
      if (D().get('plans', id)) throw new V.ServiceError('Ya existe un plan con ese nombre.');
      D().insert('plans', { id, ...payload, active: true });
      S._audit('plan.create', payload.name);
    },
    async togglePlan(id) {
      guard();
      const p = D().get('plans', id);
      if (p.active && D().all('organizations').some((o) => o.plan_id === id)) throw new V.ServiceError('No puedes archivar un plan con clientes activos. Migra primero sus suscripciones.');
      D().update('plans', id, { active: !p.active });
      S._audit(p.active ? 'plan.archive' : 'plan.restore', p.name);
    },
    async events() { guard(); return withOrg(D().all('subscription_events')).sort((a, b) => new Date(b.created_at) - new Date(a.created_at)); },

    /* ---------- Pagos ---------- */
    async payments() { guard(); return withOrg(D().all('payments')).sort((a, b) => new Date(b.issued_at) - new Date(a.issued_at)); },
    async markPaymentPaid(id) {
      guard();
      const p = D().get('payments', id);
      D().update('payments', id, { status: 'paid', method: `${p.method} (registro manual)` });
      S._audit('payment.manual_paid', `${p.number} · ${orgName(p.organization_id)}`, p.organization_id);
    },

    /* ---------- Agentes y canales (todas las organizaciones) ---------- */
    async agents() { guard(); return withOrg(D().all('agents')); },
    async setAgentStatus(id, status) {
      guard();
      const a = D().get('agents', id);
      D().update('agents', id, { status });
      S._audit(`agent.${status}`, `${a.name} · ${orgName(a.organization_id)}`, a.organization_id);
    },
    async channels() { guard(); return withOrg(D().all('channels')); },

    /* ---------- Consumo y costos ---------- */
    /** Uso REAL por modelo en los últimos 30 días (lo registra agent-chat en ai_usage en cada llamada).
     *  cost en USD; null si aún no se configuraron los precios del modelo. */
    async models() {
      guard();
      let r = null;
      try { r = await this.aiUsage(new Date(Date.now() - 30 * 86400000).toISOString()); } catch (e) { console.warn('ai_usage_report', e); }
      const rows = (r && r.by_model) || [];
      const priced = !!(r && r.budget && r.budget.price_in_per_m != null && r.budget.price_out_per_m != null);
      const tokens = rows.reduce((s, x) => s + Number(x.tokens || 0), 0);
      const cost = rows.reduce((s, x) => s + Number(x.cost || 0), 0);
      const use = (m) => (/whisper|transcri/i.test(m) ? 'Notas de voz (transcripción)' : /embed/i.test(m) ? 'Base de conocimiento' : 'Respuestas de los agentes');
      return rows.map((x) => ({
        tier: x.model, use: use(String(x.model)), calls: Number(x.calls || 0), tokens: Number(x.tokens || 0),
        cost: priced ? Number(x.cost || 0) : null,
        tokenShare: tokens ? Number(x.tokens || 0) / tokens : 0, costShare: priced && cost ? Number(x.cost || 0) / cost : 0,
      }));
    },

    /* ---------- Soporte ---------- */
    async tickets() { guard(); return withOrg(D().all('tickets')).sort((a, b) => new Date(a.sla_due_at) - new Date(b.sla_due_at)); },
    async ticket(id) { guard(); const t = D().get('tickets', id); return t ? withOrg([t])[0] : null; },
    async createTicket(d) {
      guard();
      if (!d.organization_id || !D().get('organizations', d.organization_id)) throw new V.ServiceError('Selecciona la empresa.');
      if (!d.subject || d.subject.trim().length < 5) throw new V.ServiceError('Describe el asunto (mín. 5 caracteres).');
      const hours = { high: 1, medium: 4, low: 24 }[d.priority] || 24;
      const n = Math.max(400, ...D().all('tickets').map((t) => Number(t.number.split('-')[1]) || 0)) + 1;
      const t = D().insert('tickets', { number: `SUP-${n}`, organization_id: d.organization_id, subject: d.subject.trim(), priority: d.priority, status: 'open', sla_due_at: new Date(Date.now() + hours * 3600000).toISOString(), assignee: d.assignee || '', messages: d.description ? [{ from: S._actor(), text: d.description, at: new Date().toISOString() }] : [] });
      S._audit('ticket.create', `${t.number} · ${orgName(t.organization_id)}`, t.organization_id);
      return t;
    },
    async replyTicket(id, text) {
      guard();
      if (!text || !text.trim()) throw new V.ServiceError('Escribe una respuesta.');
      const t = D().get('tickets', id);
      D().update('tickets', id, { messages: [...t.messages, { from: S._actor(), text: text.trim(), at: new Date().toISOString(), internal: false }], status: t.status === 'resolved' ? 'open' : 'pending' });
    },
    async updateTicket(id, patch) {
      guard();
      const t = D().get('tickets', id);
      D().update('tickets', id, patch);
      if (patch.status) S._audit(`ticket.${patch.status}`, `${t.number} · ${orgName(t.organization_id)}`, t.organization_id);
    },

    /* ---------- Auditoría ---------- */
    async audit() { guard(); return withOrg(D().all('audit_logs')).sort((a, b) => new Date(b.created_at) - new Date(a.created_at)); },

    /* ---------- Equipo administrativo ---------- */
    async team() { guard(); return D().all('admin_team'); },
    /** ¿El administrador actual es propietario? Solo él gestiona el equipo (lo exige también la base de datos). */
    isOwner() { const s = V.session.get(); return !!s && s.role === 'platform_admin' && s.admin_role === 'owner'; },
    /** Alta real en el servidor (agent-chat · admin_invite). Devuelve { created, existing, link }:
     *  link = enlace de un solo uso para que la persona ponga su contraseña (solo en cuentas nuevas). */
    async inviteAdmin({ name, email, role }) {
      guard();
      if (!this.isOwner()) throw new V.ServiceError('Solo el administrador propietario puede añadir administradores.');
      if (!name || name.trim().length < 2) throw new V.ServiceError('Indica el nombre.');
      if (!emailRe.test(email || '')) throw new V.ServiceError('Email no válido.');
      if (!ADMIN_ROLES.some((r) => r.value === role)) throw new V.ServiceError('Elige un rol.');
      if (D().all('admin_team').some((m) => (m.email || '').toLowerCase() === email.trim().toLowerCase())) throw new V.ServiceError('Esa persona ya es administradora.');
      const r = await V.supabaseAdapter.invoke('agent-chat', { action: 'admin_invite', name: name.trim(), email: email.trim().toLowerCase(), role, redirect_to: V.url('index.html') });
      await V.supabaseAdapter.reboot();
      return r;
    },
    /** Enlace nuevo para un administrador que aún no ha entrado nunca (el anterior caducó o se perdió) */
    async resendAdminLink(email) {
      guard();
      if (!this.isOwner()) throw new V.ServiceError('Solo el administrador propietario puede hacerlo.');
      return V.supabaseAdapter.invoke('agent-chat', { action: 'admin_invite', resend: true, email, redirect_to: V.url('index.html') });
    },
    async updateAdmin(id, role) {
      guard();
      const m = D().get('admin_team', id);
      if (id === V.session.get().user_id) throw new V.ServiceError('No puedes cambiar tu propio rol.');
      if (!ADMIN_ROLES.some((r) => r.value === role)) throw new V.ServiceError('Elige un rol.');
      const { error } = await V.supabaseAdapter.client().from('platform_admins').update({ role }).eq('user_id', id);
      if (error) throw new V.ServiceError(/permission|42501|row-level/i.test(error.message) ? 'Solo el administrador propietario puede cambiar roles.' : error.message);
      S._audit('admin.role', `${m ? m.email : id} → ${role}`);
      await V.supabaseAdapter.reboot();
    },
    async removeAdmin(id) {
      guard();
      const m = D().get('admin_team', id);
      if (id === V.session.get().user_id) throw new V.ServiceError('No puedes eliminar tu propio acceso.');
      const { data, error } = await V.supabaseAdapter.client().from('platform_admins').delete().eq('user_id', id).select('user_id');
      if (error) throw new V.ServiceError(error.message);
      if (!data || !data.length) throw new V.ServiceError('Solo el administrador propietario puede quitar accesos.');
      S._audit('admin.remove', m ? m.email : id);
      await V.supabaseAdapter.reboot();
    },

    /* ---------- Configuración global ---------- */
    async settings() { guard(); return D().getObject('settings'); },
    async saveSettings(patch) {
      guard();
      const cur = D().getObject('settings');
      if (patch.support_email !== undefined && !emailRe.test(patch.support_email)) throw new V.ServiceError('Email de soporte no válido.');
      if (patch.trial_days !== undefined && !(Number(patch.trial_days) >= 0 && Number(patch.trial_days) <= 90)) throw new V.ServiceError('Los días de prueba deben estar entre 0 y 90.');
      const { integrations, ...rest } = patch; // el estado de integraciones no se edita desde el navegador
      D().setObject('settings', { ...cur, ...rest, trial_days: Number(rest.trial_days ?? cur.trial_days) });
      S._audit('settings.update', Object.keys(rest).join(', '));
    },

    /* ---------- Consumo REAL de OpenAI (lo registra el servidor en cada respuesta) ---------- */
    /** Informe desde una fecha: totales, por empresa, por modelo, por día y estado del saldo (USD) */
    async aiUsage(fromIso) { guard(); return D().rpc('ai_usage_report', { p_from: fromIso }); },
    /** Precios del modelo (USD por 1M tokens), saldo cargado en OpenAI, fecha de la recarga y % de aviso */
    async saveAiBudget(d) {
      guard();
      const num = (v, label) => {
        if (v === '' || v === null || v === undefined) return null;
        const n = Number(String(v).replace(',', '.'));
        if (!Number.isFinite(n) || n < 0) throw new V.ServiceError(`${label}: indica un número positivo.`);
        return Math.round(n * 10000) / 10000;
      };
      const pct = Math.round(Number(d.alert_pct || 80));
      if (!(pct >= 10 && pct <= 100)) throw new V.ServiceError('El aviso debe estar entre 10 y 100 %.');
      const since = d.balance_since ? new Date(`${d.balance_since}T00:00:00`) : new Date();
      if (Number.isNaN(since.getTime())) throw new V.ServiceError('Fecha de recarga no válida.');
      await D().rpc('ai_set_budget', {
        p_price_in: num(d.price_in_per_m, 'Precio de entrada'), p_price_out: num(d.price_out_per_m, 'Precio de salida'),
        p_balance: num(d.balance_usd, 'Saldo'), p_since: since.toISOString(), p_alert_pct: pct,
      });
    },
  };
})(window.Vestra);
