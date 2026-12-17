import { armarReciboConVencimiento } from './reciboVencimiento';

/**
 * Arma el objeto que consume BotonWhatsApp a partir de un pago (nube o local).
 */
export function buildReciboDataFromPago(pago, opts = {}) {
  if (!pago) return null;

  const saldo = Number(pago.saldoRestante ?? pago.saldo_pendiente ?? 0);
  const liquidacion =
    opts.liquidacion ??
    pago.liquidacion ??
    (pago.estado_prestamo === 'Pagado' || saldo <= 0);

  return armarReciboConVencimiento(null, null, pago, {
    cliente: pago.nombre_completo || pago.cliente,
    telefono: pago.telefono || opts.telefono || null,
    clienteId: pago.cliente_id || pago.clienteId || opts.clienteId || null,
    monto: Number(pago.monto_pagado ?? pago.monto),
    prestamoId: pago.prestamo_id || pago.prestamoId,
    cobrador: pago.cobrador_nombre || pago.cobrador || opts.cobradorNombre || '—',
    saldoRestante: saldo,
    pagoId: pago.id || pago.pagoId,
    fechaPago: pago.fecha_pago || pago.fechaPago,
    liquidacion,
    // Si el pago trae is_synced local, respetarlo; si no (API nube/admin), asumir confirmado.
    is_synced:
      pago.is_synced != null || pago.isSynced != null
        ? Number(pago.is_synced ?? pago.isSynced) === 1
          ? 1
          : 0
        : 1,
    cloudConfirmed:
      opts.cloudConfirmed === true ||
      (pago.is_synced == null && pago.isSynced == null) ||
      Number(pago.is_synced ?? pago.isSynced) === 1,
  });
}
