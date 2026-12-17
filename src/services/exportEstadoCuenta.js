import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { BRAND, lineaLegalRecibo } from '../constants/brand';

async function getXLSX() {
  const mod = await import('xlsx-js-style');
  return mod.default || mod;
}

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function fechaCorta(iso) {
  if (!iso) return '';
  return String(iso).slice(0, 10);
}

function parseDias(raw) {
  if (Array.isArray(raw)) return raw.join(', ');
  if (typeof raw === 'string') {
    try {
      const p = JSON.parse(raw);
      return Array.isArray(p) ? p.join(', ') : raw;
    } catch {
      return raw;
    }
  }
  return '';
}

export async function exportarEstadoCuentaExcel(data, nombreArchivo) {
  const { cliente, prestamo_activo: prestamo, cuotas = [], pagos = [], resumen = {} } = data || {};
  const XLSX = await getXLSX();
  const wb = XLSX.utils.book_new();

  const meta = [
    ['Reporte', 'Estado de cuenta'],
    ['Codigo cliente', cliente?.codigo_cliente || cliente?.id || ''],
    ['Cliente', cliente?.nombre_completo || ''],
    ['Cedula', cliente?.cedula || ''],
    ['Telefono', cliente?.telefono || ''],
    ['Cobrador', cliente?.cobrador_nombre || ''],
    ['Saldo pendiente (C$)', num(resumen.saldo_pendiente)],
    ['Total abonado (C$)', num(resumen.total_abonado)],
    ['Estado prestamo', resumen.estado_prestamo || ''],
    ['Empresa', BRAND.nombre],
    ['Generado', new Date().toLocaleString('es-NI')],
    ['', lineaLegalRecibo()],
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(meta), 'Resumen');

  const prestamoRows = prestamo
    ? [
        {
          Campo: 'Monto desembolsado (C$)',
          Valor: num(prestamo.monto_desembolsado),
        },
        { Campo: 'Monto total a pagar (C$)', Valor: num(prestamo.monto_total_pagar) },
        { Campo: 'Saldo pendiente (C$)', Valor: num(prestamo.saldo_pendiente) },
        { Campo: 'Cuota semanal (C$)', Valor: num(prestamo.cuota_semanal_base) },
        { Campo: 'Plazo (semanas)', Valor: prestamo.plazo_semanas || '' },
        { Campo: 'Dias de cobro', Valor: parseDias(prestamo.dias_de_cobro) },
        { Campo: 'Fecha desembolso', Valor: fechaCorta(prestamo.fecha_desembolso) },
        { Campo: 'Estado', Valor: prestamo.estado || '' },
        { Campo: 'Recibo fisico', Valor: prestamo.numero_recibo_fisico || '' },
      ]
    : [{ Campo: 'Prestamo', Valor: 'Sin prestamo activo' }];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(prestamoRows), 'Prestamo');

  const filasCuotas = cuotas.map((q) => ({
    'No. cuota': q.numero_cuota ?? '',
    'Fecha programada': fechaCorta(q.fecha_programada),
    'Monto programado (C$)': num(q.monto_programado),
    'Monto pagado (C$)': num(q.monto_pagado),
    Pendiente: num(q.monto_programado) - num(q.monto_pagado),
    Estado: q.estado_cuota || '',
  }));
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(filasCuotas.length ? filasCuotas : [{}]),
    'Cuotas'
  );

  const filasPagos = pagos.map((p, idx) => ({
    '#': idx + 1,
    Fecha: String(p.fecha_pago || ''),
    'Monto (C$)': num(p.monto_pagado),
    Cobrador: p.cobrador_nombre || '',
    Admin: Number(p.registrado_por_admin) === 1 ? 'SI' : 'NO',
  }));
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(filasPagos.length ? filasPagos : [{}]),
    'Abonos'
  );

  const slug = (cliente?.cedula || cliente?.nombre_completo || 'cliente')
    .replace(/[^\w-]+/g, '_')
    .slice(0, 24);
  const base64 = XLSX.write(wb, { type: 'base64', bookType: 'xlsx' });
  const name = (nombreArchivo || `Estado_de_cuenta_${slug}.xlsx`).replace(/\.xls$/i, '.xlsx');
  const path = `${FileSystem.cacheDirectory}${name}`;
  await FileSystem.writeAsStringAsync(path, base64, { encoding: 'base64' });
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(path, {
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      dialogTitle: name,
    });
  }
  return path;
}
