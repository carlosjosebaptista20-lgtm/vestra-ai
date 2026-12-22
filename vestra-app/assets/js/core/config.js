/* Vestra AI — configuración global del frontend.
 * Los datos viven en Supabase (adapters/supabase.js), aislados por organización con RLS.
 * Nunca coloques aquí claves secretas (service_role, tokens de Meta, claves de IA o de pagos).
 * En el navegador solo puede vivir la anon key pública de Supabase.
 */
window.Vestra = window.Vestra || {};

(function (V) {
  const script = document.currentScript;
  // Raíz de la app calculada a partir de la ruta de este archivo (funciona con file:// y con servidor)
  const root = script ? script.src.replace(/assets\/js\/core\/config\.js.*$/, '') : './';

  // Limpia la preferencia del antiguo modo de demostración, si quedó guardada en este navegador
  try { localStorage.removeItem('vestra:data-mode'); localStorage.removeItem('vestra:db'); } catch (_) { /* almacenamiento bloqueado */ }

  V.config = {
    appName: 'Vestra AI',
    version: '0.4.0',
    // Solo la clave PUBLICABLE (segura en el navegador con RLS activado). Nunca la secret/service_role.
    supabase: { url: 'https://ftdgiyomzdwarcjyrzgu.supabase.co', anonKey: 'sb_publishable_E25Bwk4IKFD3Vg_dwYo7Uw_46Zh_WUs' },
    locale: 'es-ES',
    currency: 'EUR',
    pageSize: 8,
    // Datos públicos de las páginas legales (privacidad.html, condiciones.html, eliminar-datos.html).
    // Rellénalos antes de publicar: Meta y los clientes los verán.
    legal: { owner: '', email: '', updated: '2026-12-21' },
    root,
  };

  /** Construye una URL absoluta dentro de la app: V.url('cliente/agentes.html') */
  V.url = (path) => V.config.root + String(path || '').replace(/^\//, '');

  /** Bus de eventos simple para refrescar componentes cuando cambian los datos */
  const listeners = {};
  V.on = (evt, fn) => { (listeners[evt] = listeners[evt] || []).push(fn); };
  V.emit = (evt, payload) => {
    (listeners[evt] || []).forEach((fn) => {
      try { const r = fn(payload); if (r && typeof r.catch === 'function') r.catch((e) => console.warn(`[${evt}]`, e.message || e)); } catch (e) { console.error(e); }
    });
  };
})(window.Vestra);
