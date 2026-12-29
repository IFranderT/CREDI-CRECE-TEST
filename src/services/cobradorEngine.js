import axios from 'axios';
import { sincronizarSecuenciaLocal } from '../utils/id';
import { getDb, initDB, enqueueDb, withDbTransaction, hoyISO } from '../database/db';
import { rangoDiaNicaraguaISO } from '../utils/zonaHoraria';
import {
  asegurarUsuarioLocalFk,
  actualizarNombresOperadoresDesdeNube,
  guardarAgendaSnapshotServidor,
  fusionarSnapshotAgendaGestionada,
  limpiarPrestamoGarantiasHuerfanas,
  repararUsuariosLocales,
  validarRenovacionCliente,
  contarPendientesSyncCobrador,
  limpiarPendientesSyncCobrador,
  reconciliarPagosPendientesMultidia,
  reconciliarPagosDuplicadosDelDia,
  reconciliarPagosLocalesConListaNube,
  reconciliarPagosDelDiaConNubeOnline,
  repararClientesSinRutaLocal,
  purgarClientesFueraDeCarteraLocal,
} from '../database/queries';
import { verificarConexionServidor } from './api';
import { invalidateApiHealth } from '../utils/apiHealth';
import { adminGetClientes, adminGetPrestamos } from './adminCloud';
import { cobradorGetPrestamosActivos } from './cobradorCloud';
import { validarPrestamoRenovable } from '../utils/prestamoReglas';
import { sincronizarParametrosFinancierosDesdeNube } from './parametrosFinancieros';
import { useSyncStore } from '../store/useSyncStore';
import { normalizarCedula } from '../utils/cedulaNic';

import { getApiBaseUrl } from '../config/apiBase';
import { adjuntarOperadorAxios, esCuentaInactivaResponse, mensajeCuentaInactiva } from './httpOperador';
import { useAuthStore } from '../store/useAuthStore';
import { getGpsCacheCobrador, coordsGpsValidas } from '../utils/gpsCacheCobrador';
import { resolverGpsParaCobro } from '../utils/geolocalizacion';
import { calcularLiquidacionAnticipada, pagadoAcumuladoParaLiquidacion } from '../utils/finanzas';
import {
  obtenerAdicionalesPendientesSync,
  marcarAdicionalesSync,
  aplicarAdicionalesDesdeNube,
} from '../database/visitasAdicionales';

const api = axios.create({ baseURL: getApiBaseUrl(), timeout: 20000 });
adjuntarOperadorAxios(api);

const PUSH_LOTE_COBROS = 15;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Marca is_synced en lote (menos round-trips SQLite). */
const marcarIdsEnLote = async (db, sqlSet, ids, paramsPrefix = []) => {
  const unicos = [...new Set((ids || []).filter(Boolean))];
  if (!unicos.length) return;
  for (let i = 0; i < unicos.length; i += 60) {
    const slice = unicos.slice(i, i + 60);
    const ph = slice.map(() => '?').join(',');
    await db.runAsync(`${sqlSet} WHERE id IN (${ph})`, [...paramsPrefix, ...slice]);
  }
};

const upsertLocal = async (db, tabla, fila) => {
  if (!fila?.id && !fila?.clave) return;
  const cols = Object.keys(fila);
  const placeholders = cols.map(() => '?').join(', ');
  const updates = cols.map((c) => `${c}=excluded.${c}`).join(', ');
  const conflict = fila.id ? 'id' : 'clave';
  await db.runAsync(
    `INSERT INTO ${tabla} (${cols.join(', ')}) VALUES (${placeholders})
     ON CONFLICT(${conflict}) DO UPDATE SET ${updates}`,
    cols.map((c) => fila[c])
  );
};

const normCedLocal = (c) =>
  String(c || '')
    .trim()
    .toUpperCase()
    .replace(/[-\s]/g, '');

/**
 * SQLite tiene UNIQUE(cedula). Si la nube trae un cliente nuevo (otro id)
 * con una cédula que ya existe local (fantasma / id viejo), el INSERT por id
 * revienta. Identificamos el choque (id/nombre/cédula local vs nube), liberamos
 * la cédula del registro local distinto; la purga de cartera limpia fantasmas.
 * @returns {Promise<object[]>} conflictos encontrados (vacío si no hubo)
 */
const liberarCedulaClienteSiConflicto = async (db, clienteRow) => {
  const ced = String(clienteRow?.cedula || '').trim();
  const cedNorm = normCedLocal(ced);
  const id = clienteRow?.id;
  const nombreNube = String(clienteRow?.nombre_completo || '').trim();
  if (!cedNorm || !id) return [];

  const otros = await db.getAllAsync(
    `SELECT id, nombre_completo, cedula, cobrador_id, is_synced
     FROM Clientes
     WHERE id != ?
       AND (
         cedula = ?
         OR UPPER(REPLACE(REPLACE(IFNULL(cedula,''), '-', ''), ' ', '')) = ?
       )`,
    [id, ced, cedNorm]
  );
  const reportes = [];
  for (const row of otros || []) {
    const nombreLocal = String(row.nombre_completo || '').trim();
    const mismoNombre =
      nombreLocal &&
      nombreNube &&
      (nombreLocal.toLowerCase() === nombreNube.toLowerCase() ||
        nombreLocal.toLowerCase().includes(nombreNube.split(/\s+/)[0]?.toLowerCase() || '___') ||
        nombreNube.toLowerCase().includes(nombreLocal.split(/\s+/)[0]?.toLowerCase() || '___'));
    const tipo = mismoNombre
      ? 'mismo_cliente_id_fantasma'
      : 'cedula_reutilizada_otro_nombre';
    const liberada = `OLD-${row.id}`.slice(0, 40);
    reportes.push({
      tipo,
      cedula: cedNorm,
      nube_id: id,
      nube_nombre: nombreNube || null,
      local_id: row.id,
      local_nombre: nombreLocal || null,
      local_cedula_antes: row.cedula || null,
      local_cobrador_id: row.cobrador_id || null,
      local_is_synced: row.is_synced,
      local_cedula_despues: liberada,
      verdaderamente_duplicada: !mismoNombre,
    });
    await db.runAsync(`UPDATE Clientes SET cedula = ?, is_synced = 1 WHERE id = ?`, [
      liberada,
      row.id,
    ]);
    console.warn(
      `[cedula-conflicto] ${tipo} ced=${cedNorm} nube=${id}(${nombreNube}) ← local=${row.id}(${nombreLocal}) → ${liberada}`
    );
  }
  return reportes;
};

const upsertClienteLocal = async (db, clienteRow, conflictosOut) => {
  const encontrados = await liberarCedulaClienteSiConflicto(db, clienteRow);
  if (conflictosOut && encontrados?.length) conflictosOut.push(...encontrados);
  await upsertLocal(db, 'Clientes', clienteRow);
};

const pickCliente = (c) => ({
  id: c.id,
  cedula: normalizarCedula(c.cedula) || c.cedula,
  documento_tipo: c.documento_tipo === 'extranjero' ? 'extranjero' : 'nacional',
  primer_nombre: c.primer_nombre ?? null,
  segundo_nombre: c.segundo_nombre ?? null,
  primer_apellido: c.primer_apellido ?? null,
  segundo_apellido: c.segundo_apellido ?? null,
  nombre_completo: c.nombre_completo,
  telefono: c.telefono ?? null,
  direccion: c.direccion ?? null,
  actividad_economica: c.actividad_economica ?? null,
  clasificacion_credito: c.clasificacion_credito ?? null,
  latitud: c.latitud != null && c.latitud !== '' ? Number(c.latitud) : null,
  longitud: c.longitud != null && c.longitud !== '' ? Number(c.longitud) : null,
  latitud_cobro: c.latitud_cobro != null && c.latitud_cobro !== '' ? Number(c.latitud_cobro) : null,
  longitud_cobro: c.longitud_cobro != null && c.longitud_cobro !== '' ? Number(c.longitud_cobro) : null,
  cobrador_id: c.cobrador_id ?? null,
  is_synced: 1,
  cloud_coords_synced: 1,
});

function recolectarIdsUsuarios(data, cobradorId) {
  const ids = new Set([cobradorId].filter(Boolean));
  for (const r of data.rutas || []) if (r.cobrador_id) ids.add(r.cobrador_id);
  for (const c of data.clientes || []) if (c.cobrador_id) ids.add(c.cobrador_id);
  for (const pg of data.pagos_hoy || []) if (pg.cobrador_id) ids.add(pg.cobrador_id);
  for (const pg of data.pagos_hoy || []) if (pg.operador_id) ids.add(pg.operador_id);
  for (const g of data.gestiones_hoy || []) if (g.cobrador_id) ids.add(g.cobrador_id);
  for (const p of data.prestamos || []) {
    if (p.cobrador_registro_id) ids.add(p.cobrador_registro_id);
    if (p.cobrador_entrega_id) ids.add(p.cobrador_entrega_id);
    if (p.cobrador_id) ids.add(p.cobrador_id);
  }
  return [...ids];
}

const pickRuta = (r) => ({
  id: r.id,
  nombre: r.nombre,
  descripcion: r.descripcion ?? null,
  cobrador_id: r.cobrador_id,
  activa: r.activa ?? 1,
  is_synced: 1,
});

const pickCuota = (c) => ({
  id: c.id,
  prestamo_id: c.prestamo_id,
  fecha_programada: c.fecha_programada,
  monto_programado: Number(c.monto_programado),
  monto_pagado: Number(c.monto_pagado || 0),
  estado: c.estado || c.estado_cuota || 'Programada',
  cobrador_id: c.cobrador_id ?? null,
  is_synced: 1,
  updated_at: c.updated_at || null,
  deleted_at: null,
});

const pickPago = (p) => {
  let deletedAt = null;
  if (p.deleted_at != null && p.deleted_at !== '') {
    const d = new Date(p.deleted_at);
    deletedAt = Number.isNaN(d.getTime()) ? String(p.deleted_at) : d.toISOString();
  }
  return {
    id: p.id,
    prestamo_id: p.prestamo_id,
    cobrador_id: p.cobrador_id,
    monto_pagado: Number(p.monto_pagado),
    fecha_pago: p.fecha_pago,
    latitud: p.latitud != null && p.latitud !== '' ? Number(p.latitud) : 0,
    longitud: p.longitud != null && p.longitud !== '' ? Number(p.longitud) : 0,
    registrado_por_admin: Number(p.registrado_por_admin) === 1 ? 1 : 0,
    operador_id: p.operador_id || p.cobrador_id || null,
    is_synced: 1,
    updated_at: p.updated_at || null,
    deleted_at: deletedAt,
  };
};

async function prestamoTieneCobroPendienteHoy(db, prestamoId, { inicio, fin }) {
  const row = await db.getFirstAsync(
    `SELECT id FROM Pagos
     WHERE prestamo_id = ? AND is_synced = 0
       AND fecha_pago >= ? AND fecha_pago < ?
       AND (deleted_at IS NULL OR deleted_at = '')
     LIMIT 1`,
    [prestamoId, inicio, fin]
  );
  return !!row?.id;
}

async function prestamoTieneGestionPendienteHoy(db, prestamoId, { inicio, fin }) {
  const row = await db.getFirstAsync(
    `SELECT id FROM Gestiones_No_Pago
     WHERE prestamo_id = ? AND is_synced = 0
       AND fecha_gestion >= ? AND fecha_gestion < ?
       AND (deleted_at IS NULL OR deleted_at = '')
     LIMIT 1`,
    [prestamoId, inicio, fin]
  );
  return !!row?.id;
}

async function obtenerIdsPagosPendientesHoy(db, cobradorId) {
  const hoy = hoyISO();
  const { inicio, fin } = rangoDiaNicaraguaISO(hoy);
  const rows = await db.getAllAsync(
    `SELECT id FROM Pagos
     WHERE fecha_pago >= ? AND fecha_pago < ?
       AND (deleted_at IS NULL OR deleted_at = '')
       AND is_synced = 0
       AND (cobrador_id = ? OR operador_id = ?)`,
    [inicio, fin, cobradorId, cobradorId]
  );
  return rows.map((r) => r.id).filter(Boolean);
}

async function obtenerIdsGestionesPendientesHoy(db, cobradorId) {
  const hoy = hoyISO();
  const { inicio, fin } = rangoDiaNicaraguaISO(hoy);
  const rows = await db.getAllAsync(
    `SELECT id FROM Gestiones_No_Pago
     WHERE fecha_gestion >= ? AND fecha_gestion < ?
       AND (deleted_at IS NULL OR deleted_at = '')
       AND is_synced = 0
       AND (cobrador_id = ? OR operador_id = ?)`,
    [inicio, fin, cobradorId, cobradorId]
  );
  return rows.map((r) => r.id).filter(Boolean);
}

async function aplicarAnulacionPagoLocal(db, pg, { inicio, fin }) {
  if (!pg?.prestamo_id && !pg?.id) return;
  const stampRaw = pg.deleted_at || pg.editado_por_admin_at || new Date().toISOString();
  const d = new Date(stampRaw);
  const stamp = Number.isNaN(d.getTime()) ? String(stampRaw) : d.toISOString();

  // Anulación explícita por id: limpiar ese cobro aunque esté pendiente de sync.
  // (Antes se salía si había pendiente → el mismo cobro anulado quedaba atrapado en el teléfono.)
  if (pg.id) {
    const local = await db.getFirstAsync(
      `SELECT id, prestamo_id, monto_pagado, deleted_at FROM Pagos WHERE id = ?`,
      [pg.id]
    );
    if (local && (local.deleted_at == null || local.deleted_at === '')) {
      const monto = Number(local.monto_pagado) || 0;
      const prestamoId = local.prestamo_id || pg.prestamo_id;
      await db.runAsync(`UPDATE Pagos SET deleted_at = ?, is_synced = 1 WHERE id = ?`, [stamp, pg.id]);
      if (prestamoId && monto > 0) {
        await db.runAsync(
          `UPDATE Prestamos SET
             saldo_pendiente = ROUND(COALESCE(saldo_pendiente, 0) + ?, 2),
             estado = CASE
               WHEN LOWER(COALESCE(estado, '')) IN ('pagado', 'liquidado') THEN 'Activo'
               ELSE estado
             END,
             updated_at = datetime('now')
           WHERE id = ?`,
          [monto, prestamoId]
        );
      }
    }
    return;
  }

  // Sin id de nube: no pisar cobros/gestiones pendientes nuevos del día.
  if (await prestamoTieneCobroPendienteHoy(db, pg.prestamo_id, { inicio, fin })) return;
  if (await prestamoTieneGestionPendienteHoy(db, pg.prestamo_id, { inicio, fin })) return;

  const otroActivo = await db.getFirstAsync(
    `SELECT id FROM Pagos
     WHERE prestamo_id = ? AND fecha_pago >= ? AND fecha_pago < ?
       AND (deleted_at IS NULL OR deleted_at = '')
     LIMIT 1`,
    [pg.prestamo_id, inicio, fin]
  );
  if (otroActivo?.id) return;

  await db.runAsync(
    `UPDATE Pagos SET deleted_at = ?, is_synced = 1
     WHERE prestamo_id = ? AND fecha_pago >= ? AND fecha_pago < ?
       AND (deleted_at IS NULL OR deleted_at = '')`,
    [stamp, pg.prestamo_id, inicio, fin]
  );
  await db.runAsync(
    `UPDATE Gestiones_No_Pago SET deleted_at = datetime('now')
     WHERE prestamo_id = ? AND fecha_gestion >= ? AND fecha_gestion < ?
       AND (deleted_at IS NULL OR deleted_at = '')
       AND is_synced = 1`,
    [pg.prestamo_id, inicio, fin]
  );
}

const pickGestion = (g) => ({
  id: g.id,
  prestamo_id: g.prestamo_id,
  cobrador_id: g.cobrador_id,
  motivo: g.motivo,
  fecha_gestion: g.fecha_gestion,
  latitud: g.latitud != null && g.latitud !== '' ? Number(g.latitud) : 0,
  longitud: g.longitud != null && g.longitud !== '' ? Number(g.longitud) : 0,
  registrado_por_admin: Number(g.registrado_por_admin) === 1 ? 1 : 0,
  operador_id: g.operador_id || g.cobrador_id || null,
  is_synced: 1,
  updated_at: g.updated_at || null,
  deleted_at: null,
});

async function obtenerDesdeCorrecciones(db) {
  const row =
    (await db.getFirstAsync(`SELECT valor FROM Sync_Metadata WHERE clave = 'last_correcciones_aplicadas_at'`)) ||
    (await db.getFirstAsync(`SELECT valor FROM Sync_Metadata WHERE clave = 'last_full_sync'`));
  return row?.valor || '1970-01-01T00:00:00.000Z';
}

async function aplicarPayloadCorrecciones(db, cobradorId, { pagos = [], prestamos = [], cuotas = [], serverTime }, desde) {
  if (!pagos.length && !prestamos.length && !cuotas.length) return { aplicados: 0, anulaciones: 0 };

  const sesion = useAuthStore.getState().usuario;
  for (const uid of [cobradorId, ...pagos.map((p) => p.cobrador_id), ...pagos.map((p) => p.operador_id)]) {
    if (uid) await asegurarUsuarioLocalFk(uid, sesion);
  }

  const hoy = hoyISO();
  const { inicio, fin } = rangoDiaNicaraguaISO(hoy);
  let anulaciones = 0;

  await withDbTransaction(async (db) => {
    for (const p of prestamos) {
      if (p?.id) await upsertPrestamoDesdeNube(db, p);
    }
    for (const c of cuotas) {
      if (c?.id && c.prestamo_id) await upsertCuotaRespetandoPendiente(db, pickCuota(c));
    }
    for (const pg of pagos) {
      if (!pg?.prestamo_id) continue;

      const esAnulacion = pg.deleted_at != null && pg.deleted_at !== '';
      if (esAnulacion) {
        const asign = await db.getFirstAsync(
          `SELECT c.cobrador_id FROM Prestamos p JOIN Clientes c ON p.cliente_id = c.id WHERE p.id = ?`,
          [pg.prestamo_id]
        );
        const cobOk =
          pg.cobrador_id === cobradorId ||
          asign?.cobrador_id === cobradorId ||
          (await prestamoExisteLocal(db, pg.prestamo_id));
        if (!cobOk) continue;
        await aplicarAnulacionPagoLocal(db, pg, { inicio, fin });
        anulaciones += 1;
        continue;
      }

      if (!pg?.id) continue;
      if (!(await prestamoExisteLocal(db, pg.prestamo_id))) continue;
      const row = pickPago(pg);
      if (row.cobrador_id !== cobradorId) {
        const asign = await db.getFirstAsync(
          `SELECT c.cobrador_id FROM Prestamos p JOIN Clientes c ON p.cliente_id = c.id WHERE p.id = ?`,
          [pg.prestamo_id]
        );
        if (asign?.cobrador_id !== cobradorId) continue;
        row.cobrador_id = cobradorId;
      }
      if (!(await usuarioExisteLocal(db, row.cobrador_id))) {
        row.cobrador_id = cobradorId;
      }
      await upsertPagoLocalRespetandoPendiente(db, row);
    }
  });

  const maxEditado = pagos.reduce((max, p) => {
    const t = p.editado_por_admin_at || p.updated_at || p.deleted_at;
    if (!t) return max;
    const s = new Date(t).toISOString();
    return s > max ? s : max;
  }, desde);
  const stamp = maxEditado > desde ? maxEditado : serverTime || new Date().toISOString();
  await db.runAsync(
    `INSERT INTO Sync_Metadata (clave, valor) VALUES ('last_correcciones_aplicadas_at', ?)
     ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor`,
    [stamp]
  );
  useSyncStore.getState().bumpDatosVersion();
  return { aplicados: pagos.length, anulaciones };
}

async function reconciliarPagosHoyConNube(
  db,
  cobradorId,
  pagosHoyCloud = [],
  pagosAnuladosCloud = [],
  agendaCloud = [],
  idsProtegidos = []
) {
  const hoy = hoyISO();
  const { inicio, fin } = rangoDiaNicaraguaISO(hoy);
  const protegidos = new Set((idsProtegidos || []).filter(Boolean));
  let purgados = 0;

  const pendientesSubida = await db.getAllAsync(
    `SELECT DISTINCT prestamo_id FROM Pagos
     WHERE fecha_pago >= ? AND fecha_pago < ?
       AND (deleted_at IS NULL OR deleted_at = '')
       AND is_synced = 0
       AND (cobrador_id = ? OR operador_id = ?)`,
    [inicio, fin, cobradorId, cobradorId]
  );
  const prestamosConCobroLocalPendiente = new Set(
    pendientesSubida.map((r) => r.prestamo_id).filter(Boolean)
  );

  for (const pg of pagosAnuladosCloud || []) {
    if (!pg?.prestamo_id && !pg?.id) continue;

    // Si la nube anuló exactamente este id local (aunque esté pendiente), limpiarlo siempre.
    if (pg.id) {
      const localExacto = await db.getFirstAsync(
        `SELECT id FROM Pagos
         WHERE id = ? AND (deleted_at IS NULL OR deleted_at = '')`,
        [pg.id]
      );
      if (localExacto?.id) {
        await aplicarAnulacionPagoLocal(db, pg, { inicio, fin });
        purgados += 1;
        continue;
      }
    }

    if (protegidos.has(pg.id)) continue;
    if (pg.prestamo_id && prestamosConCobroLocalPendiente.has(pg.prestamo_id)) continue;
    if (pg.id && pg.prestamo_id) {
      const otroCobroHoy = await db.getFirstAsync(
        `SELECT id FROM Pagos
         WHERE prestamo_id = ? AND fecha_pago >= ? AND fecha_pago < ?
           AND (deleted_at IS NULL OR deleted_at = '')
           AND id != ?
         LIMIT 1`,
        [pg.prestamo_id, inicio, fin, pg.id]
      );
      if (otroCobroHoy?.id) continue;
    }
    if (!pg.prestamo_id) continue;
    const tieneActivos = await db.getFirstAsync(
      `SELECT id FROM Pagos
       WHERE prestamo_id = ? AND fecha_pago >= ? AND fecha_pago < ?
         AND (deleted_at IS NULL OR deleted_at = '')
       LIMIT 1`,
      [pg.prestamo_id, inicio, fin]
    );
    if (!tieneActivos) continue;
    await aplicarAnulacionPagoLocal(db, pg, { inicio, fin });
    purgados += 1;
  }

  // No borrar cobros locales solo porque aún no aparecen en pagos_hoy de la nube.
  // Las anulaciones explícitas van en pagosAnuladosCloud.

  if (purgados > 0) useSyncStore.getState().bumpDatosVersion();
  return purgados;
}

/** Quita "no pago" local ya sync si admin lo borró en nube (p. ej. reinicio de pruebas). */
async function reconciliarGestionesHoyConNube(
  db,
  cobradorId,
  gestionesHoyCloud = [],
  idsProtegidos = [],
  { snapshotConfiable = true } = {}
) {
  if (!snapshotConfiable) return 0;
  const hoy = hoyISO();
  const { inicio, fin } = rangoDiaNicaraguaISO(hoy);
  const protegidos = new Set((idsProtegidos || []).filter(Boolean));
  const idsEnNube = new Set((gestionesHoyCloud || []).map((g) => g.id).filter(Boolean));
  const prestamosEnNube = new Set(
    (gestionesHoyCloud || []).map((g) => g.prestamo_id).filter(Boolean)
  );
  let purgados = 0;

  const locales = await db.getAllAsync(
    `SELECT id, prestamo_id, is_synced FROM Gestiones_No_Pago
     WHERE fecha_gestion >= ? AND fecha_gestion < ?
       AND (deleted_at IS NULL OR deleted_at = '')
       AND (cobrador_id = ? OR operador_id = ?)`,
    [inicio, fin, cobradorId, cobradorId]
  );

  for (const g of locales) {
    if (protegidos.has(g.id)) continue;
    if (Number(g.is_synced) === 0) continue;
    if (idsEnNube.has(g.id)) continue;
    if (prestamosEnNube.has(g.prestamo_id)) continue;
    await db.runAsync(
      `UPDATE Gestiones_No_Pago SET deleted_at = datetime('now'), is_synced = 1 WHERE id = ?`,
      [g.id]
    );
    purgados += 1;
  }

  if (purgados > 0) useSyncStore.getState().bumpDatosVersion();
  return purgados;
}

/** Reconcilia cobros/no pago locales con TiDB (ligero, sin descargar ruta completa). */
export async function reconciliarEstadosHoyDesdeNube(
  cobradorId,
  payload = {},
  {
    reconciliarPagosAnulados = false,
    reconciliarGestiones = false,
    idsGestionesProtegidas = [],
    idsPagosProtegidos = [],
  } = {}
) {
  if (!cobradorId) return { gestionesPurgadas: 0, pagosPurgados: 0 };
  await initDB();
  const db = await getDb();
  let gestionesHoy = payload.gestiones_hoy;
  let pagosHoy = payload.pagos_hoy;
  let pagosAnulados = payload.pagos_anulados_hoy;
  let agenda = payload.agenda;
  let gestionesSnapshotConfiable = Array.isArray(payload.gestiones_hoy);

  const necesitaFetch =
    (reconciliarGestiones && gestionesHoy === undefined) ||
    (reconciliarPagosAnulados && pagosAnulados === undefined);

  if (necesitaFetch) {
    try {
      const resp = await api.get(`/cobrador/sync/aviso/${cobradorId}`, {
        params: { desde: '1970-01-01T00:00:00.000Z', aplicar: 1 },
        timeout: 15000,
      });
      const data = resp.data || {};
      if (data.success) {
        if (reconciliarGestiones && gestionesHoy === undefined && Array.isArray(data.gestiones_hoy)) {
          gestionesHoy = data.gestiones_hoy;
          gestionesSnapshotConfiable = true;
        }
        if (reconciliarPagosAnulados) {
          pagosHoy = pagosHoy ?? data.pagos_hoy;
          pagosAnulados = pagosAnulados ?? data.pagos_anulados_hoy;
        }
      }
    } catch {
      /* offline o backend antiguo */
    }
  }

  if (reconciliarGestiones && gestionesHoy === undefined) {
    try {
      const resp = await api.get(`/cobrador/ruta/${cobradorId}`, { timeout: 25000 });
      const data = resp.data?.data || resp.data || {};
      gestionesHoy = data.gestiones_hoy || [];
      gestionesSnapshotConfiable = true;
      if (reconciliarPagosAnulados) {
        pagosHoy = pagosHoy ?? data.pagos_hoy;
        agenda = agenda ?? data.agenda;
      }
    } catch {
      gestionesSnapshotConfiable = false;
    }
  }

  let pagosPurgados = 0;
  if (reconciliarPagosAnulados) {
    const idsProtPagos = [
      ...(await obtenerIdsPagosPendientesHoy(db, cobradorId)),
      ...(idsPagosProtegidos || []),
    ];
    pagosPurgados = await reconciliarPagosHoyConNube(
      db,
      cobradorId,
      pagosHoy || [],
      pagosAnulados || [],
      agenda || [],
      idsProtPagos
    );
  }

  let gestionesPurgadas = 0;
  if (reconciliarGestiones && gestionesSnapshotConfiable) {
    const idsProt = [
      ...(await obtenerIdsGestionesPendientesHoy(db, cobradorId)),
      ...(idsGestionesProtegidas || []),
    ];
    gestionesPurgadas = await reconciliarGestionesHoyConNube(
      db,
      cobradorId,
      gestionesHoy || [],
      idsProt,
      { snapshotConfiable: true }
    );
  }

  if (Array.isArray(pagosHoy) && pagosHoy.length) {
    const fantasma = await reconciliarPagosLocalesConListaNube(db, cobradorId, hoyISO(), pagosHoy);
    const idsNube = new Set(pagosHoy.map((p) => p.id).filter(Boolean));
    const dup = await reconciliarPagosDuplicadosDelDia(db, cobradorId, hoyISO(), idsNube);
    if (fantasma > 0 || dup > 0 || pagosPurgados > 0 || gestionesPurgadas > 0) {
      useSyncStore.getState().bumpDatosVersion();
    }
  }

  return { gestionesPurgadas, pagosPurgados };
}

async function purgarCobrosDuplicadosMismoPrestamoDia(db, prestamoId, idConservar, fechaPago) {
  if (!prestamoId || !idConservar) return;
  const dia = String(fechaPago || '').slice(0, 10) || hoyISO();
  const { inicio, fin } = rangoDiaNicaraguaISO(dia);
  // No borrar cobros locales aún no subidos (is_synced=0).
  await db.runAsync(
    `UPDATE Pagos SET deleted_at = datetime('now')
     WHERE prestamo_id = ? AND id != ?
       AND fecha_pago >= ? AND fecha_pago < ?
       AND IFNULL(is_synced, 0) = 1
       AND (deleted_at IS NULL OR deleted_at = '')`,
    [prestamoId, idConservar, inicio, fin]
  );
}

async function upsertPagoLocalRespetandoPendiente(db, pagoRow) {
  if (!pagoRow?.id) return;
  const local = await db.getFirstAsync(
    `SELECT id, is_synced, deleted_at FROM Pagos WHERE id = ?`,
    [pagoRow.id]
  );
  if (
    local &&
    Number(local.is_synced) === 0 &&
    (local.deleted_at == null || local.deleted_at === '')
  ) {
    return;
  }
  await upsertLocal(db, 'Pagos', pagoRow);
  if (pagoRow.prestamo_id && Number(pagoRow.is_synced) === 1) {
    await purgarCobrosDuplicadosMismoPrestamoDia(
      db,
      pagoRow.prestamo_id,
      pagoRow.id,
      pagoRow.fecha_pago
    );
  }
}

async function upsertCuotaRespetandoPendiente(db, cuotaRow) {
  if (!cuotaRow?.id) return;
  const local = await db.getFirstAsync(
    `SELECT id, is_synced FROM Cuotas_Calendario WHERE id = ?`,
    [cuotaRow.id]
  );
  if (local && Number(local.is_synced) === 0) return;
  await upsertLocal(db, 'Cuotas_Calendario', cuotaRow);
}

async function upsertGestionRespetandoPendiente(db, gestionRow) {
  if (!gestionRow?.id) return;
  const local = await db.getFirstAsync(
    `SELECT id, is_synced, deleted_at FROM Gestiones_No_Pago WHERE id = ?`,
    [gestionRow.id]
  );
  if (
    local &&
    Number(local.is_synced) === 0 &&
    (local.deleted_at == null || local.deleted_at === '')
  ) {
    return;
  }
  await upsertLocal(db, 'Gestiones_No_Pago', gestionRow);
}

/** Persiste en SQLite cobros/gestiones/prestamos Pagado traídos de la nube hoy. */
async function persistirGestionesHoyDesdeNube(db, cobradorId, data = {}) {
  const prestamos = data.prestamos_gestionados || [];
  for (const p of prestamos) {
    if (!p?.id) continue;
    await upsertPrestamoDesdeNube(db, p, { forzar: true });
  }
  for (const pg of data.pagos_hoy || []) {
    if (!pg?.id || !pg.prestamo_id) continue;
    const row = pickPago(pg);
    if (!row.cobrador_id) row.cobrador_id = cobradorId;
    if (row.cobrador_id !== cobradorId) {
      const asign = await db.getFirstAsync(
        `SELECT c.cobrador_id FROM Prestamos p JOIN Clientes c ON p.cliente_id = c.id WHERE p.id = ?`,
        [pg.prestamo_id]
      );
      if (asign?.cobrador_id !== cobradorId && pg.cobrador_id !== cobradorId) continue;
    }
    await upsertPagoLocalRespetandoPendiente(db, row);
  }
  for (const g of data.gestiones_hoy || []) {
    if (!g?.id || !g.prestamo_id) continue;
    await upsertGestionRespetandoPendiente(db, pickGestion(g));
  }
}

async function pullCorreccionesAdminLigero(
  cobradorId,
  db,
  { forzar = false, idsGestionesProtegidas = [] } = {}
) {
  try {
    const desde = forzar ? '1970-01-01T00:00:00.000Z' : await obtenerDesdeCorrecciones(db);
    const resp = await api.get(`/cobrador/sync/aviso/${cobradorId}`, {
      params: { desde, aplicar: 1 },
      timeout: 15000,
    });
    const data = resp.data || {};
    if (!data.success) return { aplicados: 0, anulaciones: 0 };
    let result = await aplicarPayloadCorrecciones(db, cobradorId, data, desde);
    if (
      !forzar &&
      (data.correccionesAdmin || 0) > 0 &&
      (result.anulaciones || 0) === 0 &&
      (result.aplicados || 0) === 0
    ) {
      const resp2 = await api.get(`/cobrador/sync/aviso/${cobradorId}`, {
        params: { desde: '1970-01-01T00:00:00.000Z', aplicar: 1 },
        timeout: 15000,
      });
      const data2 = resp2.data || {};
      if (data2.success) {
        result = await aplicarPayloadCorrecciones(db, cobradorId, data2, '1970-01-01T00:00:00.000Z');
      }
    }
    await reconciliarEstadosHoyDesdeNube(cobradorId, data, {
      reconciliarPagosAnulados: (data.correccionesAdmin || 0) > 0,
      reconciliarGestiones: (data.correccionesAdmin || 0) > 0,
      idsGestionesProtegidas,
      idsPagosProtegidos: (data.pagos_hoy || []).map((p) => p.id).filter(Boolean),
    });
    await fusionarSnapshotAgendaGestionada(cobradorId, db, data);
    await persistirGestionesHoyDesdeNube(db, cobradorId, data);
    if ((data.agenda_gestionada_hoy || []).length) {
      useSyncStore.getState().bumpDatosVersion();
    }
    return result;
  } catch {
    return { aplicados: 0, anulaciones: 0 };
  }
}

function coordNum(v) {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function coordsRemotoDifieren(local, remoto) {
  const pares = [
    [local.latitud, remoto.latitud],
    [local.longitud, remoto.longitud],
    [local.latitud_cobro, remoto.latitud_cobro],
    [local.longitud_cobro, remoto.longitud_cobro],
  ];
  for (const [aRaw, bRaw] of pares) {
    const a = coordNum(aRaw);
    const b = coordNum(bRaw);
    if (a == null && b == null) continue;
    if (a == null || b == null || Math.abs(a - b) > 0.000001) return true;
  }
  return false;
}

function debeActualizarCoordsLocal(local, remoto) {
  if (!local) return true;
  if (Number(local.is_synced) === 0 && Number(local.cloud_coords_synced) === 0) return false;
  const remotoAt = remoto.updated_at ? new Date(remoto.updated_at).getTime() : 0;
  const localAt = local.updated_at ? new Date(local.updated_at).getTime() : 0;
  if (remotoAt > localAt + 1000) return true;
  if (local.latitud == null || local.longitud == null) return true;
  if (remoto.nombre_completo && local.nombre_completo !== remoto.nombre_completo) return true;
  if (Number(local.cloud_coords_synced) === 1 && coordsRemotoDifieren(local, remoto)) return true;
  return false;
}

/** Trae coords GPS del servidor y las fusiona en SQLite sin redescargar toda la ruta. */
export async function actualizarCoordsClientesDesdeNube(cobradorId, dbArg) {
  if (!cobradorId) return { actualizados: 0 };
  const online = await verificarConexionServidor();
  if (!online.online) return { actualizados: 0, offline: true };

  const db = dbArg || (await getDb());
  try {
    const resp = await api.get(`/cobrador/clientes-gps/${cobradorId}`, { timeout: 15000 });
    const clientes = resp.data?.clientes || [];
    let actualizados = 0;
    for (const c of clientes) {
      const local = await db.getFirstAsync(
        `SELECT latitud, longitud, latitud_cobro, longitud_cobro, nombre_completo, cedula,
                updated_at, is_synced, cloud_coords_synced
         FROM Clientes WHERE id = ?`,
        [c.id]
      );
      if (!debeActualizarCoordsLocal(local, c)) continue;
      const lat = coordNum(c.latitud);
      const lng = coordNum(c.longitud);
      const latC = coordNum(c.latitud_cobro);
      const lngC = coordNum(c.longitud_cobro);
      if (lat == null && lng == null && latC == null && lngC == null && !c.nombre_completo) continue;
      await db.runAsync(
        `UPDATE Clientes SET
           primer_nombre = COALESCE(?, primer_nombre),
           segundo_nombre = COALESCE(?, segundo_nombre),
           primer_apellido = COALESCE(?, primer_apellido),
           segundo_apellido = COALESCE(?, segundo_apellido),
           nombre_completo = COALESCE(?, nombre_completo),
           cedula = COALESCE(?, cedula),
           telefono = COALESCE(?, telefono),
           latitud = COALESCE(?, latitud),
           longitud = COALESCE(?, longitud),
           latitud_cobro = COALESCE(?, latitud_cobro),
           longitud_cobro = COALESCE(?, longitud_cobro),
           direccion = COALESCE(?, direccion),
           is_synced = 1,
           cloud_coords_synced = 1,
           updated_at = ?
         WHERE id = ?`,
        [
          c.primer_nombre || null,
          c.segundo_nombre || null,
          c.primer_apellido || null,
          c.segundo_apellido || null,
          c.nombre_completo || null,
          c.cedula || null,
          c.telefono || null,
          lat,
          lng,
          latC,
          lngC,
          c.direccion || null,
          c.updated_at || new Date().toISOString(),
          c.id,
        ]
      );
      actualizados += 1;
    }
    if (actualizados > 0) useSyncStore.getState().bumpDatosVersion();
    return { actualizados, success: true };
  } catch (e) {
    console.warn('[coords nube]', e?.message || e);
    return { actualizados: 0, success: false, error: e.message };
  }
}

/** Borra cuotas basura locales y fuerza redescarga de préstamos desde nube (una vez). */
async function migracionCuotasPurgeV2(db, cobradorId) {
  if (!cobradorId) return false;
  try {
    const row = await db.getFirstAsync(
      `SELECT valor FROM Sync_Metadata WHERE clave = 'cuotas_purge_v2'`
    );
    if (row) return false;
    await db.runAsync(
      `DELETE FROM Cuotas_Calendario WHERE id IN (
         SELECT cc.id FROM Cuotas_Calendario cc
         INNER JOIN Prestamos p ON p.id = cc.prestamo_id
         INNER JOIN Clientes c ON c.id = p.cliente_id
         WHERE (c.cobrador_id = ? OR c.id IN (
           SELECT rc.cliente_id FROM Ruta_Clientes rc
           INNER JOIN Rutas r ON r.id = rc.ruta_id AND r.cobrador_id = ? AND r.activa = 1
         ))
         AND cc.estado IN ('Programada', 'Parcial')
         AND (
           cc.monto_programado < 1
           OR (cc.monto_programado - cc.monto_pagado) < 0.05
           OR (p.cuota_semanal_base >= 50 AND (cc.monto_programado - cc.monto_pagado) < 5)
         )
       )`,
      [cobradorId, cobradorId]
    );
    await db.runAsync(`DELETE FROM Sync_Metadata WHERE clave = 'cartera_demo_version'`);
    await db.runAsync(
      `INSERT INTO Sync_Metadata (clave, valor) VALUES ('cuotas_purge_v2', '1')
       ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor`
    );
    return true;
  } catch {
    return false;
  }
}

/** Si la cartera de ESTE cobrador cambió en nube. No descarga. */
async function revisarCarteraVersionNube(cobradorId, db) {
  if (!cobradorId) return { cambio: false };
  try {
    const resp = await api.get(`/cobrador/cartera-version/${cobradorId}`, { timeout: 8000 });
    const version = String(resp.data?.version || '').trim();
    const clienteIds = Array.isArray(resp.data?.cliente_ids) ? resp.data.cliente_ids : null;
    if (!version) return { cambio: false };
    const clave = `cartera_version_${cobradorId}`;
    const row = await db.getFirstAsync(`SELECT valor FROM Sync_Metadata WHERE clave = ?`, [clave]);
    const local = row?.valor ? String(row.valor) : null;
    // Compat: versión vieja global
    const rowLegacy = await db.getFirstAsync(
      `SELECT valor FROM Sync_Metadata WHERE clave = 'cartera_demo_version'`
    );
    const legacy = rowLegacy?.valor ? String(rowLegacy.valor) : null;
    if (local === version || legacy === version) {
      if (local !== version) {
        await guardarCarteraVersionLocal(db, cobradorId, version);
      }
      // Aunque la versión coincida, alinear IDs si el backend los manda (clientes reasignados).
      if (clienteIds) {
        await purgarClientesFueraDeCarteraLocal(cobradorId, clienteIds);
      }
      return { cambio: false, version, clienteIds };
    }
    if (clienteIds) {
      await purgarClientesFueraDeCarteraLocal(cobradorId, clienteIds);
    }
    return { cambio: true, version, clienteIds };
  } catch {
    return { cambio: false };
  }
}

async function guardarCarteraVersionLocal(db, cobradorId, version) {
  if (!cobradorId || !version) return;
  const clave = `cartera_version_${cobradorId}`;
  await db.runAsync(
    `INSERT INTO Sync_Metadata (clave, valor) VALUES (?, ?)
     ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor`,
    [clave, String(version)]
  );
  await db.runAsync(
    `INSERT INTO Sync_Metadata (clave, valor) VALUES ('cartera_demo_version', ?)
     ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor`,
    [String(version)]
  );
}

const pickFiador = (f) => ({
  id: f.id,
  cliente_id: f.cliente_id,
  cedula: normalizarCedula(f.cedula) || f.cedula,
  nombre_completo: f.nombre_completo,
  telefono: f.telefono ?? null,
  direccion: f.direccion ?? null,
  is_synced: 1,
});

const pickGarantia = (g) => ({
  id: g.id,
  cliente_id: g.cliente_id,
  tipo_articulo: g.tipo_articulo,
  marca: g.marca ?? null,
  numero_serie: g.numero_serie ?? null,
  valor_estimado: Number(g.valor_estimado) || 0,
  estado: g.estado || 'Comprometida',
  is_synced: 1,
});

async function usuarioExisteLocal(db, id) {
  if (!id) return false;
  const row = await db.getFirstAsync('SELECT id FROM Usuarios WHERE id = ?', [id]);
  return !!row?.id;
}

async function fiadorExisteLocal(db, id) {
  if (!id) return false;
  const row = await db.getFirstAsync('SELECT id FROM Fiadores WHERE id = ?', [id]);
  return !!row?.id;
}

async function prestamoExisteLocal(db, id) {
  if (!id) return false;
  const row = await db.getFirstAsync('SELECT id FROM Prestamos WHERE id = ?', [id]);
  return !!row?.id;
}

/** Columnas reales de Prestamos en SQLite (evita fallar la ruta por campos extra de la API). */
const COLS_PRESTAMO_LOCAL = new Set([
  'id',
  'cliente_id',
  'fiador_id',
  'monto_desembolsado',
  'plazo_semanas',
  'tasa_interes_aplicada',
  'cuota_semanal_base',
  'monto_total_pagar',
  'saldo_pendiente',
  'frecuencia_semana',
  'dias_de_cobro',
  'periodicidad',
  'estado',
  'fecha_desembolso',
  'renovacion_previa_id',
  'numero_recibo_fisico',
  'cobrador_registro_id',
  'cobrador_entrega_id',
  'is_synced',
  'updated_at',
  'deleted_at',
]);

/** Si falta el crédito liquidado de la renovación, crea stub para no romper FK de Renovaciones_Log. */
const asegurarPrestamoAnteriorLocal = async (db, p) => {
  const antId = p?.renovacion_previa_id;
  if (!antId || !p?.cliente_id) return;
  const existe = await db.getFirstAsync('SELECT id FROM Prestamos WHERE id = ?', [antId]);
  if (existe?.id) return;
  await db.runAsync(
    `INSERT OR IGNORE INTO Prestamos (
      id, cliente_id, monto_desembolsado, plazo_semanas, tasa_interes_aplicada,
      cuota_semanal_base, monto_total_pagar, saldo_pendiente, frecuencia_semana,
      estado, fecha_desembolso, is_synced, updated_at
    ) VALUES (?, ?, 0, 1, 0, 0, 0, 0, 1, 'Pagado', datetime('now'), 1, datetime('now'))`,
    [antId, p.cliente_id]
  );
};

const upsertPrestamoDesdeNube = async (db, p, { forzar = false, fkCache = null } = {}) => {
  const dias = typeof p.dias_de_cobro === 'object' ? JSON.stringify(p.dias_de_cobro) : p.dias_de_cobro;
  const local = await db.getFirstAsync(
    'SELECT fiador_id, estado, saldo_pendiente, is_synced FROM Prestamos WHERE id = ?',
    [p.id]
  );

  let fiadorId = p.fiador_id ?? local?.fiador_id ?? null;
  if (fiadorId) {
    const fiadorOk = fkCache?.fiadores
      ? fkCache.fiadores.has(fiadorId)
      : await fiadorExisteLocal(db, fiadorId);
    if (!fiadorOk) fiadorId = null;
  }

  let cobradorRegistroId = p.cobrador_registro_id ?? null;
  let cobradorEntregaId = p.cobrador_entrega_id ?? null;
  const usuarioOk = async (id) => {
    if (!id) return false;
    if (fkCache?.usuarios) return fkCache.usuarios.has(id);
    return usuarioExisteLocal(db, id);
  };
  if (cobradorRegistroId && !(await usuarioOk(cobradorRegistroId))) cobradorRegistroId = null;
  if (cobradorEntregaId && !(await usuarioOk(cobradorEntregaId))) cobradorEntregaId = null;

  // No pisar saldo/estado local si el préstamo aún no subió o hay cobro del día
  // (pendiente o ya "synced") cuyo saldo local es menor que el de la nube.
  // Evita comprobante WhatsApp + pendiente tras descarga (CC-52 / CC-14/44/63).
  if (!forzar && local) {
    if (Number(local.is_synced) === 0) return;
    const { inicio, fin } = rangoDiaNicaraguaISO(hoyISO());
    const pagoHoyLocal = await db.getFirstAsync(
      `SELECT id, is_synced, monto_pagado FROM Pagos
       WHERE prestamo_id = ?
         AND fecha_pago >= ? AND fecha_pago < ?
         AND (deleted_at IS NULL OR deleted_at = '')
       ORDER BY fecha_pago DESC LIMIT 1`,
      [p.id, inicio, fin]
    );
    if (pagoHoyLocal) {
      if (Number(pagoHoyLocal.is_synced) === 0) return;
      const saldoNube = Number(p.saldo_pendiente);
      const saldoLocal = Number(local.saldo_pendiente);
      if (Number.isFinite(saldoNube) && Number.isFinite(saldoLocal) && saldoNube > saldoLocal + 0.01) {
        return;
      }
    }
  }

  if (
    !forzar &&
    local?.estado === 'Pagado' &&
    p.estado === 'Activo' &&
    Number(local.saldo_pendiente || 0) <= 0.01
  ) {
    const { inicio, fin } = rangoDiaNicaraguaISO(hoyISO());
    const pagoPendiente = await db.getFirstAsync(
      `SELECT id FROM Pagos
       WHERE prestamo_id = ? AND is_synced = 0
         AND fecha_pago >= ? AND fecha_pago < ?
         AND (deleted_at IS NULL OR deleted_at = '')`,
      [p.id, inicio, fin]
    );
    if (pagoPendiente) return;
  }

  const fila = { is_synced: 1 };
  for (const col of COLS_PRESTAMO_LOCAL) {
    if (col === 'is_synced') continue;
    if (col === 'dias_de_cobro') {
      fila.dias_de_cobro = dias;
      continue;
    }
    if (col === 'fiador_id') {
      fila.fiador_id = fiadorId;
      continue;
    }
    if (col === 'cobrador_registro_id') {
      fila.cobrador_registro_id = cobradorRegistroId;
      continue;
    }
    if (col === 'cobrador_entrega_id') {
      fila.cobrador_entrega_id = cobradorEntregaId;
      continue;
    }
    if (p[col] !== undefined) fila[col] = p[col];
  }
  if (!fila.id) return;
  await upsertLocal(db, 'Prestamos', fila);

  // Espejo local del log de renovación (efectivo en mano = recibo − saldo anterior)
  if (p.renovacion_previa_id && (p.efectivo_entregar != null || p.saldo_pendiente_anterior != null)) {
    try {
      await upsertRenovacionLogDesdeNube(db, p);
    } catch (e) {
      console.warn('[ruta] Renovaciones_Log', p.id, e?.message || e);
    }
  }
};

const upsertRenovacionLogDesdeNube = async (db, p) => {
  await asegurarPrestamoAnteriorLocal(db, p);
  const logId = p.renovacion_log_id || `renov-${p.id}`;
  const saldoAnt = Number(p.saldo_pendiente_anterior);
  const base = Number(p.base_nominal != null ? p.base_nominal : p.nuevo_desembolso ?? p.monto_desembolsado) || 0;
  let efectivo =
    p.efectivo_entregar != null
      ? Number(p.efectivo_entregar)
      : Number.isFinite(saldoAnt)
        ? Number((base - saldoAnt).toFixed(2))
        : null;
  // Si llegó “íntegro” pero hay saldo anterior, recalcular
  if (
    Number.isFinite(saldoAnt) &&
    efectivo != null &&
    Math.abs(efectivo - base) < 0.02 &&
    Math.abs(base - saldoAnt) > 0.02
  ) {
    efectivo = Number((base - saldoAnt).toFixed(2));
  }
  if (efectivo == null && !Number.isFinite(saldoAnt)) return;

  const existente = await db.getFirstAsync(
    `SELECT id FROM Renovaciones_Log WHERE prestamo_nuevo_id = ? OR id = ? LIMIT 1`,
    [p.id, logId]
  );
  const id = existente?.id || logId;
  if (existente?.id) {
    await db.runAsync(
      `UPDATE Renovaciones_Log SET
        prestamo_anterior_id = COALESCE(?, prestamo_anterior_id),
        prestamo_nuevo_id = ?,
        saldo_pendiente_anterior = COALESCE(?, saldo_pendiente_anterior),
        nuevo_desembolso = COALESCE(?, nuevo_desembolso),
        base_nominal = COALESCE(?, base_nominal),
        efectivo_entregar = ?,
        is_synced = 1, updated_at = datetime('now')
       WHERE id = ?`,
      [
        p.renovacion_previa_id || null,
        p.id,
        Number.isFinite(saldoAnt) ? saldoAnt : null,
        base || null,
        base || null,
        efectivo != null ? efectivo : null,
        id,
      ]
    );
  } else {
    await db.runAsync(
      `INSERT INTO Renovaciones_Log (
        id, prestamo_anterior_id, prestamo_nuevo_id, saldo_pendiente_anterior,
        nuevo_desembolso, base_nominal, tasa_aplicada, monto_total_a_pagar, cuota_semanal,
        fecha_renovacion, cobrador_opero_id, cobrador_entrega_id, plazo_semanas,
        efectivo_entregar, is_synced, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), ?, ?, ?, ?, 1, datetime('now'))`,
      [
        id,
        p.renovacion_previa_id || null,
        p.id,
        Number.isFinite(saldoAnt) ? saldoAnt : 0,
        base,
        base,
        Number(p.tasa_interes_aplicada) || 0,
        Number(p.monto_total_pagar) || 0,
        Number(p.cuota_semanal_base) || 0,
        p.cobrador_registro_id || null,
        p.cobrador_entrega_id || null,
        Number(p.plazo_semanas) || null,
        efectivo != null ? efectivo : 0,
      ]
    );
  }
};

const migrarIdFiadorLocal = async (db, localId, cloudId) => {
  if (!localId || !cloudId || localId === cloudId) return;

  const local = await db.getFirstAsync('SELECT * FROM Fiadores WHERE id = ?', [localId]);
  if (!local) return;

  const cloudRow = await db.getFirstAsync('SELECT id FROM Fiadores WHERE id = ?', [cloudId]);
  if (!cloudRow) {
    await db.runAsync(
      `INSERT INTO Fiadores (id, cliente_id, cedula, nombre_completo, telefono, direccion, is_synced)
       VALUES (?, ?, ?, ?, ?, ?, 1)`,
      [
        cloudId,
        local.cliente_id,
        local.cedula,
        local.nombre_completo,
        local.telefono,
        local.direccion,
      ]
    );
  } else {
    await db.runAsync('UPDATE Fiadores SET is_synced = 1 WHERE id = ?', [cloudId]);
  }

  await db.runAsync('UPDATE Prestamos SET fiador_id = ? WHERE fiador_id = ?', [cloudId, localId]);
  if (localId !== cloudId) {
    await db.runAsync('DELETE FROM Fiadores WHERE id = ?', [localId]);
  }
};

const resolverIdFiadorSync = (id, idMapFiadores) => (id && idMapFiadores?.[id]) || id;

/** Garantías y vínculos listos para push (evita FK si faltan padres en nube). */
const armarGarantiasYVinculosSync = async (db, prestamos) => {
  const prestamoIds = new Set((prestamos || []).map((p) => p.id).filter(Boolean));
  const garantiasMap = new Map();
  for (const g of await db.getAllAsync('SELECT * FROM Garantias WHERE is_synced = 0')) {
    garantiasMap.set(g.id, g);
  }
  if (prestamoIds.size) {
    const ph = [...prestamoIds].map(() => '?').join(',');
    const vinculadas = await db.getAllAsync(
      `SELECT DISTINCT g.* FROM Garantias g
       INNER JOIN Prestamo_Garantias pg ON g.id = pg.garantia_id
       WHERE pg.is_synced = 0 AND pg.prestamo_id IN (${ph})`,
      [...prestamoIds]
    );
    for (const g of vinculadas) garantiasMap.set(g.id, g);
  }
  const garantias = [...garantiasMap.values()];
  const garantiaIds = new Set(garantias.map((g) => g.id));
  const prestamo_garantias = [];
  for (const pg of await db.getAllAsync('SELECT * FROM Prestamo_Garantias WHERE is_synced = 0')) {
    if (!prestamoIds.has(pg.prestamo_id) || !garantiaIds.has(pg.garantia_id)) continue;
    prestamo_garantias.push(pg);
  }
  return { garantias, prestamo_garantias };
};

const aplicarFiadorIdPorPrestamo = async (db, fiadorIdPorPrestamo, idMapFiadores) => {
  for (const [prestamoId, fiadorId] of Object.entries(fiadorIdPorPrestamo || {})) {
    const fid = resolverIdFiadorSync(fiadorId, idMapFiadores);
    if (!fid) continue;
    await db.runAsync('UPDATE Prestamos SET fiador_id = ? WHERE id = ?', [fid, prestamoId]);
    const existe = await db.getFirstAsync('SELECT id FROM Fiadores WHERE id = ?', [fid]);
    if (existe) {
      await db.runAsync('UPDATE Fiadores SET is_synced = 1 WHERE id = ?', [fid]);
    }
  }
};

const migrarIdClienteLocal = async (db, localId, cloudId, cobradorId) => {
  if (!localId || !cloudId || localId === cloudId) return;

  const local = await db.getFirstAsync('SELECT * FROM Clientes WHERE id = ?', [localId]);
  if (!local) return;

  const cloud = await db.getFirstAsync('SELECT id FROM Clientes WHERE id = ?', [cloudId]);
  if (!cloud) {
    await db.runAsync(
      `INSERT INTO Clientes (
        id, cedula, primer_nombre, segundo_nombre, primer_apellido, segundo_apellido,
        nombre_completo, telefono, direccion, actividad_economica, latitud, longitud,
        clasificacion_credito, cobrador_id, is_synced, cloud_coords_synced, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, ?), 1, 1, COALESCE(?, datetime('now')))`,
      [
        cloudId,
        local.cedula,
        local.primer_nombre,
        local.segundo_nombre,
        local.primer_apellido,
        local.segundo_apellido,
        local.nombre_completo,
        local.telefono,
        local.direccion,
        local.actividad_economica,
        local.latitud,
        local.longitud,
        local.clasificacion_credito,
        local.cobrador_id,
        cobradorId,
        local.created_at,
      ]
    );
  } else {
    await db.runAsync(
      `UPDATE Clientes SET is_synced = 1, cloud_coords_synced = 1,
       cobrador_id = COALESCE(cobrador_id, ?) WHERE id = ?`,
      [cobradorId, cloudId]
    );
  }

  await db.runAsync('UPDATE Prestamos SET cliente_id = ? WHERE cliente_id = ?', [cloudId, localId]);
  await db.runAsync('UPDATE Garantias SET cliente_id = ? WHERE cliente_id = ?', [cloudId, localId]);
  await db.runAsync('UPDATE Fiadores SET cliente_id = ? WHERE cliente_id = ?', [cloudId, localId]);
  await db.runAsync('UPDATE Ruta_Clientes SET cliente_id = ? WHERE cliente_id = ?', [cloudId, localId]);

  if (localId !== cloudId) {
    await db.runAsync('DELETE FROM Clientes WHERE id = ?', [localId]);
  }
};

async function marcarPrestamosSyncTrasPagos(db, pagoIds = []) {
  const ids = [...new Set((pagoIds || []).filter(Boolean))];
  if (!ids.length) return;
  for (const pagoId of ids) {
    const row = await db.getFirstAsync(
      `SELECT prestamo_id FROM Pagos WHERE id = ? AND prestamo_id IS NOT NULL`,
      [pagoId]
    );
    if (!row?.prestamo_id) continue;
    await db.runAsync(`UPDATE Prestamos SET is_synced = 1 WHERE id = ?`, [row.prestamo_id]);
    await db.runAsync(
      `UPDATE Cuotas_Calendario SET is_synced = 1 WHERE prestamo_id = ? AND is_synced = 0`,
      [row.prestamo_id]
    );
  }
}

/** Quita flags is_synced=0 en préstamo/cuota que solo reflejan un cobro ya subido. */
async function limpiarPrestamosCuotasSyncHuerfanos(db) {
  await db.runAsync(
    `UPDATE Prestamos SET is_synced = 1
     WHERE is_synced = 0
       AND cobrador_registro_id IS NULL
       AND cobrador_entrega_id IS NULL
       AND id NOT IN (
         SELECT DISTINCT prestamo_id FROM Pagos
         WHERE is_synced = 0 AND prestamo_id IS NOT NULL
           AND (deleted_at IS NULL OR deleted_at = '')
       )`
  );
  await db.runAsync(
    `UPDATE Cuotas_Calendario SET is_synced = 1
     WHERE is_synced = 0
       AND prestamo_id NOT IN (
         SELECT DISTINCT prestamo_id FROM Pagos
         WHERE is_synced = 0 AND prestamo_id IS NOT NULL
           AND (deleted_at IS NULL OR deleted_at = '')
       )
       AND prestamo_id NOT IN (
         SELECT id FROM Prestamos
         WHERE is_synced = 0
           AND (cobrador_registro_id IS NOT NULL OR cobrador_entrega_id IS NOT NULL)
       )`
  );
}

const finalizarEstadoSync = async (ok, cobradorId) => {
  const db = await getDb();
  try {
    await limpiarPrestamosCuotasSyncHuerfanos(db);
  } catch {
    /* ignorar */
  }
  if (cobradorId) {
    try {
      await limpiarPendientesSyncCobrador(db, cobradorId);
    } catch {
      /* ignorar */
    }
  }
  const n = cobradorId
    ? await contarPendientesSyncCobrador(db, cobradorId)
    : await contarPendientesCobradorInterno(db);
  const store = useSyncStore.getState();
  store.setPendientes(n);
  store.setSincronizando(false);
  if (ok) store.setUltimoSync(new Date().toISOString());
};

const paradasDesdeNube = (data) => {
  const pts = [];
  const vistos = new Set();
  for (const item of data?.agenda || []) {
    if (!item.cliente_id || vistos.has(item.cliente_id)) continue;
    if (item.latitud == null || item.longitud == null) continue;
    vistos.add(item.cliente_id);
    pts.push(item);
  }
  if (pts.length) return pts;
  for (const c of data?.clientes || []) {
    if (vistos.has(c.id)) continue;
    if (c.latitud == null || c.longitud == null) continue;
    vistos.add(c.id);
    pts.push({
      cliente_id: c.id,
      nombre_completo: c.nombre_completo,
      direccion: c.direccion,
      latitud: Number(c.latitud),
      longitud: Number(c.longitud),
      orden_visita: c.orden_visita ?? 999,
      monto_programado: 0,
    });
  }
  return pts;
};

/** Actualiza saldos locales con la nube antes de subir cobros pendientes. */
async function actualizarSaldosLocalesDesdeNube(db, cobradorId, { excluirConPendientes = false } = {}) {
  try {
    const resp = await cobradorGetPrestamosActivos(cobradorId);
    const lista = resp?.prestamos || resp?.data;
    if (!Array.isArray(lista)) return false;

    const excluir = new Set();
    if (excluirConPendientes) {
      const pendPagos = await db.getAllAsync(
        `SELECT DISTINCT prestamo_id FROM Pagos
         WHERE is_synced = 0 AND prestamo_id IS NOT NULL
           AND (deleted_at IS NULL OR deleted_at = '')
           AND (cobrador_id = ? OR operador_id = ?)`,
        [cobradorId, cobradorId]
      );
      for (const r of pendPagos) excluir.add(r.prestamo_id);
      const pendGest = await db.getAllAsync(
        `SELECT DISTINCT prestamo_id FROM Gestiones_No_Pago
         WHERE is_synced = 0 AND prestamo_id IS NOT NULL
           AND (deleted_at IS NULL OR deleted_at = '')
           AND (cobrador_id = ? OR operador_id = ?)`,
        [cobradorId, cobradorId]
      );
      for (const r of pendGest) excluir.add(r.prestamo_id);
    }

    const fecha = new Date().toISOString();
    let actualizados = 0;
    for (const p of lista) {
      if (!p?.id) continue;
      if (excluir.has(p.id)) continue;
      const saldo = Number(p.saldo_pendiente || 0);
      const estado = p.estado || 'Activo';
      // Solo este préstamo: nunca copiar saldo/estado a otros del mismo cliente
      // (eso reabría créditos Pagados y duplicaba la ruta, p. ej. CC-274).
      await db.runAsync(
        `UPDATE Prestamos SET saldo_pendiente = ?, estado = ?, updated_at = ?, is_synced = 1 WHERE id = ?`,
        [saldo, estado, fecha, p.id]
      );
      actualizados += 1;
    }
    return actualizados > 0;
  } catch {
    return false;
  }
}

/** Marca cobro local como ya reflejado en nube (p. ej. cobro_ya_registrado). */
const marcarPagoLocalComoSincronizado = async (db, pagoId) => {
  if (!pagoId) return;
  await db.runAsync(`UPDATE Pagos SET is_synced = 1 WHERE id = ?`, [pagoId]);
};

/** Mapa préstamos activos en nube (fuente de verdad para liquidación antes del push). */
async function cargarPrestamosNubeParaLiquidacion(cobradorId) {
  if (!cobradorId) return new Map();
  try {
    const resp = await cobradorGetPrestamosActivos(cobradorId);
    const lista = resp?.prestamos || resp?.data;
    if (!Array.isArray(lista)) return new Map();
    return new Map(lista.filter((p) => p?.id).map((p) => [p.id, p]));
  } catch {
    return new Map();
  }
}

/** Recalcula monto de liquidaciones pendientes alineado con la nube (evita rechazo en API antigua). */
async function recalcularMontosLiquidacionPendientes(db, pagos, cobradorId) {
  if (!pagos.length) return pagos;
  const candidatosLiq = pagos.filter(
    (p) =>
      p.tipo_cobro === 'liquidacion' ||
      p.tipo === 'liquidacion' ||
      Number(p.es_liquidacion) === 1
  );
  if (!candidatosLiq.length) return pagos;

  const prestamosNube = await cargarPrestamosNubeParaLiquidacion(cobradorId);

  for (const p of pagos) {
    if (!p.prestamo_id) continue;
    const prestamoLocal = await db.getFirstAsync('SELECT * FROM Prestamos WHERE id = ?', [p.prestamo_id]);
    if (!prestamoLocal) continue;
    const pagadoRow = await db.getFirstAsync(
      `SELECT COALESCE(SUM(monto_pagado), 0) AS total FROM Pagos
       WHERE prestamo_id = ? AND id != ? AND (deleted_at IS NULL OR deleted_at = '')`,
      [p.prestamo_id, p.id]
    );
    // Local primero: el saldo del celular refleja lo cobrado offline.
    // Solo usar nube si faltan datos del préstamo en SQLite.
    const prestamoCalc = {
      ...(prestamosNube.get(p.prestamo_id) || {}),
      ...prestamoLocal,
      saldo_pendiente:
        prestamoLocal.saldo_pendiente != null
          ? prestamoLocal.saldo_pendiente
          : prestamosNube.get(p.prestamo_id)?.saldo_pendiente,
      monto_total_pagar:
        prestamoLocal.monto_total_pagar != null
          ? prestamoLocal.monto_total_pagar
          : prestamosNube.get(p.prestamo_id)?.monto_total_pagar,
    };
    const pagadoAcumulado = pagadoAcumuladoParaLiquidacion(prestamoCalc, pagadoRow?.total);
    const liq = calcularLiquidacionAnticipada(prestamoCalc, new Date(p.fecha_pago || Date.now()), {
      pagadoAcumulado,
    });
    const esLiq =
      p.tipo_cobro === 'liquidacion' ||
      p.tipo === 'liquidacion' ||
      Number(p.es_liquidacion) === 1 ||
      Math.abs(Number(p.monto_pagado) - liq.montoLiquidacion) < 2.5;
    if (!esLiq) continue;
    const montoNuevo = Number(liq.montoLiquidacion);
    if (!Number.isFinite(montoNuevo) || montoNuevo <= 0) continue;
    if (Math.abs(montoNuevo - Number(p.monto_pagado)) > 0.009) {
      await db.runAsync(`UPDATE Pagos SET monto_pagado = ?, tipo_cobro = 'liquidacion' WHERE id = ?`, [
        montoNuevo,
        p.id,
      ]);
      p.monto_pagado = montoNuevo;
    }
    p.tipo_cobro = 'liquidacion';
    p.es_liquidacion = 1;
  }
  return pagos;
}

/**
 * No cerrar en nube (Pagado / saldo 0) si aún hay cobros locales sin subir.
 * El sync manda préstamos antes que pagos: si va Pagado primero, el cobro se rechaza.
 */
async function sanitizarPrestamosPushConLiquidacionPendiente(db, prestamos, cobradorId) {
  if (!prestamos.length || !cobradorId) return prestamos;
  let pendientes = [];
  try {
    // Cualquier pago pendiente (no solo liquidación): evita cerrar crédito antes del cobro.
    pendientes = await db.getAllAsync(
      `SELECT prestamo_id,
              COALESCE(SUM(monto_pagado), 0) AS monto_pendiente
       FROM Pagos
       WHERE is_synced = 0 AND prestamo_id IS NOT NULL
         AND (deleted_at IS NULL OR deleted_at = '')
         AND (cobrador_id = ? OR operador_id = ?)
       GROUP BY prestamo_id`,
      [cobradorId, cobradorId]
    );
  } catch (e) {
    console.warn('sanitizarPrestamosPushConLiquidacionPendiente:', e?.message || e);
    return prestamos;
  }
  const porPrestamo = new Map(
    pendientes.map((r) => [r.prestamo_id, Number(r.monto_pendiente) || 0])
  );
  if (!porPrestamo.size) return prestamos;

  return prestamos.map((p) => {
    if (!porPrestamo.has(p.id)) return p;
    const montoPend = porPrestamo.get(p.id) || 0;
    const saldoLocal = Number(p.saldo_pendiente);
    const cerradoLocal =
      p.estado === 'Pagado' ||
      p.estado === 'Liquidado' ||
      (Number.isFinite(saldoLocal) && saldoLocal <= 0.01);
    if (!cerradoLocal) return p;

    // Restaurar saldo visible en nube = lo ya descontado en local + cobros aún no subidos.
    const saldoParaNube = Number(
      (Math.max(0, Number.isFinite(saldoLocal) ? saldoLocal : 0) + Math.max(0, montoPend)).toFixed(2)
    );
    return {
      ...p,
      estado: 'Activo',
      saldo_pendiente: saldoParaNube > 0.01 ? saldoParaNube : undefined,
      // No tocar monto_total_pagar: el cierre inflado solo aplica tras liquidación confirmada.
    };
  });
}

/**
 * Conserva cobro local rechazado por saldo desactualizado en nube; reintenta en próximo sync.
 * No marcar Pagado mientras el cobro siga pendiente (evita re-cerrar y bloquear reintentos).
 */
const conservarPagoLocalPendienteSaldo = async (db, err) => {
  if (!err?.id) return;
  const pago = await db.getFirstAsync('SELECT * FROM Pagos WHERE id = ?', [err.id]);
  const saldoNube = Number(err.saldo_nube);
  if (err.prestamo_id && Number.isFinite(saldoNube)) {
    const fecha = new Date().toISOString();
    const esLiq = pago?.tipo_cobro === 'liquidacion' || pago?.tipo === 'liquidacion';
    const montoPend = Number(pago?.monto_pagado || 0);
    let saldoLocal;
    if (esLiq) {
      // Liquidación aún no subió: mantener Activo con al menos el monto pendiente.
      saldoLocal = Math.max(saldoNube, Number.isFinite(montoPend) ? montoPend : 0);
    } else if (saldoNube <= 0.01) {
      // Nube ya cerrada por error: no reforzar Pagado; dejar Activo para reintento/admin.
      saldoLocal = Math.max(0, Number.isFinite(montoPend) ? montoPend : 0);
    } else {
      saldoLocal = Math.max(0, Number((saldoNube - (Number.isFinite(montoPend) ? montoPend : 0)).toFixed(2)));
    }
    await db.runAsync(
      `UPDATE Prestamos SET saldo_pendiente = ?, estado = 'Activo', updated_at = ?, is_synced = 0 WHERE id = ?`,
      [saldoLocal, fecha, err.prestamo_id]
    );
  }
  const esLiq = pago?.tipo_cobro === 'liquidacion' || pago?.tipo === 'liquidacion';
  if (esLiq && pago?.prestamo_id) {
    const prestamoLocal = await db.getFirstAsync('SELECT * FROM Prestamos WHERE id = ?', [pago.prestamo_id]);
    const cobradorId = pago.cobrador_id || pago.operador_id;
    const prestamosNube = await cargarPrestamosNubeParaLiquidacion(cobradorId);
    const prestamo = prestamosNube.get(pago.prestamo_id) || prestamoLocal;
    if (prestamo) {
      const pagadoRow = await db.getFirstAsync(
        `SELECT COALESCE(SUM(monto_pagado), 0) AS total FROM Pagos
         WHERE prestamo_id = ? AND id != ? AND (deleted_at IS NULL OR deleted_at = '')`,
        [pago.prestamo_id, pago.id]
      );
      const pagadoAcumulado = pagadoAcumuladoParaLiquidacion(prestamo, pagadoRow?.total);
      const liq = calcularLiquidacionAnticipada(prestamo, new Date(), { pagadoAcumulado });
      const montoNuevo = Number(liq.montoLiquidacion);
      if (Number.isFinite(montoNuevo) && montoNuevo > 0) {
        await db.runAsync(`UPDATE Pagos SET monto_pagado = ?, tipo_cobro = 'liquidacion' WHERE id = ?`, [
          montoNuevo,
          err.id,
        ]);
      }
    }
  }
  await db.runAsync(`UPDATE Pagos SET is_synced = 0 WHERE id = ?`, [err.id]);
};

/** Asegura cliente y préstamo en SQLite (p. ej. antes de renovar en modo admin). */
export const asegurarDatosPrestamoDesdeNube = async ({ cliente, prestamo, forzar = true } = {}) => {
  if (!prestamo?.id || !prestamo?.cliente_id) return { success: false };
  await initDB();
  const db = await getDb();
  if (cliente?.id) {
    if (cliente.cobrador_id) {
      await asegurarUsuarioLocalFk(cliente.cobrador_id, useAuthStore.getState().usuario);
    }
    await upsertClienteLocal(db, pickCliente(cliente));
  }
  await upsertPrestamoDesdeNube(db, prestamo, { forzar });
  return { success: true };
};

const guardarConflictosCedulaLocal = async (db, conflictos) => {
  if (!conflictos?.length) return;
  const payload = JSON.stringify({
    at: new Date().toISOString(),
    n: conflictos.length,
    items: conflictos.slice(0, 30),
  });
  await db.runAsync(
    `INSERT INTO Sync_Metadata (clave, valor) VALUES ('last_cedula_conflictos', ?)
     ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor`,
    [payload]
  );
};

/** Descarga asignacion del dia definida por admin → SQLite local */
export const descargarRutaDelDia = async (cobradorId, { admin = false } = {}) => {
  const setEtapa = (etapa) => useSyncStore.getState().setDescargaRuta(true, etapa);
  const finDescarga = () => useSyncStore.getState().setDescargaRuta(false, '');

  await initDB();
  const online = await verificarConexionServidor();
  if (!online.online) {
    finDescarga();
    return { success: false, offline: true };
  }

  try {
    setEtapa('Conectando con el servidor...');
    const resp = await api.get(`/cobrador/ruta-diaria/${cobradorId}`, {
      params: admin ? { admin: 1 } : {},
      timeout: 60000,
    });
    const { data, serverTime, secuencia, dia_cobro, parametros_financieros } = resp.data;
    const nClientes = (data.clientes || []).length;
    const nPrestamos = (data.prestamos || []).length;
    const nAgenda = (data.agenda || []).length;
    setEtapa(
      `Descargando ${nClientes} cliente${nClientes === 1 ? '' : 's'}, ${nPrestamos} préstamo${nPrestamos === 1 ? '' : 's'}…`
    );
    if (secuencia) await sincronizarSecuenciaLocal(secuencia);
    await sincronizarParametrosFinancierosDesdeNube(parametros_financieros);
    const db = await getDb();
    await pullCorreccionesAdminLigero(cobradorId, db);
    if ((data.visitas_adicionales || []).length) {
      await aplicarAdicionalesDesdeNube(data.visitas_adicionales);
    }
    await db.execAsync('PRAGMA foreign_keys = ON;');

    const sesion = useAuthStore.getState().usuario;
    const usuarioIds = new Set(recolectarIdsUsuarios(data, cobradorId));
    await Promise.all(
      [...usuarioIds].map((uid) =>
        asegurarUsuarioLocalFk(uid, sesion).catch(() => null)
      )
    );

    const clienteIds = new Set();
    const prestamoIds = new Set();
    const garantiaIds = new Set();
    const fiadorIds = new Set();
    const fkCache = { usuarios: usuarioIds, fiadores: fiadorIds };
    const okUsuario = (id) => !id || usuarioIds.has(id);
    const okCliente = (id) => id && clienteIds.has(id);
    const okPrestamo = (id) => id && prestamoIds.has(id);

    setEtapa('Guardando ruta y clientes en el teléfono…');
    const conflictosCedula = [];
    await enqueueDb(async () => {
      for (const r of data.rutas || []) {
        const rutaRow = pickRuta(r);
        if (rutaRow.cobrador_id && !okUsuario(rutaRow.cobrador_id)) {
          rutaRow.cobrador_id = null;
        }
        await upsertLocal(db, 'Rutas', rutaRow);
      }
      const rutaPrincipal = (data.rutas || [])[0]?.id;
      const rutasIds = new Set((data.rutas || []).map((r) => r.id));
      for (const c of data.clientes || []) {
        const { ruta_id, orden_visita } = c;
        const clienteRow = pickCliente(c);
        if (clienteRow.cobrador_id && !okUsuario(clienteRow.cobrador_id)) {
          clienteRow.cobrador_id = null;
        }
        await upsertClienteLocal(db, clienteRow, conflictosCedula);
        clienteIds.add(c.id);
        const rid = ruta_id || rutaPrincipal;
        if (rid && rutasIds.has(rid)) {
          await db.runAsync(
            `INSERT INTO Ruta_Clientes (ruta_id, cliente_id, orden_visita) VALUES (?, ?, ?)
             ON CONFLICT(ruta_id, cliente_id) DO UPDATE SET orden_visita = excluded.orden_visita`,
            [rid, c.id, orden_visita ?? 999]
          );
        }
      }
      for (const rc of data.ruta_clientes || []) {
        if (!rutasIds.has(rc.ruta_id) || !okCliente(rc.cliente_id)) continue;
        await db.runAsync(
          `INSERT INTO Ruta_Clientes (ruta_id, cliente_id, orden_visita) VALUES (?, ?, ?)
           ON CONFLICT(ruta_id, cliente_id) DO UPDATE SET orden_visita = excluded.orden_visita`,
          [rc.ruta_id, rc.cliente_id, rc.orden_visita ?? 999]
        );
      }
      const desalineados = await db.getAllAsync(
        `SELECT rc.ruta_id, rc.cliente_id
         FROM Ruta_Clientes rc
         INNER JOIN Rutas r ON rc.ruta_id = r.id
         INNER JOIN Clientes c ON rc.cliente_id = c.id
         WHERE c.cobrador_id IS NOT NULL
           AND r.cobrador_id IS NOT NULL
           AND c.cobrador_id != r.cobrador_id`
      );
      for (const row of desalineados || []) {
        await db.runAsync(
          `DELETE FROM Ruta_Clientes WHERE ruta_id = ? AND cliente_id = ?`,
          [row.ruta_id, row.cliente_id]
        );
      }
      // Cartera nube es autoritativa: saca del teléfono a quien ya no es de este cobrador.
      await purgarClientesFueraDeCarteraLocal(cobradorId, [...clienteIds]);
      await repararClientesSinRutaLocal(cobradorId);
      for (const f of data.fiadores || []) {
        if (!okCliente(f?.cliente_id)) continue;
        await upsertLocal(db, 'Fiadores', pickFiador(f));
        if (f.id) fiadorIds.add(f.id);
      }
      const prestamosConPagoPendiente = new Set(
        (
          await db.getAllAsync(
            `SELECT DISTINCT prestamo_id FROM Pagos
             WHERE is_synced = 0 AND prestamo_id IS NOT NULL
               AND (deleted_at IS NULL OR deleted_at = '')`
          )
        ).map((r) => r.prestamo_id)
      );
      const prestamosNube = [...(data.prestamos || [])].sort((a, b) => {
        // Anteriores (Pagado / referenciados) primero para Renovaciones_Log FK
        const aPrev = a?.estado === 'Pagado' || a?.estado === 'Liquidado' ? 0 : 1;
        const bPrev = b?.estado === 'Pagado' || b?.estado === 'Liquidado' ? 0 : 1;
        return aPrev - bPrev;
      });
      for (const p of prestamosNube) {
        if (!okCliente(p?.cliente_id)) continue;
        await upsertPrestamoDesdeNube(db, p, {
          forzar: !prestamosConPagoPendiente.has(p.id),
          fkCache,
        });
        const existe = await db.getFirstAsync('SELECT id FROM Prestamos WHERE id = ?', [p.id]);
        if (existe?.id) prestamoIds.add(p.id);
      }

      const prestamoPorIdNube = new Map((data.prestamos || []).map((p) => [p.id, p]));
      const upsertPrestamoDesdePagosHoy = async (prestamoId) => {
        if (!prestamoId || prestamoIds.has(prestamoId)) return;
        const p = prestamoPorIdNube.get(prestamoId);
        if (!p || !okCliente(p?.cliente_id)) return;
        await upsertPrestamoDesdeNube(db, p, { forzar: true, fkCache });
        const existe = await db.getFirstAsync('SELECT id FROM Prestamos WHERE id = ?', [prestamoId]);
        if (existe?.id) prestamoIds.add(prestamoId);
      };
      for (const pg of data.pagos_hoy || []) {
        await upsertPrestamoDesdePagosHoy(pg.prestamo_id);
      }
      for (const item of data.agenda || []) {
        if (item?.tipo_visita === 'liquidado' || item?.tipo_visita === 'cobrado') {
          await upsertPrestamoDesdePagosHoy(item.prestamo_id);
        }
      }

      const cuotaIdsPorPrestamo = new Map();
      for (const cc of data.cuotas || []) {
        if (!okPrestamo(cc.prestamo_id)) continue;
        if (!cuotaIdsPorPrestamo.has(cc.prestamo_id)) cuotaIdsPorPrestamo.set(cc.prestamo_id, []);
        cuotaIdsPorPrestamo.get(cc.prestamo_id).push(cc.id);
      }
      for (const pid of prestamoIds) {
        const keepIds = cuotaIdsPorPrestamo.get(pid) || [];
        if (keepIds.length) {
          const phK = keepIds.map(() => '?').join(',');
          await db.runAsync(
            `DELETE FROM Cuotas_Calendario
             WHERE prestamo_id = ? AND estado IN ('Programada', 'Parcial')
               AND is_synced = 1
               AND id NOT IN (${phK})`,
            [pid, ...keepIds]
          );
        } else {
          await db.runAsync(
            `DELETE FROM Cuotas_Calendario
             WHERE prestamo_id = ? AND estado IN ('Programada', 'Parcial')
               AND is_synced = 1`,
            [pid]
          );
        }
        await db.runAsync(
          `DELETE FROM Cuotas_Calendario
           WHERE prestamo_id = ? AND estado IN ('Programada', 'Parcial')
             AND is_synced = 1
             AND (
               monto_programado < 1
               OR (monto_programado - monto_pagado) < 0.05
             )`,
          [pid]
        );
      }

      for (const cc of data.cuotas || []) {
        if (!okPrestamo(cc.prestamo_id)) continue;
        const cuotaRow = pickCuota(cc);
        if (cuotaRow.cobrador_id && !okUsuario(cuotaRow.cobrador_id)) {
          cuotaRow.cobrador_id = okUsuario(cobradorId) ? cobradorId : null;
        }
        await upsertCuotaRespetandoPendiente(db, cuotaRow);
      }
      for (const g of data.garantias || []) {
        if (!okCliente(g?.cliente_id)) continue;
        await upsertLocal(db, 'Garantias', pickGarantia(g));
        garantiaIds.add(g.id);
      }
      for (const pg of data.prestamo_garantias || []) {
        if (!okPrestamo(pg.prestamo_id) || !pg.garantia_id) continue;
        if (!garantiaIds.has(pg.garantia_id)) continue;
        await db.runAsync(
          `INSERT INTO Prestamo_Garantias (prestamo_id, garantia_id, is_synced) VALUES (?, ?, 1)
           ON CONFLICT(prestamo_id, garantia_id) DO UPDATE SET is_synced = 1`,
          [pg.prestamo_id, pg.garantia_id]
        );
      }
      for (const pg of data.pagos_hoy || []) {
        if (!okPrestamo(pg.prestamo_id)) {
          await upsertPrestamoDesdePagosHoy(pg.prestamo_id);
        }
        if (!okPrestamo(pg.prestamo_id)) continue;
        const pagoRow = pickPago(pg);
        if (pagoRow.cobrador_id && !okUsuario(pagoRow.cobrador_id)) {
          pagoRow.cobrador_id = okUsuario(cobradorId) ? cobradorId : null;
        }
        if (!pagoRow.cobrador_id && okUsuario(cobradorId)) pagoRow.cobrador_id = cobradorId;
        if (pagoRow.cobrador_id && !okUsuario(pagoRow.cobrador_id)) continue;
        await upsertPagoLocalRespetandoPendiente(db, pagoRow);
      }
      for (const g of data.gestiones_hoy || []) {
        if (!okPrestamo(g.prestamo_id)) continue;
        const gestionRow = pickGestion(g);
        if (gestionRow.cobrador_id && !okUsuario(gestionRow.cobrador_id)) continue;
        await upsertGestionRespetandoPendiente(db, gestionRow);
      }
    });

    await reconciliarEstadosHoyDesdeNube(cobradorId, {
      pagos_hoy: data.pagos_hoy,
      pagos_anulados_hoy: data.pagos_anulados_hoy,
      gestiones_hoy: data.gestiones_hoy,
      agenda: data.agenda,
    }, {
      reconciliarPagosAnulados: true,
      reconciliarGestiones: true,
      idsPagosProtegidos: (data.pagos_hoy || []).map((p) => p.id).filter(Boolean),
    });

    try {
      await reconciliarPagosDelDiaConNubeOnline(cobradorId, hoyISO());
    } catch {
      /* offline */
    }

    // Cierra fantasmas: Activo local syncado que la nube ya no lista como Activo
    // (p. ej. crédito anterior reabierto por error y que duplicaba la ruta).
    try {
      const activosNube = new Set(
        (data.prestamos || [])
          .filter((p) => p?.id && String(p.estado || '').toLowerCase() === 'activo')
          .map((p) => p.id)
      );
      const clientesCartera = [...clienteIds];
      if (clientesCartera.length) {
        const phC = clientesCartera.map(() => '?').join(',');
        const locales = await db.getAllAsync(
          `SELECT id, cliente_id FROM Prestamos
           WHERE cliente_id IN (${phC})
             AND LOWER(TRIM(COALESCE(estado, ''))) = 'activo'
             AND is_synced = 1
             AND (deleted_at IS NULL OR deleted_at = '')`,
          clientesCartera
        );
        const ahora = new Date().toISOString();
        for (const row of locales || []) {
          if (activosNube.has(row.id)) continue;
          await db.runAsync(
            `UPDATE Prestamos
             SET saldo_pendiente = 0, estado = 'Pagado', updated_at = ?, is_synced = 1
             WHERE id = ?`,
            [ahora, row.id]
          );
        }
      }
    } catch (e) {
      console.warn('[ruta] limpiar activos fantasma', e?.message || e);
    }

    await guardarAgendaSnapshotServidor(db, cobradorId, dia_cobro, data.agenda, serverTime, data.pagos_hoy);

    await db.runAsync(
      `INSERT INTO Sync_Metadata (clave, valor) VALUES ('last_ruta_sync', ?)
       ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor`,
      [serverTime]
    );
    await db.runAsync(
      `INSERT INTO Sync_Metadata (clave, valor) VALUES ('last_full_sync', ?)
       ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor`,
      [serverTime]
    );
    if (conflictosCedula.length) {
      await guardarConflictosCedulaLocal(db, conflictosCedula);
    }
    try {
      const respV = await api.get(`/cobrador/cartera-version/${cobradorId}`, { timeout: 8000 });
      const versionNube = String(respV.data?.version || '').trim();
      if (versionNube) {
        await guardarCarteraVersionLocal(db, cobradorId, versionNube);
      }
    } catch {
      /* ignorar */
    }
    useSyncStore.getState().setRequiereReinicioSesion(false, 0);
    useSyncStore.getState().setUltimoSync(serverTime || new Date().toISOString());
    try {
      useSyncStore.getState().setRutaDesactualizada?.(false);
    } catch {
      /* */
    }

    if (nAgenda > 0) {
      setEtapa(`Listo: ${nAgenda} visita${nAgenda === 1 ? '' : 's'} para hoy`);
      await new Promise((r) => setTimeout(r, 400));
    }
    finDescarga();
    useSyncStore.getState().bumpDatosVersion();

    return {
      success: true,
      agenda: data.agenda || [],
      clientes: data.clientes || [],
      paradasNube: paradasDesdeNube(data),
      total: (data.agenda || []).length,
      dia_cobro,
      conflictosCedula,
    };
  } catch (e) {
    return { success: false, error: e.message };
  } finally {
    finDescarga();
  }
};

let refreshInFlight = null;
let syncChain = Promise.resolve();
let correccionesInFlight = null;
let lastRefreshAt = 0;

/** Limpia estado de sync en memoria al cerrar sesión (evita mezclar admin ↔ cobrador). */
export const resetEstadoSyncCobrador = () => {
  refreshInFlight = null;
  syncChain = Promise.resolve();
  lastRefreshAt = 0;
  cacheNombresOperadoresAt = 0;
  useSyncStore.getState().setDescargaRuta(false, '');
};

const SQL_IDS_COBRADOR_HUERFANOS = [
  `SELECT DISTINCT cobrador_id AS uid FROM Pagos WHERE cobrador_id IS NOT NULL`,
  `SELECT DISTINCT cobrador_id AS uid FROM Gestiones_No_Pago WHERE cobrador_id IS NOT NULL`,
  `SELECT DISTINCT cobrador_id AS uid FROM Cierre_Caja WHERE cobrador_id IS NOT NULL`,
  `SELECT DISTINCT cobrador_id AS uid FROM Solicitudes_Correccion WHERE cobrador_id IS NOT NULL`,
  `SELECT DISTINCT cobrador_registro_id AS uid FROM Prestamos WHERE cobrador_registro_id IS NOT NULL`,
  `SELECT DISTINCT cobrador_entrega_id AS uid FROM Prestamos WHERE cobrador_entrega_id IS NOT NULL`,
  `SELECT DISTINCT cobrador_id AS uid FROM Cuotas_Calendario WHERE cobrador_id IS NOT NULL`,
  `SELECT DISTINCT cobrador_opero_id AS uid FROM Renovaciones_Log WHERE cobrador_opero_id IS NOT NULL`,
  `SELECT DISTINCT cobrador_entrega_id AS uid FROM Renovaciones_Log WHERE cobrador_entrega_id IS NOT NULL`,
];

let cacheNombresOperadoresAt = 0;
const CACHE_NOMBRES_OPERADORES_MS = 6 * 60 * 60 * 1000;

/** Asegura usuario de sesión y stubs FK antes de sync (cambio admin → cobrador en el mismo dispositivo). */
export const prepararSesionCobrador = async (cobradorId, sesion = null) => {
  if (!cobradorId) return;
  await initDB();
  await repararUsuariosLocales();
  await asegurarUsuarioLocalFk(cobradorId, sesion);
  const db = await getDb();
  const ids = new Set([cobradorId]);
  for (const sql of SQL_IDS_COBRADOR_HUERFANOS) {
    try {
      for (const row of await db.getAllAsync(sql)) {
        if (row?.uid) ids.add(row.uid);
      }
    } catch {
      /* omitir */
    }
  }
  for (const uid of ids) {
    await asegurarUsuarioLocalFk(uid, sesion?.id === uid ? sesion : null);
  }

  try {
    const ahora = Date.now();
    if (!cacheNombresOperadoresAt || ahora - cacheNombresOperadoresAt > CACHE_NOMBRES_OPERADORES_MS) {
      const { adminGetCobradores, adminGetContadores } = await import('./adminCloud');
      const [cobRes, contRes] = await Promise.all([
        adminGetCobradores({ todos: true }),
        adminGetContadores({ todos: true }),
      ]);
      const ops = [
        ...(cobRes?.success ? cobRes.data || [] : []),
        ...(contRes?.success ? contRes.data || [] : []),
      ];
      await actualizarNombresOperadoresDesdeNube(ops);
      cacheNombresOperadoresAt = ahora;
    }
  } catch {
    /* sin red o sin permiso admin */
  }
};

/** Sube pendientes locales; opcional redescarga de ruta al final. */
export const refrescarDatosCobrador = async (
  cobradorId,
  { forzar = false, minIntervalMs = 12000, admin = false, redescargarRuta = false, revisarCartera = true } = {}
) => {
  if (!cobradorId) return { success: false, error: 'Sin cobrador' };

  const now = Date.now();
  if (!forzar && now - lastRefreshAt < minIntervalMs) {
    return { success: true, skipped: true };
  }

  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async () => {
    try {
      let redescargar = redescargarRuta;
      let forzarRuta = false;
      // Pull-to-refresh / forzar: primero debe poder subir; solo baja ruta si no hay pendientes.
      if (forzar) {
        await initDB();
        const db = await getDb();
        const pendPagos = await contarPendientesPagosInterno(db, cobradorId);
        if (pendPagos === 0) {
          redescargar = true;
          forzarRuta = true;
        } else {
          // Hay cobros por subir: solo push operativo, no pisar con descarga.
          redescargar = false;
          forzarRuta = false;
        }
      }
      const res = await sincronizarCobrador(cobradorId, {
        redescargarRuta: redescargar,
        forzarRedescargaRuta: forzarRuta,
        admin,
        revisarCartera,
      });
      if (res.success || res.skipped) lastRefreshAt = Date.now();
      return res;
    } catch (e) {
      console.warn('[refrescar cobrador]', e?.message || e);
      return { success: false, error: e?.message || 'Error de sincronizacion' };
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
};

const COLS_CLIENTE_SYNC = `id, primer_nombre, segundo_nombre, primer_apellido, segundo_apellido,
              nombre_completo, cedula, telefono, direccion, actividad_economica,
              latitud, longitud, latitud_cobro, longitud_cobro, cobrador_id`;

/** Incluye clientes pendientes y los referenciados por cobros/préstamos a subir. */
async function armarClientesParaSync(db, cobradorId) {
  const base = await db.getAllAsync(
    `SELECT ${COLS_CLIENTE_SYNC}
     FROM Clientes
     WHERE (cobrador_id = ? OR cobrador_id IS NULL)
       AND (
         is_synced = 0
         OR (latitud IS NOT NULL AND longitud IS NOT NULL AND IFNULL(cloud_coords_synced, 0) = 0)
         OR (latitud_cobro IS NOT NULL AND longitud_cobro IS NOT NULL AND IFNULL(cloud_coords_synced, 0) = 0)
       )`,
    [cobradorId]
  );
  const referenciados = await db.getAllAsync(
    `SELECT DISTINCT ${COLS_CLIENTE_SYNC.split(',').map((c) => `c.${c.trim()}`).join(', ')}
     FROM Clientes c
     WHERE c.id IN (
       SELECT pr.cliente_id FROM Prestamos pr
       WHERE pr.is_synced = 0 AND pr.cliente_id IS NOT NULL
         AND (pr.cobrador_registro_id = ? OR pr.cobrador_entrega_id = ?)
       UNION
       SELECT pr.cliente_id FROM Pagos pg
       INNER JOIN Prestamos pr ON pr.id = pg.prestamo_id
       WHERE pg.is_synced = 0 AND pg.cobrador_id = ?
       UNION
       SELECT pr.cliente_id FROM Gestiones_No_Pago gn
       INNER JOIN Prestamos pr ON pr.id = gn.prestamo_id
       WHERE gn.is_synced = 0 AND gn.cobrador_id = ?
     )
     AND (c.cobrador_id = ? OR c.cobrador_id IS NULL)`,
    [cobradorId, cobradorId, cobradorId, cobradorId, cobradorId]
  );
  const map = new Map();
  for (const c of [...base, ...referenciados]) {
    map.set(c.id, { ...c, cobrador_id: c.cobrador_id || cobradorId });
  }
  return [...map.values()];
}

async function enriquecerPagosParaSync(db, pagos) {
  if (!pagos.length) return pagos;
  const prestamoIds = [...new Set(pagos.map((p) => p.prestamo_id).filter(Boolean))];
  const meta = new Map();
  for (let i = 0; i < prestamoIds.length; i += 60) {
    const slice = prestamoIds.slice(i, i + 60);
    const ph = slice.map(() => '?').join(',');
    const rows = await db.getAllAsync(
      `SELECT pr.id AS prestamo_id, c.id AS cliente_id, c.cedula AS cliente_cedula
       FROM Prestamos pr
       LEFT JOIN Clientes c ON c.id = pr.cliente_id
       WHERE pr.id IN (${ph})`,
      slice
    );
    for (const r of rows) meta.set(r.prestamo_id, r);
  }
  return pagos.map((p) => {
    const m = meta.get(p.prestamo_id);
    return m ? { ...p, cliente_id: m.cliente_id, cliente_cedula: m.cliente_cedula } : p;
  });
}

async function enriquecerPrestamosParaSync(db, prestamos) {
  if (!prestamos.length) return prestamos;
  const clienteIds = [...new Set(prestamos.map((p) => p.cliente_id).filter(Boolean))];
  const cedulas = new Map();
  for (let i = 0; i < clienteIds.length; i += 60) {
    const slice = clienteIds.slice(i, i + 60);
    const ph = slice.map(() => '?').join(',');
    const rows = await db.getAllAsync(`SELECT id, cedula FROM Clientes WHERE id IN (${ph})`, slice);
    for (const r of rows) cedulas.set(r.id, r.cedula);
  }
  return prestamos.map((p) =>
    p.cliente_cedula || !p.cliente_id ? p : { ...p, cliente_cedula: cedulas.get(p.cliente_id) }
  );
}

/** Rellena lat/lng en pagos y gestiones pendientes antes del push (cumplimiento GPS). */
async function enriquecerGpsPendientesSync(db, cobradorId) {
  const pagos = await db.getAllAsync(
    `SELECT id, latitud, longitud, tipo_cobro FROM Pagos
     WHERE is_synced = 0 AND cobrador_id = ?`,
    [cobradorId]
  );
  const gestiones = await db.getAllAsync(
    'SELECT id, latitud, longitud FROM Gestiones_No_Pago WHERE is_synced = 0 AND cobrador_id = ?',
    [cobradorId]
  );
  const sinCoords = [
    ...pagos.filter((r) => String(r.tipo_cobro || '').toLowerCase() !== 'renovacion'),
    ...gestiones,
  ].filter((r) => !coordsGpsValidas(r.latitud, r.longitud));
  if (!sinCoords.length) return;

  let cache = getGpsCacheCobrador();
  const gps = await resolverGpsParaCobro(cache);
  if (!gps.success) return;

  for (const row of sinCoords) {
    const tabla = pagos.some((p) => p.id === row.id) ? 'Pagos' : 'Gestiones_No_Pago';
    await db.runAsync(`UPDATE ${tabla} SET latitud = ?, longitud = ? WHERE id = ?`, [
      gps.latitude,
      gps.longitude,
      row.id,
    ]);
  }
}

/** Push pendientes locales + redescarga ruta si hay red */
async function contarPendientesPagosInterno(db, cobradorId) {
  const r = await db.getFirstAsync(
    `SELECT COUNT(*) AS n FROM Pagos
     WHERE is_synced = 0
       AND (cobrador_id = ? OR operador_id = ?)
       AND (deleted_at IS NULL OR deleted_at = '')`,
    [cobradorId, cobradorId]
  );
  return Number(r?.n || 0);
}

function esPagoTipoRenovacion(p) {
  const t = String(p?.tipo_cobro || p?.tipo || '').toLowerCase();
  return t === 'renovacion';
}

/** Detalle legible de cobros locales aún sin subir (código, nombre, monto, tipo). */
async function listarDetallePagosPendientesInterno(db, cobradorId) {
  const rows = await db.getAllAsync(
    `SELECT pg.id, pg.prestamo_id, pg.monto_pagado, pg.fecha_pago, pg.tipo_cobro,
            c.id AS cliente_id, c.nombre_completo,
            p.saldo_pendiente
     FROM Pagos pg
     LEFT JOIN Prestamos p ON p.id = pg.prestamo_id
     LEFT JOIN Clientes c ON c.id = p.cliente_id
     WHERE pg.is_synced = 0
       AND (pg.cobrador_id = ? OR pg.operador_id = ?)
       AND (pg.deleted_at IS NULL OR pg.deleted_at = '')
     ORDER BY pg.fecha_pago DESC
     LIMIT 20`,
    [cobradorId, cobradorId]
  );
  return (rows || []).map((r) => {
    const tipo = esPagoTipoRenovacion(r)
      ? 'renovación'
      : String(r.tipo_cobro || 'abono').replace(/_/g, ' ');
    const codigo = r.cliente_id || 'sin código';
    const nombre = r.nombre_completo || 'Cliente';
    const monto = Number(r.monto_pagado || 0);
    return {
      id: r.id,
      prestamo_id: r.prestamo_id,
      codigo,
      nombre,
      monto,
      tipo,
      fecha: r.fecha_pago,
      saldo_local: r.saldo_pendiente != null ? Number(r.saldo_pendiente) : null,
      linea: `${codigo} · ${nombre}: C$ ${monto.toFixed(2)} (${tipo})`,
    };
  });
}

function motivoLegibleErrorPago(err, byId = new Map()) {
  if (!err) return null;
  const det = byId.get(err.id) || {};
  const quien = det.codigo
    ? `${det.codigo} ${det.nombre || ''}`.trim()
    : err.cliente_id || err.prestamo_id || 'Cobro';
  const monto = Number(err.monto ?? det.monto);
  const montoTxt = Number.isFinite(monto) && monto > 0 ? ` C$ ${monto.toFixed(2)}` : '';
  const code = String(err.code || '');
  const msg = String(err.message || '');

  if (code === 'monto_supera_saldo' || /monto supera saldo/i.test(msg)) {
    const saldo = Number(err.saldo_nube);
    const saldoTxt = Number.isFinite(saldo) ? ` (saldo nube C$ ${saldo.toFixed(2)})` : '';
    return `${quien}${montoTxt}: supera el saldo en la nube${saldoTxt}.`;
  }
  if (code === 'renovacion_incompleta' || /renovaci[oó]n incompleta|falta el cr[eé]dito nuevo/i.test(msg)) {
    return `${quien}${montoTxt}: renovación incompleta (falta el crédito nuevo en la nube). Se reintenta con sync completo.`;
  }
  if (code === 'caja_cerrada' || /caja ya cerrada/i.test(msg)) {
    return `${quien}${montoTxt}: la caja de ese día ya está cerrada.`;
  }
  if (code === 'pago_anulado_en_nube') {
    return `${quien}${montoTxt}: el admin anuló este cobro en la nube.`;
  }
  if (/no existe en TiDB|Prestamo .*no existe/i.test(msg)) {
    return `${quien}${montoTxt}: el préstamo aún no está en la nube.`;
  }
  if (msg) return `${quien}${montoTxt}: ${msg}`;
  return `${quien}${montoTxt}: no se pudo subir.`;
}

/**
 * Alinea pendientes locales con lo ya cobrado en nube (solo hoy por defecto).
 * Evita colgar el sync con varios días de reconciliación.
 */
async function recuperarPagosPendientesContraNube(cobradorId, { soloHoy = true } = {}) {
  if (!cobradorId) return { recuperados: 0, renovacionesPendientes: 0, pendientes: [] };
  const db = await getDb();
  const dias = new Set([hoyISO()]);
  if (!soloHoy) {
    const diasRows = await db.getAllAsync(
      `SELECT DISTINCT substr(fecha_pago, 1, 10) AS dia
       FROM Pagos
       WHERE is_synced = 0
         AND (cobrador_id = ? OR operador_id = ?)
         AND (deleted_at IS NULL OR deleted_at = '')
       ORDER BY dia DESC
       LIMIT 2`,
      [cobradorId, cobradorId]
    );
    for (const r of diasRows || []) {
      if (r?.dia) dias.add(r.dia);
    }
  }
  let recuperados = 0;
  for (const dia of dias) {
    try {
      const rep = await Promise.race([
        reconciliarPagosDelDiaConNubeOnline(cobradorId, dia),
        new Promise((_, rej) => setTimeout(() => rej(new Error('timeout reconciliar')), 12000)),
      ]);
      recuperados += Number(rep?.eliminados || 0) + Number(rep?.importados || 0);
    } catch {
      /* siguiente día */
    }
  }
  try {
    await limpiarPendientesSyncCobrador(db, cobradorId);
  } catch {
    /* */
  }
  const pendientes = await listarDetallePagosPendientesInterno(db, cobradorId);
  return {
    recuperados,
    renovacionesPendientes: pendientes.filter((p) => p.tipo === 'renovación').length,
    pendientes,
  };
}

/**
 * Había una descarga diferida pendiente.
 * Por defecto SOLO marca banner (no baja ruta sola tras subir cobros).
 * Con forzar:true descarga (pull / botón sync).
 */
async function completarDescargaCarteraDiferida(cobradorId, db, { admin = false, forzar = false } = {}) {
  const row = await db.getFirstAsync(
    `SELECT valor FROM Sync_Metadata WHERE clave = 'cartera_pendiente_descarga'`
  );
  if (!row?.valor) return false;
  if (!forzar) {
    try {
      useSyncStore.getState().setRutaDesactualizada?.(true);
    } catch {
      /* */
    }
    return false;
  }
  const res = await descargarRutaDelDia(cobradorId, { admin });
  if (!res.success) return false;
  await guardarCarteraVersionLocal(db, cobradorId, String(row.valor));
  await db.runAsync(`DELETE FROM Sync_Metadata WHERE clave = 'cartera_pendiente_descarga'`);
  try {
    useSyncStore.getState().setRutaDesactualizada?.(false);
  } catch {
    /* */
  }
  return true;
}

async function sincronizarCobradorCore(
  cobradorId,
  {
    redescargarRuta = false,
    admin = false,
    revisarCartera = false,
    silencioso = false,
    forzarRedescargaRuta = false,
    soloOperativo = false,
    batchSize = PUSH_LOTE_COBROS,
  } = {}
) {
  await prepararSesionCobrador(cobradorId, useAuthStore.getState().usuario);
  if (!silencioso) useSyncStore.getState().setSincronizando(true);
  // Push operativo silencioso (p. ej. tras cobro): reutilizar health reciente.
  // Evita 2º /health forzoso y no cambia cuándo se marca is_synced.
  const pushRapido = !!(silencioso && soloOperativo);
  if (!pushRapido) invalidateApiHealth();
  const online = await verificarConexionServidor({ force: !pushRapido });
  if (!online.online) {
    await finalizarEstadoSync(false, cobradorId);
    return { success: false, offline: true, procesados: 0 };
  }

  const db = await getDb();
  try {
    await limpiarPendientesSyncCobrador(db, cobradorId);
  } catch {
    /* ignorar */
  }

  try {
    await limpiarPrestamoGarantiasHuerfanas(db);
  } catch {
    /* ignorar */
  }

  const pagosPendientesCount = await contarPendientesPagosInterno(db, cobradorId);
  let prestamosPendientesCount = 0;
  try {
    const prestPend = await db.getFirstAsync(
      `SELECT COUNT(*) AS n FROM Prestamos
       WHERE is_synced = 0
         AND (cobrador_registro_id = ? OR cobrador_entrega_id = ?)
         AND (deleted_at IS NULL OR deleted_at = '')`,
      [cobradorId, cobradorId]
    );
    prestamosPendientesCount = Number(prestPend?.n || 0);
  } catch {
    prestamosPendientesCount = 0;
  }
  const gestRow = await db.getFirstAsync(
    `SELECT COUNT(*) AS n FROM Gestiones_No_Pago
     WHERE is_synced = 0 AND (cobrador_id = ? OR operador_id = ?)
       AND (deleted_at IS NULL OR deleted_at = '')`,
    [cobradorId, cobradorId]
  );
  const gestionesPendientesCount = Number(gestRow?.n || 0);
  const cierresPendCount = await db.getFirstAsync(
    `SELECT COUNT(*) AS n FROM Cierre_Caja WHERE is_synced = 0 AND cobrador_id = ?`,
    [cobradorId]
  );
  // Si hay créditos nuevos sin subir, nunca usar modo solo-cobros (omitiría Prestamos).
  let modoOperativo =
    soloOperativo ||
    (silencioso &&
      !forzarRedescargaRuta &&
      (pagosPendientesCount > 0 || gestionesPendientesCount > 0 || Number(cierresPendCount?.n || 0) > 0));
  if (modoOperativo && prestamosPendientesCount > 0) {
    modoOperativo = false;
  }

  if (!redescargarRuta && !modoOperativo) {
    try {
      const row = await db.getFirstAsync(
        `SELECT COUNT(*) AS n FROM Clientes c
         WHERE (c.cobrador_id = ? OR c.id IN (
           SELECT rc.cliente_id FROM Ruta_Clientes rc
           INNER JOIN Rutas r ON r.id = rc.ruta_id AND r.cobrador_id = ? AND r.activa = 1
         ))
         AND (c.deleted_at IS NULL OR c.deleted_at = '')`,
        [cobradorId, cobradorId]
      );
      if (Number(row?.n || 0) === 0) redescargarRuta = true;
    } catch {
      redescargarRuta = true;
    }
  }

  let carteraVersionPendiente = null;
  // Siempre alinear clientes locales con IDs de nube (purga reasignados),
  // aunque el sync sea operativo / con cobros pendientes.
  try {
    const revCartera = await revisarCarteraVersionNube(cobradorId, db);
    if (revCartera?.cambio) {
      carteraVersionPendiente = revCartera.version;
      try {
        useSyncStore.getState().setRutaDesactualizada?.(true);
      } catch {
        /* */
      }
      if (!modoOperativo) {
        const sinPendientes =
          pagosPendientesCount === 0 &&
          gestionesPendientesCount === 0 &&
          Number(cierresPendCount?.n || 0) === 0;
        if (sinPendientes || forzarRedescargaRuta || (redescargarRuta && !silencioso)) {
          redescargarRuta = true;
        }
      }
    }
  } catch {
    /* ignorar */
  }

  // Prioridad estricta: con cobros pendientes NUNCA bajar ruta completa
  // (ni con forzarRedescargaRuta). Primero subir; la descarga espera.
  const bloquearDescargaPorPendientes = () => {
    if (pagosPendientesCount > 0) {
      redescargarRuta = false;
      forzarRedescargaRuta = false;
    }
  };
  bloquearDescargaPorPendientes();
  if (!modoOperativo && (revisarCartera || redescargarRuta)) {
    if (await migracionCuotasPurgeV2(db, cobradorId)) {
      redescargarRuta = true;
    }
  }
  bloquearDescargaPorPendientes();

  let prestamos = [];
  let fiadoresMap = new Map();
  let garantias = [];
  let prestamo_garantias = [];
  let cuotas = [];
  let renovaciones = [];

  if (!modoOperativo) {
    try {
      const repair = await db.getFirstAsync(`SELECT valor FROM Sync_Metadata WHERE clave = 'fiador_sync_repair_v3'`);
      if (!repair) {
        await db.runAsync(`
          UPDATE Fiadores SET is_synced = 0
          WHERE id IN (
            SELECT p.fiador_id FROM Prestamos p
            WHERE p.fiador_id IS NOT NULL AND p.is_synced = 0
          )
        `);
        await db.runAsync(
          `INSERT INTO Sync_Metadata (clave, valor) VALUES ('fiador_sync_repair_v3', '1')
           ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor`
        );
      }
    } catch {
      /* ignorar */
    }

    prestamos = await enriquecerPrestamosParaSync(
      db,
      await db.getAllAsync(
        `SELECT DISTINCT p.id, p.cliente_id, p.fiador_id,
                p.monto_desembolsado, p.plazo_semanas, p.tasa_interes_aplicada,
                p.cuota_semanal_base, p.monto_total_pagar, p.saldo_pendiente, p.dias_de_cobro,
                p.frecuencia_semana, p.fecha_desembolso, p.renovacion_previa_id, p.estado,
                p.numero_recibo_fisico, p.cobrador_registro_id, p.cobrador_entrega_id
         FROM Prestamos p
         LEFT JOIN Fiadores f ON p.fiador_id = f.id
         WHERE (
             p.cobrador_registro_id = ?
             OR p.cobrador_entrega_id = ?
             OR (p.fiador_id IS NOT NULL AND (f.id IS NULL OR f.is_synced = 0))
           )
           AND (
             p.is_synced = 0
             OR (p.fiador_id IS NOT NULL AND (f.id IS NULL OR f.is_synced = 0))
           )`,
        [cobradorId, cobradorId]
      )
    );
    prestamos = await sanitizarPrestamosPushConLiquidacionPendiente(db, prestamos, cobradorId);

    const fiadorIdsPrestamo = [...new Set(prestamos.map((p) => p.fiador_id).filter(Boolean))];
    const fiadoresBase = await db.getAllAsync(
      `SELECT f.id, f.cliente_id, f.cedula, f.nombre_completo, f.telefono, f.direccion
       FROM Fiadores f
       WHERE f.is_synced = 0
         AND f.cliente_id IN (
           SELECT c.id FROM Clientes c WHERE c.cobrador_id = ? OR c.cobrador_id IS NULL
         )`,
      [cobradorId]
    );
    let fiadoresExtra = [];
    if (fiadorIdsPrestamo.length) {
      const ph = fiadorIdsPrestamo.map(() => '?').join(',');
      fiadoresExtra = await db.getAllAsync(
        `SELECT id, cliente_id, cedula, nombre_completo, telefono, direccion
         FROM Fiadores WHERE id IN (${ph})`,
        fiadorIdsPrestamo
      );
    }
    for (const f of [...fiadoresBase, ...fiadoresExtra]) fiadoresMap.set(f.id, f);

    const gar = await armarGarantiasYVinculosSync(db, prestamos);
    garantias = gar.garantias;
    prestamo_garantias = gar.prestamo_garantias;

    const prestamoIds = [...new Set(prestamos.map((p) => p.id).filter(Boolean))];
    cuotas = [];
    if (prestamoIds.length) {
      for (let i = 0; i < prestamoIds.length; i += 60) {
        const slice = prestamoIds.slice(i, i + 60);
        const ph = slice.map(() => '?').join(',');
        const rows = await db.getAllAsync(
          `SELECT * FROM Renovaciones_Log
           WHERE is_synced = 0
             AND (
               cobrador_opero_id = ? OR cobrador_entrega_id = ?
               OR prestamo_nuevo_id IN (${ph}) OR prestamo_anterior_id IN (${ph})
             )`,
          [cobradorId, cobradorId, ...slice, ...slice]
        );
        renovaciones = renovaciones.concat(rows);
      }
    } else {
      renovaciones = await db.getAllAsync(
        `SELECT * FROM Renovaciones_Log
         WHERE is_synced = 0 AND (cobrador_opero_id = ? OR cobrador_entrega_id = ?)`,
        [cobradorId, cobradorId]
      );
    }
    const renovMap = new Map();
    for (const r of renovaciones) renovMap.set(r.id, r);
    renovaciones = [...renovMap.values()];
  }

  await enriquecerGpsPendientesSync(db, cobradorId);

  const pagosRaw = await db.getAllAsync(
    `SELECT * FROM Pagos WHERE is_synced = 0 AND (cobrador_id = ? OR operador_id = ?)
       AND (deleted_at IS NULL OR deleted_at = '')`,
    [cobradorId, cobradorId]
  );
  // Modo operativo (solo cobros): nunca subir pagos de renovación solos.
  const pagosParaSync = modoOperativo
    ? pagosRaw.filter((p) => {
        const t = String(p.tipo_cobro || p.tipo || '').toLowerCase();
        return t !== 'renovacion';
      })
    : pagosRaw;
  const hayLiquidacionPendiente = pagosParaSync.some(
    (p) => p.tipo_cobro === 'liquidacion' || p.tipo === 'liquidacion'
  );
  // Abono normal operativo+silencioso: no bajar cartera antes del push (saldos después).
  // Liquidación sí requiere saldo fresco de nube.
  const saltarSaldosPrePush = modoOperativo && silencioso && !hayLiquidacionPendiente;
  if (
    !saltarSaldosPrePush &&
    (hayLiquidacionPendiente || !silencioso || pagosPendientesCount > 0)
  ) {
    await actualizarSaldosLocalesDesdeNube(db, cobradorId, { excluirConPendientes: true });
  }

  let pagosPendientes = await recalcularMontosLiquidacionPendientes(
    db,
    await enriquecerPagosParaSync(
      db,
      pagosParaSync.map((p) => ({
        ...p,
        cobrador_id: cobradorId,
        operador_id: p.operador_id || cobradorId,
        tipo_cobro: p.tipo_cobro || p.tipo || null,
        es_liquidacion:
          p.tipo_cobro === 'liquidacion' || p.tipo === 'liquidacion' ? 1 : p.es_liquidacion || 0,
      }))
    ),
    cobradorId
  );

  if (modoOperativo && pagosPendientes.length > batchSize) {
    pagosPendientes = pagosPendientes.slice(0, batchSize);
  }

  const gestionesPend = await db.getAllAsync(
    `SELECT * FROM Gestiones_No_Pago
     WHERE is_synced = 0 AND (cobrador_id = ? OR operador_id = ?)
       AND (deleted_at IS NULL OR deleted_at = '')`,
    [cobradorId, cobradorId]
  );
  const solicitudesPend = await db.getAllAsync(
    'SELECT * FROM Solicitudes_Correccion WHERE is_synced = 0 AND cobrador_id = ?',
    [cobradorId]
  );
  const cierresPend = await db.getAllAsync(
    `SELECT id, cobrador_id, fecha_cierre, monto_efectivo, transacciones, observaciones, latitud, longitud
     FROM Cierre_Caja WHERE is_synced = 0 AND cobrador_id = ?`,
    [cobradorId]
  );
  const visitasAdicionalesPend = await obtenerAdicionalesPendientesSync(cobradorId);

  const payload = modoOperativo
    ? {
        cobradorId,
        pagos: pagosPendientes,
        gestiones: gestionesPend,
        clientes: [],
        fiadores: [],
        prestamos: [],
        cuotas: [],
        garantias: [],
        prestamo_garantias: [],
        renovaciones: [],
        solicitudes_correccion: solicitudesPend,
        cierres: cierresPend,
        visitas_adicionales: visitasAdicionalesPend,
      }
    : {
        cobradorId,
        pagos: pagosPendientes,
        gestiones: gestionesPend,
        clientes: await armarClientesParaSync(db, cobradorId),
        fiadores: [...fiadoresMap.values()],
        prestamos,
        cuotas,
        garantias,
        prestamo_garantias,
        renovaciones,
        solicitudes_correccion: solicitudesPend,
        cierres: cierresPend,
        visitas_adicionales: visitasAdicionalesPend,
      };

  try {
    const resp = await api.post('/cobrador/sync/push', payload, {
      timeout: modoOperativo ? 35000 : 50000,
    });
    const data = resp.data;
    if (!data.success && !data.procesados) {
      await finalizarEstadoSync(false, cobradorId);
      return { success: false, error: data.message || data.errores?.[0]?.message || 'Sync fallido' };
    }

    const conflictosPago = (data.errores || []).filter((e) => e.code === 'cobro_ya_registrado');
    for (const err of conflictosPago) {
      await marcarPagoLocalComoSincronizado(db, err.id);
      await db.runAsync(`UPDATE Pagos SET deleted_at = datetime('now') WHERE id = ?`, [err.id]);
    }
    if (conflictosPago.length) {
      redescargarRuta = true;
    }

    const saldoExcedido = (data.errores || []).filter(
      (e) =>
        e.code === 'monto_supera_saldo' ||
        String(e.message || '').toLowerCase().includes('monto supera saldo')
    );
    for (const err of saldoExcedido) {
      await conservarPagoLocalPendienteSaldo(db, err);
    }
    if (saldoExcedido.length) {
      try {
        await actualizarSaldosLocalesDesdeNube(db, cobradorId, { excluirConPendientes: true });
      } catch {
        /* reintento en próximo sync */
      }
    }

    const cajaCerradaErrs = (data.errores || []).filter((e) => e.code === 'caja_cerrada');
    // No marcar synced: el cobro queda local hasta que admin reabra el día.
    if (cajaCerradaErrs.length) {
      redescargarRuta = true;
    }

    const renovIncompletaErrs = (data.errores || []).filter(
      (e) =>
        e.code === 'renovacion_incompleta' ||
        /renovaci[oó]n incompleta|falta el cr[eé]dito nuevo/i.test(String(e.message || ''))
    );

    const pagosAnuladosNube = (data.errores || []).filter((e) => e.code === 'pago_anulado_en_nube');
    if (pagosAnuladosNube.length) {
      const { inicio, fin } = rangoDiaNicaraguaISO(hoyISO());
      for (const err of pagosAnuladosNube) {
        await aplicarAnulacionPagoLocal(
          db,
          { id: err.id, prestamo_id: err.prestamo_id },
          { inicio, fin }
        );
      }
      useSyncStore.getState().bumpDatosVersion();
      redescargarRuta = true;
    }

    for (const err of (data.errores || []).filter((e) => e.code === 'cierre_duplicado')) {
      if (err.id) await db.runAsync('UPDATE Cierre_Caja SET is_synced = 1 WHERE id = ?', [err.id]);
    }
    for (const err of (data.errores || []).filter((e) => e.code === 'gestion_ya_registrada')) {
      if (err.id) await db.runAsync('UPDATE Gestiones_No_Pago SET is_synced = 1 WHERE id = ?', [err.id]);
    }

    if (data.idMapClientes) {
      for (const [localId, cloudId] of Object.entries(data.idMapClientes)) {
        if (localId === cloudId) continue;
        await migrarIdClienteLocal(db, localId, cloudId, cobradorId);
      }
    }

    if (data.idMapPrestamos) {
      for (const [localId, cloudId] of Object.entries(data.idMapPrestamos)) {
        if (localId === cloudId) continue;
        await db.runAsync('UPDATE Pagos SET prestamo_id = ? WHERE prestamo_id = ?', [cloudId, localId]);
        await db.runAsync('UPDATE Gestiones_No_Pago SET prestamo_id = ? WHERE prestamo_id = ?', [
          cloudId,
          localId,
        ]);
        await db.runAsync('UPDATE Cuotas_Calendario SET prestamo_id = ? WHERE prestamo_id = ?', [
          cloudId,
          localId,
        ]);
      }
    }

    if (data.idMapFiadores) {
      for (const [localId, cloudId] of Object.entries(data.idMapFiadores)) {
        if (localId === cloudId) continue;
        await migrarIdFiadorLocal(db, localId, cloudId);
      }
    }

    await aplicarFiadorIdPorPrestamo(db, data.fiadorIdPorPrestamo, data.idMapFiadores);

    const synced = data.synced || {};
    // Legacy: APIs viejas podían pedir borrar cobros "duplicados" por otro id.
    // Nunca borrar: solo reencolar. El duplicado seguro es mismo id (ya synced arriba).
    for (const dup of synced.pagos_id_duplicados || []) {
      if (!dup?.local_id || dup.local_id === dup.nube_id) continue;
      await db.runAsync(
        `UPDATE Pagos SET is_synced = 0, deleted_at = NULL, updated_at = datetime('now') WHERE id = ?`,
        [dup.local_id]
      );
    }
    const idMapFiadores = data.idMapFiadores || {};
    const marcarFiadorIds = (ids) =>
      [...new Set((ids || []).filter(Boolean).map((id) => resolverIdFiadorSync(id, idMapFiadores)))];

    await marcarIdsEnLote(db, 'UPDATE Pagos SET is_synced = 1', synced.pagos);
    await marcarPrestamosSyncTrasPagos(db, synced.pagos);
    await marcarIdsEnLote(db, 'UPDATE Gestiones_No_Pago SET is_synced = 1', synced.gestiones);

    const clientesOk = synced.clientes?.length
      ? synced.clientes
      : payload.clientes.map((c) => c.id);
    for (const localId of clientesOk) {
      const cloudId = data.idMapClientes?.[localId] || localId;
      if (cloudId !== localId && data.idMapClientes?.[localId]) {
        continue;
      }
      await db.runAsync(
        'UPDATE Clientes SET is_synced = 1, cloud_coords_synced = 1, cobrador_id = COALESCE(cobrador_id, ?) WHERE id = ?',
        [cobradorId, localId]
      );
    }

    await marcarIdsEnLote(db, 'UPDATE Fiadores SET is_synced = 1', marcarFiadorIds(synced.fiadores));

    const prestamosConfirmados = new Set(synced.prestamos || []);
    const fiadoresConfirmados = new Set();
    for (const id of synced.fiadores || []) {
      fiadoresConfirmados.add(id);
      fiadoresConfirmados.add(resolverIdFiadorSync(id, idMapFiadores));
    }
    for (const fid of Object.values(data.fiadorIdPorPrestamo || {})) {
      if (fid) {
        fiadoresConfirmados.add(fid);
        fiadoresConfirmados.add(resolverIdFiadorSync(fid, idMapFiadores));
      }
    }

    for (const pid of prestamosConfirmados) {
      const row = await db.getFirstAsync(`SELECT fiador_id FROM Prestamos WHERE id = ?`, [pid]);
      const requiereFiador = !!row?.fiador_id;
      if (requiereFiador) {
        const fid = resolverIdFiadorSync(row.fiador_id, idMapFiadores);
        if (!fid || !fiadoresConfirmados.has(fid)) {
          continue;
        }
      }
      await db.runAsync('UPDATE Prestamos SET is_synced = 1 WHERE id = ?', [pid]);
    }

    await marcarIdsEnLote(db, 'UPDATE Cuotas_Calendario SET is_synced = 1', synced.cuotas);
    await db.runAsync(`UPDATE Cuotas_Calendario SET is_synced = 1 WHERE is_synced = 0`);
    await marcarIdsEnLote(db, 'UPDATE Garantias SET is_synced = 1', synced.garantias);
    for (const key of synced.prestamo_garantias || []) {
      const [prestamoId, garantiaId] = String(key).split('-');
      if (prestamoId && garantiaId) {
        await db.runAsync(
          'UPDATE Prestamo_Garantias SET is_synced = 1 WHERE prestamo_id = ? AND garantia_id = ?',
          [prestamoId, garantiaId]
        );
      }
    }
    await marcarIdsEnLote(db, 'UPDATE Renovaciones_Log SET is_synced = 1', synced.renovaciones);
    await marcarIdsEnLote(db, 'UPDATE Solicitudes_Correccion SET is_synced = 1', synced.solicitudes_correccion);
    await marcarIdsEnLote(db, 'UPDATE Cierre_Caja SET is_synced = 1', synced.cierres);
    if ((synced.visitas_adicionales || []).length) {
      await marcarAdicionalesSync(synced.visitas_adicionales);
    }

    try {
      await reconciliarPagosDuplicadosDelDia(db, cobradorId, hoyISO());
      await limpiarPendientesSyncCobrador(db, cobradorId);
      if (!silencioso) {
        await reconciliarPagosPendientesMultidia(cobradorId);
        await reconciliarPagosDelDiaConNubeOnline(cobradorId, hoyISO());
      }
    } catch {
      /* omitir */
    }

    // Solo marcar synced los IDs confirmados por el servidor (data.synced).
    // No usar fallback que marque todo el payload sin confirmación.

    if ((synced.pagos?.length || 0) > 0 || (data.errores || []).some((e) => e.code === 'cobro_ya_registrado')) {
      const saldosOk = await actualizarSaldosLocalesDesdeNube(db, cobradorId, {
        excluirConPendientes: true,
      });
      if (saldosOk) useSyncStore.getState().bumpDatosVersion();
    }

    let correccionesPost = { anulaciones: 0, aplicados: 0 };
    const idsGestionesSubidas = synced.gestiones || [];
    const debeDescargarRuta = !!redescargarRuta;
    if (redescargarRuta) {
      correccionesPost = await pullCorreccionesAdminLigero(cobradorId, db, {
        idsGestionesProtegidas: idsGestionesSubidas,
      });
      await db.runAsync(`DELETE FROM Sync_Metadata WHERE clave = 'cartera_pendiente_descarga'`);
    } else {
      correccionesPost = await pullCorreccionesAdminLigero(cobradorId, db, {
        idsGestionesProtegidas: idsGestionesSubidas,
      });
      await actualizarCoordsClientesDesdeNube(cobradorId, db);
    }

    const pendPagosFinal = await contarPendientesPagosInterno(db, cobradorId);
    if (pendPagosFinal === 0 && !debeDescargarRuta) {
      await completarDescargaCarteraDiferida(cobradorId, db, { admin });
    }

    const detallePendientes = pendPagosFinal
      ? await listarDetallePagosPendientesInterno(db, cobradorId)
      : [];
    const byId = new Map(detallePendientes.map((d) => [d.id, d]));
    // También mapear errores de pagos que ya subieron parcialmente
    for (const p of pagosPendientes || []) {
      if (p?.id && !byId.has(p.id)) {
        byId.set(p.id, {
          id: p.id,
          codigo: p.cliente_id,
          nombre: null,
          monto: Number(p.monto_pagado || 0),
        });
      }
    }
    const erroresPago = (data.errores || []).filter((e) => e.tipo === 'pago' || e.id);
    const motivos = [];
    const seenMotivo = new Set();
    for (const err of [
      ...saldoExcedido,
      ...renovIncompletaErrs,
      ...cajaCerradaErrs,
      ...erroresPago,
    ]) {
      const m = motivoLegibleErrorPago(err, byId);
      if (m && !seenMotivo.has(m)) {
        seenMotivo.add(m);
        motivos.push(m);
      }
    }

    await finalizarEstadoSync((data.success !== false || data.partial) && (data.procesados || 0) >= 0, cobradorId);
    const partial = Boolean(data.partial) || ((data.errores?.length || 0) > 0 && (data.procesados || 0) > 0);
    return {
      success: data.success !== false || partial,
      partial,
      procesados: data.procesados,
      pendientesRestantes: pendPagosFinal,
      anulaciones: correccionesPost.anulaciones || 0,
      _descargarRuta: debeDescargarRuta,
      _carteraVersion: carteraVersionPendiente,
      error: motivos[0] || data.errores?.[0]?.message,
      conflictosPago: conflictosPago.length,
      saldoExcedido: saldoExcedido.length,
      cajaCerrada: cajaCerradaErrs.length,
      renovacionIncompleta: renovIncompletaErrs.length,
      needsFullSync: renovIncompletaErrs.length > 0 || detallePendientes.some((d) => d.tipo === 'renovación'),
      detallePendientes,
      motivos,
      mensajePartial: partial
        ? `${data.procesados || 0} registro(s) subidos; ${(data.errores || []).length} pendiente(s) de revisión.`
        : null,
      mensajeConflictos:
        conflictosPago.length > 0
          ? 'Algunos cobros locales ya estaban registrados en la nube (p. ej. cobró el administrador). Se corrigió su dispositivo.'
          : null,
      mensajeSaldoExcedido:
        saldoExcedido.length > 0
          ? motivos.find((m) => /supera el saldo/i.test(m)) ||
            'Un cobro local difiere del saldo en la nube. Se conservó en el teléfono y se reintentará al sincronizar.'
          : null,
      mensajeCajaCerrada:
        cajaCerradaErrs.length > 0
          ? `${cajaCerradaErrs.length} cobro(s)/gestión(es) no subieron: la caja de ese día ya está cerrada. Pida al admin reabrir el día o registrar en modo campo.`
          : null,
      mensajeRenovacionIncompleta:
        renovIncompletaErrs.length > 0
          ? 'Hay una renovación incompleta: el crédito nuevo debe subir antes del cobro. Se reintenta con sincronización completa.'
          : null,
    };
  } catch (e) {
    if (esCuentaInactivaResponse(e)) {
      useAuthStore.getState().cerrarSesion();
      await finalizarEstadoSync(false, cobradorId);
      return { success: false, code: 'cuenta_inactiva', error: mensajeCuentaInactiva(e) };
    }
    const msg = e.response?.data?.message || e.response?.data?.errores?.[0]?.message || e.message;
    await finalizarEstadoSync(false, cobradorId);
    return { success: false, error: msg };
  }
}

export const sincronizarCobrador = async (cobradorId, opts = {}) => {
  if (!cobradorId) return { success: false, error: 'Sin cobrador' };
  const task = syncChain.then(async () => {
    const res = await enqueueDb(async () => sincronizarCobradorCore(cobradorId, opts));
    if (res?._descargarRuta) {
      const dl = await descargarRutaDelDia(cobradorId, { admin: opts.admin });
      if (dl.success) {
        try {
          const db = await getDb();
          if (res._carteraVersion) {
            await guardarCarteraVersionLocal(db, cobradorId, res._carteraVersion);
          }
          await db.runAsync(`DELETE FROM Sync_Metadata WHERE clave = 'cartera_pendiente_descarga'`);
        } catch {
          /* ignorar */
        }
      }
      return { ...res, descargaRuta: dl };
    }
    return res;
  });
  syncChain = task.catch(() => {});
  return task;
};

/** Sube cobros pendientes con reintentos; difiere descarga de ruta hasta vaciar la cola. */
export const pushPendientesConReintento = async (
  cobradorId,
  {
    maxIntentos = 5,
    silencioso = true,
    admin = false,
    soloOperativo = true,
    /** Tras cobro: omitir reconciliación previa (hasta ~12s). La recuperación sigue en sync periódico. */
    omitirRecuperacion = false,
  } = {}
) => {
  if (!cobradorId) return { success: false, error: 'Sin cobrador' };
  await initDB();
  const db0 = await getDb();
  try {
    await limpiarPendientesSyncCobrador(db0, cobradorId);
  } catch {
    /* ignorar */
  }

  let recuperacion = { recuperados: 0, renovacionesPendientes: 0, pendientes: [] };
  if (!omitirRecuperacion) {
    try {
      recuperacion = await recuperarPagosPendientesContraNube(cobradorId, { soloHoy: true });
    } catch {
      /* continuar con push */
    }
  } else {
    try {
      const pendientes = await listarDetallePagosPendientesInterno(db0, cobradorId);
      recuperacion = {
        recuperados: 0,
        renovacionesPendientes: pendientes.filter((p) => p.tipo === 'renovación').length,
        pendientes,
      };
    } catch {
      /* continuar */
    }
  }

  // Renovaciones / créditos nuevos no suben en modo operativo (solo cobros): forzar sync completo.
  let modoOperativo = soloOperativo;
  if (modoOperativo && (recuperacion.renovacionesPendientes || 0) > 0) {
    modoOperativo = false;
  }
  if (modoOperativo) {
    try {
      const prestPend = await db0.getFirstAsync(
        `SELECT COUNT(*) AS n FROM Prestamos
         WHERE is_synced = 0
           AND (cobrador_registro_id = ? OR cobrador_entrega_id = ?)
           AND (deleted_at IS NULL OR deleted_at = '')`,
        [cobradorId, cobradorId]
      );
      if (Number(prestPend?.n || 0) > 0) modoOperativo = false;
    } catch {
      /* ignorar */
    }
  }

  const pendInicial = await contarPendientesSyncCobrador(db0, cobradorId);
  if (pendInicial === 0) {
    await completarDescargaCarteraDiferida(cobradorId, db0, { admin });
    return {
      success: true,
      procesados: 0,
      pendientesRestantes: 0,
      recuperados: recuperacion.recuperados || 0,
      detallePendientes: [],
      motivos: [],
    };
  }

  // Cap duro: evita quedarse minutos en "Sync..." en redes lentas.
  const intentosMax = Math.min(4, Math.max(2, maxIntentos));
  let ultimo = { success: true, procesados: 0, pendientesRestantes: pendInicial };
  let offlineStreak = 0;
  let sinProgresoSeguidos = 0;
  let hizoFullSyncPorRenov = !modoOperativo && soloOperativo;

  for (let i = 0; i < intentosMax; i++) {
    const db = await getDb();
    const pendAntes = await contarPendientesSyncCobrador(db, cobradorId);
    if (pendAntes === 0) {
      await completarDescargaCarteraDiferida(cobradorId, db, { admin });
      return {
        ...ultimo,
        success: true,
        pendientesRestantes: 0,
        recuperados: recuperacion.recuperados || 0,
        detallePendientes: [],
        motivos: ultimo.motivos || [],
      };
    }

    if (offlineStreak > 0) invalidateApiHealth();
    const net = await verificarConexionServidor({ force: offlineStreak > 0 || i === 0, timeout: 10000, retries: 1 });
    if (!net.online) {
      offlineStreak += 1;
      ultimo = {
        ...ultimo,
        success: false,
        offline: true,
        pendientesRestantes: pendAntes,
        error: net.error || 'Sin respuesta del backend configurado',
      };
      if (offlineStreak < 2) {
        await sleep(500);
        continue;
      }
      break;
    }
    offlineStreak = 0;

    if (ultimo.needsFullSync && modoOperativo) {
      modoOperativo = false;
      hizoFullSyncPorRenov = true;
    }

    ultimo = await sincronizarCobrador(cobradorId, {
      redescargarRuta: false,
      revisarCartera: false,
      silencioso: true, // no dejar spinner global colgado en cada intento
      admin,
      soloOperativo: modoOperativo,
      batchSize: PUSH_LOTE_COBROS,
    });

    if (ultimo.offline) {
      offlineStreak += 1;
      if (offlineStreak < 2) {
        await sleep(500);
        continue;
      }
      break;
    }

    const pendDespues = await contarPendientesSyncCobrador(db, cobradorId);
    ultimo.pendientesRestantes = pendDespues;
    if (pendDespues === 0) {
      await completarDescargaCarteraDiferida(cobradorId, db, { admin });
      return {
        ...ultimo,
        success: true,
        recuperados: recuperacion.recuperados || 0,
        detallePendientes: [],
      };
    }

    if (ultimo.renovacionIncompleta && modoOperativo) {
      modoOperativo = false;
      hizoFullSyncPorRenov = true;
      sinProgresoSeguidos = 0;
      continue;
    }

    const huboProgreso =
      pendDespues < pendAntes || (ultimo.procesados || 0) > 0 || ultimo.partial;
    if (huboProgreso) {
      sinProgresoSeguidos = 0;
      continue;
    }

    sinProgresoSeguidos += 1;
    if (sinProgresoSeguidos >= 1 && !ultimo.partial) {
      if (modoOperativo && !hizoFullSyncPorRenov) {
        modoOperativo = false;
        hizoFullSyncPorRenov = true;
        sinProgresoSeguidos = 0;
        continue;
      }
      break;
    }
    await sleep(300);
  }

  const db = await getDb();
  let detallePendientes = await listarDetallePagosPendientesInterno(db, cobradorId);
  let motivos = Array.isArray(ultimo.motivos) ? [...ultimo.motivos] : [];
  try {
    const diag = await Promise.race([
      diagnosticarPagosPendientes(cobradorId),
      new Promise((_, rej) => setTimeout(() => rej(new Error('timeout diagnóstico')), 15000)),
    ]);
    detallePendientes = diag.pendientes?.length ? diag.pendientes : detallePendientes;
    if (diag.motivos?.length) motivos = diag.motivos;
    if (diag.recuperados > 0) {
      ultimo.recuperados = (ultimo.recuperados || 0) + diag.recuperados;
    }
  } catch {
    if (!motivos.length) {
      motivos = detallePendientes.map(
        (d) => `${d.linea}: no subió (revise red o avise al admin con el código).`
      );
    }
  }
  try {
    useSyncStore.getState().setSincronizando(false);
  } catch {
    /* */
  }
  ultimo.pendientesRestantes = await contarPendientesPagosInterno(db, cobradorId);
  ultimo.detallePendientes = detallePendientes;
  ultimo.motivos = motivos.length
    ? motivos
    : detallePendientes.map((d) => `${d.linea}: no subió (sin motivo del servidor).`);
  ultimo.recuperados = recuperacion.recuperados || ultimo.recuperados || 0;
  if (detallePendientes.some((d) => d.tipo === 'renovación')) {
    ultimo.needsFullSync = true;
  }
  if (!ultimo.error && motivos[0]) ultimo.error = motivos[0];
  return ultimo;
};

export const contarPendientesPagos = async (cobradorId) => {
  if (!cobradorId) return 0;
  await initDB();
  const db = await getDb();
  return contarPendientesPagosInterno(db, cobradorId);
};

/** Lista cobros locales pendientes de subir (para alertas claras). */
export const listarDetallePagosPendientes = async (cobradorId) => {
  if (!cobradorId) return [];
  await initDB();
  const db = await getDb();
  return listarDetallePagosPendientesInterno(db, cobradorId);
};

/**
 * Explica por qué cada cobro pendiente no sube (cruce local vs nube).
 * Siempre devuelve motivos legibles aunque el servidor no haya mandado errores.
 */
export const diagnosticarPagosPendientes = async (cobradorId) => {
  if (!cobradorId) {
    return { pendientes: [], motivos: ['Sin cobrador en sesión.'], online: false };
  }
  await initDB();
  const db = await getDb();
  const pendientes = await listarDetallePagosPendientesInterno(db, cobradorId);
  if (!pendientes.length) {
    return { pendientes: [], motivos: [], online: true };
  }

  const motivos = [];
  const net = await verificarConexionServidor({ force: true });
  if (!net.online) {
    for (const p of pendientes) {
      motivos.push(
        `${p.linea}: no se pudo verificar en nube (${net.error || 'sin conexión al servidor'}).`
      );
    }
    return { pendientes, motivos, online: false, error: net.error };
  }

  let prestamosNube = new Map();
  let pagosHoyNube = [];
  try {
    const resp = await cobradorGetPrestamosActivos(cobradorId);
    const lista = resp?.prestamos || resp?.data || [];
    if (Array.isArray(lista)) {
      prestamosNube = new Map(lista.filter((p) => p?.id).map((p) => [p.id, p]));
    }
  } catch (e) {
    motivos.push(`No se pudo leer cartera en nube: ${e.message || 'error'}`);
  }
  try {
    const { cobradorGetPagosPorFecha } = await import('./cobradorCloud');
    const resp = await cobradorGetPagosPorFecha(cobradorId, hoyISO());
    pagosHoyNube = resp?.data || resp?.pagos || [];
  } catch {
    /* opcional */
  }
  const pagoHoyPorPrestamo = new Map();
  for (const pg of pagosHoyNube) {
    if (pg?.prestamo_id && !pagoHoyPorPrestamo.has(pg.prestamo_id)) {
      pagoHoyPorPrestamo.set(pg.prestamo_id, pg);
    }
  }

  for (const p of pendientes) {
    const monto = Number(p.monto || 0);
    if (p.tipo === 'renovación') {
      const nuevo = [...prestamosNube.values()].find(
        (x) => x.renovacion_previa_id && x.renovacion_previa_id === p.prestamo_id
      );
      if (!nuevo) {
        motivos.push(
          `${p.codigo} ${p.nombre}: renovación — el crédito nuevo aún no está en la nube. Toque sincronizar de nuevo (sync completo).`
        );
      } else if (pagoHoyPorPrestamo.has(p.prestamo_id)) {
        motivos.push(
          `${p.codigo} ${p.nombre}: la liquidación de renovación ya está en nube; limpiando duplicado local…`
        );
        try {
          await db.runAsync(
            `UPDATE Pagos SET deleted_at = datetime('now'), is_synced = 1 WHERE id = ?`,
            [p.id]
          );
        } catch {
          /* */
        }
      } else {
        motivos.push(
          `${p.codigo} ${p.nombre}: renovación con crédito nuevo en nube, pero el cobro de liquidación no subió. Reintente sync.`
        );
      }
      continue;
    }

    if (pagoHoyPorPrestamo.has(p.prestamo_id)) {
      const nube = pagoHoyPorPrestamo.get(p.prestamo_id);
      motivos.push(
        `${p.codigo} ${p.nombre}: ya hay un cobro hoy en nube (C$ ${Number(nube.monto_pagado || 0).toFixed(2)}). Se marca el local como subido.`
      );
      try {
        await db.runAsync(
          `UPDATE Pagos SET deleted_at = datetime('now'), is_synced = 1 WHERE id = ?`,
          [p.id]
        );
      } catch {
        /* */
      }
      continue;
    }

    const prNube = p.prestamo_id ? prestamosNube.get(p.prestamo_id) : null;
    if (!prNube) {
      // préstamo pagado/viejo o ID distinto — buscar cobro equivalente por cliente+monto
      const matchCliente = pagosHoyNube.find(
        (pg) =>
          pg.cliente_id === p.codigo &&
          Math.abs(Number(pg.monto_pagado || 0) - monto) < 0.02
      );
      if (matchCliente) {
        motivos.push(
          `${p.codigo} ${p.nombre}: el cobro C$ ${monto.toFixed(2)} ya está en nube (préstamo distinto en servidor). Limpiando local…`
        );
        try {
          await db.runAsync(
            `UPDATE Pagos SET deleted_at = datetime('now'), is_synced = 1 WHERE id = ?`,
            [p.id]
          );
        } catch {
          /* */
        }
        continue;
      }
      const localPr = await db.getFirstAsync(
        `SELECT id, estado, saldo_pendiente, renovacion_previa_id FROM Prestamos WHERE id = ?`,
        [p.prestamo_id]
      );
      if (!localPr) {
        motivos.push(
          `${p.codigo} ${p.nombre}: el préstamo del cobro no existe en el teléfono ni en la nube activa.`
        );
      } else if (String(localPr.estado || '').toLowerCase().includes('pagado')) {
        motivos.push(
          `${p.codigo} ${p.nombre}: el préstamo ya figura Pagado en local; el cobro quedó huérfano. Avise al admin con el código.`
        );
      } else {
        motivos.push(
          `${p.codigo} ${p.nombre} C$ ${monto.toFixed(2)}: el préstamo no aparece activo en la nube (posible ID distinto). Avise al admin.`
        );
      }
      continue;
    }

    const saldoNube = Number(prNube.saldo_pendiente);
    if (Number.isFinite(saldoNube) && monto > saldoNube + 1.01) {
      motivos.push(
        `${p.codigo} ${p.nombre}: el cobro C$ ${monto.toFixed(2)} supera el saldo en nube C$ ${saldoNube.toFixed(2)}.`
      );
      continue;
    }

    motivos.push(
      `${p.codigo} ${p.nombre}: C$ ${monto.toFixed(2)} pendiente de subir (saldo nube C$ ${Number.isFinite(saldoNube) ? saldoNube.toFixed(2) : '?'}). Reintente sync; si persiste avise al admin.`
    );
  }

  const pendientesFinal = await listarDetallePagosPendientesInterno(db, cobradorId);
  return {
    pendientes: pendientesFinal,
    motivos,
    online: true,
    recuperados: Math.max(0, pendientes.length - pendientesFinal.length),
  };
};

/**
 * Revisa si la cartera del cobrador cambió.
 * Por defecto NO descarga (sync automático).
 * Con { descargar: true } baja la ruta (pull-to-refresh / botón).
 */
export const revisarYDescargarCarteraSiCambio = async (cobradorId, { descargar = false } = {}) => {
  if (!cobradorId) return { cambio: false };
  await initDB();
  const online = await verificarConexionServidor();
  if (!online.online) return { cambio: false, offline: true };

  const db = await getDb();
  const rev = await revisarCarteraVersionNube(cobradorId, db);
  if (!rev?.cambio) {
    try {
      useSyncStore.getState().setRutaDesactualizada?.(false);
    } catch {
      /* */
    }
    return { cambio: false };
  }

  try {
    useSyncStore.getState().setRutaDesactualizada?.(true);
  } catch {
    /* */
  }

  if (!descargar) {
    return { cambio: true, descargado: false, version: rev.version };
  }

  if ((await contarPendientesPagosInterno(db, cobradorId)) > 0) {
    // No encolar descarga automática; el banner ya quedó activo.
    return { cambio: true, omitido: true, motivo: 'cobros_pendientes', version: rev.version };
  }

  const res = await descargarRutaDelDia(cobradorId);
  if (res.success && rev.version) {
    await guardarCarteraVersionLocal(db, cobradorId, rev.version);
    try {
      useSyncStore.getState().setRutaDesactualizada?.(false);
    } catch {
      /* */
    }
  }
  return {
    cambio: true,
    descargado: true,
    success: res.success,
    clientes: res.clientes?.length || 0,
    offline: res.offline,
    version: rev.version,
  };
};

export const contarPendientesCobrador = async (cobradorId) => {
  await initDB();
  const db = await getDb();
  if (cobradorId) {
    try {
      await limpiarPendientesSyncCobrador(db, cobradorId);
    } catch {
      /* ignorar */
    }
    return contarPendientesSyncCobrador(db, cobradorId);
  }
  try {
    await limpiarPrestamosCuotasSyncHuerfanos(db);
  } catch {
    /* ignorar */
  }
  return contarPendientesCobradorInterno(db);
};

export { contarPendientesSyncCobrador };

async function contarPendientesCobradorInterno(db) {
  const r = await db.getFirstAsync(
    `SELECT
      (SELECT COUNT(*) FROM Pagos WHERE is_synced=0 AND (deleted_at IS NULL OR deleted_at='')) +
      (SELECT COUNT(*) FROM Gestiones_No_Pago WHERE is_synced=0 AND (deleted_at IS NULL OR deleted_at='')) +
      (SELECT COUNT(*) FROM Cierre_Caja WHERE is_synced=0) +
      (SELECT COUNT(*) FROM Clientes WHERE is_synced=0) +
      (SELECT COUNT(*) FROM Prestamos p WHERE p.is_synced=0
         AND (p.cobrador_registro_id IS NOT NULL OR p.cobrador_entrega_id IS NOT NULL)) +
      (SELECT COUNT(*) FROM Fiadores WHERE is_synced=0) +
      (SELECT COUNT(*) FROM Garantias WHERE is_synced=0) +
      (SELECT COUNT(*) FROM Solicitudes_Correccion WHERE is_synced=0) AS n`
  );
  return r?.n || 0;
}

/** Una sola petición: aviso + parche de correcciones admin (?aplicar=1). */
async function aplicarCorreccionesAdminDesdeNubeCore(cobradorId, { forzar = false } = {}) {
  await initDB();
  const online = await verificarConexionServidor();
  if (!online.online) return { success: false, offline: true };

  const pend = await contarPendientesCobrador(cobradorId);
  if (pend > 0) {
    await sincronizarCobrador(cobradorId, { redescargarRuta: false, silencioso: true });
  }

  const db = await getDb();
  const desde = forzar ? '1970-01-01T00:00:00.000Z' : await obtenerDesdeCorrecciones(db);

  try {
    const resp = await api.get(`/cobrador/sync/aviso/${cobradorId}`, {
      params: { desde, aplicar: 1 },
      timeout: 15000,
    });
    const data = resp.data || {};
    if (!data.success) {
      return { success: false, error: data.message || 'No se pudieron obtener correcciones' };
    }

    let aplicados = await aplicarPayloadCorrecciones(db, cobradorId, data, desde);
    let nAnul = aplicados.anulaciones || 0;
    let nPagos = aplicados.aplicados || 0;

    if (
      !forzar &&
      (data.correccionesAdmin || 0) > 0 &&
      nAnul === 0 &&
      nPagos === 0
    ) {
      const resp2 = await api.get(`/cobrador/sync/aviso/${cobradorId}`, {
        params: { desde: '1970-01-01T00:00:00.000Z', aplicar: 1 },
        timeout: 15000,
      });
      const data2 = resp2.data || {};
      if (data2.success) {
        aplicados = await aplicarPayloadCorrecciones(db, cobradorId, data2, '1970-01-01T00:00:00.000Z');
        nAnul = aplicados.anulaciones || 0;
        nPagos = aplicados.aplicados || 0;
      }
    }

    let gestionesPurgadas = 0;
    if (nAnul > 0 || forzar || (data.correccionesAdmin || 0) > 0) {
      try {
        await descargarRutaDelDia(cobradorId);
      } catch {
        /* ruta al volver a foco */
      }
    } else if (
      (data.correccionesAdmin || 0) > 0 &&
      (data.pagos_hoy?.length || data.pagos_anulados_hoy?.length)
    ) {
      await reconciliarPagosHoyConNube(
        db,
        cobradorId,
        data.pagos_hoy || [],
        data.pagos_anulados_hoy || [],
        [],
        await obtenerIdsPagosPendientesHoy(db, cobradorId)
      );
    }
    const recon = await reconciliarEstadosHoyDesdeNube(cobradorId, data, {
      reconciliarPagosAnulados: (data.correccionesAdmin || 0) > 0,
      reconciliarGestiones: forzar || (data.correccionesAdmin || 0) > 0,
    });
    gestionesPurgadas = recon.gestionesPurgadas || 0;
    return {
      success: true,
      aplicados: nPagos,
      anulaciones: nAnul,
      gestionesPurgadas,
      correccionesAdmin: Number(data.correccionesAdmin || 0),
    };
  } catch (e) {
    return { success: false, error: e.response?.data?.message || e.message };
  }
}

export const aplicarCorreccionesAdminDesdeNube = async (cobradorId, opts = {}) => {
  if (!cobradorId) return { success: false, error: 'Sin cobrador' };
  if (correccionesInFlight) return correccionesInFlight;
  correccionesInFlight = enqueueDb(async () => {
    try {
      return await aplicarCorreccionesAdminDesdeNubeCore(cobradorId, opts);
    } finally {
      correccionesInFlight = null;
    }
  });
  return correccionesInFlight;
};

/** @deprecated Usar aplicarCorreccionesAdminDesdeNube (misma petición unificada). */
export const verificarAvisosNube = async (cobradorId) => {
  const res = await aplicarCorreccionesAdminDesdeNube(cobradorId);
  if (!res.success) return res;
  return {
    success: true,
    correccionesAdmin: res.correccionesAdmin || 0,
    requiereActualizacion: (res.correccionesAdmin || 0) > 0,
    offline: res.offline,
  };
};

/** Reporta monto incorrecto al administrador (online directo o cola offline) */
export const reportarErrorCobro = async ({
  id,
  pagoId,
  cobradorId,
  prestamoId,
  clienteNombre,
  montoRegistrado,
  motivo,
}) => {
  await initDB();
  const db = await getDb();
  const solicitudId = id || `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  const payload = {
    id: solicitudId,
    pago_id: pagoId,
    cobrador_id: cobradorId,
    prestamo_id: prestamoId || null,
    cliente_nombre: clienteNombre || null,
    monto_registrado: montoRegistrado,
    motivo: motivo.trim(),
  };

  await db.runAsync(
    `INSERT INTO Solicitudes_Correccion (id, pago_id, cobrador_id, prestamo_id, cliente_nombre, monto_registrado, motivo, is_synced)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0)
     ON CONFLICT(id) DO UPDATE SET motivo = excluded.motivo, is_synced = 0`,
    [
      solicitudId,
      pagoId,
      cobradorId,
      prestamoId,
      clienteNombre,
      montoRegistrado,
      motivo.trim(),
    ]
  );

  const online = await verificarConexionServidor();
  if (!online.online) {
    return { success: true, offline: true, queued: true, id: solicitudId };
  }

  try {
    await api.post('/cobrador/solicitud-correccion', payload, { timeout: 10000 });
    await db.runAsync('UPDATE Solicitudes_Correccion SET is_synced = 1 WHERE id = ?', [solicitudId]);
    return { success: true, id: solicitudId };
  } catch (e) {
    return {
      success: false,
      queued: true,
      id: solicitudId,
      error: e.response?.data?.message || e.message,
    };
  }
};

/**
 * Valida renovación con prioridad nube (admin siempre nube; cobrador nube si hay red).
 * SQLite local solo cuando el cobrador está sin internet.
 */
export const validarRenovacionClienteListo = async (
  clienteId,
  prestamoId = null,
  { admin = false, cobradorId = null } = {}
) => {
  const cid = String(clienteId);
  const pid = prestamoId ? String(prestamoId) : null;
  const online = await verificarConexionServidor();

  if (admin) {
    if (!online.online) {
      return {
        ok: false,
        error: 'Renovar como administrador requiere conexion a internet.',
      };
    }
    const [resCli, resPre] = await Promise.all([adminGetClientes(), adminGetPrestamos()]);
    if (!resPre?.success) {
      return { ok: false, error: resPre?.message || 'No se pudo consultar creditos en la nube.' };
    }
    const cliente = (resCli.data || []).find((c) => String(c.id) === cid);
    const activo = (resPre.data || []).find(
      (p) => String(p.cliente_id) === cid && p.estado === 'Activo'
    );
    const val = validarPrestamoRenovable(activo, pid);
    if (val.ok) {
      return { ...val, cliente };
    }
    return val;
  }

  if (online.online && cobradorId) {
    const res = await cobradorGetPrestamosActivos(cobradorId);
    if (res?.success) {
      const activo = (res.data || []).find(
        (p) => String(p.cliente_id) === cid && p.estado === 'Activo'
      );
      const val = validarPrestamoRenovable(activo, pid);
      if (val.ok) {
        void asegurarDatosPrestamoDesdeNube({ prestamo: activo, forzar: true });
        return val;
      }
      return val;
    }
    if (!res?.offline) {
      return {
        ok: false,
        error: res?.message || 'No se pudo validar el credito con el servidor.',
      };
    }
  }

  if (!online.online) {
    return validarRenovacionCliente(cid, pid);
  }

  return { ok: false, error: 'El cliente no tiene un credito activo para renovar.' };
};
