import { ZONA_NICARAGUA, hoyISO, addDaysISO, fechaEnZona } from './zonaHoraria';

export { hoyISO, addDaysISO };

export function fmtFechaLarga(iso) {
  const d = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  const s = d.toLocaleDateString('es-NI', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: ZONA_NICARAGUA,
  });
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function fmtDiaChip(iso) {
  const d = new Date(`${iso}T12:00:00`);
  return {
    sem: d.toLocaleDateString('es-NI', { weekday: 'short', timeZone: ZONA_NICARAGUA }).replace('.', ''),
    num: Number(
      d.toLocaleDateString('es-NI', { day: 'numeric', timeZone: ZONA_NICARAGUA })
    ),
  };
}

export function fmtHora(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).split('T')[0] || iso;
  return d.toLocaleString('es-NI', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: ZONA_NICARAGUA,
  });
}

/** Solo hora (ej. 3:45 p. m.) en zona Nicaragua. */
export function fmtHoraSolo(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('es-NI', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: ZONA_NICARAGUA,
  });
}

/** Texto legible para minutos entre visitas. */
export function fmtMinutosEntre(min) {
  if (min == null || !Number.isFinite(Number(min))) return null;
  const m = Number(min);
  if (m < 1) return 'menos de 1 min';
  if (m < 60) return `${Math.round(m)} min`;
  const h = Math.floor(m / 60);
  const r = Math.round(m % 60);
  return r ? `${h} h ${r} min` : `${h} h`;
}

export { fechaEnZona, ZONA_NICARAGUA };
