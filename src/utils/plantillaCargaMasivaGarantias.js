import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { normalizarCedula } from './cedulaNic';
import { filasDesdeCsv } from './plantillaCargaMasiva';

export { filasDesdeCsv };

async function getXLSX() {
  const mod = await import('xlsx-js-style');
  return mod.default || mod;
}

export const COLUMNAS_GARANTIAS = [
  'cedula',
  'tipo_articulo',
  'marca',
  'numero_serie',
  'valor_estimado',
];

/** Cédulas que empiezan con EJEMPLO son filas guía (no se importan). */
export function esFilaEjemploGarantia(row) {
  return String(row?.cedula || '')
    .trim()
    .toUpperCase()
    .startsWith('EJEMPLO');
}

const INSTRUCCIONES_GARANTIAS = [
  { campo: 'cedula', nota: 'Cédula del cliente (14 caracteres). Debe tener préstamo activo importado antes.' },
  { campo: 'tipo_articulo', nota: 'Obligatorio. Ej: Televisor, Motocicleta, Refrigeradora.' },
  { campo: 'marca', nota: 'Opcional. Ej: Samsung, Honda.' },
  { campo: 'numero_serie', nota: 'Opcional. Serie o placa del artículo.' },
  { campo: 'valor_estimado', nota: 'Monto en córdobas (ej. 8500). Borre filas EJEMPLO* antes de importar.' },
];

export const FILAS_EJEMPLO_GARANTIAS = [
  ['EJEMPLO0011208760015A', 'Televisor', 'Samsung', 'SN-12345', 8500],
  ['EJEMPLO0011309870023B', 'Motocicleta', 'Honda', 'MOT-9988', 35000],
];

export function prepararFilasGarantias(rows) {
  if (!Array.isArray(rows)) return [];
  return rows
    .map((raw) => {
      const o = { ...raw };
      if (o.cedula != null) o.cedula = normalizarCedula(o.cedula);
      if (o.valor_estimado != null && o.valor_estimado !== '') {
        o.valor_estimado = Number(String(o.valor_estimado).replace(/,/g, ''));
      }
      return o;
    })
    .filter((r) => (r.cedula || r.tipo_articulo) && !esFilaEjemploGarantia(r));
}

export async function descargarPlantillaGarantias() {
  const XLSX = await getXLSX();
  const wb = XLSX.utils.book_new();
  const datos = [COLUMNAS_GARANTIAS, ...FILAS_EJEMPLO_GARANTIAS];
  const ws = XLSX.utils.aoa_to_sheet(datos);
  XLSX.utils.book_append_sheet(wb, ws, 'Garantias');
  const wsAyuda = XLSX.utils.json_to_sheet(INSTRUCCIONES_GARANTIAS);
  XLSX.utils.book_append_sheet(wb, wsAyuda, 'Instrucciones');
  const base64 = XLSX.write(wb, { type: 'base64', bookType: 'xlsx' });
  const path = `${FileSystem.cacheDirectory}plantilla_garantias_carga_masiva.xlsx`;
  await FileSystem.writeAsStringAsync(path, base64, { encoding: 'base64' });
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(path, {
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      dialogTitle: 'Plantilla garantías',
    });
  }
  return path;
}

export async function parsearArchivoGarantias(uri) {
  const XLSX = await getXLSX();
  const base64 = await FileSystem.readAsStringAsync(uri, { encoding: 'base64' });
  const wb = XLSX.read(base64, { type: 'base64' });
  const hoja =
    wb.SheetNames.find((n) => n.toLowerCase() === 'garantias') || wb.SheetNames[0];
  const sheet = wb.Sheets[hoja];
  if (!sheet) return [];
  const rows = XLSX.utils.sheet_to_json(sheet, { defval: '' });
  return prepararFilasGarantias(
    rows.filter((r) => Object.values(r).some((v) => v !== '' && v != null))
  );
}
