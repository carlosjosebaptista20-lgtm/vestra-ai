-- Vestra AI — 0012: Instagram sin página de Facebook (API de Instagram con inicio de sesión de Instagram).
-- Una línea de Instagram puede quedar conectada solo con su cuenta (ig_account_id) y page_id vacío.
-- Se amplía la regla de 0011 para que el usuario pueda reanudar (pausar → conectada) esa línea.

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
    if new.status = 'error' or (new.status = 'connected' and coalesce(old.phone_number_id, old.page_id, old.ig_account_id) is null) then
      raise exception 'Solo el servidor puede marcar la línea como conectada.' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
