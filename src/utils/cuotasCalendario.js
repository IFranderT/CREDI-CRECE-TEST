import { montoVisitaHoy, optsMontoVisitaDesdePrestamo } from './diasCobro';
import { toFechaISO } from './zonaHoraria';

export const fechaCuotaISO = (cuota) =>
  toFechaISO(cuota?.fecha_programada) || String(cuota?.fecha_programada || '').slice(0, 10);

/** Residuo menor a C$1 por redondeo de cuotas — se absorbe automáticamente. */
export const UMBRAL_RESIDUO_CUOTA = 1;

export const pendienteCuota = (cuota) =>
  Math.max(
    0,
    Number((Number(cuota.monto_programado) - Number(cuota.monto_pagado || 0)).toFixed(2))
  );

export const estadoCuotaTrasAbono = (nuevoPagado, montoProgramado) => {
  const prog = Number(montoProgramado);
  const pag = Number(nuevoPagado);
  if (pag >= prog - 0.01) return 'Pagada';
  if (prog - pag < UMBRAL_RESIDUO_CUOTA) return 'Pagada';
  return 'Parcial';
};

export const normalizarAbonoCuota = (cuota, abono) => {
  const prog = Number(cuota.monto_programado);
  const nuevoPagado = Number((Number(cuota.monto_pagado || 0) + abono).toFixed(2));
  const estado = estadoCuotaTrasAbono(nuevoPagado, prog);
  return {
    monto_pagado: estado === 'Pagada' ? prog : nuevoPagado,
    estado,
  };
};

export const absorberResiduosCuotasEnMemoria = (cuotas) => {
  for (const c of cuotas) {
    if (!['Programada', 'Parcial'].includes(c.estado)) continue;
    const pend = pendienteCuota(c);
    if (pend > 0.009 && pend < UMBRAL_RESIDUO_CUOTA) {
      c.monto_pagado = Number(c.monto_programado);
      c.estado = 'Pagada';
    }
  }
};

export const esCuotaFantasma = (pendiente, saldoPrestamo, visitaTeorica) => {
  if (pendiente < 0.01) return true;
  const saldo = Number(saldoPrestamo || 0);
  const visita = Number(visitaTeorica || 0);
  if (saldo > 5 && pendiente < UMBRAL_RESIDUO_CUOTA && visita >= 5) return true;
  return false;
};

/** Parcial con abono previo y resto menor a una visita — remanente de importación, no es la cuota del día. */
export const esRemanenteParcialAgenda = (cuota, visitaTeorica) => {
  if (!cuota || cuota.estado !== 'Parcial') return false;
  const pag = Number(cuota.monto_pagado || 0);
  if (pag <= 0.009) return false;
  const pend = pendienteCuota(cuota);
  const visita = Number(visitaTeorica || 0);
  if (visita < 5 || pend < 0.01) return false;
  return pend < visita - 0.5;
};

export const seleccionarCuotaAgenda = (cuotasDelPrestamo, prestamo, hoy, esCuotaDiaDesembolsoFn) => {
  const hoyStr = hoy ? String(hoy).slice(0, 10) : null;
  const visita = montoVisitaHoy(
    prestamo?.cuota_semanal_base,
    prestamo?.dias_de_cobro,
    optsMontoVisitaDesdePrestamo(prestamo)
  );
  const saldo = Number(prestamo?.saldo_pendiente || 0);

  const candidata = (c) => {
    if (esCuotaDiaDesembolsoFn(c, prestamo)) return false;
    const fechaCuota = fechaCuotaISO(c);
    if (hoyStr && fechaCuota && fechaCuota > hoyStr) return false;
    const pendiente = pendienteCuota(c);
    if (esCuotaFantasma(pendiente, saldo, visita)) return false;
    if (esRemanenteParcialAgenda(c, visita)) return false;
    return true;
  };

  if (hoyStr) {
    for (const c of cuotasDelPrestamo) {
      if (fechaCuotaISO(c) !== hoyStr) continue;
      if (candidata(c)) return c;
    }
  }

  for (const c of cuotasDelPrestamo) {
    if (candidata(c)) return c;
  }
  return null;
};

/** Reconstruye cuota desde fila de agenda (monto_programado puede venir como pendiente). */
export const cuotaDesdeFilaAgenda = (item) => {
  if (!item) return null;
  const pag = Number(item.monto_pagado || 0);
  const pend = Number(item.monto_programado || 0);
  const estado = item.estado_cuota || 'Programada';
  const montoProgramado = estado === 'Parcial' && pag > 0 ? pend + pag : pend || pag;
  return {
    monto_programado: montoProgramado,
    monto_pagado: pag,
    estado,
    fecha_programada: item.fecha_programada,
  };
};

export const montoCobroDelDia = (cuotaPend, prestamo) => {
  const visitaTeorica = montoVisitaHoy(
    prestamo?.cuota_semanal_base,
    prestamo?.dias_de_cobro,
    optsMontoVisitaDesdePrestamo(prestamo)
  );
  let montoRaw = cuotaPend ? pendienteCuota(cuotaPend) : visitaTeorica;
  const saldo = Number(prestamo?.saldo_pendiente || 0);
  if (
    cuotaPend &&
    visitaTeorica >= 5 &&
    saldo >= visitaTeorica &&
    esRemanenteParcialAgenda(cuotaPend, visitaTeorica)
  ) {
    montoRaw = visitaTeorica;
  } else if (saldo > 5 && montoRaw < 5 && visitaTeorica >= 5) {
    montoRaw = visitaTeorica;
  }
  return montoRaw;
};
