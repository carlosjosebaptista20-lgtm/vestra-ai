-- =====================================================================================
-- Vestra AI — esquema inicial (multiempresa por organization_id + RLS)
-- Ejecutar en: Supabase → SQL Editor (proyecto NUEVO o vacío). Idempotente en lo posible.
-- El navegador usa solo la anon key: todo el aislamiento lo imponen estas políticas.
-- Las tablas de dinero, uso, auditoría y ejecuciones solo las escribe el servidor (service_role).
-- =====================================================================================

create extension if not exists pgcrypto;
create extension if not exists vector;

-- ---------- Tipos ----------
do $$ begin
  create type org_role as enum ('org_owner','org_admin','supervisor','operator','viewer');
exception when duplicate_object then null; end $$;
do $$ begin
  create type org_status as enum ('active','trial','review','suspended');
exception when duplicate_object then null; end $$;

-- ---------- Catálogo y organizaciones ----------
create table if not exists plans (
  id text primary key,
  name text not null,
  description text default '',
  price numeric(10,2) not null check (price >= 0),
  price_yearly numeric(10,2),
  overage_price numeric(10,2),
  trial_days int,
  max_agents int,                       -- null = ilimitado
  max_messages int not null,
  max_lines int not null,
  storage_mb int not null default 500,
  extra text default '',
  features text[] not null default '{}',
  highlighted boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  domain text,
  sector text,
  plan_id text not null references plans(id),
  status org_status not null default 'trial',
  message_limit int not null,
  addon_mrr numeric(10,2) not null default 0,
  tax_id text,
  timezone text not null default 'Europe/Madrid',
  language text not null default 'es',
  contact_name text,
  contact_email text,
  renews_at timestamptz,
  trial_ends_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists organization_members (
  organization_id uuid not null references organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role org_role not null default 'viewer',
  status text not null default 'active' check (status in ('active','invited','disabled')),
  created_at timestamptz not null default now(),
  primary key (organization_id, user_id)
);

create table if not exists platform_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'support' check (role in ('owner','operations','support','finance')),
  created_at timestamptz not null default now()
);

-- ---------- Funciones auxiliares de seguridad ----------
create or replace function public.is_platform_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from platform_admins where user_id = auth.uid())
$$;

create or replace function public.my_org_ids() returns setof uuid
language sql stable security definer set search_path = public as $$
  select organization_id from organization_members where user_id = auth.uid() and status = 'active'
$$;

create or replace function public.has_org_role(org uuid, roles org_role[]) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from organization_members
                 where user_id = auth.uid() and organization_id = org and status = 'active' and role = any(roles))
$$;

-- ---------- Negocio (todas con organization_id) ----------
create table if not exists channels (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  number text not null,
  label text default '',
  status text not null default 'pending' check (status in ('pending','connected','paused','error')),
  waba_id text,
  phone_number_id text unique,          -- lo usa el webhook de Meta para saber la organización
  created_at timestamptz not null default now()
);

create table if not exists documents (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  name text not null,
  size bigint not null default 0,
  type text,
  storage_path text,
  status text not null default 'pending' check (status in ('pending','indexed','error')),
  uploaded_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);

create table if not exists document_chunks (
  id bigserial primary key,
  organization_id uuid not null references organizations(id) on delete cascade,
  document_id uuid not null references documents(id) on delete cascade,
  content text not null,
  embedding vector(1536)
);

create table if not exists agents (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  name text not null,
  type text not null default 'personalizado' check (type in ('citas','informacion','ventas','personalizado')),
  objective text,
  channel_id uuid references channels(id) on delete set null,
  tone text,
  temperature numeric(3,2) not null default 0.3,
  system_prompt text default '',
  welcome text default '' check (char_length(welcome) <= 1024),
  rules jsonb not null default '{"human_handoff": true, "urgency": true}',
  tools jsonb not null default '{"knowledge": true, "calendar": false, "sheets": false, "handoff": true}',
  services jsonb not null default '[]',   -- [{name, duration_min, price}]
  hours jsonb not null default '{"days":[0,1,2,3,4,5],"open":"09:00","close":"18:00"}',
  timezone text not null default 'Europe/Madrid',
  currency text not null default 'EUR',
  icon text default 'bot',
  description text default '',
  status text not null default 'draft' check (status in ('draft','active','paused')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists agent_documents (
  agent_id uuid not null references agents(id) on delete cascade,
  document_id uuid not null references documents(id) on delete cascade,
  organization_id uuid not null references organizations(id) on delete cascade,
  primary key (agent_id, document_id)
);

create table if not exists contacts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  name text,
  phone text not null,
  email text,
  interest text,
  stage text not null default 'nuevo',
  value numeric(10,2),
  score int,
  summary text,
  source text default 'whatsapp',
  created_at timestamptz not null default now(),
  unique (organization_id, phone)
);

create table if not exists conversations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  contact_id uuid not null references contacts(id) on delete cascade,
  agent_id uuid references agents(id) on delete set null,
  channel_id uuid references channels(id) on delete set null,
  status text not null default 'ai' check (status in ('ai','handoff','human','resolved')),
  intent text,
  unread int not null default 0,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create table if not exists messages (
  id bigserial primary key,
  organization_id uuid not null references organizations(id) on delete cascade,
  conversation_id uuid not null references conversations(id) on delete cascade,
  sender text not null check (sender in ('contact','ai','operator','system')),
  text text not null,
  author_id uuid references auth.users(id),
  delivery text not null default 'queued' check (delivery in ('queued','sent','delivered','read','failed')),
  wa_message_id text,
  latency_ms int,
  tokens_in int,
  tokens_out int,
  created_at timestamptz not null default now()
);

create table if not exists appointments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  agent_id uuid references agents(id) on delete set null,
  contact_id uuid references contacts(id) on delete set null,
  conversation_id uuid references conversations(id) on delete set null,
  service text not null,
  price numeric(10,2),
  starts_at timestamptz not null,
  ends_at timestamptz not null check (ends_at > starts_at),
  status text not null default 'confirmada' check (status in ('confirmada','reprogramada','cancelada','completada')),
  calendar_event_id text,
  sheet_row text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists automations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  name text not null,
  trigger text not null,
  webhook_url text,
  enabled boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists api_keys (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  label text not null,
  prefix text not null,
  hash text not null,                   -- nunca se guarda la clave en claro
  last_used_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists org_integrations (
  organization_id uuid not null references organizations(id) on delete cascade,
  provider text not null check (provider in ('google','whatsapp')),
  status text not null default 'not_connected',
  settings jsonb not null default '{}',  -- p. ej. calendar_id, spreadsheet_id (sin tokens)
  updated_at timestamptz not null default now(),
  primary key (organization_id, provider)
);

-- Secretos (tokens OAuth/Meta): sin políticas para clientes → solo service_role
create table if not exists integration_secrets (
  organization_id uuid not null references organizations(id) on delete cascade,
  provider text not null,
  secret jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (organization_id, provider)
);

-- ---------- Escritas solo por el servidor ----------
create table if not exists subscription_events (
  id bigserial primary key,
  organization_id uuid not null references organizations(id) on delete cascade,
  type text not null, label text not null, impact numeric(10,2) default 0,
  created_at timestamptz not null default now()
);
create table if not exists payments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  number text not null unique, concept text, amount numeric(10,2) not null,
  status text not null default 'pending' check (status in ('paid','pending','failed','refunded')),
  provider_invoice_id text, issued_at timestamptz not null default now()
);
create table if not exists usage_daily (
  organization_id uuid not null references organizations(id) on delete cascade,
  date date not null, messages_in int default 0, messages_out int default 0,
  tokens bigint default 0, cost_llm numeric(10,4) default 0, cost_meta numeric(10,4) default 0,
  primary key (organization_id, date)
);
create table if not exists automation_runs (
  id bigserial primary key,
  organization_id uuid not null references organizations(id) on delete cascade,
  automation_id uuid references automations(id) on delete cascade,
  status text, response_code int, created_at timestamptz not null default now()
);
create table if not exists audit_logs (
  id bigserial primary key,
  actor_id uuid, actor_type text, action text not null, resource text,
  organization_id uuid references organizations(id) on delete set null,
  created_at timestamptz not null default now()
);
create table if not exists tickets (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  number text not null unique, subject text not null,
  priority text not null default 'media', status text not null default 'abierto',
  assignee_id uuid references auth.users(id), sla_due_at timestamptz,
  created_at timestamptz not null default now()
);
create table if not exists notifications (
  id bigserial primary key,
  scope text not null check (scope in ('org','platform')),
  organization_id uuid references organizations(id) on delete cascade,
  title text not null, body text, href text, read boolean not null default false,
  created_at timestamptz not null default now()
);
create table if not exists platform_settings (
  id int primary key default 1 check (id = 1),
  data jsonb not null default '{}'
);

-- ---------- Índices ----------
create index if not exists idx_agents_org on agents(organization_id);
create index if not exists idx_conv_org_updated on conversations(organization_id, updated_at desc);
create index if not exists idx_msg_conv on messages(conversation_id, created_at);
create index if not exists idx_appt_org_start on appointments(organization_id, starts_at);
create index if not exists idx_contacts_org on contacts(organization_id);
create index if not exists idx_chunks_doc on document_chunks(document_id);

-- ---------- RLS ----------
do $$
declare t text;
begin
  foreach t in array array['plans','organizations','organization_members','platform_admins','channels','documents',
    'document_chunks','agents','agent_documents','contacts','conversations','messages','appointments','automations',
    'api_keys','org_integrations','integration_secrets','subscription_events','payments','usage_daily',
    'automation_runs','audit_logs','tickets','notifications','platform_settings']
  loop
    execute format('alter table %I enable row level security', t);
  end loop;
end $$;

-- Planes: lectura pública de los activos; escritura solo admins de plataforma
drop policy if exists plans_read on plans;
create policy plans_read on plans for select using (active or public.is_platform_admin());
drop policy if exists plans_admin on plans;
create policy plans_admin on plans for all using (public.is_platform_admin()) with check (public.is_platform_admin());

-- Organizaciones: miembros leen la suya; owner/admin editan datos básicos; admins de plataforma todo
drop policy if exists org_read on organizations;
create policy org_read on organizations for select using (id in (select public.my_org_ids()) or public.is_platform_admin());
drop policy if exists org_update on organizations;
create policy org_update on organizations for update
  using (public.has_org_role(id, array['org_owner','org_admin']::org_role[]) or public.is_platform_admin())
  with check (public.has_org_role(id, array['org_owner','org_admin']::org_role[]) or public.is_platform_admin());
drop policy if exists org_admin_all on organizations;
create policy org_admin_all on organizations for all using (public.is_platform_admin()) with check (public.is_platform_admin());

drop policy if exists members_read on organization_members;
create policy members_read on organization_members for select using (organization_id in (select public.my_org_ids()) or public.is_platform_admin());
drop policy if exists members_manage on organization_members;
create policy members_manage on organization_members for all
  using (public.has_org_role(organization_id, array['org_owner','org_admin']::org_role[]) or public.is_platform_admin())
  with check (public.has_org_role(organization_id, array['org_owner','org_admin']::org_role[]) or public.is_platform_admin());

drop policy if exists padmins_read on platform_admins;
create policy padmins_read on platform_admins for select using (public.is_platform_admin());

-- Pauta común: leer = miembro activo (o admin de plataforma); escribir = roles indicados
create or replace function pg_temp.org_policies(tbl text, writers text) returns void language plpgsql as $f$
begin
  execute format('drop policy if exists %1$s_read on %1$I', tbl);
  execute format('create policy %1$s_read on %1$I for select using (organization_id in (select public.my_org_ids()) or public.is_platform_admin())', tbl);
  execute format('drop policy if exists %1$s_write on %1$I', tbl);
  execute format('create policy %1$s_write on %1$I for all using (public.has_org_role(organization_id, %2$L::org_role[]) or public.is_platform_admin()) with check (public.has_org_role(organization_id, %2$L::org_role[]) or public.is_platform_admin())', tbl, writers);
end $f$;

select pg_temp.org_policies('agents',          '{org_owner,org_admin,supervisor}');
select pg_temp.org_policies('agent_documents', '{org_owner,org_admin,supervisor}');
select pg_temp.org_policies('documents',       '{org_owner,org_admin,supervisor}');
select pg_temp.org_policies('channels',        '{org_owner,org_admin}');
select pg_temp.org_policies('automations',     '{org_owner,org_admin}');
select pg_temp.org_policies('api_keys',        '{org_owner,org_admin}');
select pg_temp.org_policies('org_integrations','{org_owner,org_admin}');
select pg_temp.org_policies('contacts',        '{org_owner,org_admin,supervisor,operator}');
select pg_temp.org_policies('conversations',   '{org_owner,org_admin,supervisor,operator}');
select pg_temp.org_policies('messages',        '{org_owner,org_admin,supervisor,operator}');
select pg_temp.org_policies('appointments',    '{org_owner,org_admin,supervisor,operator}');

-- Solo lectura para miembros (las escribe el servidor con service_role)
do $$
declare t text;
begin
  foreach t in array array['document_chunks','subscription_events','payments','usage_daily','automation_runs','tickets']
  loop
    execute format('drop policy if exists %1$s_read on %1$I', t);
    execute format('create policy %1$s_read on %1$I for select using (organization_id in (select public.my_org_ids()) or public.is_platform_admin())', t);
  end loop;
end $$;

drop policy if exists notif_read on notifications;
create policy notif_read on notifications for select
  using ((scope = 'org' and organization_id in (select public.my_org_ids())) or (scope = 'platform' and public.is_platform_admin()));
drop policy if exists notif_mark on notifications;
create policy notif_mark on notifications for update
  using ((scope = 'org' and organization_id in (select public.my_org_ids())) or (scope = 'platform' and public.is_platform_admin()))
  with check ((scope = 'org' and organization_id in (select public.my_org_ids())) or (scope = 'platform' and public.is_platform_admin()));

drop policy if exists audit_read on audit_logs;
create policy audit_read on audit_logs for select using (public.is_platform_admin());
drop policy if exists settings_admin on platform_settings;
create policy settings_admin on platform_settings for all using (public.is_platform_admin()) with check (public.is_platform_admin());
-- integration_secrets: sin políticas a propósito (solo service_role)

-- ---------- Acceso por la Data API (las políticas RLS de arriba siguen filtrando cada fila) ----------
grant usage on schema public to anon, authenticated;
grant select on plans to anon;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
revoke all on integration_secrets from anon, authenticated;
grant execute on function public.is_platform_admin(), public.my_org_ids(), public.has_org_role(uuid, org_role[]) to authenticated;

-- ---------- Datos iniciales ----------
insert into plans (id, name, price, max_agents, max_messages, max_lines, extra, highlighted) values
  ('pro', 'Pro', 190, 3, 8000, 2, 'Soporte por email', false),
  ('empresarial', 'Empresarial', 490, 10, 25000, 5, 'Automatizaciones dedicadas · SLA < 2 h', true),
  ('enterprise', 'Enterprise', 1250, null, 100000, 20, 'SLA dedicado + VPC privada', false)
on conflict (id) do nothing;
insert into platform_settings (id, data) values (1, '{"trial_days": 14, "default_plan_id": "pro"}') on conflict (id) do nothing;
