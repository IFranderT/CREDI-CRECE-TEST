/**
 * Reglas Credi Crece:
 * - Un solo préstamo Activo por cliente a la vez
 * - Con saldo pendiente → renovación; sin crédito activo → nuevo préstamo
 */

/** Valida fila de préstamo (nube o local) para renovación. */
export function validarPrestamoRenovable(activo, prestamoId = null) {
  if (!activo || activo.estado !== 'Activo') {
    return { ok: false, error: 'El cliente no tiene un credito activo para renovar.' };
  }
  if (prestamoId && String(activo.id) !== String(prestamoId)) {
    return { ok: false, error: 'El prestamo indicado no coincide con el credito activo.' };
  }
  if (Number(activo.saldo_pendiente) <= 0) {
    return {
      ok: false,
      error: 'El cliente esta al dia. Puede otorgar un nuevo credito, no renovacion.',
    };
  }
  return { ok: true, prestamo: activo };
}

export function evaluarElegibilidadCredito({ prestamo_id, prestamoId, saldo_pendiente, estado } = {}) {
  const pid = prestamo_id || prestamoId || null;
  const saldo = Number(saldo_pendiente || 0);
  const tieneActivo = Boolean(pid) && estado === 'Activo';
  const tieneActivoConSaldo = tieneActivo && saldo > 0;

  return {
    puedeRenovar: tieneActivoConSaldo,
    puedeNuevoCredito: !tieneActivo,
    estadoLabel: !tieneActivo
      ? 'Sin prestamo activo'
      : saldo > 0
        ? 'Saldo pendiente — renovar'
        : 'Credito activo sin saldo — liquidar',
    motivoBloqueoNuevo: tieneActivo
      ? 'Este cliente ya tiene un credito activo. Liquide o renueve antes de abrir otro.'
      : null,
    motivoBloqueoRenovar: !tieneActivoConSaldo
      ? 'Solo se renueva un credito activo con saldo pendiente.'
      : null,
  };
}
