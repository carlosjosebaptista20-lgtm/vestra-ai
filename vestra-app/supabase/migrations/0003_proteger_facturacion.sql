-- Vestra AI — 0003: un cliente no puede cambiarse a sí mismo el plan, la cuota, el estado ni los add-ons.
-- Esos campos solo los cambia el admin maestro o el servidor (pasarela de pagos / Edge Functions con service_role).
create or replace function public.guard_org_billing() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.is_platform_admin() or auth.uid() is null then return new; end if; -- admin maestro o servidor (service_role)
  if new.plan_id is distinct from old.plan_id
     or new.status is distinct from old.status
     or new.message_limit is distinct from old.message_limit
     or new.addon_mrr is distinct from old.addon_mrr
     or new.renews_at is distinct from old.renews_at
     or new.trial_ends_at is distinct from old.trial_ends_at then
    raise exception 'El plan, la cuota y el estado de la suscripción solo se cambian desde la facturación (servidor).';
  end if;
  return new;
end $$;
drop trigger if exists organizations_guard_billing on organizations;
create trigger organizations_guard_billing before update on organizations for each row execute function public.guard_org_billing();

-- Borrar notificaciones propias (las de la empresa, o las de plataforma si es admin maestro)
drop policy if exists notif_delete on notifications;
create policy notif_delete on notifications for delete
  using ((scope = 'org' and organization_id in (select public.my_org_ids())) or (scope = 'platform' and public.is_platform_admin()));
