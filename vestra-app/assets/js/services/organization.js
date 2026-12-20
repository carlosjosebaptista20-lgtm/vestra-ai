/* Vestra AI — organización actual: perfil, equipo (miembros) y claves API. */
(function (V) {
  const S = V.services;
  const members = S._scoped('users');
  const keys = S._scoped('api_keys');
  const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  V.services.organization = {
    ROLE_OPTIONS: [
      { value: 'org_admin', label: 'Administrador' },
      { value: 'supervisor', label: 'Supervisor de inbox' },
      { value: 'operator', label: 'Operador' },
      { value: 'viewer', label: 'Solo lectura' },
    ],

    async current() {
      const org = S._db().get('organizations', S._requireOrg());
      return { ...org, metrics: S._orgMetrics(org) };
    },

    async update(patch) {
      const id = S._requireOrg();
      const clean = {};
      ['name', 'timezone', 'language', 'tax_id'].forEach((k) => { if (patch[k] !== undefined) clean[k] = String(patch[k]).trim(); });
      if (clean.name !== undefined && clean.name.length < 2) throw new V.ServiceError('El nombre comercial es obligatorio.');
      const org = S._db().update('organizations', id, clean);
      S._audit('organization.update', org.name, id);
      return org;
    },

    /* ---- Avisos y recordatorios ----
     * Los aplica la base de datos (disparadores + tarea programada), no el navegador: aquí solo se guardan las preferencias. */
    NOTIFY_DEFAULTS: { owner_new_booking: true, owner_new_contact: true, client_reminder: true, reminder_minutes: 60, owner_phone: '' },
    REMINDER_OPTIONS: [
      { value: 30, label: '30 minutos antes' }, { value: 60, label: '1 hora antes' }, { value: 120, label: '2 horas antes' },
      { value: 180, label: '3 horas antes' }, { value: 1440, label: '1 día antes' },
    ],

    async notifySettings() {
      const org = S._db().get('organizations', S._requireOrg());
      return { ...this.NOTIFY_DEFAULTS, ...((org && org.notify) || {}) };
    },

    async updateNotify(patch) {
      const id = S._requireOrg();
      const cur = await this.notifySettings();
      const next = {
        owner_new_booking: patch.owner_new_booking !== undefined ? !!patch.owner_new_booking : cur.owner_new_booking,
        owner_new_contact: patch.owner_new_contact !== undefined ? !!patch.owner_new_contact : cur.owner_new_contact,
        client_reminder: patch.client_reminder !== undefined ? !!patch.client_reminder : cur.client_reminder,
        reminder_minutes: patch.reminder_minutes !== undefined ? Number(patch.reminder_minutes) : cur.reminder_minutes,
        owner_phone: patch.owner_phone !== undefined ? String(patch.owner_phone || '').trim() : cur.owner_phone,
      };
      if (!this.REMINDER_OPTIONS.some((o) => o.value === next.reminder_minutes)) throw new V.ServiceError('Elige cuándo se envía el recordatorio.');
      const digits = next.owner_phone.replace(/\D/g, '');
      if (next.owner_phone && (digits.length < 8 || digits.length > 15)) throw new V.ServiceError('Teléfono del dueño no válido. Ej. +34 600 000 000.');
      if (next.owner_phone) next.owner_phone = `${next.owner_phone.startsWith('+') ? '+' : ''}${digits}`;
      S._db().update('organizations', id, { notify: next });
      S._audit('organization.notify', 'Avisos y recordatorios', id);
      return next;
    },

    /** Cola de avisos de la empresa (la llenan los disparadores de la base de datos) */
    async outbox() {
      const id = S._requireOrg();
      return S._db().all('message_outbox').filter((m) => m.organization_id === id);
    },

    /* ---- Equipo ---- */
    async members() { return (await members.list()).sort((a, b) => (a.role === 'org_owner' ? -1 : b.role === 'org_owner' ? 1 : 0)); },

    async invite({ name, email, role }) {
      if (!name || name.trim().length < 2) throw new V.ServiceError('Indica el nombre del miembro.');
      if (!emailRe.test(email || '')) throw new V.ServiceError('Introduce un email válido.');
      const all = await members.list();
      if (all.some((m) => m.email.toLowerCase() === email.toLowerCase())) throw new V.ServiceError('Ese email ya pertenece al equipo.');
      const m = await members.create({ name: name.trim(), email: email.trim().toLowerCase(), role, status: 'invited', last_seen_at: null });
      S._audit('member.invite', `${m.email} (${role})`, m.organization_id);
      // Producción: Edge Function → supabase.auth.admin.inviteUserByEmail + organization_members
      return m;
    },

    async updateRole(id, role) {
      const m = await members.get(id);
      if (!m) throw new V.ServiceError('Miembro no encontrado.');
      if (m.role === 'org_owner') throw new V.ServiceError('El rol del propietario no se puede cambiar.');
      const r = await members.update(id, { role });
      S._audit('member.role', `${m.email} → ${role}`, m.organization_id);
      return r;
    },

    async removeMember(id) {
      const m = await members.get(id);
      if (!m) throw new V.ServiceError('Miembro no encontrado.');
      if (m.role === 'org_owner') throw new V.ServiceError('No se puede eliminar al propietario de la organización.');
      if (m.id === V.session.get().user_id) throw new V.ServiceError('No puedes eliminar tu propio acceso.');
      await members.remove(id);
      S._audit('member.remove', m.email, m.organization_id);
    },

    /* ---- Claves API (aún sin API pública). Pendiente: generarlas y guardarlas hasheadas en el servidor. ---- */
    async apiKeys() { return keys.list(); },

    async createApiKey(label) {
      if (!label || label.trim().length < 2) throw new V.ServiceError('Ponle un nombre a la clave.');
      const raw = `vst_${V.utils.uid('k').slice(2)}${V.utils.uid('k').slice(2)}`;
      const rec = await keys.create({ label: label.trim(), prefix: raw.slice(0, 13), last4: raw.slice(-4), created_by: S._actor(), last_used_at: null });
      S._audit('api_key.create', rec.label, rec.organization_id);
      return { ...rec, secret: raw }; // el secreto completo solo se muestra una vez
    },

    async revokeApiKey(id) {
      const k = await keys.get(id);
      if (!k) throw new V.ServiceError('Clave no encontrada.');
      await keys.remove(id);
      S._audit('api_key.revoke', k.label, k.organization_id);
    },
  };
})(window.Vestra);
