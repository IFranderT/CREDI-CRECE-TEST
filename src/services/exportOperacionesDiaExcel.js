import * as FileSystem from 'expo-file-system/legacy';
import { compartirReporteWhatsApp } from './whatsapp';
import { exportarReportePdfLocal } from './exportReportePdf';
import { nombreArchivoReporte } from '../utils/nombreArchivoReporte';

async function getXLSX() {
  const mod = await import('xlsx-js-style');
  return mod.default || mod;
}

function sheetFromRows(XLSX, rows, name) {
  const list = Array.isArray(rows) ? rows : [];
  if (!list.length) {
    return XLSX.utils.aoa_to_sheet([['Sin datos']]);
  }
  const keys = Object.keys(list[0]).filter(
    (k) => !['archivos', 'latitud', 'longitud'].includes(k)
  );
  const aoa = [keys, ...list.map((r) => keys.map((k) => r[k] ?? ''))];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = keys.map(() => ({ wch: 14 }));
  return ws;
}

/**
 * Excel de operaciones del día generado en el teléfono (sin base64 del servidor).
 */
export async function exportarOperacionesDiaExcelLocal(data, fecha) {
  const XLSX = await getXLSX();
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, sheetFromRows(XLSX, data?.pagos, 'Pagos'), 'Pagos');
  XLSX.utils.book_append_sheet(
    wb,
    sheetFromRows(XLSX, data?.renovaciones, 'Renovaciones'),
    'Renovaciones'
  );
  XLSX.utils.book_append_sheet(
    wb,
    sheetFromRows(XLSX, data?.desembolsos, 'Desembolsos'),
    'Desembolsos'
  );
  XLSX.utils.book_append_sheet(wb, sheetFromRows(XLSX, data?.cierres, 'Cierres'), 'Cierres');

  const base64 = XLSX.write(wb, { type: 'base64', bookType: 'xlsx' });
  const fechaOk = fecha || data?.fecha || 'dia';
  const nombre =
    data?.__nombreArchivo ||
    nombreArchivoReporte({
      reporteMeta: { key: 'operaciones-dia', titulo: 'Operaciones del dia', periodo: 'rango' },
      periodo: { desde: fechaOk, hasta: fechaOk },
      extension: 'xlsx',
    });
  const fileUri = `${FileSystem.cacheDirectory}${nombre}`;
  await FileSystem.writeAsStringAsync(fileUri, base64, { encoding: 'base64' });
  await compartirReporteWhatsApp(fileUri, `Operaciones ${fechaOk} Excel — Credi Crece`);
  return { success: true, fileUri, nombre };
}

/**
 * @param {object} data JSON operaciones-día (sin archivos servidor)
 * @param {'excel'|'pdf'} formato
 * @param {object} [reporteMeta]
 */
export async function exportarOperacionesDiaArchivoLocal(data, formato = 'excel', reporteMeta) {
  const fecha = data?.fecha || 'dia';
  const meta = reporteMeta || { key: 'operaciones-dia', titulo: 'Operaciones del día', periodo: 'rango' };
  const periodo = { desde: fecha, hasta: fecha };
  const fmt = String(formato || 'excel').toLowerCase() === 'pdf' ? 'pdf' : 'excel';
  if (fmt === 'pdf') {
    return exportarReportePdfLocal({
      reporteMeta: meta,
      data,
      periodo,
      nombreArchivo: nombreArchivoReporte({ reporteMeta: meta, periodo, extension: 'pdf' }),
    });
  }
  return exportarOperacionesDiaExcelLocal(
    { ...data, __nombreArchivo: nombreArchivoReporte({ reporteMeta: meta, periodo, extension: 'xlsx' }) },
    fecha
  );
}

/** Compat: ya no usa base64 del servidor. */
export async function exportarOperacionesDiaArchivo(data, formato = 'excel') {
  if (data?.archivos?.pdf_base64 || data?.archivos?.excel_base64) {
    // Si por error llegó paquete servidor, preferir datos JSON y generar local.
  }
  return exportarOperacionesDiaArchivoLocal(data, formato);
}
