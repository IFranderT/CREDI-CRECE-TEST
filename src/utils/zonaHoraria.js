/** Nicaragua (UTC−6, sin horario de verano). */
export const ZONA_NICARAGUA = 'America/Managua';

const fmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: ZONA_NICARAGUA,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** YYYY-MM-DD manual (UTC−6) si Intl falla. */
function fechaNicaraguaManual(date = new Date()) {
  const ms = date.getTime() - 6 * 60 * 60 * 1000;
  const n = new Date(ms);
  const y = n.getUTCFullYear();
  const m = String(n.getUTCMonth() + 1).padStart(2, '0');
  const d = String(n.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Fecha calendario YYYY-MM-DD en Nicaragua. */
export function fechaEnZona(date = new Date(), tz = ZONA_NICARAGUA) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    return fechaNicaraguaManual(new Date());
  }
  try {
    if (tz === ZONA_NICARAGUA) {
      const s = fmt.format(date);
      if (typeof s === 'string' && /^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
    } else {
      const s = new Intl.DateTimeFormat('en-CA', {
        timeZone: tz,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(date);
      if (typeof s === 'string' && /^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
    }
  } catch {
    /* fallback manual */
  }
  return fechaNicaraguaManual(date);
}

export function hoyISO() {
  return fechaEnZona(new Date());
}

/**
 * Fecha-hora actual en Nicaragua como 'YYYY-MM-DD HH:mm:ss' (SQLite/MySQL DATETIME).
 * Evita que después de las 18:00 Nic (UTC al día siguiente) el cobro caiga en "mañana".
 */
export function ahoraSqlNicaragua(date = new Date()) {
  const d = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: ZONA_NICARAGUA,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(d);
    const get = (t) => parts.find((p) => p.type === t)?.value;
    return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}:${get('second')}`;
  } catch {
    const ms = d.getTime() - 6 * 60 * 60 * 1000;
    return new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
  }
}

/** MySQL/SQLite DATE → Date a medianoche UTC; no aplicar TZ o se corre un día. */
function esFechaSoloMedianocheUtc(date) {
  return (
    date instanceof Date &&
    !Number.isNaN(date.getTime()) &&
    date.getUTCHours() === 0 &&
    date.getUTCMinutes() === 0 &&
    date.getUTCSeconds() === 0 &&
    date.getUTCMilliseconds() === 0
  );
}

function fechaCalendarioUtc(date) {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Normaliza cualquier valor a YYYY-MM-DD (nunca devuelve función ni null). */
export function toFechaISO(valor) {
  if (typeof valor === 'function') return toFechaISO(valor());
  if (valor instanceof Date) {
    return esFechaSoloMedianocheUtc(valor) ? fechaCalendarioUtc(valor) : fechaEnZona(valor);
  }
  if (valor == null || valor === '') return hoyISO();
  const s = String(valor).trim();
  const m = s.match(/^(\d{4}-\d{2}-\d{2})/);
  if (m) return m[1];
  const d = new Date(s.includes('T') ? s : `${s}T12:00:00`);
  if (!Number.isNaN(d.getTime())) {
    return esFechaSoloMedianocheUtc(d) ? fechaCalendarioUtc(d) : fechaEnZona(d);
  }
  return hoyISO();
}

/**
 * Rango [inicio, fin) para filtrar fecha_pago del día calendario Nicaragua.
 * Formato DATETIME pared (compatible con legado ISO UTC y nuevo guardado Nic).
 * Incluye cola 00:00–06:00 del día siguiente (legado toISOString tras las 18:00).
 */
export function rangoDiaNicaraguaISO(diaISO) {
  const d = toFechaISO(diaISO);
  const [y, m, day] = d.split('-').map(Number);
  const inicio = `${d} 00:00:00`;
  const finDate = new Date(Date.UTC(y, m - 1, day + 1, 6, 0, 0, 0));
  const fin = `${finDate.toISOString().slice(0, 10)} 06:00:00`;
  return { inicio, fin };
}

/** Rango [inicio, fin) para filtrar pagos/gestiones entre dos días Nicaragua. */
export function rangoPeriodoNicaraguaISO(desdeISO, hastaISO) {
  const { inicio } = rangoDiaNicaraguaISO(toFechaISO(desdeISO));
  const { fin } = rangoDiaNicaraguaISO(toFechaISO(hastaISO));
  return { inicio, fin };
}

export function addDaysISO(iso, dias) {
  const base = toFechaISO(iso);
  const [y, m, d] = base.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + Number(dias), 18, 0, 0, 0));
  return fechaEnZona(dt);
}

/** True si el instante cae en el día calendario Nicaragua. */
export function fechaEventoEnDiaNicaragua(isoEvento, diaISO) {
  if (!isoEvento) return false;
  return toFechaISO(isoEvento) === toFechaISO(diaISO || hoyISO());
}
