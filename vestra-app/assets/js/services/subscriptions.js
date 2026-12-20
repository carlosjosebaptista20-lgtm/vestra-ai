/* Vestra AI — suscripción de la organización actual (plan, límites, facturas).
 * Mientras no haya pasarela de pagos, el cliente SOLICITA el plan (RPC request_plan) y el admin lo activa.
 * Con pasarela: Edge Function que crea/actualiza la suscripción en la pasarela (p. ej. Stripe) y el webhook de la pasarela
 * confirma el cambio en la base de datos. El navegador nunca maneja datos de tarjeta.
 */
(function (V) {
  const S = V.services;

  function planFeatures(p) {
    return [
      p.max_agents ? `Hasta ${p.max_agents} agentes de IA` : 'Agentes ilimitados',
      `${V.utils.fmt.num(p.max_messages)}${p.id === 'enterprise' ? '+' : ''} mensajes / mes`,
      `${p.max_lines} líneas · ${(p.channel_types || ['whatsapp']).map((k) => ({ whatsapp: 'WhatsApp', messenger: 'Messenger', instagram: 'Instagram' })[k] || k).join(', ')}${p.extra ? ` · ${p.extra}` : ''}`,
      ...(p.features || []),
    ];
  }

  const PAYMENT_STATUS = {
    paid: { label: 'Pagada', tone: 'success' },
    pending: { label: 'Pendiente', tone: 'warning' },
    failed: { label: 'Fallida', tone: 'error' },
    refunded: { label: 'Reembolsada', tone: 'neutral' },
  };

  V.services.subscriptions = {
    planFeatures, PAYMENT_STATUS,
    async plans() { return S._db().all('plans').filter((p) => p.active); },

    async current() {
      const org = S._db().get('organizations', S._requireOrg());
      const m = S._orgMetrics(org);
      const docs = S._db().all('documents').filter((d) => d.organization_id === org.id);
      return {
        org, plan: m.plan, metrics: m,
        usage: {
          messages: m.messages, messageLimit: org.message_limit,
          activeAgents: m.activeAgents, agentLimit: m.plan.max_agents,
          lines: m.lines, lineLimit: m.plan.max_lines,
          storage: docs.reduce((s, d) => s + d.size, 0), storageLimit: (m.plan.storage_mb || 500) * 1024 * 1024,
        },
      };
    },

    async changePlan(planId) {
      const org = S._db().get('organizations', S._requireOrg());
      const plans = S._db().all('plans');
      const from = plans.find((p) => p.id === org.plan_id);
      const to = plans.find((p) => p.id === planId);
      if (!to) throw new V.ServiceError('Plan no válido.');
      // Con datos reales y sin pasarela de pagos: se envía la solicitud al equipo de Vestra (lo decide el servidor)
      if (!V.session.isPlatformAdmin()) {
        const { error } = await V.supabaseAdapter.client().rpc('request_plan', { p_plan: to.id });
        if (error) throw new V.ServiceError(error.message);
        return { ...to, requested: true };
      }
      if (to.id === from.id) throw new V.ServiceError('Ya estás en ese plan.');
      const m = S._orgMetrics(org);
      if (to.max_agents !== null && m.activeAgents > to.max_agents) throw new V.ServiceError(`Tienes ${m.activeAgents} agentes activos y el plan ${to.name} permite ${to.max_agents}. Pausa agentes antes de cambiar.`);
      if (m.lines > to.max_lines) throw new V.ServiceError(`Tienes ${m.lines} líneas y el plan ${to.name} permite ${to.max_lines}.`);
      const allowed = to.channel_types || ['whatsapp', 'messenger', 'instagram'];
      const outside = S._db().all('channels').filter((c) => c.organization_id === org.id && !allowed.includes(c.type || 'whatsapp'));
      if (outside.length) throw new V.ServiceError(`El plan ${to.name} no incluye ${[...new Set(outside.map((c) => ({ whatsapp: 'WhatsApp', messenger: 'Messenger', instagram: 'Instagram' })[c.type || 'whatsapp']))].join(' ni ')}. Elimina esas líneas antes de cambiar.`);
      S._db().update('organizations', org.id, { plan_id: to.id, message_limit: Math.max(to.max_messages, org.addon_mrr ? org.message_limit : 0) || to.max_messages });
      const type = to.price > from.price ? 'upgrade' : 'downgrade';
      S._db().insert('subscription_events', { organization_id: org.id, type, label: `${type === 'upgrade' ? 'Upgrade' : 'Downgrade'} a ${to.name}`, impact: to.price - from.price });
      S._audit(`plan.${type}`, `${org.name} → ${to.name}`, org.id);
      S._notify({ scope: 'platform', tone: type === 'upgrade' ? 'success' : 'warning', title: `${type === 'upgrade' ? 'Upgrade' : 'Downgrade'} a ${to.name}`, body: `${org.name} cambió de plan.`, href: 'admin/suscripciones.html' });
      return to;
    },

    async invoices() {
      const org = S._requireOrg();
      return S._db().all('payments').filter((p) => p.organization_id === org).sort((a, b) => new Date(b.issued_at) - new Date(a.issued_at));
    },

    /** Factura en HTML imprimible (en producción la emite la pasarela / sistema contable) */
    invoiceHTML(inv, org) {
      const e = V.utils.esc;
      return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>${e(inv.number)}</title>
<style>body{font-family:Inter,Arial,sans-serif;color:#171923;margin:48px;max-width:720px}h1{font-family:Manrope,Arial;font-weight:600}
table{width:100%;border-collapse:collapse;margin-top:24px}td,th{padding:10px;border-bottom:1px solid #E7E8ED;text-align:left}.r{text-align:right}.m{color:#697386}.note{margin-top:32px;padding:12px;background:#FEF3C7;border-radius:8px;font-size:13px}</style></head>
<body><h1>Vestra AI</h1><p class="m">Factura ${e(inv.number)} · ${e(V.utils.fmt.date(inv.issued_at))}</p>
<p><strong>${e(org.name)}</strong><br>${e(org.tax_id ? 'NIF: ' + org.tax_id : '')}<br>${e(org.domain || '')}</p>
<table><tr><th>Concepto</th><th class="r">Importe</th></tr><tr><td>${e(inv.concept)}</td><td class="r">${e(V.utils.fmt.eur2(inv.amount))}</td></tr>
<tr><th>Total</th><th class="r">${e(V.utils.fmt.eur2(inv.amount))}</th></tr></table>
<p class="m">Estado: ${e((PAYMENT_STATUS[inv.status] || {}).label || inv.status)} · Método: ${e(inv.method || '—')}</p>
<div class="note">Copia informativa generada en el navegador. La factura con validez fiscal la emite el sistema de cobro.</div></body></html>`;
    },
  };
})(window.Vestra);
