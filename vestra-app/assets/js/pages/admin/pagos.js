/* Panel maestro — Pagos y facturas.
 * Registros de la tabla payments. Los cobros, reintentos y reembolsos reales los hará la pasarela vía backend. */
Vestra.page(async () => {
  const V = Vestra; const U = V.utils; const UI = V.ui; const $ = U.$; const C = UI.C; const esc = U.esc; const f = U.fmt;
  const A = V.services.admin; const PAY = V.services.subscriptions.PAYMENT_STATUS;
  let rows = [];

  const gw = V.integrations.status('payments');
  if (gw !== 'connected') {
    $('#gateway-banner').innerHTML = `<div class="flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-md px-gutter-base py-gutter-md rounded-md bg-warning-soft border border-warning/30">
      <p class="font-body text-body-sm ${C.text}"><strong class="font-label">Pasarela de pagos sin conectar.</strong> Las facturas son registros de ejemplo; no se realizan cobros reales.</p>
      <a href="configuracion.html" class="${C.btnLink} shrink-0">Ver integraciones</a></div>`;
  }

  function kpis() {
    const month = rows.filter((p) => new Date(p.issued_at).getMonth() === new Date(rows[0]?.issued_at || Date.now()).getMonth());
    const paid = rows.filter((p) => p.status === 'paid').reduce((s, p) => s + p.amount, 0);
    const pending = rows.filter((p) => p.status === 'pending');
    const failed = rows.filter((p) => p.status === 'failed');
    $('#kpis').innerHTML = [
      UI.kpiCard({ label: 'Facturado (último ciclo)', value: f.eur(month.reduce((s, p) => s + p.amount, 0)), icon: 'receipt', note: `${month.length} facturas emitidas` }),
      UI.kpiCard({ label: 'Cobrado (histórico)', value: f.eur(paid), icon: 'check-circle-2', note: `${rows.filter((p) => p.status === 'paid').length} facturas pagadas` }),
      UI.kpiCard({ label: 'Pendiente de cobro', value: f.eur(pending.reduce((s, p) => s + p.amount, 0)), icon: 'clock', iconTone: 'tertiary', badge: `${pending.length}`, badgeTone: pending.length ? 'warning' : 'success' }),
      UI.kpiCard({ label: 'Cobros fallidos', value: f.eur(failed.reduce((s, p) => s + p.amount, 0)), icon: 'alert-circle', badge: `${failed.length}`, badgeTone: failed.length ? 'error' : 'success', note: 'Requieren gestión con el cliente' }),
    ].join('');
  }

  const table = new V.DataTable({
    tbody: '#payments-tbody', search: '#payment-search', searchFields: ['number', 'org_name', 'concept'], pageSize: 10,
    filter: (r, s) => !s.status || s.status === 'all' || r.status === s.status,
    render: (p) => `<tr data-id="${esc(p.id)}" class="${C.tr}">
      <td class="${C.td} font-mono text-mono-sm ${C.text}">${esc(p.number)}</td>
      <td class="${C.td}"><a href="empresa.html?id=${encodeURIComponent(p.organization_id)}" class="font-body text-body-md ${C.text} hover:text-light-primary">${esc(p.org_name)}</a></td>
      <td class="${C.td} ${C.mono}">${esc(f.date(p.issued_at))}</td>
      <td class="${C.td} font-body text-body-sm ${C.muted}">${esc(p.concept)}</td>
      <td class="${C.td}">${UI.statusBadge(PAY, p.status)}</td>
      <td class="${C.td} text-right font-mono text-mono-md ${C.text} tabular-nums">${esc(f.eur2(p.amount))}</td>
      <td class="${C.td} text-right"><button type="button" data-menu aria-label="Acciones de ${esc(p.number)}" class="${C.btnIcon} ml-auto"><i data-lucide="more-horizontal" class="w-4 h-4 stroke-[1.75]"></i></button></td>
    </tr>`,
  });
  UI.renderPills($('#payment-filters'), [{ value: 'all', label: 'Todas' }, ...Object.entries(PAY).map(([value, s]) => ({ value, label: s.label }))], 'all', (v) => table.setFilter('status', v));

  async function load() { rows = await A.payments(); kpis(); table.setRows(rows); }

  $('#payments-tbody').addEventListener('click', (e) => {
    const b = e.target.closest('[data-menu]'); if (!b) return;
    const p = rows.find((x) => x.id === b.closest('tr').dataset.id);
    const org = V.services._db().get('organizations', p.organization_id);
    V.layout.menu(b, [
      { label: 'Ver factura', icon: 'file-text', onClick: () => { const w = window.open('', '_blank'); if (!w) { UI.toast('El navegador bloqueó la ventana emergente.', 'warning'); return; } w.document.write(V.services.subscriptions.invoiceHTML(p, org)); w.document.close(); } },
      { label: 'Descargar', icon: 'download', onClick: () => U.download(`${p.number}.html`, V.services.subscriptions.invoiceHTML(p, org), 'text/html;charset=utf-8') },
      { label: 'Registrar pago manual', icon: 'check', hidden: p.status === 'paid' || p.status === 'refunded', onClick: async () => {
        if (await UI.confirm({ title: `Registrar pago de ${p.number}`, message: `Marca la factura como pagada (p. ej. por transferencia recibida). Importe: ${f.eur2(p.amount)}. Queda registrado en auditoría.`, confirmLabel: 'Marcar como pagada' })) {
          await A.markPaymentPaid(p.id); UI.toast('Pago registrado.'); load();
        }
      } },
      { label: 'Reintentar cobro', icon: 'refresh-cw', hidden: p.status !== 'failed' && p.status !== 'pending', onClick: () => UI.requiresIntegration('payments', 'Reintentar el cobro') },
      { label: 'Reembolsar', icon: 'undo-2', hidden: p.status !== 'paid', onClick: () => UI.requiresIntegration('payments', 'Emitir un reembolso') },
    ]);
  });

  $('#export-payments').addEventListener('click', () => {
    U.download(`pagos-${new Date().toISOString().slice(0, 10)}.csv`, U.toCSV(table.filtered(), [
      { label: 'Factura', key: 'number' }, { label: 'Empresa', key: 'org_name' }, { label: 'Fecha', value: (r) => r.issued_at.slice(0, 10) },
      { label: 'Concepto', key: 'concept' }, { label: 'Estado', value: (r) => PAY[r.status].label }, { label: 'Importe (EUR)', key: 'amount' }, { label: 'Método', key: 'method' },
    ]), 'text/csv;charset=utf-8');
    UI.toast('Pagos exportados.');
  });

  await load();
});
