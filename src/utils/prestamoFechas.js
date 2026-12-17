import { generarAgendaDeCobro } from './finanzas';
import { parseDiasCobro, resolverFrecuenciaCobro } from './frecuenciaCobro';
import { hoyISO, fechaEnZona, toFechaISO } from './zonaHoraria';

export { hoyISO };

/** Fecha calendario Nicaragua YYYY-MM-DD. */
export const fechaCalendarioLocal = (d) => fechaEnZona(d instanceof Date ? d : new Date(d));

const toISO = (d) => fechaCalendarioLocal(d) || hoyISO();

/** Convierte Date, ISO o YYYY-MM-DD a fecha calendario válida. */
export const normalizarFechaISO = (valor, fallback = null) => {
  if (valor == null || valor === '') {
    return toFechaISO(typeof fallback === 'function' ? fallback() : fallback);
  }
  return toFechaISO(valor);
};

const parseDias = (diasDeCobro, opts = {}) => {
  const freq = resolverFrecuenciaCobro({
    tipo_frecuencia: opts.tipo_frecuencia || opts.periodicidad,
    dias_de_cobro: diasDeCobro,
    dias_mes: opts.dias_mes,
  });
  return freq.diasParaAgenda.length ? freq.diasParaAgenda : parseDiasCobro(diasDeCobro);
};

/** Domingo de la semana calendario que contiene la fecha (último día de la semana). */
export const finSemanaCalendario = (fechaRefISO) => {
  const ref = normalizarFechaISO(fechaRefISO);
  const d = new Date(`${ref}T12:00:00`);
  if (Number.isNaN(d.getTime())) return ref;
  const domingo = new Date(d);
  const delta = (7 - d.getDay()) % 7;
  domingo.setDate(d.getDate() + delta);
  return toISO(domingo);
};

/** Último día de cobro programado en la semana actual según días del préstamo. */
export const ultimoDiaCobroSemanaActual = (diasDeCobro, fechaRefISO = null, opts = {}) => {
  const ref = normalizarFechaISO(fechaRefISO);
  const dias = parseDias(diasDeCobro, opts).map((x) => String(x).toUpperCase());
  try {
    const inicioSemana = new Date(`${ref.slice(0, 10)}T12:00:00`);
    if (Number.isNaN(inicioSemana.getTime())) return ref;
    inicioSemana.setDate(inicioSemana.getDate() - inicioSemana.getDay());
    const finSemana = finSemanaCalendario(ref);
    const agendaMini = generarAgendaDeCobro(toISO(inicioSemana), 1, dias, 0);
    const enSemana = agendaMini
      .map((a) => a.fecha_programada)
      .filter((f) => f >= toISO(inicioSemana) && f <= finSemana);
    if (!enSemana.length) return finSemana;
    return enSemana.sort().pop();
  } catch {
    return ref;
  }
};

/**
 * Último día de cobro programado del plazo (vencimiento del crédito).
 * Coincide con la última visita de generarAgendaDeCobro.
 */
export const fechaVencimientoCredito = (fechaDesembolso, plazoSemanas, diasDeCobro, opts = {}) => {
  const inicio = normalizarFechaISO(fechaDesembolso, null);
  if (!inicio) return null;
  const plazo = Math.min(Math.max(1, Number(plazoSemanas) || 1), 520);
  const dias = parseDias(diasDeCobro, opts);
  try {
    const agenda = generarAgendaDeCobro(inicio, plazo, dias, 0);
    if (!agenda.length) return inicio;
    return agenda[agenda.length - 1].fecha_programada;
  } catch {
    return inicio;
  }
};

/** true si la fecha de referencia es el último día de cobro o posterior (ya no es liquidación anticipada). */
export const prestamoEstaVencido = (prestamo, refDate = new Date()) => {
  const vencimiento = fechaVencimientoCredito(
    prestamo?.fecha_desembolso ?? prestamo?.fechaDesembolso,
    prestamo?.plazo_semanas ?? prestamo?.plazoSemanas,
    prestamo?.dias_de_cobro ?? prestamo?.diasDeCobro,
    {
      tipo_frecuencia: prestamo?.tipo_frecuencia ?? prestamo?.periodicidad,
      dias_mes: prestamo?.dias_mes,
    }
  );
  if (!vencimiento) return false;
  return toFechaISO(refDate) >= vencimiento;
};

export const calcularFechasPrestamo = ({
  fecha_desembolso,
  plazo_semanas,
  dias_de_cobro,
  fechaReferencia,
  tipo_frecuencia,
  dias_mes,
}) => {
  const ref = normalizarFechaISO(fechaReferencia);
  const desembolso = normalizarFechaISO(fecha_desembolso, ref);
  const plazo = Number(plazo_semanas) || 1;
  const opts = { tipo_frecuencia, dias_mes };
  try {
    return {
      fechaVencimiento: fechaVencimientoCredito(desembolso, plazo, dias_de_cobro, opts),
      finSemana: finSemanaCalendario(ref),
      ultimoDiaCobroSemana: ultimoDiaCobroSemanaActual(dias_de_cobro, ref, opts),
    };
  } catch {
    return {
      fechaVencimiento: desembolso,
      finSemana: finSemanaCalendario(ref),
      ultimoDiaCobroSemana: ref,
    };
  }
};

export const formatearFechaNI = (iso) => {
  if (!iso) return '—';
  const f = normalizarFechaISO(iso, null);
  if (!f) return '—';
  const d = new Date(`${f}T12:00:00`);
  if (Number.isNaN(d.getTime())) return '—';
  try {
    return d.toLocaleDateString('es-NI', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return f;
  }
};
