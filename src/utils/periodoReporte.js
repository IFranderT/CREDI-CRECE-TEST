import { hoyISO, toFechaISO } from './zonaHoraria';

const MESES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
];

export const PERIODO_HISTORICO = { desde: '2020-01-01', hasta: '2099-12-31' };

export function validarFechaISO(fecha) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(fecha || ''))) return false;
  const d = new Date(`${fecha}T12:00:00`);
  return !Number.isNaN(d.getTime());
}

export function periodoHoy() {
  const h = hoyISO();
  return { desde: h, hasta: h };
}

export function periodoMesActual() {
  const h = hoyISO();
  const [y, m] = h.split('-').map(Number);
  return periodoMes(y, m);
}

export function periodoMes(anio, mes) {
  const y = Number(anio);
  const m = Number(mes);
  if (!Number.isFinite(y) || !Number.isFinite(m) || m < 1 || m > 12) {
    return periodoMesActual();
  }
  const ultimo = new Date(y, m, 0).getDate();
  return {
    desde: `${y}-${String(m).padStart(2, '0')}-01`,
    hasta: `${y}-${String(m).padStart(2, '0')}-${String(ultimo).padStart(2, '0')}`,
  };
}

export function validarPeriodo({ desde, hasta }) {
  if (!validarFechaISO(desde) || !validarFechaISO(hasta)) {
    return 'Use fechas válidas en formato AAAA-MM-DD.';
  }
  if (desde > hasta) return 'La fecha inicial no puede ser posterior a la final.';
  return null;
}

export function formatearFechaLegible(fecha) {
  if (!validarFechaISO(fecha)) return fecha || '';
  const d = new Date(`${toFechaISO(fecha)}T12:00:00`);
  return d.toLocaleDateString('es-NI', {
    timeZone: 'America/Managua',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatearPeriodoLegible({ desde, hasta }) {
  if (!desde || !hasta) return '';
  if (desde === hasta) return formatearFechaLegible(desde);
  return `${formatearFechaLegible(desde)} al ${formatearFechaLegible(hasta)}`;
}

export function resolverPeriodoDesdeModal(modo, { anio, mes, desde, hasta }) {
  if (modo === 'hoy') return periodoHoy();
  if (modo === 'mes-actual') return periodoMesActual();
  if (modo === 'mes') return periodoMes(anio, mes);
  return { desde: desde?.trim(), hasta: hasta?.trim() };
}

export function anioMesActual() {
  const h = hoyISO();
  const [y, m] = h.split('-').map(Number);
  return { anio: y, mes: m };
}

export { MESES };
