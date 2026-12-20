-- Vestra AI — 0002: perfiles de usuario, alta segura de empresa, auditoría y columnas de la UI

-- ---------- Columnas que usa la interfaz ----------
alter table agents add column if not exists tagline text default '';
alter table agents add column if not exists model text default '';
alter table contacts add column if not exists notes text default '';
alter table contacts alter column stage set default 'new';
alter table messages add column if not exists author_name text;
alter table documents add column if not exists uploaded_by_name text;
alter table notifications add column if not exists tone text default 'neutral';
alter table payments add column if not exists method text;
alter table audit_logs add column if not exists actor_name text;
alter table tickets add column if not exists assignee_name text default '';
alter table tickets add column if not exists messages jsonb not null default '[]';

-- ---------- Perfiles (nombre visible de cada usuario) ----------
create table if not exists profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  email text,
  title text default '',
  last_seen_at timestamptz,
  created_at timestamptz not null default now()
);
alter table profiles enable row level security;
drop policy if exists profiles_self on profiles;
create policy profiles_self on profiles for all using (id = auth.uid()) with check (id = auth.uid());
drop policy if exists profiles_org on profiles;
create policy profiles_org on profiles for select using (
  public.is_platform_admin() or exists (
    select 1 from organization_members m where m.user_id = profiles.id and m.organization_id in (select public.my_org_ids())));
grant select, insert, update on profiles to authenticated;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, full_name, email)
  values (new.id, coalesce(nullif(new.raw_user_meta_data->>'full_name', ''), split_part(new.email, '@', 1)), new.email)
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- ---------- Alta de empresa: el usuario autenticado crea SU empresa y queda como propietario ----------
-- No recibe organization_id ni rol desde el navegador: todo se decide aquí, en el servidor.
create or replace function public.create_organization(p_name text, p_sector text default null, p_domain text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_org uuid; v_plan plans%rowtype; v_trial int; v_name text := trim(coalesce(p_name, ''));
begin
  if auth.uid() is null then raise exception 'Debes iniciar sesión.'; end if;
  if exists (select 1 from organization_members where user_id = auth.uid()) then raise exception 'Tu usuario ya pertenece a una empresa.'; end if;
  if char_length(v_name) < 2 or char_length(v_name) > 120 then raise exception 'Indica un nombre de empresa válido.'; end if;
  insert into profiles (id, email, full_name) select id, email, split_part(email, '@', 1) from auth.users where id = auth.uid() on conflict (id) do nothing;
  select * into v_plan from plans where id = coalesce((select data->>'default_plan_id' from platform_settings where id = 1), 'pro') and active;
  if not found then select * into v_plan from plans where active order by price limit 1; end if;
  v_trial := coalesce((select (data->>'trial_days')::int from platform_settings where id = 1), 14);
  insert into organizations (name, sector, domain, plan_id, status, message_limit, contact_name, contact_email, trial_ends_at, renews_at)
  select v_name, nullif(trim(p_sector), ''), nullif(trim(p_domain), ''), v_plan.id, 'trial', v_plan.max_messages, p.full_name, p.email,
         now() + make_interval(days => v_trial), now() + make_interval(days => v_trial)
  from profiles p where p.id = auth.uid()
  returning id into v_org;
  insert into organization_members (organization_id, user_id, role) values (v_org, auth.uid(), 'org_owner');
  insert into subscription_events (organization_id, type, label, impact) values (v_org, 'new', 'Nueva alta ' || v_plan.name || ' (prueba)', 0);
  insert into audit_logs (actor_id, actor_name, actor_type, action, resource, organization_id)
  select auth.uid(), p.full_name, 'org_user', 'tenant.create', v_name || ' (' || v_plan.name || ')', v_org from profiles p where p.id = auth.uid();
  return v_org;
end $$;
revoke all on function public.create_organization(text, text, text) from public, anon;
grant execute on function public.create_organization(text, text, text) to authenticated;

-- ---------- Auditoría desde la app: el actor y la pertenencia los fija el servidor ----------
create or replace function public.log_audit(p_action text, p_resource text, p_org uuid default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return; end if;
  if p_org is not null and not (public.is_platform_admin() or p_org in (select public.my_org_ids())) then return; end if;
  insert into audit_logs (actor_id, actor_name, actor_type, action, resource, organization_id)
  select auth.uid(), coalesce(p.full_name, p.email), case when public.is_platform_admin() then 'platform_admin' else 'org_user' end,
         left(p_action, 80), left(p_resource, 300), p_org
  from profiles p where p.id = auth.uid();
end $$;
revoke all on function public.log_audit(text, text, uuid) from public, anon;
grant execute on function public.log_audit(text, text, uuid) to authenticated;

-- ---------- Escritura del panel maestro en tablas de servidor ----------
do $$
declare t text;
begin
  foreach t in array array['subscription_events','payments','tickets','usage_daily']
  loop
    execute format('drop policy if exists %1$s_admin on %1$I', t);
    execute format('create policy %1$s_admin on %1$I for all using (public.is_platform_admin()) with check (public.is_platform_admin())', t);
  end loop;
end $$;
drop policy if exists notif_insert on notifications;
create policy notif_insert on notifications for insert with check (
  (scope = 'org' and organization_id in (select public.my_org_ids())) or public.is_platform_admin());
drop policy if exists padmins_manage on platform_admins;
create policy padmins_manage on platform_admins for all using (public.is_platform_admin()) with check (public.is_platform_admin());
grant select on platform_settings to authenticated;
