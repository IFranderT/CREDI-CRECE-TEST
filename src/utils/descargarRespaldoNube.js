import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { adminDescargarRespaldoSql } from '../services/adminCloud';

/**
 * Genera en el servidor un .sql completo y lo comparte (guardar / Drive / WhatsApp).
 */
export async function descargarRespaldoNubeSql() {
  const res = await adminDescargarRespaldoSql();
  if (!res.success) return res;

  const nombre = res.filename || `CrediCrece_respaldo_${new Date().toISOString().slice(0, 10)}.sql`;
  const fileUri = `${FileSystem.cacheDirectory}${nombre}`;
  await FileSystem.writeAsStringAsync(fileUri, res.sql, { encoding: 'utf8' });

  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(fileUri, {
      mimeType: 'application/sql',
      dialogTitle: 'Respaldo SQL de la nube',
    });
  }

  return {
    success: true,
    fileUri,
    meta: res.meta,
  };
}
