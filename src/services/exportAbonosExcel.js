import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { BRAND, lineaLegalRecibo } from '../constants/brand';
import { fmtFechaLarga } from '../utils/fechasNav';
import { formatearPeriodoLegible } from '../utils/periodoReporte';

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

function codigoCliente(row) {
  return row?.codigo_cliente || row?.cliente_id || '';
}

function filasResumenAbonos(pagos) {
  const filas = (pagos || []).map((p) => ({
    'Codigo cliente': codigoCliente(p),
    Cliente: p.nombre_completo || '',
    Cedula: p.cedula || '',
    Telefono: p.telefono || '',
    Cobrador: p.cobrador_nombre || '',
    'Fecha cobro': fechaCorta(p.fecha_pago),
    'Abono (C$)': num(p.monto_pagado),
    'Saldo pendiente (C$)': num(p.saldo_pendiente),
    'Hora cobro': String(p.fecha_pago || ''),
    'ID prestamo': p.prestamo_id || '',
  }));

  const total = filas.reduce((s, r) => s + r['Abono (C$)'], 0);
  filas.push({
    'Codigo cliente': '',
    Cliente: 'TOTAL',
    Cedula: '',
    Telefono: '',
    Cobrador: '',
    'Fecha cobro': '',
    'Abono (C$)': total,
    'Saldo pendiente (C$)': '',
    'Hora cobro': '',
    'ID prestamo': '',
  });
  return filas;
}

function filasCuotasPorCliente(clientes) {
  const filas = [];
  for (const cli of clientes || []) {
    filas.push({
      'Codigo cliente': codigoCliente(cli),
      Cliente: cli.nombre_completo || '',
      Cedula: cli.cedula || '',
      'No. cuota': '',
      'Fecha cuota': '',
      'Monto programado (C$)': '',
      'Monto pagado cuota (C$)': '',
      'Estado cuota': '',
      'Abono en periodo': '',
      'Saldo prestamo (C$)': num(cli.saldo_pendiente),
      Cobrador: cli.cobrador_nombre || '',
      'Abono periodo cliente (C$)': num(cli.abono_periodo ?? cli.abono_dia),
      Telefono: cli.telefono || '',
    });

    const cuotas = cli.cuotas || [];
    if (!cuotas.length) {
      filas.push({
        'Codigo cliente': '',
        Cliente: '',
        Cedula: '',
        'No. cuota': '—',
        'Fecha cuota': '(sin cuotas en calendario)',
        'Monto programado (C$)': '',
        'Monto pagado cuota (C$)': '',
        'Estado cuota': '',
        'Abono en periodo': '',
        'Saldo prestamo (C$)': '',
        Cobrador: '',
        'Abono periodo cliente (C$)': '',
        Telefono: '',
      });
    } else {
      for (const q of cuotas) {
        const enPeriodo = q.abono_en_periodo === 'SI' || q.abono_en_fecha === 'SI';
        filas.push({
          'Codigo cliente': codigoCliente(q) || codigoCliente(cli),
          Cliente: '',
          Cedula: '',
          'No. cuota': q.numero_cuota ?? '',
          'Fecha cuota': fechaCorta(q.fecha_programada),
          'Monto programado (C$)': num(q.monto_programado),
          'Monto pagado cuota (C$)': num(q.monto_pagado),
          'Estado cuota': q.estado_cuota || '',
          'Abono en periodo': enPeriodo ? 'SI' : 'NO',
          'Saldo prestamo (C$)': num(q.saldo_pendiente),
          Cobrador: q.cobrador_nombre || cli.cobrador_nombre || '',
          'Abono periodo cliente (C$)': '',
          Telefono: '',
        });
      }
    }

    filas.push({});
  }
  return filas;
}

function filasCuotasPlano(cuotas) {
  return (cuotas || []).map((q) => ({
    'Codigo cliente': codigoCliente(q),
    Cliente: q.nombre_completo || '',
    Cedula: q.cedula || '',
    'No. cuota': q.numero_cuota ?? '',
    'Fecha cuota': fechaCorta(q.fecha_programada),
    'Monto programado (C$)': num(q.monto_programado),
    'Monto pagado cuota (C$)': num(q.monto_pagado),
    'Estado cuota': q.estado_cuota || '',
    'Abono en periodo': q.abono_en_periodo === 'SI' || q.abono_en_fecha === 'SI' ? 'SI' : 'NO',
    'Saldo prestamo (C$)': num(q.saldo_pendiente),
    Cobrador: q.cobrador_nombre || '',
    Telefono: q.telefono || '',
  }));
}

/**
 * @param {{ pagos?: [], clientes?: [], cuotas?: [], desde?: string, hasta?: string, fecha?: string }} detalle
 * @param {string} [nombreArchivo]
 */
export async function exportarAbonosCuotasExcel(detalle, nombreArchivo) {
  const desde = detalle?.desde || detalle?.fecha || new Date().toISOString().slice(0, 10);
  const hasta = detalle?.hasta || desde;
  const pagos = detalle?.pagos || [];
  const clientes = detalle?.clientes;
  const cuotas = detalle?.cuotas;
  const periodoTxt =
    desde === hasta ? fmtFechaLarga(desde) : formatearPeriodoLegible({ desde, hasta });

  const XLSX = await getXLSX();
  const wb = XLSX.utils.book_new();

  const meta = [
    ['Reporte', 'Abonos y cuotas por cliente'],
    ['Periodo', periodoTxt],
    ['Empresa', BRAND.nombre],
    ['Generado', new Date().toLocaleString('es-NI')],
    ['Nota', 'Hoja Por cliente: cada cuota pagada con fecha y saldo del prestamo.'],
    ['', lineaLegalRecibo()],
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(meta), 'Info');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(filasResumenAbonos(pagos)), 'Resumen abonos');

  if (clientes?.length) {
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(filasCuotasPorCliente(clientes)),
      'Por cliente'
    );
  }

  if (cuotas?.length) {
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(filasCuotasPlano(cuotas)), 'Todas las cuotas');
  }

  const stamp = desde === hasta ? desde : `${desde}_a_${hasta}`;
  const base64 = XLSX.write(wb, { type: 'base64', bookType: 'xlsx' });
  const name = (nombreArchivo || `Abonos_y_cuotas_${stamp}.xlsx`).replace(/\.xls$/i, '.xlsx');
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

/** @deprecated usar exportarAbonosCuotasExcel */
export const exportarAbonosDelDiaExcel = exportarAbonosCuotasExcel;
