/* Páginas legales públicas: rellena el responsable, el email de contacto y la fecha desde V.config.legal. */
(function (V) {
  const L = (V.config && V.config.legal) || {};
  const pending = (label) => `<span class="text-warning font-label">[${label} pendiente]</span>`;
  document.querySelectorAll('[data-legal]').forEach((el) => {
    const k = el.dataset.legal;
    if (k === 'owner') el.innerHTML = L.owner ? V.utils.esc(L.owner) : pending('responsable');
    else if (k === 'email') el.innerHTML = L.email ? `<a class="text-light-primary dark:text-dark-primary hover:underline" href="mailto:${V.utils.esc(L.email)}">${V.utils.esc(L.email)}</a>` : pending('email');
    else if (k === 'updated') el.textContent = L.updated ? new Date(`${L.updated}T12:00:00`).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
  });
  if (!L.owner || !L.email) console.warn('[legal] Falta rellenar V.config.legal (owner / email) antes de publicar.');
  const home = document.getElementById('home-link'); if (home) home.href = V.url('index.html');
  if (window.lucide) lucide.createIcons();
})(window.Vestra);
