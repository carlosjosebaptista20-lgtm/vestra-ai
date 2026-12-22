// Vestra AI — Edge Function "agent-chat": el cerebro de los agentes.
// 1) Chat de PRUEBA desde la ficha del agente (usuario autenticado).
// 2) Webhook de Meta (WhatsApp Cloud API, Messenger e Instagram): recibe mensajes y responde con el agente de la línea.
//    Requiere "Verify JWT" DESACTIVADO en esta función (Meta no envía sesión); cada petición se valida aquí:
//    las del panel con la sesión del usuario, las de Meta con la firma X-Hub-Signature-256 (META_APP_SECRET).
// 3) Acciones del panel: conectar una línea de WhatsApp (wa_connect) o de Messenger / Instagram (meta_connect)
//    y enviar los mensajes del operador por el canal de la conversación (wa_send).
// - El chat de prueba exige un usuario autenticado (JWT de Supabase Auth).
// - Lee y escribe CON LOS PERMISOS DEL USUARIO (RLS): solo datos de su organización.
// - Claves solo en secretos del servidor (AGENTE_KEY, o OPENAI_API_KEY). Nunca llegan al navegador.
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

// Clave de OpenAI: la vigente está en el secreto AGENTE_KEY (2026-12-22); OPENAI_API_KEY queda como respaldo.
// Para cambiarla, edita AGENTE_KEY en Supabase → Edge Functions → Secrets.
const openaiKey = () => [secret('AGENTE_KEY'), secret('OPENAI_API_KEY')].find((k) => k?.startsWith('sk-'));

type Msg ={ role: 'user' | 'assistant'; content: string; image?: string };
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
    `- Idioma: responde siempre en el idioma en que te escribe el cliente (español, inglés, ruso, turco, portugués…). Si cambia de idioma, cambia tú también. Los datos del negocio pueden estar en español: tradúcelos al responder.`,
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
function makeTools(ctx: { sb: any; agent: any; org: { id: string; name: string }; contactId?: string }) {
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
    const hit = (list || []).find((c: any) => c.phone && digitsOf(c.phone).endsWith(d));
    if (hit) return hit;
    // Cliente de Messenger / Instagram sin teléfono: el número que da se guarda en SU ficha (no se duplica el contacto)
    const current = ctx.contactId ? (list || []).find((c: any) => c.id === ctx.contactId && !c.phone) : null;
    if (current) {
      check(await sb.from('contacts').update({ phone: cleanPhone(phone).slice(0, 40) }).eq('id', current.id).eq('organization_id', org.id));
      return { ...current, phone: cleanPhone(phone) };
    }
    return null;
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

  // ---- Webhook de Meta (WhatsApp). Meta no envía sesión: se verifica con el token de verificación y la firma.
  if (req.method === 'GET') {
    const u = new URL(req.url);
    if (u.searchParams.get('hub.mode') === 'subscribe') {
      const vt = secret('WHATSAPP_VERIFY_TOKEN');
      if (vt && u.searchParams.get('hub.verify_token') === vt) return new Response(u.searchParams.get('hub.challenge') || '', { status: 200 });
      return new Response('forbidden', { status: 403 });
    }
    return json({ error: 'Método no permitido.' }, 405);
  }
  if (req.method !== 'POST') return json({ error: 'Método no permitido.' }, 405);
  const sigHeader = req.headers.get('x-hub-signature-256');
  if (sigHeader) {
    const raw = new Uint8Array(await req.arrayBuffer());
    if (!(await validSignature(raw, sigHeader))) return new Response('invalid signature', { status: 401 });
    let body: any; try { body = JSON.parse(new TextDecoder().decode(raw)); } catch { return new Response('bad request', { status: 400 }); }
    // Se responde a Meta enseguida y se procesa en segundo plano (si no, Meta reintenta)
    const work = (body?.object === 'whatsapp_business_account' ? handleWhatsApp(body) : handleMetaMessaging(body)).catch((e) => console.error('webhook_error', e));
    const rt = (globalThis as any).EdgeRuntime;
    if (rt?.waitUntil) rt.waitUntil(work); else await work;
    return new Response('ok', { status: 200 });
  }

  const key = openaiKey();
  if (!key) return json({ error: 'Falta la clave de OpenAI en el servidor (secreto AGENTE_KEY).', code: 'no_ai_key' }, 503);

  const authHeader = req.headers.get('Authorization') || '';
  const anon = Deno.env.get('SUPABASE_ANON_KEY') || req.headers.get('apikey') || '';
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, anon, { global: { headers: { Authorization: authHeader } }, auth: { persistSession: false } });
  const { data: userData, error: userErr } = await sb.auth.getUser(authHeader.replace(/^Bearer\s+/i, ''));
  if (userErr || !userData?.user) return json({ error: 'Inicia sesión para probar el agente.' }, 401);

  let payload: { action?: string; agent_id?: string; organization_id?: string; draft?: Record<string, unknown>; messages?: Msg[]; audio?: string; mime?: string; [k: string]: unknown };
  try { payload = await req.json(); } catch { return json({ error: 'Petición no válida.' }, 400); }
  const UUID = /^[0-9a-f-]{36}$/i;

  // ---- Acciones de WhatsApp desde el panel (con la sesión del usuario)
  if (payload.action === 'wa_connect') return waConnect(sb, payload);
  if (payload.action === 'wa_send') return waSend(sb, payload);
  if (payload.action === 'meta_connect') return metaConnect(sb, payload);
  // ---- Equipo del panel maestro (solo el administrador propietario)
  if (payload.action === 'admin_invite') return adminInvite(userData.user.id, payload);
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
  const turns = buildTurns(history);
  if (!turns.length || turns[turns.length - 1].role !== 'user') return json({ error: 'Escribe un mensaje.' }, 400);

  const r = await runAgent({ key, sb, agent, org, turns, source: 'test', agentId: UUID.test(agentId) ? agentId : null });
  if (!r.ok) return json({ error: r.error, code: 'ai_error', actions: r.actions }, 502);
  return json({ reply: r.reply, model: r.model, latency_ms: r.latency_ms, usage: r.usage, actions: r.actions, tools: r.tools });
});

/* Historial del chat → mensajes para el modelo (texto acotado; solo las imágenes más recientes) */
function buildTurns(history: Msg[]) {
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
  return turns;
}

type AgentResult =
  | { ok: true; reply: string; model: string; latency_ms: number; usage: { prompt_tokens: number; completion_tokens: number; total_tokens: number }; actions: { tool: string; ok: boolean; label: string }[]; tools: string[] }
  | { ok: false; status: number; error: string; actions: { tool: string; ok: boolean; label: string }[] };

/* Ejecuta el agente: instrucciones + herramientas + OpenAI. Lo usan el chat de prueba y WhatsApp.
   `sb` es el cliente con el que actúan las herramientas: el del usuario (RLS) en la prueba, o el del servidor
   en WhatsApp. En ambos casos cada consulta va filtrada por organization_id = org.id. */
async function runAgent(o: { key: string; sb: any; agent: any; org: { id: string; name: string }; turns: any[]; source: 'test' | 'whatsapp'; agentId: string | null; extra?: string; contactId?: string }): Promise<AgentResult> {
  const { key, sb, agent, org, turns } = o;
  // Herramientas: agenda y contactos de Vestra, según lo que el agente tenga activado
  const enabled = { agenda: !!agent.tools?.calendar, clientes: !!agent.tools?.sheets };
  const names = [
    ...(enabled.agenda ? ['consultar_disponibilidad', 'crear_cita', 'buscar_citas', 'cancelar_cita'] : []),
    ...(enabled.clientes ? ['registrar_cliente'] : []),
  ] as (keyof typeof TOOL_DEFS)[];
  const impl = names.length ? makeTools({ sb, agent, org, contactId: o.contactId }) : {};
  const tools = names.map((n) => ({ type: 'function', function: { name: n, description: TOOL_DEFS[n].description, parameters: TOOL_DEFS[n].parameters } }));

  const model = secret('OPENAI_MODEL') || 'gpt-6.1-terra';
  const messages: any[] = [{ role: 'system', content: buildSystemPrompt(agent, org.name, enabled) + (o.extra ? `\n\n${o.extra}` : '') }, ...turns];
  const actions: { tool: string; ok: boolean; label: string }[] = [];
  const usage = { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 };
  let calls = 0;
  const saveUsage = () => calls ? recordUsage({ organization_id: org.id, agent_id: o.agentId, source: o.source, model: usedModel, prompt_tokens: usage.prompt_tokens, completion_tokens: usage.completion_tokens, calls }) : Promise.resolve();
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
      return { ok: false, status: res.status, error: friendly, actions };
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
  return { ok: true, reply, model: usedModel, latency_ms: Date.now() - started, usage, actions, tools: names };
}

/* =====================================================================================
   Canales de Meta: WhatsApp (Cloud API), Messenger e Instagram
   - Meta envía cada mensaje al webhook; la línea se identifica por phone_number_id (WhatsApp), page_id (Messenger)
     o ig_account_id (Instagram) → channels → organización.
   - Se guarda el contacto, la conversación y el mensaje en las tablas de Vestra (siempre con organization_id).
   - Si la conversación está en modo IA y la línea tiene un agente activo, el agente responde por WhatsApp.
   - El token de Meta de cada línea vive en channel_secrets (solo servidor). Nunca llega al navegador.
   ===================================================================================== */
const graphBase = () => `https://graph.facebook.com/${secret('META_GRAPH_VERSION') || 'v25.0'}`;
async function graph(path: string, token: string, body?: unknown) {
  const r = await fetch(`${graphBase()}/${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, data, error: data?.error?.message as string | undefined };
}
const digits = (s: unknown) => String(s || '').replace(/\D/g, '');

/** Firma de Meta: HMAC-SHA256 del cuerpo exacto con el App Secret (secreto META_APP_SECRET) */
//  Instagram con inicio de sesión de Instagram (sin página de Facebook) firma con la clave secreta de Instagram
//  de la app (secreto INSTAGRAM_APP_SECRET); se acepta cualquiera de las dos claves de la propia app.
async function validSignature(raw: Uint8Array, header: string) {
  if (!header.startsWith('sha256=')) return false;
  const given = header.slice(7).toLowerCase();
  for (const appSecret of [secret('META_APP_SECRET'), secret('INSTAGRAM_APP_SECRET')]) {
    if (!appSecret) continue;
    const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(appSecret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const mac = new Uint8Array(await crypto.subtle.sign('HMAC', k, raw));
    const hex = Array.from(mac, (b) => b.toString(16).padStart(2, '0')).join('');
    if (given.length !== hex.length) continue;
    let diff = 0; for (let i = 0; i < hex.length; i++) diff |= hex.charCodeAt(i) ^ given.charCodeAt(i);
    if (diff === 0) return true;
  }
  return false;
}

/** Instagram sin página de Facebook. Apps nuevas: "inicio de sesión unificado" → graph.facebook.com con el token de
 *  usuario del sistema y el ID de la cuenta de Instagram en la ruta. Tokens de "inicio de sesión de Instagram"
 *  (empiezan por IG) → graph.instagram.com. */
async function igGraph(path: string, token: string, body?: unknown) {
  const host = token.startsWith('IG') ? 'https://graph.instagram.com' : 'https://graph.facebook.com';
  const r = await fetch(`${host}/${secret('META_GRAPH_VERSION') || 'v25.0'}/${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, data, error: data?.error?.message as string | undefined };
}
/** Instagram conectado con su propio token (sin página): page_id vacío */
const igDirect = (channel: any) => channel.type === 'instagram' && !channel.page_id;

/** Descarga un archivo de WhatsApp (imagen / audio) con el token de la línea */
async function downloadMedia(mediaId: string, token: string, maxBytes: number) {
  const meta = await graph(encodeURIComponent(mediaId), token);
  if (!meta.ok || !meta.data?.url) throw new Error(meta.error || 'No se pudo obtener el archivo de WhatsApp.');
  if (Number(meta.data.file_size) > maxBytes) throw new Error('Archivo demasiado grande.');
  const r = await fetch(meta.data.url, { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) throw new Error(`Descarga fallida (${r.status}).`);
  const buf = new Uint8Array(await r.arrayBuffer());
  if (buf.length > maxBytes) throw new Error('Archivo demasiado grande.');
  let bin = ''; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return { b64: btoa(bin), mime: String(meta.data.mime_type || r.headers.get('content-type') || '').split(';')[0] };
}

const DELIVERY: Record<string, string> = { sent: 'sent', delivered: 'delivered', read: 'read', failed: 'failed' };
const CHANNEL_NAME: Record<string, string> = { whatsapp: 'WhatsApp', messenger: 'Messenger', instagram: 'Instagram' };
const CHANNEL_COLS = 'id, organization_id, number, status, type, phone_number_id, page_id, ig_account_id';
const MAX_TEXT: Record<string, number> = { whatsapp: 4096, messenger: 2000, instagram: 1000 };

function toB64(buf: Uint8Array) {
  let bin = ''; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(bin);
}
/** Archivo de Messenger / Instagram: Meta da una URL temporal que se descarga directamente */
async function fetchUrl(url: string, maxBytes: number) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Descarga fallida (${r.status}).`);
  if (Number(r.headers.get('content-length') || 0) > maxBytes) throw new Error('Archivo demasiado grande.');
  const buf = new Uint8Array(await r.arrayBuffer());
  if (buf.length > maxBytes) throw new Error('Archivo demasiado grande.');
  return { b64: toB64(buf), mime: String(r.headers.get('content-type') || '').split(';')[0] };
}
const imageUrl = (f: { b64: string; mime: string }) => `data:${/^image\/(png|jpe?g|webp|gif)$/.test(f.mime) ? f.mime : 'image/jpeg'};base64,${f.b64}`;

/** Parte un texto largo en trozos que el canal acepte (por párrafos o frases cuando se puede) */
function chunks(text: string, max: number) {
  const out: string[] = []; let rest = text.trim();
  while (rest.length > max) {
    let cut = rest.lastIndexOf('\n', max);
    if (cut < max * 0.5) cut = rest.lastIndexOf('. ', max) + 1;
    if (cut < max * 0.5) cut = rest.lastIndexOf(' ', max);
    if (cut <= 0) cut = max;
    out.push(rest.slice(0, cut).trim()); rest = rest.slice(cut).trim();
  }
  if (rest) out.push(rest);
  return out;
}

/** Envía un texto al cliente por el canal de la línea. Devuelve el id de Meta del último trozo enviado. */
async function sendText(channel: any, token: string, to: string, text: string): Promise<{ ok: boolean; id: string | null; error: string }> {
  if (channel.type === 'whatsapp' || !channel.type) {
    // Teléfono → "to"; cliente con nombre de usuario (BSUID, p. ej. "CO.123…") → "recipient"
    const dest = /^\+?\d+$/.test(String(to).trim()) ? { to: digits(to) } : { recipient: String(to).trim() };
    const r = await graph(`${channel.phone_number_id}/messages`, token, { messaging_product: 'whatsapp', recipient_type: 'individual', ...dest, type: 'text', text: { body: text.slice(0, 4096), preview_url: false } });
    return { ok: r.ok, id: r.data?.messages?.[0]?.id || null, error: r.ok ? '' : r.error || `Meta respondió ${r.status}` };
  }
  let last = { ok: false, id: null as string | null, error: 'Mensaje vacío' };
  for (const part of chunks(text, MAX_TEXT[channel.type] || 1000)) {
    const body: any = { recipient: { id: to }, message: { text: part } };
    if (channel.type === 'messenger') body.messaging_type = 'RESPONSE';
    const r = igDirect(channel) ? await igGraph(`${channel.ig_account_id}/messages`, token, body) : await graph(`${channel.page_id}/messages`, token, body);
    last = { ok: r.ok, id: r.data?.message_id || null, error: r.ok ? '' : r.error || `Meta respondió ${r.status}` };
    if (!r.ok) break;
  }
  return last;
}

/** Marca como leído y muestra "escribiendo…" mientras el agente piensa (si falla, no importa) */
function typing(channel: any, token: string, to: string, mid: string) {
  if (channel.type === 'whatsapp' || !channel.type) return graph(`${channel.phone_number_id}/messages`, token, { messaging_product: 'whatsapp', status: 'read', message_id: mid, typing_indicator: { type: 'text' } }).catch(() => {});
  const body = { recipient: { id: to }, sender_action: 'typing_on' };
  return (igDirect(channel) ? igGraph(`${channel.ig_account_id}/messages`, token, body) : graph(`${channel.page_id}/messages`, token, body)).catch(() => {});
}

//  wa_user: cliente de WhatsApp con nombre de usuario que no comparte su número (id = BSUID)
type Who = { kind: 'phone' | 'wa_user' | 'messenger' | 'instagram'; id: string; name?: string | null; userId?: string | null };
type Content = { text: string; image?: string };

/* ---------- WhatsApp ---------- */
async function handleWhatsApp(body: any) {
  if (body?.object !== 'whatsapp_business_account') return;
  const admin = adminClient(); if (!admin) { console.error('wa_no_service_key'); return; }
  for (const entry of body.entry || []) for (const change of entry.changes || []) {
    if (change.field !== 'messages') continue;
    const v = change.value || {};
    const pnid = String(v.metadata?.phone_number_id || '');
    if (!pnid) continue;
    const { data: channel } = await admin.from('channels').select(CHANNEL_COLS).eq('phone_number_id', pnid).maybeSingle();
    if (!channel) { console.warn('wa_unknown_number', pnid); continue; }
    // Estado de entrega de lo que enviamos (enviado → entregado → leído / fallido)
    for (const st of v.statuses || []) {
      const d = DELIVERY[st.status]; if (!d || !st.id) continue;
      let q = admin.from('messages').update({ delivery: d }).eq('wa_message_id', st.id).eq('organization_id', channel.organization_id);
      if (d !== 'read' && d !== 'failed') q = q.neq('delivery', 'read');
      await q;
      if (d === 'failed') console.error('wa_delivery_failed', JSON.stringify(st.errors || []).slice(0, 500));
    }
    for (const m of v.messages || []) {
      // Con nombre de usuario de WhatsApp el número puede no venir: entonces se usa from_user_id (BSUID)
      const userId = m?.from_user_id ? String(m.from_user_id) : null;
      if (!m?.id || (!m?.from && !userId)) continue;
      const c = (v.contacts || []).find((x: any) => (m.from && x.wa_id === m.from) || (userId && x.user_id === userId));
      const name = c?.profile?.name || (c?.profile?.username ? `@${c.profile.username}` : null);
      const who: Who = m.from ? { kind: 'phone', id: m.from, name, userId } : { kind: 'wa_user', id: userId!, name, userId };
      try { await ingest(admin, channel, m.id, who, (token, key) => readWhatsApp(m, token, key)); }
      catch (e) { console.error('wa_inbound_error', e); }
    }
  }
}

async function readWhatsApp(m: any, token: string | undefined, key: string | undefined): Promise<Content> {
  let text = ''; let image: string | undefined;
  try {
    switch (m.type) {
      case 'text': text = m.text?.body || ''; break;
      case 'button': text = m.button?.text || ''; break;
      case 'interactive': text = m.interactive?.button_reply?.title || m.interactive?.list_reply?.title || ''; break;
      case 'location': text = `[Ubicación] ${m.location?.name || ''} ${m.location?.address || ''} (${m.location?.latitude}, ${m.location?.longitude})`.trim(); break;
      case 'image': {
        text = m.image?.caption || '';
        if (token && m.image?.id) image = imageUrl(await downloadMedia(m.image.id, token, 5_000_000));
        break;
      }
      case 'audio': {
        if (token && key && m.audio?.id) { const f = await downloadMedia(m.audio.id, token, 16_000_000); const t = await transcribe(key, f.b64, f.mime || 'audio/ogg'); text = `[Nota de voz] ${t.text}`; }
        else text = '[Nota de voz]';
        break;
      }
      default: text = `[${m.type || 'mensaje'} no compatible: el cliente envió un tipo de contenido que el agente no puede leer]`;
    }
  } catch (e) { console.error('wa_media_error', e); text = text || `[${m.type} que no se pudo abrir]`; }
  return { text, image };
}

/* ---------- Messenger (object "page") e Instagram (object "instagram") ---------- */
async function handleMetaMessaging(body: any) {
  const kind = body?.object === 'page' ? 'messenger' : body?.object === 'instagram' ? 'instagram' : null;
  if (!kind) return;
  const admin = adminClient(); if (!admin) { console.error('meta_no_service_key'); return; }
  for (const entry of body.entry || []) {
    const accountId = String(entry.id || '');
    const { data: channel } = await admin.from('channels').select(CHANNEL_COLS).eq('type', kind).eq(kind === 'messenger' ? 'page_id' : 'ig_account_id', accountId).maybeSingle();
    if (!channel) { console.warn('meta_unknown_account', kind, accountId); continue; }
    for (const ev of entry.messaging || []) {
      try {
        // Entregas y lecturas de lo que enviamos
        for (const mid of ev.delivery?.mids || []) await admin.from('messages').update({ delivery: 'delivered' }).eq('wa_message_id', mid).eq('organization_id', channel.organization_id).neq('delivery', 'read');
        if (ev.read?.mid) await admin.from('messages').update({ delivery: 'read' }).eq('wa_message_id', ev.read.mid).eq('organization_id', channel.organization_id);
        const msg = ev.message; const pb = ev.postback;
        if ((!msg && !pb) || msg?.is_echo || msg?.is_deleted || msg?.is_unsupported) continue;
        const from = String(ev.sender?.id || '');
        if (!from || from === accountId || from === channel.page_id || from === channel.ig_account_id) continue;
        const mid = String(msg?.mid || pb?.mid || `pb_${from}_${ev.timestamp}`);
        await ingest(admin, channel, mid, { kind, id: from }, (_token, key) => readMetaMessage(msg, pb, key));
      } catch (e) { console.error('meta_inbound_error', e); }
    }
  }
}

async function readMetaMessage(msg: any, pb: any, key: string | undefined): Promise<Content> {
  if (pb) return { text: pb.title || pb.payload || '[Botón]' };
  const parts: string[] = []; let image: string | undefined;
  if (msg.reply_to?.story) parts.push('[Respuesta a tu historia]');
  if (msg.text) parts.push(msg.text);
  for (const a of msg.attachments || []) {
    const url = a.payload?.url;
    try {
      if (a.type === 'image' && url && !image) image = imageUrl(await fetchUrl(url, 5_000_000));
      else if (a.type === 'audio' && url && key) { const f = await fetchUrl(url, 16_000_000); const t = await transcribe(key, f.b64, f.mime || 'audio/mp4'); parts.push(`[Nota de voz] ${t.text}`); }
      else if (a.type === 'audio') parts.push('[Nota de voz]');
      else if (a.type === 'location') parts.push(`[Ubicación] ${a.payload?.coordinates?.lat ?? ''}, ${a.payload?.coordinates?.long ?? ''}`);
      else if (a.type !== 'image') parts.push(`[${a.type || 'archivo'}${url ? ' compartido' : ''}: el agente no puede abrir este tipo de contenido]`);
    } catch (e) { console.error('meta_media_error', e); parts.push(`[${a.type} que no se pudo abrir]`); }
  }
  return { text: parts.join('\n'), image };
}

/** Nombre del cliente de Messenger / Instagram (con el token de la página). Si Meta no lo da, se deja vacío. */
async function metaProfile(kind: string, id: string, token: string, direct = false) {
  const path = `${encodeURIComponent(id)}?fields=${kind === 'instagram' ? 'name,username' : 'first_name,last_name,name'}`;
  const r = await (direct ? igGraph(path, token) : graph(path, token)).catch(() => null);
  if (!r?.ok) return { name: null, username: null };
  const name = r.data.name || [r.data.first_name, r.data.last_name].filter(Boolean).join(' ') || null;
  return { name, username: r.data.username || null };
}

/* ---------- Común a todos los canales: contacto, conversación, mensaje y respuesta del agente ---------- */
async function ingest(admin: any, channel: any, mid: string, who: Who, read: (token: string | undefined, key: string | undefined) => Promise<Content>) {
  const orgId = channel.organization_id;
  const chName = CHANNEL_NAME[channel.type] || 'WhatsApp';
  // Meta puede reenviar el mismo mensaje: nunca se procesa dos veces
  const { data: dup } = await admin.from('messages').select('id').eq('wa_message_id', mid).maybeSingle();
  if (dup) return;

  const { data: tok } = await admin.from('channel_secrets').select('access_token').eq('channel_id', channel.id).maybeSingle();
  const token: string | undefined = tok?.access_token;
  const { data: org } = await admin.from('organizations').select('id, name, status').eq('id', orgId).maybeSingle();
  if (!org) return;
  const { data: usable } = await admin.rpc('org_is_usable', { p_org: orgId });
  const key = openaiKey();

  const content = await read(token, key);
  const shown = (content.text || (content.image ? '[Imagen]' : '')).slice(0, 4000) || '[Mensaje vacío]';

  // ---- Contacto (sin duplicar)
  let contact: any = null;
  if (who.kind === 'phone') {
    const phone = `+${digits(who.id)}`;
    contact = (await admin.from('contacts').select('id, name, phone').eq('organization_id', orgId).eq('phone', phone).maybeSingle()).data;
    if (!contact) {
      const all = (await admin.from('contacts').select('id, name, phone').eq('organization_id', orgId).not('phone', 'is', null).limit(5000)).data || [];
      contact = all.find((c: any) => digits(c.phone).endsWith(digits(who.id).slice(-9))) || null;
    }
    if (!contact) {
      const ins = await admin.from('contacts').insert({ organization_id: orgId, phone, name: who.name || null, source: chName, stage: 'new', score: 0, summary: '' }).select('id, name, phone').single();
      if (ins.error) { console.error('contact_error', ins.error.message); return; }
      contact = ins.data;
    } else if (!contact.name && who.name) {
      await admin.from('contacts').update({ name: who.name }).eq('id', contact.id).eq('organization_id', orgId);
    }
    if (who.userId) await admin.from('contacts').update({ wa_user_id: who.userId }).eq('id', contact.id).eq('organization_id', orgId).is('wa_user_id', null);
  } else if (who.kind === 'wa_user') {
    contact = (await admin.from('contacts').select('id, name, phone').eq('organization_id', orgId).eq('wa_user_id', who.id).maybeSingle()).data;
    if (!contact) {
      const ins = await admin.from('contacts').insert({ organization_id: orgId, wa_user_id: who.id, phone: null, name: who.name || null, source: chName, stage: 'new', score: 0, summary: '' }).select('id, name, phone').single();
      if (ins.error) { console.error('contact_error', ins.error.message); return; }
      contact = ins.data;
    } else if (!contact.name && who.name) {
      await admin.from('contacts').update({ name: who.name }).eq('id', contact.id).eq('organization_id', orgId);
    }
  } else {
    const col = who.kind === 'messenger' ? 'messenger_id' : 'instagram_id';
    contact = (await admin.from('contacts').select('id, name, phone, instagram_username').eq('organization_id', orgId).eq(col, who.id).maybeSingle()).data;
    if (!contact) {
      const prof = token ? await metaProfile(who.kind, who.id, token, igDirect(channel)) : { name: null, username: null };
      const ins = await admin.from('contacts').insert({ organization_id: orgId, [col]: who.id, phone: null, name: prof.name || (prof.username ? `@${prof.username}` : null), instagram_username: prof.username, source: chName, stage: 'new', score: 0, summary: '' }).select('id, name, phone, instagram_username').single();
      if (ins.error) { console.error('contact_error', ins.error.message); return; }
      contact = ins.data;
    }
  }

  // ---- Agente de la línea y conversación
  const { data: agent } = await admin.from('agents').select('*').eq('organization_id', orgId).eq('channel_id', channel.id).eq('status', 'active').order('created_at').limit(1).maybeSingle();
  let { data: conv } = await admin.from('conversations').select('id, status, unread, agent_id').eq('organization_id', orgId).eq('contact_id', contact.id).eq('channel_id', channel.id).order('updated_at', { ascending: false }).limit(1).maybeSingle();
  const now = new Date().toISOString();
  if (!conv) {
    const ins = await admin.from('conversations').insert({ organization_id: orgId, contact_id: contact.id, channel_id: channel.id, agent_id: agent?.id || null, status: 'ai', unread: 1, updated_at: now }).select('id, status, unread, agent_id').single();
    if (ins.error) { console.error('conv_error', ins.error.message); return; }
    conv = ins.data;
  } else {
    // Una conversación resuelta se reabre con el agente
    const status = conv.status === 'resolved' ? 'ai' : conv.status;
    await admin.from('conversations').update({ status, unread: (conv.unread || 0) + 1, updated_at: now }).eq('id', conv.id);
    conv.status = status;
  }
  const insMsg = await admin.from('messages').insert({ organization_id: orgId, conversation_id: conv.id, sender: 'contact', text: shown, delivery: 'delivered', wa_message_id: mid });
  if (insMsg.error) { console.error('msg_error', insMsg.error.message); return; }

  // ---- ¿Responde el agente?
  if (!token || channel.status !== 'connected' || conv.status !== 'ai' || !agent || !key || org.status === 'suspended' || usable === false) return;

  // Límite mensual de mensajes del plan: al llegar al tope, el agente deja de responder y la conversación pasa
  // al equipo (que puede contestar a mano). Se avisa al negocio una vez al mes.
  const { data: quota } = await admin.rpc('org_message_quota', { p_org: orgId });
  if (quota && Number(quota.limit) > 0 && Number(quota.used) > Number(quota.limit)) {
    await admin.from('conversations').update({ status: 'handoff', updated_at: new Date().toISOString() }).eq('id', conv.id);
    const monthStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1)).toISOString();
    const title = 'Límite de mensajes del plan alcanzado';
    const { data: told } = await admin.from('notifications').select('id').eq('organization_id', orgId).eq('title', title).gte('created_at', monthStart).limit(1).maybeSingle();
    if (!told) await admin.from('notifications').insert({ scope: 'org', organization_id: orgId, tone: 'warning', title, body: `Has usado ${quota.used} de ${quota.limit} mensajes este mes. Tus agentes no responderán hasta el próximo mes o hasta que amplíes el plan; puedes contestar tú desde Conversaciones.`, href: 'cliente/facturacion.html' });
    return;
  }

  // Cliente con nombre de usuario de WhatsApp: si ya tenemos su teléfono (lo dio al agente o está en el CRM) se le
  // responde a su número; si no, a su identificador de usuario. El número de prueba de Meta solo admite números.
  const dest = who.kind === 'wa_user' && contact.phone ? contact.phone : who.id;
  typing(channel, token, dest, mid);

  const { data: recent } = await admin.from('messages').select('sender, text').eq('conversation_id', conv.id).order('created_at', { ascending: false }).limit(20);
  const history: Msg[] = (recent || []).reverse().filter((x: any) => x.sender !== 'system')
    .map((x: any) => ({ role: x.sender === 'contact' ? 'user' : 'assistant', content: String(x.text || '') }) as Msg);
  if (content.image && history.length) history[history.length - 1].image = content.image;
  const turns = buildTurns(history);
  if (!turns.length || turns[turns.length - 1].role !== 'user') return;

  const extra = who.kind === 'phone'
    ? `## Cliente de esta conversación (WhatsApp)\n- Teléfono: ${contact.phone}${contact.name ? `\n- Nombre en WhatsApp: ${contact.name}` : ''}\n- Usa este teléfono para citas y registros; no se lo pidas. Confirma el nombre si vas a reservar.`
    : `## Cliente de esta conversación (${chName})\n- Escribe por ${chName}${contact.name ? `. Nombre en ${chName}: ${contact.name}` : ''}${contact.instagram_username ? ` (@${contact.instagram_username})` : ''}${who.kind === 'wa_user' ? ' (usa nombre de usuario de WhatsApp y no comparte su número)' : ''}\n- No tenemos su teléfono${contact.phone ? ` (el CRM tiene ${contact.phone})` : ''}: si va a reservar una cita o quiere que le contacten, pídele su nombre y su número de teléfono.\n- ${chName} solo muestra texto plano: no uses tablas ni formato markdown.`;
  const r = await runAgent({ key, sb: admin, agent, org, turns, source: 'whatsapp', agentId: agent.id, extra, contactId: contact.id });
  if (!r.ok) {
    // No se inventa una respuesta: la conversación pasa al equipo y se avisa al negocio
    await admin.from('conversations').update({ status: 'handoff', updated_at: new Date().toISOString() }).eq('id', conv.id);
    await admin.from('notifications').insert({ scope: 'org', organization_id: orgId, tone: 'error', title: `El agente no pudo responder en ${chName}`, body: `${contact.name || contact.phone || 'Cliente'}: ${r.error}`.slice(0, 300), href: 'cliente/conversaciones.html' });
    return;
  }
  const reply = r.reply.slice(0, 4096);
  const sent = await sendText(channel, token, dest, reply);
  if (!sent.ok) console.error('send_error', chName, sent.error);
  await admin.from('messages').insert({
    organization_id: orgId, conversation_id: conv.id, sender: 'ai', text: reply,
    delivery: sent.ok ? 'sent' : 'failed', wa_message_id: sent.id,
    latency_ms: r.latency_ms, tokens_in: r.usage.prompt_tokens, tokens_out: r.usage.completion_tokens,
  });
  await admin.from('conversations').update({ updated_at: new Date().toISOString(), agent_id: agent.id }).eq('id', conv.id);
}

async function canManageChannel(sb: any, channelId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(channelId)) return { error: json({ error: 'Línea no válida.' }, 400) };
  const { data: channel } = await sb.from('channels').select('id, organization_id, number, type').eq('id', channelId).maybeSingle();
  if (!channel) return { error: json({ error: 'Línea no encontrada en tu empresa.' }, 404) };
  const { data: allowed } = await sb.rpc('has_org_role', { org: channel.organization_id, roles: ['org_owner', 'org_admin'] });
  if (!allowed) return { error: json({ error: 'Solo el propietario o un administrador de la empresa puede conectar líneas.' }, 403) };
  return { channel };
}

/** Conectar una línea de WhatsApp: el dueño pega los datos de su cuenta de Meta; el servidor los comprueba con Meta antes de guardarlos */
async function waConnect(sb: any, p: any) {
  const channelId = String(p.channel_id || ''); const pnid = digits(p.phone_number_id); const waba = digits(p.waba_id);
  const token = String(p.access_token || '').trim(); const pin = digits(p.pin);
  const chk = await canManageChannel(sb, channelId); if (chk.error) return chk.error;
  const channel = chk.channel;
  if (channel.type && channel.type !== 'whatsapp') return json({ error: 'Esta línea no es de WhatsApp.' }, 400);
  if (pnid.length < 8 || waba.length < 8) return json({ error: 'Revisa el identificador del número y el de la cuenta de WhatsApp Business (solo números).' }, 400);
  if (token.length < 50 || /\s/.test(token)) return json({ error: 'El token de acceso no parece válido.' }, 400);
  const admin = adminClient(); if (!admin) return json({ error: 'Falta la configuración del servidor.' }, 503);

  // 1) El token debe dar acceso a ESE número, y el número debe coincidir con el registrado
  const info = await graph(`${pnid}?fields=display_phone_number,verified_name,quality_rating`, token);
  if (!info.ok) return json({ error: `Meta rechazó los datos: ${info.error || info.status}` }, 400);
  const shown = digits(info.data.display_phone_number);
  if (!shown || !digits(channel.number).endsWith(shown.slice(-9))) return json({ error: `Ese identificador corresponde al número ${info.data.display_phone_number}, no a ${channel.number}.` }, 400);
  // 2) El número debe pertenecer a esa cuenta de WhatsApp Business
  const nums = await graph(`${waba}/phone_numbers?fields=id&limit=100`, token);
  if (!nums.ok) return json({ error: `No se pudo leer la cuenta de WhatsApp Business: ${nums.error || nums.status}` }, 400);
  if (!(nums.data?.data || []).some((x: any) => String(x.id) === pnid)) return json({ error: 'Ese número no pertenece a esa cuenta de WhatsApp Business.' }, 400);
  // 3) Ningún otro negocio de Vestra puede tener ya ese número
  const { data: taken } = await admin.from('channels').select('id').eq('phone_number_id', pnid).neq('id', channelId).maybeSingle();
  if (taken) return json({ error: 'Ese número ya está conectado en otra cuenta de Vestra.' }, 409);
  // 4) Registro del número (solo si Meta lo pide: números nuevos con PIN de verificación en dos pasos)
  if (pin) {
    const reg = await graph(`${pnid}/register`, token, { messaging_product: 'whatsapp', pin });
    if (!reg.ok) return json({ error: `Meta no registró el número: ${reg.error || reg.status}` }, 400);
  }
  // 5) Suscribir la app de Vestra a la cuenta para recibir los mensajes en el webhook
  const sub = await graph(`${waba}/subscribed_apps`, token, {});
  if (!sub.ok) return json({ error: `No se pudo activar la recepción de mensajes: ${sub.error || sub.status}` }, 400);

  const s1 = await admin.from('channel_secrets').upsert({ channel_id: channelId, organization_id: channel.organization_id, access_token: token, updated_at: new Date().toISOString() });
  if (s1.error) return json({ error: s1.error.message }, 500);
  const s2 = await admin.from('channels').update({ phone_number_id: pnid, waba_id: waba, status: 'connected' }).eq('id', channelId);
  if (s2.error) return json({ error: s2.error.message }, 500);
  await admin.from('org_integrations').upsert({ organization_id: channel.organization_id, provider: 'whatsapp', status: 'connected', settings: { verified_name: info.data.verified_name || '', quality: info.data.quality_rating || '' }, updated_at: new Date().toISOString() });
  await sb.rpc('log_audit', { p_action: 'channel.connect', p_resource: channel.number, p_org: channel.organization_id });
  return json({ ok: true, display_phone_number: info.data.display_phone_number, verified_name: info.data.verified_name || '' });
}

/* Añade un administrador al panel maestro. Solo lo puede pedir un administrador PROPIETARIO.
   - Si el email no tiene cuenta, la crea (sin contraseña) y devuelve un enlace de un solo uso para que esa
     persona ponga SU propia contraseña. El propietario se lo envía (p. ej. por WhatsApp); caduca.
   - Si ya tiene cuenta, solo le da acceso: entra con su contraseña de siempre (no se genera enlace,
     para que nadie pueda entrar en una cuenta ajena).
   - resend: true → enlace nuevo para un administrador que aún no ha entrado nunca. */
async function adminInvite(callerId: string, p: any) {
  const admin = adminClient(); if (!admin) return json({ error: 'Falta la configuración del servidor.' }, 503);
  const { data: me } = await admin.from('platform_admins').select('role').eq('user_id', callerId).maybeSingle();
  if (!me || me.role !== 'owner') return json({ error: 'Solo el administrador propietario de Vestra puede añadir administradores.' }, 403);

  const email = String(p.email || '').trim().toLowerCase();
  const name = String(p.name || '').trim().slice(0, 120);
  const role = String(p.role || 'support');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return json({ error: 'Email no válido.' }, 400);
  if (!['owner', 'operations', 'support', 'finance'].includes(role)) return json({ error: 'Rol no válido.' }, 400);
  // A dónde vuelve el enlace: solo la página de acceso de la propia app (Supabase además exige que esté permitida)
  let redirectTo: string | undefined;
  try { const u = new URL(String(p.redirect_to || '')); if (/^https?:$/.test(u.protocol) && /\/index\.html$/.test(u.pathname)) redirectTo = `${u.origin}${u.pathname}?paso=nueva-clave`; } catch { /* sin redirección: usa la URL del sitio */ }

  const { data: prof } = await admin.from('profiles').select('id, full_name').eq('email', email).maybeSingle();
  let target = prof?.id as string | undefined;
  let created = false;

  if (p.resend) {
    if (!target) return json({ error: 'No hay ninguna cuenta con ese email.' }, 404);
    const { data: isAdm } = await admin.from('platform_admins').select('user_id').eq('user_id', target).maybeSingle();
    if (!isAdm) return json({ error: 'Esa persona no es administradora.' }, 400);
  } else {
    if (name.length < 2) return json({ error: 'Indica el nombre.' }, 400);
    if (!target) {
      const { data: cu, error: ce } = await admin.auth.admin.createUser({ email, email_confirm: true, user_metadata: { full_name: name } });
      if (ce || !cu?.user) return json({ error: /already|registered|exists/i.test(ce?.message || '') ? 'Ese email ya tiene cuenta pero no se encontró su perfil. Revísalo en Supabase → Authentication.' : `No se pudo crear la cuenta: ${ce?.message || 'error'}` }, 400);
      target = cu.user.id; created = true;
      await admin.from('profiles').upsert({ id: target, email, full_name: name }, { onConflict: 'id' });
    }
    const { data: already } = await admin.from('platform_admins').select('role').eq('user_id', target).maybeSingle();
    if (already) return json({ error: 'Esa persona ya es administradora de Vestra.' }, 409);
    const { error: ie } = await admin.from('platform_admins').insert({ user_id: target, role });
    if (ie) return json({ error: `No se pudo dar el acceso: ${ie.message}` }, 400);
    const { data: who } = await admin.from('profiles').select('full_name, email').eq('id', callerId).maybeSingle();
    await admin.from('audit_logs').insert({ actor_id: callerId, actor_name: who?.full_name || who?.email || null, actor_type: 'platform_admin', action: 'admin.invite', resource: `${email} (${role})${created ? ' · cuenta nueva' : ''}` });
  }

  // Enlace para poner contraseña: solo si la cuenta es nueva o nunca ha iniciado sesión
  const { data: ud } = await admin.auth.admin.getUserById(target!);
  const neverSignedIn = !ud?.user?.last_sign_in_at;
  let link: string | null = null;
  if (created || neverSignedIn) {
    const { data: gl, error: le } = await admin.auth.admin.generateLink({ type: 'recovery', email, options: redirectTo ? { redirectTo } : undefined });
    if (le) console.error('admin_invite_link', le.message);
    link = (gl as any)?.properties?.action_link || null;
  } else if (p.resend) {
    return json({ error: 'Esa persona ya ha iniciado sesión: entra con su propia contraseña (o usa «¿Olvidaste tu contraseña?»).' }, 400);
  }
  return json({ ok: true, created, existing: !created, link });
}

/** Conectar Messenger o Instagram: con el id de la página de Facebook y un token con acceso a ella.
 *  Con un token de usuario se obtiene el token de la página; el servidor guarda solo el de la página. */
async function metaConnect(sb: any, p: any) {
  const channelId = String(p.channel_id || ''); const pageId = digits(p.page_id); const token = String(p.access_token || '').trim();
  const chk = await canManageChannel(sb, channelId); if (chk.error) return chk.error;
  const channel = chk.channel;
  if (channel.type !== 'messenger' && channel.type !== 'instagram') return json({ error: 'Esta línea no es de Messenger ni de Instagram.' }, 400);
  if (token.length < 50 || /\s/.test(token)) return json({ error: 'El token de acceso no parece válido.' }, 400);
  const admin = adminClient(); if (!admin) return json({ error: 'Falta la configuración del servidor.' }, 503);
  // Instagram sin página de Facebook: token de la cuenta de Instagram (inicio de sesión de Instagram)
  if (channel.type === 'instagram' && !pageId) return igConnect(sb, admin, channel, token);
  if (pageId.length < 5) return json({ error: 'Pega el identificador de tu página de Facebook (solo números).' }, 400);

  // 1) Token de la página
  let pageToken = token;
  const pt = await graph(`${pageId}?fields=access_token`, token);
  if (pt.ok && pt.data?.access_token) pageToken = pt.data.access_token;
  const page = await graph(`${pageId}?fields=id,name,instagram_business_account{id,username}`, pageToken);
  if (!page.ok) return json({ error: `Meta rechazó los datos: ${page.error || page.status}` }, 400);
  if (String(page.data?.id) !== pageId) return json({ error: 'El token no corresponde a esa página.' }, 400);
  let igId: string | null = null; let handle = String(page.data.name || channel.number);
  if (channel.type === 'instagram') {
    const ig = page.data.instagram_business_account;
    if (!ig?.id) return json({ error: 'Esa página de Facebook no tiene una cuenta profesional de Instagram vinculada. Vincúlala desde la configuración de la página o de Instagram y vuelve a intentarlo.' }, 400);
    igId = String(ig.id); if (ig.username) handle = `@${ig.username}`;
  }
  // 2) Ninguna otra línea de Vestra puede tener ya esta página / cuenta
  const { data: taken } = channel.type === 'messenger'
    ? await admin.from('channels').select('id').eq('type', 'messenger').eq('page_id', pageId).neq('id', channelId).limit(1).maybeSingle()
    : await admin.from('channels').select('id').eq('ig_account_id', igId).neq('id', channelId).limit(1).maybeSingle();
  if (taken) return json({ error: `Esa cuenta de ${CHANNEL_NAME[channel.type]} ya está conectada en otra línea de Vestra.` }, 409);
  // 3) Suscribir la página a la app de Vestra para recibir los mensajes en el webhook
  const sub = await graph(`${pageId}/subscribed_apps`, pageToken, { subscribed_fields: 'messages,messaging_postbacks,message_deliveries,message_reads' });
  if (!sub.ok) return json({ error: `No se pudo activar la recepción de mensajes: ${sub.error || sub.status}` }, 400);

  const s1 = await admin.from('channel_secrets').upsert({ channel_id: channelId, organization_id: channel.organization_id, access_token: pageToken, updated_at: new Date().toISOString() });
  if (s1.error) return json({ error: s1.error.message }, 500);
  const s2 = await admin.from('channels').update({ page_id: pageId, ig_account_id: igId, number: handle, status: 'connected' }).eq('id', channelId);
  if (s2.error) return json({ error: s2.error.message }, 500);
  await sb.rpc('log_audit', { p_action: 'channel.connect', p_resource: `${CHANNEL_NAME[channel.type]} ${handle}`, p_org: channel.organization_id });
  return json({ ok: true, name: handle, page_name: page.data.name || '' });
}

/** Conecta una cuenta profesional de Instagram con su propio token (API de Instagram con inicio de sesión de Instagram) */
async function igConnect(sb: any, admin: any, channel: any, token: string) {
  let igId = ''; let username = '';
  if (token.startsWith('IG')) {
    const me = await igGraph('me?fields=user_id,username', token);
    if (!me.ok) return json({ error: `Instagram rechazó el token: ${me.error || me.status}` }, 400);
    igId = String(me.data?.user_id || ''); username = me.data?.username || '';
  } else {
    // Inicio de sesión unificado: cuentas de Instagram asignadas al usuario del sistema
    const acc = await igGraph('me/assigned_instagram_accounts?fields=id,username', token);
    if (!acc.ok) return json({ error: `Meta rechazó el token: ${acc.error || acc.status}` }, 400);
    const list = Array.isArray(acc.data?.data) ? acc.data.data : [];
    if (list.length > 1) return json({ error: 'Ese token tiene varias cuentas de Instagram asignadas. Genera un token solo con la cuenta que quieres conectar.' }, 400);
    igId = String(list[0]?.id || ''); username = list[0]?.username || '';
  }
  if (!igId) return json({ error: 'Ese token no tiene ninguna cuenta profesional de Instagram (empresa o creador) asignada.' }, 400);
  const handle = username ? `@${username}` : channel.number;
  const { data: taken } = await admin.from('channels').select('id').eq('ig_account_id', igId).neq('id', channel.id).limit(1).maybeSingle();
  if (taken) return json({ error: 'Esa cuenta de Instagram ya está conectada en otra línea de Vestra.' }, 409);
  // Suscribir la cuenta a la app de Vestra para recibir sus mensajes directos en el webhook
  const sub = await igGraph(`${token.startsWith('IG') ? 'me' : igId}/subscribed_apps?subscribed_fields=messages,messaging_postbacks,messaging_seen`, token, {});
  if (!sub.ok) return json({ error: `No se pudo activar la recepción de mensajes: ${sub.error || sub.status}` }, 400);

  const s1 = await admin.from('channel_secrets').upsert({ channel_id: channel.id, organization_id: channel.organization_id, access_token: token, updated_at: new Date().toISOString() });
  if (s1.error) return json({ error: s1.error.message }, 500);
  const s2 = await admin.from('channels').update({ page_id: null, ig_account_id: igId, number: handle, status: 'connected' }).eq('id', channel.id);
  if (s2.error) return json({ error: s2.error.message }, 500);
  await sb.rpc('log_audit', { p_action: 'channel.connect', p_resource: `Instagram ${handle}`, p_org: channel.organization_id });
  return json({ ok: true, name: handle, page_name: '' });
}

/** Envía por el canal de la conversación los mensajes del operador que están en cola */
async function waSend(sb: any, p: any) {
  const convId = String(p.conversation_id || '');
  if (!/^[0-9a-f-]{36}$/i.test(convId)) return json({ error: 'Conversación no válida.' }, 400);
  // RLS: solo se ve si el usuario pertenece a la empresa
  const { data: conv } = await sb.from('conversations').select('id, organization_id, contact_id, channel_id').eq('id', convId).maybeSingle();
  if (!conv) return json({ error: 'Conversación no encontrada.' }, 404);
  const admin = adminClient(); if (!admin) return json({ error: 'Falta la configuración del servidor.' }, 503);
  const { data: channel } = conv.channel_id ? await admin.from('channels').select(CHANNEL_COLS).eq('id', conv.channel_id).eq('organization_id', conv.organization_id).maybeSingle() : { data: null };
  if (!channel || channel.status !== 'connected') return json({ error: 'La línea de esta conversación no está conectada.', code: 'not_connected' }, 409);
  const { data: tok } = await admin.from('channel_secrets').select('access_token').eq('channel_id', channel.id).maybeSingle();
  if (!tok) return json({ error: 'La línea no tiene token de Meta.', code: 'not_connected' }, 409);
  const { data: contact } = await admin.from('contacts').select('phone, messenger_id, instagram_id, wa_user_id').eq('id', conv.contact_id).maybeSingle();
  const to = channel.type === 'messenger' ? contact?.messenger_id : channel.type === 'instagram' ? contact?.instagram_id : (contact?.phone || contact?.wa_user_id);
  // Meta solo permite texto libre dentro de las 24 h siguientes al último mensaje del cliente
  const { data: last } = await admin.from('messages').select('created_at').eq('conversation_id', convId).eq('sender', 'contact').order('created_at', { ascending: false }).limit(1).maybeSingle();
  const inWindow = last && Date.now() - Date.parse(last.created_at) < 24 * 3600 * 1000;
  const { data: queued } = await admin.from('messages').select('id, text').eq('conversation_id', convId).eq('sender', 'operator').eq('delivery', 'queued').order('created_at').limit(20);
  let sent = 0; let failed = 0; let error = '';
  for (const msg of queued || []) {
    if (!to) { failed++; error = `Este contacto no tiene cuenta de ${CHANNEL_NAME[channel.type] || 'WhatsApp'} asociada.`; await admin.from('messages').update({ delivery: 'failed' }).eq('id', msg.id); continue; }
    if (!inWindow) { failed++; error = 'Han pasado más de 24 h desde el último mensaje del cliente: Meta no permite escribirle con texto libre.'; await admin.from('messages').update({ delivery: 'failed' }).eq('id', msg.id); continue; }
    const r = await sendText(channel, tok.access_token, String(to), String(msg.text));
    if (r.ok) { sent++; await admin.from('messages').update({ delivery: 'sent', wa_message_id: r.id }).eq('id', msg.id); }
    else { failed++; error = r.error; await admin.from('messages').update({ delivery: 'failed' }).eq('id', msg.id); }
  }
  return json({ sent, failed, error: error || undefined });
}
