/* Vestra AI — registro de integraciones externas (CONTRATOS, sin conexión real).
 * Cada integración documenta qué necesita y dónde debe vivir. Ninguna se conecta desde el navegador:
 * los secretos se guardan en el backend (Supabase Edge Functions / secrets) y el estado real
 * lo informa el servidor. Mientras tanto todas aparecen como "Sin conectar".
 */
(function (V) {
  const DEFS = {
    supabase: {
      name: 'Supabase', icon: 'database',
      description: 'Autenticación, base de datos PostgreSQL con RLS por organization_id, Storage y Realtime.',
      needs: ['SUPABASE_URL', 'SUPABASE_ANON_KEY (pública)', 'SUPABASE_SERVICE_ROLE_KEY (solo servidor)'],
    },
    whatsapp: {
      name: 'WhatsApp Cloud API', icon: 'message-circle',
      description: 'Recepción y envío de mensajes por número de WhatsApp Business de cada organización.',
      needs: ['META_APP_ID', 'META_SYSTEM_USER_TOKEN (servidor)', 'WEBHOOK_VERIFY_TOKEN', 'phone_number_id por línea'],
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
      needs: ['Claves de proveedor (servidor)', 'Modelo por defecto', 'Modelo de respaldo'],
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
