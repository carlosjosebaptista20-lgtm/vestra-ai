/* Vestra AI — notificaciones in-app.
 * Panel del cliente: notificaciones de su organización. Panel maestro: notificaciones de plataforma.
 * Producción: tabla notifications + Supabase Realtime para recibirlas en vivo.
 */
(function (V) {
  const S = V.services;

  function scopeFilter() {
    const panel = document.body.dataset.panel;
    if (panel === 'admin') { S._assertAdmin(); return (n) => n.scope === 'platform'; }
    const org = S._requireOrg();
    return (n) => n.scope === 'org' && n.organization_id === org;
  }

  V.services.notifications = {
    async list() { const f = scopeFilter(); return S._db().all('notifications').filter(f).sort((a, b) => new Date(b.created_at) - new Date(a.created_at)); },
    async unreadCount() { return (await this.list()).filter((n) => !n.read).length; },
    async markRead(id) { const f = scopeFilter(); const n = S._db().get('notifications', id); if (n && f(n)) S._db().update('notifications', id, { read: true }); },
    async markAllRead() { for (const n of await this.list()) if (!n.read) S._db().update('notifications', n.id, { read: true }); },
    async remove(id) { const f = scopeFilter(); const n = S._db().get('notifications', id); if (n && f(n)) S._db().remove('notifications', id); },
  };
})(window.Vestra);
