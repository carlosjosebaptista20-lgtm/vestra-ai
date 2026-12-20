-- Vestra AI — 0007: precio especial por empresa.
-- El admin maestro puede dejar una empresa gratis (0 €) o cobrarle menos que el precio del plan.
-- NULL = paga el precio normal del plan. Solo el admin maestro (o el servidor) puede cambiarlo.

alter table organizations add column if not exists price_override numeric(10,2);
alter table organizations drop constraint if exists organizations_price_override_check;
alter table organizations add constraint organizations_price_override_check check (price_override is null or price_override >= 0);

-- La protección de facturación ahora incluye el precio especial
create or replace function public.guard_org_billing() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.is_platform_admin() or auth.uid() is null then return new; end if; -- admin maestro o servidor (service_role)
  if new.plan_id is distinct from old.plan_id
     or new.status is distinct from old.status
     or new.message_limit is distinct from old.message_limit
     or new.addon_mrr is distinct from old.addon_mrr
     or new.price_override is distinct from old.price_override
     or new.renews_at is distinct from old.renews_at
     or new.trial_ends_at is distinct from old.trial_ends_at then
    raise exception 'El plan, la cuota y el estado de la suscripción solo se cambian desde la facturación (servidor).';
  end if;
  return new;
end $$;
