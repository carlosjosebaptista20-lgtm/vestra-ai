-- Vestra AI — 0015: «Mi perfil».
-- Cada usuario solo puede cambiar su nombre visible, su cargo y su última conexión, y solo en su propio perfil.
-- El email del perfil lo escribe el servidor (alta de usuario) y no se puede falsear desde el navegador.

revoke insert, update on profiles from authenticated;
grant update (full_name, title, last_seen_at) on profiles to authenticated;

-- Límites razonables (no valida filas antiguas)
alter table profiles drop constraint if exists profiles_name_len;
alter table profiles add constraint profiles_name_len check (full_name is null or char_length(full_name) <= 120) not valid;
alter table profiles drop constraint if exists profiles_title_len;
alter table profiles add constraint profiles_title_len check (title is null or char_length(title) <= 80) not valid;
