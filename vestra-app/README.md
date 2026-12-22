# Vestra AI — frontend

Plataforma SaaS de agentes de IA para WhatsApp. Tiene dos consolas separadas:

- **Panel del cliente** (`cliente/`): para cada negocio.
- **Panel maestro** (`admin/`): para el equipo de Vestra.

Los datos viven en **Supabase** (proyecto `vestra-ai`), aislados por empresa con RLS. El chat de prueba del agente usa la IA real (Edge Function `agent-chat`). Aún no están conectados WhatsApp Cloud API ni la pasarela de pagos.

## Cómo abrirlo

Los HTML usan scripts clásicos (sin módulos ES). Usa el servidor local incluido (Supabase Auth necesita una dirección http, no `file://`). No necesita Node ni Python; ejecútalo desde la carpeta que contiene `vestra-app/` y `tools/`:

```powershell
powershell -ExecutionPolicy Bypass -File tools\serve.ps1
```

Después abre http://127.0.0.1:5173/.

Entra con tu cuenta, o crea una de prueba gratis en http://127.0.0.1:5173/index.html?paso=prueba. Cada cuenta nueva trae un agente, clientes y citas de ejemplo, y una prueba de 3 días (configurable en el panel maestro).

## Estructura

```
vestra-app/
├── index.html              Inicio de sesión + recuperación de contraseña
├── sin-acceso.html         Página de permiso denegado
├── cliente/*.html          11 pantallas del panel del cliente
├── admin/*.html            14 pantallas del panel maestro
├── assets/css/app.css      Animaciones, scroll, impresión (complementa Tailwind)
├── assets/js/
│   ├── tailwind.config.js  Configuración del design system (copiada de los diseños originales)
│   ├── core/               config (Supabase, rutas, eventos) · utils (formato, CSV) · session (roles y permisos)
│   ├── adapters/           supabase (lecturas con RLS, sesión desde la base de datos)
│   ├── services/           API interna: auth, organization, agents, conversations, contacts, knowledge,
│   │                       channels, automations, subscriptions, analytics, notifications, admin
│   ├── integrations/       registry: estado honesto de cada integración (todas "Sin conectar")
│   ├── components/         ui (modales, toasts, drawer, badges) · table (búsqueda, filtros, orden, paginación)
│   │                       chart (gráfico SVG) · layout (barra superior, menú móvil, tema, notificaciones, guardas)
│   └── pages/              Un script por pantalla (cliente/*, admin/*, login)
└── docs/ARQUITECTURA.md    Modelo de datos, multiempresa, RLS y contratos de integración
```

Las páginas solo hablan con `services/`, nunca con el adaptador.

## Regenerar las páginas desde los diseños

Las pantallas que vienen de Google Stitch se generan a partir de las carpetas originales (`*/code.html`), que no se modifican. Para regenerarlas:

```powershell
powershell -ExecutionPolicy Bypass -File tools\build-pages.ps1
```

El script conserva el marcado y las clases originales. Solo añade los `id` y contenedores donde JavaScript pinta los datos, y envuelve cada pantalla con el layout compartido.

**Ojo:** si editas a mano un `cliente/*.html` o `admin/*.html`, el script sobrescribirá ese cambio. Haz los cambios en el script o en el JavaScript de la página.

## Qué está conectado y qué no

| Área | Estado en esta versión |
|---|---|
| Navegación, permisos por rol, formularios, validaciones, filtros, búsqueda, paginación, exportación CSV | Funcional |
| Datos y cuentas | Supabase (PostgreSQL + Auth, aislado por RLS) |
| Mensajes del operador en WhatsApp | Se guardan **"En cola, sin enviar"** |
| Documentos de la base de conocimiento | Se registran los metadatos; quedan **"Pendiente de indexación"** |
| Números de WhatsApp | Se registran como **"Pendiente de conexión"** |
| Automatizaciones | Se guarda la configuración; estado **"Habilitada · sin conectar"** |
| Pagos, reembolsos, cambio de tarjeta | Muestran el aviso de que la pasarela no está conectada |
| Métricas, costos y márgenes | Estimaciones deterministas con tarifas de referencia |

## Idiomas (español, inglés, ruso, turco)
- Selector en el inicio de sesión y en el menú de usuario (arriba a la derecha; en móvil, abajo en el menú). Se recuerda en el navegador; la primera vez se usa el idioma del navegador.
- La app se escribe en español; `assets/js/core/i18n.js` traduce lo que se ve en pantalla sin tocar el diseño. Los datos de cada cliente (nombres, mensajes) no se traducen.
- Las traducciones están en `tools/i18n/*.txt` (una línea: `español || inglés || ruso || turco`; los datos variables van como `{0}`, `{1}`…).
- Tras cambiar textos de la app: `tools\extract-i18n.ps1` (lista los textos), añade las líneas que falten y ejecuta `tools\build-i18n.ps1` (genera `assets/js/i18n/*.js` y avisa de lo que falta).
