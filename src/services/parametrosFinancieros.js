import { getDb, initDB } from '../database/db';
import { generarId } from '../utils/id';
import { TASA_MENSUAL_DEFAULT, TASA_MENSUAL_PRESETS } from '../utils/finanzas';

export const CLAVE_TASA_AUTO = 'TASA_INTERES_POR_MES';
export const CLAVE_SUGERENCIAS = 'TASAS_MENSUALES_SUGERIDAS';
const DEFAULT_SUGERENCIAS = [8, 10, 12, 15];

export function parseTasaAutoValor(valor) {
  if (valor == null || valor === '') return TASA_MENSUAL_DEFAULT;
  const n = parseFloat(String(valor));
  if (Number.isNaN(n) || n < 0) return TASA_MENSUAL_DEFAULT;
  return n > 1 ? n / 100 : n;
}

export function parseSugerenciasValor(valor) {
  if (!valor) return DEFAULT_SUGERENCIAS;
  try {
    const arr = JSON.parse(valor);
    if (Array.isArray(arr) && arr.length) {
      return arr.map(Number).filter((n) => !Number.isNaN(n) && n > 0);
    }
  } catch {
    const arr = String(valor)
      .split(',')
      .map((s) => parseFloat(s.trim()))
      .filter((n) => !Number.isNaN(n) && n > 0);
    if (arr.length) return arr;
  }
  return DEFAULT_SUGERENCIAS;
}

export function sugerenciasToPresets(pcts) {
  return pcts.map((pct) => ({
    id: `m${pct}`,
    label: `${pct}%/mes`,
    pct,
  }));
}

async function guardarParametroLocal(clave, valor, descripcion) {
  await initDB();
  const db = await getDb();
  const existing = await db.getFirstAsync('SELECT id FROM Parametros_Globales WHERE clave = ?', [clave]);
  if (existing?.id) {
    await db.runAsync(
      `UPDATE Parametros_Globales SET valor = ?, descripcion = ?, is_synced = 1, updated_at = datetime('now') WHERE clave = ?`,
      [String(valor), descripcion, clave]
    );
  } else {
    await db.runAsync(
      `INSERT INTO Parametros_Globales (id, clave, valor, descripcion, is_synced) VALUES (?, ?, ?, ?, 1)`,
      [generarId(), clave, String(valor), descripcion]
    );
  }
}

export async function asegurarParametrosFinancierosDefault() {
  await initDB();
  const db = await getDb();
  const t = await db.getFirstAsync('SELECT id FROM Parametros_Globales WHERE clave = ?', [CLAVE_TASA_AUTO]);
  if (!t) {
    await guardarParametroLocal(CLAVE_TASA_AUTO, '0.10', 'Tasa mensual Auto (% por cada 4 semanas)');
  }
  const s = await db.getFirstAsync('SELECT id FROM Parametros_Globales WHERE clave = ?', [CLAVE_SUGERENCIAS]);
  if (!s) {
    await guardarParametroLocal(CLAVE_SUGERENCIAS, JSON.stringify(DEFAULT_SUGERENCIAS), 'Atajos tasa mensual %/mes');
  }
}

export async function cargarParametrosFinancieros() {
  await asegurarParametrosFinancierosDefault();
  const db = await getDb();
  const tasaRow = await db.getFirstAsync('SELECT valor FROM Parametros_Globales WHERE clave = ?', [CLAVE_TASA_AUTO]);
  const sugRow = await db.getFirstAsync('SELECT valor FROM Parametros_Globales WHERE clave = ?', [CLAVE_SUGERENCIAS]);
  const tasaMensualAuto = parseTasaAutoValor(tasaRow?.valor);
  const sugerenciasPct = parseSugerenciasValor(sugRow?.valor);
  return {
    tasaMensualAuto,
    tasaMensualAutoPct: Number((tasaMensualAuto * 100).toFixed(2)),
    sugerenciasPct,
    presets: sugerenciasToPresets(sugerenciasPct),
  };
}

export async function sincronizarParametrosFinancierosDesdeNube(parametros) {
  if (!parametros) return;
  if (parametros.tasa_interes_por_mes != null) {
    await guardarParametroLocal(
      CLAVE_TASA_AUTO,
      parametros.tasa_interes_por_mes,
      'Tasa mensual Auto (% por cada 4 semanas)'
    );
  }
  if (parametros.tasas_mensuales_sugeridas != null) {
    const val =
      typeof parametros.tasas_mensuales_sugeridas === 'string'
        ? parametros.tasas_mensuales_sugeridas
        : JSON.stringify(parametros.tasas_mensuales_sugeridas);
    await guardarParametroLocal(CLAVE_SUGERENCIAS, val, 'Atajos tasa mensual %/mes');
  }
}

/** Fallback si SQLite aun no tiene datos */
export function parametrosFinancierosFallback() {
  return {
    tasaMensualAuto: TASA_MENSUAL_DEFAULT,
    tasaMensualAutoPct: 10,
    sugerenciasPct: DEFAULT_SUGERENCIAS,
    presets: TASA_MENSUAL_PRESETS,
  };
}
