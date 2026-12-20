-- Vestra AI — 0004: integración Airtable por empresa (agenda y registro de clientes).
-- settings guarda solo identificadores (base_id, table ids), nunca el token (vive en los secretos de Edge Functions).
alter table org_integrations drop constraint if exists org_integrations_provider_check;
alter table org_integrations add constraint org_integrations_provider_check check (provider in ('google', 'whatsapp', 'airtable'));

-- Mientras el token de Airtable sea compartido por la plataforma, SOLO el admin maestro vincula una base a una empresa.
drop policy if exists org_integrations_write on org_integrations;
create policy org_integrations_write on org_integrations for all
  using (public.is_platform_admin()) with check (public.is_platform_admin());
