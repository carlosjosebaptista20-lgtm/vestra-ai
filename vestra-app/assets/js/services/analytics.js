/* Vestra AI — analíticas.
 * ESTIMACIÓN: las series diarias se generan de forma determinista a partir del consumo de cada
 * organización. En producción vendrán de vistas agregadas en PostgreSQL (p. ej. daily_usage).
 */
(function (V) {
  const S = V.services;
  const PERIODS = { '7d': 7, '30d': 30, '90d': 90 };
  const DAY = 86400000;

  function dailySeries(orgId, convPerDay, days) {
    const r = V.utils.rng(orgId + ':daily');
    const out = [];
    for (let i = days - 1; i >= 0; i--) {
      const date = new Date(Date.now() - i * DAY);
      const trend = 0.78 + 0.22 * ((days - i) / days);
      const weekday = [0.62, 1.08, 1.06, 1.04, 1.1, 1.0, 0.7][date.getDay()];
      const conv = Math.max(0, Math.round(convPerDay * trend * weekday * (0.85 + r() * 0.3)));
      const ai = Math.round(conv * (0.86 + r() * 0.08));
      out.push({ date: date.toISOString(), conv, ai, handoff: conv - ai, incoming: conv * 4, responses: Math.round(ai * 3.6) });
    }
    return out;
  }

  const sum = (arr, k) => arr.reduce((s, x) => s + x[k], 0);
  const delta = (cur, prev) => (prev ? ((cur - prev) / prev) * 100 : 0);

  V.services.analytics = {
    PERIODS,

    /** Estadísticas del panel del cliente para el periodo dado */
    async client(period = '30d') {
      const n = PERIODS[period] || 30;
      const org = S._db().get('organizations', S._requireOrg());
      const m = S._orgMetrics(org);
      // ~7.5 mensajes (entrantes + respuestas) por conversación: 30 días ≈ consumo del ciclo
      const all = dailySeries(org.id, m.messages / 30 / 6.7, n * 2);
      const cur = all.slice(n); const prev = all.slice(0, n);
      const conv = sum(cur, 'conv'); const convPrev = sum(prev, 'conv');
      const ai = sum(cur, 'ai'); const aiPrev = sum(prev, 'ai');
      const res = conv ? (ai / conv) * 100 : 0; const resPrev = convPrev ? (aiPrev / convPrev) * 100 : 0;
      const leads = Math.round(conv * 0.064); const leadsPrev = Math.round(convPrev * 0.064);
      const msgs = sum(cur, 'incoming') + sum(cur, 'responses');
      const savedHours = Math.round(ai * 0.064);
      const agents = S._db().all('agents').filter((a) => a.organization_id === org.id);
      const latencies = agents.filter((a) => a.latency).map((a) => a.latency);
      const frt = latencies.length ? latencies.reduce((a, b) => a + b, 0) / latencies.length : 0;
      return {
        period, days: cur, labels: cur.map((d) => V.utils.fmt.dateShort(d.date)),
        kpis: {
          conversations: conv, conversationsDelta: delta(conv, convPrev),
          resolution: res, resolutionDelta: res - resPrev, aiClosed: ai,
          firstResponse: frt, leads, leadsDelta: delta(leads, leadsPrev),
          messages: msgs, tokens: msgs * S.COST.tokensPerMessage, savedHours, savedEur: savedHours * 15,
        },
        agents,
      };
    },

    /** Panel maestro: serie mensual MRR vs costo (últimos 6 meses) */
    async platform() {
      S._assertAdmin();
      const orgs = S._db().all('organizations');
      const ms = orgs.map((o) => S._orgMetrics(o));
      const mrr = ms.reduce((s, x) => s + x.mrr, 0);
      const cost = ms.reduce((s, x) => s + x.cost, 0);
      const factors = [0.64, 0.71, 0.79, 0.86, 0.93, 1];
      const now = new Date();
      const labels = factors.map((_, i) => V.utils.fmt.months[(now.getMonth() - 5 + i + 12) % 12]);
      return { labels, mrr: factors.map((f) => Math.round(mrr * f)), cost: factors.map((f, i) => Math.round(cost * (0.8 + 0.2 * f) * (i === 5 ? 1 : 1))) };
    },
  };
})(window.Vestra);
