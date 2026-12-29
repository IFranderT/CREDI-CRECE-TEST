import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { normalizarCedula } from './cedulaNic';

async function getXLSX() {
  const mod = await import('xlsx-js-style');
  return mod.default || mod;
}

export const COLUMNAS = [
  'codigo_cliente',
  'cedula',
  'documento_tipo',
  'clasificacion_credito',
  'primer_nombre',
  'segundo_nombre',
  'primer_apellido',
  'segundo_apellido',
  'nombre_completo',
  'telefono',
  'direccion',
  'actividad_economica',
  'cobrador_email',
  'monto_desembolsado',
  'plazo_semanas',
  'semanas_prorroga',
  'tasa_mensual',
  'tipo_frecuencia',
  'dias_cobro',
  'dias_mes',
  'fecha_desembolso',
  'saldo_pendiente',
  'monto_pagado_historico',
  'fecha_ultimo_abono',
  'semanas_pagadas',
  'latitud',
  'longitud',
  'orden_visita',
];

/** Filas de ejemplo en la plantilla (no se importan). */
export const EJEMPLO_COBRADOR_EMAIL = 'EJEMPLO@borrar.com';

export const FILAS_EJEMPLO_CARTERA = [
  {
    codigo_cliente: 'CC-1',
    cedula: '0011208760015A',
    documento_tipo: 'nacional',
    clasificacion_credito: 'A',
    primer_nombre: 'Maria',
    segundo_nombre: 'Elena',
    primer_apellido: 'Lopez',
    segundo_apellido: 'Perez',
    nombre_completo: 'Maria Elena Lopez Perez',
    telefono: '88881234',
    direccion: 'Barrio Central, Esteli',
    actividad_economica: 'Pulperia',
    cobrador_email: EJEMPLO_COBRADOR_EMAIL,
    monto_desembolsado: 5000,
    plazo_semanas: 6,
    semanas_prorroga: 1,
    tasa_mensual: 10,
    tipo_frecuencia: 'SEMANAL',
    dias_cobro: 'LUNES,MIERCOLES,VIERNES',
    dias_mes: '',
    fecha_desembolso: '2025-11-15',
    saldo_pendiente: 5250,
    monto_pagado_historico: '',
    fecha_ultimo_abono: '2026-06-20',
    semanas_pagadas: '',
    latitud: 13.0917,
    longitud: -86.3542,
    orden_visita: 1,
  },
  {
    codigo_cliente: 'CC-2',
    cedula: 'PASSPORT-HX9912',
    documento_tipo: 'extranjero',
    clasificacion_credito: 'B',
    primer_nombre: 'John',
    primer_apellido: 'Smith',
    segundo_nombre: '',
    segundo_apellido: '',
    nombre_completo: 'John Smith',
    telefono: '86501122',
    direccion: 'Reparto San Jose',
    actividad_economica: 'Venta de ropa',
    cobrador_email: EJEMPLO_COBRADOR_EMAIL,
    monto_desembolsado: 8000,
    plazo_semanas: 8,
    semanas_prorroga: 0,
    tasa_mensual: '10%',
    tipo_frecuencia: 'SEMANAL',
    dias_cobro: 'L,M,V',
    dias_mes: '',
    fecha_desembolso: '2025-10-01',
    saldo_pendiente: 8400,
    monto_pagado_historico: '',
    fecha_ultimo_abono: '2026-06-15',
    semanas_pagadas: '',
    latitud: '',
    longitud: '',
    orden_visita: 2,
  },
  {
    codigo_cliente: '3',
    cedula: '',
    documento_tipo: 'nacional',
    clasificacion_credito: 'C',
    primer_nombre: 'Ana',
    segundo_nombre: 'Sofia',
    primer_apellido: 'Garcia',
    segundo_apellido: '',
    nombre_completo: 'Ana Sofia Garcia',
    telefono: '87770011',
    direccion: 'Mercado Municipal',
    actividad_economica: 'Comedor',
    cobrador_email: EJEMPLO_COBRADOR_EMAIL,
    monto_desembolsado: 10000,
    plazo_semanas: 12,
    semanas_prorroga: 0,
    tasa_mensual: 10,
    tipo_frecuencia: 'DIAS_MES',
    dias_cobro: '',
    dias_mes: '15,30',
    fecha_desembolso: '2026-01-05',
    saldo_pendiente: 11000,
    monto_pagado_historico: '',
    fecha_ultimo_abono: '2026-06-30',
    semanas_pagadas: '',
    latitud: '',
    longitud: '',
    orden_visita: 3,
  },
];

export function esFilaEjemploCartera(row) {
  return (
    String(row?.cobrador_email || '')
      .trim()
      .toLowerCase() === EJEMPLO_COBRADOR_EMAIL
  );
}

const INSTRUCCIONES = [
  {
    campo: 'codigo_cliente',
    nota: 'Opcional. 5 o CC-5 → id CC-5. Tras la carga, nuevos clientes = max+1.',
  },
  {
    campo: 'cedula',
    nota: 'Opcional. Nacional: 13 dígitos+letra (puede /2). Vacío → SINDOC.',
  },
  { campo: 'documento_tipo', nota: 'nacional (default) | extranjero.' },
  {
    campo: 'cobrador_email',
    nota: 'cobrador1 (Vielka) o cobrador2. No use EJEMPLO@borrar.com.',
  },
  { campo: 'monto_desembolsado', nota: 'Capital original (ej. 5000).' },
  {
    campo: 'plazo_semanas',
    nota: 'Solo semanas del producto (con interés). No incluye prórrogas.',
  },
  {
    campo: 'semanas_prorroga',
    nota: 'Semanas extra SIN interés. Se registran al importar (Historial_Prorrogas).',
  },
  {
    campo: 'tasa_mensual',
    nota: '10 = 10% por mes (4 sem). Con plazo 6 → 15% global.',
  },
  {
    campo: 'saldo_pendiente',
    nota: 'VERDAD: lo que debe HOY. Si supera total del producto, se amplía el total (arrastre) y pagado=0.',
  },
  {
    campo: 'monto_pagado_historico',
    nota: 'total producto − saldo. La app y el servidor lo recalculan si no cuadra.',
  },
  {
    campo: 'despues_de_cargar',
    nota: 'Cobros por saldo+pagos (sin calendario de cuotas). Sincronice cobradores.',
  },
];

function normKey(k) {
  return String(k || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, '_');
}

function parseNum(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  const n = Number(String(v).replace(/C\$/gi, '').replace(/%/g, '').replace(/,/g, '').trim());
  return Number.isFinite(n) ? n : null;
}

function parseTasaPctMensual(v) {
  const n = parseNum(v);
  if (n == null || n < 0) return 10;
  if (n > 0 && n <= 1) return Number((n * 100).toFixed(4));
  return n;
}

/** Total del producto (sin prórroga): mon × (1 + tasa% × plazo/4 / 100) */
export function totalProductoDesdeFila(monto, plazoSemanas, tasaMensualRaw) {
  const mon = parseNum(monto);
  const plazo = Math.max(0, Math.floor(parseNum(plazoSemanas) || 0));
  if (mon == null || mon <= 0 || plazo < 1) return null;
  const tasa = parseTasaPctMensual(tasaMensualRaw) / 100;
  return Number((mon * (1 + (tasa * plazo) / 4)).toFixed(2));
}

/**
 * Pagado histórico = total producto − saldo.
 * Si saldo > total producto (arrastre), pagado = 0.
 */
export function pagadoHistoricoDesdeSaldo(monto, plazoSemanas, tasaMensualRaw, saldo) {
  const total = totalProductoDesdeFila(monto, plazoSemanas, tasaMensualRaw);
  const sal = parseNum(saldo);
  if (total == null || sal == null) return null;
  if (sal > total + 0.02) return 0;
  return Number(Math.max(0, total - sal).toFixed(2));
}

function mapCobradorEmail(raw) {
  const s = String(raw || '').trim();
  if (!s) return s;
  if (/^ejemplo@borrar\.com$/i.test(s)) return s;
  if (/cobrador\s*1/i.test(s) || s === '1' || /vielka/i.test(s)) return 'cobrador1';
  if (/cobrador\s*2/i.test(s) || s === '2') return 'cobrador2';
  return s;
}

function fechaAISO(v) {
  if (v == null || v === '') return '';
  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    try {
      return v.toISOString().split('T')[0];
    } catch {
      return '';
    }
  }
  if (typeof v === 'number' && v >= 25569 && v < 120000) {
    try {
      return new Date((Math.floor(v) - 25569) * 86400 * 1000).toISOString().split('T')[0];
    } catch {
      return '';
    }
  }
  const s = String(v).trim();
  const m = s.match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : s.slice(0, 10);
}

function splitNombreCompletoLocal(raw) {
  let full = String(raw || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!full) {
    return {
      primer_nombre: '',
      segundo_nombre: '',
      primer_apellido: '',
      segundo_apellido: '',
      nombre_completo: '',
    };
  }
  const suf = full.match(/\s+(\/\d+)$/);
  if (suf) full = full.slice(0, -suf[0].length).trim();
  const p = full.split(' ').filter(Boolean);
  let primer_nombre = '';
  let segundo_nombre = '';
  let primer_apellido = '';
  let segundo_apellido = '';
  if (p.length === 1) primer_nombre = p[0];
  else if (p.length === 2) {
    primer_nombre = p[0];
    primer_apellido = p[1];
  } else if (p.length === 3) {
    primer_nombre = p[0];
    segundo_nombre = p[1];
    primer_apellido = p[2];
  } else if (p.length === 4) {
    primer_nombre = p[0];
    segundo_nombre = p[1];
    primer_apellido = p[2];
    segundo_apellido = p[3];
  } else {
    primer_nombre = p[0];
    segundo_nombre = p.slice(1, -2).join(' ');
    primer_apellido = p[p.length - 2];
    segundo_apellido = p[p.length - 1];
  }
  const nombre_completo = [primer_nombre, segundo_nombre, primer_apellido, segundo_apellido]
    .filter(Boolean)
    .join(' ');
  return {
    primer_nombre,
    segundo_nombre,
    primer_apellido,
    segundo_apellido,
    nombre_completo: suf ? `${nombre_completo} ${suf[1]}`.trim() : nombre_completo,
  };
}

/** Normaliza filas Excel/CSV antes de validar/importar. */
export function prepararFilasCarga(rows) {
  if (!Array.isArray(rows)) return [];
  return rows
    .map((raw) => {
      const src = {};
      for (const [k, v] of Object.entries(raw || {})) {
        src[normKey(k)] = v;
      }

      const pick = (...keys) => {
        for (const k of keys) {
          if (src[k] != null && src[k] !== '') return src[k];
        }
        return null;
      };

      let primer_nombre = String(pick('primer_nombre') || '').trim();
      let segundo_nombre = String(pick('segundo_nombre') || '').trim();
      let primer_apellido = String(pick('primer_apellido') || '').trim();
      let segundo_apellido = String(pick('segundo_apellido') || '').trim();
      let nombre_completo = String(pick('nombre_completo', 'nombre') || '').trim();

      if (nombre_completo && (!primer_nombre || !primer_apellido)) {
        const sp = splitNombreCompletoLocal(nombre_completo);
        primer_nombre = primer_nombre || sp.primer_nombre;
        segundo_nombre = segundo_nombre || sp.segundo_nombre;
        primer_apellido = primer_apellido || sp.primer_apellido;
        segundo_apellido = segundo_apellido || sp.segundo_apellido;
        nombre_completo = sp.nombre_completo || nombre_completo;
      } else if (!nombre_completo && (primer_nombre || primer_apellido)) {
        nombre_completo = [primer_nombre, segundo_nombre, primer_apellido, segundo_apellido]
          .filter(Boolean)
          .join(' ');
      }

      const monto = parseNum(pick('monto_desembolsado', 'monto', 'capital'));
      let plazo = parseNum(pick('plazo_semanas', 'plazo'));
      let prorroga = parseNum(
        pick('semanas_prorroga', 'semanas_de_prorroga', 'prorroga_semanas', 'prorroga')
      );
      const tasaRaw = pick('tasa_mensual', 'tasa') ?? 10;

      if (prorroga == null) prorroga = 0;
      else prorroga = Math.max(0, Math.floor(prorroga));
      if (plazo != null) plazo = Math.max(1, Math.floor(plazo));

      const saldo = parseNum(pick('saldo_pendiente', 'saldo'));
      let pagado = parseNum(pick('monto_pagado_historico', 'monto_pagado', 'abonado_historico'));
      if (monto != null && plazo != null && saldo != null) {
        const recal = pagadoHistoricoDesdeSaldo(monto, plazo, tasaRaw, saldo);
        if (recal != null) pagado = recal;
      }

      const docRaw = String(pick('documento_tipo', 'tipo_documento') || 'nacional')
        .trim()
        .toLowerCase();
      const documento_tipo =
        docRaw === 'extranjero' || docRaw === 'ext' || docRaw === 'foreign' || docRaw === 'e'
          ? 'extranjero'
          : 'nacional';

      const clasificacionRaw = pick('clasificacion_credito');
      const clasificacion_credito = clasificacionRaw == null
        ? ''
        : String(clasificacionRaw).trim().toUpperCase();

      let cedula = pick('cedula');
      if (cedula != null) cedula = normalizarCedula(cedula);

      return {
        codigo_cliente: pick('codigo_cliente', 'no', 'cliente_id', 'numero') ?? '',
        cedula: cedula || '',
        documento_tipo,
        clasificacion_credito,
        primer_nombre,
        segundo_nombre,
        primer_apellido,
        segundo_apellido,
        nombre_completo,
        telefono: pick('telefono') ?? '',
        direccion: pick('direccion') ?? '',
        actividad_economica: pick('actividad_economica') ?? '',
        cobrador_email: mapCobradorEmail(pick('cobrador_email', 'email_cobrador')),
        monto_desembolsado: monto ?? '',
        plazo_semanas: plazo ?? '',
        semanas_prorroga: prorroga,
        tasa_mensual: parseTasaPctMensual(tasaRaw),
        tipo_frecuencia: pick('tipo_frecuencia', 'periodicidad') ?? '',
        dias_cobro: pick('dias_cobro', 'dias_de_cobro', 'dias') ?? '',
        dias_mes: pick('dias_mes') ?? '',
        fecha_desembolso: fechaAISO(pick('fecha_desembolso', 'fecha_inicio')),
        saldo_pendiente: saldo ?? '',
        monto_pagado_historico: pagado != null ? pagado : '',
        fecha_ultimo_abono: fechaAISO(
          pick('fecha_ultimo_abono', 'fecha_ultimo_pago', 'ultimo_abono')
        ),
        semanas_pagadas: parseNum(pick('semanas_pagadas', 'semanas_pagada')) ?? '',
        latitud: parseNum(pick('latitud')) ?? '',
        longitud: parseNum(pick('longitud')) ?? '',
        orden_visita: parseNum(pick('orden_visita', 'orden_ruta')) ?? '',
      };
    })
    .filter((r) => {
      if (esFilaEjemploCartera(r)) return false;
      if (r.campo || r.nota) return false;
      const cedula = String(r.cedula ?? '').trim();
      if (cedula) return true;
      return Object.values(r).some((v) => v !== '' && v != null && v !== 0);
    });
}

export function filasDesdeCsv(texto) {
  const lineas = String(texto || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));
  if (lineas.length < 2) return [];

  const sep = lineas[0].includes(';') ? ';' : ',';
  const headers = lineas[0].split(sep).map((h) => h.trim().replace(/^"|"$/g, ''));
  const filas = [];

  for (let i = 1; i < lineas.length; i += 1) {
    const cols = lineas[i].split(sep).map((c) => c.trim().replace(/^"|"$/g, ''));
    const obj = {};
    headers.forEach((h, idx) => {
      obj[h] = cols[idx] ?? '';
    });
    if (Object.values(obj).some((v) => v !== '' && v != null)) filas.push(obj);
  }
  return prepararFilasCarga(filas);
}

export async function parsearArchivoCarga(uri) {
  const XLSX = await getXLSX();
  const base64 = await FileSystem.readAsStringAsync(uri, { encoding: 'base64' });
  const wb = XLSX.read(base64, { type: 'base64', cellDates: true });
  const hoja =
    wb.SheetNames.find((n) => /carga|cartera/i.test(n)) || wb.SheetNames[0];
  const sheet = wb.Sheets[hoja];
  if (!sheet) return [];
  const rows = XLSX.utils.sheet_to_json(sheet, { defval: '', raw: true });
  return prepararFilasCarga(
    rows.filter((r) => Object.values(r).some((v) => v !== '' && v != null))
  );
}

export async function descargarPlantillaCargaMasiva(cobradores = []) {
  const XLSX = await getXLSX();
  const wb = XLSX.utils.book_new();

  const wsDatos = XLSX.utils.json_to_sheet([...FILAS_EJEMPLO_CARTERA], { header: COLUMNAS });
  XLSX.utils.book_append_sheet(wb, wsDatos, 'Cartera');

  const wsAyuda = XLSX.utils.json_to_sheet(INSTRUCCIONES);
  XLSX.utils.book_append_sheet(wb, wsAyuda, 'Instrucciones');

  if (cobradores.length) {
    const wsCob = XLSX.utils.json_to_sheet(
      cobradores.map((c) => ({
        cobrador_email: c.email || '',
        cobrador_id: c.id,
        nombre: c.nombre_completo || c.nombre || '',
      }))
    );
    XLSX.utils.book_append_sheet(wb, wsCob, 'Cobradores');
  }

  const base64 = XLSX.write(wb, { type: 'base64', bookType: 'xlsx' });
  const name = 'CrediCrece_carga_masiva.xlsx';
  const fileUri = `${FileSystem.cacheDirectory}${name}`;
  await FileSystem.writeAsStringAsync(fileUri, base64, { encoding: 'base64' });

  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(fileUri, {
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      dialogTitle: 'Plantilla de carga masiva',
    });
  }
  return { success: true, fileUri };
}
