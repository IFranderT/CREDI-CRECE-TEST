import { resolverFrecuenciaCobro, TIPO_DIAS_MES } from './frecuenciaCobro';
import { fechaVencimientoCredito, prestamoEstaVencido, formatearFechaNI } from './prestamoFechas';

/** Calcula semanas restantes a partir de cuotas pendientes o saldo/cuota. */
export function contarSemanasRestantesDesdePrestamo(prestamo) {
  const pend = Number(prestamo.cuotas_pendientes);
  if (pend > 0) return Math.max(1, pend);

  const saldo = Number(prestamo.saldo_pendiente) || 0;
  const cuota = Number(prestamo.cuota_semanal_base) || 0;
  if (cuota > 0 && saldo > 0) {
    return Math.max(1, Math.ceil(saldo / cuota));
  }

  const plazo = Number(prestamo.plazo_semanas) || 1;
  const pagadas = Number(prestamo.semanas_pagadas) || 0;
  return Math.max(1, plazo - pagadas);
}

/** Situación actual del crédito para pantalla de prórroga. */
export function resumirSituacionProrroga(prestamo) {
  const freq = resolverFrecuenciaCobro({
    tipo_frecuencia: prestamo?.tipo_frecuencia || prestamo?.periodicidad,
    dias_de_cobro: prestamo?.dias_de_cobro,
    dias_mes: prestamo?.dias_mes,
  });
  const dias = freq.diasParaAgenda;
  const frecuencia = dias.length || 1;
  const cuotaSemanal = Number(prestamo?.cuota_semanal_base) || 0;
  let cuotaPorVisita = 0;
  if (cuotaSemanal > 0) {
    cuotaPorVisita =
      freq.tipo === TIPO_DIAS_MES
        ? Number(((cuotaSemanal * 4) / frecuencia).toFixed(2))
        : Number((cuotaSemanal / frecuencia).toFixed(2));
  }
  const semanasRestantes = contarSemanasRestantesDesdePrestamo(prestamo || {});
  const plazoSemanas = Number(prestamo?.plazo_semanas) || 0;
  const opts = {
    tipo_frecuencia: freq.tipo,
    periodicidad: freq.periodicidad,
    dias_mes: freq.diasMes,
  };
  const vencimiento = fechaVencimientoCredito(
    prestamo?.fecha_desembolso,
    plazoSemanas,
    dias,
    opts
  );
  const vencido = prestamoEstaVencido(prestamo);

  return {
    dias,
    frecuencia,
    saldoPendiente: Number(prestamo?.saldo_pendiente) || 0,
    cuotaSemanal,
    cuotaPorVisita,
    semanasRestantes,
    plazoSemanas,
    vencimiento,
    vencimientoLabel: vencimiento ? formatearFechaNI(vencimiento) : '—',
    vencido,
    montoTotalPagar: Number(prestamo?.monto_total_pagar) || 0,
  };
}

/** Vista previa: más tiempo, misma cuota, interés congelado (sin redistribuir saldo). */
export function previewProrroga(prestamo, semanasExtra) {
  const situacion = resumirSituacionProrroga(prestamo);
  const extra = Math.max(0, Math.floor(Number(semanasExtra) || 0));
  const nuevoPlazo = situacion.plazoSemanas + extra;
  const freq = resolverFrecuenciaCobro({
    tipo_frecuencia: prestamo?.tipo_frecuencia || prestamo?.periodicidad,
    dias_de_cobro: prestamo?.dias_de_cobro,
    dias_mes: prestamo?.dias_mes,
  });
  const nuevoVencimiento =
    extra > 0
      ? fechaVencimientoCredito(prestamo?.fecha_desembolso, nuevoPlazo, situacion.dias, {
          tipo_frecuencia: freq.tipo,
          periodicidad: freq.periodicidad,
          dias_mes: freq.diasMes,
        })
      : situacion.vencimiento;

  return {
    ...situacion,
    semanasExtra: extra,
    plazoRestante: situacion.semanasRestantes + extra,
    plazoTotalSemanas: nuevoPlazo,
    nuevoVencimiento,
    nuevoVencimientoLabel: nuevoVencimiento ? formatearFechaNI(nuevoVencimiento) : '—',
    visitasAgregadas: extra * situacion.frecuencia,
    cuotaSinCambio: true,
    mensaje:
      'La cuota por visita se mantiene igual. Solo se agrega tiempo al calendario; el interés queda congelado. El cobro nunca supera el saldo pendiente y al pagar la deuda el crédito se cierra aunque queden semanas de prórroga.',
  };
}
