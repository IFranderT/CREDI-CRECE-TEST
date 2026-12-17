import { BRAND } from '../constants/brand';
import { formatearMesesFinancieros, liquidacionRenovacion } from './finanzas';
import { formatearFechaNI } from './prestamoFechas';
import {
  DIAS_COBRO_OPCIONES,
  etiquetasDiasLegibles,
  resolverFrecuenciaCobro,
  TIPO_DIAS_MES,
} from './frecuenciaCobro';
import { normalizarDia } from './diasCobro';
import { resolverCuotaPorVisitaDiasMes } from './diasMesCuota';
import { armarReciboConVencimiento, calcularVencimientoRecibo } from './reciboVencimiento';

const fmtMonto = (n) =>
  `C$ ${Number(n || 0).toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * Interpreta efectivo_entregar neto (recibo − saldo).
 * Negativo = el cliente aportó la diferencia; no se entrega efectivo (mostrar 0).
 */
export const resolverEfectivoDocumentoRenovacion = (d = {}) => {
  const saldo =
    d.saldoAnterior != null
      ? Number(d.saldoAnterior)
      : d.pagoSaldoAnterior != null
        ? Number(d.pagoSaldoAnterior)
        : d.saldo_pendiente_anterior != null
          ? Number(d.saldo_pendiente_anterior)
          : null;
  const recibo =
    d.baseNominal != null
      ? Number(d.baseNominal)
      : d.nuevoDesembolso != null
        ? Number(d.nuevoDesembolso)
        : d.montoDesembolso != null
          ? Number(d.montoDesembolso)
          : null;

  let liq = null;
  if (saldo != null && Number.isFinite(saldo) && recibo != null && Number.isFinite(recibo)) {
    liq = liquidacionRenovacion(saldo, recibo);
  } else if (d.efectivoEntregar != null || d.efectivo_entregar != null) {
    const neto = Number(d.efectivoEntregar ?? d.efectivo_entregar);
    if (Number.isFinite(neto)) {
      if (neto > 0.009) {
        liq = {
          caso: 'entrega',
          efectivo: neto,
          aporteCliente: 0,
          lineaEfectivo: `Se le entrega: ${fmtMonto(neto)}`,
        };
      } else if (neto < -0.009) {
        const aporte = Number((-neto).toFixed(2));
        liq = {
          caso: 'aporte',
          efectivo: neto,
          aporteCliente: aporte,
          lineaEfectivo: `Cliente aporta: ${fmtMonto(aporte)}`,
        };
      } else {
        liq = {
          caso: 'cero',
          efectivo: 0,
          aporteCliente: 0,
          lineaEfectivo: 'No hay entrega ni aporte',
        };
      }
    }
  }

  if (!liq) {
    const fallback = Number(d.efectivoEntregar ?? d.efectivo_entregar ?? d.montoDesembolso ?? 0);
    return {
      caso: 'entrega',
      efectivoAEntregar: Math.max(0, fallback),
      aporteCliente: 0,
      labelDetalle: 'Efectivo en mano',
      valorDetalle: Math.max(0, fallback),
      lineaDetalle: `Efectivo en mano: ${fmtMonto(Math.max(0, fallback))}`,
      lineaEntregar: `Efectivo a entregar al cliente: ${fmtMonto(Math.max(0, fallback))}`,
      nota: null,
    };
  }

  if (liq.caso === 'aporte') {
    return {
      caso: 'aporte',
      efectivoAEntregar: 0,
      aporteCliente: liq.aporteCliente,
      labelDetalle: 'Cliente aporta (efectivo)',
      valorDetalle: liq.aporteCliente,
      lineaDetalle: `Cliente aporta: ${fmtMonto(liq.aporteCliente)}`,
      lineaEntregar: `Efectivo a entregar al cliente: ${fmtMonto(0)}`,
      nota: 'El cliente aportó la diferencia; no se entrega efectivo.',
    };
  }
  if (liq.caso === 'cero') {
    return {
      caso: 'cero',
      efectivoAEntregar: 0,
      aporteCliente: 0,
      labelDetalle: 'Efectivo en mano',
      valorDetalle: 0,
      lineaDetalle: 'Efectivo en mano: C$ 0.00',
      lineaEntregar: `Efectivo a entregar al cliente: ${fmtMonto(0)}`,
      nota: 'Recibo igual al saldo; no hay entrega ni aporte.',
    };
  }
  return {
    caso: 'entrega',
    efectivoAEntregar: liq.efectivo,
    aporteCliente: 0,
    labelDetalle: 'Efectivo en mano',
    valorDetalle: liq.efectivo,
    lineaDetalle: `Efectivo en mano: ${fmtMonto(liq.efectivo)}`,
    lineaEntregar: `Efectivo a entregar al cliente: ${fmtMonto(liq.efectivo)}`,
    nota: 'El saldo se descuenta del efectivo y se registra como cobro; el crédito anterior queda pagado.',
  };
};

const pct = (t) => `${(Number(t || 0) * 100).toFixed(1)}%`;

const etiquetaDiaCorto = (dia) => {
  if (dia != null && Number.isInteger(Number(dia)) && Number(dia) >= 1 && Number(dia) <= 31) {
    return `día ${Number(dia)}`;
  }
  const key = normalizarDia(dia);
  return DIAS_COBRO_OPCIONES.find((o) => o.key === key)?.label || String(dia || '').slice(0, 3);
};

/** Una o dos líneas para ticket/imagen (evita bloque alto que pixela al capturar). */
export const textoPlanCobroCompacto = (plan) => {
  const filas = plan.filas || [];
  if (!filas.length) return '—';
  const cortos = filas.map((f) => etiquetaDiaCorto(f.dia)).join(' · ');
  const mismoMonto = filas.every((f) => f.monto === filas[0]?.monto);
  if (mismoMonto) {
    return `${cortos} — ${fmtMonto(plan.cuotaDia)} c/u`;
  }
  return filas.map((f) => `${etiquetaDiaCorto(f.dia)} ${fmtMonto(f.monto)}`).join(' · ');
};

/** Días de cobro + monto por visita para ticket / PDF. */
export const planCobroDesdeDocumento = (d) => {
  const freq = resolverFrecuenciaCobro({
    tipo_frecuencia: d.tipo_frecuencia || d.periodicidad,
    dias_de_cobro: d.diasCobro ?? d.dias_de_cobro,
    dias_mes: d.dias_mes ?? d.diasMes,
  });
  const esMes = freq.tipo === TIPO_DIAS_MES;
  const dias = freq.diasParaAgenda;
  const n = dias.length || 1;

  let cuotaDia = null;
  if (esMes) {
    // DIAS_MES: agenda / cuotaPorDia / total÷visitasEst
    if (Array.isArray(d.agenda) && d.agenda.length) {
      const montos = d.agenda.map((a) => Number(a.monto_programado)).filter((x) => Number.isFinite(x) && x > 0);
      if (montos.length) {
        cuotaDia = Number((montos.reduce((s, x) => s + x, 0) / montos.length).toFixed(2));
      }
    }
    if (cuotaDia == null && d.cuotaPorDia != null) cuotaDia = Number(d.cuotaPorDia);
    if (cuotaDia == null && d.cuotaPorDiaDeCobro != null) cuotaDia = Number(d.cuotaPorDiaDeCobro);
    if (cuotaDia == null && d.montoTotalPagar != null && Array.isArray(d.agenda) && d.agenda.length) {
      cuotaDia = Number((Number(d.montoTotalPagar) / d.agenda.length).toFixed(2));
    }
    if (cuotaDia == null && d.visitasProgramadas != null && d.montoTotalPagar != null) {
      const v = Number(d.visitasProgramadas);
      if (v > 0) cuotaDia = Number((Number(d.montoTotalPagar) / v).toFixed(2));
    }
    if (cuotaDia == null) {
      const r = resolverCuotaPorVisitaDiasMes(
        d.montoTotalPagar ?? 0,
        d.plazoSemanas || 0,
        freq.diasMes,
        { fecha_desembolso: d.fechaDesembolso || d.fecha_desembolso }
      );
      if (r.visitas > 0 && Number(d.montoTotalPagar) > 0) {
        cuotaDia = r.cuotaPorDiaDeCobro;
      } else if (d.cuotaSemanal != null) {
        cuotaDia = Number(((Number(d.cuotaSemanal) * 4) / n).toFixed(2));
      }
    }
  } else {
    // SEMANAL: siempre cuota semanal ÷ días (ignora agenda/cuotaPorDia corruptos tipo quincena)
    if (d.cuotaSemanal != null && Number(d.cuotaSemanal) > 0) {
      cuotaDia = Number((Number(d.cuotaSemanal) / n).toFixed(2));
    } else if (d.cuotaPorDia != null) {
      cuotaDia = Number(d.cuotaPorDia);
    } else if (d.cuotaPorDiaDeCobro != null) {
      cuotaDia = Number(d.cuotaPorDiaDeCobro);
    } else {
      cuotaDia = 0;
    }
  }

  const filas = dias.map((dia) => ({
    dia,
    etiqueta: esMes ? `Día ${dia} de cada mes` : etiquetasDiasLegibles([dia]),
    monto: cuotaDia,
  }));
  const plan = {
    dias,
    cuotaDia,
    filas,
    esDiasMes: esMes,
    tipo_frecuencia: freq.tipo,
    resumenDias: etiquetasDiasLegibles({
      tipo_frecuencia: freq.tipo,
      dias_de_cobro: dias,
      dias_mes: freq.diasMes,
    }),
    etiquetaCuotaPrincipal: esMes ? 'Cuota por visita' : 'Cuota semanal',
    cuotaPrincipal: esMes ? cuotaDia : Number(d.cuotaSemanal || 0),
    // Solo días del mes: en semanal la agenda es larga (plazo×días) y confunde el ticket.
    visitasEstimadas: (() => {
      if (!esMes) return null;
      if (d.visitasProgramadas != null && Number(d.visitasProgramadas) > 0) {
        return Number(d.visitasProgramadas);
      }
      if (Array.isArray(d.agenda) && d.agenda.length) return d.agenda.length;
      const r = resolverCuotaPorVisitaDiasMes(
        d.montoTotalPagar ?? 0,
        d.plazoSemanas || 0,
        freq.diasMes,
        { fecha_desembolso: d.fechaDesembolso || d.fecha_desembolso }
      );
      return r.visitas || null;
    })(),
  };
  return { ...plan, textoCompacto: textoPlanCobroCompacto(plan) };
};

/**
 * Admin: quien registra también entrega. Cobrador: puede ser otro responsable de entrega.
 */
export const enriquecerDocumentoDesembolso = (d, { desembolsadoPorAdmin = false } = {}) => {
  const opero = d.cobradorOpero || d.cobrador_registro_nombre || null;
  const entregaRaw = d.cobradorEntrega || d.cobrador_entrega_nombre || null;
  const mismoResponsable = opero && entregaRaw && opero === entregaRaw;
  const adminEntrega = desembolsadoPorAdmin || d.desembolsadoPorAdmin;

  if (adminEntrega || mismoResponsable) {
    return {
      ...d,
      desembolsadoPorAdmin: adminEntrega || d.desembolsadoPorAdmin,
      cobradorOpero: opero || entregaRaw || 'Administrador',
      cobradorEntrega: null,
      responsableUnificado: opero || entregaRaw || 'Administrador',
    };
  }
  return { ...d, cobradorOpero: opero, cobradorEntrega: entregaRaw };
};

/**
 * Texto para WhatsApp: renovación o nuevo desembolso (entrega de efectivo + recibo físico).
 */
export const mensajeDocumentoDesembolso = (d) => {
  const doc = enriquecerDocumentoDesembolso(d);
  const esRenovacion = d.tipo === 'renovacion';
  const titulo = esRenovacion ? 'RENOVACIÓN DE CRÉDITO' : 'NUEVO DESEMBOLSO';
  const lineas = [
    `*${BRAND.nombre}* — ${titulo}`,
    '',
    `Cliente: ${d.clienteNombre || '—'}`,
    ...(d.codigo_cliente || d.cliente_id
      ? [`Código cliente: ${d.codigo_cliente || d.cliente_id}`]
      : []),
    `Cédula: ${d.cedula || '—'}`,
    `Fecha: ${formatearFechaNI(d.fechaDesembolso)}`,
    '',
  ];

  if (esRenovacion) {
    const ef = resolverEfectivoDocumentoRenovacion(d);
    lineas.push(
      `Monto recibo (renovación): ${fmtMonto(d.baseNominal ?? d.nuevoDesembolso ?? d.montoDesembolso)}`,
      `Saldo anterior (cobro cobrador): ${fmtMonto(d.saldoAnterior ?? d.pagoSaldoAnterior)}`,
      ef.lineaDetalle,
    );
    if (ef.nota) {
      lineas.push(`(${ef.nota})`);
    }
    lineas.push('');
  } else {
    lineas.push(`Monto desembolsado: ${fmtMonto(d.montoDesembolso)}`, '');
  }

  const tasaMensualTxt =
    d.tasaMensualPct != null ? `${Number(d.tasaMensualPct).toFixed(1)}%/mes` : pct(d.tasaAplicada);
  const tasaGlobalTxt =
    d.tasaGlobalPct != null
      ? `${Number(d.tasaGlobalPct).toFixed(1)}% global`
      : pct(d.tasaAplicada);

  lineas.push(
    `Plazo: ${d.plazoSemanas} semanas (${formatearMesesFinancieros(d.plazoSemanas)})`,
    `Tasa: ${tasaMensualTxt} → ${tasaGlobalTxt}`,
    `Interés total: ${fmtMonto(d.interesTotal)}`,
    `Total a pagar (capital + interés): ${fmtMonto(d.montoTotalPagar)}`,
  );

  const plan = planCobroDesdeDocumento(doc);
  if (plan.esDiasMes) {
    lineas.push(
      `Frecuencia: días del mes (${plan.resumenDias})`,
      `Cuota por visita: ${fmtMonto(plan.cuotaDia)}`,
    );
    if (plan.visitasEstimadas) {
      lineas.push(`Visitas programadas: ${plan.visitasEstimadas}`);
    }
  } else {
    lineas.push(`Cuota semanal: ${fmtMonto(d.cuotaSemanal)}`);
  }
  lineas.push(
    esRenovacion
      ? resolverEfectivoDocumentoRenovacion(d).lineaEntregar
      : `Efectivo a entregar al cliente: ${fmtMonto(d.efectivoEntregar)}`,
    `Vencimiento del crédito: ${formatearFechaNI(d.fechaVencimiento)}`,
    `Último día de cobro (esta semana): ${formatearFechaNI(d.ultimoDiaCobroSemana)}`,
    ''
  );

  lineas.push(
    `${plan.esDiasMes ? 'Días del mes' : 'Días de cobro'}: ${plan.resumenDias}`
  );
  plan.filas.forEach((f) => lineas.push(`  • ${f.etiqueta}: ${fmtMonto(f.monto)} por visita`));
  lineas.push('(Sin cobro el día del desembolso)', '');

  if (doc.responsableUnificado) {
    lineas.push(`Registrado y entregado por: ${doc.responsableUnificado}`);
  } else {
    if (doc.cobradorOpero) lineas.push(`Registrado por: ${doc.cobradorOpero}`);
    if (doc.cobradorEntrega) {
      lineas.push(`*Acción requerida — ${doc.cobradorEntrega}:*`);
      lineas.push('Traer recibo físico firmado y el efectivo para el cliente.');
    }
  }
  if (d.prestamoNuevoId) {
    lineas.push(`Ref. sistema: ${String(d.prestamoNuevoId).slice(0, 8).toUpperCase()}`);
  }
  if (d.numeroReciboFisico) {
    lineas.push(`Recibo físico N°: ${d.numeroReciboFisico}`);
  } else {
    lineas.push('Recibo físico: pendiente (actualizar en la app cuando esté listo).');
  }

  lineas.push('', '_Documento de sistema. El recibo físico es complementario._');
  return lineas.join('\n');
};

/**
 * Mensaje para el cliente: crédito aprobado (nuevo o renovación) con plan de cobro.
 */
export const mensajeCreditoAprobadoCliente = (d) => {
  const esRenovacion = d.tipo === 'renovacion';
  const plan = planCobroDesdeDocumento(d);
  const cuotaDia = plan.cuotaDia;

  const titulo = esRenovacion ? '🔄 RENOVACIÓN APROBADA' : '🎉 CRÉDITO APROBADO';
  const lineas = [
    `✅ *${BRAND.nombre}* — ${titulo}`,
    '',
    `Estimado/a ${d.nombreCliente || d.clienteNombre || 'cliente'},`,
    '',
    esRenovacion
      ? 'Su renovación de crédito ha sido aprobada. 🙌'
      : 'Su crédito ha sido aprobado. 🙌',
  ];
  if (d.codigo_cliente || d.cliente_id) {
    lineas.push(`🆔 Código cliente: ${d.codigo_cliente || d.cliente_id}`);
  }
  lineas.push(
    `📅 Fecha de desembolso: ${formatearFechaNI(d.fechaDesembolso)}`,
    '',
  );

  if (esRenovacion) {
    const ef = resolverEfectivoDocumentoRenovacion(d);
    lineas.push(
      `💵 Monto recibo (renovación): ${fmtMonto(d.baseNominal ?? d.nuevoDesembolso ?? d.montoDesembolso)}`,
      `📊 Saldo anterior (cobro): ${fmtMonto(d.saldoAnterior ?? d.pagoSaldoAnterior)}`,
      ef.caso === 'aporte'
        ? `💵 Cliente aporta: ${fmtMonto(ef.aporteCliente)} (sin entrega de efectivo)`
        : `💵 Efectivo en mano: ${fmtMonto(ef.efectivoAEntregar)}`,
      `📊 Total a pagar: ${fmtMonto(d.montoTotalPagar)}`,
      ''
    );
  } else {
    lineas.push(`💵 Monto desembolsado: ${fmtMonto(d.montoDesembolso)}`, '');
  }

  lineas.push(`📆 Plazo: ${d.plazoSemanas} semana(s)`);
  if (plan.esDiasMes) {
    lineas.push(
      `💰 Cuota por visita: ${fmtMonto(cuotaDia)}`,
      `🗓️ Cobro: ${plan.resumenDias}`,
      ''
    );
  } else {
    lineas.push(
      `💰 Cuota semanal: ${fmtMonto(d.cuotaSemanal)}`,
      `🗓️ Días de cobro: ${plan.resumenDias}`,
      ''
    );
  }

  plan.filas.forEach((f) => {
    lineas.push(`• ${f.etiqueta}: ${fmtMonto(f.monto)} por visita`);
  });

  const agenda = Array.isArray(d.agenda) ? d.agenda : [];
  if (agenda.length) {
    lineas.push('', `Próximas visitas programadas (${agenda.length}):`);
    const max = 12;
    agenda.slice(0, max).forEach((v) => {
      const diaTxt = v.dia != null && v.dia !== '' ? ` (${etiquetaDiaCorto(v.dia)})` : '';
      lineas.push(`  ${formatearFechaNI(v.fecha_programada)}${diaTxt}: ${fmtMonto(v.monto_programado ?? cuotaDia)}`);
    });
    if (agenda.length > max) {
      lineas.push(`  … y ${agenda.length - max} visita(s) más hasta completar el plazo.`);
    }
  }

  if (d.fechaVencimiento) {
    lineas.push('', `⏳ Vencimiento del crédito: ${formatearFechaNI(d.fechaVencimiento)}`);
  }
  if (d.numeroReciboFisico) {
    lineas.push(`🧾 Recibo físico N°: ${d.numeroReciboFisico}`);
  } else {
    lineas.push('🧾 Recibo físico: pendiente de registrar');
  }

  lineas.push(
    '',
    '_El día del desembolso no se realiza cobro en campo._',
    '',
    BRAND.whatsappFooter
  );
  return lineas.join('\n');
};

/** Texto WhatsApp al cliente (mismo contenido con emojis). */
export const mensajeDocumentoDesembolsoCliente = (d) => mensajeCreditoAprobadoCliente(d);

export const resolverVencimientoMensaje = (d) => calcularVencimientoRecibo(d);

/** Arma el texto WhatsApp del comprobante con todos los campos del recibo. */
export const mensajeComprobanteDesdeRecibo = (recibo) =>
  mensajeComprobantePagoCliente(armarReciboConVencimiento(recibo));

/** Resumen de cobro para WhatsApp al cliente (notificación / botón comprobante). */
export const mensajeComprobantePagoCliente = (d) => {
  const esLiq = d.liquidacion;
  const saldo = d.saldoRestante ?? d.saldo_pendiente;
  const vencimiento = resolverVencimientoMensaje(d);
  const vencimientoTxt = vencimiento ? formatearFechaNI(vencimiento) : null;

  const lineas = [
    `✅ *${BRAND.nombre}* — ${esLiq ? '🎉 DEUDA LIQUIDADA' : '🧾 COMPROBANTE DE PAGO'}`,
    '',
    `Estimado/a ${d.cliente || d.nombreCliente || 'cliente'},`,
    '',
  ];
  if (d.codigo_cliente || d.cliente_id) {
    lineas.push(`🆔 Código cliente: ${d.codigo_cliente || d.cliente_id}`);
  }
  if (d.cedula) {
    lineas.push(`📇 Cédula: ${d.cedula}`);
  }
  lineas.push(
    '',
    esLiq
      ? `Confirmamos la cancelación total de su crédito. 🙌`
      : `Registramos su abono:`,
    `💵 Monto: ${fmtMonto(d.monto)}`,
  );
  if (!esLiq && saldo != null && !Number.isNaN(Number(saldo))) {
    lineas.push(`📊 Saldo pendiente: ${fmtMonto(saldo)}`);
  }
  if (d.fechaPago) {
    lineas.push(`📅 Fecha de cobro: ${formatearFechaNI(String(d.fechaPago).slice(0, 10))}`);
  }
  if (vencimientoTxt && vencimientoTxt !== '—') {
    lineas.push(`⏳ Vencimiento crédito: ${vencimientoTxt}`);
  }
  if (d.pagoId) {
    lineas.push(`🔖 Ref.: ${String(d.pagoId).slice(0, 8).toUpperCase()}`);
  }
  lineas.push('', BRAND.whatsappFooter);
  return lineas.join('\n');
};
