import { adminGetReporte } from './adminCloud';
import { PERIODO_HISTORICO } from '../utils/periodoReporte';

const PERIODO_TOTAL = PERIODO_HISTORICO;

/**
 * Reportes admin/contador: solo nube (TiDB).
 * Sin internet o error de API → no se arman datos locales (no sirven en esos roles).
 */
export const obtenerReporte = async (tipo, periodo = PERIODO_TOTAL) => {
  const cloud = await adminGetReporte(tipo, periodo);
  if (cloud?.success && cloud.data) return { ...cloud.data, fuente: 'nube' };
  if (cloud?.offline) {
    return {
      error:
        cloud.message ||
        'Sin conexión: los reportes requieren internet. Conéctese e intente de nuevo.',
    };
  }
  return {
    error: cloud?.message || 'No se pudo obtener el reporte del servidor',
  };
};

/** periodo: 'rango' pide fechas | 'ninguno' es instantáneo (corte actual) */
export const LISTA_REPORTES = [
  {
    key: 'colocacion',
    titulo: 'Colocación',
    icon: 'chart-bar',
    iconColor: '#1E6DB7',
    iconBg: '#dbeafe',
    desc: 'Desembolsos e interés generado',
    periodo: 'rango',
    periodoDefecto: 'mes-actual',
  },
  {
    key: 'recuperacion',
    titulo: 'Recuperación',
    icon: 'coins',
    iconColor: '#16a34a',
    iconBg: '#dcfce7',
    desc: 'Pagos recibidos por período',
    periodo: 'rango',
    periodoDefecto: 'mes-actual',
  },
  {
    key: 'abonos-cuotas',
    titulo: 'Abonos y cuotas',
    icon: 'receipt',
    iconColor: '#0f766e',
    iconBg: '#ccfbf1',
    desc: 'Cobros por día, mes o rango con cada cuota y saldo por cliente',
    periodo: 'rango',
    periodoDefecto: 'hoy',
    exportDirecto: 'abonos-cuotas',
  },
  {
    key: 'diario-cobros',
    titulo: 'Diario contable de cobros',
    icon: 'book',
    iconColor: '#7c3aed',
    iconBg: '#ede9fe',
    desc: 'Libro auxiliar diario (NI): montos, tipos, saldos, vencimiento y cierres de caja',
    periodo: 'rango',
    periodoDefecto: 'hoy',
    exportDirecto: 'diario-cobros',
  },
  {
    key: 'operaciones-dia',
    titulo: 'Operaciones del día',
    icon: 'clipboard-list',
    iconColor: '#0369a1',
    iconBg: '#e0f2fe',
    desc: 'Pagos, renovaciones, desembolsos y cierres — consulte y exporte Excel/PDF en el teléfono',
    periodo: 'rango',
    periodoDefecto: 'hoy',
    exportDirecto: 'operaciones-dia',
    unSoloDia: true,
  },
  {
    key: 'estado-cuenta',
    titulo: 'Estado de cuenta',
    icon: 'file-invoice-dollar',
    iconColor: '#0891b2',
    iconBg: '#cffafe',
    desc: 'Cuotas, abonos y saldo de un cliente',
    periodo: 'cliente',
    exportDirecto: 'estado-cuenta',
  },
  {
    key: 'cartera',
    titulo: 'Cartera activa',
    icon: 'wallet',
    iconColor: '#15803d',
    iconBg: '#dcfce7',
    desc: 'Corte de cartera a una fecha (hoy o histórica; no incluye días posteriores)',
    periodo: 'rango',
    periodoDefecto: 'hoy',
    unSoloDia: true,
    etiquetaFecha: 'Fecha de corte',
  },
  {
    key: 'riesgo',
    titulo: 'Morosidad / riesgo',
    icon: 'exclamation-triangle',
    iconColor: '#ea580c',
    iconBg: '#ffedd5',
    desc: 'Situación actual de morosidad',
    periodo: 'ninguno',
  },
  {
    key: 'vencidos',
    titulo: 'Préstamos vencidos',
    icon: 'calendar-times',
    iconColor: '#dc2626',
    iconBg: '#fee2e2',
    desc: 'Créditos activos con plazo cumplido (corte Nicaragua)',
    periodo: 'ninguno',
  },
  {
    key: 'perdidas',
    titulo: 'Castigos a pérdida',
    icon: 'ban',
    iconColor: '#E52329',
    iconBg: '#fee2e2',
    desc: 'Saldos dados de baja por decisión administrativa',
    periodo: 'rango',
    periodoDefecto: 'mes-actual',
  },
  {
    key: 'cobradores',
    titulo: 'Desempeño cobradores',
    icon: 'user-check',
    iconColor: '#1d4ed8',
    iconBg: '#dbeafe',
    desc: 'Cobros vs gestiones no pago',
    periodo: 'rango',
    periodoDefecto: 'mes-actual',
  },
  {
    key: 'liquidaciones',
    titulo: 'Préstamos liquidados',
    icon: 'check-double',
    iconColor: '#059669',
    iconBg: '#d1fae5',
    desc: 'Deudas canceladas en el período',
    periodo: 'rango',
    periodoDefecto: 'mes-actual',
  },
  {
    key: 'gestiones',
    titulo: 'Gestiones no pago',
    icon: 'phone-slash',
    iconColor: '#c2410c',
    iconBg: '#ffedd5',
    desc: 'Visitas sin cobro por motivo',
    periodo: 'rango',
    periodoDefecto: 'mes-actual',
  },
  {
    key: 'clientes-nuevos',
    titulo: 'Clientes nuevos',
    icon: 'user-plus',
    iconColor: '#8b5cf6',
    iconBg: '#f3e8ff',
    desc: 'Altas en el período',
    periodo: 'rango',
    periodoDefecto: 'mes-actual',
  },
  {
    key: 'arqueo',
    titulo: 'Arqueo de caja',
    icon: 'lock',
    iconColor: '#475569',
    iconBg: '#e2e8f0',
    desc: 'Cierres diarios por cobrador',
    periodo: 'rango',
    periodoDefecto: 'hoy',
  },
  {
    key: 'cartera-importacion',
    titulo: 'Cartera para reimportación',
    icon: 'file-export',
    iconColor: '#0f766e',
    iconBg: '#ccfbf1',
    desc: 'Excel compatible con carga masiva (préstamos + garantías)',
    periodo: 'ninguno',
    exportDirecto: 'cartera-importacion',
  },
];

export { exportarReporteExcel } from './exportReporteExcel';

/** @deprecated Use exportarReporteExcel */
export const exportarReporteCSV = async (reporteData, nombreArchivo) => {
  const { exportarReporteExcel } = await import('./exportReporteExcel');
  const xlsName = (nombreArchivo || 'reporte.csv').replace(/\.csv$/i, '.xlsx');
  return exportarReporteExcel(reporteData, xlsName);
};
