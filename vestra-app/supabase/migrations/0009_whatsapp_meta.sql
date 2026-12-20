-- Vestra AI — 0009: WhatsApp con la API oficial de Meta (Cloud API).
-- - channel_secrets: el token de Meta de cada línea. Sin políticas: solo el servidor (service_role) lo lee y escribe.
-- - Los clientes NO pueden marcar una línea como conectada ni cambiar su phone_number_id / waba_id:
--   eso solo lo hace el servidor después de comprobar el token con Meta. Así una empresa no puede
--   "apropiarse" del número de otra y recibir sus mensajes.
-- - Un mensaje de Meta nunca se guarda dos veces (wa_message_id único).

-- ---------- Token de Meta por línea (solo servidor) ----------
create table if not exists channel_secrets (
  channel_id uuid primary key references channels(id) on delete cascade,
  organization_id uuid not null references organizations(id) on delete cascade,
  access_token text not null,
  updated_at timestamptz not null default now()
);
alter table channel_secrets enable row level security;
revoke all on channel_secrets from anon, authenticated;
grant select, insert, update, delete on channel_secrets to service_role;

-- ---------- Mensajes de WhatsApp sin duplicados ----------
create unique index if not exists uq_messages_wa_id on messages(wa_message_id) where wa_message_id is not null;
create index if not exists idx_conv_contact_channel on conversations(organization_id, contact_id, channel_id, updated_at desc);

-- ---------- Protección de los campos de conexión ----------
create or replace function public.guard_channel_connection() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- Servidor (service_role) o consola SQL: sin restricciones
  if coalesce(auth.role(), '') not in ('authenticated', 'anon') then return new; end if;
  if tg_op = 'INSERT' then
    new.status := case when new.status = 'paused' then 'paused' else 'pending' end;
    new.phone_number_id := null; new.waba_id := null;
    return new;
  end if;
  if new.phone_number_id is distinct from old.phone_number_id or new.waba_id is distinct from old.waba_id then
    raise exception 'La conexión con Meta solo la puede cambiar el servidor.' using errcode = '42501';
  end if;
  -- Pausar / reanudar sí; marcar como conectada solo si el servidor ya la verificó antes
  if new.status is distinct from old.status then
    if new.status = 'error' or (new.status = 'connected' and old.phone_number_id is null) then
      raise exception 'Solo el servidor puede marcar la línea como conectada.' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists channels_guard_connection on channels;
create trigger channels_guard_connection before insert or update on channels
  for each row execute function public.guard_channel_connection();

-- ---------- Avisos salientes: honestidad sobre lo que aún no se envía ----------
-- Meta solo deja escribir primero a un cliente (recordatorios, avisos al dueño) con PLANTILLAS aprobadas.
-- Hasta que existan, los avisos vencidos quedan como 'sin_canal' con el motivo real, también si hay línea conectada.
create or replace function public.process_outbox() returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update message_outbox m set status = 'sin_canal', attempts = attempts + 1,
         error = case when exists (select 1 from channels c where c.organization_id = m.organization_id and c.status = 'connected')
                      then 'Falta una plantilla aprobada por Meta para escribir primero al cliente'
                      else 'WhatsApp no está conectado' end
   where m.status = 'pendiente' and m.send_at <= now();
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.process_outbox() from public, anon, authenticated;
