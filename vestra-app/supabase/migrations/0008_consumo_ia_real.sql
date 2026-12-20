-- Vestra AI — 0008: consumo REAL de OpenAI (tokens y coste) por empresa y agente, y aviso de saldo.
-- - ai_usage: una fila por respuesta del agente. Solo la escribe el servidor (Edge Function con service_role).
-- - ai_budget: precios del modelo y saldo cargado en OpenAI. Solo el admin maestro lo ve y lo cambia.
-- - El coste se calcula en la base de datos con los precios configurados (USD por millón de tokens).
-- - Al pasar el % de aviso (y al 100 %) se crea una notificación en el panel maestro, una sola vez por recarga.
-- OpenAI no deja consultar el saldo restante con la clave normal: el aviso compara lo gastado por Vestra
-- desde la fecha de la última recarga con el importe que el admin apunta.

-- ---------- Configuración (una sola fila, solo admin maestro) ----------
create table if not exists ai_budget (
  id int primary key default 1 check (id = 1),
  price_in_per_m numeric(10,4),           -- USD por 1M tokens de entrada (null = sin configurar)
  price_out_per_m numeric(10,4),          -- USD por 1M tokens de salida
  balance_usd numeric(12,2),              -- saldo cargado en OpenAI en la última recarga (null = sin aviso)
  balance_since timestamptz,              -- desde cuándo se cuenta el gasto contra ese saldo
  alert_pct int not null default 80 check (alert_pct between 10 and 100),
  alerted_level int not null default 0,   -- 0 = sin aviso, alert_pct = aviso enviado, 100 = agotado
  out_of_credit_at timestamptz,           -- último 429 "sin saldo" de OpenAI
  updated_at timestamptz not null default now()
);
insert into ai_budget (id) values (1) on conflict (id) do nothing;
alter table ai_budget enable row level security;
drop policy if exists ai_budget_admin on ai_budget;
create policy ai_budget_admin on ai_budget for select using (public.is_platform_admin());

-- ---------- Registro de uso ----------
create table if not exists ai_usage (
  id bigserial primary key,
  organization_id uuid not null references organizations(id) on delete cascade,
  agent_id uuid references agents(id) on delete set null,
  source text not null default 'test' check (source in ('test', 'whatsapp', 'transcription')),
  model text,
  prompt_tokens int not null default 0,
  completion_tokens int not null default 0,
  calls int not null default 1,
  cost_usd numeric(12,6),                 -- null si no hay precios configurados
  created_at timestamptz not null default now()
);
create index if not exists idx_ai_usage_created on ai_usage(created_at);
create index if not exists idx_ai_usage_org_created on ai_usage(organization_id, created_at);
alter table ai_usage enable row level security;
drop policy if exists ai_usage_admin on ai_usage;
create policy ai_usage_admin on ai_usage for select using (public.is_platform_admin());
-- Sin políticas de escritura: solo service_role (la Edge Function) inserta.

-- ---------- Coste al insertar + aviso de saldo ----------
create or replace function public.ai_usage_cost() returns trigger
language plpgsql security definer set search_path = public as $$
declare b ai_budget;
begin
  select * into b from ai_budget where id = 1;
  if new.cost_usd is null and b.price_in_per_m is not null and b.price_out_per_m is not null then
    new.cost_usd := round((new.prompt_tokens * b.price_in_per_m + new.completion_tokens * b.price_out_per_m) / 1000000.0, 6);
  end if;
  return new;
end $$;
drop trigger if exists trg_ai_usage_cost on ai_usage;
create trigger trg_ai_usage_cost before insert on ai_usage for each row execute function public.ai_usage_cost();

create or replace function public.ai_spent_since(p_since timestamptz) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(sum(cost_usd), 0) from ai_usage where created_at >= coalesce(p_since, '-infinity'::timestamptz);
$$;
revoke all on function public.ai_spent_since(timestamptz) from public, anon, authenticated;

create or replace function public.ai_budget_check() returns trigger
language plpgsql security definer set search_path = public as $$
declare b ai_budget; v_spent numeric; v_pct numeric;
begin
  select * into b from ai_budget where id = 1 for update;
  if b.balance_usd is null or b.balance_usd <= 0 then return null; end if;
  v_spent := public.ai_spent_since(b.balance_since);
  v_pct := v_spent / b.balance_usd * 100;
  if v_pct >= 100 and b.alerted_level < 100 then
    insert into notifications (scope, organization_id, tone, title, body, href)
    values ('platform', null, 'error', 'Saldo de OpenAI probablemente agotado',
            'Vestra ha gastado ' || round(v_spent, 2) || ' USD de los ' || b.balance_usd || ' USD que apuntaste. Recarga en OpenAI para que los chats no se caigan.', 'admin/consumo.html');
    update ai_budget set alerted_level = 100 where id = 1;
  elsif v_pct >= b.alert_pct and b.alerted_level < b.alert_pct then
    insert into notifications (scope, organization_id, tone, title, body, href)
    values ('platform', null, 'warning', 'Saldo de OpenAI al ' || round(v_pct) || ' %',
            'Gastado ' || round(v_spent, 2) || ' USD de ' || b.balance_usd || ' USD. Recarga pronto en OpenAI o activa la recarga automática.', 'admin/consumo.html');
    update ai_budget set alerted_level = b.alert_pct where id = 1;
  end if;
  return null;
end $$;
drop trigger if exists trg_ai_budget_check on ai_usage;
create trigger trg_ai_budget_check after insert on ai_usage for each statement execute function public.ai_budget_check();

-- ---------- OpenAI respondió "sin saldo": aviso inmediato (como mucho uno por hora) ----------
create or replace function public.ai_out_of_credit(p_detail text) returns void
language plpgsql security definer set search_path = public as $$
begin
  update ai_budget set out_of_credit_at = now() where id = 1 and (out_of_credit_at is null or out_of_credit_at < now() - interval '1 hour');
  if found then
    insert into notifications (scope, organization_id, tone, title, body, href)
    values ('platform', null, 'error', 'OpenAI rechaza las respuestas: sin saldo o límite',
            'Los agentes no pueden responder. Revisa el saldo y los límites en tu cuenta de OpenAI. Detalle: ' || left(coalesce(p_detail, ''), 200), 'admin/consumo.html');
  end if;
end $$;
revoke all on function public.ai_out_of_credit(text) from public, anon, authenticated;

-- ---------- Informe para el panel maestro ----------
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
    'by_org', coalesce((select jsonb_agg(x order by x.cost desc nulls last, x.tokens desc) from (
        select u.organization_id as id, o.name, sum(u.calls) as calls, sum(u.prompt_tokens + u.completion_tokens) as tokens,
               sum(u.prompt_tokens) as prompt, sum(u.completion_tokens) as completion, coalesce(sum(u.cost_usd), 0) as cost
        from ai_usage u join organizations o on o.id = u.organization_id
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

-- ---------- Guardar precios y saldo (solo admin maestro) ----------
create or replace function public.ai_set_budget(p_price_in numeric, p_price_out numeric, p_balance numeric, p_since timestamptz, p_alert_pct int)
returns void language plpgsql security definer set search_path = public as $$
declare b ai_budget;
begin
  if not public.is_platform_admin() then raise exception 'Solo el administrador maestro.' using errcode = '42501'; end if;
  if (p_price_in is not null and p_price_in < 0) or (p_price_out is not null and p_price_out < 0) or (p_balance is not null and p_balance < 0) then
    raise exception 'Los importes no pueden ser negativos.';
  end if;
  select * into b from ai_budget where id = 1;
  update ai_budget set price_in_per_m = p_price_in, price_out_per_m = p_price_out, balance_usd = p_balance,
    balance_since = coalesce(p_since, now()), alert_pct = coalesce(p_alert_pct, 80), updated_at = now(),
    -- Nueva recarga (otro saldo u otra fecha): los avisos vuelven a empezar
    alerted_level = case when p_balance is distinct from b.balance_usd or coalesce(p_since, now()) is distinct from b.balance_since then 0 else alerted_level end
  where id = 1;
  -- Las filas sin precio (antes de configurarlo) toman el precio nuevo
  if p_price_in is not null and p_price_out is not null then
    update ai_usage set cost_usd = round((prompt_tokens * p_price_in + completion_tokens * p_price_out) / 1000000.0, 6) where cost_usd is null;
  end if;
  insert into audit_logs (actor_id, actor_name, actor_type, action, resource)
  select auth.uid(), p.full_name, 'platform_admin', 'ai.budget', 'Saldo ' || coalesce(p_balance::text, '—') || ' USD · aviso ' || coalesce(p_alert_pct, 80) || ' %'
  from profiles p where p.id = auth.uid();
end $$;
revoke all on function public.ai_set_budget(numeric, numeric, numeric, timestamptz, int) from public, anon;
grant execute on function public.ai_set_budget(numeric, numeric, numeric, timestamptz, int) to authenticated;
