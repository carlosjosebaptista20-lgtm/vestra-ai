/* Vestra AI — servicio «Buscar clientes» (solo panel maestro).
 * - Lee leads y lead_searches directamente con la sesión del administrador (RLS: solo platform_admins).
 * - Las búsquedas en Google Maps y el análisis con IA los hace el servidor (Edge Function lead-finder):
 *   la clave de Apify y la de OpenAI nunca llegan al navegador.
 */
(function (V) {
  const S = V.services;
  const guard = () => S._assertAdmin();
  const c = () => V.supabaseAdapter.client();
  const call = (body) => { guard(); return V.supabaseAdapter.invoke('lead-finder', body); };
  const run = async (query) => {
    const { data, error } = await query;
    if (error) throw new V.ServiceError(/permission denied|row-level|42501/i.test(`${error.message} ${error.code}`) ? 'No tienes permiso para esta acción (la base de datos la rechazó).' : error.message);
    return data || [];
  };

  V.services.leads = {
    POTENTIAL: { good: { label: 'Bueno', tone: 'success' }, regular: { label: 'Regular', tone: 'warning' }, low: { label: 'Bajo', tone: 'neutral' } },
    WEB: { none: { label: 'Sin página web', tone: 'primary' }, social: { label: 'Solo redes o directorio', tone: 'info' }, own: { label: 'Tiene página web', tone: 'neutral' } },
    STAGE: { new: { label: 'Nuevo', tone: 'primary' }, contacted: { label: 'Contactado', tone: 'info' }, interested: { label: 'Interesado', tone: 'warning' }, customer: { label: 'Cliente', tone: 'success' }, discarded: { label: 'Descartado', tone: 'neutral' } },
    SEARCH_STATUS: { starting: { label: 'Empezando', tone: 'info' }, running: { label: 'Buscando', tone: 'info' }, importing: { label: 'Guardando', tone: 'info' }, done: { label: 'Terminada', tone: 'success' }, stopped: { label: 'Detenida', tone: 'neutral' }, failed: { label: 'Falló', tone: 'error' } },
    PHONE: { mobile: 'Móvil', landline: 'Fijo', unknown: 'Teléfono' },
    REASON: {
      mobile: 'Tiene móvil', phone: 'Tiene teléfono', landline: 'Solo teléfono fijo', no_phone: 'Sin teléfono', no_contact: 'Sin forma de contacto',
      many_reviews: 'Muchas reseñas', some_reviews: 'Reseñas suficientes', few_reviews: 'Pocas reseñas',
      good_rating: 'Buena valoración', improvable_rating: 'Valoración mejorable', bad_rating: 'Valoración baja',
      no_web: 'Sin página web', only_social: 'Solo redes o directorio', has_web: 'Tiene página web',
      sector_fit: 'Sector ideal para Vestra', sector_ok: 'Sector compatible',
    },
    LANGUAGES: [{ value: 'es-419', label: 'Español (Latinoamérica)' }, { value: 'es', label: 'Español (España)' }, { value: 'en', label: 'Inglés' }, { value: 'tr', label: 'Turco' }, { value: 'ru', label: 'Ruso' }, { value: 'pt-BR', label: 'Portugués (Brasil)' }],

    async list() {
      guard();
      const out = [];
      for (let from = 0; from < 10000; from += 1000) {
        const page = await run(c().from('leads').select('*').order('score', { ascending: false }).order('id').range(from, from + 999));
        out.push(...page);
        if (page.length < 1000) break;
      }
      return out;
    },
    async searches() { guard(); return run(c().from('lead_searches').select('*').order('created_at', { ascending: false }).limit(100)); },

    /** ¿Están las claves en el servidor? También devuelve el gasto del mes en Apify si la cuenta lo permite */
    status() { return call({ action: 'status' }); },
    async start(d) {
      const queries = String(d.queries || '').split(/[\n,;]+/).map((x) => x.trim()).filter(Boolean);
      const r = await call({ action: 'start', queries, location: d.location, max_per_query: Number(d.max_per_query), language: d.language, with_contacts: !!d.with_contacts });
      return r.search;
    },
    async sync(id) { return (await call({ action: 'sync', search_id: id })).search; },
    stop(id) { return call({ action: 'stop', search_id: id }); },
    /** Analiza un grupo (hasta 8): los indicados, o los pendientes de una búsqueda / de todas. Devuelve { analyzed, remaining } */
    analyze({ searchId = null, ids = null } = {}) { return call({ action: 'analyze', search_id: searchId, lead_ids: ids, lang: V.i18n ? V.i18n.lang : 'es' }); },

    async update(id, { stage, notes }) {
      guard();
      const patch = {};
      if (stage !== undefined) { if (!this.STAGE[stage]) throw new V.ServiceError('Elige una etapa.'); patch.stage = stage; }
      if (notes !== undefined) patch.notes = String(notes).trim().slice(0, 4000);
      const rows = await run(c().from('leads').update(patch).eq('id', id).select('*'));
      if (!rows.length) throw new V.ServiceError('No se encontró ese negocio.');
      return rows[0];
    },
    async remove(id) {
      guard();
      const rows = await run(c().from('leads').delete().eq('id', id).select('id, name'));
      if (!rows.length) throw new V.ServiceError('No se encontró ese negocio.');
      S._audit('leads.delete', rows[0].name);
    },
    /** Quita la búsqueda del historial; los negocios que encontró se conservan */
    async removeSearch(id) { guard(); await run(c().from('lead_searches').delete().eq('id', id).select('id')); },
  };
})(window.Vestra);
