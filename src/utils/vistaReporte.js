import { fmt } from '../constants/theme';
import { formatoFechaReporte, formatoPeriodoReporte } from './formatoFechaReporte';

const MAX_PREVIEW = 150;

const LABELS = {
  codigo_cliente: 'Código',
  codigo: 'Código',
  nombre_completo: 'Cliente',
  cliente: 'Cliente',
  cedula: 'Cédula',
  telefono: 'Teléfono',
  direccion: 'Dirección',
  profesion_negocio: 'Profesión / Negocio',
  actividad_economica: 'Profesión / Negocio',
  cobrador: 'Cobrador',
  cobrador_nombre: 'Cobrador',
  prestamo_id: 'Préstamo',
  estado: 'Estado',
  monto_desembolsado: 'Desembolso',
  monto_total_pagar: 'Total a pagar',
  saldo_pendiente: 'Saldo',
  cuota_semanal_base: 'Cuota',
  fecha_desembolso: 'Desembolso',
  fecha_pago: 'Fecha pago',
  monto_pagado: 'Abono',
  fecha_liquidacion: 'Liquidación',
  fecha_vencimiento: 'Vencimiento',
  dias_vencido: 'Días venc.',
  fecha_gestion: 'Gestión',
  motivo: 'Motivo',
  fecha_castigo: 'Castigo',
  monto_perdida: 'Castigado',
  fecha_cierre: 'Cierre',
  monto_efectivo: 'Efectivo',
  transacciones: 'Tx',
  created_at: 'Registro',
  tipo_cobro: 'Tipo',
  efectivo: 'Efectivo',
  nuevo_monto: 'Nuevo monto',
  saldo_anterior: 'Saldo ant.',
  total_pagar: 'Total pagar',
  recibo: 'Recibo',
  hora: 'Hora',
};

const MONEY_KEYS = new Set([
  'monto_desembolsado',
  'monto_total_pagar',
  'saldo_pendiente',
  'cuota_semanal_base',
  'monto_pagado',
  'monto_perdida',
  'monto_efectivo',
  'efectivo',
  'nuevo_monto',
  'saldo_anterior',
  'total_pagar',
  'monto_cobrado',
  'monto',
  'Abono (C$)',
  'Saldo pendiente (C$)',
]);

const HIDDEN = new Set([
  'id',
  'pago_id',
  'prestamo_anterior_id',
  'prestamo_nuevo_id',
  'latitud',
  'longitud',
  'deleted_at',
  'is_synced',
  'fuente',
  'timestamp',
  'archivos',
]);

function labelKey(k) {
  return LABELS[k] || String(k).replace(/_/g, ' ');
}

function esMoney(k, v) {
  if (MONEY_KEYS.has(k)) return true;
  if (typeof v === 'number' && /monto|saldo|cuota|efectivo|pagar|cobrado|perdida/i.test(k)) return true;
  return false;
}

function cell(k, v) {
  if (v == null || v === '') return '—';
  if (typeof v === 'boolean') return v ? 'Sí' : 'No';
  if (esMoney(k, v)) return fmt(v);
  if (typeof v === 'object') {
    if (Array.isArray(v)) return v.join(', ');
    return JSON.stringify(v);
  }
  const s = String(v);
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 16).replace('T', ' ');
  return s;
}

function pickCols(rows) {
  if (!rows?.length) return [];
  const keys = Object.keys(rows[0]).filter((k) => !HIDDEN.has(k));
  const preferred = [
    'codigo_cliente',
    'codigo',
    'nombre_completo',
    'cliente',
    'cedula',
    'telefono',
    'direccion',
    'profesion_negocio',
    'actividad_economica',
    'cobrador',
    'cobrador_nombre',
    'fecha_pago',
    'fecha_desembolso',
    'monto_pagado',
    'monto_desembolsado',
    'saldo_pendiente',
    'monto_total_pagar',
    'estado',
    'tipo_cobro',
  ];
  const ordered = [
    ...preferred.filter((k) => keys.includes(k)),
    ...keys.filter((k) => !preferred.includes(k)),
  ];
  return ordered.slice(0, 10).map((key) => ({ key, label: labelKey(key) }));
}

const TITLE_KEYS = [
  'nombre_completo',
  'cliente',
  'cobrador',
  'cobrador_nombre',
  'motivo',
];
const CODE_KEYS = ['codigo_cliente', 'codigo'];
const BADGE_KEYS = ['estado', 'tipo_cobro'];

function mapFilas(rows, cols) {
  return (rows || []).map((r, i) => {
    const fields = cols.map((c) => ({
      key: c.key,
      label: c.label,
      value: cell(c.key, r[c.key]),
      money: esMoney(c.key, r[c.key]),
    }));
    const titulo =
      fields.find((f) => TITLE_KEYS.includes(f.key) && f.value !== '—')?.value ||
      fields[0]?.value ||
      `Fila ${i + 1}`;
    const codigo = fields.find((f) => CODE_KEYS.includes(f.key))?.value;
    const badge = fields.find((f) => BADGE_KEYS.includes(f.key) && f.value !== '—');
    const detalle = fields.filter(
      (f) => !TITLE_KEYS.includes(f.key) && !CODE_KEYS.includes(f.key) && f.key !== badge?.key
    );
    return {
      id: String(r.id || r.pago_id || r.prestamo_id || i),
      titulo,
      codigo: codigo && codigo !== '—' ? codigo : null,
      badge: badge ? badge.value : null,
      fields: detalle,
      cells: fields.map((f) => f.value),
      raw: r,
    };
  });
}

function kpisFromObject(obj) {
  if (!obj || typeof obj !== 'object') return [];
  return Object.entries(obj)
    .filter(([k, v]) => !HIDDEN.has(k) && v != null && typeof v !== 'object')
    .slice(0, 8)
    .map(([k, v]) => ({
      label: labelKey(k),
      value:
        esMoney(k, v) || /monto|saldo|efectivo|interes|colocado|pagar|cobrado|perdida/i.test(k)
          ? fmt(v)
          : String(v),
    }));
}

function seccionTabla(titulo, rows) {
  const list = Array.isArray(rows) ? rows : [];
  const cols = pickCols(list);
  const total = list.length;
  const slice = list.slice(0, MAX_PREVIEW);
  return {
    titulo,
    columnas: cols,
    filas: mapFilas(slice, cols),
    total,
    truncado: total > MAX_PREVIEW,
  };
}

function periodoTexto(data, periodo) {
  if (data?.corte) return `Corte al ${formatoFechaReporte(data.corte)}`;
  if (data?.fecha) return String(data.fecha).slice(0, 10);
  const p = data?.periodo || periodo;
  if (p?.desde || p?.hasta) return formatoPeriodoReporte(p);
  return '';
}

/**
 * Unifica payloads de reportes (admin/contador) para la vista previa.
 */
export function armarVistaReporte({ reporteMeta, data, periodo, cliente } = {}) {
  const titulo = reporteMeta?.titulo || data?.tipo || 'Reporte';
  const periodoLabel = periodoTexto(data, periodo);
  const secciones = [];
  let kpis = [];

  const key = reporteMeta?.key || reporteMeta?.exportDirecto;

  if (key === 'operaciones-dia' || data?.pagos || data?.renovaciones) {
    kpis = [
      { label: 'Pagos', value: String(data?.pagos?.length || 0) },
      { label: 'Renovaciones', value: String(data?.renovaciones?.length || 0) },
      { label: 'Desembolsos', value: String(data?.desembolsos?.length || 0) },
      { label: 'Cierres', value: String(data?.cierres?.length || 0) },
    ];
    if (data?.pagos?.length) secciones.push(seccionTabla('Pagos / cobros', data.pagos));
    if (data?.renovaciones?.length) secciones.push(seccionTabla('Renovaciones', data.renovaciones));
    if (data?.desembolsos?.length) secciones.push(seccionTabla('Desembolsos nuevos', data.desembolsos));
    if (data?.cierres?.length) secciones.push(seccionTabla('Cierres de caja', data.cierres));
  } else if (key === 'abonos-cuotas' || data?.pagos) {
    const pagos = data.pagos || [];
    const totalAbono = pagos.reduce((s, p) => s + Number(p.monto_pagado || 0), 0);
    kpis = [
      { label: 'Abonos', value: String(pagos.length) },
      { label: 'Total cobrado', value: fmt(totalAbono) },
      { label: 'Clientes', value: String(data.clientes?.length || 0) },
    ];
    secciones.push(seccionTabla('Abonos del período', pagos));
  } else if (key === 'estado-cuenta' || data?.cliente || data?.prestamo) {
    const cli = data.cliente || cliente || {};
    kpis = [
      { label: 'Cliente', value: cli.nombre_completo || cli.nombre || '—' },
      { label: 'Saldo', value: fmt(data.prestamo?.saldo_pendiente ?? data.saldo_pendiente) },
      { label: 'Estado', value: String(data.prestamo?.estado || data.estado || '—') },
    ];
    if (data.cuotas?.length) secciones.push(seccionTabla('Cuotas', data.cuotas));
    if (data.pagos?.length) secciones.push(seccionTabla('Pagos', data.pagos));
    if (data.movimientos?.length) secciones.push(seccionTabla('Movimientos', data.movimientos));
  } else if (key === 'diario-cobros' || data?.lineas || data?.reportes) {
    const lineas =
      data.lineas ||
      (data.reportes || []).flatMap((r) => r.lineas || []);
    kpis = kpisFromObject(data.resumen || data.totales || {});
    if (!kpis.length) {
      kpis = [{ label: 'Líneas', value: String(lineas.length) }];
    }
    secciones.push(seccionTabla('Diario de cobros', lineas));
  } else if (key === 'cartera-importacion') {
    const prestamos = data.prestamos || data.filas || data.rows || [];
    const garantias = data.garantias || [];
    kpis = [
      { label: 'Préstamos', value: String(prestamos.length) },
      { label: 'Garantías', value: String(garantias.length) },
    ];
    if (prestamos.length) secciones.push(seccionTabla('Préstamos (muestra)', prestamos));
    if (garantias.length) secciones.push(seccionTabla('Garantías (muestra)', garantias));
  } else {
    kpis = [
      ...kpisFromObject(data?.datos),
      ...kpisFromObject(data?.resumen),
      ...kpisFromObject(data?.caja),
    ];
    if (data?.filas?.length) secciones.push(seccionTabla('Detalle', data.filas));
    if (data?.detallePorCobrador?.length) {
      secciones.push(seccionTabla('Por cobrador', data.detallePorCobrador));
    }
    if (data?.porMotivo?.length) secciones.push(seccionTabla('Por motivo', data.porMotivo));
    if (data?.porEstado?.length) secciones.push(seccionTabla('Por estado', data.porEstado));
    if (data?.detalles?.riesgoAlto?.length) {
      secciones.push(seccionTabla('Riesgo alto', data.detalles.riesgoAlto));
    }
    if (data?.detalles?.riesgoMedio?.length) {
      secciones.push(seccionTabla('Riesgo medio', data.detalles.riesgoMedio));
    }
  }

  if (!secciones.length && !kpis.length) {
    kpis = [{ label: 'Estado', value: 'Sin filas para mostrar' }];
  }

  const totalFilas = secciones.reduce((s, sec) => s + (sec.total || 0), 0);

  return {
    titulo,
    periodoLabel,
    fuente: data?.fuente || 'nube',
    kpis,
    secciones,
    totalFilas,
    raw: data,
    reporteMeta,
    periodo,
    cliente,
  };
}

export { MAX_PREVIEW };
