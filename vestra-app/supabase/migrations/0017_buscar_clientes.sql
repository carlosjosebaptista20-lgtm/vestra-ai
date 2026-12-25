-- Vestra AI — 0017: «Buscar clientes» del panel maestro (negocios de Google Maps como posibles clientes de Vestra).
-- - lead_searches: cada búsqueda lanzada en Apify (actor compass/crawler-google-places), su estado y su costo.
-- - leads: un negocio por fila, sin repetidos (place_id de Google). Si vuelve a salir en otra búsqueda se actualiza,
--   pero se conservan la etapa, las notas y el análisis de IA.
-- - Son datos de la PLATAFORMA, no de una empresa: solo los ve el administrador maestro. No llevan organization_id.
-- - Solo el servidor (Edge Function lead-finder con service_role) crea búsquedas y negocios.
--   Desde el navegador el administrador solo puede cambiar etapa y notas, o borrar.

-- ---------- Búsquedas ----------
create table if not exists lead_searches (
  id uuid primary key default gen_random_uuid(),
  queries text[] not null,
  location text not null,
  language text not null default 'es-419',
  max_per_query int not null check (max_per_query between 1 and 200),
  with_contacts boolean not null default false,
  status text not null default 'starting' check (status in ('starting', 'running', 'importing', 'done', 'failed', 'stopped')),
  run_id text unique,
  dataset_id text,
  found int not null default 0,
  new_count int not null default 0,
  updated_count int not null default 0,
  closed_count int not null default 0,
  max_cost_usd numeric(10,2),
  cost_usd numeric(10,4),
  error text,
  created_by uuid references auth.users(id) on delete set null,
  created_by_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  finished_at timestamptz
);
create index if not exists idx_lead_searches_created on lead_searches(created_at desc);

-- ---------- Negocios encontrados ----------
create table if not exists leads (
  id uuid primary key default gen_random_uuid(),
  place_id text not null unique,
  name text not null,
  category text,
  categories text[] not null default '{}',
  phone text,
  phone_digits text,                       -- con prefijo de país, solo números (para wa.me); null si no se conoce
  phone_kind text check (phone_kind in ('mobile', 'landline', 'unknown')),
  website text,
  web_status text not null default 'none' check (web_status in ('none', 'social', 'own')),
  emails text[] not null default '{}',
  socials jsonb not null default '{}'::jsonb,
  address text,
  neighborhood text,
  city text,
  state text,
  country_code text,
  lat double precision,
  lng double precision,
  rating numeric(2,1),
  reviews int not null default 0,
  hours jsonb not null default '[]'::jsonb,
  maps_url text,
  score int not null default 0 check (score between 0 and 100),
  score_reasons text[] not null default '{}',
  potential text not null default 'regular' check (potential in ('good', 'regular', 'low')),
  potential_source text not null default 'rules' check (potential_source in ('rules', 'ai')),
  ai_summary text,
  ai_offer text,
  ai_message text,
  ai_at timestamptz,
  stage text not null default 'new' check (stage in ('new', 'contacted', 'interested', 'customer', 'discarded')),
  notes text not null default '' check (length(notes) <= 4000),
  contacted_at timestamptz,
  search_ids uuid[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  seen_at timestamptz not null default now()
);
create index if not exists idx_leads_score on leads(score desc, id);
create index if not exists idx_leads_ai_pending on leads(score desc) where ai_at is null;
create index if not exists idx_leads_searches on leads using gin (search_ids);

-- ---------- Permisos ----------
alter table lead_searches enable row level security;
alter table leads enable row level security;
revoke all on lead_searches, leads from public, anon, authenticated;
grant select, delete on lead_searches, leads to authenticated;
grant update (stage, notes) on leads to authenticated;
grant all on lead_searches, leads to service_role;

drop policy if exists lead_searches_read on lead_searches;
create policy lead_searches_read on lead_searches for select to authenticated using ((select public.is_platform_admin()));
drop policy if exists lead_searches_delete on lead_searches;
create policy lead_searches_delete on lead_searches for delete to authenticated using ((select public.is_platform_admin()));
drop policy if exists leads_read on leads;
create policy leads_read on leads for select to authenticated using ((select public.is_platform_admin()));
drop policy if exists leads_update on leads;
create policy leads_update on leads for update to authenticated
  using ((select public.is_platform_admin())) with check ((select public.is_platform_admin()));
drop policy if exists leads_delete on leads;
create policy leads_delete on leads for delete to authenticated using ((select public.is_platform_admin()));

-- Fecha de cambio y del primer contacto
create or replace function public.leads_touch() returns trigger
language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  if new.stage = 'contacted' and old.stage is distinct from new.stage and new.contacted_at is null then
    new.contacted_at := now();
  end if;
  return new;
end $$;
revoke execute on function public.leads_touch() from public, anon, authenticated;
drop trigger if exists leads_touch on leads;
create trigger leads_touch before update on leads for each row execute function public.leads_touch();

-- ---------- Importar resultados (solo servidor) ----------
create or replace function public.leads_import(p_search uuid, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_new int; v_upd int;
begin
  with src as (
    select distinct on (r.place_id) r.*
    from jsonb_to_recordset(coalesce(p_rows, '[]'::jsonb)) as r(
      place_id text, name text, category text, categories text[], phone text, phone_digits text, phone_kind text,
      website text, web_status text, emails text[], socials jsonb, address text, neighborhood text, city text, state text,
      country_code text, lat double precision, lng double precision, rating numeric, reviews int, hours jsonb, maps_url text,
      score int, score_reasons text[], potential text)
    where coalesce(r.place_id, '') <> '' and coalesce(r.name, '') <> ''
    order by r.place_id
  ), up as (
    insert into leads as l (place_id, name, category, categories, phone, phone_digits, phone_kind, website, web_status, emails, socials,
      address, neighborhood, city, state, country_code, lat, lng, rating, reviews, hours, maps_url, score, score_reasons, potential, search_ids)
    select place_id, name, category, coalesce(categories, '{}'), phone, phone_digits, phone_kind, website, coalesce(web_status, 'none'),
      coalesce(emails, '{}'), coalesce(socials, '{}'::jsonb), address, neighborhood, city, state, country_code, lat, lng, rating,
      coalesce(reviews, 0), coalesce(hours, '[]'::jsonb), maps_url, coalesce(score, 0), coalesce(score_reasons, '{}'),
      coalesce(potential, 'regular'), array[p_search]
    from src
    on conflict (place_id) do update set
      name = excluded.name, category = excluded.category, categories = excluded.categories,
      phone = excluded.phone, phone_digits = excluded.phone_digits, phone_kind = excluded.phone_kind,
      website = excluded.website, web_status = excluded.web_status,
      -- Una búsqueda sin «email y redes» no borra lo que ya se encontró antes
      emails = case when cardinality(excluded.emails) > 0 then excluded.emails else l.emails end,
      socials = l.socials || excluded.socials,
      address = excluded.address, neighborhood = excluded.neighborhood, city = excluded.city, state = excluded.state,
      country_code = excluded.country_code, lat = excluded.lat, lng = excluded.lng,
      rating = excluded.rating, reviews = excluded.reviews,
      hours = case when jsonb_array_length(excluded.hours) > 0 then excluded.hours else l.hours end,
      maps_url = excluded.maps_url, score = excluded.score, score_reasons = excluded.score_reasons,
      potential = case when l.potential_source = 'ai' then l.potential else excluded.potential end,
      search_ids = case when p_search = any(l.search_ids) then l.search_ids else l.search_ids || p_search end,
      seen_at = now()
    returning (xmax = 0) as is_new
  )
  select count(*) filter (where is_new), count(*) filter (where not is_new) into v_new, v_upd from up;
  return jsonb_build_object('new', v_new, 'updated', v_upd);
end $$;
revoke all on function public.leads_import(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.leads_import(uuid, jsonb) to service_role;

-- ---------- Consumo de OpenAI de esta sección ----------
-- El análisis de negocios no pertenece a ninguna empresa cliente, pero sí gasta el saldo de OpenAI:
-- se registra en ai_usage sin organización para que el gasto y el aviso de saldo sigan siendo exactos.
alter table ai_usage alter column organization_id drop not null;
alter table ai_usage drop constraint if exists ai_usage_source_check;
alter table ai_usage add constraint ai_usage_source_check
  check (source in ('test', 'whatsapp', 'transcription', 'leads') and (organization_id is not null or source = 'leads'));

create or replace function public.ai_usage_report(p_from timestamptz) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare b ai_budget; v jsonb;
begin
  if not public.is_platform_admin() then raise exception 'Solo el administrador maestro.' using errcode = '42501'; end if;
  select * into b from ai_budget where id = 1;
  select jsonb_build_object(
    'budget', jsonb_build_object(
      'price_in_per_m', b.price_in_per_m, 'price_out_per_m', b.price_out_per_m,
      'balance_usd', b.balance_usd, 'balance_since', b.balance_since, 'alert_pct', b.alert_pct,
      'out_of_credit_at', b.out_of_credit_at,
      'spent_since', public.ai_spent_since(b.balance_since),
      'spent_7d', (select coalesce(sum(cost_usd), 0) from ai_usage where created_at >= now() - interval '7 days'),
      'first_at', (select min(created_at) from ai_usage where created_at >= coalesce(b.balance_since, '-infinity'::timestamptz))),
    'totals', (select jsonb_build_object('calls', coalesce(sum(calls), 0), 'prompt', coalesce(sum(prompt_tokens), 0),
                 'completion', coalesce(sum(completion_tokens), 0), 'cost', coalesce(sum(cost_usd), 0),
                 'unpriced', count(*) filter (where cost_usd is null))
               from ai_usage where created_at >= p_from),
    -- id nulo = análisis de «Buscar clientes» (gasto propio de Vestra, no de una empresa)
    'by_org', coalesce((select jsonb_agg(x order by x.cost desc nulls last, x.tokens desc) from (
        select u.organization_id as id, coalesce(o.name, 'Vestra · Buscar clientes') as name, sum(u.calls) as calls,
               sum(u.prompt_tokens + u.completion_tokens) as tokens,
               sum(u.prompt_tokens) as prompt, sum(u.completion_tokens) as completion, coalesce(sum(u.cost_usd), 0) as cost
        from ai_usage u left join organizations o on o.id = u.organization_id
        where u.created_at >= p_from group by u.organization_id, o.name) x), '[]'::jsonb),
    'by_model', coalesce((select jsonb_agg(x order by x.tokens desc) from (
        select coalesce(model, '—') as model, sum(calls) as calls, sum(prompt_tokens + completion_tokens) as tokens, coalesce(sum(cost_usd), 0) as cost
        from ai_usage where created_at >= p_from group by model) x), '[]'::jsonb),
    'by_day', coalesce((select jsonb_agg(x order by x.day) from (
        select (created_at at time zone 'UTC')::date as day, sum(prompt_tokens + completion_tokens) as tokens, coalesce(sum(cost_usd), 0) as cost
        from ai_usage where created_at >= p_from group by 1) x), '[]'::jsonb)
  ) into v;
  return v;
end $$;
revoke all on function public.ai_usage_report(timestamptz) from public, anon;
grant execute on function public.ai_usage_report(timestamptz) to authenticated;
