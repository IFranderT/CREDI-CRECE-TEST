import { hoyISO, toFechaISO, ZONA_NICARAGUA } from './zonaHoraria';
import { resolverCuotaPorVisitaDiasMes } from './diasMesCuota';

const MAPA = {
  0: 'DOMINGO',
  1: 'LUNES',
  2: 'MARTES',
  3: 'MIERCOLES',
  4: 'JUEVES',
  5: 'VIERNES',
  6: 'SABADO',
};

export const normalizarDia = (d) =>
  String(d || '')
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

/** YYYY-MM-DD calendario Nicaragua. */
export const hoyCalendarioISO = () => hoyISO();

const MAPA_WD_EN = {
  Sun: 'DOMINGO',
  Mon: 'LUNES',
  Tue: 'MARTES',
  Wed: 'MIERCOLES',
  Thu: 'JUEVES',
  Fri: 'VIERNES',
  Sat: 'SABADO',
};

export const diaCobroHoy = () => {
  const hoy = hoyISO();
  const [y, m, d] = hoy.split('-').map(Number);
  const ref = new Date(Date.UTC(y, m - 1, d, 18, 0, 0, 0));
  const wd = new Intl.DateTimeFormat('en-US', { timeZone: ZONA_NICARAGUA, weekday: 'short' }).format(ref);
  return MAPA_WD_EN[wd] || MAPA[ref.getUTCDay()];
};

export const normalizarFechaISO = (valor) => toFechaISO(valor);

/** True si la fecha de referencia es el mismo día del desembolso. */
export const esDiaDesembolso = (fechaDesembolso, fechaRefISO = hoyCalendarioISO()) => {
  const des = normalizarFechaISO(fechaDesembolso);
  const ref = normalizarFechaISO(fechaRefISO);
  return !!des && !!ref && des === ref;
};

export const esCuotaDiaDesembolso = (cuota, prestamo) => {
  const des = normalizarFechaISO(prestamo?.fecha_desembolso);
  if (!des) return false;
  return normalizarFechaISO(cuota?.fecha_programada) === des;
};

export const diaCobroDeFecha = (fechaISO) => {
  const ref = normalizarFechaISO(fechaISO) || hoyISO();
  const [y, m, d] = ref.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 18, 0, 0, 0));
  const wd = new Intl.DateTimeFormat('en-US', { timeZone: ZONA_NICARAGUA, weekday: 'short' }).format(dt);
  return MAPA_WD_EN[wd] || MAPA[dt.getUTCDay()];
};

export const incluyeDiaHoy = (diasJson, fechaRefISO = hoyCalendarioISO(), periodicidad = null) => {
  try {
    const raw = typeof diasJson === 'string' ? JSON.parse(diasJson) : diasJson;
    const dias = Array.isArray(raw) ? raw : [];
    if (!dias.length) return true;

    const nums = dias.map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 31);
    const esMes =
      String(periodicidad || '').toUpperCase() === 'DIAS_MES' ||
      (nums.length === dias.length && nums.length > 0);
    if (esMes) {
      const ref = normalizarFechaISO(fechaRefISO) || hoyCalendarioISO();
      const dayNum = Number(String(ref).slice(8, 10));
      return nums.includes(dayNum);
    }

    const diaRef = normalizarDia(diaCobroDeFecha(fechaRefISO || hoyCalendarioISO()));
    return dias.some((d) => normalizarDia(d) === diaRef);
  } catch {
    return true;
  }
};

/**
 * ¿Sugerir cobro en ruta hoy? Día de cobro configurado y NO ser día de desembolso.
 * (Cobra cualquier día; esto solo marca "toca hoy".)
 */
export const debeSugerirCobroHoy = (prestamo, fechaRefISO = hoyCalendarioISO()) => {
  if (!prestamo) return false;
  if (
    prestamo.dias_de_cobro &&
    !incluyeDiaHoy(prestamo.dias_de_cobro, fechaRefISO, prestamo.periodicidad)
  ) {
    return false;
  }
  if (esDiaDesembolso(prestamo.fecha_desembolso, fechaRefISO)) return false;
  return true;
};

/** Compat: misma regla que debeSugerirCobroHoy (sin feriados/anticipos de cuota). */
export const debeIncluirEnAgendaHoy = (prestamo, opts = {}) => {
  if (!prestamo) return false;
  const ref = normalizarFechaISO(opts.fechaRefISO) || hoyCalendarioISO();
  return debeSugerirCobroHoy(prestamo, ref);
};

export const tieneCuotaProgramadaEnFecha = (cuotas, prestamoId, fechaISO, prestamo = null) => {
  const ref = normalizarFechaISO(fechaISO);
  if (!ref || !prestamoId) return false;
  return (cuotas || []).some((c) => {
    if (c.prestamo_id !== prestamoId) return false;
    if (c.estado && !['Programada', 'Parcial'].includes(c.estado)) return false;
    if (normalizarFechaISO(c.fecha_programada) !== ref) return false;
    if (prestamo && esCuotaDiaDesembolso(c, prestamo)) return false;
    return true;
  });
};

/** Opts para DIAS_MES con visitas reales (sin cambiar SEMANAL). */
export const optsMontoVisitaDesdePrestamo = (p) => ({
  periodicidad: p?.periodicidad,
  tipo_frecuencia: p?.tipo_frecuencia || p?.periodicidad,
  monto_total_pagar: p?.monto_total_pagar,
  plazo_semanas: p?.plazo_semanas,
  fecha_desembolso: p?.fecha_desembolso,
});

export const montoVisitaHoy = (cuotaSemanal, diasJson, opts = {}) => {
  try {
    const raw = typeof diasJson === 'string' ? JSON.parse(diasJson) : diasJson;
    const dias = Array.isArray(raw) ? raw : [];
    const nums = dias.map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 31);
    const esMes =
      String(opts.periodicidad || opts.tipo_frecuencia || '').toUpperCase() === 'DIAS_MES' ||
      (nums.length === dias.length && nums.length > 0);
    if (esMes) {
      const total = Number(opts.monto_total_pagar ?? opts.montoTotalPagar);
      const plazo = Number(opts.plazo_semanas ?? opts.plazoSemanas);
      const fecha = opts.fecha_desembolso ?? opts.fechaDesembolso;
      if (total > 0 && plazo > 0 && fecha) {
        const r = resolverCuotaPorVisitaDiasMes(total, plazo, nums, { fecha_desembolso: fecha });
        if (r.visitas > 0) return r.cuotaPorDiaDeCobro;
      }
      // Compat créditos viejos sin fecha/total: (total/plazo)×4/n
      const n = nums.length || 1;
      return Number(((Number(cuotaSemanal || 0) * 4) / n).toFixed(2));
    }
    const n = dias.length ? dias.length : 1;
    return Number((Number(cuotaSemanal || 0) / n).toFixed(2));
  } catch {
    return Number(cuotaSemanal || 0);
  }
};
