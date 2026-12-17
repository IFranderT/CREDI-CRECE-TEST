import { generarId } from '../utils/id';
import { getDb, hoyISO, enqueueDb } from './db';

/** Prestamos marcados como visita extra del día (aunque no les toque cobro). */
export async function listarPrestamoIdsAdicionalesDia(cobradorId, fechaISO = hoyISO()) {
  if (!cobradorId) return new Set();
  const db = await getDb();
  const rows = await db.getAllAsync(
    `SELECT prestamo_id FROM Visitas_Adicionales_Dia
     WHERE cobrador_id = ? AND fecha = ?
       AND (deleted_at IS NULL OR deleted_at = '')`,
    [cobradorId, fechaISO]
  );
  return new Set((rows || []).map((r) => r.prestamo_id).filter(Boolean));
}

export async function agregarVisitaAdicionalDia({
  cobradorId,
  prestamoId,
  clienteId = null,
  fechaISO = hoyISO(),
}) {
  if (!cobradorId || !prestamoId) {
    throw new Error('Faltan cobrador o préstamo para agregar al día.');
  }
  const id = generarId();
  const ahora = new Date().toISOString();
  await enqueueDb(async () => {
    const db = await getDb();
    await db.runAsync(
      `INSERT INTO Visitas_Adicionales_Dia (
         id, cobrador_id, prestamo_id, cliente_id, fecha, is_synced, updated_at, deleted_at
       ) VALUES (?, ?, ?, ?, ?, 0, ?, NULL)
       ON CONFLICT(cobrador_id, prestamo_id, fecha) DO UPDATE SET
         deleted_at = NULL,
         cliente_id = COALESCE(excluded.cliente_id, Visitas_Adicionales_Dia.cliente_id),
         is_synced = 0,
         updated_at = excluded.updated_at`,
      [id, cobradorId, prestamoId, clienteId, fechaISO, ahora]
    );
  });
  return { id, cobrador_id: cobradorId, prestamo_id: prestamoId, fecha: fechaISO };
}

export async function obtenerAdicionalesPendientesSync(cobradorId) {
  const db = await getDb();
  return db.getAllAsync(
    `SELECT * FROM Visitas_Adicionales_Dia
     WHERE cobrador_id = ? AND is_synced = 0
       AND (deleted_at IS NULL OR deleted_at = '')`,
    [cobradorId]
  );
}

export async function marcarAdicionalesSync(ids = []) {
  if (!ids.length) return;
  const db = await getDb();
  const ph = ids.map(() => '?').join(',');
  await db.runAsync(
    `UPDATE Visitas_Adicionales_Dia SET is_synced = 1, updated_at = datetime('now')
     WHERE id IN (${ph})`,
    ids
  );
}

/** Upsert desde nube (ya synced). */
export async function aplicarAdicionalesDesdeNube(rows = []) {
  if (!rows.length) return 0;
  const db = await getDb();
  let n = 0;
  for (const r of rows) {
    if (!r?.id || !r.cobrador_id || !r.prestamo_id || !r.fecha) continue;
    await db.runAsync(
      `INSERT INTO Visitas_Adicionales_Dia (
         id, cobrador_id, prestamo_id, cliente_id, fecha, is_synced, updated_at, deleted_at
       ) VALUES (?, ?, ?, ?, ?, 1, datetime('now'), NULL)
       ON CONFLICT(cobrador_id, prestamo_id, fecha) DO UPDATE SET
         id = excluded.id,
         cliente_id = COALESCE(excluded.cliente_id, Visitas_Adicionales_Dia.cliente_id),
         deleted_at = NULL,
         is_synced = 1,
         updated_at = datetime('now')`,
      [r.id, r.cobrador_id, r.prestamo_id, r.cliente_id || null, String(r.fecha).slice(0, 10)]
    );
    n += 1;
  }
  return n;
}
