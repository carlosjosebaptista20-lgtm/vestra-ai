/* Panel maestro — Configuración global */
Vestra.page(async () => {
  const V = Vestra; const U = V.utils; const UI = V.ui; const $ = U.$; const C = UI.C; const esc = U.esc;
  const A = V.services.admin;
  const s = await A.settings();
  const plans = (await A.plans()).filter((p) => p.active);

  const section = (title, fields) => `<fieldset class="flex flex-col gap-gutter-base"><legend class="font-title text-title-sm ${C.text} mb-gutter-sm">${title}</legend><div class="grid grid-cols-1 sm:grid-cols-2 gap-gutter-base">${fields.map(UI.field).join('')}</div></fieldset>`;
  $('#settings-form').innerHTML = `
    ${section('Plataforma', [
      { name: 'platform_name', label: 'Nombre de la plataforma', value: s.platform_name, required: true, half: true },
      { name: 'support_email', label: 'Email de soporte', type: 'email', value: s.support_email, required: true, half: true },
      { name: 'currency', label: 'Moneda', type: 'select', value: s.currency, options: ['EUR', 'USD', 'MXN', 'COP'], half: true },
      { name: 'timezone', label: 'Zona horaria por defecto', type: 'select', value: s.timezone, options: ['Europe/Madrid', 'Europe/London', 'America/Mexico_City', 'America/Bogota'], half: true },
    ])}
    <div class="border-t border-light-outline dark:border-dark-outline"></div>
    ${section('Nuevas organizaciones', [
      { name: 'default_plan_id', label: 'Plan por defecto', type: 'select', value: s.default_plan_id, options: plans.map((p) => ({ value: p.id, label: p.name })), half: true },
      { name: 'trial_days', label: 'Días de prueba', type: 'number', min: 0, max: 90, value: s.trial_days, half: true, mono: true },
      { name: 'language', label: 'Idioma por defecto', type: 'select', value: s.language, options: [{ value: 'es', label: 'Español' }, { value: 'en', label: 'English' }, { value: 'pt', label: 'Português' }], half: true },
      { name: 'allow_signups', label: 'Permitir registro autónomo', type: 'checkbox', value: s.allow_signups, hint: 'Si está desactivado, solo el equipo puede dar de alta empresas.' },
    ])}
    <div class="border-t border-light-outline dark:border-dark-outline"></div>
    ${section('Modelos de IA', [
      { name: 'ai_default_model', label: 'Modelo principal', value: s.ai_default_model, half: true, mono: true, hint: 'Identificador del proveedor (se valida al conectar).' },
      { name: 'ai_fallback_model', label: 'Modelo de respaldo', value: s.ai_fallback_model, half: true, mono: true },
    ])}
    <div class="border-t border-light-outline dark:border-dark-outline"></div>
    ${section('Operación', [{ name: 'maintenance_mode', label: 'Modo mantenimiento', type: 'checkbox', value: s.maintenance_mode, hint: 'Muestra un aviso a todos los clientes. (Se aplicará desde el backend.)' }])}
    <footer class="flex justify-end pt-gutter-md border-t border-light-outline dark:border-dark-outline"><button type="submit" class="${C.btnPrimary}">Guardar configuración</button></footer>`;

  $('#settings-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const v = UI.formValues(form);
    const missing = ['platform_name', 'support_email'].filter((k) => !v[k]);
    if (missing.length) { UI.showFieldErrors(form, Object.fromEntries(missing.map((k) => [k, 'Este campo es obligatorio.']))); return; }
    try { await A.saveSettings(v); UI.showFieldErrors(form, {}); UI.toast('Configuración guardada.'); } catch (err) { UI.error(err, form); }
  });

  $('#settings-side').innerHTML = `
    <article class="${C.card} p-gutter-lg flex flex-col gap-gutter-sm"><h3 class="font-title text-title-sm ${C.text}">Datos</h3>
      ${UI.dl([['Origen de datos', UI.badge('Supabase', 'success')], ['Versión', `<span class="font-mono text-mono-sm">${esc(V.config.version)}</span>`]])}
      <p class="${C.hint}">Datos reales en Supabase. Cada consulta pasa por las políticas RLS de PostgreSQL.</p></article>
    <article class="${C.card} p-gutter-lg flex flex-col gap-gutter-sm"><h3 class="font-title text-title-sm ${C.text}">Seguridad</h3>
      <ul class="flex flex-col gap-1 ${C.hint} list-disc pl-5"><li>Aislamiento por <span class="font-mono text-mono-sm">organization_id</span> con RLS en PostgreSQL.</li><li>Secretos (Meta, IA, pagos) solo en el servidor.</li><li>Acciones del panel maestro vía Edge Functions con auditoría.</li></ul></article>`;

  $('#integrations').innerHTML = V.integrations.all().map((i) => UI.integrationCard(i.key)).join('');
});
