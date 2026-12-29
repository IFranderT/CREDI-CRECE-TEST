// src/database/queries_extended.js
// Funciones extendidas para operaciones avanzadas en SQLite local

import { generarId } from '../utils/id';
import { getDb, enqueueDb, withDbTransaction, mensajeErrorSqlite } from './db';
import { aplicarGarantiasPrestamo, guardarFiadorLocalTx, aplicarProrrogaCongeladaTx } from './queries';
import { ahoraSqlNicaragua } from '../utils/zonaHoraria';

/**
 * Crea un nuevo préstamo con agenda de cobro y vinculación de garantías
 */
export const crearPrestamoConAgenda = async (
    prestamoData,
    garantiasIds = [],
    agendaCuotas = []
) => {
    try {
        const db = await getDb();
        await db.execAsync('PRAGMA foreign_keys = ON;');

        // 1. Insertar el préstamo
        const prestamoId = prestamoData.id || generarId();
        await db.runAsync(
            `INSERT INTO Prestamos (
                id, cliente_id, fiador_id, monto_desembolsado, plazo_semanas,
                tasa_interes_aplicada, cuota_semanal_base, monto_total_pagar,
                saldo_pendiente, dias_de_cobro, fecha_desembolso, is_synced
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                prestamoId,
                prestamoData.cliente_id,
                prestamoData.fiador_id || null,
                prestamoData.monto_desembolsado,
                prestamoData.plazo_semanas,
                prestamoData.tasa_interes_aplicada,
                prestamoData.cuota_semanal_base,
                prestamoData.monto_total_pagar,
                prestamoData.saldo_pendiente,
                JSON.stringify(prestamoData.dias_de_cobro || ['LUNES']),
                prestamoData.fecha_desembolso,
                0
            ]
        );

        // 2. Vincular garantías
        for (const garantiaId of garantiasIds) {
            await db.runAsync(
                `INSERT INTO Prestamo_Garantias (prestamo_id, garantia_id, is_synced)
                 VALUES (?, ?, ?)`,
                [prestamoId, garantiaId, 0]
            );
        }

        // Préstamo sin filas de calendario; la ruta usa días de cobro.

        console.log(`✔ Préstamo ${prestamoId} creado.`);
        return { success: true, prestamoId };
    } catch (error) {
        console.error("❌ Error al crear préstamo con agenda:", error.message);
        return { success: false, error };
    }
};

/** Registra una prórroga congelada modificando la agenda existente */
export const aplicarProrrogaCongelada = async (
    prestamoId,
    semanasExtra,
    nuevaCuotaSemanal,
    comentario = ''
) => {
    try {
        const db = await getDb();
        await db.execAsync('PRAGMA foreign_keys = ON;');
        const result = await aplicarProrrogaCongeladaTx(
          db,
          prestamoId,
          semanasExtra,
          comentario,
          nuevaCuotaSemanal
        );
        if (!result.skipped) {
          console.log(`✔ Prórroga registrada: ${semanasExtra} semanas añadidas.`);
        }
        return result;
    } catch (error) {
        console.error("❌ Error al aplicar prórroga:", error.message);
        return { success: false, error };
    }
};

/**
 * Renovación: recibo = monto solicitado; interés sobre ese monto;
 * efectivo = monto − saldo anterior; el saldo se registra como cobro del cobrador.
 */
export const registrarRenovacionConRefinanciamiento = async (
    prestamoAnteriorId,
    nuevoPrestamoData,
    resumenRenovacion,
    metaEntrega = {}
) => enqueueDb(async () => {
    try {
        const db = await getDb();
        await db.execAsync('PRAGMA foreign_keys = ON;');
        const fechaActual = ahoraSqlNicaragua();
        const nuevoPrestamoId = nuevoPrestamoData.id || generarId();
        let renovacionId;
        let pagoSaldoId = null;
        const syncedFlag = metaEntrega.marcarSynced ? 1 : 0;

        await withDbTransaction(async (db) => {
        const ant = await db.getFirstAsync(
          `SELECT p.id, p.saldo_pendiente, p.cliente_id, c.cobrador_id
           FROM Prestamos p
           LEFT JOIN Clientes c ON c.id = p.cliente_id
           WHERE p.id = ? AND (p.deleted_at IS NULL OR p.deleted_at = '')`,
          [prestamoAnteriorId]
        );
        if (!ant) throw new Error('No se encontró el préstamo anterior para renovar.');

        const saldoAnt = Number(
          resumenRenovacion.saldoPendienteAnterior ?? resumenRenovacion.pagoSaldoAnterior ?? ant.saldo_pendiente
        ) || 0;
        const montoRecibo = Number(
          resumenRenovacion.nuevaBaseNominal ??
            resumenRenovacion.montoRecibo ??
            nuevoPrestamoData.monto_desembolsado
        );
        const plazoBaseNum = Math.max(
          1,
          parseInt(
            String(
              nuevoPrestamoData.plazo_base_semanas ??
                resumenRenovacion.plazoBaseSemanas ??
                nuevoPrestamoData.plazo_semanas
            ),
            10
          ) || 0
        );
        const prorrogaNum = Math.max(
          0,
          parseInt(
            String(nuevoPrestamoData.semanas_prorroga ?? resumenRenovacion.semanasProrroga ?? 0),
            10
          ) || 0
        );
        const plazoTotal = plazoBaseNum + prorrogaNum;
        const efectivo =
          resumenRenovacion.efectivoAEntregarAlCliente != null
            ? Number(resumenRenovacion.efectivoAEntregarAlCliente)
            : Number((montoRecibo - saldoAnt).toFixed(2));

        // Cobro del saldo pendiente → cumple al cobrador de ruta (o al que opera)
        let cobradorCumplimiento =
          ant.cobrador_id ||
          metaEntrega.cobradorOperoId ||
          metaEntrega.cobradorEntregaId ||
          null;
        if (cobradorCumplimiento) {
          const uOk = await db.getFirstAsync('SELECT id FROM Usuarios WHERE id = ? LIMIT 1', [
            cobradorCumplimiento,
          ]);
          if (!uOk) cobradorCumplimiento = metaEntrega.cobradorOperoId || null;
        }

        if (saldoAnt > 0.009) {
          if (!cobradorCumplimiento) {
            throw new Error('No hay cobrador válido para registrar el cobro del saldo. Vuelva a iniciar sesión.');
          }
          pagoSaldoId = metaEntrega.pagoSaldoId || generarId();
          try {
            await db.runAsync(
              `INSERT INTO Pagos (
                  id, prestamo_id, cobrador_id, monto_pagado, fecha_pago,
                  latitud, longitud, registrado_por_admin, operador_id, tipo_cobro, is_synced
               ) VALUES (?, ?, ?, ?, ?, 0, 0, ?, ?, 'renovacion', ?)`,
              [
                pagoSaldoId,
                prestamoAnteriorId,
                cobradorCumplimiento,
                saldoAnt,
                fechaActual,
                metaEntrega.esAdmin ? 1 : 0,
                metaEntrega.cobradorOperoId || cobradorCumplimiento,
                syncedFlag,
              ]
            );
          } catch (pagoErr) {
            const msg = mensajeErrorSqlite(pagoErr);
            if (/no such column: tipo_cobro/i.test(msg) || /tipo_cobro/i.test(msg)) {
              await db.runAsync(
                `INSERT INTO Pagos (
                    id, prestamo_id, cobrador_id, monto_pagado, fecha_pago,
                    latitud, longitud, registrado_por_admin, operador_id, is_synced
                 ) VALUES (?, ?, ?, ?, ?, 0, 0, ?, ?, ?)`,
                [
                  pagoSaldoId,
                  prestamoAnteriorId,
                  cobradorCumplimiento,
                  saldoAnt,
                  fechaActual,
                  metaEntrega.esAdmin ? 1 : 0,
                  metaEntrega.cobradorOperoId || cobradorCumplimiento,
                  syncedFlag,
                ]
              );
            } else if (/UNIQUE|constraint|PRIMARY/i.test(msg)) {
              // Ya existe (espejo tras nube): ok
            } else {
              throw pagoErr;
            }
          }
        }

        // Crédito anterior cerrado (saldo liquidado con el descuento del desembolso)
        await db.runAsync(
            `UPDATE Prestamos SET estado = ?, saldo_pendiente = 0, is_synced = ?, updated_at = ?
             WHERE id = ?`,
            ['Pagado', syncedFlag, fechaActual, prestamoAnteriorId]
        );

        // 2. Crear el nuevo préstamo (recibo = monto renovación)
        let diasStr;
        if (nuevoPrestamoData.dias_de_cobro) {
          diasStr =
            typeof nuevoPrestamoData.dias_de_cobro === 'string'
              ? nuevoPrestamoData.dias_de_cobro
              : JSON.stringify(nuevoPrestamoData.dias_de_cobro);
        } else {
          const diasRaw =
            (await db.getFirstAsync('SELECT dias_de_cobro FROM Prestamos WHERE id = ?', [prestamoAnteriorId]))
              ?.dias_de_cobro || '["LUNES"]';
          diasStr = typeof diasRaw === 'string' ? diasRaw : JSON.stringify(diasRaw);
        }
        const diasArr = JSON.parse(diasStr || '["LUNES"]');
        const frecuenciaSemana = diasArr.length || 1;
        // Si los días son números de mes (15, 30…), forzar DIAS_MES aunque venga SEMANAL.
        const peri = (() => {
          const nums = (Array.isArray(diasArr) ? diasArr : [])
            .map(Number)
            .filter((n) => Number.isInteger(n) && n >= 1 && n <= 31);
          if (nums.length && nums.length === diasArr.length) return 'DIAS_MES';
          return String(
            nuevoPrestamoData.periodicidad ||
              nuevoPrestamoData.tipo_frecuencia ||
              'SEMANAL'
          )
            .toUpperCase() === 'DIAS_MES'
            ? 'DIAS_MES'
            : 'SEMANAL';
        })();

        const fiadorData = nuevoPrestamoData.fiador || null;
        const fiadorIdResuelto = fiadorData
          ? await guardarFiadorLocalTx(db, nuevoPrestamoData.cliente_id, fiadorData)
          : nuevoPrestamoData.fiador_id || null;
        if (fiadorData && !fiadorIdResuelto) {
          throw new Error('No se pudo guardar el fiador localmente. Verifique cedula y nombre.');
        }

        const reciboFis =
          nuevoPrestamoData.numero_recibo_fisico?.trim() ||
          metaEntrega.numeroReciboFisico?.trim() ||
          null;

        try {
        await db.runAsync(
            `INSERT INTO Prestamos (
                id, cliente_id, fiador_id,
                monto_desembolsado, plazo_semanas,
                tasa_interes_aplicada, cuota_semanal_base, monto_total_pagar,
                saldo_pendiente, renovacion_previa_id, dias_de_cobro, frecuencia_semana,
                periodicidad, fecha_desembolso, numero_recibo_fisico, cobrador_registro_id, cobrador_entrega_id,
                is_synced, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                nuevoPrestamoId,
                nuevoPrestamoData.cliente_id,
                fiadorIdResuelto,
                montoRecibo,
                plazoBaseNum,
                nuevoPrestamoData.tasa_interes_aplicada,
                resumenRenovacion.nuevaCuotaSemanal,
                resumenRenovacion.nuevoMontoTotalAPagar,
                resumenRenovacion.nuevoMontoTotalAPagar,
                prestamoAnteriorId,
                diasStr,
                frecuenciaSemana,
                peri,
                nuevoPrestamoData.fecha_desembolso,
                reciboFis,
                metaEntrega.cobradorOperoId || null,
                metaEntrega.cobradorEntregaId || null,
                syncedFlag,
                fechaActual
            ]
        );
        } catch (insP) {
          const msg = mensajeErrorSqlite(insP);
          if (!/UNIQUE|constraint|PRIMARY/i.test(msg)) throw insP;
        }

        const claseCliente = ['A', 'B', 'C'].includes(
          String(nuevoPrestamoData.clasificacion_credito || '').trim().toUpperCase()
        )
          ? String(nuevoPrestamoData.clasificacion_credito).trim().toUpperCase()
          : 'C';
        await db.runAsync(
          `UPDATE Clientes SET clasificacion_credito = COALESCE(clasificacion_credito, ?)
           WHERE id = ?`,
          [claseCliente, nuevoPrestamoData.cliente_id]
        );

        if (prorrogaNum > 0) {
          await aplicarProrrogaCongeladaTx(
            db,
            nuevoPrestamoId,
            prorrogaNum,
            `Renovación: ${plazoBaseNum}+${prorrogaNum} sem (prórroga sin interés extra)`,
            resumenRenovacion.nuevaCuotaSemanal
          );
        }

        if (nuevoPrestamoData.garantiasReutilizarIds?.length || nuevoPrestamoData.garantiasNuevas?.length) {
          await aplicarGarantiasPrestamo(
            nuevoPrestamoId,
            nuevoPrestamoData.cliente_id,
            {
              garantiasReutilizarIds: nuevoPrestamoData.garantiasReutilizarIds || [],
              garantiasNuevas: nuevoPrestamoData.garantiasNuevas || [],
            },
            db
          );
        }

        // 3. Registrar en Renovaciones_Log
        renovacionId = metaEntrega.renovacionLogId || generarId();
        try {
        await db.runAsync(
            `INSERT INTO Renovaciones_Log (
                id, prestamo_anterior_id, prestamo_nuevo_id,
                saldo_pendiente_anterior, nuevo_desembolso, base_nominal,
                tasa_aplicada, monto_total_a_pagar, cuota_semanal,
                fecha_renovacion, cobrador_opero_id, cobrador_entrega_id,
                plazo_semanas, efectivo_entregar, is_synced, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                renovacionId,
                prestamoAnteriorId,
                nuevoPrestamoId,
                saldoAnt,
                montoRecibo,
                montoRecibo,
                resumenRenovacion.tasaAplicada,
                resumenRenovacion.nuevoMontoTotalAPagar,
                resumenRenovacion.nuevaCuotaSemanal,
                fechaActual,
                metaEntrega.cobradorOperoId || null,
                metaEntrega.cobradorEntregaId || null,
                plazoTotal,
                efectivo,
                syncedFlag,
                fechaActual
            ]
        );
        } catch (logErr) {
          const msg = mensajeErrorSqlite(logErr);
          if (!/UNIQUE|constraint|PRIMARY/i.test(msg)) throw logErr;
        }

        });

        console.log(`✔ Renovación registrada. Pago saldo ${pagoSaldoId || '—'}; nuevo ${nuevoPrestamoId}.`);
        return { success: true, nuevoPrestamoId, renovacionId, pagoSaldoId };
    } catch (error) {
        const message = mensajeErrorSqlite(error);
        console.error("❌ Error al registrar renovación:", message);
        return { success: false, error: { message } };
    }
});

/**
 * Obtiene el estado de un préstamo con detalles de pagos y saldo
 */
export const obtenerEstadoPrestamoDetallado = async (prestamoId) => {
    try {
        const db = await getDb();

        // Obtener préstamo
        const prestamo = await db.getFirstAsync(
            `SELECT p.*, c.nombre_completo FROM Prestamos p
             JOIN Clientes c ON p.cliente_id = c.id
             WHERE p.id = ?`,
            [prestamoId]
        );

        if (!prestamo) {
            return { success: false, error: 'Préstamo no encontrado' };
        }

        // Obtener pagos realizados
        const pagos = await db.getAllAsync(
            `SELECT * FROM Pagos WHERE prestamo_id = ? ORDER BY fecha_pago DESC`,
            [prestamoId]
        );

        const totalPagado = pagos.reduce((sum, p) => sum + p.monto_pagado, 0);

        // Obtener garantías
        const garantias = await db.getAllAsync(
            `SELECT g.* FROM Garantias g
             JOIN Prestamo_Garantias pg ON g.id = pg.garantia_id
             WHERE pg.prestamo_id = ?`,
            [prestamoId]
        );

        const cuotas = await db.getAllAsync(
            `SELECT * FROM Cuotas_Calendario WHERE prestamo_id = ? ORDER BY fecha_programada`,
            [prestamoId]
        );

        return {
            success: true,
            prestamo,
            pagos,
            totalPagado,
            saldoPendiente: prestamo.saldo_pendiente,
            garantias,
            cuotas: cuotas || [],
            porcentajePago: ((totalPagado / prestamo.monto_total_pagar) * 100).toFixed(2)
        };
    } catch (error) {
        console.error("❌ Error al obtener estado del préstamo:", error.message);
        return { success: false, error };
    }
};

/**
 * Obtiene la cartera de clientes activos para un cobrador
 */
export const obtenerCarteraCobradorActiva = async (cobradorId) => {
    try {
        const db = await getDb();

        const cartera = await db.getAllAsync(
            `SELECT 
                c.id, c.nombre_completo, c.telefono,
                COUNT(p.id) as prestamos_activos,
                SUM(p.saldo_pendiente) as saldo_total
             FROM Clientes c
             JOIN Prestamos p ON c.id = p.cliente_id
             WHERE p.estado = 'Activo'
             GROUP BY c.id, c.nombre_completo, c.telefono
             ORDER BY c.nombre_completo`
        );

        return { success: true, cartera };
    } catch (error) {
        console.error("❌ Error al obtener cartera del cobrador:", error.message);
        return { success: false, error };
    }
};
