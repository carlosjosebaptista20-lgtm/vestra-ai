/* Vestra AI — base de servicios.
 * Los servicios son la API interna del frontend: las páginas nunca tocan el adaptador directamente.
 * Reglas multiempresa aplicadas aquí (y que el backend debe volver a imponer con RLS):
 *   - El organization_id se toma SIEMPRE de la sesión, nunca de parámetros recibidos de la UI.
 *   - Cualquier organization_id que venga en los datos de entrada se descarta.
 *   - Las funciones del panel maestro exigen rol platform_admin.
 */
(function (V) {
  const db = () => V.supabaseAdapter;

  class ServiceError extends Error {
    constructor(message, code = 'error') { super(message); this.code = code; }
  }

  function requireOrg() {
    const id = V.session.orgId();
    if (!id) throw new ServiceError('No hay una organización activa en la sesión.', 'no_org');
    return id;
  }

  function assertAdmin() {
    if (!V.session.isPlatformAdmin()) throw new ServiceError('Acceso restringido al panel de administración maestra.', 'forbidden');
  }

  function actor() { const s = V.session.get(); return s ? s.name : 'Sistema'; }

  /** Repositorio aislado por organización */
  function scoped(table) {
    return {
      async list() { const org = requireOrg(); return db().all(table).filter((r) => r.organization_id === org); },
      async get(id) { const org = requireOrg(); const r = db().get(table, id); return r && r.organization_id === org ? r : null; },
      async create(data) {
        const org = requireOrg();
        const { organization_id, id, ...rest } = data || {}; // se ignoran ids enviados por la UI
        return db().insert(table, { ...rest, organization_id: org });
      },
      async update(id, patch) {
        const current = await this.get(id);
        if (!current) throw new ServiceError('Registro no encontrado en tu organización.', 'not_found');
        const { organization_id, id: _id, ...rest } = patch || {};
        return db().update(table, id, rest);
      },
      async remove(id) {
        const current = await this.get(id);
        if (!current) throw new ServiceError('Registro no encontrado en tu organización.', 'not_found');
        db().remove(table, id);
      },
    };
  }

  function audit(action, resource, organization_id = null) {
    db().insert('audit_logs', { actor: actor(), actor_type: V.session.isPlatformAdmin() ? 'platform_admin' : 'org_user', action, resource, organization_id });
  }

  function notify({ scope = 'org', organization_id = null, tone = 'neutral', title, body = '', href = '' }) {
    db().insert('notifications', { scope, organization_id, tone, title, body, href, read: false });
  }

  /** Métricas derivadas por organización. Costos = ESTIMACIÓN (tarifas de referencia), no facturación real. */
  const COST = { llmPerMessage: 0.004, metaPerMessage: 0.00225, tokensPerMessage: 219 };
  function orgMetrics(org) {
    const plans = db().all('plans');
    const plan = plans.find((p) => p.id === org.plan_id) || plans[0];
    const agents = db().all('agents').filter((a) => a.organization_id === org.id);
    const channels = db().all('channels').filter((c) => c.organization_id === org.id);
    // Mensajes reales del mes (entrantes + respuestas IA), contados en el servidor: es lo que mide el límite del plan
    const messages = org.month_messages != null ? org.month_messages : agents.reduce((s, a) => s + (a.messages || 0), 0);
    const billable = org.status === 'active' || org.status === 'review';
    // Precio especial del admin maestro (0 = gratis); si no hay, el precio del plan
    const special = org.price_override != null && org.price_override !== '';
    const price = special ? Number(org.price_override) : plan.price;
    const mrr = billable ? price + (org.addon_mrr || 0) : 0;
    const llm = messages * COST.llmPerMessage;
    const meta = messages * COST.metaPerMessage;
    const cost = llm + meta;
    return {
      plan, price, special, messages, tokens: messages * COST.tokensPerMessage, llm, meta, cost, mrr,
      margin: mrr - cost, marginPct: mrr > 0 ? ((mrr - cost) / mrr) * 100 : 0,
      usagePct: org.message_limit ? (messages / org.message_limit) * 100 : 0,
      agents: agents.length, activeAgents: agents.filter((a) => a.status === 'active').length,
      lines: channels.length,
    };
  }

  V.ServiceError = ServiceError;
  V.services = {
    _db: db, _scoped: scoped, _requireOrg: requireOrg, _assertAdmin: assertAdmin, _actor: actor,
    _audit: audit, _notify: notify, _orgMetrics: orgMetrics, COST,
  };
})(window.Vestra);
