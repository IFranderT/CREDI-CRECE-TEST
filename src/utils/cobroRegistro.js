/**
 * Quien cobra recibe el pago en su caja (cobrador_id = operador).
 * Admin modo campo: cobrador_id = admin → cierra su propia caja con lo recaudado.
 * La ruta del cobrador asignado igual ve el cobro (pagos se unen por cliente/prestamo).
 */
export async function resolverCobradorIdRegistro(_db, _prestamoId, operadorId, _esAdmin = false) {
  return operadorId;
}
