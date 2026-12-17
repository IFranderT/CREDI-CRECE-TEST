import * as FileSystem from 'expo-file-system/legacy';
import { BRAND, lineaLegalRecibo } from '../constants/brand';
import { formatoFechaReporte, formatoPeriodoReporte } from '../utils/formatoFechaReporte';

const C = {
  blue: '1E6DB7',
  blueDark: '155A9A',
  red: 'E52329',
  bgLight: 'EFF6FF',
  bgMeta: 'F1F5F9',
  bgStripe: 'F8FAFC',
  border: 'CBD5E1',
  muted: '64748B',
  white: 'FFFFFF',
  text: '0F172A',
};

const MONEY_FMT = '"C$" #,##0.00';
const COL_START = 1;
const COL_COUNT = 6;
const LAST_COL = COL_START + COL_COUNT - 1;

const LABELS = {
  prestamos_totales: 'Préstamos otorgados',
  monto_colocado: 'Monto colocado (C$)',
  interes_generado: 'Interés generado (C$)',
  clientes_atendidos: 'Clientes atendidos',
  pagos_recibidos: 'Pagos recibidos',
  monto_recuperado: 'Monto recuperado (C$)',
  prestamos_activos: 'Préstamos activos',
  saldo_total: 'Saldo total cartera (C$)',
  capital_colocado: 'Capital colocado (C$)',
  saldo_promedio: 'Saldo promedio (C$)',
  cobrador: 'Cobrador',
  pagos: 'Pagos',
  monto: 'Monto cobrado (C$)',
  monto_cobrado: 'Monto cobrado (C$)',
  gestiones_no_pago: 'Gestiones no pago',
  nombre_completo: 'Cliente',
  codigo_cliente: 'Código cliente',
  prestamo_id: 'ID préstamo',
  cedula: 'Cédula',
  telefono: 'Teléfono',
  direccion: 'Dirección',
  profesion_negocio: 'Profesión / Negocio',
  actividad_economica: 'Profesión / Negocio',
  estado: 'Estado',
  cantidad: 'Cantidad',
  motivo: 'Motivo',
  cuotas_vencidas: 'Cuotas vencidas',
  cuota_semanal_base: 'Cuota semanal (C$)',
  saldo_pendiente: 'Saldo pendiente (C$)',
  fecha_desembolso: 'Fecha desembolso',
  fecha_liquidacion: 'Fecha liquidación',
  fecha_vencimiento: 'Fecha vencimiento',
  dias_vencido: 'Días vencido',
  total_pagos: 'Total pagado (C$)',
  corte: 'Fecha de corte',
  monto_desembolsado: 'Desembolso (C$)',
  monto_total_pagar: 'Total a pagar (C$)',
  created_at: 'Fecha de registro',
  total: 'Total gestiones',
  prestamos_afectados: 'Préstamos afectados',
  pendiente_sincronizar: 'Transacciones pend. sync',
  monto_en_caja: 'Monto pend. sync (C$)',
  monto_perdida: 'Monto castigado (C$)',
  saldo_anterior: 'Saldo antes del castigo (C$)',
  monto_perdido_total: 'Total castigado (C$)',
  monto_pagado_acumulado: 'Pagado antes castigo (C$)',
  pagado_antes_castigo: 'Pagado antes castigo (C$)',
  capital_afectado: 'Capital desembolsado (C$)',
  fecha_castigo: 'Fecha castigo',
  fecha_pago: 'Fecha de pago',
  fecha_gestion: 'Fecha gestión',
  admin_nombre: 'Administrado por',
  cierres_registrados: 'Cierres de caja',
  monto_total_entregado: 'Efectivo entregado (C$)',
  transacciones_totales: 'Transacciones del día',
  fecha_cierre: 'Fecha cierre',
  monto_efectivo: 'Efectivo (C$)',
  transacciones: 'Transacciones',
  categoria: 'Categoría',
  clientes: 'Clientes',
  saldo_total: 'Saldo en riesgo (C$)',
};

const SKIP_KEYS = new Set(['detalles', 'periodo', 'fuente', 'timestamp', 'tipo']);
const HIDDEN_KEYS = new Set(['id']);
const COLUMN_ORDER_BY_TIPO = {
  'COLOCACIÓN': [
    'codigo_cliente', 'nombre_completo', 'cedula', 'prestamo_id', 'fecha_desembolso',
    'monto_desembolsado', 'monto_total_pagar', 'estado',
  ],
  'PRÉSTAMOS LIQUIDADOS': [
    'codigo_cliente', 'nombre_completo', 'cedula', 'prestamo_id', 'fecha_desembolso',
    'monto_desembolsado', 'monto_total_pagar', 'fecha_liquidacion',
  ],
  'PRÉSTAMOS VENCIDOS': [
    'codigo_cliente', 'nombre_completo', 'cedula', 'telefono', 'cobrador', 'prestamo_id',
    'fecha_desembolso', 'fecha_vencimiento', 'dias_vencido', 'plazo_semanas',
    'monto_desembolsado', 'monto_total_pagar', 'total_pagos', 'saldo_pendiente', 'cuota_semanal_base',
  ],
  'CASTIGOS A PÉRDIDA': [
    'codigo_cliente', 'nombre_completo', 'cedula', 'telefono', 'cobrador', 'prestamo_id',
    'fecha_vencimiento', 'dias_vencido', 'monto_desembolsado', 'monto_total_pagar',
    'monto_pagado_acumulado', 'saldo_anterior', 'monto_perdida', 'fecha_castigo', 'motivo', 'admin_nombre',
  ],
  'CLIENTES NUEVOS': [
    'codigo_cliente', 'nombre_completo', 'cedula', 'telefono', 'direccion',
    'profesion_negocio', 'cobrador', 'created_at',
  ],
  'SALDOS EN RIESGO': [
    'codigo_cliente', 'nombre_completo', 'cedula', 'prestamo_id', 'saldo_pendiente',
    'cuota_semanal_base', 'cuotas_vencidas', 'estado',
  ],
  'RECUPERACIÓN': [
    'codigo_cliente', 'nombre_completo', 'cedula', 'cobrador', 'prestamo_id', 'fecha_pago', 'monto_pagado',
  ],
  'CARTERA ACTIVA': [
    'codigo_cliente', 'nombre_completo', 'cedula', 'prestamo_id', 'saldo_pendiente', 'cuota_semanal_base', 'estado',
  ],
  'GESTIONES NO PAGO': [
    'codigo_cliente', 'nombre_completo', 'cedula', 'cobrador', 'prestamo_id', 'motivo', 'fecha_gestion',
  ],
};
const COLUMN_ORDER_DEFAULT = ['codigo_cliente', 'nombre_completo', 'cedula', 'telefono', 'direccion', 'cobrador', 'created_at'];

function formatPeriodo(periodo) {
  return formatoPeriodoReporte(periodo);
}

const SECCIONES_POR_TIPO = {
  'COLOCACIÓN': ['datos', 'filas'],
  'RECUPERACIÓN': ['resumen', 'detallePorCobrador', 'filas'],
  'CARTERA ACTIVA': ['resumen', 'porEstado', 'filas'],
  'SALDOS EN RIESGO': ['riesgo'],
  'DESEMPEÑO COBRADORES': ['filas'],
  'PRÉSTAMOS LIQUIDADOS': ['filas'],
  'PRÉSTAMOS VENCIDOS': ['resumen', 'filas'],
  'CASTIGOS A PÉRDIDA': ['resumen', 'filas'],
  'GESTIONES NO PAGO': ['resumen', 'porMotivo', 'filas'],
  'CLIENTES NUEVOS': ['filas'],
  'ARQUEO DE CAJA': ['caja', 'filas'],
};

const TITULOS_TABLA = {
  filas: {
    'COLOCACIÓN': 'Préstamos colocados en el período',
    'DESEMPEÑO COBRADORES': 'Desempeño por cobrador',
    'PRÉSTAMOS LIQUIDADOS': 'Préstamos liquidados',
    'PRÉSTAMOS VENCIDOS': 'Préstamos vencidos (activos)',
    'CASTIGOS A PÉRDIDA': 'Castigos a pérdida registrados',
    'CLIENTES NUEVOS': 'Listado de clientes nuevos',
    'ARQUEO DE CAJA': 'Cierres de caja por cobrador',
    'RECUPERACIÓN': 'Pagos recibidos en el período',
    'CARTERA ACTIVA': 'Préstamos activos',
    'GESTIONES NO PAGO': 'Gestiones sin pago por cliente',
    default: 'Detalle',
  },
  detallePorCobrador: 'Desglose por cobrador',
  porEstado: 'Cartera por estado',
  porMotivo: 'Gestiones por motivo',
};

const label = (k) => LABELS[k] || String(k).replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

const isMoneyKey = (k) => {
  const key = String(k).toLowerCase();
  return key.includes('monto') || key.includes('saldo') || key.includes('capital') || key.includes('interes');
};

const isPlainValue = (v) => v == null || ['string', 'number', 'boolean'].includes(typeof v);

const fmtVal = (k, v) => {
  if (v == null || v === '') return '';
  if (!isPlainValue(v)) return '';
  if (isMoneyKey(k)) {
    const n = Number(v);
    return Number.isFinite(n) ? n : String(v);
  }
  if (String(k).toLowerCase().includes('fecha') || k === 'created_at' || k === 'corte') {
    return formatoFechaReporte(v, { conHora: String(k).includes('liquidacion') || String(v).includes('T') });
  }
  if (typeof v === 'boolean') return v ? 'Sí' : 'No';
  return v;
};

const borderThin = { style: 'thin', color: { rgb: C.border } };

function mkStyle({ bold, italic, color, bg, sz = 11, align, border = true } = {}) {
  const s = {
    font: { name: 'Calibri', sz, color: { rgb: color || C.text } },
    alignment: { vertical: 'center', wrapText: true },
  };
  if (bold) s.font.bold = true;
  if (italic) s.font.italic = true;
  if (bg) s.fill = { fgColor: { rgb: bg } };
  if (align) s.alignment.horizontal = align;
  if (border) {
    s.border = { top: borderThin, bottom: borderThin, left: borderThin, right: borderThin };
  }
  return s;
}

function xlCell(value, style, numFmt) {
  const isNum = typeof value === 'number';
  const cell = { v: value ?? '', t: isNum ? 'n' : 's', s: style };
  if (numFmt) cell.z = numFmt;
  return cell;
}

function normalizeRow(row) {
  if (!row || typeof row !== 'object') return row;
  const out = { ...row };
  if (out.id != null && out.codigo_cliente == null) out.codigo_cliente = out.id;
  if (out.cliente_id != null && out.codigo_cliente == null) out.codigo_cliente = out.cliente_id;
  delete out.id;
  return out;
}

function tableKeys(filas, tipoReporte = '') {
  const sample = normalizeRow(filas[0]);
  const available = Object.keys(sample).filter((k) => !HIDDEN_KEYS.has(k) && (isPlainValue(sample[k]) || isMoneyKey(k)));
  const preferred = (COLUMN_ORDER_BY_TIPO[tipoReporte] || COLUMN_ORDER_DEFAULT).filter((k) => available.includes(k));
  const rest = available.filter((k) => !preferred.includes(k));
  return [...preferred, ...rest];
}

class SheetBuilder {
  constructor() {
    this.rows = [];
    this.merges = [];
    this.rowHeights = [];
  }

  rowIndex() {
    return this.rows.length;
  }

  addRow(cells, { height } = {}) {
    this.rows.push(cells);
    if (height) this.rowHeights[this.rows.length - 1] = { hpt: height };
  }

  addBlank(height = 6) {
    this.addRow([], { height });
  }

  mergeRow(rowIdx, c1, c2) {
    if (c2 > c1) this.merges.push({ s: { r: rowIdx, c: c1 }, e: { r: rowIdx, c: c2 } });
  }

  addMerged(colStart, colEnd, value, style, { height } = {}) {
    const ri = this.rowIndex();
    const row = Array.from({ length: LAST_COL + 1 }, () => null);
    row[colStart] = xlCell(value, style);
    this.addRow(row, { height });
    if (colEnd > colStart) this.mergeRow(ri, colStart, colEnd);
  }

  toWorksheet(XLSX) {
    const ws = {};
    let maxCol = 0;
    this.rows.forEach((row, ri) => {
      row.forEach((cell, ci) => {
        if (cell == null) return;
        maxCol = Math.max(maxCol, ci);
        ws[XLSX.utils.encode_cell({ r: ri, c: ci })] = cell;
      });
    });
    ws['!merges'] = this.merges;
    ws['!cols'] = [
      { wch: 2 }, { wch: 26 }, { wch: 20 }, { wch: 18 }, { wch: 16 }, { wch: 14 }, { wch: 14 },
    ];
    if (this.rowHeights.length) ws['!rows'] = this.rowHeights;
    ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(this.rows.length - 1, 0), c: maxCol } });
    if (this.rows.length > 12) {
      ws['!views'] = [{ state: 'frozen', ySplit: 12, activeCell: 'B13', showGridLines: true }];
    }
    return ws;
  }
}

function buildWorksheet(reporte, XLSX) {
  const sb = new SheetBuilder();

  sb.addMerged(COL_START, LAST_COL, BRAND.nombre.toUpperCase(), mkStyle({
    bold: true, sz: 22, color: C.white, bg: C.blueDark, border: false, align: 'center',
  }), { height: 34 });
  sb.addMerged(COL_START, LAST_COL, `${BRAND.slogan}  ·  RUC ${BRAND.ruc}`, mkStyle({
    color: C.white, bg: C.blue, border: false, align: 'center', sz: 11,
  }), { height: 20 });
  sb.addMerged(COL_START, LAST_COL, lineaLegalRecibo(), mkStyle({
    color: C.muted, bg: C.bgLight, border: false, align: 'center', sz: 10,
  }), { height: 18 });
  sb.addMerged(COL_START, LAST_COL, reporte.tipo || 'REPORTE CONTABLE', mkStyle({
    bold: true, sz: 14, color: C.white, bg: C.red, border: false, align: 'center',
  }), { height: 26 });
  sb.addRow(Array.from({ length: LAST_COL + 1 }, () => xlCell('', mkStyle({ bg: C.blueDark, border: false }))), { height: 4 });
  sb.mergeRow(4, COL_START, LAST_COL);

  const ts = reporte.timestamp
    ? formatoFechaReporte(reporte.timestamp, { conHora: true })
    : formatoFechaReporte(new Date(), { conHora: true });
  const meta = [
    ['Generado', ts],
    ['Zona horaria', 'America/Managua (Nicaragua)'],
    ['Fuente', reporte.fuente === 'nube' ? 'Servidor central' : 'Dispositivo local'],
    ['Ubicación', `${BRAND.ciudad}, ${BRAND.pais}`],
  ];
  if (reporte.periodo?.desde && reporte.periodo?.hasta) {
    meta.push(['Período', formatPeriodo(reporte.periodo)]);
  }
  if (reporte.corte) {
    meta.push(['Corte cartera', formatoFechaReporte(reporte.corte)]);
  }
  if (typeof reporte.cantidad === 'number' && reporte.tipo === 'CLIENTES NUEVOS') {
    meta.push(['Total clientes nuevos', String(reporte.cantidad)]);
  }

  sb.addBlank(8);
  sb.addMerged(COL_START, LAST_COL, 'INFORMACIÓN DEL REPORTE', mkStyle({
    bold: true, color: C.white, bg: C.blueDark, border: false, align: 'center',
  }), { height: 22 });

  meta.forEach(([k, v], idx) => {
    const ri = sb.rowIndex();
    const bg = idx % 2 === 0 ? C.bgMeta : C.white;
    const valStr = String(v ?? '');
    sb.addRow([
      null,
      xlCell(k, mkStyle({ bold: true, color: C.muted, bg, align: 'left' })),
      xlCell(valStr, mkStyle({ bg, align: 'left' })),
      ...Array.from({ length: LAST_COL - 2 }, () => null),
    ], { height: k === 'Período' ? 26 : 22 });
    sb.mergeRow(ri, COL_START + 2, LAST_COL);
  });
  sb.addBlank(10);

  const tipo = reporte.tipo || '';

  const section = (title) => {
    sb.addMerged(COL_START, LAST_COL, title.toUpperCase(), mkStyle({
      bold: true, color: C.white, bg: C.blue, border: false,
    }), { height: 22 });
  };

  const kpis = (obj) => {
    if (!obj || typeof obj !== 'object') return;
    for (const [k, v] of Object.entries(obj)) {
      if (SKIP_KEYS.has(k)) continue;
      if (!isPlainValue(v)) continue;
      const val = fmtVal(k, v);
      const ri = sb.rowIndex();
      sb.addRow([
        null,
        xlCell(label(k), mkStyle({ bold: true, color: C.muted, bg: C.bgLight })),
        xlCell(val, mkStyle({ bold: true, bg: C.white }), isMoneyKey(k) && typeof val === 'number' ? MONEY_FMT : undefined),
        ...Array.from({ length: LAST_COL - 2 }, () => null),
      ], { height: 22 });
      sb.mergeRow(ri, COL_START + 2, LAST_COL);
    }
    sb.addBlank(8);
  };

  const table = (title, filas, tipoTabla = tipo) => {
    section(title);
    if (!filas?.length) {
      sb.addMerged(COL_START, LAST_COL, 'Sin registros en el período seleccionado.', mkStyle({
        italic: true, color: C.muted, bg: C.bgStripe, align: 'center',
      }), { height: 24 });
      sb.addBlank(8);
      return;
    }

    const normalized = filas.map(normalizeRow);
    const keys = tableKeys(normalized, tipoTabla);
    const colSpan = Math.min(keys.length, COL_COUNT);
    const startKeys = keys.slice(0, colSpan);

    sb.addRow([
      null,
      ...startKeys.map((k) => xlCell(label(k), mkStyle({ bold: true, color: C.white, bg: C.blueDark, align: 'center' }))),
    ], { height: 22 });

    normalized.forEach((item, idx) => {
      const bg = idx % 2 === 1 ? C.bgStripe : C.white;
      sb.addRow([
        null,
        ...startKeys.map((k) => {
          const val = fmtVal(k, item[k]);
          return xlCell(val, mkStyle({ bg }), isMoneyKey(k) && typeof val === 'number' ? MONEY_FMT : undefined);
        }),
      ], { height: 20 });
    });
    sb.addBlank(10);
  };

  const tableIf = (title, filas) => {
    if (!filas?.length) return;
    table(title, filas);
  };

  const secciones = SECCIONES_POR_TIPO[tipo] || [];

  if (secciones.includes('datos') && reporte.datos) {
    section('Indicadores');
    kpis(reporte.datos);
  }
  if (secciones.includes('resumen') && reporte.resumen && tipo !== 'SALDOS EN RIESGO') {
    section('Resumen');
    kpis(reporte.resumen);
  }
  if (secciones.includes('caja') && reporte.caja) {
    section('Arqueo de caja');
    kpis(reporte.caja);
  }

  if (secciones.includes('riesgo') && reporte.resumen) {
    table('Resumen de morosidad', [
      { categoria: 'Riesgo alto', clientes: reporte.resumen.riesgoAlto?.cantidad ?? 0, saldo_total: reporte.resumen.riesgoAlto?.monto ?? 0 },
      { categoria: 'Riesgo medio', clientes: reporte.resumen.riesgoMedio?.cantidad ?? 0, saldo_total: reporte.resumen.riesgoMedio?.monto ?? 0 },
      { categoria: 'Sin riesgo', clientes: reporte.resumen.sinRiesgo?.cantidad ?? 0, saldo_total: 0 },
    ]);
    tableIf('Detalle — Riesgo alto', reporte.detalles?.riesgoAlto);
    tableIf('Detalle — Riesgo medio', reporte.detalles?.riesgoMedio);
  }

  if (secciones.includes('filas')) {
    const tituloFilas = TITULOS_TABLA.filas[tipo] || TITULOS_TABLA.filas.default;
    tableIf(tituloFilas, reporte.filas);
  }
  if (secciones.includes('detallePorCobrador')) {
    tableIf(TITULOS_TABLA.detallePorCobrador, reporte.detallePorCobrador);
  }
  if (secciones.includes('porEstado')) {
    tableIf(TITULOS_TABLA.porEstado, reporte.porEstado);
  }
  if (secciones.includes('porMotivo')) {
    tableIf(TITULOS_TABLA.porMotivo, reporte.porMotivo);
  }

  sb.addBlank(12);
  sb.addMerged(COL_START, LAST_COL, 'Documento confidencial — uso interno · Credi Crece', mkStyle({
    italic: true, sz: 9, color: C.muted, border: false, align: 'center',
  }));

  return sb.toWorksheet(XLSX);
}

export async function exportarReporteExcel(reporteData, nombreArchivo) {
  try {
    const XLSX = await import('xlsx-js-style');
    const ws = buildWorksheet(reporteData || {}, XLSX);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Reporte');

    const base64 = XLSX.write(wb, { type: 'base64', bookType: 'xlsx' });
    const name = (nombreArchivo || `CrediCrece_${Date.now()}.xlsx`).replace(/\.xls$/i, '.xlsx');
    const fileUri = `${FileSystem.cacheDirectory}${name}`;

    await FileSystem.writeAsStringAsync(fileUri, base64, {
      encoding: 'base64',
    });

    return { success: true, fileUri };
  } catch (error) {
    return { success: false, error: error.message };
  }
}
