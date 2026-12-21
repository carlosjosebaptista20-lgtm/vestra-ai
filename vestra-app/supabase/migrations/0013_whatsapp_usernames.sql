-- Vestra AI — 0013: clientes de WhatsApp con "nombre de usuario" (sin número visible).
-- Meta envía su identificador de usuario por empresa (BSUID, p. ej. "CO.1612914643973740") en lugar del teléfono.
-- Se guarda en contacts.wa_user_id para reconocer al cliente y responderle (campo "recipient" de la API).

alter table contacts add column if not exists wa_user_id text;
create unique index if not exists uq_contacts_wa_user on contacts(organization_id, wa_user_id) where wa_user_id is not null;
