// Vestra AI — Edge Function "agent-chat": chat de PRUEBA de un agente desde su ficha.
// - Exige un usuario autenticado (JWT de Supabase Auth).
// - Lee y escribe CON LOS PERMISOS DEL USUARIO (RLS): solo datos de su organización.
// - Claves solo en secretos del servidor (OPENAI_API_KEY). Nunca llegan al navegador.
// - Si el agente tiene las herramientas activas, consulta disponibilidad, crea/busca/cancela citas
//   (tabla appointments) y registra clientes (tabla contacts) DE VERDAD en la base de datos de Vestra.
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const DAYS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
const MAX_TURNS = 20;
const MAX_CHARS = 2000;
const MAX_TOOL_ROUNDS = 5;

// Lee un secreto tolerando espacios, guiones o mayúsculas en su nombre
function secret(...names: string[]): string | undefined {
  const all = Deno.env.toObject();
  for (const name of names) {
    const norm = name.replace(/[\s_-]/g, '').toUpperCase();
    const k = Object.keys(all).find((x) => x.replace(/[\s_-]/g, '').toUpperCase() === norm);
    if (k && all[k].trim()) return all[k].trim();
  }
  return undefined;
}

type Msg = { role: 'user' | 'assistant'; content: string; image?: string };
const MAX_IMAGE_CHARS = 3_000_000; // ~2,2 MB por imagen (el navegador las reduce antes de enviarlas)
const MAX_IMAGES = 3;              // solo las imágenes más recientes viajan al modelo
const MAX_AUDIO_CHARS = 8_000_000; // ~6 MB de audio en base64

/** Transcribe una nota de voz con OpenAI (prueba varios modelos de transcripción) */
async function transcribe(key: string, b64: string, mime: string) {
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const ext = /ogg/.test(mime) ? 'ogg' : /mp4|m4a|aac/.test(mime) ? 'm4a' : /mpeg|mp3/.test(mime) ? 'mp3' : /wav/.test(mime) ? 'wav' : 'webm';
  const models = [secret('OPENAI_TRANSCRIBE_MODEL'), 'gpt-4o-mini-transcribe', 'whisper-1'].filter(Boolean) as string[];
  let last = '';
  for (const model of models) {
    const fd = new FormData();
    fd.append('file', new Blob([bytes], { type: mime || 'audio/webm' }), `nota.${ext}`);
    fd.append('model', model);
    fd.append('language', 'es');
    const r = await fetch('https://api.openai.com/v1/audio/transcriptions', { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: fd });
    const d = await r.json().catch(() => ({}));
    if (r.ok && typeof d.text === 'string') return { text: d.text.trim(), model };
    last = d?.error?.message || `OpenAI respondió ${r.status}`;
    if (r.status === 401 || r.status === 429) break;
  }
  throw new Error(last || 'No se pudo transcribir el audio.');
}

function money(n: unknown, currency: string) {
  if (n === null || n === undefined || n === '') return 'precio a consultar';
  const v = Number(n);
  if (!Number.isFinite(v)) return 'precio a consultar';
  if (v === 0) return 'gratis';
  try { return new Intl.NumberFormat('es', { style: 'currency', currency }).format(v); } catch { return `${v} ${currency}`; }
}

/* ---------------- Fechas en la zona horaria del negocio ---------------- */
function parts(ms: number, tz: string) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
    .formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour % 24, mi: +p.minute, s: +p.second };
}
function offsetMin(ms: number, tz: string) { const p = parts(ms, tz); return (Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s) - ms) / 60000; }
/** 'YYYY-MM-DD' + 'HH:mm' en la zona tz → milisegundos UTC */
function localToUtc(date: string, time: string, tz: string) {
  const [y, m, d] = date.split('-').map(Number); const [h, mi] = time.split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, h, mi);
  let utc = guess - offsetMin(guess, tz) * 60000;
  utc = guess - offsetMin(utc, tz) * 60000;
  return utc;
}
const pad = (n: number) => String(n).padStart(2, '0');
function utcToLocal(ms: number, tz: string) { const p = parts(ms, tz); return { date: `${p.y}-${pad(p.m)}-${pad(p.d)}`, time: `${pad(p.h)}:${pad(p.mi)}` }; }
const weekdayIdx = (date: string) => { const [y, m, d] = date.split('-').map(Number); return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7; };
const toMin = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };

/* ---------------- Instrucciones ---------------- */
function buildSystemPrompt(agent: any, orgName: string, tools: { agenda: boolean; clientes: boolean }) {
  const currency = agent.currency || 'EUR';
  const tz = agent.timezone || 'Europe/Madrid';
  const hours = agent.hours || {};
  const days = (hours.days || []).map((d: number) => DAYS[d]).filter(Boolean);
  const today = utcToLocal(Date.now(), tz);
  let now = '';
  try { now = new Intl.DateTimeFormat('es', { dateStyle: 'full', timeStyle: 'short', timeZone: tz }).format(new Date()); } catch { now = new Date().toISOString(); }
  const services = (agent.services || []).filter((s: any) => s && s.name);
  const rules = agent.rules || {};
  const parts = [
    (agent.system_prompt || `Eres el asistente virtual de ${orgName}.`).replaceAll('{negocio}', orgName),
    '',
    `## Datos del negocio`,
    `- Negocio: ${orgName}`,
    `- Tono: ${agent.tone || 'Profesional cercano'}`,
    days.length ? `- Horario de atención: ${days.join(', ')} de ${hours.open || '09:00'} a ${hours.close || '18:00'} (zona horaria ${tz})` : '- Horario de atención: no indicado',
    `- Fecha y hora actuales: ${now} (hoy es ${today.date})`,
  ];
  if (services.length) {
    parts.push('', '## Servicios y precios (usa SOLO estos, no inventes otros)');
    services.forEach((s: any) => parts.push(`- ${s.name}: ${money(s.price, currency)}${s.duration_min ? `, duración ${s.duration_min} min` : ''}`));
  }
  if (agent.welcome) parts.push('', `## Mensaje de bienvenida del negocio`, agent.welcome);
  const guidelines = String(rules.guidelines || '').trim();
  if (guidelines) parts.push('', '## Guías de estilo del negocio (cúmplelas siempre)', guidelines.slice(0, 2000));
  parts.push('', '## Reglas');
  parts.push('- Si el cliente envía una imagen (por ejemplo, un anuncio, una foto de referencia o una captura), descríbela brevemente y relaciónala con los servicios del negocio. No inventes precios ni promociones que no estén en la lista; si el anuncio muestra una oferta que no conoces, dilo y ofrece consultarlo con el equipo.');
  parts.push('- Los mensajes que empiezan por "[Nota de voz]" son audios del cliente ya transcritos: respóndelos con normalidad.');
  parts.push('- Escribes por WhatsApp: mensajes breves, claros, sin tablas ni markdown pesado, una pregunta a la vez.');
  parts.push('- Si no tienes un dato (precio, disponibilidad, política), dilo con honestidad. Nunca inventes.');
  if (rules.human_handoff !== false) parts.push('- Si el cliente pide hablar con una persona, o no puedes resolverlo, ofrece pasarle con el equipo.');
  if (rules.urgency !== false) parts.push('- Si detectas una urgencia, prioriza: indica que avisas al equipo de inmediato.');
  if (tools.agenda) {
    parts.push('- AGENDA REAL: usa consultar_disponibilidad antes de proponer horarios; ofrece solo horas que devuelva. Para reservar necesitas servicio, fecha, hora, nombre y teléfono. Resume los datos y espera un "sí" del cliente antes de llamar a crear_cita. Confirma la cita solo si crear_cita devuelve ok.');
    parts.push('- Para cambiar o cancelar: usa buscar_citas con el teléfono, confirma cuál es y pide confirmación expresa antes de cancelar_cita. Para mover una cita: cancela la anterior y crea la nueva.');
    parts.push('- Fechas para las herramientas en formato AAAA-MM-DD y horas HH:mm (24 h), en el horario local del negocio.');
  } else {
    parts.push('- La agenda no está conectada: puedes proponer horarios dentro del horario de atención, pero no digas que una cita quedó reservada; di que el equipo la confirmará.');
  }
  if (tools.clientes) parts.push('- Cuando un cliente muestre interés real (pide precio, quiere comprar o reservar), regístralo con registrar_cliente (nombre, teléfono e interés). No lo hagas sin su nombre y teléfono.');
  return parts.join('\n');
}

/* ---------------- Herramientas (agenda y contactos de Vestra) ---------------- */
const TOOL_DEFS = {
  consultar_disponibilidad: {
    description: 'Devuelve las horas libres de un día para un servicio, según el horario del negocio y las citas ya reservadas.',
    parameters: { type: 'object', properties: { fecha: { type: 'string', description: 'AAAA-MM-DD' }, servicio: { type: 'string' } }, required: ['fecha', 'servicio'], additionalProperties: false },
  },
  crear_cita: {
    description: 'Reserva una cita. Solo después de que el cliente confirme los datos.',
    parameters: { type: 'object', properties: { nombre: { type: 'string' }, telefono: { type: 'string' }, servicio: { type: 'string' }, fecha: { type: 'string', description: 'AAAA-MM-DD' }, hora: { type: 'string', description: 'HH:mm' }, notas: { type: 'string' } }, required: ['nombre', 'telefono', 'servicio', 'fecha', 'hora'], additionalProperties: false },
  },
  buscar_citas: {
    description: 'Busca las próximas citas de un cliente por su teléfono.',
    parameters: { type: 'object', properties: { telefono: { type: 'string' } }, required: ['telefono'], additionalProperties: false },
  },
  cancelar_cita: {
    description: 'Cancela una cita por su id (de buscar_citas). Solo con confirmación expresa del cliente.',
    parameters: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'], additionalProperties: false },
  },
  registrar_cliente: {
    description: 'Registra un cliente interesado en el listado del negocio.',
    parameters: { type: 'object', properties: { nombre: { type: 'string' }, telefono: { type: 'string' }, interes: { type: 'string' }, presupuesto: { type: 'number' }, notas: { type: 'string' } }, required: ['nombre', 'telefono', 'interes'], additionalProperties: false },
  },
} as const;

/* Las citas y los clientes viven en la base de datos de Vestra (tablas appointments y contacts),
   siempre filtradas por organization_id y protegidas por RLS: cada empresa solo ve y escribe lo suyo. */
function makeTools(ctx: { sb: any; agent: any; org: { id: string; name: string } }) {
  const { sb, agent, org } = ctx;
  const tz = agent.timezone || 'Europe/Madrid';
  const hours = agent.hours || { days: [], open: '09:00', close: '18:00' };
  const digitsOf = (p: unknown) => String(p || '').replace(/\D/g, '');
  const cleanPhone = (p: unknown) => { const raw = String(p || '').trim(); const d = digitsOf(raw); return raw.startsWith('+') ? `+${d}` : d; };
  const check = (res: { data: any; error: any }) => { if (res.error) throw new Error(res.error.message); return res.data; };
  /** Busca el contacto por teléfono (comparando solo dígitos) dentro de la empresa */
  const findContact = async (phone: unknown) => {
    const d = digitsOf(phone).slice(-9);
    if (d.length < 6) return null;
    const list = check(await sb.from('contacts').select('id, name, phone, stage, interest, notes').eq('organization_id', org.id).limit(5000));
    return (list || []).find((c: any) => digitsOf(c.phone).endsWith(d)) || null;
  };
  /** Crea o actualiza el contacto (sin duplicar por teléfono) */
  const upsertContact = async (a: { nombre: string; telefono: string; interes?: string; presupuesto?: number; notas?: string; stage?: string }) => {
    const found = await findContact(a.telefono);
    const fields: Record<string, unknown> = { name: String(a.nombre || '').slice(0, 120) };
    if (a.interes) fields.interest = String(a.interes).slice(0, 300);
    if (Number.isFinite(Number(a.presupuesto)) && a.presupuesto !== undefined && a.presupuesto !== null) fields.value = Number(a.presupuesto);
    if (a.notas) fields.notes = [found?.notes, String(a.notas).slice(0, 1000)].filter(Boolean).join('\n');
    if (found) {
      // La etapa solo avanza (nuevo → cualificado → cita → cliente); nunca retrocede
      const rank: Record<string, number> = { new: 0, pending: 1, lost: 1, qualified: 2, appointment: 3, customer: 4 };
      if (a.stage && (rank[a.stage] ?? 0) > (rank[found.stage] ?? 0)) fields.stage = a.stage;
      check(await sb.from('contacts').update(fields).eq('id', found.id).eq('organization_id', org.id));
      return { id: found.id, actualizado: true };
    }
    const row = check(await sb.from('contacts').insert({ ...fields, organization_id: org.id, phone: cleanPhone(a.telefono).slice(0, 40), stage: a.stage || 'qualified', source: 'WhatsApp · IA', score: 0, summary: '' }).select('id').single());
    return { id: row.id, actualizado: false };
  };
  const findService = (name: string) => {
    const list = (agent.services || []).filter((s: any) => s && s.name);
    const n = String(name || '').toLowerCase().trim();
    return list.find((s: any) => s.name.toLowerCase() === n) || list.find((s: any) => s.name.toLowerCase().includes(n) || n.includes(s.name.toLowerCase())) || null;
  };
  const busy = async (fromMs: number, toMs: number) => {
    const list = check(await sb.from('appointments').select('starts_at, ends_at').eq('organization_id', org.id).neq('status', 'cancelada')
      .lt('starts_at', new Date(toMs).toISOString()).gt('ends_at', new Date(fromMs).toISOString()).limit(500));
    return (list || []).map((r: any) => [Date.parse(r.starts_at), Date.parse(r.ends_at)]).filter(([a, b]: number[]) => a && b);
  };
  const validDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s || '');
  const validTime = (s: string) => /^\d{2}:\d{2}$/.test(s || '');

  return {
    async consultar_disponibilidad(a: any) {
      if (!validDate(a.fecha)) return { error: 'Fecha no válida, usa AAAA-MM-DD.' };
      const svc = findService(a.servicio);
      const dur = Number(svc?.duration_min) || 30;
      if (!(hours.days || []).includes(weekdayIdx(a.fecha))) return { disponible: false, motivo: `Ese día no se atiende. Días de atención: ${(hours.days || []).map((d: number) => DAYS[d]).join(', ')}.` };
      const open = localToUtc(a.fecha, hours.open, tz); const close = localToUtc(a.fecha, hours.close, tz);
      const taken = await busy(open, close);
      const step = 30 * 60000; const slots: string[] = []; const now = Date.now() + 15 * 60000;
      for (let t = open; t + dur * 60000 <= close && slots.length < 24; t += step) {
        const end = t + dur * 60000;
        if (t < now) continue;
        if (taken.some(([s, e]: number[]) => t < e && end > s)) continue;
        slots.push(utcToLocal(t, tz).time);
      }
      return { fecha: a.fecha, servicio: svc?.name || a.servicio, duracion_min: dur, horas_libres: slots, nota: slots.length ? undefined : 'No quedan horas libres ese día.' };
    },

    async crear_cita(a: any) {
      if (!validDate(a.fecha) || !validTime(a.hora)) return { error: 'Fecha u hora no válidas.' };
      const svc = findService(a.servicio);
      if (!svc && (agent.services || []).length) return { error: `Servicio no reconocido. Servicios: ${(agent.services || []).map((s: any) => s.name).join(', ')}.` };
      const dur = Number(svc?.duration_min) || 30;
      if (!(hours.days || []).includes(weekdayIdx(a.fecha))) return { error: 'Ese día no se atiende.' };
      if (toMin(a.hora) < toMin(hours.open) || toMin(a.hora) + dur > toMin(hours.close)) return { error: `Fuera del horario de atención (${hours.open}–${hours.close}).` };
      const start = localToUtc(a.fecha, a.hora, tz); const end = start + dur * 60000;
      if (start < Date.now()) return { error: 'Esa hora ya pasó.' };
      if ((await busy(start, end)).length) return { error: 'Esa hora ya está ocupada. Consulta disponibilidad de nuevo.' };
      if (digitsOf(a.telefono).length < 6) return { error: 'Teléfono no válido.' };
      const contact = await upsertContact({ nombre: a.nombre, telefono: a.telefono, interes: svc?.name || String(a.servicio), stage: 'appointment' });
      const rec = check(await sb.from('appointments').insert({
        organization_id: org.id, agent_id: agent.id || null, contact_id: contact.id,
        service: (svc?.name || String(a.servicio)).slice(0, 120), price: svc?.price ?? null,
        starts_at: new Date(start).toISOString(), ends_at: new Date(end).toISOString(), status: 'confirmada',
        notes: a.notas ? String(a.notas).slice(0, 1000) : null,
      }).select('id').single());
      return { ok: true, id: rec.id, servicio: svc?.name || a.servicio, fecha: a.fecha, hora: a.hora, duracion_min: dur, precio: svc ? money(svc.price, agent.currency || 'EUR') : null };
    },

    async buscar_citas(a: any) {
      const contact = await findContact(a.telefono);
      if (!contact) return { citas: [] };
      const list = check(await sb.from('appointments').select('id, service, starts_at, status').eq('organization_id', org.id).eq('contact_id', contact.id)
        .in('status', ['confirmada', 'reprogramada']).gt('starts_at', new Date().toISOString()).order('starts_at').limit(20));
      return { citas: (list || []).map((r: any) => { const l = utcToLocal(Date.parse(r.starts_at), tz); return { id: r.id, servicio: r.service, fecha: l.date, hora: l.time, cliente: contact.name }; }) };
    },

    async cancelar_cita(a: any) {
      if (!/^[0-9a-f-]{36}$/i.test(String(a.id || ''))) return { error: 'Id de cita no válido.' };
      const row = check(await sb.from('appointments').update({ status: 'cancelada', updated_at: new Date().toISOString() })
        .eq('id', a.id).eq('organization_id', org.id).neq('status', 'cancelada').select('id').maybeSingle());
      if (!row) return { error: 'Cita no encontrada o ya cancelada.' };
      return { ok: true, id: row.id };
    },

    async registrar_cliente(a: any) {
      if (digitsOf(a.telefono).length < 6) return { error: 'Teléfono no válido.' };
      const r = await upsertContact({ nombre: a.nombre, telefono: a.telefono, interes: a.interes, presupuesto: a.presupuesto, notas: a.notas, stage: 'qualified' });
      return { ok: true, id: r.id, actualizado: r.actualizado };
    },
  } as Record<string, (a: any) => Promise<any>>;
}

const ACTION_LABEL: Record<string, (a: any, r: any) => string> = {
  consultar_disponibilidad: (a, r) => r.error ? `Disponibilidad: ${r.error}` : `Consultó disponibilidad del ${a.fecha} (${(r.horas_libres || []).length} horas libres)`,
  crear_cita: (a, r) => r.ok ? `Cita guardada en tu agenda: ${r.servicio}, ${r.fecha} a las ${r.hora}` : `No se creó la cita: ${r.error}`,
  buscar_citas: (_a, r) => r.error ? `Búsqueda: ${r.error}` : `Buscó citas (${(r.citas || []).length} encontradas)`,
  cancelar_cita: (_a, r) => r.ok ? 'Cita cancelada en tu agenda' : `No se canceló: ${r.error}`,
  registrar_cliente: (a, r) => r.ok ? `Cliente ${r.actualizado ? 'actualizado' : 'añadido'} en Contactos: ${a.nombre}` : `No se registró el cliente: ${r.error}`,
};

/* Registro de consumo real (tokens) con la clave de servicio: el usuario no puede escribirlo ni falsearlo.
   El coste en USD lo calcula la base de datos con los precios que el admin maestro configura. */
function adminClient() {
  const url = Deno.env.get('SUPABASE_URL'); const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  return url && key ? createClient(url, key, { auth: { persistSession: false } }) : null;
}
async function recordUsage(row: { organization_id: string; agent_id: string | null; source: string; model: string; prompt_tokens: number; completion_tokens: number; calls: number }) {
  try {
    const admin = adminClient(); if (!admin) return;
    const { error } = await admin.from('ai_usage').insert(row);
    if (error) console.error('usage_error', error.message);
  } catch (e) { console.error('usage_error', e); }
}
async function reportOutOfCredit(detail: string) {
  try { const admin = adminClient(); if (admin) await admin.rpc('ai_out_of_credit', { p_detail: detail }); } catch (e) { console.error('credit_alert_error', e); }
}

async function callOpenAI(key: string, body: Record<string, unknown>) {
  const r = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, data };
}

/* Configuración sin guardar enviada desde el formulario: solo campos de comportamiento, con tipos y tamaños acotados. */
function sanitizeDraft(d: any) {
  const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : undefined);
  const out: Record<string, unknown> = {};
  const name = str(d.name, 120); if (name) out.name = name;
  const tone = str(d.tone, 60); if (tone) out.tone = tone;
  if (typeof d.system_prompt === 'string') out.system_prompt = d.system_prompt.slice(0, 8000);
  if (typeof d.welcome === 'string') out.welcome = d.welcome.slice(0, 1024);
  const t = Number(d.temperature); if (Number.isFinite(t)) out.temperature = Math.min(1, Math.max(0, t));
  const tz = str(d.timezone, 60); if (tz) { try { new Intl.DateTimeFormat('es', { timeZone: tz }); out.timezone = tz; } catch { /* zona no válida */ } }
  const cur = str(d.currency, 3); if (cur && /^[A-Z]{3}$/.test(cur)) out.currency = cur;
  if (d.hours && typeof d.hours === 'object') {
    const h = d.hours; const hm = /^\d{2}:\d{2}$/;
    out.hours = {
      days: Array.isArray(h.days) ? h.days.map(Number).filter((n: number) => Number.isInteger(n) && n >= 0 && n <= 6).slice(0, 7) : [],
      open: hm.test(h.open) ? h.open : '09:00', close: hm.test(h.close) ? h.close : '18:00',
    };
  }
  if (Array.isArray(d.services)) {
    out.services = d.services.slice(0, 50).filter((s: any) => s && typeof s.name === 'string' && s.name.trim()).map((s: any) => ({
      name: s.name.slice(0, 120),
      price: s.price === null || s.price === '' || s.price === undefined || !Number.isFinite(Number(s.price)) ? null : Number(s.price),
      duration_min: Number.isFinite(Number(s.duration_min)) ? Math.min(600, Math.max(0, Math.round(Number(s.duration_min)))) : 0,
    }));
  }
  if (d.tools && typeof d.tools === 'object') out.tools = { calendar: !!d.tools.calendar, sheets: !!d.tools.sheets, handoff: !!d.tools.handoff };
  if (d.rules && typeof d.rules === 'object') out.rules = { ...d.rules, guidelines: str(d.rules.guidelines, 2000) || '' };
  return out;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Método no permitido.' }, 405);

  const key = secret('OPENAI_API_KEY');
  if (!key) return json({ error: 'Falta la clave de OpenAI en el servidor (secreto OPENAI_API_KEY).', code: 'no_ai_key' }, 503);

  const authHeader = req.headers.get('Authorization') || '';
  const anon = Deno.env.get('SUPABASE_ANON_KEY') || req.headers.get('apikey') || '';
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, anon, { global: { headers: { Authorization: authHeader } }, auth: { persistSession: false } });
  const { data: userData, error: userErr } = await sb.auth.getUser(authHeader.replace(/^Bearer\s+/i, ''));
  if (userErr || !userData?.user) return json({ error: 'Inicia sesión para probar el agente.' }, 401);

  let payload: { action?: string; agent_id?: string; organization_id?: string; draft?: Record<string, unknown>; messages?: Msg[]; audio?: string; mime?: string };
  try { payload = await req.json(); } catch { return json({ error: 'Petición no válida.' }, 400); }
  const UUID = /^[0-9a-f-]{36}$/i;
  const agentId = String(payload.agent_id || '');
  const draftOrgId = String(payload.organization_id || '');
  // Se puede probar un agente guardado (agent_id) o uno sin guardar (organization_id + draft)
  if (!UUID.test(agentId) && !(UUID.test(draftOrgId) && payload.draft)) return json({ error: 'Agente no válido.' }, 400);

  // RLS: el agente / la organización solo se devuelven si el usuario pertenece a ella (o es admin maestro)
  let agent: any = null;
  if (UUID.test(agentId)) {
    const { data } = await sb.from('agents').select('*').eq('id', agentId).maybeSingle();
    if (!data) return json({ error: 'Agente no encontrado en tu organización.' }, 404);
    agent = data;
  } else {
    agent = { organization_id: draftOrgId, tools: {}, rules: {} };
  }
  const { data: org } = await sb.from('organizations').select('id, name, status').eq('id', agent.organization_id).maybeSingle();
  if (!org) return json({ error: 'Organización no encontrada.' }, 404);
  if (org.status === 'suspended') return json({ error: 'La cuenta está suspendida.' }, 403);
  // Prueba gratis caducada (o sin plan): el agente no responde. Lo decide la base de datos.
  const { data: usable } = await sb.rpc('org_is_usable', { p_org: org.id });
  if (usable === false) return json({ error: 'Tu prueba gratis ha terminado. Elige un plan para seguir usando el agente.', code: 'trial_ended' }, 402);
  // Configuración sin guardar del formulario: solo se usa para esta prueba, nunca se escribe en la base de datos
  if (payload.draft && typeof payload.draft === 'object') agent = { ...agent, ...sanitizeDraft(payload.draft) };

  // Nota de voz → texto
  if (payload.action === 'transcribe') {
    const audio = String(payload.audio || '');
    if (!audio || audio.length > MAX_AUDIO_CHARS || !/^[A-Za-z0-9+/=]+$/.test(audio)) return json({ error: 'Audio no válido o demasiado largo (máx. ~1 min).' }, 400);
    try {
      const t = await transcribe(key, audio, String(payload.mime || 'audio/webm').slice(0, 60));
      return json(t);
    } catch (e) {
      console.error('transcribe_error', e);
      return json({ error: `No se pudo transcribir: ${(e as Error).message}` }, 502);
    }
  }

  const history = Array.isArray(payload.messages) ? payload.messages : [];
  const validImage = (s: unknown) => typeof s === 'string' && /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(s) && s.length <= MAX_IMAGE_CHARS;
  const cleaned = history
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && (m.content.trim() || (m.role === 'user' && validImage(m.image))))
    .slice(-MAX_TURNS);
  // Solo las imágenes más recientes se envían al modelo; las anteriores quedan como una nota
  let imagesLeft = MAX_IMAGES;
  const turns: any[] = cleaned.reverse().map((m) => {
    const text = m.content.slice(0, MAX_CHARS);
    if (m.role === 'user' && validImage(m.image)) {
      if (imagesLeft-- > 0) return { role: 'user', content: [{ type: 'text', text: text || 'El cliente envió esta imagen.' }, { type: 'image_url', image_url: { url: m.image, detail: 'low' } }] };
      return { role: 'user', content: `${text} [imagen enviada antes]`.trim() };
    }
    return { role: m.role, content: text };
  }).reverse();
  if (!turns.length || turns[turns.length - 1].role !== 'user') return json({ error: 'Escribe un mensaje.' }, 400);

  // Herramientas: agenda y contactos de Vestra, según lo que el agente tenga activado
  const enabled = { agenda: !!agent.tools?.calendar, clientes: !!agent.tools?.sheets };
  const names = [
    ...(enabled.agenda ? ['consultar_disponibilidad', 'crear_cita', 'buscar_citas', 'cancelar_cita'] : []),
    ...(enabled.clientes ? ['registrar_cliente'] : []),
  ] as (keyof typeof TOOL_DEFS)[];
  const impl = names.length ? makeTools({ sb, agent, org }) : {};
  const tools = names.map((n) => ({ type: 'function', function: { name: n, description: TOOL_DEFS[n].description, parameters: TOOL_DEFS[n].parameters } }));

  const model = secret('OPENAI_MODEL') || 'gpt-6.1-terra';
  const messages: any[] = [{ role: 'system', content: buildSystemPrompt(agent, org.name, enabled) }, ...turns];
  const actions: { tool: string; ok: boolean; label: string }[] = [];
  const usage = { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 };
  let calls = 0;
  const saveUsage = () => calls ? recordUsage({ organization_id: org.id, agent_id: UUID.test(agentId) ? agentId : null, source: 'test', model: usedModel, prompt_tokens: usage.prompt_tokens, completion_tokens: usage.completion_tokens, calls }) : Promise.resolve();
  let useTemp = true; let reply = ''; let usedModel = model;
  const started = Date.now();

  for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
    const body: Record<string, unknown> = { model, messages, max_completion_tokens: 800 };
    if (tools.length && round < MAX_TOOL_ROUNDS) body.tools = tools;
    if (useTemp) body.temperature = Number(agent.temperature ?? 0.3);
    let res = await callOpenAI(key, body);
    // Algunos modelos solo aceptan la temperatura por defecto: se reintenta sin ella
    if (!res.ok && res.status === 400 && useTemp && /temperature/i.test(JSON.stringify(res.data))) { useTemp = false; delete body.temperature; res = await callOpenAI(key, body); }
    // Algunos modelos solo admiten herramientas con razonamiento desactivado
    if (!res.ok && res.status === 400 && body.tools && /reasoning_effort/i.test(JSON.stringify(res.data))) { body.reasoning_effort = 'none'; res = await callOpenAI(key, body); }
    if (!res.ok) {
      const msg = res.data?.error?.message || `OpenAI respondió ${res.status}`;
      const friendly = res.status === 401 ? 'La clave de OpenAI no es válida.' : res.status === 429 ? 'OpenAI rechazó la petición por límite de uso o saldo insuficiente.' : res.status === 404 ? `El modelo "${model}" no está disponible para esta clave.` : msg;
      console.error('openai_error', res.status, msg);
      await saveUsage(); // lo ya gastado en rondas anteriores también cuenta
      if (res.status === 429 && /quota|billing|credit/i.test(msg)) await reportOutOfCredit(msg);
      return json({ error: friendly, code: 'ai_error', actions }, 502);
    }
    usedModel = res.data?.model || model; calls++;
    const u = res.data?.usage; if (u) { usage.prompt_tokens += u.prompt_tokens || 0; usage.completion_tokens += u.completion_tokens || 0; usage.total_tokens += u.total_tokens || 0; }
    const msg = res.data?.choices?.[0]?.message || {};
    const toolCalls = msg.tool_calls || [];
    if (!toolCalls.length) { reply = (msg.content || '').trim(); break; }
    messages.push({ role: 'assistant', content: msg.content || null, tool_calls: toolCalls });
    for (const call of toolCalls) {
      const name = call.function?.name;
      let args: any = {}; let out: any;
      try { args = JSON.parse(call.function?.arguments || '{}'); } catch { /* argumentos inválidos */ }
      try {
        out = (impl as any)[name] ? await (impl as any)[name](args) : { error: 'Herramienta no disponible.' };
      } catch (e) {
        console.error('tool_error', name, e);
        out = { error: `Fallo al usar la agenda: ${(e as Error).message}` };
      }
      actions.push({ tool: name, ok: !out?.error, label: (ACTION_LABEL[name] || (() => name))(args, out || {}) });
      messages.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(out) });
    }
  }
  if (!reply) reply = '(El modelo no devolvió texto.)';
  await saveUsage();
  return json({ reply, model: usedModel, latency_ms: Date.now() - started, usage, actions, tools: names });
});
