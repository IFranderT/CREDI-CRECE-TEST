/**
 * Frecuencia de cobro: SEMANAL (días de semana) | DIAS_MES (quincenal / días del mes).
 * El interés NO depende de esto: mes financiero = 4 semanas siempre.
 */
import { normalizarDia } from './diasCobro';

export const DIAS_COBRO_OPCIONES = [
  { key: 'LUNES', label: 'Lun' },
  { key: 'MARTES', label: 'Mar' },
  { key: 'MIERCOLES', label: 'Mie' },
  { key: 'JUEVES', label: 'Jue' },
  { key: 'VIERNES', label: 'Vie' },
  { key: 'SABADO', label: 'Sab' },
  { key: 'DOMINGO', label: 'Dom' },
];

/** Días del mes sugeridos (quincenas comunes en Nicaragua). */
export const DIAS_MES_PRESETS = [
  { id: '15_30', label: '15 y 30', dias: [15, 30] },
  { id: '10_25', label: '10 y 25', dias: [10, 25] },
  { id: '5_20', label: '5 y 20', dias: [5, 20] },
  { id: '1_15', label: '1 y 15', dias: [1, 15] },
];

export const FRECUENCIA_DEFAULT = ['LUNES', 'MIERCOLES', 'VIERNES'];
export const TIPO_SEMANAL = 'SEMANAL';
export const TIPO_DIAS_MES = 'DIAS_MES';

const ORDEN = DIAS_COBRO_OPCIONES.map((d) => d.key);

const DIAS_ALIASES = {
  L: 'LUNES',
  LU: 'LUNES',
  LUN: 'LUNES',
  LUNES: 'LUNES',
  M: 'MARTES',
  MA: 'MARTES',
  MAR: 'MARTES',
  MARTES: 'MARTES',
  X: 'MIERCOLES',
  MI: 'MIERCOLES',
  MIE: 'MIERCOLES',
  MIERCOLES: 'MIERCOLES',
  J: 'JUEVES',
  JU: 'JUEVES',
  JUE: 'JUEVES',
  JUEVES: 'JUEVES',
  V: 'VIERNES',
  VI: 'VIERNES',
  VIE: 'VIERNES',
  VIERNES: 'VIERNES',
  S: 'SABADO',
  SA: 'SABADO',
  SAB: 'SABADO',
  SABADO: 'SABADO',
  D: 'DOMINGO',
  DO: 'DOMINGO',
  DOM: 'DOMINGO',
  DOMINGO: 'DOMINGO',
};

function normToken(p) {
  return String(p || '')
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Z0-9]/g, '');
}

export function esDiaMesNumero(v) {
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 && n <= 31;
}

export function esListaDiasMes(arr) {
  return Array.isArray(arr) && arr.length > 0 && arr.every((d) => esDiaMesNumero(d));
}

export function ordenarDias(dias) {
  return [...new Set(dias.map(normalizarDia).filter(Boolean))].sort(
    (a, b) => ORDEN.indexOf(a) - ORDEN.indexOf(b)
  );
}

export function ordenarDiasMes(dias) {
  return [...new Set(dias.map((d) => Number(d)).filter(esDiaMesNumero))].sort((a, b) => a - b);
}

export function toggleDiaCobro(diasActuales, dia) {
  const d = normalizarDia(dia);
  const set = new Set((diasActuales || []).map(normalizarDia));
  if (set.has(d)) {
    if (set.size <= 1) return diasActuales;
    set.delete(d);
  } else {
    set.add(d);
  }
  return ordenarDias([...set]);
}

export function toggleDiaMes(diasActuales, diaNum) {
  const n = Number(diaNum);
  if (!esDiaMesNumero(n)) return diasActuales || [];
  const set = new Set((diasActuales || []).map(Number).filter(esDiaMesNumero));
  if (set.has(n)) {
    if (set.size <= 1) return ordenarDiasMes([...set]);
    set.delete(n);
  } else {
    set.add(n);
  }
  return ordenarDiasMes([...set]);
}

/** Detecta patrón "15 y 30", "15,30", "15 y 30 de cada mes", "15y 30", "05". */
export function parseDiasMesRaw(raw) {
  if (raw == null || raw === '') return [];
  if (Array.isArray(raw)) return ordenarDiasMes(raw);
  const s = String(raw).replace(/(\d)([a-zA-ZáéíóúÁÉÍÓÚñÑ])/g, '$1 $2');
  const nums = s.match(/\b0*([1-9]|[12]\d|3[01])\b/g);
  if (!nums || !nums.length) return [];
  return ordenarDiasMes(nums.map((n) => Number(String(n).replace(/^0+/, '') || n)));
}

function parecePatronMes(raw) {
  const s = String(raw || '');
  if (/\d+\s*y\s*\d+/i.test(s)) return true;
  if (/cada\s*mes/i.test(s)) return true;
  if (/quincen/i.test(s)) return true;
  const soloNums = s.replace(/[,;|/\s yYeE]+/g, ',').split(',').filter(Boolean);
  if (soloNums.length && soloNums.every((p) => esDiaMesNumero(p))) return true;
  return false;
}

/**
 * Normaliza cualquier entrada de Excel/UI/DB a { tipo, diasSemana, diasMes, diasParaAgenda }.
 * diasParaAgenda: weekdays string[] OR numbers[] según tipo (lo que va en generarAgenda).
 */
export function resolverFrecuenciaCobro({
  tipo_frecuencia,
  periodicidad,
  dias_cobro,
  dias_de_cobro,
  dias_mes,
  dias,
} = {}) {
  const hint = String(tipo_frecuencia || periodicidad || '')
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  const rawMes = dias_mes != null && dias_mes !== '' ? dias_mes : null;
  const rawDias = dias_cobro ?? dias_de_cobro ?? dias ?? null;

  if (hint === TIPO_DIAS_MES || hint === 'MENSUAL' || hint === 'QUINCENAL') {
    const dm = ordenarDiasMes(parseDiasMesRaw(rawMes != null ? rawMes : rawDias));
    const diasMes = dm.length ? dm : [15, 30];
    return {
      tipo: TIPO_DIAS_MES,
      diasSemana: [],
      diasMes,
      diasParaAgenda: diasMes,
      periodicidad: TIPO_DIAS_MES,
    };
  }

  // SEMANAL explícito: solo si los días son de semana.
  // Si vienen números 1–31 (15 y 30, etc.), es DIAS_MES aunque el hint diga SEMANAL.
  if (hint === TIPO_SEMANAL || hint === 'SEMANA') {
    const dmHint = Array.isArray(rawDias)
      ? ordenarDiasMes(rawDias)
      : parseDiasMesRaw(rawDias);
    if (dmHint.length && esListaDiasMes(dmHint)) {
      return {
        tipo: TIPO_DIAS_MES,
        diasSemana: [],
        diasMes: dmHint,
        diasParaAgenda: dmHint,
        periodicidad: TIPO_DIAS_MES,
      };
    }
    const diasSemana = parseDiasCobroSemanal(rawDias);
    return {
      tipo: TIPO_SEMANAL,
      diasSemana,
      diasMes: [],
      diasParaAgenda: diasSemana,
      periodicidad: TIPO_SEMANAL,
    };
  }

  if (rawMes != null && String(rawMes).trim() !== '') {
    const dm = parseDiasMesRaw(rawMes);
    if (dm.length) {
      return {
        tipo: TIPO_DIAS_MES,
        diasSemana: [],
        diasMes: dm,
        diasParaAgenda: dm,
        periodicidad: TIPO_DIAS_MES,
      };
    }
  }

  if (typeof rawDias === 'string' && parecePatronMes(rawDias)) {
    const dm = parseDiasMesRaw(rawDias);
    if (dm.length) {
      return {
        tipo: TIPO_DIAS_MES,
        diasSemana: [],
        diasMes: dm,
        diasParaAgenda: dm,
        periodicidad: TIPO_DIAS_MES,
      };
    }
  }

  // Array ya numérico (guardado en DB)
  if (Array.isArray(rawDias) && esListaDiasMes(rawDias)) {
    const dm = ordenarDiasMes(rawDias);
    return {
      tipo: TIPO_DIAS_MES,
      diasSemana: [],
      diasMes: dm,
      diasParaAgenda: dm,
      periodicidad: TIPO_DIAS_MES,
    };
  }

  // JSON string de números
  if (typeof rawDias === 'string') {
    try {
      const parsed = JSON.parse(rawDias);
      if (esListaDiasMes(parsed)) {
        const dm = ordenarDiasMes(parsed);
        return {
          tipo: TIPO_DIAS_MES,
          diasSemana: [],
          diasMes: dm,
          diasParaAgenda: dm,
          periodicidad: TIPO_DIAS_MES,
        };
      }
      if (Array.isArray(parsed) && parsed.length) {
        const diasSemana = ordenarDias(parsed.map(normalizarDia).filter((d) => ORDEN.includes(d)));
        if (diasSemana.length) {
          return {
            tipo: TIPO_SEMANAL,
            diasSemana,
            diasMes: [],
            diasParaAgenda: diasSemana,
            periodicidad: TIPO_SEMANAL,
          };
        }
      }
    } catch {
      /* comma list */
    }
  }

  const diasSemana = parseDiasCobroSemanal(rawDias);
  return {
    tipo: TIPO_SEMANAL,
    diasSemana,
    diasMes: [],
    diasParaAgenda: diasSemana,
    periodicidad: TIPO_SEMANAL,
  };
}

function parseDiasCobroSemanal(valor) {
  if (!valor) return [...FRECUENCIA_DEFAULT];
  if (Array.isArray(valor)) {
    const dias = ordenarDias(valor.map(normalizarDia).filter((d) => ORDEN.includes(d) || DIAS_ALIASES[d]));
    return dias.length ? dias : [...FRECUENCIA_DEFAULT];
  }
  try {
    const raw = typeof valor === 'string' ? JSON.parse(valor) : valor;
    if (Array.isArray(raw) && raw.length) {
      const dias = ordenarDias(
        raw.map((d) => DIAS_ALIASES[normToken(d)] || normalizarDia(d)).filter((d) => ORDEN.includes(d))
      );
      if (dias.length) return dias;
    }
  } catch {
    /* split */
  }
  const partes = String(valor)
    .split(/[,;|/+\s]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  const dias = [];
  for (const p of partes) {
    const k = normToken(p);
    const dia = DIAS_ALIASES[k] || (ORDEN.includes(k) ? k : null);
    if (dia && !dias.includes(dia)) dias.push(dia);
  }
  return dias.length ? ordenarDias(dias) : [...FRECUENCIA_DEFAULT];
}

/** Compat: solo semana (como antes). Si es DIAS_MES en JSON numérico, devuelve default semanal. */
export function parseDiasCobro(valor) {
  const r = resolverFrecuenciaCobro({ dias_de_cobro: valor });
  if (r.tipo === TIPO_DIAS_MES) return [...FRECUENCIA_DEFAULT];
  return r.diasSemana.length ? r.diasSemana : [...FRECUENCIA_DEFAULT];
}

export function etiquetaFrecuencia(diasOrConfig, tipoHint) {
  const r =
    diasOrConfig && typeof diasOrConfig === 'object' && !Array.isArray(diasOrConfig)
      ? resolverFrecuenciaCobro(diasOrConfig)
      : resolverFrecuenciaCobro({ dias_de_cobro: diasOrConfig, tipo_frecuencia: tipoHint });

  if (r.tipo === TIPO_DIAS_MES) {
    return `${r.diasMes.length} visita(s)/mes: días ${r.diasMes.join(' y ')}`;
  }
  const labels = r.diasSemana
    .map((k) => DIAS_COBRO_OPCIONES.find((o) => o.key === k)?.label || k)
    .join(' · ');
  return `${r.diasSemana.length} visita(s)/sem: ${labels}`;
}

const NOMBRES_DIA_LARGO = {
  DOMINGO: 'Domingo',
  LUNES: 'Lunes',
  MARTES: 'Martes',
  MIERCOLES: 'Miércoles',
  JUEVES: 'Jueves',
  VIERNES: 'Viernes',
  SABADO: 'Sábado',
};

export function etiquetasDiasLegibles(diasOrConfig, tipoHint) {
  const r =
    diasOrConfig && typeof diasOrConfig === 'object' && !Array.isArray(diasOrConfig)
      ? resolverFrecuenciaCobro(diasOrConfig)
      : resolverFrecuenciaCobro({ dias_de_cobro: diasOrConfig, tipo_frecuencia: tipoHint });
  if (r.tipo === TIPO_DIAS_MES) {
    return `días ${r.diasMes.join(' y ')} de cada mes`;
  }
  return r.diasSemana.map((k) => NOMBRES_DIA_LARGO[k] || k).join(', ');
}

/** Texto plantilla Excel: "LUNES,VIERNES" o "15,30". */
export function frecuenciaAPlantilla(freq) {
  const r = resolverFrecuenciaCobro(freq);
  if (r.tipo === TIPO_DIAS_MES) return r.diasMes.join(',');
  return r.diasSemana.join(',');
}

/**
 * Fecha calendario día-del-mes (si no existe, último día del mes).
 * Si cae domingo → lunes siguiente.
 */
export function fechaDiaDelMes(year, monthIndex0, diaMes) {
  const last = new Date(year, monthIndex0 + 1, 0).getDate();
  const day = Math.min(Math.max(1, Number(diaMes) || 1), last);
  const d = new Date(year, monthIndex0, day, 12, 0, 0);
  if (d.getDay() === 0) d.setDate(d.getDate() + 1);
  return d;
}
