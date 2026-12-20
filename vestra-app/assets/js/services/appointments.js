/* Vestra AI — agenda de citas (por organización).
 * Las citas las crean los agentes de IA (Edge Function agent-chat) o el equipo a mano desde el panel.
 * Las horas se guardan en UTC y se muestran en la zona horaria del negocio. */
(function (V) {
  const S = V.services;
  const repo = S._scoped('appointments');
  const contactsRepo = S._scoped('contacts');

  const STATUS = {
    confirmada: { label: 'Confirmada', tone: 'success' },
    reprogramada: { label: 'Reprogramada', tone: 'warning' },
    completada: { label: 'Completada', tone: 'primary' },
    cancelada: { label: 'Cancelada', tone: 'error' },
  };
  const ACTIVE = ['confirmada', 'reprogramada'];
  const digits = (p) => String(p || '').replace(/\D/g, '');

  /* ---- Fechas en la zona horaria del negocio ---- */
  function parts(ms, tz) {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
      .formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
    return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour % 24, mi: +p.minute, s: +p.second };
  }
  const offsetMin = (ms, tz) => { const p = parts(ms, tz); return (Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s) - ms) / 60000; };
  /** 'YYYY-MM-DD' + 'HH:mm' en la zona tz → ms UTC */
  function localToUtc(date, time, tz) {
    const [y, m, d] = date.split('-').map(Number); const [h, mi] = time.split(':').map(Number);
    const guess = Date.UTC(y, m - 1, d, h, mi);
    let utc = guess - offsetMin(guess, tz) * 60000;
    utc = guess - offsetMin(utc, tz) * 60000;
    return utc;
  }
  const pad = (n) => String(n).padStart(2, '0');
  /** ms UTC → { date: 'YYYY-MM-DD', time: 'HH:mm' } en la zona tz */
  function local(ms, tz) { const p = parts(ms, tz); return { date: `${p.y}-${pad(p.m)}-${pad(p.d)}`, time: `${pad(p.h)}:${pad(p.mi)}` }; }
  function addDays(date, n) { const [y, m, d] = date.split('-').map(Number); const t = new Date(Date.UTC(y, m - 1, d + n)); return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`; }
  const weekday = (date) => { const [y, m, d] = date.split('-').map(Number); return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7; };

  function org() { return S._db().get('organizations', S._requireOrg()) || {}; }
  /** Zona horaria y moneda: las del primer agente con agenda, si no las de la organización */
  function settings() {
    const o = org();
    const agents = S._db().all('agents').filter((a) => a.organization_id === o.id);
    const a = agents.find((x) => x.tools && x.tools.calendar && (x.services || []).length) || agents[0] || {};
    return { tz: a.timezone || o.timezone || 'Europe/Madrid', currency: a.currency || 'EUR', hours: a.hours || null };
  }
  /** Catálogo de servicios de todos los agentes del negocio (sin repetir) */
  function catalog() {
    const o = org(); const seen = new Map();
    S._db().all('agents').filter((a) => a.organization_id === o.id).forEach((a) => (a.services || []).forEach((s) => {
      if (s && s.name && !seen.has(s.name.toLowerCase())) seen.set(s.name.toLowerCase(), { name: s.name, price: s.price, duration_min: s.duration_min });
    }));
    return [...seen.values()];
  }

  async function enrich(rows) {
    const contacts = await contactsRepo.list();
    const byId = Object.fromEntries(contacts.map((c) => [c.id, c]));
    const agents = Object.fromEntries(S._db().all('agents').map((a) => [a.id, a]));
    const { tz } = settings();
    return rows.map((r) => {
      const c = byId[r.contact_id] || {};
      const l = local(Date.parse(r.starts_at), tz); const e = local(Date.parse(r.ends_at), tz);
      return { ...r, contact_name: c.name || 'Cliente', contact_phone: c.phone || '', agent_name: (agents[r.agent_id] || {}).name || (r.agent_id ? 'Agente' : 'Equipo'), date: l.date, time: l.time, end_time: e.time, source: r.agent_id ? 'IA' : 'Manual' };
    });
  }

  async function findOrCreateContact(name, phone, service) {
    const d = digits(phone).slice(-9);
    const list = await contactsRepo.list();
    const found = list.find((c) => digits(c.phone).endsWith(d));
    if (found) {
      if (!['appointment', 'customer'].includes(found.stage)) await contactsRepo.update(found.id, { stage: 'appointment', interest: found.interest || service });
      return found;
    }
    return contactsRepo.create({ name: name.trim(), phone: phone.trim(), email: '', interest: service, stage: 'appointment', value: 0, score: 0, summary: '', source: 'Agenda (manual)', notes: '' });
  }

  V.services.appointments = {
    STATUS, ACTIVE, catalog, settings, local, addDays, weekday,
    today() { return local(Date.now(), settings().tz).date; },

    async list() { return enrich((await repo.list()).sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at))); },

    async create(d) {
      const errors = {};
      if (!d.name || d.name.trim().length < 2) errors.name = 'Indica el nombre del cliente.';
      if (digits(d.phone).length < 8) errors.phone = 'Teléfono no válido. Ej. +34 600 000 000.';
      if (!d.service || !d.service.trim()) errors.service = 'Indica el servicio.';
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date || '')) errors.date = 'Elige la fecha.';
      if (!/^\d{2}:\d{2}$/.test(d.time || '')) errors.time = 'Elige la hora.';
      const dur = Number(d.duration_min);
      if (!(dur >= 5 && dur <= 600)) errors.duration_min = 'Duración entre 5 y 600 minutos.';
      if (d.price !== '' && d.price !== undefined && d.price !== null && !(Number(d.price) >= 0)) errors.price = 'Precio no válido.';
      if (Object.keys(errors).length) { const e = new V.ServiceError('Revisa los campos marcados.', 'validation'); e.fields = errors; throw e; }
      const { tz } = settings();
      const start = localToUtc(d.date, d.time, tz); const end = start + dur * 60000;
      const clash = (await repo.list()).find((a) => ACTIVE.includes(a.status) && Date.parse(a.starts_at) < end && Date.parse(a.ends_at) > start);
      if (clash) { const e = new V.ServiceError('Ya hay una cita en ese horario.', 'validation'); e.fields = { time: `Ocupado: ${local(Date.parse(clash.starts_at), tz).time}–${local(Date.parse(clash.ends_at), tz).time}.` }; throw e; }
      const contact = await findOrCreateContact(d.name, d.phone, d.service.trim());
      const rec = await repo.create({
        agent_id: null, contact_id: contact.id, service: d.service.trim().slice(0, 120),
        price: d.price === '' || d.price === undefined || d.price === null ? null : Number(d.price),
        starts_at: new Date(start).toISOString(), ends_at: new Date(end).toISOString(), status: 'confirmada', notes: (d.notes || '').trim() || null,
      });
      S._audit('appointment.create', `${d.service} · ${d.date} ${d.time}`, rec.organization_id);
      return rec;
    },

    async setStatus(id, status) {
      if (!STATUS[status]) throw new V.ServiceError('Estado no válido.');
      const a = await repo.get(id);
      if (!a) throw new V.ServiceError('Cita no encontrada en tu organización.');
      const rec = await repo.update(id, { status });
      if (status === 'completada' && a.contact_id) {
        const c = await contactsRepo.get(a.contact_id);
        if (c && c.stage !== 'customer') await contactsRepo.update(c.id, { stage: 'customer', value: Number(c.value || 0) + Number(a.price || 0) });
      }
      S._audit(`appointment.${status}`, a.service, a.organization_id);
      return rec;
    },

    toCSV(rows) {
      return V.utils.toCSV(rows, [
        { label: 'Fecha', key: 'date' }, { label: 'Hora', key: 'time' }, { label: 'Fin', key: 'end_time' },
        { label: 'Cliente', key: 'contact_name' }, { label: 'Teléfono', key: 'contact_phone' }, { label: 'Servicio', key: 'service' },
        { label: 'Precio', key: 'price' }, { label: 'Estado', value: (r) => (STATUS[r.status] || {}).label }, { label: 'Origen', key: 'source' }, { label: 'Notas', key: 'notes' },
      ]);
    },
  };
})(window.Vestra);
