-- Vestra AI — 0006: prueba gratis con registro propio.
-- 1) Quien se registra recibe su empresa en prueba (días configurables en el panel maestro; por defecto 3)
--    con datos de ejemplo: un agente listo para probar, clientes y citas.
-- 2) Al terminar la prueba la cuenta queda en solo lectura: el servidor rechaza cualquier cambio
--    (y el agente deja de responder) hasta que se active un plan. Lo impone la base de datos, no el navegador.

-- ---------- Ajustes de plataforma: 3 días de prueba ----------
insert into platform_settings (id, data) values (1, '{"trial_days": 3, "allow_signups": true}')
on conflict (id) do update set data = platform_settings.data || '{"trial_days": 3}';

-- ---------- ¿La cuenta puede usarse? (activa, en revisión o en prueba sin caducar) ----------
create or replace function public.org_is_usable(p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_platform_admin() or auth.uid() is null or exists (
    select 1 from organizations o where o.id = p_org
      and (o.status in ('active', 'review') or (o.status = 'trial' and coalesce(o.trial_ends_at, now() + interval '1 day') > now())));
$$;
revoke all on function public.org_is_usable(uuid) from public, anon;
grant execute on function public.org_is_usable(uuid) to authenticated;

-- ---------- Guardia: sin prueba vigente ni plan, no se puede escribir ----------
create or replace function public.guard_trial() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_org uuid;
begin
  if tg_op = 'DELETE' then v_org := old.organization_id; else v_org := new.organization_id; end if;
  if not public.org_is_usable(v_org) then
    raise exception 'Tu periodo de prueba ha terminado. Elige un plan para seguir usando Vestra.';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
do $$
declare t text;
begin
  foreach t in array array['agents', 'documents', 'channels', 'automations', 'api_keys', 'contacts', 'conversations', 'messages', 'appointments', 'org_integrations']
  loop
    execute format('drop trigger if exists %1$s_guard_trial on %1$I', t);
    execute format('create trigger %1$s_guard_trial before insert or update or delete on %1$I for each row execute function public.guard_trial()', t);
  end loop;
end $$;

-- ---------- Los datos de ejemplo (source = 'Ejemplo') no generan avisos ni recordatorios ----------
create or replace function public.appt_notify() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  o record; c record; tz text; mins int; due timestamptz; when_txt text; first_name text;
begin
  select id, name, timezone, notify into o from organizations where id = new.organization_id;
  tz := coalesce(nullif(o.timezone, ''), 'Europe/Madrid');
  select name, phone, source into c from contacts where id = new.contact_id;
  if coalesce(c.source, '') = 'Ejemplo' then return new; end if;
  first_name := coalesce(nullif(split_part(coalesce(c.name, ''), ' ', 1), ''), 'hola');
  when_txt := to_char(new.starts_at at time zone tz, 'DD/MM') || ' a las ' || to_char(new.starts_at at time zone tz, 'HH24:MI');

  if tg_op = 'INSERT' and coalesce((o.notify->>'owner_new_booking')::boolean, true) then
    insert into notifications (scope, organization_id, tone, title, body, href)
    values ('org', o.id, 'success', 'Nueva cita: ' || coalesce(c.name, 'cliente'),
            new.service || ' · ' || when_txt || coalesce(' · ' || c.phone, ''), 'cliente/citas.html');
    if coalesce(o.notify->>'owner_phone', '') <> '' then
      insert into message_outbox (organization_id, appointment_id, contact_id, kind, recipient, body, send_at)
      values (o.id, new.id, new.contact_id, 'owner_new_booking', o.notify->>'owner_phone',
              'Nueva cita en ' || o.name || ': ' || coalesce(c.name, 'cliente') || coalesce(' (' || c.phone || ')', '') ||
              ' · ' || new.service || ' · ' || when_txt || '.', now());
    end if;
  end if;

  mins := greatest(coalesce((o.notify->>'reminder_minutes')::int, 60), 5);
  due := new.starts_at - make_interval(mins => mins);
  if new.status in ('confirmada', 'reprogramada') and coalesce((o.notify->>'client_reminder')::boolean, true)
     and coalesce(c.phone, '') <> '' and due > now() then
    insert into message_outbox (organization_id, appointment_id, contact_id, kind, recipient, body, send_at)
    values (o.id, new.id, new.contact_id, 'client_reminder', c.phone,
            'Hola ' || first_name || ', te recordamos tu cita de ' || new.service || ' el ' || when_txt || ' en ' || o.name ||
            '. Si no puedes venir, respóndenos a este mensaje y te la cambiamos.', due)
    on conflict (appointment_id) where kind = 'client_reminder' do update
      set send_at = excluded.send_at, body = excluded.body, recipient = excluded.recipient, status = 'pendiente', error = null
      where message_outbox.status in ('pendiente', 'cancelado', 'sin_canal');
  else
    update message_outbox set status = 'cancelado'
     where appointment_id = new.id and kind = 'client_reminder' and status = 'pendiente';
  end if;
  return new;
end $$;

create or replace function public.contact_notify() returns trigger
language plpgsql security definer set search_path = public as $$
declare o record;
begin
  if coalesce(new.source, '') = 'Ejemplo' then return new; end if;
  select id, name, notify into o from organizations where id = new.organization_id;
  if coalesce((o.notify->>'owner_new_contact')::boolean, true) then
    insert into notifications (scope, organization_id, tone, title, body, href)
    values ('org', o.id, 'info', 'Nuevo cliente: ' || coalesce(nullif(new.name, ''), new.phone),
            coalesce(nullif(new.interest, ''), 'Sin interés indicado') || ' · ' || new.phone, 'cliente/contactos.html');
    if coalesce(o.notify->>'owner_phone', '') <> '' then
      insert into message_outbox (organization_id, contact_id, kind, recipient, body, send_at)
      values (o.id, new.id, 'owner_new_contact', o.notify->>'owner_phone',
              'Nuevo cliente en ' || o.name || ': ' || coalesce(nullif(new.name, ''), 'sin nombre') || ' (' || new.phone || ')' ||
              coalesce(' · ' || nullif(new.interest, ''), '') || '.', now());
    end if;
  end if;
  return new;
end $$;

-- ---------- Datos de ejemplo para una cuenta nueva ----------
create or replace function public.seed_trial_data(p_org uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  o record; v_agent uuid; c1 uuid; c2 uuid; c3 uuid; c4 uuid; tz text;
  d1 date; d2 date; d0 date;
begin
  select id, name, timezone into o from organizations where id = p_org;
  tz := coalesce(nullif(o.timezone, ''), 'Europe/Madrid');
  d0 := (now() at time zone tz)::date;
  d1 := d0 + 1; d2 := d0 + 2;
  if extract(isodow from d1) = 7 then d1 := d1 + 1; end if;   -- sin domingos
  if extract(isodow from d2) = 7 then d2 := d2 + 1; end if;
  if d2 <= d1 then d2 := d1 + 1; end if;

  insert into agents (organization_id, name, type, objective, tone, temperature, system_prompt, welcome, rules, tools, services, hours, timezone, currency, icon, description, status, tagline)
  values (p_org, 'Asistente de ' || o.name, 'citas', 'Cualificación de leads y agenda', 'Profesional cercano', 0.5,
    'Eres el asistente virtual de ' || o.name || '. Atiendes a los clientes por WhatsApp: resuelves dudas sobre servicios, precios y horario, y reservas citas.' || E'\n' ||
    'Para reservar: pregunta qué servicio quiere, consulta la disponibilidad, propone 2-3 horas libres y, cuando el cliente elija, pide su nombre y teléfono y crea la cita.' || E'\n' ||
    'Si no sabes algo, dilo con naturalidad y ofrece que el equipo le contacte. Nunca inventes precios ni servicios.' || E'\n' ||
    '(Ejemplo: cambia estos servicios, precios y horario por los de tu negocio.)',
    '¡Hola! 👋 Soy el asistente de ' || o.name || '. ¿Quieres reservar una cita o saber precios?',
    '{"human_handoff": true, "urgency": true, "guidelines": "- Sé amable y cercano\n- Respuestas cortas (2-3 frases)\n- Termina con una pregunta para avanzar"}',
    '{"knowledge": true, "calendar": true, "sheets": true, "handoff": true}',
    '[{"name": "Consulta inicial", "duration_min": 30, "price": 25}, {"name": "Servicio estándar", "duration_min": 60, "price": 45}, {"name": "Servicio premium", "duration_min": 90, "price": 70}]',
    '{"days": [0, 1, 2, 3, 4, 5], "open": "09:00", "close": "19:00"}', tz, 'EUR', 'calendar-check',
    'Agente de ejemplo creado con tu cuenta de prueba.', 'draft', 'Agente de ejemplo')
  returning id into v_agent;

  insert into contacts (organization_id, name, phone, interest, stage, value, source, notes) values
    (p_org, 'Laura Gómez (ejemplo)', '+34 600 000 101', 'Servicio estándar', 'appointment', null, 'Ejemplo', 'Contacto de ejemplo: puedes borrarlo.') returning id into c1;
  insert into contacts (organization_id, name, phone, interest, stage, value, source, notes) values
    (p_org, 'Carlos Ruiz (ejemplo)', '+34 600 000 102', 'Servicio premium', 'appointment', null, 'Ejemplo', 'Contacto de ejemplo: puedes borrarlo.') returning id into c2;
  insert into contacts (organization_id, name, phone, interest, stage, value, source, notes) values
    (p_org, 'Marta Díaz (ejemplo)', '+34 600 000 103', 'Consulta inicial', 'customer', 25, 'Ejemplo', 'Contacto de ejemplo: puedes borrarlo.') returning id into c3;
  insert into contacts (organization_id, name, phone, interest, stage, value, source, notes) values
    (p_org, 'Pedro Sanz (ejemplo)', '+34 600 000 104', 'Pregunta por precios', 'qualified', null, 'Ejemplo', 'Contacto de ejemplo: puedes borrarlo.') returning id into c4;

  insert into appointments (organization_id, agent_id, contact_id, service, price, starts_at, ends_at, status, notes) values
    (p_org, v_agent, c1, 'Servicio estándar', 45, (d1 + time '10:00') at time zone tz, (d1 + time '11:00') at time zone tz, 'confirmada', 'Cita de ejemplo'),
    (p_org, v_agent, c2, 'Servicio premium', 70, (d2 + time '17:00') at time zone tz, (d2 + time '18:30') at time zone tz, 'confirmada', 'Cita de ejemplo'),
    (p_org, null, c3, 'Consulta inicial', 25, (d0 - 2 + time '12:00') at time zone tz, (d0 - 2 + time '12:30') at time zone tz, 'completada', 'Cita de ejemplo');
end $$;
revoke all on function public.seed_trial_data(uuid) from public, anon, authenticated;

-- ---------- Alta de empresa (ahora con datos de ejemplo y respetando "Permitir registro autónomo") ----------
create or replace function public.create_organization(p_name text, p_sector text default null, p_domain text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_org uuid; v_plan plans%rowtype; v_trial int; v_name text := trim(coalesce(p_name, ''));
begin
  if auth.uid() is null then raise exception 'Debes iniciar sesión.'; end if;
  if coalesce((select (data->>'allow_signups')::boolean from platform_settings where id = 1), true) = false and not public.is_platform_admin() then
    raise exception 'El registro está cerrado por ahora. Escríbenos para solicitar acceso.';
  end if;
  if exists (select 1 from organization_members where user_id = auth.uid()) then raise exception 'Tu usuario ya pertenece a una empresa.'; end if;
  if char_length(v_name) < 2 or char_length(v_name) > 120 then raise exception 'Indica un nombre de empresa válido.'; end if;
  insert into profiles (id, email, full_name) select id, email, split_part(email, '@', 1) from auth.users where id = auth.uid() on conflict (id) do nothing;
  select * into v_plan from plans where id = coalesce((select data->>'default_plan_id' from platform_settings where id = 1), 'pro') and active;
  if not found then select * into v_plan from plans where active order by price limit 1; end if;
  v_trial := greatest(coalesce((select (data->>'trial_days')::int from platform_settings where id = 1), 3), 1);
  insert into organizations (name, sector, domain, plan_id, status, message_limit, contact_name, contact_email, trial_ends_at, renews_at)
  select v_name, nullif(trim(p_sector), ''), nullif(trim(p_domain), ''), v_plan.id, 'trial', v_plan.max_messages, p.full_name, p.email,
         now() + make_interval(days => v_trial), now() + make_interval(days => v_trial)
  from profiles p where p.id = auth.uid()
  returning id into v_org;
  insert into organization_members (organization_id, user_id, role) values (v_org, auth.uid(), 'org_owner');
  perform public.seed_trial_data(v_org);
  insert into notifications (scope, organization_id, tone, title, body, href)
  values ('org', v_org, 'success', '¡Bienvenido a Vestra!',
          'Tu prueba gratis dura ' || v_trial || ' días. Prueba el agente de ejemplo y mira la agenda: todo lo puedes cambiar.', 'cliente/agentes.html');
  insert into notifications (scope, organization_id, tone, title, body, href)
  values ('platform', null, 'info', 'Nueva prueba gratis: ' || v_name, 'Alta autónoma · ' || v_trial || ' días de prueba', null);
  insert into subscription_events (organization_id, type, label, impact) values (v_org, 'new', 'Nueva alta ' || v_plan.name || ' (prueba)', 0);
  insert into audit_logs (actor_id, actor_name, actor_type, action, resource, organization_id)
  select auth.uid(), p.full_name, 'org_user', 'tenant.create', v_name || ' (' || v_plan.name || ')', v_org from profiles p where p.id = auth.uid();
  return v_org;
end $$;
revoke all on function public.create_organization(text, text, text) from public, anon;
grant execute on function public.create_organization(text, text, text) to authenticated;

-- ---------- Solicitud de plan (mientras no haya pasarela de pagos) ----------
-- El cliente pide un plan; el equipo de Vestra recibe el aviso y lo activa desde el panel maestro.
create or replace function public.request_plan(p_plan text) returns void
language plpgsql security definer set search_path = public as $$
declare v_org uuid; o record; pl record;
begin
  if auth.uid() is null then raise exception 'Debes iniciar sesión.'; end if;
  select organization_id into v_org from organization_members
   where user_id = auth.uid() and role in ('org_owner', 'org_admin') limit 1;
  if v_org is null then raise exception 'Solo el propietario o un administrador puede elegir el plan.'; end if;
  select id, name into pl from plans where id = p_plan and active;
  if not found then raise exception 'Plan no válido.'; end if;
  select name, contact_email into o from organizations where id = v_org;
  if exists (select 1 from notifications where scope = 'platform' and title = 'Solicitud de plan: ' || o.name and created_at > now() - interval '10 minutes') then
    raise exception 'Ya hemos recibido tu solicitud. Te contactaremos en breve.';
  end if;
  insert into notifications (scope, organization_id, tone, title, body, href)
  values ('platform', null, 'warning', 'Solicitud de plan: ' || o.name, 'Quiere el plan ' || pl.name || coalesce(' · ' || o.contact_email, ''), 'admin/suscripciones.html');
  insert into notifications (scope, organization_id, tone, title, body, href)
  values ('org', v_org, 'success', 'Solicitud enviada', 'Has pedido el plan ' || pl.name || '. Te contactaremos para activarlo.', 'cliente/facturacion.html');
  insert into audit_logs (actor_id, actor_name, actor_type, action, resource, organization_id)
  select auth.uid(), p.full_name, 'org_user', 'plan.request', pl.name, v_org from profiles p where p.id = auth.uid();
end $$;
revoke all on function public.request_plan(text) from public, anon;
grant execute on function public.request_plan(text) to authenticated;