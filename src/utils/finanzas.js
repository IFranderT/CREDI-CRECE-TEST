/**
 * Motor financiero - Microfinanzas Nicaragua
 * Regla: 1 mes = 4 semanas | tasa global = tasa mensual x meses financieros
 */

import { toFechaISO } from './zonaHoraria';
import { fechaVencimientoCredito, prestamoEstaVencido } from './prestamoFechas';
import {
  parseDiasCobro,
  resolverFrecuenciaCobro,
  TIPO_DIAS_MES,
  fechaDiaDelMes,
  esListaDiasMes,
} from './frecuenciaCobro';
import { previewProrroga } from './prorrogas';
import {
  contarVisitasDiasMesEnPlazo,
  resolverCuotaPorVisitaDiasMes,
} from './diasMesCuota';

export { contarVisitasDiasMesEnPlazo, resolverCuotaPorVisitaDiasMes } from './diasMesCuota';

const numSeguro = (v, def = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : def;
};

export const TASA_MENSUAL_DEFAULT = 0.1;
export const SEMANAS_POR_MES = 4;

export const DIAS_SEMANA = {
  DOMINGO: 0,
  LUNES: 1,
  MARTES: 2,
  MIERCOLES: 3,
  JUEVES: 4,
  VIERNES: 5,
  SABADO: 6,
};

export const calcularMesesFinancieros = (plazoSemanas) => Number(plazoSemanas) / SEMANAS_POR_MES;

/** Ej: 6 sem → "1.5 meses", 12 sem → "3 meses" */
export const formatearMesesFinancieros = (plazoSemanas) => {
  const meses = calcularMesesFinancieros(plazoSemanas);
  const n = Math.round(meses * 10) / 10;
  const txt = Number.isInteger(n) ? String(n) : n.toFixed(1);
  return `${txt} mes${n === 1 ? '' : 'es'}`;
};

/** Convierte "10" o "10%" a decimal 0.10 */
export const parseTasaMensualInput = (valor) => {
  const n = parseFloat(String(valor).replace('%', '').trim());
  if (Number.isNaN(n) || n < 0) return TASA_MENSUAL_DEFAULT;
  return n > 1 ? n / 100 : n;
};

/** Tasa global sobre capital: tasaMensual x (plazoSemanas / 4). Ej: 6 sem, 10%/mes = 15% */
export const calcularTasaInteresVariableLineal = (plazoSemanas, tasaMensual = TASA_MENSUAL_DEFAULT) => {
  const meses = calcularMesesFinancieros(plazoSemanas);
  return Number((tasaMensual * meses).toFixed(4));
};

export const resumenTasaMensual = (plazoSemanas, tasaMensualInput = '10') => {
  const tasaMensual = parseTasaMensualInput(tasaMensualInput);
  const meses = calcularMesesFinancieros(plazoSemanas);
  const tasaGlobal = calcularTasaInteresVariableLineal(plazoSemanas, tasaMensual);
  return {
    plazoSemanas,
    mesesFinancieros: meses,
    tasaMensual,
    tasaMensualPct: Number((tasaMensual * 100).toFixed(2)),
    tasaGlobal,
    tasaGlobalPct: Number((tasaGlobal * 100).toFixed(2)),
    etiqueta: `${formatearMesesFinancieros(plazoSemanas)} x ${(tasaMensual * 100).toFixed(1)}%/mes = ${(tasaGlobal * 100).toFixed(1)}% global`,
  };
};

/**
 * Crédito con plazo base (define interés) + prórroga (semanas extra sin interés).
 * El interés se calcula solo con el plazo base; la cuota se reparte en plazo total (base + prórroga).
 * Ej: 6 base + 1 prórroga @ 10%/mes → 15% global, plazo total 7, cuota = total / 7.
 */
export const calcularCreditoConProrroga = (
  montoDesembolso,
  plazoBaseSemanas,
  semanasProrroga = 0,
  diasDeCobro = ['LUNES'],
  tasaMensual = TASA_MENSUAL_DEFAULT,
  opts = {}
) => {
  const plazoBase = Math.max(1, parseInt(String(plazoBaseSemanas), 10) || 0);
  const prorroga = Math.max(0, parseInt(String(semanasProrroga), 10) || 0);
  const calc = calcularCuotaYDistribucion(montoDesembolso, plazoBase, diasDeCobro, tasaMensual, opts);
  const plazoTotal = plazoBase + prorroga;

  if (prorroga <= 0) {
    return {
      ...calc,
      plazoBaseSemanas: plazoBase,
      semanasProrroga: 0,
      plazoTotalSemanas: plazoTotal,
      plazoSemanas: plazoTotal,
    };
  }

  // Interés ya quedó fijado con plazo base; solo se diluye la cuota en más semanas.
  const cuotaSemanalBase = Number((calc.montoTotalPagar / plazoTotal).toFixed(2));
  const freq = resolverFrecuenciaCobro({
    tipo_frecuencia: opts.tipo_frecuencia || opts.periodicidad,
    dias_de_cobro: diasDeCobro,
    dias_mes: opts.dias_mes,
  });
  const diasAgenda = freq.diasParaAgenda;
  let frecuenciaSemanal = diasAgenda.length || 1;
  let cuotaPorDiaDeCobro;
  let visitasProgramadas = null;

  if (freq.tipo === TIPO_DIAS_MES) {
    const r = resolverCuotaPorVisitaDiasMes(calc.montoTotalPagar, plazoTotal, freq.diasMes, opts);
    cuotaPorDiaDeCobro = r.cuotaPorDiaDeCobro;
    visitasProgramadas = r.visitas;
    frecuenciaSemanal = diasAgenda.length;
  } else {
    cuotaPorDiaDeCobro = Number((cuotaSemanalBase / frecuenciaSemanal).toFixed(2));
  }

  const distribucionDias = diasAgenda.map((dia, index) => ({
    dia: String(dia).toUpperCase?.() ? String(dia).toUpperCase() : String(dia),
    monto: cuotaPorDiaDeCobro,
    orden: index + 1,
  }));

  return {
    ...calc,
    plazoBaseSemanas: plazoBase,
    semanasProrroga: prorroga,
    plazoTotalSemanas: plazoTotal,
    plazoSemanas: plazoTotal,
    cuotaSemanalBase,
    cuotaPorDiaDeCobro,
    visitasProgramadas,
    frecuenciaSemanal,
    diasDeCobro: diasAgenda,
    distribucionDias,
  };
};

/**
 * Totales del contrato al desembolso (capital + tasa), no el monto_total_pagar reducido por negociación.
 * DIAS_MES: cuota por visita = total ÷ visitas reales (desembolso→vencimiento).
 * SEMANAL: cuota por visita = (total ÷ plazo semanas) ÷ días de semana.
 */
export const totalesContratoDesembolso = (prestamo, diasDeCobro = null) => {
  const cap = numSeguro(prestamo?.monto_desembolsado ?? prestamo?.montoDesembolso);
  const tasa = numSeguro(prestamo?.tasa_interes_aplicada ?? prestamo?.tasaAplicada);
  const plazo = Math.max(1, numSeguro(prestamo?.plazo_semanas ?? prestamo?.plazoSemanas, 1));
  const stored = numSeguro(prestamo?.monto_total_pagar ?? prestamo?.montoTotalPagar, cap);
  const fromRate = Number((cap * (1 + tasa)).toFixed(2));
  const montoTotalPagar = fromRate > stored + 0.02 ? fromRate : stored;
  const interesTotal = Number((montoTotalPagar - cap).toFixed(2));
  const cuotaSemanalBase = Number((montoTotalPagar / plazo).toFixed(2));
  const diasRaw = diasDeCobro ?? prestamo?.dias_de_cobro ?? prestamo?.diasCobro;
  const freq = resolverFrecuenciaCobro({
    tipo_frecuencia: prestamo?.tipo_frecuencia || prestamo?.periodicidad,
    dias_de_cobro: diasRaw,
    dias_mes: prestamo?.dias_mes ?? prestamo?.diasMes,
  });

  let cuotaPorDiaDeCobro;
  let visitasProgramadas = null;
  if (freq.tipo === TIPO_DIAS_MES) {
    const r = resolverCuotaPorVisitaDiasMes(montoTotalPagar, plazo, freq.diasMes, {
      fecha_desembolso: prestamo?.fecha_desembolso ?? prestamo?.fechaDesembolso,
    });
    cuotaPorDiaDeCobro = r.cuotaPorDiaDeCobro;
    visitasProgramadas = r.visitas;
  } else {
    const n =
      freq.diasParaAgenda.length ||
      numSeguro(prestamo?.frecuencia_semana ?? prestamo?.frecuenciaSemanal, 1) ||
      1;
    cuotaPorDiaDeCobro = n > 0 ? Number((cuotaSemanalBase / n).toFixed(2)) : null;
  }

  return {
    montoTotalPagar,
    interesTotal,
    cuotaSemanalBase,
    cuotaPorDiaDeCobro,
    visitasProgramadas,
    huboNegociacion: fromRate > stored + 0.02,
    montoTotalVigente: stored,
  };
};

export const calcularCuotaConTasa = (
  montoDesembolso,
  plazoSemanas,
  diasDeCobro = ['LUNES'],
  tasaInteresAplicada
) => {
  const tasa = Number(tasaInteresAplicada);
  const interesTotal = Number((montoDesembolso * tasa).toFixed(2));
  const montoTotalPagar = Number((montoDesembolso + interesTotal).toFixed(2));
  const cuotaSemanalBase = Number((montoTotalPagar / plazoSemanas).toFixed(2));
  const frecuenciaSemanal = diasDeCobro.length || 1;
  const cuotaPorDiaDeCobro = Number((cuotaSemanalBase / frecuenciaSemanal).toFixed(2));
  return {
    montoDesembolso,
    plazoSemanas,
    tasaInteresAplicada: tasa,
    interesTotal,
    montoTotalPagar,
    cuotaSemanalBase,
    cuotaPorDiaDeCobro,
    frecuenciaSemanal,
    diasDeCobro,
  };
};

/** Atajos de tasa mensual (sobre capital por cada mes de 4 semanas) */
export const TASA_MENSUAL_PRESETS = [
  { id: 'm8', label: '8%/mes', pct: 8 },
  { id: 'm10', label: '10%/mes', pct: 10 },
  { id: 'm12', label: '12%/mes', pct: 12 },
  { id: 'm15', label: '15%/mes', pct: 15 },
];

/** @deprecated Use TASA_MENSUAL_PRESETS */
export const TASAS_PRESET = TASA_MENSUAL_PRESETS.map((t) => ({
  id: t.id,
  label: t.label,
  tasa: t.pct / 100,
}));

/** ISO YYYY-MM-DD sin lanzar RangeError si la fecha es inválida. */
const fechaAISO = (fecha) => {
  if (!(fecha instanceof Date) || Number.isNaN(fecha.getTime())) return null;
  const y = fecha.getFullYear();
  const m = String(fecha.getMonth() + 1).padStart(2, '0');
  const day = String(fecha.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

export const calcularCuotaYDistribucion = (
  montoDesembolso,
  plazoSemanas,
  diasDeCobro = ['LUNES'],
  tasaMensual = TASA_MENSUAL_DEFAULT,
  opts = {}
) => {
  const freq = resolverFrecuenciaCobro({
    tipo_frecuencia: opts.tipo_frecuencia || opts.periodicidad,
    dias_de_cobro: diasDeCobro,
    dias_mes: opts.dias_mes,
  });
  const diasAgenda = freq.diasParaAgenda;

  const tasaInteresAplicada = calcularTasaInteresVariableLineal(plazoSemanas, tasaMensual);
  const interesTotal = Number((montoDesembolso * tasaInteresAplicada).toFixed(2));
  const montoTotalPagar = Number((montoDesembolso + interesTotal).toFixed(2));
  // SEMANAL y campo interno: total ÷ plazo (sin cambio).
  const cuotaSemanalBase = Number((montoTotalPagar / plazoSemanas).toFixed(2));

  let frecuenciaSemanal = diasAgenda.length || 1;
  let cuotaPorDiaDeCobro;
  let visitasProgramadas = null;

  if (freq.tipo === TIPO_DIAS_MES) {
    const r = resolverCuotaPorVisitaDiasMes(montoTotalPagar, plazoSemanas, freq.diasMes, opts);
    cuotaPorDiaDeCobro = r.cuotaPorDiaDeCobro;
    visitasProgramadas = r.visitas;
    frecuenciaSemanal = diasAgenda.length;
  } else {
    cuotaPorDiaDeCobro = Number((cuotaSemanalBase / frecuenciaSemanal).toFixed(2));
  }

  const distribucionDias = diasAgenda.map((dia, index) => ({
    dia: String(dia).toUpperCase?.() ? String(dia).toUpperCase() : String(dia),
    monto: cuotaPorDiaDeCobro,
    orden: index + 1,
  }));

  return {
    montoDesembolso,
    plazoSemanas,
    tasaMensual,
    mesesFinancieros: calcularMesesFinancieros(plazoSemanas),
    tasaInteresAplicada,
    interesTotal,
    montoTotalPagar,
    cuotaSemanalBase,
    cuotaPorDiaDeCobro,
    visitasProgramadas,
    frecuenciaSemanal,
    diasDeCobro: diasAgenda,
    tipo_frecuencia: freq.tipo,
    periodicidad: freq.periodicidad,
    dias_mes: freq.diasMes,
    distribucionDias,
    agendaDeCobro: distribucionDias,
  };
};

const diaSemanaIndice = (nombreDia) => {
  const key = nombreDia.toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  return DIAS_SEMANA[key] ?? DIAS_SEMANA.LUNES;
};

const generarAgendaSemanal = (inicioStr, inicio, plazo, dias, cuotaPorDia) => {
  const agenda = [];
  const diasNorm = Array.isArray(dias) && dias.length ? dias : ['LUNES'];
  const objetivo = Math.max(1, plazo) * diasNorm.length;
  // Si el día de desembolso coincide con cobro, se omite y se prolonga 1 semana.
  const maxSemanas = plazo + diasNorm.length + 2;
  const seen = new Set();
  for (let semana = 0; agenda.length < objetivo && semana < maxSemanas; semana += 1) {
    for (const nombreDia of diasNorm) {
      if (agenda.length >= objetivo) break;
      const targetDay = diaSemanaIndice(nombreDia);
      const fecha = new Date(inicio.getTime());
      fecha.setDate(inicio.getDate() + semana * 7);
      const delta = (targetDay - fecha.getDay() + 7) % 7;
      fecha.setDate(fecha.getDate() + delta);

      const fechaISO = fechaAISO(fecha);
      if (!fechaISO || fechaISO === inicioStr || seen.has(fechaISO)) continue;
      seen.add(fechaISO);

      agenda.push({
        fecha_programada: fechaISO,
        monto_programado: cuotaPorDia,
        estado: 'Programada',
        dia: String(nombreDia).toUpperCase(),
      });
    }
  }
  return agenda;
};

/** Agenda por días del mes hasta desembolso + plazo×7. Domingo → lunes. */
const generarAgendaDiasMes = (inicioStr, inicio, plazo, diasMes, cuotaPorDia) => {
  const agenda = [];
  const venc = new Date(inicio.getTime());
  venc.setDate(venc.getDate() + plazo * 7);
  const vencISO = fechaAISO(venc);
  if (!vencISO) return agenda;

  const dias = (Array.isArray(diasMes) ? diasMes : []).map(Number).filter((n) => n >= 1 && n <= 31);
  if (!dias.length) return agenda;

  // Recorrer meses desde el mes del desembolso hasta el del vencimiento (+1 margen)
  let y = inicio.getFullYear();
  let m = inicio.getMonth();
  const endY = venc.getFullYear();
  const endM = venc.getMonth();
  const maxIter = (endY - y) * 12 + (endM - m) + 3;

  for (let i = 0; i < maxIter; i += 1) {
    for (const diaMes of dias) {
      const fecha = fechaDiaDelMes(y, m, diaMes);
      const fechaISO = fechaAISO(fecha);
      if (!fechaISO) continue;
      if (fechaISO <= inicioStr) continue;
      if (fechaISO > vencISO) continue;
      agenda.push({
        fecha_programada: fechaISO,
        monto_programado: cuotaPorDia,
        estado: 'Programada',
        dia: String(diaMes),
      });
    }
    m += 1;
    if (m > 11) {
      m = 0;
      y += 1;
    }
    if (y > endY || (y === endY && m > endM + 1)) break;
  }

  // Deduplicar por fecha
  const seen = new Set();
  return agenda
    .filter((a) => {
      if (seen.has(a.fecha_programada)) return false;
      seen.add(a.fecha_programada);
      return true;
    })
    .sort((a, b) => a.fecha_programada.localeCompare(b.fecha_programada));
};

/**
 * @param {string} fechaInicioISO
 * @param {number} plazoSemanas
 * @param {string[]|number[]} diasDeCobro weekdays o días del mes
 * @param {number} cuotaPorDia
 * @param {{ tipo_frecuencia?: string, dias_mes?: number[] }} [opts]
 */
export const generarAgendaDeCobro = (
  fechaInicioISO,
  plazoSemanas,
  diasDeCobro = ['LUNES'],
  cuotaPorDia = 0,
  opts = {}
) => {
  const inicioStr = String(fechaInicioISO || '').match(/^(\d{4}-\d{2}-\d{2})/)?.[1];
  if (!inicioStr) return [];

  const inicio = new Date(`${inicioStr}T12:00:00`);
  if (Number.isNaN(inicio.getTime())) return [];

  const plazo = Math.min(Math.max(1, Number(plazoSemanas) || 1), 520);
  const freq = resolverFrecuenciaCobro({
    tipo_frecuencia: opts.tipo_frecuencia || opts.periodicidad,
    dias_de_cobro: diasDeCobro,
    dias_mes: opts.dias_mes,
  });

  if (freq.tipo === TIPO_DIAS_MES || esListaDiasMes(freq.diasParaAgenda)) {
    return generarAgendaDiasMes(inicioStr, inicio, plazo, freq.diasMes, cuotaPorDia);
  }

  const dias = freq.diasSemana.length ? freq.diasSemana : ['LUNES'];
  return generarAgendaSemanal(inicioStr, inicio, plazo, dias, cuotaPorDia).sort((a, b) =>
    a.fecha_programada.localeCompare(b.fecha_programada)
  );
};

export const calcularProrrogaCongelada = (
  prestamoOrSaldo,
  semanasRestantesOriginalesOrExtra,
  semanasExtraOrDias,
  diasDeCobroLegacy = ['LUNES']
) => {
  if (prestamoOrSaldo && typeof prestamoOrSaldo === 'object' && prestamoOrSaldo.id != null) {
    return previewProrroga(prestamoOrSaldo, semanasRestantesOriginalesOrExtra);
  }
  const saldoPendiente = Number(prestamoOrSaldo) || 0;
  const semanasRestantesOriginales = Number(semanasRestantesOriginalesOrExtra) || 1;
  const semanasExtra = Number(semanasExtraOrDias) || 0;
  const dias = Array.isArray(diasDeCobroLegacy) ? diasDeCobroLegacy : ['LUNES'];
  const plazoRestante = semanasRestantesOriginales + semanasExtra;
  const nuevaCuotaSemanal = Number((saldoPendiente / plazoRestante).toFixed(2));
  const frecuencia = dias.length || 1;
  const cuotaPorDia = Number((nuevaCuotaSemanal / frecuencia).toFixed(2));

  return {
    saldoPendiente,
    semanasRestantesOriginales,
    semanasExtra,
    plazoRestante,
    nuevaCuotaSemanal,
    cuotaPorDiaDeCobro: cuotaPorDia,
    mensaje: 'Interes congelado. El saldo se redistribuye sin interes adicional.',
    distribucion: dias.map((dia) => ({ dia, monto: cuotaPorDia })),
  };
};

/** Compara recibo vs saldo: entrega en mano, aporte de la clienta, o cero. */
export const liquidacionRenovacion = (saldoPendienteAnterior, montoRecibo) => {
  const saldo = Number(Number(saldoPendienteAnterior || 0).toFixed(2));
  const recibo = Number(Number(montoRecibo || 0).toFixed(2));
  const efectivo = Number((recibo - saldo).toFixed(2));
  if (efectivo > 0.009) {
    return {
      caso: 'entrega',
      saldo,
      recibo,
      efectivo,
      aporteCliente: 0,
      lineaEfectivo: `Se le entrega: C$ ${efectivo.toFixed(2)}`,
      mensajeConfirmacion:
        `Saldo actual: C$ ${saldo.toFixed(2)}\n` +
        `Se renueva con: C$ ${recibo.toFixed(2)}\n` +
        `Se le entrega: C$ ${efectivo.toFixed(2)}`,
      mensajeExito: `Se le entregó C$ ${efectivo.toFixed(2)} en efectivo.`,
    };
  }
  if (efectivo < -0.009) {
    const aporte = Number((-efectivo).toFixed(2));
    return {
      caso: 'aporte',
      saldo,
      recibo,
      efectivo,
      aporteCliente: aporte,
      lineaEfectivo: `Ella paga: C$ ${aporte.toFixed(2)}`,
      mensajeConfirmacion:
        `Saldo actual: C$ ${saldo.toFixed(2)}\n` +
        `Se renueva con: C$ ${recibo.toFixed(2)}\n` +
        `Ella paga: C$ ${aporte.toFixed(2)}`,
      mensajeExito: `Ella pagó C$ ${aporte.toFixed(2)} para completar la liquidación.`,
    };
  }
  return {
    caso: 'cero',
    saldo,
    recibo,
    efectivo: 0,
    aporteCliente: 0,
    lineaEfectivo: 'No hay entrega ni aporte (recibo = saldo)',
    mensajeConfirmacion:
      `Saldo actual: C$ ${saldo.toFixed(2)}\n` +
      `Se renueva con: C$ ${recibo.toFixed(2)}\n` +
      'No hay entrega ni aporte.',
    mensajeExito: 'No hubo entrega ni aporte: el recibo cubre el saldo.',
  };
};

/**
 * Renovación (descuento del saldo en el desembolso):
 * - Recibo / monto de renovación = lo que se pide (ej. C$ 10,000)
 * - Interés y total a pagar se calculan sobre ese monto (no sobre saldo+efectivo)
 * - Efectivo = monto renovación − saldo anterior (puede ser negativo si ella aporta)
 * - El saldo anterior se registra como pago (cumplimiento del cobrador) y cierra el crédito viejo
 */
export const procesarRenovacion = (
  saldoPendienteAnterior,
  nuevoMontoSolicitado,
  plazoBaseSemanas,
  tasaMensual = TASA_MENSUAL_DEFAULT,
  diasDeCobro = ['LUNES'],
  semanasProrroga = 0,
  opts = {}
) => {
  const saldoAnt = Number(parseFloat(String(saldoPendienteAnterior ?? 0))) || 0;
  const nuevoMonto = Number(parseFloat(String(nuevoMontoSolicitado ?? 0))) || 0;
  const plazoBase = Number(parseInt(String(plazoBaseSemanas), 10)) || 0;
  const prorroga = Math.max(0, Number(parseInt(String(semanasProrroga), 10)) || 0);
  if (!plazoBase) {
    throw new Error('Plazo base de renovación inválido.');
  }
  if (nuevoMonto <= 0) {
    throw new Error('Ingrese el monto de renovación del recibo (mayor a cero).');
  }

  // Base del recibo = monto de renovación (NO se suma el saldo al capital)
  const nuevaBaseNominal = Number(nuevoMonto.toFixed(2));
  const liq = liquidacionRenovacion(saldoAnt, nuevaBaseNominal);
  const tasaMensualNum =
    typeof tasaMensual === 'number' ? tasaMensual : parseTasaMensualInput(tasaMensual);
  const calc = calcularCreditoConProrroga(
    nuevaBaseNominal,
    plazoBase,
    prorroga,
    diasDeCobro,
    tasaMensualNum,
    opts
  );
  const plazoTotal = calc.plazoTotalSemanas;

  return {
    ...calc,
    saldoPendienteAnterior: saldoAnt,
    pagoSaldoAnterior: saldoAnt,
    nuevoMontoSolicitado: nuevoMonto,
    montoRecibo: nuevaBaseNominal,
    nuevoPlazoSemanas: plazoTotal,
    plazoBaseSemanas: plazoBase,
    semanasProrroga: prorroga,
    plazoTotalSemanas: plazoTotal,
    nuevaBaseNominal,
    montoDesembolsado: nuevaBaseNominal,
    tasaAplicada: calc.tasaInteresAplicada,
    tasaInteresAplicada: calc.tasaInteresAplicada,
    nuevoMontoTotalAPagar: calc.montoTotalPagar,
    nuevaCuotaSemanal: calc.cuotaSemanalBase,
    tasaMensualPct: Number((calc.tasaMensual * 100).toFixed(2)),
    tasaGlobalPct: Number((calc.tasaInteresAplicada * 100).toFixed(2)),
    efectivoAEntregarAlCliente: liq.efectivo,
    liquidacion: liq,
    mensaje:
      liq.caso === 'aporte'
        ? 'El recibo es menor al saldo. Ella aporta la diferencia en efectivo para liquidar. El crédito viejo queda pagado.'
        : 'El recibo es por el monto de renovación. Del efectivo se descuenta el saldo anterior (queda como cobro del cobrador). Solo se entrega la diferencia en mano.',
  };
};

export const ejemploCasoRenovacion = () => {
  const inicial = calcularCuotaYDistribucion(10000, 12, [
    'LUNES', 'MARTES', 'MIERCOLES', 'JUEVES', 'VIERNES',
  ]);
  const saldoPagado = Number((inicial.cuotaSemanalBase * 8).toFixed(2));
  const saldoPendiente = Number((inicial.montoTotalPagar - saldoPagado).toFixed(2));
  const renovacion = procesarRenovacion(saldoPendiente, 5000, 16);

  return { inicial, saldoPagado, saldoPendiente, renovacion };
};

/** Semanas transcurridas desde desembolso (mín 1, máx plazo). */
export const semanasTranscurridas = (fechaDesembolsoISO, plazoSemanas, refDate = new Date()) => {
  const dia = toFechaISO(fechaDesembolsoISO);
  const inicio = new Date(`${dia}T12:00:00`);
  if (Number.isNaN(inicio.getTime())) return 1;
  const plazo = Math.max(1, numSeguro(plazoSemanas, 1));
  const diffMs = refDate - inicio;
  const dias = Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)));
  const sem = Math.max(1, Math.ceil(dias / 7));
  return Math.min(plazo, sem);
};

/**
 * Pagado acumulado fiable para liquidar offline.
 * Si faltan pagos históricos en el celular, la suma local queda baja y la
 * liquidación se infla; el saldo del préstamo corrige ese hueco.
 */
export const pagadoAcumuladoParaLiquidacion = (prestamo, sumPagos = null) => {
  const total = numSeguro(prestamo?.monto_total_pagar, numSeguro(prestamo?.monto_desembolsado));
  const saldo = numSeguro(prestamo?.saldo_pendiente);
  const porSaldo = Math.max(0, Number((total - saldo).toFixed(2)));
  if (sumPagos == null || !Number.isFinite(Number(sumPagos))) return porSaldo;
  const porSuma = Math.max(0, Number(Number(sumPagos).toFixed(2)));
  return Math.max(porSuma, porSaldo);
};

/**
 * Liquidación de deuda.
 * - Antes del vencimiento: interés solo por semanas transcurridas (anticipada).
 * - Vencido: saldo con interés completo del contrato (sin mora automática).
 * @param {{ pagadoAcumulado?: number }} opts
 */
export const calcularLiquidacionAnticipada = (prestamo, refDate = new Date(), opts = {}) => {
  const capital = numSeguro(prestamo.monto_desembolsado);
  const plazo = Math.max(1, numSeguro(prestamo.plazo_semanas, 1));
  const tasaGlobal = numSeguro(prestamo.tasa_interes_aplicada);
  const saldo = numSeguro(prestamo.saldo_pendiente);
  const totalOriginal = numSeguro(prestamo.monto_total_pagar, capital);
  const pagadoAcumulado = pagadoAcumuladoParaLiquidacion(
    prestamo,
    opts.pagadoAcumulado != null ? opts.pagadoAcumulado : null
  );
  const saldoContrato = Math.max(0, Number((totalOriginal - pagadoAcumulado).toFixed(2)));
  const tasaMensual = tasaGlobal / (plazo / SEMANAS_POR_MES);
  const interesOriginal = Number((capital * tasaGlobal).toFixed(2));
  const vencimiento = fechaVencimientoCredito(
    prestamo.fecha_desembolso,
    plazo,
    parseDiasCobro(prestamo.dias_de_cobro),
    {
      tipo_frecuencia: prestamo.tipo_frecuencia || prestamo.periodicidad,
      periodicidad: prestamo.periodicidad,
    }
  );
  const vencido = prestamoEstaVencido(prestamo, refDate);

  if (vencido) {
    let montoLiquidacion = saldoContrato;
    if (!Number.isFinite(montoLiquidacion) || montoLiquidacion <= 0) {
      montoLiquidacion = Math.max(0, saldo);
    }
    return {
      capital,
      plazoSemanas: plazo,
      semanasUsadas: plazo,
      tasaMensual,
      tasaAjustada: tasaGlobal,
      interesAjustado: interesOriginal,
      totalAjustado: totalOriginal,
      pagadoAcumulado,
      saldoActual: saldo,
      saldoContrato,
      montoLiquidacion,
      descuentoInteres: 0,
      esAnticipado: false,
      vencido: true,
      fechaVencimiento: vencimiento,
      mensaje: `Crédito vencido (última visita ${vencimiento || '—'}): se cobra saldo con interés completo del contrato. Puede negociar prórroga o perdón con el administrador.`,
    };
  }

  const semUsadas = semanasTranscurridas(prestamo.fecha_desembolso, plazo, refDate);
  const tasaAjustada = Number((tasaMensual * (semUsadas / SEMANAS_POR_MES)).toFixed(4));
  const interesAjustado = Number((capital * tasaAjustada).toFixed(2));
  const totalAjustado = Number((capital + interesAjustado).toFixed(2));
  let montoLiquidacion = Math.max(0, Number((totalAjustado - pagadoAcumulado).toFixed(2)));
  if (!Number.isFinite(montoLiquidacion) || montoLiquidacion <= 0) {
    montoLiquidacion = Math.max(0, saldoContrato, saldo);
  }
  const descuentoInteres = Math.max(0, Number((saldoContrato - montoLiquidacion).toFixed(2)));

  return {
    capital,
    plazoSemanas: plazo,
    semanasUsadas: semUsadas,
    tasaMensual,
    tasaAjustada,
    interesAjustado,
    totalAjustado,
    pagadoAcumulado,
    saldoActual: saldo,
    saldoContrato,
    montoLiquidacion,
    descuentoInteres,
    esAnticipado: true,
    vencido: false,
    fechaVencimiento: vencimiento,
    mensaje:
      descuentoInteres > 0
        ? `Liquidación anticipada: interés por ${semUsadas} semana(s). Ahorro: C$ ${descuentoInteres.toFixed(2)}`
        : `Liquidación anticipada: interés por ${semUsadas} semana(s).`,
  };
};

export const montoNCuotasVisita = (cuotaPorDia, numCuotas) =>
  Number((Number(cuotaPorDia) * Math.max(1, numCuotas)).toFixed(2));

/** Nunca cobrar más que el saldo pendiente (p. ej. tras prórroga con visitas extra). */
export const capMontoAlSaldo = (monto, saldoPendiente) => {
  const m = Number(monto) || 0;
  const s = Math.max(0, Number(saldoPendiente) || 0);
  if (m <= 0 || s <= 0) return 0;
  return Number(Math.min(m, s).toFixed(2));
};
