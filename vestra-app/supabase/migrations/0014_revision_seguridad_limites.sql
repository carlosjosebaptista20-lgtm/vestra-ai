-- Vestra AI — 0014: revisión general (seguridad, rendimiento y límite de mensajes del plan).
-- 1) Miembros: un administrador no puede quitar al propietario ni hacerse propietario; nadie cambia su propio rol;
--    la empresa nunca se queda sin propietario activo.
-- 2) Funciones de disparador: sin permiso de ejecución directa desde la API (avisos del Security Advisor).
-- 3) Rendimiento: auth.uid() se evalúa una sola vez en profiles; índices por empresa y fecha.
-- 4) Límite mensual de mensajes del plan: uso real por empresa (panel) y comprobación en el servidor (agente).

-- ---------- 1) Guardia de miembros ----------
create or replace function public.guard_members() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_org uuid; v_owner boolean;
begin
  -- El servidor (service_role / SQL) y el admin maestro no tienen restricción
  if auth.uid() is null or public.is_platform_admin() then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  v_org := case when tg_op = 'DELETE' then old.organization_id else new.organization_id end;
  -- Alta de una empresa nueva: su creador entra como propietario
  if tg_op = 'INSERT' and new.role = 'org_owner' and new.user_id = auth.uid()
     and not exists (select 1 from organization_members m where m.organization_id = new.organization_id) then
    return new;
  end if;
  v_owner := public.has_org_role(v_org, array['org_owner']::org_role[]);
  if tg_op = 'UPDATE' and (new.organization_id <> old.organization_id or new.user_id <> old.user_id) then
    raise exception 'No se puede mover un miembro a otra empresa.';
  end if;
  if tg_op = 'UPDATE' and new.user_id = auth.uid() and new.role is distinct from old.role then
    raise exception 'No puedes cambiar tu propio rol.';
  end if;
  -- Solo un propietario da, quita o modifica el rol de propietario
  if not v_owner and ((tg_op in ('INSERT', 'UPDATE') and new.role = 'org_owner')
                   or (tg_op in ('UPDATE', 'DELETE') and old.role = 'org_owner')) then
    raise exception 'Solo el propietario puede gestionar a otro propietario.';
  end if;
  -- La empresa nunca se queda sin propietario activo
  if tg_op in ('UPDATE', 'DELETE') and old.role = 'org_owner' and old.status = 'active'
     and (tg_op = 'DELETE' or new.role <> 'org_owner' or new.status <> 'active')
     and not exists (select 1 from organization_members m where m.organization_id = old.organization_id
                       and m.role = 'org_owner' and m.status = 'active' and m.user_id <> old.user_id) then
    raise exception 'La empresa debe tener al menos un propietario activo.';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
drop trigger if exists organization_members_guard on organization_members;
create trigger organization_members_guard before insert or update or delete on organization_members
  for each row execute function public.guard_members();

-- ---------- 2) Funciones de disparador: no se pueden llamar directamente desde la API ----------
-- (los disparadores siguen funcionando: PostgreSQL no comprueba EXECUTE al dispararlos)
do $$
declare f text;
begin
  foreach f in array array['ai_budget_check()', 'ai_usage_cost()', 'appt_notify()', 'contact_notify()',
    'guard_channel_connection()', 'guard_channel_plan()', 'guard_org_billing()', 'guard_trial()',
    'handle_new_user()', 'guard_members()']
  loop
    if to_regprocedure('public.' || f) is not null then
      execute format('revoke execute on function public.%s from public, anon, authenticated', f);
    end if;
  end loop;
end $$;

-- ---------- 3) Rendimiento ----------
drop policy if exists profiles_self on profiles;
create policy profiles_self on profiles for all using (id = (select auth.uid())) with check (id = (select auth.uid()));

create index if not exists idx_msg_org_created on messages(organization_id, created_at desc);
create index if not exists idx_contacts_org_phone on contacts(organization_id, phone);
create index if not exists idx_conv_contact on conversations(contact_id);
create index if not exists idx_notif_org_created on notifications(organization_id, created_at desc);
create index if not exists idx_audit_created on audit_logs(created_at desc);

-- ---------- 4) Límite mensual de mensajes ----------
-- Uso real (entrantes + respuestas de la IA) desde una fecha; respeta RLS: cada usuario ve solo sus empresas
create or replace function public.message_usage(p_since timestamptz default null)
returns table(organization_id uuid, messages bigint, ai_messages bigint)
language sql stable security invoker set search_path = public as $$
  select m.organization_id, count(*), count(*) filter (where m.sender = 'ai')
  from messages m
  where m.sender in ('contact', 'ai') and m.created_at >= coalesce(p_since, date_trunc('month', now()))
  group by m.organization_id
$$;
revoke all on function public.message_usage(timestamptz) from public, anon;
grant execute on function public.message_usage(timestamptz) to authenticated;

-- Cuota del mes de una empresa (solo el servidor la consulta antes de que el agente responda)
create or replace function public.org_message_quota(p_org uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'used', (select count(*) from messages m where m.organization_id = p_org and m.sender in ('contact', 'ai')
               and m.created_at >= date_trunc('month', now())),
    'limit', (select o.message_limit from organizations o where o.id = p_org))
$$;
revoke all on function public.org_message_quota(uuid) from public, anon, authenticated;
grant execute on function public.org_message_quota(uuid) to service_role;
