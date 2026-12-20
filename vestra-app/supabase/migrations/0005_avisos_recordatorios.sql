-- Vestra AI — 0005: avisos y recordatorios directamente en la base de datos.
-- 1) Aviso al dueño (campana del panel) cuando entra una cita o un cliente nuevo.
-- 2) Cola de mensajes salientes (message_outbox): recordatorio al cliente X minutos antes de su cita
--    y aviso al dueño por WhatsApp. Se envían cuando WhatsApp esté conectado; hasta entonces NO se finge el envío:
--    al llegar su hora quedan en estado 'sin_canal'.
-- Todo va separado por organization_id y protegido por RLS: cada empresa solo ve lo suyo.

-- ---------- Preferencias de avisos por empresa ----------
alter table organizations add column if not exists notify jsonb not null default
  '{"owner_new_booking": true, "owner_new_contact": true, "client_reminder": true, "reminder_minutes": 60, "owner_phone": ""}';

-- ---------- Cola de mensajes salientes ----------
create table if not exists message_outbox (
  id bigserial primary key,
  organization_id uuid not null references organizations(id) on delete cascade,
  appointment_id uuid references appointments(id) on delete cascade,
  contact_id uuid references contacts(id) on delete set null,
  kind text not null check (kind in ('client_reminder', 'owner_new_booking', 'owner_new_contact')),
  channel text not null default 'whatsapp',
  recipient text,
  body text not null,
  send_at timestamptz not null default now(),
  status text not null default 'pendiente' check (status in ('pendiente', 'enviado', 'sin_canal', 'cancelado', 'fallido')),
  attempts int not null default 0,
  error text,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists idx_outbox_due on message_outbox(status, send_at);
create index if not exists idx_outbox_org on message_outbox(organization_id, send_at desc);
create unique index if not exists uq_outbox_reminder on message_outbox(appointment_id) where kind = 'client_reminder';

alter table message_outbox enable row level security;
-- Los miembros leen la cola de SU empresa; solo los triggers y el servidor escriben en ella.
drop policy if exists outbox_read on message_outbox;
create policy outbox_read on message_outbox for select
  using (organization_id in (select public.my_org_ids()) or public.is_platform_admin());
grant select on message_outbox to authenticated;

-- ---------- Disparador: cita creada / cambiada ----------
create or replace function public.appt_notify() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  o record; c record; tz text; mins int; due timestamptz; when_txt text; first_name text;
begin
  select id, name, timezone, notify into o from organizations where id = new.organization_id;
  tz := coalesce(nullif(o.timezone, ''), 'Europe/Madrid');
  select name, phone into c from contacts where id = new.contact_id;
  first_name := coalesce(nullif(split_part(coalesce(c.name, ''), ' ', 1), ''), 'hola');
  when_txt := to_char(new.starts_at at time zone tz, 'DD/MM') || ' a las ' || to_char(new.starts_at at time zone tz, 'HH24:MI');

  -- Aviso al dueño: solo al crearse la cita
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

  -- Recordatorio al cliente: se programa, se mueve si cambia la hora y se cancela si se cancela la cita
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
drop trigger if exists appointments_notify on appointments;
create trigger appointments_notify after insert or update of starts_at, status, contact_id, service on appointments
  for each row execute function public.appt_notify();

-- ---------- Disparador: cliente nuevo ----------
create or replace function public.contact_notify() returns trigger
language plpgsql security definer set search_path = public as $$
declare o record;
begin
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
drop trigger if exists contacts_notify on contacts;
create trigger contacts_notify after insert on contacts for each row execute function public.contact_notify();

-- ---------- Tarea programada (cada 5 minutos) ----------
-- Hoy no hay canal de envío: los mensajes vencidos de empresas SIN WhatsApp conectado pasan a 'sin_canal'
-- (visible en el panel). Cuando se conecte WhatsApp, el emisor enviará los 'pendiente' cuya hora haya llegado.
create or replace function public.process_outbox() returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update message_outbox m set status = 'sin_canal', error = 'WhatsApp no está conectado', attempts = attempts + 1
   where m.status = 'pendiente' and m.send_at <= now()
     and not exists (select 1 from org_integrations i where i.organization_id = m.organization_id and i.provider = 'whatsapp' and i.status = 'connected');
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.process_outbox() from public, anon, authenticated;

create extension if not exists pg_cron;
select cron.schedule('vestra-avisos', '*/5 * * * *', 'select public.process_outbox()');
