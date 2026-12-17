import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { BRAND, lineaLegalRecibo } from '../constants/brand';
import { fmtFechaLarga } from '../utils/fechasNav';

async function getXLSX() {
  const mod = await import('xlsx-js-style');
  return mod.default || mod;
}

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function filasDiario(lineas) {
  return (lineas || []).map((l) => ({
    'Fecha contable': l.fecha_contable,
    Hora: l.hora_cobro,
    Comprobante: l.comprobante_id,
    'Codigo cliente': l.codigo_cliente || '',
    Cliente: l.cliente,
    Cédula: l.cedula,
    'Préstamo ID': l.prestamo_id,
    'Recibo físico': l.recibo_fisico,
    Cobrador: l.cobrador,
    Canal: l.canal,
    'Tipo de cobro': l.tipo_cobro,
    Moneda: l.moneda,
    'Monto cobrado (C$)': num(l.monto_cobrado),
    'Saldo antes (C$)': num(l.saldo_antes),
    'Saldo después (C$)': num(l.saldo_despues),
    'Estado préstamo': l.estado_prestamo,
    'Estado vencimiento': l.estado_vencimiento,
    'Fecha vencimiento': l.fecha_vencimiento,
    'Fecha desembolso': l.fecha_desembolso,
    'Cuota del día (C$)': num(l.cuota_del_dia),
    'Cuenta debe (sugerida)': l.cuenta_sugerida_debe,
    'Cuenta haber (sugerida)': l.cuenta_sugerida_haber,
  }));
}

function hojaEncabezado(rep) {
  const e = rep.encabezado || {};
  const r = rep.resumen || {};
  return [
    ['DIARIO CONTABLE DE COBROS'],
    ['Empresa', e.empresa || BRAND.nombre],
    ['RUC', e.ruc || BRAND.ruc],
    ['País', e.pais || BRAND.pais],
    ['Moneda', e.moneda || 'Córdoba (NIO)'],
    ['Fecha contable', e.fecha_contable || ''],
    ['Pagos registrados', r.pagos_registrados ?? 0],
    ['Monto total cobrado (C$)', num(r.monto_total_cobrado)],
    ['Liquidaciones', r.liquidaciones ?? 0],
    ['Gestiones sin cobro', r.gestiones_no_pago ?? 0],
    ['Cierres de caja', r.cierres_caja ?? 0],
    ['Monto cierres (C$)', num(r.monto_cierres_caja)],
    ['Cobros vía cobrador', `${r.por_canal?.cobrador?.n ?? 0} — C$ ${num(r.por_canal?.cobrador?.monto).toFixed(2)}`],
    ['Cobros vía administración', `${r.por_canal?.administracion?.n ?? 0} — C$ ${num(r.por_canal?.administracion?.monto).toFixed(2)}`],
    ['', lineaLegalRecibo()],
    ['Nota', e.nota_contable || ''],
  ];
}

function appendSheets(wb, XLSX, rep, suffix = '') {
  const suf = suffix ? ` ${suffix}` : '';
  const fecha = rep.encabezado?.fecha_contable || 'dia';
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(hojaEncabezado(rep)), `Resumen${suf}`.slice(0, 31));
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(filasDiario(rep.lineas)),
    `Diario${suf}`.slice(0, 31)
  );
  if (rep.resumen_tipo_cobro?.length) {
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(rep.resumen_tipo_cobro),
      `Por tipo${suf}`.slice(0, 31)
    );
  }
  if (rep.resumen_por_cobrador?.length) {
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(rep.resumen_por_cobrador),
      `Por cobrador${suf}`.slice(0, 31)
    );
  }
  if (rep.gestiones_no_pago?.length) {
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        rep.gestiones_no_pago.map((g) => ({
          'Codigo cliente': g.codigo_cliente || '',
          ...g,
        }))
      ),
      `Sin cobro${suf}`.slice(0, 31)
    );
  }
  if (rep.cierres_caja?.length) {
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(rep.cierres_caja),
      `Cierres${suf}`.slice(0, 31)
    );
  }
  return fecha;
}

/**
 * @param {{ data?: object, reportes?: object[] }} payload — respuesta API diario-cobros
 * @param {string} [nombreArchivo]
 */
export async function exportarDiarioContableExcel(payload, nombreArchivo) {
  const data = payload?.data || payload;
  const XLSX = await getXLSX();
  const wb = XLSX.utils.book_new();

  let stamp = 'diario';
  if (data.reportes?.length) {
    for (const rep of data.reportes) {
      const f = rep.encabezado?.fecha_contable || '';
      appendSheets(wb, XLSX, rep, f);
      stamp = `${data.periodo?.desde}_a_${data.periodo?.hasta}`;
    }
  } else {
    stamp = data.encabezado?.fecha_contable || stamp;
    appendSheets(wb, XLSX, data);
  }

  const fechaTxt = data.encabezado?.fecha_contable
    ? fmtFechaLarga(data.encabezado.fecha_contable)
    : stamp;

  const base64 = XLSX.write(wb, { type: 'base64', bookType: 'xlsx' });
  const name = (nombreArchivo || `Diario_contable_de_cobros_${stamp}.xlsx`).replace(
    /\.xls$/i,
    '.xlsx'
  );
  const path = `${FileSystem.cacheDirectory}${name}`;
  await FileSystem.writeAsStringAsync(path, base64, { encoding: 'base64' });
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(path, {
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      dialogTitle: name || `Diario contable ${fechaTxt}`,
    });
  }
  return { success: true, fileUri: path, nombre: name };
}
