import { useCallback, useState } from 'react';
import { Alert } from 'react-native';
import { LISTA_REPORTES, obtenerReporte, exportarReporteExcel } from '../services/reporteria';
import { compartirReporteWhatsApp } from '../services/whatsapp';
import { PERIODO_HISTORICO } from '../utils/periodoReporte';
import { nombreArchivoReporte } from '../utils/nombreArchivoReporte';
import {
  adminExportCarteraImportacion,
  adminGetPagosDetalleDia,
  adminGetEstadoCuentaCliente,
  adminGetReporte,
} from '../services/adminCloud';
import { exportarCarteraReimportacionExcel } from '../services/exportCarteraReimportacion';
import { exportarAbonosCuotasExcel } from '../services/exportAbonosExcel';
import { exportarDiarioContableExcel } from '../services/exportDiarioContableExcel';
import { exportarEstadoCuentaExcel } from '../services/exportEstadoCuenta';
import { exportarOperacionesDiaArchivoLocal } from '../services/exportOperacionesDiaExcel';
import { exportarReportePdfLocal } from '../services/exportReportePdf';

/**
 * Carga datos en nube → previsualiza → Excel/PDF en el teléfono.
 */
export function useExportarReporte({ prefijoWhatsApp = 'Enviar' } = {}) {
  const [cargando, setCargando] = useState(false);
  const [exportando, setExportando] = useState(false);
  const [repModal, setRepModal] = useState(null);
  const [repModalCliente, setRepModalCliente] = useState(null);
  const [preview, setPreview] = useState(null);

  const cargarDatos = useCallback(async (rep, periodo, cliente) => {
    if (rep.exportDirecto === 'cartera-importacion') {
      const res = await adminExportCarteraImportacion();
      if (!res.success) throw new Error(res.message || 'No se pudo obtener la cartera');
      return { data: res.data || res, periodo };
    }
    if (rep.exportDirecto === 'abonos-cuotas') {
      const res = await adminGetPagosDetalleDia({
        desde: periodo.desde,
        hasta: periodo.hasta,
      });
      if (!res.success) throw new Error(res.message || 'No se pudo obtener abonos');
      if (!res.pagos?.length) {
        const err = new Error('No hay abonos en el período seleccionado.');
        err.code = 'sin_datos';
        throw err;
      }
      return { data: { ...res, desde: periodo.desde, hasta: periodo.hasta }, periodo };
    }
    if (rep.exportDirecto === 'diario-cobros') {
      const data = await obtenerReporte('diario-cobros', periodo);
      if (data.error) throw new Error(data.error);
      const tieneLineas = data.lineas?.length || data.reportes?.some((r) => r.lineas?.length);
      if (!tieneLineas) {
        const err = new Error('No hay cobros en el día o período seleccionado.');
        err.code = 'sin_datos';
        throw err;
      }
      return { data, periodo };
    }
    if (rep.exportDirecto === 'operaciones-dia') {
      const fecha = periodo?.desde || periodo?.hasta;
      if (!fecha) throw new Error('Seleccione la fecha del día');
      if (periodo?.desde && periodo?.hasta && periodo.desde !== periodo.hasta) {
        const err = new Error(
          'Este reporte es por día. Use la misma fecha en Desde y Hasta (o elija Hoy).'
        );
        err.code = 'periodo';
        throw err;
      }
      const res = await adminGetReporte('operaciones-dia', {
        fecha,
        desde: fecha,
        hasta: fecha,
      });
      if (!res?.success) throw new Error(res?.message || 'No se pudo obtener operaciones del día');
      const data = { ...(res.data || {}), fecha };
      const sinOps =
        !data?.pagos?.length &&
        !data?.desembolsos?.length &&
        !data?.renovaciones?.length &&
        !data?.cierres?.length;
      if (sinOps) {
        const err = new Error(`No hay operaciones registradas el ${fecha}.`);
        err.code = 'sin_datos';
        throw err;
      }
      return { data, periodo: { desde: fecha, hasta: fecha } };
    }
    if (rep.exportDirecto === 'estado-cuenta') {
      if (!cliente?.id) throw new Error('Seleccione un cliente');
      const res = await adminGetEstadoCuentaCliente(cliente.id);
      if (!res.success) throw new Error(res.message || 'No se pudo obtener el estado de cuenta');
      return { data: res.data || res, periodo, cliente };
    }
    const data = await obtenerReporte(rep.key, periodo);
    if (data.error) throw new Error(data.error);
    return { data, periodo };
  }, []);

  const abrirPreview = useCallback(
    async (rep, periodo, cliente) => {
      setCargando(true);
      setRepModal(null);
      setRepModalCliente(null);
      try {
        const packed = await cargarDatos(rep, periodo, cliente);
        setPreview({
          reporteMeta: rep,
          data: packed.data,
          periodo: packed.periodo,
          cliente: packed.cliente || cliente || null,
        });
      } catch (e) {
        if (e.code === 'sin_datos' || e.code === 'periodo') {
          Alert.alert(e.code === 'sin_datos' ? 'Sin datos' : 'Período', e.message);
        } else {
          Alert.alert('Error', e.message || 'No se pudo cargar el reporte');
        }
      } finally {
        setCargando(false);
      }
    },
    [cargarDatos]
  );

  const cerrarPreview = useCallback(() => {
    if (!exportando) setPreview(null);
  }, [exportando]);

  const exportarDesdePreview = useCallback(
    async (formato) => {
      if (!preview?.reporteMeta || !preview?.data) return;
      const rep = preview.reporteMeta;
      const data = preview.data;
      const periodo = preview.periodo;
      const cliente = preview.cliente;
      const fmt = String(formato || 'excel').toLowerCase() === 'pdf' ? 'pdf' : 'excel';
      const nombre = nombreArchivoReporte({
        reporteMeta: rep,
        periodo,
        cliente,
        extension: fmt === 'pdf' ? 'pdf' : 'xlsx',
      });

      setExportando(true);
      try {
        if (fmt === 'pdf') {
          const out = await exportarReportePdfLocal({
            reporteMeta: rep,
            data,
            periodo,
            cliente,
            nombreArchivo: nombre,
          });
          if (!out.success) throw new Error(out.error || 'Error al generar PDF');
          return;
        }

        if (rep.exportDirecto === 'cartera-importacion') {
          await exportarCarteraReimportacionExcel(data || {}, nombre);
          return;
        }
        if (rep.exportDirecto === 'abonos-cuotas') {
          await exportarAbonosCuotasExcel(data, nombre);
          return;
        }
        if (rep.exportDirecto === 'diario-cobros') {
          const xls = await exportarDiarioContableExcel(data, nombre);
          if (!xls.success) throw new Error(xls.error || 'Error al generar Excel');
          await compartirReporteWhatsApp(
            xls.fileUri,
            `${prefijoWhatsApp} ${rep.titulo} — Credi Crece`
          );
          return;
        }
        if (rep.exportDirecto === 'operaciones-dia') {
          const out = await exportarOperacionesDiaArchivoLocal(data, 'excel', rep);
          if (!out.success) throw new Error(out.error || 'Error al generar Excel');
          return;
        }
        if (rep.exportDirecto === 'estado-cuenta') {
          const payload =
            data?.cliente || data?.prestamo_activo
              ? data
              : { ...(data || {}), cliente: data?.cliente || cliente };
          await exportarEstadoCuentaExcel(payload, nombre);
          return;
        }
        const xls = await exportarReporteExcel(data, nombre);
        if (!xls.success) throw new Error(xls.error || 'Error al generar Excel');
        await compartirReporteWhatsApp(
          xls.fileUri,
          `${prefijoWhatsApp} ${rep.titulo} — Credi Crece`
        );
      } catch (e) {
        Alert.alert('Error', e.message || 'No se pudo generar el archivo');
      } finally {
        setExportando(false);
      }
    },
    [preview, prefijoWhatsApp]
  );

  const solicitarExportar = useCallback(
    (rep) => {
      if (rep.periodo === 'cliente') {
        setRepModalCliente(rep);
        return;
      }
      if (rep.periodo === 'ninguno') {
        void abrirPreview(rep, PERIODO_HISTORICO);
        return;
      }
      setRepModal(rep);
    },
    [abrirPreview]
  );

  const confirmarPeriodo = useCallback(
    (periodo) => {
      if (!repModal) return;
      void abrirPreview(repModal, periodo);
    },
    [repModal, abrirPreview]
  );

  const confirmarCliente = useCallback(
    (cliente) => {
      if (!repModalCliente) return;
      void abrirPreview(repModalCliente, PERIODO_HISTORICO, cliente);
    },
    [repModalCliente, abrirPreview]
  );

  const cancelarPeriodo = useCallback(() => {
    if (!cargando && !exportando) {
      setRepModal(null);
      setRepModalCliente(null);
    }
  }, [cargando, exportando]);

  return {
    exportando: exportando || cargando,
    cargando,
    exportandoArchivo: exportando,
    repModal,
    repModalCliente,
    preview,
    solicitarExportar,
    confirmarPeriodo,
    confirmarCliente,
    cancelarPeriodo,
    cerrarPreview,
    exportarExcel: () => exportarDesdePreview('excel'),
    exportarPdf: () => exportarDesdePreview('pdf'),
    lista: LISTA_REPORTES,
  };
}
