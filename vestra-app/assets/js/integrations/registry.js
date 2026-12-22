/* Vestra AI — registro de integraciones externas.
 * Cada integración documenta qué necesita y dónde vive. Ninguna se conecta desde el navegador:
 * los secretos se guardan en el backend (Supabase Edge Functions / secrets). El estado se deduce de
 * lo que escribe el servidor (canales verificados con Meta, respuestas de IA generadas); las que aún
 * no existen (pagos, webhooks, Google) aparecen como "Sin conectar".
 */
(function (V) {
  const DEFS = {
    supabase: {
      name: 'Supabase', icon: 'database',
      description: 'Autenticación, base de datos PostgreSQL con RLS por organization_id, Storage y Realtime.',
      needs: ['SUPABASE_URL', 'SUPABASE_ANON_KEY (pública)', 'SUPABASE_SERVICE_ROLE_KEY (solo servidor)'],
    },
    whatsapp: {
      name: 'Meta (WhatsApp, Messenger, Instagram)', icon: 'message-circle',
      description: 'Recepción y envío de mensajes por WhatsApp Business, Messenger e Instagram de cada organización.',
      needs: ['META_APP_SECRET (servidor)', 'WHATSAPP_VERIFY_TOKEN (servidor)', 'Token de Meta por canal (servidor)'],
    },
    webhooks: {
      name: 'Webhooks salientes', icon: 'webhook',
      description: 'Envía eventos (cita creada, lead cualificado, conversación derivada…) a tu CRM u otros sistemas, firmados desde el servidor.',
      needs: ['Edge Function dispatch-automation (servidor)', 'WEBHOOK_SIGNING_SECRET (servidor)'],
    },
    google: {
      name: 'Google Calendar y Sheets', icon: 'calendar-check', scope: 'org',
      description: 'Cada negocio conecta su propia cuenta de Google (OAuth). Los agentes de citas usan su calendario y su hoja; nunca los de otro cliente.',
      needs: ['GOOGLE_CLIENT_ID / SECRET (servidor)', 'Token OAuth por organización (cifrado en el servidor)', 'calendar_id y spreadsheet_id por organización'],
    },
    payments: {
      name: 'Pasarela de pagos', icon: 'credit-card',
      description: 'Suscripciones, cobros recurrentes, facturas y método de pago (los datos de tarjeta nunca pasan por la app).',
      needs: ['PAYMENTS_SECRET_KEY (servidor)', 'PAYMENTS_WEBHOOK_SECRET (servidor)', 'PAYMENTS_PUBLISHABLE_KEY'],
    },
    ai: {
      name: 'Proveedores de IA', icon: 'cpu',
      description: 'Modelos de lenguaje para los agentes y embeddings para la base de conocimiento.',
      needs: ['OPENAI_API_KEY (servidor)', 'Modelo por defecto'],
    },
  };

  const STATUS = {
    not_connected: { label: 'Sin conectar', tone: 'neutral' },
    pending: { label: 'Configuración pendiente', tone: 'warning' },
    connected: { label: 'Conectado', tone: 'success' },
    error: { label: 'Error', tone: 'error' },
  };

  V.integrations = {
    DEFS, STATUS,
    status(key) {
      try {
        const db = V.supabaseAdapter;
        // Integraciones por empresa: estado guardado en el servidor para la organización activa
        if (DEFS[key] && DEFS[key].scope === 'org') {
          const org = db.get('organizations', V.session.orgId());
          return (org && org.integrations && org.integrations[key]) || 'not_connected';
        }
        const s = db.getObject('settings'); return (s.integrations && s.integrations[key]) || 'not_connected';
      } catch (_) { return 'not_connected'; }
    },
    all() { return Object.entries(DEFS).map(([key, d]) => ({ key, ...d, status: this.status(key) })); },
    isConnected(key) { return this.status(key) === 'connected'; },
  };
})(window.Vestra);
