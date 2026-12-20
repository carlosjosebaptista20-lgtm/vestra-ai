-- Vestra AI — 0010: permisos del servidor (service_role).
-- Este proyecto no daba a service_role acceso a las tablas de public, así que las Edge Functions
-- (WhatsApp, registro de uso de OpenAI, alertas) fallaban con "permission denied".
-- service_role solo existe en el servidor (Supabase Secrets); nunca llega al navegador.
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant execute on functions to service_role;
