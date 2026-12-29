import {
  calcularLiquidacionAnticipada,
  capMontoAlSaldo,
  pagadoAcumuladoParaLiquidacion,
} from '../utils/finanzas';
import { generarId, reservarIdClienteLocal } from '../utils/id';
import { nombreCompleto, coincideBusquedaCliente } from '../utils/cliente';
import { validarCedula, normalizarCedula, codigoSinDocumento } from '../utils/cedulaNic';
import { resolverCobradorIdRegistro } from '../utils/cobroRegistro';
import {
  debeIncluirEnAgendaHoy,
  montoVisitaHoy,
  optsMontoVisitaDesdePrestamo,
  diaCobroHoy,
} from '../utils/diasCobro';
import { anotarTiemposVisitas } from '../utils/tiemposVisita';
import { esLiquidacionVisita, normalizarVisitaLiquidacion, etiquetaVisitaDesdePago } from '../utils/visitaEtiquetas';
import { getDb, initDB, NOMBRE_BD, hoyISO, enqueueDb, withDbTransaction } from './db';
import { fechaEnZona, fechaEventoEnDiaNicaragua, rangoDiaNicaraguaISO, ahoraSqlNicaragua } from '../utils/zonaHoraria';
import { listarPrestamoIdsAdicionalesDia } from './visitasAdicionales';

export { initDB, NOMBRE_BD };
export {
  agregarVisitaAdicionalDia,
  listarPrestamoIdsAdicionalesDia,
} from './visitasAdicionales';

/** Cobros normales van al crédito Activo; no al UUID viejo Pagado tras renovación. */
async function resolverPrestamoActivoParaCobro(db, prestamoId, { esLiquidacion = false } = {}) {
  const prestamo = await db.getFirstAsync('SELECT * FROM Prestamos WHERE id = ?', [prestamoId]);
  if (!prestamo || esLiquidacion) return prestamoId;
  const cerrado =
    String(prestamo.estado || '').toLowerCase() === 'pagado' ||
    Number(prestamo.saldo_pendiente) <= 0.01;
  if (!cerrado) return prestamoId;
  const activo = await db.getFirstAsync(
    `SELECT id FROM Prestamos
     WHERE cliente_id = ? AND estado = 'Activo'
       AND (deleted_at IS NULL OR deleted_at = '') AND id != ?
     ORDER BY fecha_desembolso DESC LIMIT 1`,
    [prestamo.cliente_id, prestamoId]
  );
  return activo?.id || prestamoId;
}

export const guardarFiadorLocalTx = async (db, clienteId, fiador) => {
  if (!fiador?.nombre?.trim() || !fiador?.cedula?.trim()) return null;

  const cedula = fiador.cedula.trim();
  const nombre = fiador.nombre.trim();
  const telefono = fiador.telefono?.trim() || null;
  const direccion = fiador.direccion?.trim() || null;

  const existente = await db.getFirstAsync('SELECT id FROM Fiadores WHERE cedula = ?', [cedula]);
  if (existente?.id) {
    await db.runAsync(
      `UPDATE Fiadores SET cliente_id = ?, nombre_completo = ?, telefono = ?, direccion = ?, is_synced = 0, updated_at = datetime('now')
       WHERE id = ?`,
      [clienteId, nombre, telefono, direccion, existente.id]
    );
    return existente.id;
  }

  const fiadorId = generarId();
  await db.runAsync(
    `INSERT INTO Fiadores (id, cliente_id, cedula, nombre_completo, telefono, direccion, is_synced)
     VALUES (?, ?, ?, ?, ?, ?, 0)`,
    [fiadorId, clienteId, cedula, nombre, telefono, direccion]
  );
  return fiadorId;
};

/** Datos del fiador vinculado a un préstamo (tabla Fiadores). */
export const obtenerFiadorPorPrestamo = async (prestamoId) => {
  const db = await getDb();
  return db.getFirstAsync(
    `SELECT f.* FROM Fiadores f
     INNER JOIN Prestamos p ON p.fiador_id = f.id
     WHERE p.id = ?`,
    [prestamoId]
  );
};

export const obtenerResumenCobroPrestamo = async (prestamoId) => {
  const db = await getDb();
  const prestamo = await db.getFirstAsync('SELECT * FROM Prestamos WHERE id = ?', [prestamoId]);
  if (!prestamo) return null;

  const cuotaDiaRaw = montoVisitaHoy(
    prestamo.cuota_semanal_base,
    prestamo.dias_de_cobro,
    optsMontoVisitaDesdePrestamo(prestamo)
  );
  const cuotaDia = capMontoAlSaldo(cuotaDiaRaw, prestamo.saldo_pendiente);

  const pagadoRow = await db.getFirstAsync(
    `SELECT COALESCE(SUM(monto_pagado), 0) AS total FROM Pagos
     WHERE prestamo_id = ? AND (deleted_at IS NULL OR deleted_at = '')`,
    [prestamoId]
  );
  const pagadoAcumulado = pagadoAcumuladoParaLiquidacion(prestamo, pagadoRow?.total);

  const prorrogaRow = await db.getFirstAsync(
    `SELECT COUNT(*) AS n FROM Historial_Prorrogas
     WHERE prestamo_id = ? AND (deleted_at IS NULL OR deleted_at = '')`,
    [prestamoId]
  );
  const liquidacion = calcularLiquidacionAnticipada(prestamo, new Date(), {
    pagadoAcumulado,
    prorrogasCount: Number(prorrogaRow?.n || 0),
  });

  return {
    prestamo,
    cuotaDia,
    monto_sugerido: cuotaDia,
    cuotasPendientes: 0,
    liquidacion,
    ultima_fecha_cuota: null,
  };
};

/** No-op: modelo flexible no escribe Cuotas_Calendario en cobro. */
const aplicarMontoACuotasTx = async () => {};

/** No-op: cierre por saldo, no por calendario. */
const voidarCuotasRestantesAlCerrarTx = async () => {};

/** Actualiza saldo local restando el cobro del saldo autoritativo del préstamo.
 * No recalcular desde cuotas/pagos locales (suelen estar incompletos offline). */
const aplicarSaldoTrasCobroLocalTx = async (db, prestamo, montoEfectivo, fecha) => {
  const saldoAnterior = Number(prestamo?.saldo_pendiente || 0);
  const saldo = Math.max(0, Number((saldoAnterior - Number(montoEfectivo || 0)).toFixed(2)));
  const estado = saldo <= 0.01 ? 'Pagado' : 'Activo';
  await db.runAsync(
    `UPDATE Prestamos SET saldo_pendiente = ?, estado = ?, updated_at = ?, is_synced = 0 WHERE id = ?`,
    [saldo, estado, fecha, prestamo.id]
  );
  return { saldo, estado };
};

/**
 * Registra cobro flexible: cuota, múltiples cuotas, monto libre o liquidación anticipada.
 * @param {{ tipo?: 'cuota'|'multiples'|'personalizado'|'liquidacion', numCuotas?: number }} opts
 */
export const registrarPagoOffline = async (prestamoId, cobradorId, montoPagado, lat, lng, opts = {}) => {
  try {
    const db = await getDb();
    const tipo = opts.tipo || 'personalizado';
    const esLiquidacion = tipo === 'liquidacion';
    prestamoId = await resolverPrestamoActivoParaCobro(db, prestamoId, { esLiquidacion });
    const id = generarId();
    const fecha = ahoraSqlNicaragua();
    const latitud = lat != null ? Number(lat) : 0;
    const longitud = lng != null ? Number(lng) : 0;
    const esAdmin = opts.esAdmin === true;
    const operadorId = opts.operadorId || cobradorId;
    const cobradorRegistro = await resolverCobradorIdRegistro(db, prestamoId, operadorId, esAdmin);

    let saldoRestante = 0;
    let montoEfectivo = Number(montoPagado);

    await withDbTransaction(async (db) => {
      const prestamo = await db.getFirstAsync('SELECT * FROM Prestamos WHERE id = ?', [prestamoId]);
      if (!prestamo) throw new Error('Prestamo no encontrado');

      if (esLiquidacion) {
        const pagadoRow = await db.getFirstAsync(
          `SELECT COALESCE(SUM(monto_pagado), 0) AS total FROM Pagos
           WHERE prestamo_id = ? AND (deleted_at IS NULL OR deleted_at = '')`,
          [prestamoId]
        );
        const pagadoAcumulado = pagadoAcumuladoParaLiquidacion(prestamo, pagadoRow?.total);
        const prorrogaRow = await db.getFirstAsync(
          `SELECT COUNT(*) AS n FROM Historial_Prorrogas
           WHERE prestamo_id = ? AND (deleted_at IS NULL OR deleted_at = '')`,
          [prestamoId]
        );
        const liq = calcularLiquidacionAnticipada(prestamo, new Date(), {
          pagadoAcumulado,
          prorrogasCount: Number(prorrogaRow?.n || 0),
        });
        montoEfectivo = Number(liq.montoLiquidacion);
        if (!Number.isFinite(montoEfectivo) || montoEfectivo <= 0) {
          throw new Error('Este prestamo ya esta liquidado o sin saldo.');
        }
      }

      if (!Number.isFinite(montoEfectivo) || montoEfectivo <= 0) throw new Error('Monto invalido');

      // Tras cierre de caja del día, solo el administrador puede registrar cobros.
      if (!esAdmin) {
        const cierreDia = await obtenerCierreCajaDelDia(cobradorRegistro, hoyISO());
        if (cierreDia) {
          throw new Error(
            'La caja de hoy ya está cerrada. Solo el administrador puede cobrar en días cerrados (debe reabrir el día o cobrar en modo campo).'
          );
        }
      }

      const { inicio, fin } = rangoDiaNicaraguaISO(hoyISO());
      const cobroHoy = await db.getFirstAsync(
        `SELECT id, COALESCE(registrado_por_admin, 0) AS registrado_por_admin FROM Pagos
         WHERE prestamo_id = ? AND fecha_pago >= ? AND fecha_pago < ?
           AND (deleted_at IS NULL OR deleted_at = '')`,
        [prestamoId, inicio, fin]
      );
      if (cobroHoy) {
        throw new Error(
          Number(cobroHoy.registrado_por_admin) === 1
            ? 'Este credito ya fue cobrado hoy por el administrador.'
            : 'Este credito ya tiene un cobro registrado hoy.'
        );
      }

      if (!esLiquidacion && montoEfectivo > Number(prestamo.saldo_pendiente) + 0.01) {
        throw new Error(`Monto supera saldo pendiente (C$ ${Number(prestamo.saldo_pendiente).toFixed(2)})`);
      }

      const nuevoSaldo = esLiquidacion
        ? 0
        : null;
      saldoRestante = nuevoSaldo;
      const estadoPrestamo = esLiquidacion ? 'Pagado' : null;

      await db.runAsync(
        `INSERT INTO Pagos (id, prestamo_id, cobrador_id, monto_pagado, fecha_pago, latitud, longitud,
          registrado_por_admin, operador_id, tipo_cobro, is_synced)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
        [
          id,
          prestamoId,
          cobradorRegistro,
          montoEfectivo,
          fecha,
          latitud,
          longitud,
          esAdmin ? 1 : 0,
          operadorId,
          tipo,
        ]
      );

      if (esLiquidacion) {
        await db.runAsync(
          `UPDATE Prestamos SET saldo_pendiente = 0, monto_total_pagar = ?, estado = 'Pagado', updated_at = ?, is_synced = 0 WHERE id = ?`,
          [
            Number((Number(prestamo.monto_total_pagar) - Number(prestamo.saldo_pendiente) + montoEfectivo).toFixed(2)),
            fecha,
            prestamoId,
          ]
        );
        saldoRestante = 0;
      } else {
        const { saldo } = await aplicarSaldoTrasCobroLocalTx(db, prestamo, montoEfectivo, fecha);
        saldoRestante = saldo;
      }
    });

    return {
      success: true,
      pagoId: id,
      saldoRestante: saldoRestante ?? 0,
      montoAplicado: montoEfectivo,
      liquidacion: esLiquidacion,
    };
  } catch (error) {
    console.error('Error registrarPagoOffline:', error);
    return { success: false, error: error.message };
  }
};

export const registrarGestionNoPago = async (prestamoId, cobradorId, motivo, lat, lng, opts = {}) => {
  try {
    const db = await getDb();
    const id = generarId();
    const fecha = ahoraSqlNicaragua();
    const esAdmin = opts.esAdmin === true;
    const operadorId = opts.operadorId || cobradorId;
    const cobradorRegistro = await resolverCobradorIdRegistro(db, prestamoId, operadorId, esAdmin);

    if (!esAdmin) {
      const cierreDia = await obtenerCierreCajaDelDia(cobradorRegistro, hoyISO());
      if (cierreDia) {
        return {
          success: false,
          error:
            'La caja de hoy ya está cerrada. Solo el administrador puede gestionar días cerrados.',
        };
      }
    }

    await db.runAsync(
      `INSERT INTO Gestiones_No_Pago (id, prestamo_id, cobrador_id, motivo, fecha_gestion, latitud, longitud,
        registrado_por_admin, operador_id, is_synced)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
      [id, prestamoId, cobradorRegistro, motivo, fecha, lat, lng, esAdmin ? 1 : 0, operadorId]
    );
    return { success: true, id };
  } catch (error) {
    return { success: false, error: error.message };
  }
};

export const obtenerParadasRutaMapa = async (cobradorId) => {
  const db = await getDb();
  const filas = await db.getAllAsync(
    `SELECT DISTINCT c.id AS cliente_id, c.nombre_completo, c.telefono, c.direccion, c.cedula,
            c.latitud, c.longitud, COALESCE(rc.orden_visita, 999) AS orden_visita,
            p.id AS prestamo_id, p.cuota_semanal_base, p.dias_de_cobro, p.saldo_pendiente,
            p.monto_total_pagar, p.estado AS estado_prestamo
     FROM Clientes c
     INNER JOIN Ruta_Clientes rc ON c.id = rc.cliente_id
     INNER JOIN Rutas r ON rc.ruta_id = r.id AND r.cobrador_id = ? AND r.activa = 1
     LEFT JOIN Prestamos p ON p.id = (
       SELECT id FROM Prestamos
       WHERE cliente_id = c.id AND estado = 'Activo'
       ORDER BY fecha_desembolso DESC, id DESC
       LIMIT 1
     )
     WHERE c.cobrador_id = ?
     ORDER BY orden_visita ASC, c.nombre_completo ASC`,
    [cobradorId, cobradorId]
  );

  const paradas = [];
  const vistos = new Set();
  for (const row of filas) {
    if (vistos.has(row.cliente_id)) continue;
    vistos.add(row.cliente_id);
    paradas.push({
      ...row,
      latitud: row.latitud != null ? Number(row.latitud) : null,
      longitud: row.longitud != null ? Number(row.longitud) : null,
      monto_programado: montoVisitaHoy(
        row.cuota_semanal_base,
        row.dias_de_cobro,
        optsMontoVisitaDesdePrestamo(row)
      ),
    });
  }
  return paradas;
};

export const obtenerParadasRutaHoy = async (cobradorId) => {
  // No llamar repararClientesSinRutaLocal aquí: con cobrador_id local desactualizado
  // reinyectaba clientes reasignados (p. ej. CC-226 en cobrador viejo).
  const db = await getDb();
  const hoy = hoyISO();
  const hoyDia = diaCobroHoy();

  const clientes = await db.getAllAsync(
    `SELECT DISTINCT c.id AS cliente_id, c.nombre_completo, c.telefono, c.direccion, c.cedula,
            c.latitud, c.longitud, COALESCE(rc.orden_visita, 999) AS orden_visita
     FROM Clientes c
     INNER JOIN Ruta_Clientes rc ON c.id = rc.cliente_id
     INNER JOIN Rutas r ON rc.ruta_id = r.id AND r.cobrador_id = ? AND r.activa = 1
     WHERE c.cobrador_id = ?
       AND (c.deleted_at IS NULL OR c.deleted_at = '')
     ORDER BY orden_visita ASC, c.nombre_completo ASC`,
    [cobradorId, cobradorId]
  );
  if (!clientes.length) return [];

  const clienteIds = clientes.map((c) => c.cliente_id);
  const clienteMap = new Map(clientes.map((c) => [c.cliente_id, c]));
  const ph = clienteIds.map(() => '?').join(',');

  const activosRows = await db.getAllAsync(
    `SELECT * FROM Prestamos
     WHERE cliente_id IN (${ph}) AND estado = 'Activo'
     ORDER BY fecha_desembolso DESC`,
    clienteIds
  );
  const activoPorCliente = new Map();
  for (const p of activosRows) {
    if (!activoPorCliente.has(p.cliente_id)) activoPorCliente.set(p.cliente_id, p);
  }

  const prestamosLista = [...activoPorCliente.values()];
  const prestamoIds = prestamosLista.map((p) => p.id);
  const { inicio, fin } = rangoDiaNicaraguaISO(hoy);

  const pagosRows = await db.getAllAsync(
    `SELECT pg.id AS pago_id, pg.monto_pagado, pg.fecha_pago, pg.prestamo_id,
            COALESCE(pg.registrado_por_admin, 0) AS registrado_por_admin,
            pg.tipo_cobro,
            p.cliente_id, p.saldo_pendiente, p.cuota_semanal_base, p.dias_de_cobro,
            p.monto_total_pagar, p.estado, p.fecha_desembolso, p.plazo_semanas
     FROM Pagos pg
     JOIN Prestamos p ON pg.prestamo_id = p.id
     WHERE pg.fecha_pago >= ? AND pg.fecha_pago < ?
       AND (pg.deleted_at IS NULL OR pg.deleted_at = '')
       AND (
         p.cliente_id IN (${ph})
         OR pg.cobrador_id = ?
         OR pg.operador_id = ?
       )
     ORDER BY pg.fecha_pago DESC`,
    [inicio, fin, ...clienteIds, cobradorId, cobradorId]
  );

  const pagoPorPrestamo = new Map();
  for (const pg of pagosRows) {
    if (!pagoPorPrestamo.has(pg.prestamo_id)) pagoPorPrestamo.set(pg.prestamo_id, pg);
  }

  const gestionesRows = await db.getAllAsync(
    `SELECT prestamo_id, motivo, fecha_gestion FROM Gestiones_No_Pago
     WHERE fecha_gestion >= ? AND fecha_gestion < ?
       AND cobrador_id = ? AND (deleted_at IS NULL OR deleted_at = '')`,
    [inicio, fin, cobradorId]
  );
  const gestionPorPrestamo = new Map();
  for (const g of gestionesRows) {
    if (!gestionPorPrestamo.has(g.prestamo_id)) gestionPorPrestamo.set(g.prestamo_id, g);
  }

  for (const pg of pagosRows) {
    if (!pg.cliente_id || clienteMap.has(pg.cliente_id)) continue;
    const extra = await db.getFirstAsync(
      `SELECT c.id AS cliente_id, c.nombre_completo, c.telefono, c.direccion, c.cedula,
              c.latitud, c.longitud, COALESCE(rc.orden_visita, 999) AS orden_visita
       FROM Clientes c
       LEFT JOIN Ruta_Clientes rc ON c.id = rc.cliente_id
       LEFT JOIN Rutas r ON rc.ruta_id = r.id AND r.cobrador_id = ? AND r.activa = 1
       WHERE c.id = ?`,
      [cobradorId, pg.cliente_id]
    );
    if (extra) {
      clienteMap.set(extra.cliente_id, extra);
      clienteIds.push(extra.cliente_id);
    }
  }

  const extraPrestamoIds = [
    ...new Set(pagosRows.map((pg) => pg.prestamo_id).filter((id) => id && !prestamoIds.includes(id))),
  ];
  const prestamoPorId = new Map(prestamosLista.map((p) => [p.id, p]));
  if (extraPrestamoIds.length) {
    const phE = extraPrestamoIds.map(() => '?').join(',');
    const extras = await db.getAllAsync(
      `SELECT * FROM Prestamos WHERE id IN (${phE}) AND (deleted_at IS NULL OR deleted_at = '')`,
      extraPrestamoIds
    );
    for (const p of extras) prestamoPorId.set(p.id, p);
  }

  const baseVisita = (row) => ({
    cliente_id: row.cliente_id,
    codigo_cliente: row.cliente_id,
    nombre_completo: row.nombre_completo,
    telefono: row.telefono,
    direccion: row.direccion,
    cedula: row.cedula,
    latitud: row.latitud != null ? Number(row.latitud) : null,
    longitud: row.longitud != null ? Number(row.longitud) : null,
    orden_visita: row.orden_visita,
    dia_cobro: hoyDia,
  });

  const paradas = [];
  const prestamosEnAgenda = new Set();

  const adicionalesHoy = await listarPrestamoIdsAdicionalesDia(cobradorId, hoy);

  for (const [clienteId, prestamo] of activoPorCliente) {
    const tocaHoyNatural = debeIncluirEnAgendaHoy(prestamo, {
      fechaRefISO: hoy,
    });
    const esAdicional = adicionalesHoy.has(prestamo.id);
    const tocaHoy = tocaHoyNatural || esAdicional;
    const row = clienteMap.get(clienteId);
    if (!row) continue;

    prestamosEnAgenda.add(prestamo.id);
    const pg = pagoPorPrestamo.get(prestamo.id);
    const gest = gestionPorPrestamo.get(prestamo.id);
    const porAdmin = pg && Number(pg.registrado_por_admin) === 1;
    const esLiquidacion = pg && esLiquidacionVisita(pg, prestamo);
    let tipo_visita = 'activo';
    let estado_visita = 'pendiente';
    const montoSugeridoRaw = montoVisitaHoy(
      prestamo.cuota_semanal_base,
      prestamo.dias_de_cobro,
      optsMontoVisitaDesdePrestamo(prestamo)
    );
    let monto_programado = capMontoAlSaldo(montoSugeridoRaw, prestamo.saldo_pendiente);
    let etiqueta_visita = null;
    if (pg) {
      monto_programado = Number(pg.monto_pagado);
      if (esLiquidacion) {
        tipo_visita = 'liquidado';
        estado_visita = porAdmin ? 'cobrado_admin' : 'cobrado';
        etiqueta_visita = 'Liquidación';
      } else {
        tipo_visita = 'cobrado';
        estado_visita = porAdmin ? 'cobrado_admin' : 'cobrado';
        etiqueta_visita = porAdmin ? 'Cobrado por administrador' : null;
      }
    } else if (gest) {
      estado_visita = 'no_pago';
      etiqueta_visita = gest.motivo;
    } else if (esAdicional && !tocaHoyNatural) {
      etiqueta_visita = 'Extra del día';
    } else if (!tocaHoyNatural) {
      etiqueta_visita = 'Fuera de día';
    }
    paradas.push({
      ...baseVisita(row),
      prestamo_id: prestamo.id,
      estado_prestamo: pg?.estado ?? prestamo.estado,
      saldo_pendiente: pg?.saldo_pendiente ?? prestamo.saldo_pendiente,
      cuota_semanal_base: prestamo.cuota_semanal_base,
      dias_de_cobro: prestamo.dias_de_cobro,
      monto_total_pagar: prestamo.monto_total_pagar,
      fecha_desembolso: prestamo.fecha_desembolso,
      plazo_semanas: prestamo.plazo_semanas,
      cuota_id: `visita-${prestamo.id}`,
      monto_programado,
      monto_sugerido: capMontoAlSaldo(montoSugeridoRaw, prestamo.saldo_pendiente),
      monto_pagado: pg ? Number(pg.monto_pagado) : 0,
      fecha_programada: hoy,
      estado_cuota: pg ? 'Pagada' : 'Programada',
      toca_hoy: tocaHoy,
      adicional_dia: esAdicional,
      fuera_de_dia: !tocaHoy,
      tipo_visita,
      estado_visita,
      etiqueta_visita,
      fecha_evento: pg?.fecha_pago || gest?.fecha_gestion || null,
    });
  }

  // Extras del día cuyo cliente no estaba en Ruta_Clientes / activoPorCliente.
  const faltanAdicionales = [...adicionalesHoy].filter((id) => id && !prestamosEnAgenda.has(id));
  if (faltanAdicionales.length) {
    const phA = faltanAdicionales.map(() => '?').join(',');
    const prestamosExtra = await db.getAllAsync(
      `SELECT * FROM Prestamos
       WHERE id IN (${phA}) AND LOWER(TRIM(COALESCE(estado, ''))) = 'activo'
         AND (deleted_at IS NULL OR deleted_at = '')`,
      faltanAdicionales
    );
    for (const prestamo of prestamosExtra || []) {
      if (prestamosEnAgenda.has(prestamo.id)) continue;
      let row = clienteMap.get(prestamo.cliente_id);
      if (!row) {
        row = await db.getFirstAsync(
          `SELECT c.id AS cliente_id, c.nombre_completo, c.telefono, c.direccion, c.cedula,
                  c.latitud, c.longitud, COALESCE(rc.orden_visita, 999) AS orden_visita
           FROM Clientes c
           LEFT JOIN Ruta_Clientes rc ON c.id = rc.cliente_id
           LEFT JOIN Rutas r ON rc.ruta_id = r.id AND r.cobrador_id = ? AND r.activa = 1
           WHERE c.id = ?`,
          [cobradorId, prestamo.cliente_id]
        );
        if (row) clienteMap.set(row.cliente_id, row);
      }
      if (!row) continue;
      prestamosEnAgenda.add(prestamo.id);
      const montoSugeridoRaw = montoVisitaHoy(
        prestamo.cuota_semanal_base,
        prestamo.dias_de_cobro,
        optsMontoVisitaDesdePrestamo(prestamo)
      );
      const pg = pagoPorPrestamo.get(prestamo.id);
      const gest = gestionPorPrestamo.get(prestamo.id);
      const porAdmin = pg && Number(pg.registrado_por_admin) === 1;
      const esLiquidacion = pg && esLiquidacionVisita(pg, prestamo);
      let tipo_visita = 'activo';
      let estado_visita = 'pendiente';
      let monto_programado = capMontoAlSaldo(montoSugeridoRaw, prestamo.saldo_pendiente);
      let etiqueta_visita = 'Extra del día';
      if (pg) {
        monto_programado = Number(pg.monto_pagado);
        if (esLiquidacion) {
          tipo_visita = 'liquidado';
          estado_visita = porAdmin ? 'cobrado_admin' : 'cobrado';
          etiqueta_visita = 'Liquidación';
        } else {
          tipo_visita = 'cobrado';
          estado_visita = porAdmin ? 'cobrado_admin' : 'cobrado';
          etiqueta_visita = porAdmin ? 'Cobrado por administrador' : null;
        }
      } else if (gest) {
        estado_visita = 'no_pago';
        etiqueta_visita = gest.motivo;
      }
      paradas.push({
        ...baseVisita(row),
        prestamo_id: prestamo.id,
        estado_prestamo: pg?.estado ?? prestamo.estado,
        saldo_pendiente: pg?.saldo_pendiente ?? prestamo.saldo_pendiente,
        cuota_semanal_base: prestamo.cuota_semanal_base,
        dias_de_cobro: prestamo.dias_de_cobro,
        monto_total_pagar: prestamo.monto_total_pagar,
        fecha_desembolso: prestamo.fecha_desembolso,
        plazo_semanas: prestamo.plazo_semanas,
        cuota_id: `visita-${prestamo.id}`,
        monto_programado,
        monto_sugerido: capMontoAlSaldo(montoSugeridoRaw, prestamo.saldo_pendiente),
        monto_pagado: pg ? Number(pg.monto_pagado) : 0,
        fecha_programada: hoy,
        estado_cuota: pg ? 'Pagada' : 'Programada',
        toca_hoy: true,
        adicional_dia: true,
        fuera_de_dia: false,
        tipo_visita,
        estado_visita,
        etiqueta_visita,
        fecha_evento: pg?.fecha_pago || gest?.fecha_gestion || null,
      });
    }
  }

  for (const pg of pagosRows) {
    if (prestamosEnAgenda.has(pg.prestamo_id)) continue;
    const row = clienteMap.get(pg.cliente_id);
    if (!row) continue;
    prestamosEnAgenda.add(pg.prestamo_id);

    const prExtra = prestamoPorId.get(pg.prestamo_id);
    const esLiquidacion = esLiquidacionVisita(pg, prExtra);
    const porAdmin = Number(pg.registrado_por_admin) === 1;
    paradas.push({
      ...baseVisita(row),
      prestamo_id: pg.prestamo_id,
      estado_prestamo: pg.estado,
      saldo_pendiente: pg.saldo_pendiente,
      cuota_semanal_base: pg.cuota_semanal_base,
      dias_de_cobro: pg.dias_de_cobro,
      monto_total_pagar: pg.monto_total_pagar,
      fecha_desembolso: pg.fecha_desembolso,
      plazo_semanas: pg.plazo_semanas,
      cuota_id: `pago-${pg.pago_id}`,
      monto_programado: Number(pg.monto_pagado),
      monto_pagado: Number(pg.monto_pagado),
      fecha_programada: hoy,
      estado_cuota: 'Pagada',
      tipo_visita: esLiquidacion ? 'liquidado' : 'cobrado',
      estado_visita: porAdmin ? 'cobrado_admin' : 'cobrado',
      etiqueta_visita: esLiquidacion
        ? 'Liquidación'
        : porAdmin
          ? 'Cobrado por administrador'
          : etiquetaVisitaDesdePago(pg, false) || 'Cobro registrado',
      fuera_de_dia:
        String(pg.tipo_cobro || '').toLowerCase() === 'fuera_dia' ||
        String(pg.tipo_cobro || '').toLowerCase() === 'espontaneo',
      fecha_evento: pg.fecha_pago || null,
    });
  }

  const ordenadas = paradas.sort((a, b) => {
    if (!!a.toca_hoy !== !!b.toca_hoy) return a.toca_hoy ? -1 : 1;
    const o = (a.orden_visita ?? 999) - (b.orden_visita ?? 999);
    if (o !== 0) return o;
    if (a.tipo_visita === 'liquidado' && b.tipo_visita === 'activo') return -1;
    if (a.tipo_visita === 'activo' && b.tipo_visita === 'liquidado') return 1;
    return String(a.prestamo_id).localeCompare(String(b.prestamo_id));
  });
  return anotarTiemposVisitas(ordenadas.map(normalizarVisitaLiquidacion));
};

/**
 * Clientes activos del cobrador para cobrar aunque hoy no les toque el día de cobro.
 * Incluye toda la cartera asignada (cobrador_id), con o sin fila en Ruta_Clientes.
 * `excluirPrestamoIds` debe ser solo los que YA salen en la lista de «visitas de hoy»
 * (no toda la agenda interna, o el listado sale vacío).
 */
export const buscarClientesCobroFueraDia = async (cobradorId, texto = '', excluirPrestamoIds = []) => {
  const db = await getDb();
  const hoy = hoyISO();
  const hoyDia = diaCobroHoy();
  const q = String(texto || '')
    .trim()
    .toLowerCase();
  const excluir = new Set((excluirPrestamoIds || []).filter(Boolean));

  // Cartera del cobrador: no exigir INNER JOIN de ruta (a veces hay cliente sin parada).
  // Solo Activo con saldo real (evita créditos Pagado residuales o Activo en 0).
  const rows = await db.getAllAsync(
    `SELECT c.id AS cliente_id, c.nombre_completo, c.telefono, c.direccion, c.cedula,
            c.latitud, c.longitud,
            COALESCE(
              (SELECT rc.orden_visita FROM Ruta_Clientes rc
               INNER JOIN Rutas r ON rc.ruta_id = r.id AND r.cobrador_id = ? AND r.activa = 1
               WHERE rc.cliente_id = c.id
               ORDER BY rc.orden_visita ASC LIMIT 1),
              999
            ) AS orden_visita,
            p.id AS prestamo_id, p.saldo_pendiente, p.cuota_semanal_base, p.dias_de_cobro,
            p.monto_total_pagar, p.estado AS estado_prestamo, p.fecha_desembolso, p.plazo_semanas,
            p.periodicidad
     FROM Clientes c
     INNER JOIN Prestamos p ON p.cliente_id = c.id
       AND LOWER(TRIM(COALESCE(p.estado, ''))) = 'activo'
       AND CAST(p.saldo_pendiente AS REAL) > 0.01
       AND (p.deleted_at IS NULL OR p.deleted_at = '')
     WHERE c.cobrador_id = ?
       AND (c.deleted_at IS NULL OR c.deleted_at = '')
     ORDER BY c.nombre_completo ASC, p.fecha_desembolso DESC`,
    [cobradorId, cobradorId]
  );

  const vistosCliente = new Set();
  const candidatos = [];
  for (const row of rows || []) {
    if (excluir.has(row.prestamo_id)) continue;
    // Un solo crédito activo por cliente (el más reciente).
    if (vistosCliente.has(row.cliente_id)) continue;
    // Solo quienes NO tocan cobro hoy (si tocan, deben estar en la lista principal).
    const tocaHoy = debeIncluirEnAgendaHoy({
      fecha_desembolso: row.fecha_desembolso,
      dias_de_cobro: row.dias_de_cobro,
      periodicidad: row.periodicidad,
    }, { fechaRefISO: hoy });
    if (tocaHoy) continue;
    if (q) {
      if (
        !coincideBusquedaCliente(
          {
            nombre_completo: row.nombre_completo,
            cliente_id: row.cliente_id,
            cedula: row.cedula,
            direccion: row.direccion,
            telefono: row.telefono,
          },
          texto
        )
      ) {
        continue;
      }
    }
    vistosCliente.add(row.cliente_id);
    candidatos.push(row);
  }
  if (!candidatos.length) return [];

  return candidatos.map((row) => {
    const montoRaw = montoVisitaHoy(
      row.cuota_semanal_base,
      row.dias_de_cobro,
      optsMontoVisitaDesdePrestamo(row)
    );
    return {
      cliente_id: row.cliente_id,
      codigo_cliente: row.cliente_id,
      nombre_completo: row.nombre_completo,
      telefono: row.telefono,
      direccion: row.direccion,
      cedula: row.cedula,
      latitud: row.latitud != null ? Number(row.latitud) : null,
      longitud: row.longitud != null ? Number(row.longitud) : null,
      orden_visita: row.orden_visita,
      dia_cobro: hoyDia,
      prestamo_id: row.prestamo_id,
      estado_prestamo: row.estado_prestamo,
      saldo_pendiente: row.saldo_pendiente,
      cuota_semanal_base: row.cuota_semanal_base,
      dias_de_cobro: row.dias_de_cobro,
      monto_total_pagar: row.monto_total_pagar,
      fecha_desembolso: row.fecha_desembolso,
      plazo_semanas: row.plazo_semanas,
      cuota_id: `visita-${row.prestamo_id}`,
      monto_programado: capMontoAlSaldo(montoRaw, row.saldo_pendiente),
      monto_sugerido: capMontoAlSaldo(montoRaw, row.saldo_pendiente),
      monto_pagado: 0,
      fecha_programada: hoy,
      estado_cuota: 'Programada',
      tipo_visita: 'activo',
      estado_visita: 'pendiente',
      etiqueta_visita: 'Fuera de día',
      fuera_de_dia: true,
      fecha_evento: null,
    };
  });
};

/** Agenda del día para administrador: todos los créditos activos con cobro hoy. */
export const obtenerParadasRutaAdminHoy = async () => {
  const db = await getDb();
  const hoy = hoyISO();
  const hoyDia = diaCobroHoy();

  const clientes = await db.getAllAsync(
    `SELECT DISTINCT c.id AS cliente_id, c.nombre_completo, c.telefono, c.direccion, c.cedula,
            c.latitud, c.longitud, c.cobrador_id AS cobrador_asignado_id,
            COALESCE(rc.orden_visita, 999) AS orden_visita,
            u.nombre_completo AS cobrador_asignado
     FROM Clientes c
     INNER JOIN Prestamos p ON p.cliente_id = c.id AND p.estado = 'Activo'
     LEFT JOIN Ruta_Clientes rc ON c.id = rc.cliente_id
     LEFT JOIN Rutas r ON rc.ruta_id = r.id AND r.activa = 1
     LEFT JOIN Usuarios u ON c.cobrador_id = u.id
     ORDER BY c.cobrador_id, orden_visita ASC, c.nombre_completo ASC`
  );
  if (!clientes.length) return [];

  const clienteIds = clientes.map((c) => c.cliente_id);
  const clienteMap = new Map(clientes.map((c) => [c.cliente_id, c]));
  const ph = clienteIds.map(() => '?').join(',');

  const activosRows = await db.getAllAsync(
    `SELECT * FROM Prestamos WHERE cliente_id IN (${ph}) AND estado = 'Activo' ORDER BY fecha_desembolso DESC`,
    clienteIds
  );
  const activoPorCliente = new Map();
  for (const p of activosRows) {
    if (!activoPorCliente.has(p.cliente_id)) activoPorCliente.set(p.cliente_id, p);
  }

  const prestamosListaAdmin = [...activoPorCliente.values()];
  const prestamoIds = prestamosListaAdmin.map((p) => p.id);
  const { inicio, fin } = rangoDiaNicaraguaISO(hoy);

  const pagosRows = await db.getAllAsync(
    `SELECT pg.id AS pago_id, pg.monto_pagado, pg.prestamo_id,
            COALESCE(pg.registrado_por_admin, 0) AS registrado_por_admin,
            p.cliente_id, p.saldo_pendiente, p.cuota_semanal_base, p.dias_de_cobro,
            p.monto_total_pagar, p.estado, p.fecha_desembolso, p.plazo_semanas
     FROM Pagos pg
     JOIN Prestamos p ON pg.prestamo_id = p.id
     WHERE pg.fecha_pago >= ? AND pg.fecha_pago < ?
       AND (pg.deleted_at IS NULL OR pg.deleted_at = '')
     ORDER BY pg.fecha_pago DESC`,
    [inicio, fin]
  );

  const faltantesIds = [
    ...new Set(
      pagosRows.map((pg) => pg.cliente_id).filter((id) => id && !clienteMap.has(id))
    ),
  ];
  if (faltantesIds.length) {
    const phF = faltantesIds.map(() => '?').join(',');
    const extras = await db.getAllAsync(
      `SELECT c.id AS cliente_id, c.nombre_completo, c.telefono, c.direccion, c.cedula,
              c.latitud, c.longitud, c.cobrador_id AS cobrador_asignado_id,
              COALESCE(rc.orden_visita, 999) AS orden_visita,
              u.nombre_completo AS cobrador_asignado
       FROM Clientes c
       LEFT JOIN Ruta_Clientes rc ON c.id = rc.cliente_id
       LEFT JOIN Usuarios u ON c.cobrador_id = u.id
       WHERE c.id IN (${phF})`,
      faltantesIds
    );
    for (const row of extras) clienteMap.set(row.cliente_id, row);
  }

  const baseVisita = (row) => ({
    cliente_id: row.cliente_id,
    codigo_cliente: row.cliente_id,
    nombre_completo: row.nombre_completo,
    telefono: row.telefono,
    direccion: row.direccion,
    cedula: row.cedula,
    latitud: row.latitud != null ? Number(row.latitud) : null,
    longitud: row.longitud != null ? Number(row.longitud) : null,
    orden_visita: row.orden_visita,
    cobrador_asignado: row.cobrador_asignado,
    cobrador_asignado_id: row.cobrador_asignado_id,
    dia_cobro: hoyDia,
  });

  const paradas = [];
  const prestamosEnAgenda = new Set();

  for (const [clienteId, prestamo] of activoPorCliente) {
    const tocaHoy = debeIncluirEnAgendaHoy(prestamo, {
      fechaRefISO: hoy,
    });
    const row = clienteMap.get(clienteId);
    if (!row) continue;
    prestamosEnAgenda.add(prestamo.id);
    const montoRaw = montoVisitaHoy(
      prestamo.cuota_semanal_base,
      prestamo.dias_de_cobro,
      optsMontoVisitaDesdePrestamo(prestamo)
    );
    paradas.push({
      ...baseVisita(row),
      prestamo_id: prestamo.id,
      estado_prestamo: prestamo.estado,
      saldo_pendiente: prestamo.saldo_pendiente,
      cuota_semanal_base: prestamo.cuota_semanal_base,
      dias_de_cobro: prestamo.dias_de_cobro,
      monto_total_pagar: prestamo.monto_total_pagar,
      fecha_desembolso: prestamo.fecha_desembolso,
      plazo_semanas: prestamo.plazo_semanas,
      cuota_id: `visita-${prestamo.id}`,
      monto_programado: capMontoAlSaldo(montoRaw, prestamo.saldo_pendiente),
      monto_sugerido: capMontoAlSaldo(montoRaw, prestamo.saldo_pendiente),
      monto_pagado: 0,
      fecha_programada: hoy,
      estado_cuota: 'Programada',
      tipo_visita: 'activo',
      etiqueta_visita: tocaHoy ? null : 'Fuera de día',
      estado_visita: 'pendiente',
      toca_hoy: tocaHoy,
      fuera_de_dia: !tocaHoy,
    });
  }

  for (const pg of pagosRows) {
    if (prestamosEnAgenda.has(pg.prestamo_id)) continue;
    const row = clienteMap.get(pg.cliente_id);
    if (!row) continue;
    prestamosEnAgenda.add(pg.prestamo_id);
    const esLiquidacion = esLiquidacionVisita(pg, pg);
    const porAdmin = Number(pg.registrado_por_admin) === 1;
    paradas.push({
      ...baseVisita(row),
      prestamo_id: pg.prestamo_id,
      estado_prestamo: pg.estado,
      saldo_pendiente: pg.saldo_pendiente,
      cuota_semanal_base: pg.cuota_semanal_base,
      dias_de_cobro: pg.dias_de_cobro,
      monto_total_pagar: pg.monto_total_pagar,
      fecha_desembolso: pg.fecha_desembolso,
      plazo_semanas: pg.plazo_semanas,
      cuota_id: `pago-${pg.pago_id}`,
      monto_programado: Number(pg.monto_pagado),
      monto_pagado: Number(pg.monto_pagado),
      fecha_programada: hoy,
      estado_cuota: 'Pagada',
      tipo_visita: esLiquidacion ? 'liquidado' : 'cobrado',
      etiqueta_visita: esLiquidacion
        ? 'Liquidación'
        : porAdmin
          ? 'Cobrado por administrador'
          : 'Cobro registrado',
      estado_visita: porAdmin ? 'cobrado_admin' : 'cobrado',
    });
  }

  return paradas.sort((a, b) => {
    const ca = String(a.cobrador_asignado || '');
    const cb = String(b.cobrador_asignado || '');
    if (ca !== cb) return ca.localeCompare(cb);
    const o = (a.orden_visita ?? 999) - (b.orden_visita ?? 999);
    if (o !== 0) return o;
    return String(a.nombre_completo || '').localeCompare(String(b.nombre_completo || ''));
  });
};

const claveAgendaSnapshot = (cobradorId) => `agenda_snapshot_${cobradorId}`;

/** Guarda agenda del servidor (ruta completa) para reinstalaciones sin perder liquidaciones. */
export const guardarAgendaSnapshotServidor = async (
  db,
  cobradorId,
  diaCobro,
  agenda,
  serverTime,
  pagosHoy = []
) => {
  if (!cobradorId) return;
  const dbConn = db || (await getDb());
  await dbConn.runAsync(
    `INSERT INTO Sync_Metadata (clave, valor) VALUES (?, ?)
     ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor`,
    [
      claveAgendaSnapshot(cobradorId),
      JSON.stringify({
        dia_cobro: diaCobro,
        fecha: hoyISO(),
        serverTime: serverTime || new Date().toISOString(),
        agenda: (agenda || []).map(normalizarVisitaLiquidacion),
        pagos_hoy: pagosHoy || [],
      }),
    ]
  );
};

export const leerAgendaSnapshotServidor = async (cobradorId) => {
  if (!cobradorId) return null;
  const db = await getDb();
  const row = await db.getFirstAsync(`SELECT valor FROM Sync_Metadata WHERE clave = ?`, [
    claveAgendaSnapshot(cobradorId),
  ]);
  if (!row?.valor) return null;
  try {
    return JSON.parse(row.valor);
  } catch {
    return null;
  }
};

const mapAgendaServidorAParada = (item) => ({
  cliente_id: item.cliente_id,
  codigo_cliente: item.cliente_id,
  nombre_completo: item.nombre_completo,
  telefono: item.telefono,
  direccion: item.direccion,
  cedula: item.cedula,
  latitud: item.latitud != null ? Number(item.latitud) : null,
  longitud: item.longitud != null ? Number(item.longitud) : null,
  orden_visita: item.orden_visita ?? 999,
  dia_cobro: item.dia_cobro,
  prestamo_id: item.prestamo_id,
  estado_prestamo: item.estado_prestamo,
  saldo_pendiente: item.saldo_pendiente,
  cuota_semanal_base: item.cuota_semanal_base,
  dias_de_cobro: item.dias_de_cobro,
  monto_total_pagar: item.monto_total_pagar,
  fecha_desembolso: item.fecha_desembolso,
  plazo_semanas: item.plazo_semanas,
  cuota_id: item.cuota_id || `visita-${item.prestamo_id}`,
  monto_programado: item.monto_programado,
  monto_pagado: item.monto_pagado ?? 0,
  fecha_programada: item.fecha_programada || hoyISO(),
  estado_cuota: item.estado_cuota,
  tipo_visita: item.tipo_visita,
  etiqueta_visita: item.etiqueta_visita,
  estado_visita: item.estado_visita,
  fecha_evento: item.fecha_evento || null,
});

const esSnapshotDeHoy = (snapshot) => {
  if (!snapshot) return false;
  const hoy = hoyISO();
  if (snapshot.fecha === hoy) return true;
  if (snapshot.serverTime) {
    const snapFecha = fechaEnZona(new Date(snapshot.serverTime));
    if (snapFecha === hoy) return true;
  }
  return false;
};

const visitaGestionadaHoy = (visita, dia = hoyISO()) => {
  if (!visita) return false;
  const hecho =
    visita.estado_visita === 'cobrado' ||
    visita.estado_visita === 'cobrado_admin' ||
    visita.estado_visita === 'no_pago' ||
    visita.tipo_visita === 'liquidado' ||
    visita.tipo_visita === 'cobrado';
  if (!hecho) return false;
  if (!visita.fecha_evento) return true;
  return fechaEventoEnDiaNicaragua(visita.fecha_evento, dia);
};

const ordenarParadasAgenda = (items) =>
  [...items].sort((a, b) => {
    const o = (a.orden_visita ?? 999) - (b.orden_visita ?? 999);
    if (o !== 0) return o;
    if (a.tipo_visita === 'liquidado' && b.tipo_visita === 'activo') return -1;
    if (a.tipo_visita === 'activo' && b.tipo_visita === 'liquidado') return 1;
    return String(a.prestamo_id).localeCompare(String(b.prestamo_id));
  });

/** Une agenda local (completa) con snapshot nube (liquidaciones/cobros). Nunca reemplaza pendientes. */
export const fusionarParadasConAgendaServidor = (paradasLocal, snapshot) => {
  const local = (paradasLocal || []).map(normalizarVisitaLiquidacion);
  const porPrestamo = new Map(local.filter((p) => p.prestamo_id).map((p) => [p.prestamo_id, p]));

  if (!snapshot?.agenda?.length) {
    return ordenarParadasAgenda(local);
  }

  const snapEsHoy = esSnapshotDeHoy(snapshot);
  const hoy = hoyISO();

  for (const raw of snapshot.agenda) {
    if (!raw?.prestamo_id) continue;
    const snap = normalizarVisitaLiquidacion(mapAgendaServidorAParada(raw));
    const ex = porPrestamo.get(raw.prestamo_id);
    const snapHecho = visitaGestionadaHoy(snap, hoy);

    if (!snapEsHoy && snapHecho) continue;

    if (!ex) {
      const esPendienteHoy = snapEsHoy && !snapHecho;
      if (esPendienteHoy || snapHecho) {
        porPrestamo.set(raw.prestamo_id, snap);
      }
      continue;
    }

    if (snapHecho || snap.tipo_visita === 'liquidado') {
      porPrestamo.set(raw.prestamo_id, {
        ...ex,
        ...snap,
        nombre_completo: ex.nombre_completo || snap.nombre_completo,
        telefono: ex.telefono ?? snap.telefono,
        direccion: ex.direccion ?? snap.direccion,
        orden_visita: ex.orden_visita ?? snap.orden_visita,
        dias_de_cobro: snap.dias_de_cobro ?? ex.dias_de_cobro,
        // Contrato (desembolso/plazo) del servidor gana: evita vencimiento del crédito viejo tras renovar.
        fecha_desembolso: snap.fecha_desembolso ?? ex.fecha_desembolso,
        plazo_semanas: snap.plazo_semanas ?? ex.plazo_semanas,
        cuota_semanal_base: snap.cuota_semanal_base ?? ex.cuota_semanal_base,
        saldo_pendiente: ex.saldo_pendiente ?? snap.saldo_pendiente,
        fecha_evento: snap.fecha_evento || ex.fecha_evento || null,
      });
    }
  }

  return ordenarParadasAgenda([...porPrestamo.values()]);
};

/** Completa fecha_desembolso/plazo desde Prestamos locales (celular nuevo tras descarga). */
const enriquecerParadasConPrestamoLocal = async (paradas) => {
  const lista = paradas || [];
  const ids = [...new Set(lista.map((p) => p.prestamo_id).filter(Boolean))];
  if (!ids.length) return lista;
  const db = await getDb();
  const ph = ids.map(() => '?').join(',');
  const rows = await db.getAllAsync(
    `SELECT id, fecha_desembolso, plazo_semanas, dias_de_cobro, periodicidad, saldo_pendiente,
            cuota_semanal_base, monto_total_pagar, estado
     FROM Prestamos WHERE id IN (${ph})`,
    ids
  );
  const porId = new Map(rows.map((r) => [r.id, r]));
  return lista.map((p) => {
    const pr = porId.get(p.prestamo_id);
    if (!pr) return p;
    return {
      ...p,
      // Prestamo local gana en contrato y saldo (agenda puede traer datos del ciclo anterior).
      fecha_desembolso: pr.fecha_desembolso ?? p.fecha_desembolso,
      plazo_semanas: pr.plazo_semanas ?? p.plazo_semanas,
      dias_de_cobro: pr.dias_de_cobro ?? p.dias_de_cobro,
      periodicidad: pr.periodicidad ?? p.periodicidad,
      saldo_pendiente: pr.saldo_pendiente != null ? pr.saldo_pendiente : p.saldo_pendiente,
      cuota_semanal_base: pr.cuota_semanal_base ?? p.cuota_semanal_base,
      monto_total_pagar: pr.monto_total_pagar ?? p.monto_total_pagar,
      estado_prestamo: pr.estado ?? p.estado_prestamo,
    };
  });
};

export const obtenerMapaPrestamosPorIds = async (prestamoIds) => {
  const ids = [...new Set((prestamoIds || []).filter(Boolean))];
  const map = {};
  if (!ids.length) return map;
  const db = await getDb();
  const ph = ids.map(() => '?').join(',');
  const rows = await db.getAllAsync(
    `SELECT id, fecha_desembolso, plazo_semanas, dias_de_cobro, periodicidad,
            saldo_pendiente, cuota_semanal_base
     FROM Prestamos WHERE id IN (${ph})`,
    ids
  );
  for (const r of rows) {
    map[r.id] = {
      fecha_desembolso: r.fecha_desembolso,
      plazo_semanas: r.plazo_semanas,
      dias_de_cobro: r.dias_de_cobro,
      periodicidad: r.periodicidad,
      saldo_pendiente: r.saldo_pendiente,
      cuota_semanal_base: r.cuota_semanal_base,
    };
  }
  return map;
};

/** Fusiona visitas gestionadas de la nube en snapshot local (cada sync). */
export const fusionarSnapshotAgendaGestionada = async (cobradorId, db, payload = {}) => {
  const gestionada = payload.agenda_gestionada_hoy || payload.agenda;
  if (!cobradorId || !Array.isArray(gestionada) || !gestionada.length) return false;

  const dbConn = db || (await getDb());
  const fecha = payload.fecha || hoyISO();
  const dia = payload.dia_cobro || diaCobroHoy();
  const prev = await leerAgendaSnapshotServidor(cobradorId);
  const porId = new Map();

  if (prev?.fecha === fecha) {
    for (const it of prev?.agenda || []) {
      if (!it?.prestamo_id) continue;
      if (!visitaGestionadaHoy(it, fecha)) continue;
      porId.set(it.prestamo_id, it);
    }
  }

  for (const raw of gestionada) {
    if (!raw?.prestamo_id) continue;
    const snap = normalizarVisitaLiquidacion(mapAgendaServidorAParada(raw));
    if (!visitaGestionadaHoy(snap, fecha)) continue;
    const prevItem = porId.get(snap.prestamo_id);
    porId.set(
      snap.prestamo_id,
      prevItem
        ? {
            ...prevItem,
            ...snap,
            nombre_completo: prevItem.nombre_completo || snap.nombre_completo,
            orden_visita: prevItem.orden_visita ?? snap.orden_visita,
            dias_de_cobro: prevItem.dias_de_cobro ?? snap.dias_de_cobro,
            fecha_desembolso: prevItem.fecha_desembolso ?? snap.fecha_desembolso,
            fecha_evento: snap.fecha_evento || prevItem.fecha_evento || null,
          }
        : snap
    );
  }

  await guardarAgendaSnapshotServidor(
    dbConn,
    cobradorId,
    dia,
    [...porId.values()].map(normalizarVisitaLiquidacion),
    payload.serverTime || new Date().toISOString(),
    payload.pagos_hoy || []
  );
  return true;
};

export const obtenerAgendaHoy = async (cobradorId = null, { admin = false } = {}) => {
  if (admin) {
    const paradas = await obtenerParadasRutaAdminHoy();
    return paradas
      .filter((p) => p.prestamo_id)
      .map((p) => ({
        cuota_id: p.cuota_id || `visita-${p.prestamo_id}`,
        prestamo_id: p.prestamo_id,
        monto_programado: p.monto_programado,
        monto_pagado: p.monto_pagado,
        fecha_programada: p.fecha_programada || hoyISO(),
        estado_cuota: p.estado_cuota,
        tipo_visita: p.tipo_visita,
        etiqueta_visita: p.etiqueta_visita,
        estado_visita: p.estado_visita,
        estado_prestamo: p.estado_prestamo,
        cliente_id: p.cliente_id,
        nombre_completo: p.nombre_completo,
        telefono: p.telefono,
        direccion: p.direccion,
        cedula: p.cedula,
        latitud: p.latitud,
        longitud: p.longitud,
        orden_visita: p.orden_visita,
        saldo_pendiente: p.saldo_pendiente,
        cuota_semanal_base: p.cuota_semanal_base,
        dias_de_cobro: p.dias_de_cobro,
        monto_total_pagar: p.monto_total_pagar,
        fecha_desembolso: p.fecha_desembolso,
        plazo_semanas: p.plazo_semanas,
        cobrador_asignado: p.cobrador_asignado,
        cobrador_asignado_id: p.cobrador_asignado_id,
      }));
  }
  if (cobradorId) {
    const [paradasRaw, snapshot] = await Promise.all([
      obtenerParadasRutaHoy(cobradorId),
      leerAgendaSnapshotServidor(cobradorId),
    ]);
    const fusionadas = fusionarParadasConAgendaServidor(paradasRaw, snapshot);
    const hoy = hoyISO();
    const usarSnapshotSiVacio =
      !fusionadas.length && snapshot?.agenda?.length && esSnapshotDeHoy(snapshot);
    const baseParadas = usarSnapshotSiVacio
      ? ordenarParadasAgenda(
          snapshot.agenda
            .map((raw) => normalizarVisitaLiquidacion(mapAgendaServidorAParada(raw)))
            .filter((p) => {
              if (!p.prestamo_id) return false;
              const gestionada =
                p.estado_visita === 'cobrado' ||
                p.estado_visita === 'cobrado_admin' ||
                p.estado_visita === 'no_pago' ||
                p.tipo_visita === 'liquidado' ||
                p.tipo_visita === 'cobrado';
              if (!gestionada) return true;
              return visitaGestionadaHoy(p, hoy);
            })
        )
      : fusionadas;
    const enriquecidas = await enriquecerParadasConPrestamoLocal(baseParadas);
    const sinCobrosAjenos = enriquecidas.map((p) => {
      const gestionada =
        p.estado_visita === 'cobrado' ||
        p.estado_visita === 'cobrado_admin' ||
        p.estado_visita === 'no_pago' ||
        p.tipo_visita === 'liquidado' ||
        p.tipo_visita === 'cobrado';
      if (gestionada && p.fecha_evento && !fechaEventoEnDiaNicaragua(p.fecha_evento, hoy)) {
        return {
          ...p,
          tipo_visita: 'activo',
          estado_visita: 'pendiente',
          etiqueta_visita: null,
          monto_pagado: 0,
          fecha_evento: null,
        };
      }
      return p;
    });
    const paradas = anotarTiemposVisitas(sinCobrosAjenos);
    return paradas
      .filter((p) => p.prestamo_id)
      .map((p) => ({
        cuota_id: p.cuota_id || `visita-${p.prestamo_id}`,
        prestamo_id: p.prestamo_id,
        monto_programado: p.monto_programado,
        monto_pagado: p.monto_pagado,
        fecha_programada: p.fecha_programada || hoyISO(),
        estado_cuota: p.estado_cuota,
        tipo_visita: p.tipo_visita,
        etiqueta_visita: p.etiqueta_visita,
        estado_visita: p.estado_visita,
        estado_prestamo: p.estado_prestamo,
        fecha_evento: p.fecha_evento,
        minutos_desde_anterior: p.minutos_desde_anterior,
        orden_cronologico: p.orden_cronologico,
        cliente_id: p.cliente_id,
        nombre_completo: p.nombre_completo,
        telefono: p.telefono,
        direccion: p.direccion,
        cedula: p.cedula,
        latitud: p.latitud,
        longitud: p.longitud,
        orden_visita: p.orden_visita,
        saldo_pendiente: p.saldo_pendiente,
        cuota_semanal_base: p.cuota_semanal_base,
        dias_de_cobro: p.dias_de_cobro,
        monto_total_pagar: p.monto_total_pagar,
        fecha_desembolso: p.fecha_desembolso,
        plazo_semanas: p.plazo_semanas,
        toca_hoy: !!p.toca_hoy,
        adicional_dia: !!p.adicional_dia,
        fuera_de_dia: !!p.fuera_de_dia,
      }));
  }

  // Sin cobrador: no hay ruta; devolver vacío (ya no se lista por calendario).
  return [];
};

/** Estado por préstamo en la ruta de hoy: pendiente | cobrado | cobrado_admin | no_pago */
export const obtenerEstadoVisitasHoy = async (cobradorId, prestamoIds = [], { admin = false } = {}) => {
  const ids = [...new Set(prestamoIds.filter(Boolean))];
  if (!ids.length) return {};

  const db = await getDb();
  const hoy = hoyISO();
  const { inicio, fin } = rangoDiaNicaraguaISO(hoy);
  const ph = ids.map(() => '?').join(',');
  const estados = Object.fromEntries(ids.map((id) => [id, 'pendiente']));

  const pagos = admin
    ? await db.getAllAsync(
        `SELECT prestamo_id, COALESCE(registrado_por_admin, 0) AS registrado_por_admin FROM Pagos
         WHERE prestamo_id IN (${ph}) AND fecha_pago >= ? AND fecha_pago < ?
           AND (deleted_at IS NULL OR deleted_at = '')`,
        [...ids, inicio, fin]
      )
    : await db.getAllAsync(
        `SELECT prestamo_id, COALESCE(registrado_por_admin, 0) AS registrado_por_admin FROM Pagos
         WHERE prestamo_id IN (${ph}) AND fecha_pago >= ? AND fecha_pago < ?
           AND (deleted_at IS NULL OR deleted_at = '')`,
        [...ids, inicio, fin]
      );
  for (const p of pagos) {
    estados[p.prestamo_id] = Number(p.registrado_por_admin) === 1 ? 'cobrado_admin' : 'cobrado';
  }

  const gestiones = admin
    ? await db.getAllAsync(
        `SELECT DISTINCT prestamo_id FROM Gestiones_No_Pago
         WHERE prestamo_id IN (${ph}) AND fecha_gestion >= ? AND fecha_gestion < ?
           AND (deleted_at IS NULL OR deleted_at = '')`,
        [...ids, inicio, fin]
      )
    : await db.getAllAsync(
        `SELECT DISTINCT prestamo_id FROM Gestiones_No_Pago
         WHERE prestamo_id IN (${ph}) AND cobrador_id = ? AND fecha_gestion >= ? AND fecha_gestion < ?
           AND (deleted_at IS NULL OR deleted_at = '')`,
        [...ids, cobradorId, inicio, fin]
      );
  for (const g of gestiones) {
    if (estados[g.prestamo_id] === 'pendiente') estados[g.prestamo_id] = 'no_pago';
  }

  return estados;
};

/** Datos del pago de hoy por préstamo (para reimprimir comprobante) */
export const obtenerRecibosVisitasHoy = async (cobradorId, prestamoIds = [], { admin = false } = {}) => {
  const ids = [...new Set(prestamoIds.filter(Boolean))];
  if (!ids.length) return {};

  const db = await getDb();
  const hoy = hoyISO();
  const { inicio, fin } = rangoDiaNicaraguaISO(hoy);
  const ph = ids.map(() => '?').join(',');
  const rows = admin
  ? await db.getAllAsync(
        `SELECT pg.id AS pagoId, pg.monto_pagado AS monto, pg.fecha_pago AS fechaPago,
                pg.prestamo_id AS prestamoId, pg.tipo_cobro,
                COALESCE(pg.is_synced, 0) AS is_synced,
                ROUND(
                  COALESCE(p.saldo_pendiente, 0) + COALESCE((
                    SELECT SUM(px.monto_pagado) FROM Pagos px
                    WHERE px.prestamo_id = pg.prestamo_id
                      AND (px.deleted_at IS NULL OR px.deleted_at = '')
                      AND (px.fecha_pago > pg.fecha_pago
                           OR (px.fecha_pago = pg.fecha_pago AND px.id > pg.id))
                  ), 0),
                2) AS saldoRestante,
                p.cliente_id,
                c.nombre_completo, c.telefono, c.cedula,
                p.fecha_desembolso, p.plazo_semanas, p.dias_de_cobro, p.numero_recibo_fisico,
                NULL AS ultima_fecha_cuota
         FROM Pagos pg
         JOIN Prestamos p ON pg.prestamo_id = p.id
         JOIN Clientes c ON p.cliente_id = c.id
         WHERE pg.prestamo_id IN (${ph}) AND pg.fecha_pago >= ? AND pg.fecha_pago < ?
           AND (pg.deleted_at IS NULL OR pg.deleted_at = '')
         ORDER BY pg.fecha_pago DESC`,
        [...ids, inicio, fin]
      )
    : await db.getAllAsync(
        `SELECT pg.id AS pagoId, pg.monto_pagado AS monto, pg.fecha_pago AS fechaPago,
                pg.prestamo_id AS prestamoId, pg.tipo_cobro,
                COALESCE(pg.is_synced, 0) AS is_synced,
                ROUND(
                  COALESCE(p.saldo_pendiente, 0) + COALESCE((
                    SELECT SUM(px.monto_pagado) FROM Pagos px
                    WHERE px.prestamo_id = pg.prestamo_id
                      AND (px.deleted_at IS NULL OR px.deleted_at = '')
                      AND (px.fecha_pago > pg.fecha_pago
                           OR (px.fecha_pago = pg.fecha_pago AND px.id > pg.id))
                  ), 0),
                2) AS saldoRestante,
                p.cliente_id,
                c.nombre_completo, c.telefono, c.cedula,
                p.fecha_desembolso, p.plazo_semanas, p.dias_de_cobro, p.numero_recibo_fisico,
                NULL AS ultima_fecha_cuota
         FROM Pagos pg
         JOIN Prestamos p ON pg.prestamo_id = p.id
         JOIN Clientes c ON p.cliente_id = c.id
         WHERE pg.prestamo_id IN (${ph}) AND pg.fecha_pago >= ? AND pg.fecha_pago < ?
           AND (pg.deleted_at IS NULL OR pg.deleted_at = '')
         ORDER BY pg.fecha_pago DESC`,
        [...ids, inicio, fin]
      );

  const recibos = {};
  for (const row of rows) {
    if (!recibos[row.prestamoId]) {
      recibos[row.prestamoId] = {
        ...row,
        is_synced: Number(row.is_synced) === 1 ? 1 : 0,
        liquidacion: row.tipo_cobro === 'liquidacion',
      };
    }
  }
  return recibos;
};

/** true si el cobro ya está confirmado en nube (is_synced=1 y no anulado). */
export const obtenerPagoSyncConfirmado = async (pagoId) => {
  if (!pagoId) return false;
  const db = await getDb();
  const row = await db.getFirstAsync(
    `SELECT is_synced FROM Pagos
     WHERE id = ? AND (deleted_at IS NULL OR deleted_at = '')`,
    [pagoId]
  );
  return !!row && Number(row.is_synced) === 1;
};

/** Teléfono / WhatsApp del cliente (SQLite local). */
export const obtenerTelefonoCliente = async (clienteId) => {
  if (!clienteId) return null;
  const db = await getDb();
  const row = await db.getFirstAsync(
    'SELECT telefono, nombre_completo FROM Clientes WHERE id = ?',
    [clienteId]
  );
  return row?.telefono?.trim() || null;
};

/** Préstamo + cliente (+ renovación) para reenviar documento de desembolso. */
export const obtenerPrestamoParaDocumento = async (prestamoId) => {
  const db = await getDb();
  return db.getFirstAsync(
    `SELECT p.*, c.nombre_completo, c.cedula, c.telefono,
            ur.nombre_completo AS cobrador_registro_nombre,
            ue.nombre_completo AS cobrador_entrega_nombre,
            uop.nombre_completo AS cobrador_opero_nombre,
            r.saldo_pendiente_anterior, r.nuevo_desembolso, r.base_nominal, r.efectivo_entregar
     FROM Prestamos p
     JOIN Clientes c ON p.cliente_id = c.id
     LEFT JOIN Usuarios ur ON p.cobrador_registro_id = ur.id
     LEFT JOIN Usuarios ue ON p.cobrador_entrega_id = ue.id
     LEFT JOIN Renovaciones_Log r ON r.prestamo_nuevo_id = p.id
     LEFT JOIN Usuarios uop ON r.cobrador_opero_id = uop.id
     WHERE p.id = ?`,
    [prestamoId]
  );
};

export const obtenerDetalleCliente = async (clienteId) => {
  const db = await getDb();
  const cliente = await db.getFirstAsync('SELECT * FROM Clientes WHERE id = ?', [clienteId]);
  const prestamo = await db.getFirstAsync(
    `SELECT * FROM Prestamos WHERE cliente_id = ? AND estado = 'Activo' ORDER BY fecha_desembolso DESC LIMIT 1`,
    [clienteId]
  );
  const garantias = prestamo?.id
    ? await listarGarantiasPrestamo(prestamo.id)
    : await db.getAllAsync('SELECT * FROM Garantias WHERE cliente_id = ?', [clienteId]);
  const pagos = prestamo
    ? await db.getAllAsync(
        'SELECT * FROM Pagos WHERE prestamo_id = ? ORDER BY fecha_pago DESC LIMIT 10',
        [prestamo.id]
      )
    : [];
  return { cliente, prestamo, garantias, pagos };
};

export const obtenerPrestamosActivos = async () => {
  const db = await getDb();
  return db.getAllAsync(
    `SELECT p.*, c.nombre_completo, c.cedula
     FROM Prestamos p JOIN Clientes c ON p.cliente_id = c.id
     WHERE p.estado = 'Activo' ORDER BY c.nombre_completo`
  );
};

export const obtenerPrestamoActivoCliente = async (clienteId) => {
  const db = await getDb();
  return db.getFirstAsync(
    `SELECT id, saldo_pendiente, estado, monto_desembolsado, cuota_semanal_base, plazo_semanas, dias_de_cobro
     FROM Prestamos
     WHERE cliente_id = ? AND estado = 'Activo'
     ORDER BY fecha_desembolso DESC LIMIT 1`,
    [clienteId]
  );
};

/** Mapa cliente_id → préstamo activo más reciente (una sola consulta). */
export const obtenerMapaPrestamosActivos = async (clienteIds = []) => {
  const ids = [...new Set(clienteIds.filter(Boolean))];
  if (!ids.length) return {};
  const db = await getDb();
  const ph = ids.map(() => '?').join(',');
  const rows = await db.getAllAsync(
    `SELECT id, cliente_id, saldo_pendiente, estado, monto_desembolsado, cuota_semanal_base, plazo_semanas, dias_de_cobro
     FROM Prestamos
     WHERE cliente_id IN (${ph}) AND estado = 'Activo'
     ORDER BY fecha_desembolso DESC, id DESC`,
    ids
  );
  const map = {};
  for (const row of rows) {
    if (!map[row.cliente_id]) map[row.cliente_id] = row;
  }
  return map;
};

export const validarNuevoPrestamoCliente = async (clienteId) => {
  const activo = await obtenerPrestamoActivoCliente(clienteId);
  if (activo) {
    return {
      ok: false,
      error:
        Number(activo.saldo_pendiente) > 0
          ? 'Cliente con credito activo y saldo pendiente. Use renovacion o cobre antes de otro prestamo.'
          : 'Cliente con credito activo. Liquide el credito actual antes de crear otro.',
      prestamo: activo,
    };
  }
  return { ok: true };
};

/** Elimina vínculos cuyo préstamo o garantía ya no existen (evita FK en sync). */
export const limpiarPrestamoGarantiasHuerfanas = async (dbIn = null) => {
  const db = dbIn || (await getDb());
  await db.runAsync(`
    DELETE FROM Prestamo_Garantias
    WHERE NOT EXISTS (SELECT 1 FROM Prestamos p WHERE p.id = prestamo_id)
       OR NOT EXISTS (SELECT 1 FROM Garantias g WHERE g.id = garantia_id)
  `);
};

const vincularGarantiasPrestamoTx = async (db, prestamoId, clienteId, { garantiasReutilizarIds = [], garantiasNuevas = [] }) => {
  const ids = [];
  for (const gid of garantiasReutilizarIds || []) {
    if (!gid) continue;
    const row = await db.getFirstAsync(
      `SELECT id FROM Garantias
       WHERE id = ? AND cliente_id = ? AND (deleted_at IS NULL OR deleted_at = '')`,
      [gid, clienteId]
    );
    if (!row) {
      throw new Error(
        'Una garantia seleccionada ya no esta disponible. Elija otras o registre garantias nuevas.'
      );
    }
    ids.push(gid);
  }
  for (const art of garantiasNuevas || []) {
    if (!String(art.tipo_articulo || '').trim()) continue;
    const gid = generarId();
    await db.runAsync(
      `INSERT INTO Garantias (id, cliente_id, tipo_articulo, marca, numero_serie, valor_estimado, estado, is_synced)
       VALUES (?, ?, ?, ?, ?, ?, 'Comprometida', 0)`,
      [
        gid,
        clienteId,
        art.tipo_articulo.trim(),
        art.marca?.trim() || null,
        art.numero_serie?.trim() || null,
        parseFloat(art.valor_estimado) || 0,
      ]
    );
    ids.push(gid);
  }
  for (const gid of ids) {
    await db.runAsync(
      `INSERT INTO Prestamo_Garantias (prestamo_id, garantia_id, is_synced) VALUES (?, ?, 0)
       ON CONFLICT(prestamo_id, garantia_id) DO NOTHING`,
      [prestamoId, gid]
    );
    await db.runAsync(
      `UPDATE Garantias SET estado = 'Comprometida', is_synced = 0, updated_at = datetime('now') WHERE id = ?`,
      [gid]
    );
  }
  return ids;
};

export const aplicarGarantiasPrestamo = async (prestamoId, clienteId, opts = {}, dbIn = null) => {
  const db = dbIn || (await getDb());
  return vincularGarantiasPrestamoTx(db, prestamoId, clienteId, opts);
};

/** Prórroga congelada dentro de una transacción SQLite (alarga plazo, no cambia cuota). */
export const aplicarProrrogaCongeladaTx = async (
  db,
  prestamoId,
  semanasExtra,
  comentario = '',
  nuevaCuotaSemanal = null
) => {
  const extra = Math.max(0, parseInt(String(semanasExtra), 10) || 0);
  if (!extra) return { success: true, skipped: true };

  const prestamo = await db.getFirstAsync(
    `SELECT saldo_pendiente, plazo_semanas, cuota_semanal_base
     FROM Prestamos WHERE id = ?`,
    [prestamoId]
  );
  if (!prestamo) {
    throw new Error('Préstamo no encontrado');
  }

  const prorrogaId = generarId();
  const fechaActual = new Date().toISOString();
  await db.runAsync(
    `INSERT INTO Historial_Prorrogas (
        id, prestamo_id, semanas_extra, saldo_anterior,
        nueva_cuota_semanal, fecha_prorroga, comentario, is_synced
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      prorrogaId,
      prestamoId,
      extra,
      prestamo.saldo_pendiente,
      prestamo.cuota_semanal_base || nuevaCuotaSemanal,
      fechaActual,
      comentario,
      0,
    ]
  );

  const nuevoPlazo = Number(prestamo.plazo_semanas) + extra;
  await db.runAsync(
    `UPDATE Prestamos SET plazo_semanas = ?, updated_at = ?, is_synced = 0 WHERE id = ?`,
    [nuevoPlazo, fechaActual, prestamoId]
  );

  return { success: true, prorrogaId, plazoFinal: nuevoPlazo };
};

/** Guarda prestamo + cuotas en una sola transaccion (rapido, sin esperar nube). */
export const crearPrestamoLocal = async ({
  prestamoId,
  clienteId,
  monto,
  plazo,
  plazoBase,
  semanasProrroga = 0,
  clasificacionCredito = 'C',
  preview,
  diasCobro,
  periodicidad = 'SEMANAL',
  agenda,
  cerrarPrestamoAnteriorId = null,
  fiador = null,
  garantiasReutilizarIds = [],
  garantiasNuevas = [],
  numeroReciboFisico = null,
  cobradorRegistroId = null,
  cobradorEntregaId = null,
  fechaDesembolso = null,
}) => enqueueDb(async () => {
  const db = await getDb();
  const hoy = fechaDesembolso || hoyISO();
  const dias = JSON.stringify(diasCobro);
  // Si los días son números de mes (15, 30…), forzar DIAS_MES aunque venga SEMANAL.
  const peri = (() => {
    const arr = Array.isArray(diasCobro) ? diasCobro : [];
    const nums = arr.map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 31);
    if (nums.length && nums.length === arr.length) return 'DIAS_MES';
    return String(periodicidad || 'SEMANAL').toUpperCase() === 'DIAS_MES' ? 'DIAS_MES' : 'SEMANAL';
  })();
  const plazoBaseNum = Math.max(
    1,
    parseInt(String(plazoBase ?? preview?.plazoBaseSemanas ?? plazo), 10) || 0
  );
  const prorrogaNum = Math.max(
    0,
    parseInt(String(semanasProrroga ?? preview?.semanasProrroga ?? 0), 10) || 0
  );

  await db.execAsync('PRAGMA foreign_keys = ON;');
  await withDbTransaction(async (db) => {
    const clase = ['A', 'B', 'C'].includes(String(clasificacionCredito || '').trim().toUpperCase())
      ? String(clasificacionCredito).trim().toUpperCase()
      : 'C';
    await db.runAsync(
      `UPDATE Clientes SET clasificacion_credito = COALESCE(clasificacion_credito, ?)
       WHERE id = ?`,
      [clase, clienteId]
    );
    if (cerrarPrestamoAnteriorId) {
      await db.runAsync(
        `UPDATE Prestamos SET estado = 'Pagado', saldo_pendiente = 0, updated_at = ?, is_synced = 0 WHERE id = ?`,
        [hoy, cerrarPrestamoAnteriorId]
      );
    }

    const otroActivo = await db.getFirstAsync(
      `SELECT id FROM Prestamos WHERE cliente_id = ? AND estado = 'Activo' LIMIT 1`,
      [clienteId]
    );
    if (otroActivo) {
      throw new Error('Este cliente ya tiene un credito activo. No puede tener dos prestamos pendientes.');
    }

    const fiadorId = fiador ? await guardarFiadorLocalTx(db, clienteId, fiador) : null;
    if (fiador && !fiadorId) {
      throw new Error('No se pudo guardar el fiador localmente. Verifique cedula y nombre.');
    }

    const reciboFis = numeroReciboFisico?.trim() || null;
    await db.runAsync(
      `INSERT INTO Prestamos (id, cliente_id, fiador_id,
        monto_desembolsado, plazo_semanas, tasa_interes_aplicada,
        cuota_semanal_base, monto_total_pagar, saldo_pendiente, dias_de_cobro, frecuencia_semana,
        periodicidad, fecha_desembolso, numero_recibo_fisico, cobrador_registro_id, cobrador_entrega_id, is_synced)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
      [
        prestamoId,
        clienteId,
        fiadorId,
        monto,
        plazoBaseNum,
        preview.tasaInteresAplicada,
        preview.cuotaSemanalBase,
        preview.montoTotalPagar,
        preview.montoTotalPagar,
        dias,
        Array.isArray(diasCobro) ? diasCobro.length : 1,
        peri,
        hoy,
        reciboFis,
        cobradorRegistroId,
        cobradorEntregaId,
      ]
    );

    if (prorrogaNum > 0) {
      await aplicarProrrogaCongeladaTx(
        db,
        prestamoId,
        prorrogaNum,
        `Desembolso: ${plazoBaseNum}+${prorrogaNum} sem (prórroga sin interés extra)`,
        preview.cuotaSemanalBase
      );
    }

    await vincularGarantiasPrestamoTx(db, prestamoId, clienteId, {
      garantiasReutilizarIds,
      garantiasNuevas,
    });

    // Modelo flexible: no se genera Cuotas_Calendario (ruta usa dias_de_cobro + cuota sugerida).
    void agenda;
  });

  return { success: true, prestamoId };
  });

export const validarRenovacionCliente = async (clienteId, prestamoId = null) => {
  const activo = await obtenerPrestamoActivoCliente(clienteId);
  if (!activo) {
    return { ok: false, error: 'El cliente no tiene un credito activo para renovar.' };
  }
  if (prestamoId && activo.id !== prestamoId) {
    return { ok: false, error: 'El prestamo indicado no coincide con el credito activo.' };
  }
  if (Number(activo.saldo_pendiente) <= 0) {
    return { ok: false, error: 'El cliente esta al dia. Puede otorgar un nuevo credito, no renovacion.' };
  }
  return { ok: true, prestamo: activo };
};

export const normalizarCierresDuplicados = async (cobradorId, fecha = null) => {
  const db = await getDb();
  const dia = fecha || hoyISO();
  const dupes = await db.getAllAsync(
    `SELECT id FROM Cierre_Caja
     WHERE cobrador_id = ? AND deleted_at IS NULL AND date(fecha_cierre) = date(?)
     ORDER BY updated_at ASC, rowid ASC`,
    [cobradorId, dia]
  );
  if (dupes.length <= 1) return dupes[0]?.id || null;
  for (let i = 1; i < dupes.length; i += 1) {
    await db.runAsync(`UPDATE Cierre_Caja SET deleted_at = datetime('now') WHERE id = ?`, [dupes[i].id]);
  }
  return dupes[0].id;
};

export const obtenerCierreCajaDelDia = async (cobradorId, fecha = null) => {
  const db = await getDb();
  const dia = fecha || hoyISO();
  await normalizarCierresDuplicados(cobradorId, dia);
  return db.getFirstAsync(
    `SELECT id, fecha_cierre, monto_efectivo, transacciones, is_synced
     FROM Cierre_Caja
     WHERE cobrador_id = ? AND deleted_at IS NULL AND date(fecha_cierre) = date(?)
     ORDER BY updated_at DESC
     LIMIT 1`,
    [cobradorId, dia]
  );
};

/** Un cobro por préstamo y día — elimina duplicados y alinea montos con la nube. */
export async function reconciliarPagosLocalesConListaNube(db, cobradorId, fecha, pagosNube = []) {
  if (!cobradorId || !Array.isArray(pagosNube)) return 0;
  const dia = fecha || hoyISO();
  const { inicio, fin } = rangoDiaNicaraguaISO(dia);

  // Lista vacía autoritativa (p. ej. Álvaro hoy sin cobros): borrar fantasmas locales synced.
  if (!pagosNube.length) {
    const fantasmas = await db.getAllAsync(
      `SELECT id, is_synced FROM Pagos
       WHERE (cobrador_id = ? OR operador_id = ?)
         AND fecha_pago >= ? AND fecha_pago < ?
         AND (deleted_at IS NULL OR deleted_at = '')`,
      [cobradorId, cobradorId, inicio, fin]
    );
    let eliminados = 0;
    for (const loc of fantasmas) {
      if (Number(loc.is_synced) === 0) continue;
      await db.runAsync(
        `UPDATE Pagos SET deleted_at = datetime('now'), is_synced = 1 WHERE id = ?`,
        [loc.id]
      );
      eliminados += 1;
    }
    return eliminados;
  }

  const idsNube = new Set(pagosNube.map((p) => p.id).filter(Boolean));
  const prestamoNube = new Map();
  const clienteMontoNube = new Map();
  for (const p of pagosNube) {
    if (p.prestamo_id && !prestamoNube.has(p.prestamo_id)) {
      prestamoNube.set(p.prestamo_id, p);
    }
    if (p.cliente_id && p.monto_pagado != null) {
      const key = `${p.cliente_id}|${Number(p.monto_pagado).toFixed(2)}`;
      if (!clienteMontoNube.has(key)) clienteMontoNube.set(key, p);
    }
  }
  if (!prestamoNube.size) return 0;

  const locales = await db.getAllAsync(
    `SELECT pg.id, pg.prestamo_id, pg.monto_pagado, pg.is_synced, c.id AS cliente_id
     FROM Pagos pg
     LEFT JOIN Prestamos p ON p.id = pg.prestamo_id
     LEFT JOIN Clientes c ON c.id = p.cliente_id
     WHERE (pg.cobrador_id = ? OR pg.operador_id = ?)
       AND pg.fecha_pago >= ? AND pg.fecha_pago < ?
       AND (pg.deleted_at IS NULL OR pg.deleted_at = '')`,
    [cobradorId, cobradorId, inicio, fin]
  );

  let eliminados = 0;
  for (const loc of locales) {
    if (!loc.prestamo_id) continue;
    // Cobro aún no subido: nunca borrar (al redescargar ruta debe seguir “cobrado”).
    if (Number(loc.is_synced) === 0) continue;
    const pagoNube = prestamoNube.get(loc.prestamo_id);
    if (idsNube.has(loc.id)) continue;
    if (pagoNube) {
      await db.runAsync(
        `UPDATE Pagos SET deleted_at = datetime('now'), is_synced = 1 WHERE id = ?`,
        [loc.id]
      );
      eliminados += 1;
      continue;
    }
    if (loc.cliente_id && loc.monto_pagado != null) {
      const key = `${loc.cliente_id}|${Number(loc.monto_pagado).toFixed(2)}`;
      if (clienteMontoNube.has(key)) {
        await db.runAsync(
          `UPDATE Pagos SET deleted_at = datetime('now'), is_synced = 1 WHERE id = ?`,
          [loc.id]
        );
        eliminados += 1;
        continue;
      }
    }
    // Cobro local "synced" que la nube no tiene: no borrar — reencolar para subir de nuevo.
    // Evita el patrón comprobante WhatsApp + cobro perdido (CC-14/44/63).
    await db.runAsync(
      `UPDATE Pagos SET is_synced = 0, deleted_at = NULL, updated_at = datetime('now') WHERE id = ?`,
      [loc.id]
    );
  }

  const porPrestamo = new Map();
  const localesRestantes = await db.getAllAsync(
    `SELECT id, prestamo_id, is_synced FROM Pagos
     WHERE (cobrador_id = ? OR operador_id = ?)
       AND fecha_pago >= ? AND fecha_pago < ?
       AND (deleted_at IS NULL OR deleted_at = '')`,
    [cobradorId, cobradorId, inicio, fin]
  );
  for (const loc of localesRestantes) {
    if (!loc.prestamo_id) continue;
    const list = porPrestamo.get(loc.prestamo_id) || [];
    list.push(loc);
    porPrestamo.set(loc.prestamo_id, list);
  }
  for (const list of porPrestamo.values()) {
    if (list.length <= 1) continue;
    const cloudRow = list.find((l) => idsNube.has(l.id));
    const conservar =
      cloudRow ||
      list.find((l) => Number(l.is_synced) === 0) ||
      list.find((l) => Number(l.is_synced) === 1) ||
      list[0];
    for (const loc of list) {
      if (loc.id === conservar.id) continue;
      if (Number(loc.is_synced) === 0) continue;
      await db.runAsync(`UPDATE Pagos SET deleted_at = datetime('now') WHERE id = ?`, [loc.id]);
      eliminados += 1;
    }
  }
  return eliminados;
}

/** Inserta o actualiza cobros de la nube (monto y fecha autoritativos). */
async function asegurarPagosNubeEnLocal(db, cobradorId, pagosNube = []) {
  let insertados = 0;
  let actualizados = 0;
  let restaurados = 0;
  for (const p of pagosNube) {
    if (!p?.id || !p.prestamo_id) continue;
    const montoNube = Number(p.monto_pagado || 0);
    const fechaNube = p.fecha_pago;
    const ex = await db.getFirstAsync(
      `SELECT id, monto_pagado, fecha_pago, deleted_at, is_synced FROM Pagos WHERE id = ?`,
      [p.id]
    );
    if (ex) {
      const borrado = ex.deleted_at != null && ex.deleted_at !== '';
      if (borrado) {
        await db.runAsync(
          `UPDATE Pagos SET prestamo_id = ?, cobrador_id = ?, monto_pagado = ?, fecha_pago = ?,
             latitud = ?, longitud = ?, registrado_por_admin = ?, operador_id = ?, tipo_cobro = ?,
             is_synced = 1, deleted_at = NULL, updated_at = datetime('now')
           WHERE id = ?`,
          [
            p.prestamo_id,
            p.cobrador_id || cobradorId,
            montoNube,
            fechaNube,
            Number(p.latitud || 0),
            Number(p.longitud || 0),
            Number(p.registrado_por_admin) === 1 ? 1 : 0,
            p.operador_id || p.cobrador_id || cobradorId,
            p.tipo_cobro || null,
            p.id,
          ]
        );
        restaurados += 1;
        continue;
      }
      const montoDiff = Math.abs(Number(ex.monto_pagado || 0) - montoNube) > 0.009;
      const fechaDiff =
        fechaNube != null &&
        String(ex.fecha_pago || '').slice(0, 19) !== String(fechaNube).slice(0, 19);
      if (montoDiff || fechaDiff || Number(ex.is_synced) !== 1) {
        await db.runAsync(
          `UPDATE Pagos SET monto_pagado = ?, fecha_pago = ?, is_synced = 1, updated_at = datetime('now')
           WHERE id = ?`,
          [montoNube, fechaNube ?? ex.fecha_pago, p.id]
        );
        actualizados += 1;
      }
      continue;
    }
    try {
      await db.runAsync(
        `INSERT INTO Pagos (id, prestamo_id, cobrador_id, monto_pagado, fecha_pago, latitud, longitud,
          registrado_por_admin, operador_id, tipo_cobro, is_synced)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
        [
          p.id,
          p.prestamo_id,
          p.cobrador_id || cobradorId,
          montoNube,
          fechaNube,
          Number(p.latitud || 0),
          Number(p.longitud || 0),
          Number(p.registrado_por_admin) === 1 ? 1 : 0,
          p.operador_id || p.cobrador_id || cobradorId,
          p.tipo_cobro || null,
        ]
      );
      insertados += 1;
    } catch {
      await db.runAsync(
        `UPDATE Pagos SET prestamo_id = ?, cobrador_id = ?, monto_pagado = ?, fecha_pago = ?,
           latitud = ?, longitud = ?, registrado_por_admin = ?, operador_id = ?, tipo_cobro = ?,
           is_synced = 1, deleted_at = NULL, updated_at = datetime('now')
         WHERE id = ?`,
        [
          p.prestamo_id,
          p.cobrador_id || cobradorId,
          montoNube,
          fechaNube,
          Number(p.latitud || 0),
          Number(p.longitud || 0),
          Number(p.registrado_por_admin) === 1 ? 1 : 0,
          p.operador_id || p.cobrador_id || cobradorId,
          p.tipo_cobro || null,
          p.id,
        ]
      );
      restaurados += 1;
    }
  }
  return { insertados, actualizados, restaurados };
}

/** Espejo exacto: SQLite del día = lista autoritativa de la nube (mismos IDs y montos). */
async function forzarParidadPagosDiaConNube(db, cobradorId, dia, pagosNube = []) {
  if (!cobradorId || !Array.isArray(pagosNube)) return 0;
  const { inicio, fin } = rangoDiaNicaraguaISO(dia);
  const porPrestamoNube = new Map();
  for (const p of pagosNube) {
    if (p.prestamo_id) porPrestamoNube.set(p.prestamo_id, p);
  }

  const locales = await db.getAllAsync(
    `SELECT id, prestamo_id, is_synced FROM Pagos
     WHERE (cobrador_id = ? OR operador_id = ?)
       AND fecha_pago >= ? AND fecha_pago < ?
       AND (deleted_at IS NULL OR deleted_at = '')`,
    [cobradorId, cobradorId, inicio, fin]
  );

  let eliminados = 0;
  for (const loc of locales) {
    // Pendiente de subir: conservar siempre (evita “cobra y al bajar ruta sale sin pagar”).
    if (Number(loc.is_synced) === 0) continue;
    const enNube = porPrestamoNube.get(loc.prestamo_id);
    if (enNube) {
      if (loc.id !== enNube.id) {
        await db.runAsync(`UPDATE Pagos SET deleted_at = datetime('now') WHERE id = ?`, [loc.id]);
        eliminados += 1;
      }
      continue;
    }
    // No está en la lista de hoy de la nube (incl. lista vacía): fantasma local.
    await db.runAsync(`UPDATE Pagos SET deleted_at = datetime('now') WHERE id = ?`, [loc.id]);
    eliminados += 1;
  }

  if (pagosNube.length) {
    await asegurarPagosNubeEnLocal(db, cobradorId, pagosNube);
  }

  return eliminados;
}

/** Consulta nube y alinea SQLite (cierre, sync, descarga). */
export async function reconciliarPagosDelDiaConNubeOnline(cobradorId, fecha) {
  if (!cobradorId) return { eliminados: 0, importados: 0, lista: [] };
  const db = await getDb();
  const dia = fecha || hoyISO();
  try {
    const { cobradorGetPagosPorFecha } = await import('../services/cobradorCloud');
    const { verificarConexionServidor } = await import('../services/api');
    const online = await verificarConexionServidor();
    if (!online.online) return { eliminados: 0, importados: 0, lista: [] };
    const resp = await cobradorGetPagosPorFecha(cobradorId, dia);
    if (resp?.success === false || resp?.offline) return { eliminados: 0, importados: 0, lista: [] };
    const lista = resp?.data || resp?.pagos || [];
    if (!Array.isArray(lista)) return { eliminados: 0, importados: 0, lista: [] };
    const e1 = await reconciliarPagosLocalesConListaNube(db, cobradorId, dia, lista);
    const idsNube = new Set(lista.map((p) => p.id).filter(Boolean));
    const e2 = await reconciliarPagosDuplicadosDelDia(db, cobradorId, dia, idsNube);
    const { insertados, actualizados } = await asegurarPagosNubeEnLocal(db, cobradorId, lista);
    const e3 = await reconciliarPagosDuplicadosDelDia(db, cobradorId, dia, idsNube);
    const e4 = await forzarParidadPagosDiaConNube(db, cobradorId, dia, lista);
    return {
      eliminados: e1 + e2 + e3 + e4,
      importados: insertados,
      montosActualizados: actualizados,
      lista,
    };
  } catch {
    return { eliminados: 0, importados: 0, lista: [] };
  }
}

export async function reconciliarPagosDuplicadosDelDia(db, cobradorId, fecha, idsNubePreferidos = null) {
  const dia = fecha || hoyISO();
  const { inicio, fin } = rangoDiaNicaraguaISO(dia);
  const rows = await db.getAllAsync(
    `SELECT id, prestamo_id, monto_pagado, fecha_pago, is_synced
     FROM Pagos
     WHERE (cobrador_id = ? OR operador_id = ?)
       AND fecha_pago >= ? AND fecha_pago < ?
       AND (deleted_at IS NULL OR deleted_at = '')`,
    [cobradorId, cobradorId, inicio, fin]
  );
  const porPrestamo = new Map();
  for (const p of rows) {
    if (!p.prestamo_id) continue;
    const list = porPrestamo.get(p.prestamo_id) || [];
    list.push(p);
    porPrestamo.set(p.prestamo_id, list);
  }
  let eliminados = 0;
  for (const list of porPrestamo.values()) {
    if (list.length <= 1) continue;
    list.sort((a, b) => {
      // Preferir cobro pendiente de subir sobre synced (no perder cobro al alinear).
      const aPend = Number(a.is_synced || 0) === 0 ? 1 : 0;
      const bPend = Number(b.is_synced || 0) === 0 ? 1 : 0;
      if (bPend !== aPend) return bPend - aPend;
      if (idsNubePreferidos?.size) {
        const aNube = idsNubePreferidos.has(a.id) ? 1 : 0;
        const bNube = idsNubePreferidos.has(b.id) ? 1 : 0;
        if (bNube !== aNube) return bNube - aNube;
      }
      const syncDiff = Number(b.is_synced || 0) - Number(a.is_synced || 0);
      if (syncDiff !== 0) return syncDiff;
      return String(b.fecha_pago || '').localeCompare(String(a.fecha_pago || ''));
    });
    for (const dup of list.slice(1)) {
      if (Number(dup.is_synced) === 0) continue;
      await db.runAsync(`UPDATE Pagos SET deleted_at = datetime('now') WHERE id = ?`, [dup.id]);
      eliminados += 1;
    }
  }
  return eliminados;
}

function resumirPagosDiaUnicos(rows) {
  const porPrestamo = new Map();
  for (const p of rows) {
    if (!p.prestamo_id) continue;
    const ex = porPrestamo.get(p.prestamo_id);
    if (!ex) {
      porPrestamo.set(p.prestamo_id, p);
      continue;
    }
    const mejor =
      Number(p.is_synced || 0) > Number(ex.is_synced || 0) ||
      (Number(p.is_synced || 0) === Number(ex.is_synced || 0) &&
        String(p.fecha_pago || '') > String(ex.fecha_pago || ''))
        ? p
        : ex;
    porPrestamo.set(p.prestamo_id, mejor);
  }
  const unicos = [...porPrestamo.values()];
  return {
    transacciones: unicos.length,
    monto_total: unicos.reduce((s, p) => s + Number(p.monto_pagado || 0), 0),
  };
}

function resumirPagosDesdeListaNube(lista = []) {
  return resumirPagosDiaUnicos(
    lista.map((p) => ({
      prestamo_id: p.prestamo_id,
      monto_pagado: p.monto_pagado,
      fecha_pago: p.fecha_pago,
      is_synced: 1,
    }))
  );
}

async function contarGestionesNoPagoDia(db, cobradorId, inicio, fin) {
  const rows = await db.getAllAsync(
    `SELECT prestamo_id FROM Gestiones_No_Pago
     WHERE cobrador_id = ?
       AND fecha_gestion >= ? AND fecha_gestion < ?
       AND (deleted_at IS NULL OR deleted_at = '')`,
    [cobradorId, inicio, fin]
  );
  const unicas = new Set(rows.map((g) => g.prestamo_id).filter(Boolean));
  return unicas.size;
}

async function contarPendientesSyncHoy(db, cobradorId, inicio, fin) {
  const row = await db.getFirstAsync(
    `SELECT COUNT(id) AS cant FROM Pagos
     WHERE (cobrador_id = ? OR operador_id = ?) AND is_synced = 0
       AND fecha_pago >= ? AND fecha_pago < ?
       AND (deleted_at IS NULL OR deleted_at = '')`,
    [cobradorId, cobradorId, inicio, fin]
  );
  return row?.cant || 0;
}

async function contarPendientesGestionesSyncHoy(db, cobradorId, inicio, fin) {
  const row = await db.getFirstAsync(
    `SELECT COUNT(id) AS cant FROM Gestiones_No_Pago
     WHERE cobrador_id = ? AND is_synced = 0
       AND fecha_gestion >= ? AND fecha_gestion < ?
       AND (deleted_at IS NULL OR deleted_at = '')`,
    [cobradorId, inicio, fin]
  );
  return row?.cant || 0;
}

async function contarPendientesGestionesSync(db, cobradorId) {
  const row = await db.getFirstAsync(
    `SELECT COUNT(id) AS cant FROM Gestiones_No_Pago
     WHERE cobrador_id = ? AND is_synced = 0
       AND (deleted_at IS NULL OR deleted_at = '')`,
    [cobradorId]
  );
  return row?.cant || 0;
}

async function contarPendientesCierreSync(db, cobradorId) {
  const row = await db.getFirstAsync(
    `SELECT COUNT(id) AS cant FROM Cierre_Caja WHERE cobrador_id = ? AND is_synced = 0`,
    [cobradorId]
  );
  return row?.cant || 0;
}

/** Limpia duplicados y flags huérfanos que inflan el contador de pendientes. */
export async function limpiarPendientesSyncCobrador(dbOrId, cobradorIdMaybe) {
  let db;
  let cobradorId;
  if (typeof dbOrId === 'string') {
    cobradorId = dbOrId;
    db = await getDb();
  } else {
    db = dbOrId || (await getDb());
    cobradorId = cobradorIdMaybe;
  }
  if (!cobradorId) return 0;

  // Nunca usar date(fecha_pago): en UTC un cobro de anoche (Nic) y uno de hoy
  // caen el mismo día calendario y se borraba el pendiente al bajar ruta (Nancy CC-94).
  const pendientesPagos = await db.getAllAsync(
    `SELECT id, prestamo_id, fecha_pago FROM Pagos
     WHERE is_synced = 0 AND (deleted_at IS NULL OR deleted_at = '')
       AND (cobrador_id = ? OR operador_id = ?)
       AND prestamo_id IS NOT NULL`,
    [cobradorId, cobradorId]
  );
  for (const pend of pendientesPagos || []) {
    const t = new Date(pend.fecha_pago).getTime();
    if (!Number.isFinite(t)) continue;
    const diaNic = fechaEnZona(new Date(t));
    const { inicio, fin } = rangoDiaNicaraguaISO(diaNic);
    const gemelo = await db.getFirstAsync(
      `SELECT id FROM Pagos
       WHERE prestamo_id = ? AND id != ?
         AND is_synced = 1 AND (deleted_at IS NULL OR deleted_at = '')
         AND fecha_pago >= ? AND fecha_pago < ?
       LIMIT 1`,
      [pend.prestamo_id, pend.id, inicio, fin]
    );
    if (!gemelo?.id) continue;
    await db.runAsync(
      `UPDATE Pagos SET deleted_at = datetime('now'), is_synced = 1 WHERE id = ?`,
      [pend.id]
    );
  }

  const pendientesGest = await db.getAllAsync(
    `SELECT id, prestamo_id, fecha_gestion FROM Gestiones_No_Pago
     WHERE is_synced = 0 AND (deleted_at IS NULL OR deleted_at = '')
       AND cobrador_id = ?
       AND prestamo_id IS NOT NULL`,
    [cobradorId]
  );
  for (const pend of pendientesGest || []) {
    const t = new Date(pend.fecha_gestion).getTime();
    if (!Number.isFinite(t)) continue;
    const diaNic = fechaEnZona(new Date(t));
    const { inicio, fin } = rangoDiaNicaraguaISO(diaNic);
    const gemelo = await db.getFirstAsync(
      `SELECT id FROM Gestiones_No_Pago
       WHERE prestamo_id = ? AND id != ?
         AND is_synced = 1 AND (deleted_at IS NULL OR deleted_at = '')
         AND fecha_gestion >= ? AND fecha_gestion < ?
       LIMIT 1`,
      [pend.prestamo_id, pend.id, inicio, fin]
    );
    if (!gemelo?.id) continue;
    await db.runAsync(
      `UPDATE Gestiones_No_Pago SET deleted_at = datetime('now'), is_synced = 1 WHERE id = ?`,
      [pend.id]
    );
  }

  await db.runAsync(
    `UPDATE Fiadores SET is_synced = 1
     WHERE is_synced = 0
       AND id IN (
         SELECT fiador_id FROM Prestamos
         WHERE fiador_id IS NOT NULL AND is_synced = 1
       )`
  );

  try {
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
  } catch {
    /* ignorar */
  }

  return 0;
}

/** Reconcilia con nube los días que aún tienen cobros sin subir (máx. 7). */
export async function reconciliarPagosPendientesMultidia(cobradorId) {
  if (!cobradorId) return 0;
  const db = await getDb();
  const fechas = await db.getAllAsync(
    `SELECT DISTINCT substr(fecha_pago, 1, 10) AS dia
     FROM Pagos
     WHERE is_synced = 0 AND (deleted_at IS NULL OR deleted_at = '')
       AND (cobrador_id = ? OR operador_id = ?)
     ORDER BY dia DESC
     LIMIT 7`,
    [cobradorId, cobradorId]
  );
  let total = 0;
  for (const { dia } of fechas) {
    if (!dia) continue;
    const rep = await reconciliarPagosDelDiaConNubeOnline(cobradorId, dia);
    total += rep.eliminados || 0;
  }
  return total;
}

/** Resumen de caja solo desde SQLite (sin red) — para UI fluida tras cada cobro. */
export async function obtenerResumenCajaRapidoLocal(cobradorId, fecha) {
  const db = await getDb();
  const dia = fecha || hoyISO();
  const { inicio, fin } = rangoDiaNicaraguaISO(dia);
  await reconciliarPagosDuplicadosDelDia(db, cobradorId, dia);
  const { resumen, pendientes } = await leerResumenPagosDiaLocal(db, cobradorId, inicio, fin);
  const gestionesNoPago = await contarGestionesNoPagoDia(db, cobradorId, inicio, fin);
  const pendientesSyncTotal = await contarPendientesSyncCobrador(db, cobradorId);
  const pendientesSyncHoy = await contarPendientesSyncHoy(db, cobradorId, inicio, fin);
  return {
    monto_recaudado: resumen.monto_total,
    monto_total: resumen.monto_total,
    monto_confirmado: resumen.monto_total,
    transacciones_cobros_hoy: resumen.transacciones,
    transacciones: resumen.transacciones,
    gestiones_no_pago: gestionesNoPago,
    pendientes_sync_total: pendientesSyncTotal,
    pendientes_sync_hoy: pendientesSyncHoy,
    monto_pendiente_dia: pendientes.monto_total,
    desalineado: pendientesSyncTotal > 0,
    paridad_nube: pendientesSyncTotal === 0,
  };
}

/** Cobros/gestiones/cierres del cobrador sin subir (badge y cierre de caja). */
export async function contarPendientesSyncCobrador(dbOrId, cobradorIdMaybe) {
  let db;
  let cobradorId;
  if (typeof dbOrId === 'string') {
    cobradorId = dbOrId;
    db = await getDb();
  } else {
    db = dbOrId || (await getDb());
    cobradorId = cobradorIdMaybe;
  }
  if (!cobradorId) return 0;
  try {
    await reconciliarPagosDuplicadosDelDia(db, cobradorId, hoyISO());
  } catch {
    /* ignorar */
  }
  const row = await db.getFirstAsync(
    `SELECT
      (SELECT COUNT(*) FROM Pagos WHERE is_synced=0 AND (cobrador_id=? OR operador_id=?) AND (deleted_at IS NULL OR deleted_at='')) +
      (SELECT COUNT(*) FROM Gestiones_No_Pago WHERE is_synced=0 AND cobrador_id=? AND (deleted_at IS NULL OR deleted_at='')) +
      (SELECT COUNT(*) FROM Cierre_Caja WHERE is_synced=0 AND cobrador_id=?) +
      (SELECT COUNT(*) FROM Prestamos WHERE is_synced=0 AND (cobrador_registro_id=? OR cobrador_entrega_id=?) AND (deleted_at IS NULL OR deleted_at=''))
     AS n`,
    [cobradorId, cobradorId, cobradorId, cobradorId, cobradorId, cobradorId]
  );
  return Number(row?.n || 0);
}

async function leerResumenPagosDiaLocal(db, cobradorId, inicio, fin) {
  const rows = await db.getAllAsync(
    `SELECT id, prestamo_id, monto_pagado, fecha_pago, is_synced
     FROM Pagos
     WHERE (cobrador_id = ? OR operador_id = ?)
       AND fecha_pago >= ? AND fecha_pago < ?
       AND (deleted_at IS NULL OR deleted_at = '')`,
    [cobradorId, cobradorId, inicio, fin]
  );
  return {
    rows,
    resumen: resumirPagosDiaUnicos(rows),
    confirmados: resumirPagosDiaUnicos(rows.filter((p) => Number(p.is_synced) === 1)),
    pendientes: resumirPagosDiaUnicos(rows.filter((p) => Number(p.is_synced) === 0)),
  };
}

export const obtenerResumenCajaPorFecha = async (cobradorId, fecha, opts = {}) => {
  const { reconciliarOnline = true } = opts;
  const db = await getDb();
  const dia = fecha || hoyISO();
  const { inicio, fin } = rangoDiaNicaraguaISO(dia);

  let montoNube = null;
  let transNube = null;
  let listaNube = [];
  let online = false;
  try {
    if (reconciliarOnline) {
      const { verificarConexionServidor } = await import('../services/api');
      const conn = await verificarConexionServidor();
      online = !!conn.online;
      const rep = await reconciliarPagosDelDiaConNubeOnline(cobradorId, dia);
      listaNube = rep.lista || [];
    }
    if (listaNube.length) {
      const nubeRes = resumirPagosDesdeListaNube(listaNube);
      transNube = nubeRes.transacciones;
      montoNube = nubeRes.monto_total;
    }
  } catch {
    /* offline */
  }

  if (!listaNube.length) {
    await reconciliarPagosDuplicadosDelDia(db, cobradorId, dia);
  }

  let { resumen, confirmados, pendientes } = await leerResumenPagosDiaLocal(db, cobradorId, inicio, fin);
  const gestionesNoPago = await contarGestionesNoPagoDia(db, cobradorId, inicio, fin);
  const pendientesSyncHoy = await contarPendientesSyncHoy(db, cobradorId, inicio, fin);
  const pendientesGestionesSyncHoy = await contarPendientesGestionesSyncHoy(db, cobradorId, inicio, fin);

  if (online && listaNube.length) {
    const faltaEnLocal =
      transNube != null &&
      (resumen.transacciones < transNube ||
        Math.abs(resumen.monto_total - (montoNube || 0)) > 0.02);
    if (faltaEnLocal) {
      await forzarParidadPagosDiaConNube(db, cobradorId, dia, listaNube);
      ({ resumen, confirmados, pendientes } = await leerResumenPagosDiaLocal(db, cobradorId, inicio, fin));
    }
  }

  const pendientesSyncTotal = await contarPendientesSyncCobrador(db, cobradorId);
  const cierreDia = await obtenerCierreCajaDelDia(cobradorId, dia);
  const montoCierre = cierreDia ? Number(cierreDia.monto_efectivo || 0) : null;
  const transCierre = cierreDia ? Number(cierreDia.transacciones || 0) : null;

  const sinPendientesHoy =
    pendientes.transacciones === 0 &&
    pendientesSyncHoy === 0 &&
    pendientesGestionesSyncHoy === 0 &&
    pendientesSyncTotal === 0;
  let montoConfirmado = montoNube != null ? montoNube : confirmados.monto_total;
  let transConfirmadas = transNube != null ? transNube : confirmados.transacciones;

  const transCobrosHoy = Math.max(
    resumen.transacciones,
    transNube ?? 0,
    confirmados.transacciones + pendientes.transacciones
  );
  const montoLocal = Math.max(resumen.monto_total, montoNube ?? 0);
  // Con pendientes de sync: incluir cobros locales (no solo nube), para que
  // "Recaudado hoy" offline y online coincidan antes de subir.
  const montoRecaudado =
    montoCierre ??
    (sinPendientesHoy && montoNube != null ? montoNube : montoLocal);
  const desalineado =
    montoNube != null &&
    (!sinPendientesHoy ||
      Math.abs(resumen.monto_total - montoNube) > 0.02 ||
      resumen.transacciones !== transNube);

  if (sinPendientesHoy && montoNube != null && !desalineado) {
    montoConfirmado = montoNube;
    transConfirmadas = transNube;
  }

  return {
    transacciones: transCierre ?? transCobrosHoy,
    monto_total: montoRecaudado,
    monto_recaudado: montoRecaudado,
    monto_local: sinPendientesHoy && montoNube != null ? montoNube : montoLocal,
    monto_confirmado: montoConfirmado,
    transacciones_confirmadas: transConfirmadas,
    transacciones_cobros_hoy: transCobrosHoy,
    gestiones_no_pago: gestionesNoPago,
    visitas_gestionadas: transCobrosHoy + gestionesNoPago,
    monto_pendiente_dia: pendientes.monto_total,
    transacciones_pendientes_dia: pendientes.transacciones,
    pendientes_sync: pendientesSyncTotal,
    pendientes_sync_hoy: pendientesSyncHoy,
    pendientes_sync_gestiones: pendientesGestionesSyncHoy,
    pendientes_sync_gestiones_hoy: pendientesGestionesSyncHoy,
    pendientes_sync_cierre: 0,
    pendientes_sync_total: pendientesSyncTotal,
    ya_cerrado: !!cierreDia,
    cierre: cierreDia || null,
    fecha: dia,
    desalineado,
    paridad_nube: online && !desalineado && montoNube != null,
  };
};

export const obtenerResumenCajaHoy = async (cobradorId, opts) =>
  obtenerResumenCajaPorFecha(cobradorId, hoyISO(), opts);

export const obtenerResumenCajaHoyRapido = async (cobradorId) =>
  obtenerResumenCajaRapidoLocal(cobradorId, hoyISO());

const importarCierreRemotoLocal = async (db, cobradorId, c, hoy) => {
  const monto = Number(c.monto_efectivo || 0);
  const trans = Number(c.transacciones || 0);
  const cierreId = String(c.id);

  const existente = await db.getFirstAsync(`SELECT id, deleted_at FROM Cierre_Caja WHERE id = ?`, [cierreId]);

  if (existente) {
    await db.runAsync(
      `UPDATE Cierre_Caja SET cobrador_id = ?, fecha_cierre = ?, monto_efectivo = ?, transacciones = ?,
         is_synced = 1, deleted_at = NULL, updated_at = datetime('now')
       WHERE id = ?`,
      [cobradorId, hoy, monto, trans, cierreId]
    );
  } else {
    await db.runAsync(
      `INSERT INTO Cierre_Caja (id, cobrador_id, fecha_cierre, monto_efectivo, transacciones, latitud, longitud, is_synced, deleted_at)
       VALUES (?, ?, ?, ?, ?, 0, 0, 1, NULL)`,
      [cierreId, cobradorId, hoy, monto, trans]
    );
  }

  await db.runAsync(
    `UPDATE Cierre_Caja SET deleted_at = datetime('now')
     WHERE cobrador_id = ? AND date(fecha_cierre) = date(?)
       AND id != ? AND (deleted_at IS NULL OR deleted_at = '')`,
    [cobradorId, hoy, cierreId]
  );
};

export const registrarCierreCaja = async (cobradorId, monto, transacciones, lat, lng, opts = {}) => {
  const db = await getDb();
  const fecha = opts.fecha || hoyISO();
  const existente = await obtenerCierreCajaDelDia(cobradorId, fecha);
  if (existente) {
    return {
      success: false,
      yaCerrado: true,
      message: `Ya registro el cierre de caja del ${fecha}.`,
      cierre: existente,
    };
  }

  const arqueo = await obtenerResumenCajaPorFecha(cobradorId, fecha);
  if (arqueo.ya_cerrado) {
    return {
      success: false,
      yaCerrado: true,
      message: `Ya registro el cierre de caja del ${fecha}.`,
      cierre: arqueo.cierre,
    };
  }

  if (arqueo.desalineado) {
    const hayPend = (arqueo.pendientes_sync_total || 0) > 0 || (arqueo.pendientes_sync_hoy || 0) > 0;
    return {
      success: false,
      message: hayPend
        ? 'Hay cobros por sincronizar. Sincronice antes de cerrar caja.'
        : `Nube C$ ${Number(arqueo.monto_confirmado || 0).toFixed(2)} y celular C$ ${Number(arqueo.monto_local || 0).toFixed(2)} no coinciden. Actualice y sincronice.`,
    };
  }

  const montoFinal = arqueo.monto_total ?? monto;
  const transFinal = arqueo.transacciones ?? transacciones;
  const id = generarId();
  const latitud = lat != null ? Number(lat) : 0;
  const longitud = lng != null ? Number(lng) : 0;

  const { verificarConexionServidor, registrarCierreCajaNube, obtenerCierreHoyNube } = await import(
    '../services/api'
  );
  const online = await verificarConexionServidor();
  if (online.online) {
    const previo = await obtenerCierreHoyNube(cobradorId, fecha);
    if (previo?.cierre) {
      await importarCierreRemotoLocal(db, cobradorId, previo.cierre, fecha);
      return {
        success: false,
        yaCerrado: true,
        message: previo.message || `Ya registro el cierre del ${fecha} en el servidor.`,
        cierre: previo.cierre,
      };
    }

    const remoto = await registrarCierreCajaNube(cobradorId, {
      id,
      fecha,
      monto_efectivo: montoFinal,
      transacciones: transFinal,
      latitud,
      longitud,
    });
    if (remoto.ya_cerrado && remoto.cierre) {
      await importarCierreRemotoLocal(db, cobradorId, remoto.cierre, fecha);
      return {
        success: false,
        yaCerrado: true,
        message: remoto.message || `Ya registro el cierre del ${fecha} en el servidor.`,
        cierre: remoto.cierre,
      };
    }
    if (!remoto.success) {
      return {
        success: false,
        message: remoto.message || 'No se pudo registrar el cierre en el servidor.',
      };
    }

    const cierreId = remoto.cierre?.id || id;
    await db.runAsync(
      `INSERT INTO Cierre_Caja (id, cobrador_id, fecha_cierre, monto_efectivo, transacciones, latitud, longitud, is_synced)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
      [cierreId, cobradorId, fecha, montoFinal, transFinal, latitud, longitud]
    );
    return {
      success: true,
      id: cierreId,
      monto: montoFinal,
      transacciones: transFinal,
      sincronizado: true,
    };
  }

  await db.runAsync(
    `INSERT INTO Cierre_Caja (id, cobrador_id, fecha_cierre, monto_efectivo, transacciones, latitud, longitud, is_synced)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0)`,
    [id, cobradorId, fecha, montoFinal, transFinal, latitud, longitud]
  );
  return { success: true, id, monto: montoFinal, transacciones: transFinal, sincronizado: false };
};

/** Consulta servidor + SQLite y devuelve estado autoritativo del cierre de hoy. */
export const obtenerEstadoCierreHoy = async (cobradorId) => {
  await alinearCierreLocalConNube(cobradorId);
  let resumen = await obtenerResumenCajaHoy(cobradorId);

  if (resumen.ya_cerrado) return resumen;

  const { verificarConexionServidor, obtenerCierreHoyNube } = await import('../services/api');
  const online = await verificarConexionServidor();
  if (!online.online) return resumen;

  const remoto = await obtenerCierreHoyNube(cobradorId);
  if (!remoto?.success || !remoto.cierre) return resumen;

  try {
    const db = await getDb();
    await importarCierreRemotoLocal(db, cobradorId, remoto.cierre, hoyISO());
    resumen = await obtenerResumenCajaHoy(cobradorId);
  } catch (e) {
    console.warn('[cierre repair]', e?.message || e);
  }

  return resumen;
};

export const alinearCierreLocalConNube = async (cobradorId) => {
  const { verificarConexionServidor, obtenerCierreHoyNube } = await import('../services/api');
  const online = await verificarConexionServidor();
  if (!online.online) return;

  const remoto = await obtenerCierreHoyNube(cobradorId);
  if (!remoto?.success) return;

  const db = await getDb();
  const hoy = hoyISO();

  if (remoto.cierre) {
    try {
      await importarCierreRemotoLocal(db, cobradorId, remoto.cierre, hoy);
    } catch (e) {
      console.warn('[cierre import]', e?.message || e);
    }
    return;
  }

  // Nube confirma que no hay cierre: solo quitar copia local ya sincronizada (admin reabrio).
  const local = await obtenerCierreCajaDelDia(cobradorId, hoy);
  if (!local || Number(local.is_synced) !== 1) return;

  await db.runAsync(`UPDATE Cierre_Caja SET deleted_at = datetime('now') WHERE id = ?`, [local.id]);
};

export const contarPendientesSync = async () => {
  const db = await getDb();
  const pagos = await db.getFirstAsync('SELECT COUNT(*) AS n FROM Pagos WHERE is_synced = 0');
  const gestiones = await db.getFirstAsync('SELECT COUNT(*) AS n FROM Gestiones_No_Pago WHERE is_synced = 0');
  return (pagos?.n || 0) + (gestiones?.n || 0);
};

export const obtenerKpisDashboard = async () => {
  const db = await getDb();
  const colocacion = await db.getFirstAsync(
    `SELECT COALESCE(SUM(monto_desembolsado), 0) AS monto, COUNT(*) AS cant
     FROM Prestamos WHERE estado IN ('Activo', 'Pagado')`
  );
  const recuperacion = await db.getFirstAsync(
    'SELECT COALESCE(SUM(monto_pagado), 0) AS monto FROM Pagos'
  );
  const cartera = await db.getFirstAsync(
    `SELECT COALESCE(SUM(saldo_pendiente), 0) AS monto, COUNT(*) AS cant
     FROM Prestamos WHERE estado = 'Activo'`
  );
  const riesgo = await db.getFirstAsync(
    `SELECT COUNT(*) AS cant FROM Prestamos p
     WHERE p.estado = 'Activo'
       AND COALESCE(p.saldo_pendiente, 0) > 0.01
       AND date(p.fecha_desembolso, '+' || (CAST(COALESCE(p.plazo_semanas, 0) AS INTEGER) * 7) || ' days') < date('now')`
  );
  return {
    colocacion: colocacion?.monto || 0,
    prestamos: colocacion?.cant || 0,
    recuperacion: recuperacion?.monto || 0,
    cartera: cartera?.monto || 0,
    activos: cartera?.cant || 0,
    enRiesgo: riesgo?.cant || 0,
  };
};

import { asegurarRolesLocales, ROL_IDS_LOCAL } from './rolesLocal';

export { asegurarRolesLocales } from './rolesLocal';

/**
 * Garantiza que cobrador_id exista en Usuarios antes de INSERT en Clientes (FK).
 * Devuelve el id válido o null si no se pudo resolver.
 */
/** Asegura ruta local del operador y vincula cliente (evita FK al sincronizar). */
export const vincularClienteARutaLocal = async (cobradorId, clienteId, nombreOperador = null) => {
  if (!cobradorId || !clienteId) return null;
  const db = await getDb();
  const rutaId = `RUTA-${cobradorId}`;
  await db.runAsync(
    `INSERT INTO Rutas (id, nombre, descripcion, cobrador_id, activa, is_synced)
     VALUES (?, ?, ?, ?, 1, 0)
     ON CONFLICT(id) DO UPDATE SET activa = 1`,
    [
      rutaId,
      `Ruta ${nombreOperador || cobradorId}`,
      'Ruta local',
      cobradorId,
    ]
  );
  const maxRow = await db.getFirstAsync(
    `SELECT COALESCE(MAX(orden_visita), 0) AS m FROM Ruta_Clientes WHERE ruta_id = ?`,
    [rutaId]
  );
  const orden = (maxRow?.m || 0) + 1;
  await db.runAsync(`DELETE FROM Ruta_Clientes WHERE cliente_id = ? AND ruta_id != ?`, [clienteId, rutaId]);
  await db.runAsync(
    `INSERT INTO Ruta_Clientes (ruta_id, cliente_id, orden_visita)
     VALUES (?, ?, ?)
     ON CONFLICT(ruta_id, cliente_id) DO UPDATE SET orden_visita = excluded.orden_visita`,
    [rutaId, clienteId, orden]
  );
  return rutaId;
};

/** Clientes con cobrador asignado pero sin parada en su ruta local. */
export const repararClientesSinRutaLocal = async (cobradorId) => {
  if (!cobradorId) return 0;
  const db = await getDb();
  const huerfanos = await db.getAllAsync(
    `SELECT c.id FROM Clientes c
     WHERE c.cobrador_id = ? AND (c.deleted_at IS NULL OR c.deleted_at = '')
       AND NOT EXISTS (
         SELECT 1 FROM Ruta_Clientes rc
         INNER JOIN Rutas r ON r.id = rc.ruta_id AND r.cobrador_id = ? AND r.activa = 1
         WHERE rc.cliente_id = c.id
       )`,
    [cobradorId, cobradorId]
  );
  for (const row of huerfanos || []) {
    await vincularClienteARutaLocal(cobradorId, row.id);
  }
  return huerfanos?.length || 0;
};

/**
 * Tras descargar ruta: quita del teléfono clientes que ya no están de este cobrador en la nube.
 * Evita que un reasignado siga en la ruta del cobrador viejo.
 */
export const purgarClientesFueraDeCarteraLocal = async (cobradorId, idsCarteraNube = []) => {
  if (!cobradorId) return { rutas: 0, liberados: 0 };
  const db = await getDb();
  const keep = new Set((idsCarteraNube || []).filter(Boolean).map(String));

  const enRuta = await db.getAllAsync(
    `SELECT rc.ruta_id, rc.cliente_id
     FROM Ruta_Clientes rc
     INNER JOIN Rutas r ON r.id = rc.ruta_id AND r.cobrador_id = ? AND r.activa = 1`,
    [cobradorId]
  );
  let rutas = 0;
  for (const row of enRuta || []) {
    if (keep.has(String(row.cliente_id))) continue;
    await db.runAsync(`DELETE FROM Ruta_Clientes WHERE ruta_id = ? AND cliente_id = ?`, [
      row.ruta_id,
      row.cliente_id,
    ]);
    rutas += 1;
  }

  const asignados = await db.getAllAsync(
    `SELECT id FROM Clientes
     WHERE cobrador_id = ? AND (deleted_at IS NULL OR deleted_at = '')`,
    [cobradorId]
  );
  let liberados = 0;
  for (const row of asignados || []) {
    if (keep.has(String(row.id))) continue;
    await db.runAsync(
      `UPDATE Clientes SET cobrador_id = NULL, updated_at = datetime('now'), is_synced = 1 WHERE id = ?`,
      [row.id]
    );
    liberados += 1;
  }

  return { rutas, liberados };
};

/** Email único por id (evita colisión USER-ADMIN-1 / USER-ADMIN-2 con slice). */
export const emailSyncLocal = (usuarioId) => `${String(usuarioId).replace(/[^a-zA-Z0-9_-]/g, '_')}@sync.local`;

/** Corrige emails duplicados o stubs viejos sin romper FK (nunca cambia id). */
export const repararUsuariosLocales = async () => {
  const db = await getDb();
  await asegurarRolesLocales();
  const todos = await db.getAllAsync('SELECT id, email FROM Usuarios');
  const porEmail = new Map();
  for (const u of todos) {
    const key = (u.email || '').toLowerCase().trim();
    if (!porEmail.has(key)) porEmail.set(key, []);
    porEmail.get(key).push(u.id);
  }
  for (const [email, ids] of porEmail.entries()) {
    if (ids.length <= 1) continue;
    for (const uid of ids) {
      const nuevo = emailSyncLocal(uid);
      if (nuevo === email) continue;
      const libre = !(await db.getFirstAsync('SELECT id FROM Usuarios WHERE email = ? AND id <> ?', [
        nuevo,
        uid,
      ]));
      if (libre) {
        await db.runAsync('UPDATE Usuarios SET email = ? WHERE id = ?', [nuevo, uid]);
      }
    }
  }
  const stubs = await db.getAllAsync(`SELECT id, email FROM Usuarios WHERE email LIKE '%@sync.local'`);
  for (const u of stubs) {
    const wanted = emailSyncLocal(u.id);
    if (u.email === wanted) continue;
    const clash = await db.getFirstAsync('SELECT id FROM Usuarios WHERE email = ? AND id <> ?', [
      wanted,
      u.id,
    ]);
    if (!clash) {
      await db.runAsync('UPDATE Usuarios SET email = ? WHERE id = ?', [wanted, u.id]);
    }
  }
};

export const asegurarUsuarioLocalFk = async (cobradorId, sesion = null) => {
  if (!cobradorId) return null;
  await asegurarRolesLocales();
  const db = await getDb();
  const existe = await db.getFirstAsync('SELECT id FROM Usuarios WHERE id = ?', [cobradorId]);
  if (existe?.id) return cobradorId;

  const esSesion = sesion?.id === cobradorId;
  const rol = esSesion ? sesion.rol || 'COBRADOR' : 'COBRADOR';
  const nombre = esSesion
    ? sesion.nombre || sesion.nombre_completo || 'Operador'
    : `Operador ${String(cobradorId).slice(0, 8)}`;
  const email = esSesion ? sesion.email || emailSyncLocal(cobradorId) : emailSyncLocal(cobradorId);

  await guardarUsuarioLocal(cobradorId, rol, nombre, email, esSesion ? sesion.password || null : null);
  return cobradorId;
};

/** Actualiza nombres de cobradores/contadores en SQLite desde la nube (evita stubs genéricos). */
export const actualizarNombresOperadoresDesdeNube = async (operadores = []) => {
  if (!operadores?.length) return;
  await initDB();
  for (const op of operadores) {
    if (!op?.id || !op?.nombre_completo) continue;
    const rol = op.rol || 'COBRADOR';
    const email = op.email || emailSyncLocal(op.id);
    await guardarUsuarioLocal(op.id, rol, op.nombre_completo, email, null);
  }
};

export const guardarUsuarioLocal = async (id, rolNombre, nombreCompleto, email, password = null) => {
  const db = await getDb();
  await asegurarRolesLocales();
  const rolId = ROL_IDS_LOCAL[rolNombre] || ROL_IDS_LOCAL.COBRADOR;
  const emailNorm = String(email || emailSyncLocal(id)).toLowerCase().trim();

  await db.runAsync(
    `INSERT INTO Roles (id, nombre) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET nombre=excluded.nombre`,
    [rolId, rolNombre]
  );

  const porId = await db.getFirstAsync('SELECT id FROM Usuarios WHERE id = ?', [id]);
  if (porId?.id) {
    const emailOcupado = await db.getFirstAsync(
      'SELECT id FROM Usuarios WHERE email = ? AND id <> ?',
      [emailNorm, id]
    );
    if (emailOcupado?.id) {
      await db.runAsync('UPDATE Usuarios SET email = ? WHERE id = ?', [
        emailSyncLocal(emailOcupado.id),
        emailOcupado.id,
      ]);
    }
    await db.runAsync(
      `UPDATE Usuarios SET rol_id = ?, nombre_completo = ?, email = ?,
       password_hash = COALESCE(?, password_hash), activo = 1 WHERE id = ?`,
      [rolId, nombreCompleto, emailNorm, password, id]
    );
    return;
  }

  const porEmail = await db.getFirstAsync('SELECT id FROM Usuarios WHERE email = ?', [emailNorm]);
  if (porEmail?.id && porEmail.id !== id) {
    await db.runAsync('UPDATE Usuarios SET email = ? WHERE id = ?', [
      emailSyncLocal(porEmail.id),
      porEmail.id,
    ]);
  }

  await db.runAsync(
    `INSERT INTO Usuarios (id, rol_id, nombre_completo, email, password_hash, activo)
     VALUES (?, ?, ?, ?, ?, 1)`,
    [id, rolId, nombreCompleto, emailNorm, password]
  );
};

export const marcarUsuarioInactivoLocal = async (email) => {
  try {
    const db = await getDb();
    await db.runAsync(`UPDATE Usuarios SET activo = 0 WHERE LOWER(TRIM(email)) = ?`, [
      email.toLowerCase().trim(),
    ]);
  } catch {
    /* ignorar */
  }
};

export const validarLoginOfflineLocal = async (email, password) => {
  try {
    const db = await getDb();
    const emailNorm = email.toLowerCase().trim();
    const usuarioLocal = await db.getFirstAsync(
      `SELECT u.id, u.nombre_completo, u.email, u.password_hash, u.activo, r.nombre AS rol
       FROM Usuarios u INNER JOIN Roles r ON u.rol_id = r.id
       WHERE u.email = ?`,
      [emailNorm]
    );
    if (!usuarioLocal) {
      return { success: false, message: 'Usuario no registrado localmente. Inicie sesion con internet al menos una vez.' };
    }
    if (Number(usuarioLocal.activo) === 0) {
      return {
        success: false,
        code: 'cuenta_inactiva',
        message:
          'Su cuenta fue desactivada. Ya no tiene acceso a la aplicación. Puede desinstalar la app de su teléfono.',
      };
    }
    const pass = String(password).trim();
    const hash = usuarioLocal.password_hash;
    if (hash && hash === pass) {
      return {
        success: true,
        offline: true,
        usuario: { id: usuarioLocal.id, nombre: usuarioLocal.nombre_completo, email: usuarioLocal.email, rol: usuarioLocal.rol },
      };
    }
    return { success: false, message: 'Contrasena incorrecta.' };
  } catch (error) {
    return { success: false, message: error.message };
  }
};

export const listarClientes = async (cobradorId = null) => {
  const db = await getDb();
  if (cobradorId) {
    return db.getAllAsync(
      `SELECT * FROM Clientes WHERE cobrador_id = ? ORDER BY nombre_completo`,
      [cobradorId]
    );
  }
  return db.getAllAsync('SELECT * FROM Clientes ORDER BY nombre_completo');
};

export const listarClientesCobrador = async (cobradorId, { todos = false } = {}) => {
  const db = await getDb();
  if (todos) {
    const rows = await db.getAllAsync(
      `SELECT c.*, u.nombre_completo AS cobrador_asignado
       FROM Clientes c
       LEFT JOIN Usuarios u ON c.cobrador_id = u.id
       ORDER BY c.nombre_completo ASC`
    );
    return rows.map((c) => ({ ...c, cedula: normalizarCedula(c.cedula) || c.cedula }));
  }
  const rows = await db.getAllAsync(
    `SELECT * FROM Clientes WHERE cobrador_id = ? ORDER BY nombre_completo`,
    [cobradorId]
  );
  return rows.map((c) => ({ ...c, cedula: normalizarCedula(c.cedula) || c.cedula }));
};

export const guardarCliente = async (data) => {
  const tipoDoc = data.documento_tipo === 'extranjero' ? 'extranjero' : 'nacional';
  const valCed = validarCedula(data.cedula, { tipo: tipoDoc, requerido: false });
  if (!valCed.ok) throw new Error(valCed.error);
  await initDB();
  const db = await getDb();

  let cobradorId = data.cobrador_id || null;
  if (cobradorId) {
    cobradorId = await asegurarUsuarioLocalFk(cobradorId, data._sesion || null);
    if (data.cobrador_id && !cobradorId) {
      throw new Error(
        'Sesión del cobrador no está en el teléfono. Cierre sesión e inicie de nuevo con internet.'
      );
    }
  }

  const id = data.id || (await reservarIdClienteLocal());
  const cedula = valCed.cedula || codigoSinDocumento(id);
  data = { ...data, cedula, documento_tipo: tipoDoc };
  const nc = nombreCompleto(data);
  const latitud = data.latitud != null ? Number(data.latitud) : null;
  const longitud = data.longitud != null ? Number(data.longitud) : null;
  await db.runAsync(
    `INSERT INTO Clientes (
      id, primer_nombre, segundo_nombre, primer_apellido, segundo_apellido,
      nombre_completo, cedula, documento_tipo, telefono, direccion, actividad_economica,
      clasificacion_credito, latitud, longitud, cobrador_id, is_synced, cloud_coords_synced, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, datetime('now'))
     ON CONFLICT(id) DO UPDATE SET
       primer_nombre = excluded.primer_nombre,
       segundo_nombre = excluded.segundo_nombre,
       primer_apellido = excluded.primer_apellido,
       segundo_apellido = excluded.segundo_apellido,
       nombre_completo = excluded.nombre_completo,
       cedula = excluded.cedula,
       documento_tipo = excluded.documento_tipo,
       telefono = excluded.telefono,
       direccion = excluded.direccion,
       actividad_economica = excluded.actividad_economica,
       clasificacion_credito = COALESCE(excluded.clasificacion_credito, clasificacion_credito),
       latitud = COALESCE(excluded.latitud, latitud),
       longitud = COALESCE(excluded.longitud, longitud),
       cobrador_id = COALESCE(excluded.cobrador_id, cobrador_id),
       is_synced = 0,
       cloud_coords_synced = 0`,
    [
      id,
      data.primer_nombre || null,
      data.segundo_nombre || null,
      data.primer_apellido || null,
      data.segundo_apellido || null,
      nc,
      cedula,
      tipoDoc,
      data.telefono || null,
      data.direccion || null,
      data.actividad_economica || null,
      ['A', 'B', 'C'].includes(String(data.clasificacion_credito || '').toUpperCase())
        ? String(data.clasificacion_credito).toUpperCase()
        : 'C',
      latitud,
      longitud,
      cobradorId,
    ]
  );
  if (cobradorId) {
    await vincularClienteARutaLocal(
      cobradorId,
      id,
      data._sesion?.nombre || data._sesion?.nombre_completo || null
    );
  }
  return { success: true, id, latitud, longitud, cobrador_id: cobradorId };
};

export const actualizarCoordsCliente = async (clienteId, latitud, longitud, opts = {}) => {
  const db = await getDb();
  const tipo = opts.tipo === 'cobro' ? 'cobro' : 'domicilio';
  const lat = Number(latitud);
  const lng = Number(longitud);
  if (tipo === 'cobro') {
    await db.runAsync(
      `UPDATE Clientes SET latitud_cobro = ?, longitud_cobro = ?, is_synced = 0, cloud_coords_synced = 0, updated_at = datetime('now')
       WHERE id = ?`,
      [lat, lng, clienteId]
    );
  } else {
    await db.runAsync(
      `UPDATE Clientes SET latitud = ?, longitud = ?, is_synced = 0, cloud_coords_synced = 0, updated_at = datetime('now')
       WHERE id = ?`,
      [lat, lng, clienteId]
    );
  }
  return { success: true, tipo };
};

export const guardarGarantia = async (clienteId, data) => {
  const db = await getDb();
  const id = generarId();
  await db.runAsync(
    `INSERT INTO Garantias (id, cliente_id, tipo_articulo, marca, numero_serie, valor_estimado, estado, is_synced)
     VALUES (?, ?, ?, ?, ?, ?, 'Comprometida', 0)`,
    [id, clienteId, data.tipo_articulo, data.marca || null, data.numero_serie || null, data.valor_estimado]
  );
  return { success: true, id };
};

export const listarGarantiasCliente = async (clienteId) => {
  const db = await getDb();
  return db.getAllAsync(
    `SELECT * FROM Garantias WHERE cliente_id = ? AND deleted_at IS NULL ORDER BY tipo_articulo ASC`,
    [clienteId]
  );
};

export const listarGarantiasPrestamo = async (prestamoId) => {
  const db = await getDb();
  return db.getAllAsync(
    `SELECT g.* FROM Garantias g
     INNER JOIN Prestamo_Garantias pg ON g.id = pg.garantia_id
     WHERE pg.prestamo_id = ? AND g.deleted_at IS NULL
     ORDER BY g.tipo_articulo ASC`,
    [prestamoId]
  );
};

export const obtenerGarantiasPrestamoAnterior = async (clienteId, prestamoAnteriorId = null) => {
  if (prestamoAnteriorId) return listarGarantiasPrestamo(prestamoAnteriorId);
  const db = await getDb();
  const ultimo = await db.getFirstAsync(
    `SELECT id FROM Prestamos WHERE cliente_id = ? ORDER BY fecha_desembolso DESC LIMIT 1`,
    [clienteId]
  );
  if (!ultimo?.id) return [];
  return listarGarantiasPrestamo(ultimo.id);
};

export const listarRutas = async () => {
  const db = await getDb();
  return db.getAllAsync(
    `SELECT r.*, u.nombre_completo AS cobrador_nombre,
            (SELECT COUNT(*) FROM Ruta_Clientes rc WHERE rc.ruta_id = r.id) AS total_clientes
     FROM Rutas r LEFT JOIN Usuarios u ON r.cobrador_id = u.id WHERE r.activa = 1`
  );
};

export const listarCobradores = async () => {
  const db = await getDb();
  return db.getAllAsync(
    `SELECT u.id, u.nombre_completo, u.email FROM Usuarios u
     JOIN Roles r ON u.rol_id = r.id WHERE r.nombre = 'COBRADOR' AND u.activo = 1`
  );
};

export const asignarCobradorRuta = async (rutaId, cobradorId) => {
  const db = await getDb();
  await db.runAsync(
    `UPDATE Rutas SET cobrador_id = ?, updated_at = datetime('now'), is_synced = 0 WHERE id = ?`,
    [cobradorId, rutaId]
  );
  return { success: true };
};

export const listarOtrosCobradores = async (excluirCobradorId) => {
  const db = await getDb();
  return db.getAllAsync(
    `SELECT u.id, u.nombre_completo AS nombre FROM Usuarios u
     JOIN Roles r ON u.rol_id = r.id
     WHERE r.nombre = 'COBRADOR' AND u.activo = 1 AND u.id != ?
     ORDER BY u.nombre_completo`,
    [excluirCobradorId]
  );
};

/** Opciones para elegir quien entrega efectivo: yo, otro cobrador o admin. */
export const listarOpcionesEntregaDesembolso = async (cobradorActualId) => {
  const db = await getDb();
  const yo = cobradorActualId
    ? await db.getFirstAsync(
        `SELECT id, nombre_completo AS nombre FROM Usuarios WHERE id = ? AND activo = 1`,
        [cobradorActualId]
      )
    : null;
  const cobradores = cobradorActualId
    ? await db.getAllAsync(
        `SELECT u.id, u.nombre_completo AS nombre FROM Usuarios u
         JOIN Roles r ON u.rol_id = r.id
         WHERE r.nombre = 'COBRADOR' AND u.activo = 1 AND u.id != ?
         ORDER BY u.nombre_completo`,
        [cobradorActualId]
      )
    : await db.getAllAsync(
        `SELECT u.id, u.nombre_completo AS nombre FROM Usuarios u
         JOIN Roles r ON u.rol_id = r.id
         WHERE r.nombre = 'COBRADOR' AND u.activo = 1
         ORDER BY u.nombre_completo`
      );
  const admins = await db.getAllAsync(
    `SELECT u.id, u.nombre_completo AS nombre FROM Usuarios u
     JOIN Roles r ON u.rol_id = r.id
     WHERE r.nombre = 'ADMIN' AND u.activo = 1
     ORDER BY u.nombre_completo`
  );
  const opciones = [];
  if (yo?.id) {
    opciones.push({
      id: yo.id,
      nombre: `Yo (${yo.nombre})`,
      nombreCorto: yo.nombre,
      grupo: 'yo',
    });
  }
  for (const c of cobradores) {
    opciones.push({ id: c.id, nombre: `Cobrador: ${c.nombre}`, grupo: 'cobrador' });
  }
  for (const a of admins) {
    opciones.push({ id: a.id, nombre: `Admin: ${a.nombre}`, grupo: 'admin' });
  }
  return opciones;
};

/** Todos los créditos del cliente (activos y cerrados), más reciente primero. */
export const listarHistorialPrestamosCliente = async (clienteId) => {
  const db = await getDb();
  return db.getAllAsync(
    `SELECT p.id, p.estado, p.monto_desembolsado, p.saldo_pendiente, p.monto_total_pagar,
            p.fecha_desembolso, p.plazo_semanas, p.renovacion_previa_id, p.numero_recibo_fisico,
            ur.nombre_completo AS registrado_por, ue.nombre_completo AS entregado_por
     FROM Prestamos p
     LEFT JOIN Usuarios ur ON p.cobrador_registro_id = ur.id
     LEFT JOIN Usuarios ue ON p.cobrador_entrega_id = ue.id
     WHERE p.cliente_id = ?
     ORDER BY p.fecha_desembolso DESC, p.id DESC`,
    [clienteId]
  );
};

export const actualizarNumeroReciboFisico = async (prestamoId, numero) => {
  const db = await getDb();
  const n = String(numero || '').trim() || null;
  await db.runAsync(
    `UPDATE Prestamos SET numero_recibo_fisico = ?, is_synced = 0, updated_at = datetime('now') WHERE id = ?`,
    [n, prestamoId]
  );
  return { success: true, numero: n };
};

/** Desembolsos donde este cobrador debe llevar recibo físico firmado + efectivo. */
export const obtenerEntregasPendientes = async (cobradorEntregaId) => {
  const db = await getDb();
  return db.getAllAsync(
    `SELECT p.id AS prestamo_id, p.monto_desembolsado, p.plazo_semanas, p.monto_total_pagar,
            p.cuota_semanal_base, p.tasa_interes_aplicada, p.dias_de_cobro, p.fecha_desembolso,
            p.renovacion_previa_id, p.numero_recibo_fisico,
            c.id AS cliente_id, c.nombre_completo, c.cedula, c.telefono,
            ur.nombre_completo AS cobrador_registro_nombre,
            r.id AS renovacion_id, r.saldo_pendiente_anterior, r.nuevo_desembolso, r.base_nominal,
            r.efectivo_entregar
     FROM Prestamos p
     JOIN Clientes c ON p.cliente_id = c.id
     LEFT JOIN Usuarios ur ON p.cobrador_registro_id = ur.id
     LEFT JOIN Renovaciones_Log r ON r.prestamo_nuevo_id = p.id
     WHERE p.cobrador_entrega_id = ? AND p.estado = 'Activo'
       AND (p.numero_recibo_fisico IS NULL OR TRIM(p.numero_recibo_fisico) = '')
     ORDER BY p.updated_at DESC`,
    [cobradorEntregaId]
  );
};

export const contarEntregasPendientes = async (cobradorEntregaId) => {
  const rows = await obtenerEntregasPendientes(cobradorEntregaId);
  return rows.length;
};

export const obtenerDetalleRenovacionEntrega = async (renovacionId) => {
  const db = await getDb();
  return db.getFirstAsync(
    `SELECT r.*, p.numero_recibo_fisico, p.dias_de_cobro, p.fecha_desembolso, p.plazo_semanas AS plazo_prestamo,
            c.nombre_completo, c.cedula,
            u.nombre_completo AS cobrador_opero_nombre
     FROM Renovaciones_Log r
     JOIN Prestamos p ON r.prestamo_nuevo_id = p.id
     JOIN Clientes c ON p.cliente_id = c.id
     LEFT JOIN Usuarios u ON r.cobrador_opero_id = u.id
     WHERE r.id = ?`,
    [renovacionId]
  );
};
