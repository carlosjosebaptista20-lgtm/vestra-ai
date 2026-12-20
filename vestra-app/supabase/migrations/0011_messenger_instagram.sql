-- Vestra AI — 0011: Messenger e Instagram además de WhatsApp, y canales según el paquete.
-- - channels.type: whatsapp | messenger | instagram. Messenger e Instagram se conectan con una página de Facebook
--   (page_id) y, en Instagram, con la cuenta profesional vinculada (ig_account_id). Solo el servidor los escribe.
-- - plans.channel_types: qué tipos de canal incluye cada paquete. La base de datos lo hace cumplir junto con max_lines.
-- - contacts: los clientes de Messenger / Instagram no tienen teléfono; se identifican por su id de Meta.

-- ---------- Canales ----------
alter table channels add column if not exists type text not null default 'whatsapp';
alter table channels drop constraint if exists channels_type_check;
alter table channels add constraint channels_type_check check (type in ('whatsapp', 'messenger', 'instagram'));
alter table channels add column if not exists page_id text;
alter table channels add column if not exists ig_account_id text;
create unique index if not exists uq_channels_messenger_page on channels(page_id) where type = 'messenger' and page_id is not null;
create unique index if not exists uq_channels_ig_account on channels(ig_account_id) where ig_account_id is not null;

-- ---------- Paquetes ----------
alter table plans add column if not exists channel_types text[] not null default '{whatsapp,messenger,instagram}';
alter table plans drop constraint if exists plans_channel_types_check;
alter table plans add constraint plans_channel_types_check
  check (channel_types <@ array['whatsapp', 'messenger', 'instagram']::text[] and cardinality(channel_types) > 0);

-- ---------- Contactos de Messenger / Instagram ----------
alter table contacts alter column phone drop not null;
alter table contacts add column if not exists messenger_id text;
alter table contacts add column if not exists instagram_id text;
alter table contacts add column if not exists instagram_username text;
create unique index if not exists uq_contacts_messenger on contacts(organization_id, messenger_id) where messenger_id is not null;
create unique index if not exists uq_contacts_instagram on contacts(organization_id, instagram_id) where instagram_id is not null;

-- ---------- Protección de la conexión (amplía 0009) ----------
create or replace function public.guard_channel_connection() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- Servidor (service_role) o consola SQL: sin restricciones
  if coalesce(auth.role(), '') not in ('authenticated', 'anon') then return new; end if;
  if tg_op = 'INSERT' then
    new.status := case when new.status = 'paused' then 'paused' else 'pending' end;
    new.phone_number_id := null; new.waba_id := null; new.page_id := null; new.ig_account_id := null;
    return new;
  end if;
  if new.type is distinct from old.type then
    raise exception 'El tipo de canal no se puede cambiar. Crea otra línea.' using errcode = '42501';
  end if;
  if new.phone_number_id is distinct from old.phone_number_id or new.waba_id is distinct from old.waba_id
     or new.page_id is distinct from old.page_id or new.ig_account_id is distinct from old.ig_account_id then
    raise exception 'La conexión con Meta solo la puede cambiar el servidor.' using errcode = '42501';
  end if;
  -- Pausar / reanudar sí; marcar como conectada solo si el servidor ya la verificó antes
  if new.status is distinct from old.status then
    if new.status = 'error' or (new.status = 'connected' and coalesce(old.phone_number_id, old.page_id) is null) then
      raise exception 'Solo el servidor puede marcar la línea como conectada.' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;

-- ---------- Límite de líneas y canales incluidos en el paquete ----------
create or replace function public.guard_channel_plan() returns trigger
language plpgsql security definer set search_path = public as $$
declare p plans%rowtype; n int;
begin
  if coalesce(auth.role(), '') not in ('authenticated', 'anon') then return new; end if;
  select pl.* into p from organizations o join plans pl on pl.id = o.plan_id where o.id = new.organization_id;
  if not found then return new; end if;
  if not (new.type = any(p.channel_types)) then
    raise exception 'Tu paquete no incluye %. Cambia de plan para añadir este canal.',
      case new.type when 'messenger' then 'Messenger' when 'instagram' then 'Instagram' else 'WhatsApp' end
      using errcode = '42501';
  end if;
  select count(*) into n from channels where organization_id = new.organization_id;
  if n >= p.max_lines then
    raise exception 'Tu plan permite % líneas. Cambia de plan para añadir más.', p.max_lines using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists channels_guard_plan on channels;
create trigger channels_guard_plan before insert on channels
  for each row execute function public.guard_channel_plan();
