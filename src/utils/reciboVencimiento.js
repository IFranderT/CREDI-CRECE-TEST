import { fechaVencimientoCredito, normalizarFechaISO } from './prestamoFechas';
import { codigoCliente } from './cliente';

/**
 * Une datos del préstamo. El Prestamo (SQLite/TiDB) manda sobre agenda/recibo
 * para fecha_desembolso, plazo y días — evita vencimiento del crédito anterior
 * tras renovación cuando la parada de agenda quedó con datos viejos.
 */
export function extraerDatosPrestamoRecibo(recibo, item, prestamo, extras = {}) {
  const fuentesPrioridad = [prestamo, extras, item, recibo].filter(Boolean);

  let fecha_desembolso = null;
  let plazo_semanas = null;
  let dias_de_cobro = null;
  let tipo_frecuencia = null;
  let dias_mes = null;
  let ultima_fecha_cuota = null;

  for (const f of fuentesPrioridad) {
    if (!fecha_desembolso) {
      const rawDes = f.fecha_desembolso ?? f.fechaDesembolso ?? null;
      if (rawDes != null && rawDes !== '') {
        fecha_desembolso = normalizarFechaISO(rawDes, null);
      }
    }
    if (plazo_semanas == null || plazo_semanas === '') {
      const p = f.plazo_semanas ?? f.plazoSemanas;
      if (p != null && p !== '') plazo_semanas = Number(p);
    }
    if (dias_de_cobro == null) {
      dias_de_cobro = f.dias_de_cobro ?? f.diasDeCobro ?? null;
    }
    if (tipo_frecuencia == null) {
      tipo_frecuencia = f.tipo_frecuencia ?? f.periodicidad ?? null;
    }
    if (dias_mes == null) {
      dias_mes = f.dias_mes ?? null;
    }
    if (!ultima_fecha_cuota) {
      const rawUltima =
        f.ultima_fecha_cuota ??
        f.ultimaFechaCuota ??
        f.ultima_fecha_cobro ??
        f.ultimaFechaCobro ??
        null;
      if (rawUltima != null && rawUltima !== '') {
        ultima_fecha_cuota = normalizarFechaISO(rawUltima, null);
      }
    }
  }

  return {
    fecha_desembolso,
    plazo_semanas: Number.isFinite(plazo_semanas) && plazo_semanas > 0 ? plazo_semanas : null,
    dias_de_cobro,
    tipo_frecuencia,
    dias_mes,
    // Solo usar última cuota si no hay datos de contrato (modelo flexible: suele ser null).
    ultima_fecha_cuota: fecha_desembolso && plazo_semanas ? null : ultima_fecha_cuota,
  };
}

export function calcularVencimientoRecibo(recibo, item, prestamo, extras = {}) {
  const datos = extraerDatosPrestamoRecibo(recibo, item, prestamo, extras);

  if (datos.ultima_fecha_cuota) {
    return datos.ultima_fecha_cuota;
  }

  if (!datos.fecha_desembolso || !datos.plazo_semanas) return null;

  try {
    const calculado = fechaVencimientoCredito(
      datos.fecha_desembolso,
      datos.plazo_semanas,
      datos.dias_de_cobro,
      {
        tipo_frecuencia: datos.tipo_frecuencia,
        periodicidad: datos.tipo_frecuencia,
        dias_mes: datos.dias_mes,
      }
    );
    if (!calculado) return null;
    const v = normalizarFechaISO(calculado, null);
    const des = normalizarFechaISO(datos.fecha_desembolso, null);
    if (v && des && v < des) return null;
    return v;
  } catch {
    return null;
  }
}

/** Objeto listo para BotonWhatsApp / mensaje WhatsApp. */
export function armarReciboConVencimiento(recibo, item, prestamo, extras = {}) {
  const loan = extraerDatosPrestamoRecibo(recibo, item, prestamo, extras);
  const fechaVencimiento = calcularVencimientoRecibo(recibo, item, prestamo, extras);

  const codigo = codigoCliente(extras) || codigoCliente(item) || codigoCliente(recibo);

  const tieneSaldoExplicit =
    Object.prototype.hasOwnProperty.call(extras, 'saldoRestante') ||
    Object.prototype.hasOwnProperty.call(extras, 'saldo_restante') ||
    (recibo?.saldoRestante != null && recibo?.saldoRestante !== '') ||
    (recibo?.saldo_restante != null && recibo?.saldo_restante !== '');

  const saldoRaw = tieneSaldoExplicit
    ? (extras.saldoRestante ??
        extras.saldo_restante ??
        recibo?.saldoRestante ??
        recibo?.saldo_restante)
    : (recibo?.saldoRestante ??
        recibo?.saldo_restante ??
        prestamo?.saldo_pendiente ??
        null);

  const saldoRestante =
    saldoRaw != null && Number.isFinite(Number(saldoRaw)) ? Number(saldoRaw) : null;

  return {
    ...recibo,
    ...item,
    ...extras,
    ...loan,
    fechaVencimiento,
    codigo_cliente: codigo,
    cliente_id: codigo || (extras.cliente_id ?? item?.cliente_id ?? recibo?.cliente_id),
    cedula: extras.cedula ?? recibo?.cedula ?? item?.cedula,
    cliente:
      extras.cliente ??
      recibo?.cliente ??
      item?.nombre_completo ??
      recibo?.nombre_completo,
    telefono: extras.telefono ?? recibo?.telefono ?? item?.telefono,
    monto: extras.monto ?? recibo?.monto,
    saldoRestante,
    saldo_pendiente: saldoRestante,
    pagoId: extras.pagoId ?? recibo?.pagoId,
    fechaPago: extras.fechaPago ?? recibo?.fechaPago,
    prestamoId:
      extras.prestamoId ??
      recibo?.prestamoId ??
      recibo?.prestamo_id ??
      item?.prestamo_id ??
      item?.prestamoId,
    liquidacion: extras.liquidacion ?? recibo?.liquidacion,
  };
}
