# Arquitectura objetivo — Vestra AI

Este documento describe el backend de Vestra y lo que falta por conectar:

- Supabase Auth y PostgreSQL.
- Edge Functions.
- WhatsApp Cloud API.
- Pasarela de pagos.
- Proveedores de IA.

Ya funcionan Supabase Auth, PostgreSQL con RLS y la Edge Function `agent-chat` (IA). Faltan WhatsApp Cloud API y la pasarela de pagos.

## 1. Principios

1. **Multiempresa por `organization_id`.** Cada fila de negocio pertenece a una organización. El aislamiento real lo imponen las políticas RLS de PostgreSQL con el JWT del usuario. El navegador **nunca** decide a qué organización accede.
2. **Secretos solo en el servidor.** Esto incluye:
   - El token de Meta.
   - Las claves de los proveedores de IA.
   - Las claves de la pasarela.
   - El `service_role` de Supabase.

   El frontend solo usa la `anon key`.
3. **El panel maestro cruza organizaciones solo desde el servidor.** Lo hace mediante Edge Functions que verifican `platform_admin` y escriben en auditoría.
4. **Estados honestos.** Una acción que depende de una integración no conectada nunca se muestra como completada.

## 2. Capas del frontend

```
pages/*  →  services/*  →  adapters/supabase
                ↑
        session (rol, org activa)  ·  integrations/registry (estado)
```

- `services/base.js` hace tres cosas:
  - Toma el `organization_id` **solo** de la sesión.
  - Descarta cualquier `organization_id` o `id` que venga en los datos de entrada.
  - Exige `platform_admin` en `services/admin.js`.
- `adapters/supabase.js` hace las lecturas y escrituras por organización como consultas directas con RLS. Las operaciones que tocan secretos van por Edge Functions.

## 3. Modelo de datos (PostgreSQL)

| Tabla | Clave / columnas principales | Notas |
|---|---|---|
| `organizations` | `id`, `name`, `domain`, `sector`, `plan_id`, `status` (active · trial · review · suspended), `message_limit`, `addon_mrr`, `timezone`, `language`, `tax_id`, `renews_at`, `trial_ends_at` | Raíz del tenant |
| `organization_members` | `organization_id`, `user_id` → `auth.users`, `role` (org_owner · org_admin · supervisor · operator · viewer), `status` | Pertenencia y rol |
| `platform_admins` | `user_id`, `role` (owner · operations · support · finance) | Equipo de Vestra |
| `plans` | `id`, `name`, `price`, `max_agents` (null = ilimitado), `max_messages`, `max_lines`, `active` | Catálogo |
| `subscriptions` | `organization_id`, `plan_id`, `provider_customer_id`, `provider_subscription_id`, `status` | Espejo de la pasarela |
| `subscription_events` | `organization_id`, `type`, `label`, `impact` | Altas, upgrades, add-ons |
| `payments` | `organization_id`, `number`, `concept`, `amount`, `status`, `issued_at`, `provider_invoice_id` | Lo escribe el webhook de la pasarela |
| `channels` | `organization_id`, `number`, `label`, `status`, `waba_id`, `phone_number_id` | El token de Meta va cifrado aparte (`channel_secrets`, sin acceso desde el cliente) |
| `agents` | `organization_id`, `name`, `objective`, `channel_id`, `tone`, `temperature`, `system_prompt`, `welcome`, `rules` (jsonb), `status` | |
| `agent_documents` | `agent_id`, `document_id` | Sustituye a `agents.document_ids` |
| `documents` | `organization_id`, `name`, `size`, `type`, `storage_path`, `status` (pending · indexed · error) | El archivo va en Storage, bucket por organización |
| `document_chunks` | `organization_id`, `document_id`, `content`, `embedding` (pgvector) | Base para RAG |
| `contacts` | `organization_id`, `name`, `phone` (único por organización), `email`, `interest`, `stage`, `value`, `score`, `summary`, `source` | |
| `conversations` | `organization_id`, `contact_id`, `agent_id`, `status` (ai · handoff · human · resolved), `intent`, `unread`, `updated_at` | |
| `messages` | `organization_id`, `conversation_id`, `from` (contact · ai · operator · system), `text`, `author_id`, `delivery` (queued · sent · delivered · read · failed), `wa_message_id`, `latency_ms`, `tokens_in`, `tokens_out` | Separada de `conversations` |
| `automations` | `organization_id`, `name`, `trigger`, `webhook_url`, `enabled` | |
| `automation_runs` | `organization_id`, `automation_id`, `status`, `response_code`, `created_at` | Lo escribe el backend |
| `usage_daily` | `organization_id`, `date`, `messages_in`, `messages_out`, `tokens`, `cost_llm`, `cost_meta` | Alimenta Estadísticas, Consumo y Costos |
| `api_keys` | `organization_id`, `label`, `prefix`, `hash`, `last_used_at` | Solo se guarda el hash |
| `notifications` | `scope` (org · platform), `organization_id`, `title`, `body`, `href`, `read` | |
| `tickets`, `ticket_messages` | `organization_id`, `number`, `subject`, `priority`, `status`, `sla_due_at`, `assignee_id` | |
| `audit_logs` | `actor_id`, `actor_type`, `action`, `resource`, `organization_id`, `created_at` | Solo se permite insertar (sin UPDATE ni DELETE) |
| `settings` | Fila única: valores por defecto de la plataforma | Solo `platform_admins` |

### RLS (esquema)

```sql
-- Función auxiliar: organizaciones del usuario autenticado
create function public.my_org_ids() returns setof uuid
language sql stable security definer as $$
  select organization_id from organization_members
  where user_id = auth.uid() and status = 'active'
$$;

alter table agents enable row level security;

create policy "miembros leen su organización" on agents
  for select using (organization_id in (select public.my_org_ids()));

create policy "admins y supervisores escriben" on agents
  for all using (exists (
    select 1 from organization_members m
    where m.user_id = auth.uid() and m.organization_id = agents.organization_id
      and m.role in ('org_owner','org_admin','supervisor')))
  with check (organization_id in (select public.my_org_ids()));
```

La misma pauta se repite en cada tabla. Los permisos por rol coinciden con `core/session.js`:

| Rol | Permisos |
|---|---|
| `operator` | Escribe en conversaciones y contactos |
| `viewer` | Solo lectura |
| `supervisor` | Escribe en todo salvo facturación, configuración, canales y automatizaciones |

Para `audit_logs`, `payments`, `usage_daily` y `automation_runs`, el cliente no tiene política de INSERT: solo escriben las Edge Functions con `service_role`.

## 4. Edge Functions previstas

| Función | Quién la llama | Qué hace |
|---|---|---|
| `invite-member` | Panel cliente (org_owner / org_admin) | `auth.admin.inviteUserByEmail` + `organization_members` |
| `create-api-key` | Panel cliente | Genera la clave, guarda su hash y devuelve el secreto una sola vez |
| `whatsapp-webhook` | Meta | Verifica la firma `X-Hub-Signature-256`, resuelve el `phone_number_id` a su organización y guarda el mensaje. Después invoca al agente |
| `agent-reply` | Interna | Arma el contexto (prompt + RAG + historial), llama al proveedor de IA, guarda la respuesta y el uso, y la envía por Graph API |
| `send-operator-message` | Panel cliente | Envía por Graph API y pasa `delivery` de `queued` a `sent` |
| `index-document` | Trigger de Storage | Extrae el texto, lo divide en fragmentos, genera los embeddings y pasa `documents.status` a `indexed` |
| `dispatch-automation` | Interna (eventos) | Hace un POST firmado al `webhook_url` del cliente y registra el resultado en `automation_runs` |
| `billing-checkout` / `billing-portal` | Panel cliente | Crea la sesión de la pasarela. El navegador nunca ve datos de tarjeta |
| `billing-webhook` | Pasarela | Sincroniza `subscriptions`, `payments` y `organizations.status` |
| `admin-*` | Panel maestro | Organizaciones, planes, cuotas, modo soporte. Verifican `platform_admins` y escriben en `audit_logs` |

## 5. Contratos de integración

### WhatsApp Cloud API

- **Alta del número:** Embedded Signup. Se guardan `waba_id` y `phone_number_id`; el token va cifrado en `channel_secrets`.
- **Entrada:** `POST /whatsapp-webhook`. El `metadata.phone_number_id` identifica el canal, y del canal se obtiene el `organization_id`. **No** se usa ningún dato enviado por el cliente.
- **Ventana de 24 h:** fuera de ella solo se pueden enviar plantillas aprobadas. La UI deberá avisarlo en la bandeja.

### Webhooks salientes (fase posterior)

El backend envía un evento por cada disparador definido en Automatizaciones:

```json
{
  "event": "lead.qualified",
  "organization_id": "…",
  "occurred_at": "2026-12-17T10:00:00Z",
  "data": { "conversation_id": "…", "contact": { "name": "…", "phone": "…" }, "agent_id": "…" }
}
```

- Cabecera `X-Vestra-Signature: sha256=<HMAC del cuerpo con el secreto de la automatización>`.
- Reintentos con backoff.
- Cada intento queda en `automation_runs`.

### Proveedores de IA

- `settings.ai_default_model` define el modelo principal y `ai_fallback_model` el de respaldo.
- Cada llamada registra `tokens_in` y `tokens_out` en `messages` y se agrega en `usage_daily`.
- Las pantallas de Consumo y Costos pasan de estimación a datos reales sin cambiar la UI.

### Pasarela de pagos

- Checkout y portal alojados por la pasarela.
- El webhook es la única fuente de verdad del estado de cobro.
- "Registrar pago manual" del panel maestro se mantiene para transferencias y queda auditado.

## 6. Orden recomendado de integración

1. Supabase Auth + tablas + RLS + `adapters/supabase.js` (lectura y escritura por organización).
2. Edge Functions del panel maestro y auditoría.
3. WhatsApp Cloud API (webhook de entrada + envío del operador).
4. Proveedor de IA (`agent-reply`) + indexación de documentos.
5. Webhooks salientes (`dispatch-automation`) hacia los sistemas de cada cliente, firmados.
6. Pasarela de pagos.
7. Producción: Tailwind compilado (CLI) en lugar del CDN, iconos Lucide con versión fija, CSP y hosting estático.
