-- Vestra AI — 0016: equipo del panel maestro.
-- Solo un administrador PROPIETARIO añade, cambia o quita administradores (antes podía cualquiera).
-- Nadie cambia ni quita su propio acceso y Vestra siempre conserva al menos un propietario.
-- Las altas nuevas las hace el servidor (agent-chat, acción admin_invite) con la clave de servicio.

create or replace function public.is_platform_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from platform_admins where user_id = auth.uid() and role = 'owner')
$$;
revoke all on function public.is_platform_owner() from public, anon;
grant execute on function public.is_platform_owner() to authenticated;

drop policy if exists padmins_manage on platform_admins;
create policy padmins_manage on platform_admins for all
  using (public.is_platform_owner()) with check (public.is_platform_owner());

create or replace function public.guard_platform_admins() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- El servidor (clave de servicio) y el editor SQL no tienen usuario: sin restricción
  if auth.uid() is null then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  if tg_op in ('UPDATE', 'DELETE') and old.user_id = auth.uid() then
    raise exception 'No puedes cambiar ni quitar tu propio acceso.';
  end if;
  if tg_op = 'UPDATE' and new.user_id <> old.user_id then
    raise exception 'No se puede cambiar el usuario de un administrador.';
  end if;
  if tg_op in ('UPDATE', 'DELETE') and old.role = 'owner' and (tg_op = 'DELETE' or new.role <> 'owner')
     and not exists (select 1 from platform_admins a where a.role = 'owner' and a.user_id <> old.user_id) then
    raise exception 'Vestra debe tener al menos un administrador propietario.';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
revoke execute on function public.guard_platform_admins() from public, anon, authenticated;
drop trigger if exists platform_admins_guard on platform_admins;
create trigger platform_admins_guard before update or delete on platform_admins
  for each row execute function public.guard_platform_admins();
