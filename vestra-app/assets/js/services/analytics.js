/* Vestra AI — analíticas.
 * Panel del cliente: cifras REALES calculadas a partir de las conversaciones, mensajes y contactos de la empresa
 * (los 5000 mensajes más recientes que carga el panel). Los tokens y el ahorro de horas son estimaciones y así se indican.
 * Panel maestro: serie mensual a partir de los ingresos y costos actuales.
 */
(function (V) {
  const S = V.services;
  const PERIODS = { '7d': 7, '30d': 30, '90d': 90 };
  const DAY = 86400000;
  const dayKey = (d) => new Date(d).toISOString().slice(0, 10);

  /** Serie diaria real: conversaciones con actividad del cliente, mensajes entrantes y respuestas de la IA */
  function dailySeries(conversations, from, days) {
    const out = [];
    const idx = {};
    for (let i = 0; i < days; i++) {
      const date = new Date(from + i * DAY);
      const row = { date: date.toISOString(), conv: 0, ai: 0, handoff: 0, incoming: 0, responses: 0 };
      idx[dayKey(date)] = row; out.push(row);
    }
    conversations.forEach((c) => {
      const active = new Set();
      (c.messages || []).forEach((m) => {
        const row = idx[dayKey(m.at)];
        if (!row) return;
        if (m.from === 'contact') { row.incoming += 1; active.add(row); }
        if (m.from === 'ai') row.responses += 1;
      });
      // Una conversación cuenta una vez por cada día con mensajes del cliente; derivada = la tiene el equipo
      const handed = c.status === 'handoff' || c.status === 'human';
      active.forEach((row) => { row.conv += 1; if (handed) row.handoff += 1; else row.ai += 1; });
    });
    return out;
  }

  const sum = (arr, k) => arr.reduce((s, x) => s + x[k], 0);
  // Variación respecto al periodo anterior; null si antes no hubo actividad (no hay con qué comparar)
  const delta = (cur, prev) => (prev ? ((cur - prev) / prev) * 100 : null);

  function periodKpis(conversations, contacts, from, to) {
    const inRange = (t) => t >= from && t < to;
    let incoming = 0; let responses = 0; const lat = []; let ai = 0; let handoff = 0;
    conversations.forEach((c) => {
      let active = false;
      (c.messages || []).forEach((m) => {
        const t = Date.parse(m.at);
        if (!inRange(t)) return;
        if (m.from === 'contact') { incoming += 1; active = true; }
        if (m.from === 'ai') { responses += 1; if (m.latency) lat.push(m.latency); }
      });
      if (active) { if (c.status === 'handoff' || c.status === 'human') handoff += 1; else ai += 1; }
    });
    const conv = ai + handoff;
    const leads = contacts.filter((x) => x.created_at && inRange(Date.parse(x.created_at))).length;
    return {
      conv, ai, handoff, incoming, responses, leads,
      resolution: conv ? (ai / conv) * 100 : 0,
      frt: lat.length ? lat.reduce((a, b) => a + b, 0) / lat.length : 0,
    };
  }

  V.services.analytics = {
    PERIODS,

    /** Estadísticas del panel del cliente para el periodo dado (datos reales de la empresa) */
    async client(period = '30d') {
      const n = PERIODS[period] || 30;
      const orgId = S._requireOrg();
      const conversations = S._db().all('conversations').filter((c) => c.organization_id === orgId);
      const contacts = S._db().all('contacts').filter((c) => c.organization_id === orgId);
      const today = new Date(); today.setHours(0, 0, 0, 0);
      const from = today.getTime() - (n - 1) * DAY; const to = today.getTime() + DAY;
      const cur = periodKpis(conversations, contacts, from, to);
      const prev = periodKpis(conversations, contacts, from - n * DAY, from);
      const days = dailySeries(conversations, from, n);
      const msgs = cur.incoming + cur.responses;
      const savedHours = Math.round(((cur.responses * 1.5) / 60) * 10) / 10; // ≈ 1,5 min de una persona por respuesta
      const agents = S._db().all('agents').filter((a) => a.organization_id === orgId);
      return {
        period, days, labels: days.map((d) => V.utils.fmt.dateShort(d.date)),
        kpis: {
          conversations: cur.conv, conversationsDelta: delta(cur.conv, prev.conv),
          resolution: cur.resolution, resolutionDelta: prev.conv ? cur.resolution - prev.resolution : null, aiClosed: cur.ai,
          firstResponse: cur.frt, leads: cur.leads, leadsDelta: delta(cur.leads, prev.leads),
          messages: msgs, messagesDelta: delta(msgs, prev.incoming + prev.responses),
          tokens: cur.responses * S.COST.tokensPerMessage, savedHours, savedEur: savedHours * 15,
        },
        agents,
      };
    },

    /** Panel maestro: últimos 6 meses. Meses cerrados = pagos cobrados (reales); mes actual = MRR y costo
     *  estimado del consumo de este mes. Sin historial no se inventan cifras: esos meses salen en 0. */
    async platform() {
      S._assertAdmin();
      const orgs = S._db().all('organizations');
      const ms = orgs.map((o) => S._orgMetrics(o));
      const mrrNow = ms.reduce((s, x) => s + x.mrr, 0);
      const costNow = ms.reduce((s, x) => s + x.cost, 0);
      const paid = S._db().all('payments').filter((p) => p.status === 'paid');
      const now = new Date();
      const months = [5, 4, 3, 2, 1, 0].map((back) => new Date(now.getFullYear(), now.getMonth() - back, 1));
      const labels = months.map((d) => V.utils.fmt.months[d.getMonth()]);
      const paidIn = (d) => paid.filter((p) => { const t = new Date(p.issued_at || p.created_at); return t.getFullYear() === d.getFullYear() && t.getMonth() === d.getMonth(); })
        .reduce((s, p) => s + Number(p.amount || 0), 0);
      return {
        labels,
        mrr: months.map((d, i) => Math.round(i === 5 ? Math.max(mrrNow, paidIn(d)) : paidIn(d))),
        cost: months.map((_, i) => (i === 5 ? Math.round(costNow) : 0)),
      };
    },
  };
})(window.Vestra);
