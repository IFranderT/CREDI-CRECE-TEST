import { toFechaISO, ZONA_NICARAGUA } from './zonaHoraria';

const optsFecha = {
  timeZone: ZONA_NICARAGUA,
  day: '2-digit',
  month: 'short',
  year: 'numeric',
};

const optsFechaHora = {
  ...optsFecha,
  hour: '2-digit',
  minute: '2-digit',
};

/** Formatea fechas de reportes en calendario Nicaragua (UTC−6). */
export function formatoFechaReporte(valor, { conHora = false } = {}) {
  if (valor == null || valor === '') return '';
  const raw = String(valor).trim();
  const tieneHora = raw.includes('T') || /\d{2}:\d{2}/.test(raw);
  const d = new Date(tieneHora ? raw : `${toFechaISO(raw)}T12:00:00`);
  if (Number.isNaN(d.getTime())) return raw.slice(0, 10);
  return d.toLocaleString('es-NI', conHora || tieneHora ? optsFechaHora : optsFecha);
}

export function formatoPeriodoReporte(periodo) {
  if (!periodo?.desde || !periodo?.hasta) return 'No especificado';
  if (periodo.desde <= '2020-01-01' && periodo.hasta >= '2099-01-01') return 'Todo el historial';
  if (periodo.desde === periodo.hasta) {
    return `Corte al ${formatoFechaReporte(periodo.desde)}`;
  }
  return `${formatoFechaReporte(periodo.desde)} al ${formatoFechaReporte(periodo.hasta)}`;
}
