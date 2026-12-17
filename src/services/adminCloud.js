import axios from 'axios';
import { getApiBaseUrl } from '../config/apiBase';
import {
  adjuntarOperadorAxios,
  esCuentaInactivaResponse,
  headersConOperador,
  inyectarOperadorEnPayload,
  mensajeCuentaInactiva,
  precargarOperadorId,
  resolverOperadorIdSync,
  urlConOperador,
} from './httpOperador';
import { useAuthStore } from '../store/useAuthStore';
import { armarReciboConVencimiento, calcularVencimientoRecibo } from '../utils/reciboVencimiento';
import { debeSugerirCobroHoy, hoyCalendarioISO } from '../utils/diasCobro';
import { etiquetaVisitaDesdePago, esLiquidacionVisita } from '../utils/visitaEtiquetas';
import { montoCobroDelDia, cuotaDesdeFilaAgenda } from '../utils/cuotasCalendario';
import { capMontoAlSaldo } from '../utils/finanzas';
import { probeApiHealth } from '../utils/apiHealth';

const api = axios.create({
  baseURL: getApiBaseUrl(),
  timeout: 20000,
  headers: { 'Content-Type': 'application/json' },
});
adjuntarOperadorAxios(api);

async function ensureOnline() {
  const probe = await probeApiHealth({ timeout: 15000, retries: 2 });
  return probe.online;
}

const MSG_SIN_OPERADOR =
  'No se identificó su usuario. Cierre sesión y entre de nuevo con internet.';

const requireOnline = async (fn) => {
  if (!(await ensureOnline())) {
    return { success: false, offline: true, message: 'No se pudo contactar el servidor (credi-crece-api-2026.vercel.app). Espere unos segundos y deslice para actualizar.' };
  }
  try {
    return await fn();
  } catch (e) {
    if (esCuentaInactivaResponse(e)) {
      useAuthStore.getState().cerrarSesion();
      return { success: false, code: 'cuenta_inactiva', message: mensajeCuentaInactiva(e) };
    }
    const status = e.response?.status;
    const url = e.config?.url || '';
    const data = e.response?.data;
    let msg = typeof data === 'object' && data?.message
      ? data.message
      : typeof data === 'string' && data.length < 200
        ? data
        : e.message;
    if (status === 404 && url.includes('carga-masiva')) {
      msg =
        'El API no tiene carga masiva (servidor viejo). En la PC: cd backend && npm start, y reinicie.';
    } else if (status === 404 && url.includes('recibo-fisico')) {
      msg =
        'El API en produccion no tiene la ruta de recibo fisico. Despliegue el backend actualizado en Vercel (o reinicie npm start en local).';
    } else if (status === 404 && url.includes('diario-cobros')) {
      msg =
        'El API en credi-crece-api-2026.vercel.app aún no tiene el diario contable. Suba el backend a GitHub (delveraz/credi-crece-api-2026) y redespliegue en Vercel.';
    } else if (status === 404) {
      msg = 'Ruta no encontrada en el servidor. Reinicie el backend (npm start) o despliegue en Vercel.';
    }
    return {
      success: false,
      message: msg || 'Error de servidor',
      status,
    };
  }
};

const requireOnlineEscritura = async (fn) => {
  await precargarOperadorId();
  const oid = resolverOperadorIdSync();
  if (!oid) {
    return { success: false, message: MSG_SIN_OPERADOR };
  }
  return requireOnline(() => fn(oid));
};

const apiPost = (url, data, config = {}) => (oid) =>
  api
    .post(
      urlConOperador(url, oid),
      inyectarOperadorEnPayload(data, oid),
      headersConOperador(oid, config)
    )
    .then((r) => r.data);

const apiPut = (url, data, config = {}) => (oid) =>
  api
    .put(
      urlConOperador(url, oid),
      inyectarOperadorEnPayload(data, oid),
      headersConOperador(oid, config)
    )
    .then((r) => r.data);

const apiDelete = (url, config = {}) => (oid) =>
  api.delete(urlConOperador(url, oid), headersConOperador(oid, config)).then((r) => r.data);

export const adminGetCumplimientoRuta = (params = {}) =>
  requireOnline(() =>
    api
      .get('/admin/cumplimiento-ruta', { params, timeout: params.cobrador_id ? 30000 : 20000 })
      .then((r) => r.data)
  );

/** Resumen rapido (sin listado de visitas). */
export const adminGetCumplimientoResumen = (fecha, extras = {}) =>
  adminGetCumplimientoRuta({ fecha, detalle: 0, ...extras });

/** Detalle de un cobrador al expandir tarjeta. Pasar { gps: 1 } para cumplimiento GPS. */
export const adminGetCumplimientoDetalle = (fecha, cobrador_id, extras = {}) =>
  adminGetCumplimientoRuta({ fecha, cobrador_id, ...extras });

export const adminReabrirCierreDia = (cobrador_id, fecha) =>
  requireOnlineEscritura(apiPost('/admin/cierre-caja/reabrir', { cobrador_id, fecha }));

/** Admin cierra caja olvidada de un cobrador (hoy o dias anteriores). */
export const adminCerrarCierreDia = (cobrador_id, fecha, extras = {}) =>
  requireOnlineEscritura(
    apiPost('/admin/cierre-caja/cerrar', {
      cobrador_id,
      fecha,
      monto_efectivo: extras.monto_efectivo,
      transacciones: extras.transacciones,
      observaciones: extras.observaciones,
    })
  );

export const adminGetKpis = () => requireOnline(() => api.get('/admin/kpis').then((r) => r.data));
export const adminGetReporte = (tipo, params = {}) =>
  requireOnline(() =>
    api
      .get(`/admin/reportes/${tipo}`, {
        params,
        timeout: params?.archivos ? 90000 : 20000,
      })
      .then((r) => r.data)
  );
export const adminGetClientes = (cobrador_id) =>
  requireOnline(() => api.get('/admin/clientes', { params: cobrador_id ? { cobrador_id } : {} }).then((r) => r.data));
export const adminCreateCliente = (data) => requireOnlineEscritura(apiPost('/admin/clientes', data));
export const adminUpdateCliente = (id, data) =>
  requireOnlineEscritura(apiPut(`/admin/clientes/${id}`, data));

export const adminPatchReciboFisico = (prestamoId, numero_recibo_fisico) =>
  requireOnlineEscritura(apiPut(`/admin/prestamos/${prestamoId}/recibo-fisico`, { numero_recibo_fisico }));
export const adminAsignarClienteCobrador = (id, cobrador_id) =>
  requireOnlineEscritura(apiPut(`/admin/clientes/${id}/cobrador`, { cobrador_id }));
export const adminGetPrestamos = () => requireOnline(() => api.get('/admin/prestamos').then((r) => r.data));
export const adminAplicarProrroga = (body) =>
  requireOnlineEscritura(apiPost('/admin/prorrogas', body));
/** Negociación admin: prórroga y/o perdón de saldo (nuevo_saldo / monto_perdonado). */
export const adminNegociarCredito = (body) =>
  requireOnlineEscritura(apiPost('/admin/negociacion-credito', body));
/** Corrige plazo base y semanas de prórroga mal marcadas. */
export const adminCorregirPlazoProrroga = (prestamoId, body) =>
  requireOnlineEscritura(
    apiPost(`/admin/prestamos/${prestamoId}/corregir-plazo-prorroga`, {
      ...body,
      prestamo_id: prestamoId,
    })
  );
export const adminCastigarPerdida = (prestamoId, body) =>
  requireOnlineEscritura(apiPost(`/admin/prestamos/${prestamoId}/castigo-perdida`, body));
export const adminExportCarteraImportacion = () =>
  requireOnline(() => api.get('/admin/export/cartera-importacion').then((r) => r.data));
export const adminUpdatePrestamoFrecuencia = (id, payload) => {
  const body = Array.isArray(payload)
    ? { dias_de_cobro: payload }
    : {
        dias_de_cobro: payload?.dias_de_cobro,
        tipo_frecuencia: payload?.tipo_frecuencia,
        dias_mes: payload?.dias_mes,
        periodicidad: payload?.periodicidad,
      };
  return requireOnlineEscritura(apiPut(`/admin/prestamos/${id}/frecuencia`, body));
};
export const adminCreatePrestamo = (data) => requireOnlineEscritura(apiPost('/admin/prestamos', data));
export const adminRenovacion = (data) => requireOnlineEscritura(apiPost('/admin/renovaciones', data));
export const adminListRenovacionesRecientes = (params = {}) =>
  requireOnline(() => api.get('/admin/renovaciones/recientes', { params }).then((r) => r.data));
export const adminRevertirRenovacion = (prestamoNuevoId, body = {}) =>
  requireOnlineEscritura(apiPost(`/admin/renovaciones/${prestamoNuevoId}/revertir`, body));
export const adminCorregirRenovacion = (prestamoNuevoId, body = {}) =>
  requireOnlineEscritura(apiPost(`/admin/renovaciones/${prestamoNuevoId}/corregir`, body));
export const adminListPrestamosNuevosRecientes = (params = {}) =>
  requireOnline(() => api.get('/admin/prestamos/nuevos-recientes', { params }).then((r) => r.data));
export const adminCorregirPrestamo = (prestamoId, body = {}) =>
  requireOnlineEscritura(apiPost(`/admin/prestamos/${prestamoId}/corregir`, body));
export const adminGetPagosDelDia = (params = {}) =>
  requireOnline(() => api.get('/admin/pagos', { params }).then((r) => r.data));
export const adminGetAvisosCobros = (params = {}) =>
  requireOnline(() => api.get('/admin/avisos-cobros', { params }).then((r) => r.data));
export const adminGetPagosDetalleDia = (params = {}) =>
  requireOnline(() => api.get('/admin/pagos/detalle', { params }).then((r) => r.data));
export const adminGetEstadoCuentaCliente = (clienteId) =>
  requireOnline(() => api.get(`/admin/clientes/${clienteId}/estado-cuenta`).then((r) => r.data));
export const adminUpdatePago = (id, data) =>
  requireOnlineEscritura(apiPut(`/admin/pagos/${id}`, data));

export const adminDeletePago = (id) =>
  requireOnlineEscritura(apiDelete(`/admin/pagos/${id}`));
export const adminGetSolicitudesCorreccion = (params = {}) =>
  requireOnline(() => api.get('/admin/solicitudes-correccion', { params }).then((r) => r.data));
export const adminGetRutas = () => requireOnline(() => api.get('/admin/rutas').then((r) => r.data));
export const adminGetCobradores = (opts = {}) =>
  requireOnline(() =>
    api.get('/admin/cobradores', { params: opts.todos ? { todos: 1 } : {} }).then((r) => r.data)
  );
export const adminCreateCobrador = (data) => requireOnlineEscritura(apiPost('/admin/cobradores', data));
export const adminUpdateCobrador = (id, data) =>
  requireOnlineEscritura(apiPut(`/admin/cobradores/${id}`, data));
export const adminAsignarCobrador = (rutaId, cobrador_id) =>
  requireOnlineEscritura(apiPut(`/admin/rutas/${rutaId}/cobrador`, { cobrador_id }));
export const adminAgregarClienteRuta = (rutaId, cliente_id, orden_visita) =>
  requireOnlineEscritura(apiPost(`/admin/rutas/${rutaId}/clientes`, { cliente_id, orden_visita }));
export const adminCrearRuta = (data) => requireOnlineEscritura(apiPost('/admin/rutas', data));
export const adminGetPermisos = () => requireOnline(() => api.get('/admin/permisos').then((r) => r.data));
export const adminSetPermisos = (permisos) =>
  requireOnlineEscritura(apiPut('/admin/permisos', { permisos }));
export const adminGetParametrosFinancieros = () =>
  requireOnline(() => api.get('/admin/parametros-financieros').then((r) => r.data));
export const adminSetParametrosFinancieros = (data) =>
  requireOnlineEscritura(apiPut('/admin/parametros-financieros', data));
export const adminGetContadores = (opts = {}) =>
  requireOnline(() =>
    api.get('/admin/contadores', { params: opts.todos ? { todos: 1 } : {} }).then((r) => r.data)
  );
export const adminCreateContador = (data) => requireOnlineEscritura(apiPost('/admin/contadores', data));
export const adminUpdateContador = (id, data) =>
  requireOnlineEscritura(apiPut(`/admin/contadores/${id}`, data));
export const adminGetSupervisores = (opts = {}) =>
  requireOnline(() =>
    api.get('/admin/supervisores', { params: opts.todos ? { todos: 1 } : {} }).then((r) => r.data)
  );
export const adminCreateSupervisor = (data) =>
  requireOnlineEscritura(apiPost('/admin/supervisores', data));
export const adminUpdateSupervisor = (id, data) =>
  requireOnlineEscritura(apiPut(`/admin/supervisores/${id}`, data));
export const adminResetPassword = (id, rol, password) => {
  const enc = encodeURIComponent(id);
  let path = `/admin/cobradores/${enc}/reset-password`;
  if (rol === 'CONTADOR') path = `/admin/contadores/${enc}/reset-password`;
  else if (rol === 'SUPERVISOR') path = `/admin/supervisores/${enc}/reset-password`;
  return requireOnlineEscritura(apiPost(path, password ? { password } : {}));
};
export const adminSyncRutas = () => requireOnlineEscritura(apiPost('/admin/rutas/sync-cobradores', {}));
export const adminOptimizarRuta = (rutaId) =>
  requireOnlineEscritura(apiPut(`/admin/rutas/${rutaId}/optimizar`, {}));

export const adminValidarCargaMasiva = (filas) =>
  requireOnlineEscritura(apiPost('/admin/carga-masiva/validar', { filas }, { timeout: 120000 }));

export const adminImportarCargaMasiva = (filas, opciones = {}) =>
  requireOnlineEscritura(
    apiPost(
      '/admin/carga-masiva/importar',
      { filas, optimizar_rutas: opciones.optimizar_rutas === true },
      { timeout: 300000 }
    )
  );

export const adminValidarCargaMasivaGarantias = (filas) =>
  requireOnlineEscritura(
    apiPost('/admin/carga-masiva-garantias/validar', { filas }, { timeout: 120000 })
  );

export const adminImportarCargaMasivaGarantias = (filas) =>
  requireOnlineEscritura(
    apiPost('/admin/carga-masiva-garantias/importar', { filas }, { timeout: 300000 })
  );

export const adminGetAuditoriaIntegridad = () =>
  requireOnline(() => api.get('/admin/auditoria-integridad', { timeout: 120000 }).then((r) => r.data));

export const adminGetGarantiasPrestamo = (prestamoId) =>
  requireOnline(() => api.get(`/admin/prestamos/${prestamoId}/garantias`).then((r) => r.data));

export const adminAgregarGarantiasPrestamo = (prestamoId, payload) =>
  requireOnlineEscritura(apiPost(`/admin/prestamos/${prestamoId}/garantias`, payload));

/** Modo campo admin: agenda del día directo desde TiDB (sin SQLite). */
export const adminCampoCargarAgenda = ({ adminId, alcance } = {}) =>
  requireOnline(() =>
    api
      .get('/admin/campo/agenda', {
        params: {
          ...(adminId ? { admin_id: adminId } : {}),
          ...(alcance ? { alcance } : {}),
        },
        timeout: 60000,
      })
      .then((r) => r.data)
  );

export const adminCampoGetMiRuta = (adminId) =>
  requireOnline(() => api.get('/admin/campo/mi-ruta', { params: { admin_id: adminId } }).then((r) => r.data));

export const adminCampoAgregarClienteMiRuta = (adminId, clienteId) =>
  requireOnlineEscritura((oid) =>
    apiPost('/admin/campo/mi-ruta/clientes', {
      admin_id: adminId || oid,
      cliente_id: clienteId,
    })(oid)
  );

export const adminCampoQuitarClienteMiRuta = (adminId, clienteId) =>
  requireOnlineEscritura((oid) =>
    apiDelete(`/admin/campo/mi-ruta/clientes/${clienteId}`, {
      params: { admin_id: adminId || oid },
    })(oid)
  );

export const adminCampoOptimizarMiRuta = (adminId) =>
  requireOnlineEscritura((oid) => apiPut('/admin/campo/mi-ruta/optimizar', { admin_id: adminId || oid })(oid));

export const adminCampoResumenCobro = (prestamoId) =>
  requireOnline(() => api.get(`/admin/campo/resumen-cobro/${prestamoId}`).then((r) => r.data));

export const adminCampoRegistrarPago = (body) =>
  requireOnlineEscritura(apiPost('/admin/campo/pago', body, { timeout: 30000 }));

export const adminCampoRegistrarGestion = (body) =>
  requireOnlineEscritura(apiPost('/admin/campo/gestion-no-pago', body, { timeout: 15000 }));

/** Buscar clientes activos fuera del día de cobro (modo campo admin). */
export const adminCampoBuscarClientes = ({ adminId, alcance = 'todos', q = '' } = {}) =>
  requireOnline(() =>
    api
      .get('/admin/campo/buscar-clientes', {
        params: {
          ...(adminId ? { admin_id: adminId } : {}),
          ...(alcance ? { alcance } : {}),
          ...(q != null && String(q).trim() !== '' ? { q: String(q).trim() } : {}),
        },
        timeout: 30000,
      })
      .then((r) => r.data)
  );

function prestamoPorIdMap(prestamos = []) {
  const map = {};
  for (const p of prestamos) {
    if (p?.id) map[p.id] = p;
  }
  return map;
}

function enriquecerConPrestamo(row, prestamo) {
  if (!prestamo) return row;
  return {
    ...row,
    fecha_desembolso: row.fecha_desembolso || prestamo.fecha_desembolso,
    plazo_semanas: row.plazo_semanas ?? prestamo.plazo_semanas,
    dias_de_cobro: row.dias_de_cobro || prestamo.dias_de_cobro,
    periodicidad: row.periodicidad || prestamo.periodicidad,
    saldo_pendiente: row.saldo_pendiente ?? prestamo.saldo_pendiente,
    cuota_semanal_base: row.cuota_semanal_base ?? prestamo.cuota_semanal_base,
    monto_total_pagar: row.monto_total_pagar ?? prestamo.monto_total_pagar,
  };
}

/** Recalcula cuota del día en agenda admin (evita residuos parciales en pantalla). */
function normalizarMontoAgendaItem(item) {
  const pendiente =
    (item.estado_visita === 'pendiente' || !item.estado_visita) &&
    (item.tipo_visita === 'activo' || !item.tipo_visita);
  if (!pendiente) return item;

  const prestamo = {
    cuota_semanal_base: item.cuota_semanal_base,
    dias_de_cobro: item.dias_de_cobro,
    saldo_pendiente: item.saldo_pendiente,
  };
  const cuotaId = String(item.cuota_id || '');
  const cuota =
    cuotaId && !cuotaId.startsWith('visita-') && !cuotaId.startsWith('pago-')
      ? cuotaDesdeFilaAgenda(item)
      : null;
  const monto = capMontoAlSaldo(montoCobroDelDia(cuota, prestamo), item.saldo_pendiente);
  return { ...item, monto_programado: monto, monto_pagado: 0 };
}

/** Mapea respuesta de agenda admin a estado UI de ruta diaria. */
export function mapAgendaAdminCampo(payload) {
  const prestamos = payload?.data?.prestamos || [];
  const porId = prestamoPorIdMap(prestamos);
  const agendaRaw = payload?.data?.agenda || [];
  const pagos = payload?.data?.pagos_hoy || [];
  const estados = {};
  const recibos = {};

  for (const pg of pagos) {
    if (pg.prestamo_id && !porId[pg.prestamo_id]) {
      porId[pg.prestamo_id] = {
        id: pg.prestamo_id,
        fecha_desembolso: pg.fecha_desembolso,
        plazo_semanas: pg.plazo_semanas,
        dias_de_cobro: pg.dias_de_cobro,
        saldo_pendiente: pg.saldo_pendiente,
        estado: pg.estado,
        monto_total_pagar: pg.monto_total_pagar,
      };
    }
  }

  const hoy = hoyCalendarioISO();
  const agendaIds = new Set(agendaRaw.map((i) => i.prestamo_id).filter(Boolean));
  const extrasAgenda = [];

  for (const pg of pagos) {
    if (!pg.prestamo_id || agendaIds.has(pg.prestamo_id)) continue;
    const prestamo = porId[pg.prestamo_id];
    const esLiquidacion = esLiquidacionVisita(pg, prestamo);
    const porAdmin = Number(pg.registrado_por_admin) === 1;
    extrasAgenda.push({
      prestamo_id: pg.prestamo_id,
      cliente_id: pg.cliente_id,
      codigo_cliente: pg.cliente_id,
      nombre_completo: pg.nombre_completo,
      telefono: pg.telefono,
      cuota_id: `pago-${pg.id}`,
      monto_programado: Number(pg.monto_pagado),
      monto_pagado: Number(pg.monto_pagado),
      fecha_programada: hoy,
      estado_cuota: 'Pagada',
      tipo_visita: esLiquidacion ? 'liquidado' : 'cobrado',
      estado_visita: porAdmin ? 'cobrado_admin' : 'cobrado',
      etiqueta_visita:
        etiquetaVisitaDesdePago(pg, esLiquidacion) || (esLiquidacion ? 'Liquidación' : 'Cobro registrado'),
      saldo_pendiente: esLiquidacion ? 0 : pg.saldo_pendiente,
      estado_prestamo: esLiquidacion ? 'Pagado' : pg.estado,
      fecha_desembolso: pg.fecha_desembolso,
      plazo_semanas: pg.plazo_semanas,
      dias_de_cobro: pg.dias_de_cobro,
      orden_visita: 999,
    });
    agendaIds.add(pg.prestamo_id);
  }

  const agenda = [...agendaRaw, ...extrasAgenda]
    .filter((item) => {
      const p = porId[item.prestamo_id];
      const pendiente =
        (item.estado_visita === 'pendiente' || !item.estado_visita) && item.tipo_visita === 'activo';
      if (!pendiente || !p) return true;
      return debeSugerirCobroHoy(
        {
          fecha_desembolso: item.fecha_desembolso || p.fecha_desembolso,
          dias_de_cobro: item.dias_de_cobro || p.dias_de_cobro,
        },
        hoy
      );
    })
    .map((item) => normalizarMontoAgendaItem(enriquecerConPrestamo(item, porId[item.prestamo_id])));

  for (const item of agenda) {
    if (item.prestamo_id && item.estado_visita) {
      estados[item.prestamo_id] = item.estado_visita;
    }
  }

  for (const pg of pagos) {
    if (!pg.prestamo_id || recibos[pg.prestamo_id]) continue;
    const prestamo = porId[pg.prestamo_id];
    const esLiquidacion =
      pg.estado === 'Pagado' ||
      Number(pg.saldo_pendiente || 0) <= 0.01 ||
      prestamo?.estado === 'Pagado' ||
      Number(prestamo?.saldo_pendiente || 0) <= 0.01;
    recibos[pg.prestamo_id] = armarReciboConVencimiento(
      null,
      {
        nombre_completo: pg.nombre_completo,
        telefono: pg.telefono,
        prestamo_id: pg.prestamo_id,
      },
      prestamo,
      {
        pagoId: pg.id,
        monto: Number(pg.monto_pagado),
        prestamoId: pg.prestamo_id,
        saldoRestante: esLiquidacion ? 0 : pg.saldo_pendiente != null ? Number(pg.saldo_pendiente) : null,
        fechaPago: pg.fecha_pago,
        fecha_desembolso: pg.fecha_desembolso || prestamo?.fecha_desembolso,
        plazo_semanas: pg.plazo_semanas ?? prestamo?.plazo_semanas,
        dias_de_cobro: pg.dias_de_cobro || prestamo?.dias_de_cobro,
        periodicidad: pg.periodicidad || prestamo?.periodicidad,
        liquidacion: esLiquidacion,
        // Nombre del cobrador del pago (no del admin que reenvía el comprobante).
        cobrador: pg.cobrador_nombre || pg.cobrador || null,
        is_synced: 1,
        cloudConfirmed: true,
      }
    );
  }

  // Precalcular vencimiento una vez por préstamo (tarjetas de ruta).
  for (const item of agenda) {
    if (!item.prestamo_id) continue;
    const p = porId[item.prestamo_id] || {};
    const merged = {
      ...p,
      fecha_desembolso: item.fecha_desembolso || p.fecha_desembolso,
      plazo_semanas: item.plazo_semanas ?? p.plazo_semanas,
      dias_de_cobro: item.dias_de_cobro || p.dias_de_cobro,
      periodicidad: item.periodicidad || p.periodicidad,
    };
    if (!merged.fecha_vencimiento) {
      merged.fecha_vencimiento = calcularVencimientoRecibo(null, item, merged);
    }
    porId[item.prestamo_id] = merged;
  }

  return { agenda, estados, recibos, prestamos, prestamosPorId: porId, serverTime: payload?.serverTime };
}

/** Respaldo .sql completo de TiDB (estructura + datos). */
export const adminDescargarRespaldoSql = () =>
  requireOnline(async () => {
    try {
      const res = await api.get('/admin/respaldo-sql', {
        responseType: 'text',
        timeout: 120000,
        transformResponse: [(data) => data],
      });
      const body = res.data;
      if (typeof body === 'string' && body.trim().startsWith('{')) {
        try {
          const err = JSON.parse(body);
          return { success: false, message: err.message || 'Error al generar respaldo' };
        } catch {
          /* no es JSON */
        }
      }
      const h = res.headers || {};
      const filename =
        (h['content-disposition'] || '').match(/filename="([^"]+)"/)?.[1] ||
        `CrediCrece_respaldo_${new Date().toISOString().slice(0, 10)}.sql`;
      return {
        success: true,
        sql: body,
        filename,
        meta: {
          tablas: h['x-backup-tables'],
          filas: h['x-backup-rows'],
          generado_at: h['x-backup-generated-at'],
        },
      };
    } catch (e) {
      const status = e.response?.status;
      const data = e.response?.data;
      let msg = e.message;
      if (status === 404) {
        msg = 'Respaldo SQL no disponible. Reinicie el backend (npm start).';
      } else if (typeof data === 'object' && data?.message) {
        msg = data.message;
      } else if (typeof data === 'string' && data.length < 300) {
        msg = data;
      }
      return { success: false, message: msg };
    }
  });
