import * as SQLite from 'expo-sqlite';
import { DDL_QUERIES } from './schema';
import { normalizarCedula } from '../utils/cedulaNic';
import { hoyISO as hoyNicaragua } from '../utils/zonaHoraria';

export const NOMBRE_BD = 'microfinanzas_v6.db';

let dbRef = null;
let initPromise = null;
let dbQueue = Promise.resolve();
/** >0 mientras corre una tarea encolada (evita re-encolar y deadlock). */
let dbQueueDepth = 0;
/** >0 dentro de withTransactionAsync (evita BEGIN anidado). */
let txDepth = 0;

/**
 * Extrae la causa real de errores nativos (Expo: "Call to function … has been rejected").
 */
export function mensajeErrorSqlite(err) {
  const partes = [];
  let e = err;
  const vistos = new Set();
  while (e && !vistos.has(e)) {
    vistos.add(e);
    const m = e.message || e.reason || (typeof e === 'string' ? e : null);
    if (m) partes.push(String(m));
    e = e.cause || e.nativeError || e.userInfo || null;
  }
  const utiles = partes.filter((p) => p && !/^Call to function/i.test(p) && !/has been rejected/i.test(p));
  if (utiles.length) return utiles[0];
  if (partes.some((p) => /Call to function/i.test(p))) {
    return 'No se pudo guardar en el teléfono. Cierre la app e intente de nuevo.';
  }
  return partes[0] || 'Error desconocido';
}

/**
 * Serializa escrituras SQLite. Si ya hay una tarea en curso, ejecuta en línea
 * (evita deadlock cuando sync llama a otra función que también encola).
 */
export function enqueueDb(task) {
  if (dbQueueDepth > 0) {
    return Promise.resolve().then(task);
  }
  const run = dbQueue.then(async () => {
    dbQueueDepth++;
    try {
      return await task();
    } finally {
      dbQueueDepth--;
    }
  });
  dbQueue = run.catch(() => {});
  return run;
}

/** Alias de enqueueDb — cobros usan la misma cola reentrante. */
export const enqueueDbPriority = enqueueDb;

/**
 * Transacción SQLite serializada.
 * - Fuera de la cola: encola y abre transacción.
 * - Dentro de sync/cola: reutiliza la transacción activa o abre una sin re-encolar.
 */
export function withDbTransaction(callback) {
  const runTx = async () => {
    const db = await getDb();
    if (txDepth > 0) {
      return callback(db);
    }
    txDepth++;
    try {
      return await db.withTransactionAsync(async () => callback(db));
    } finally {
      txDepth--;
    }
  };

  if (dbQueueDepth > 0) {
    return runTx();
  }
  return enqueueDb(runTx);
}

export const getDb = async () => {
  if (!dbRef) {
    dbRef = await SQLite.openDatabaseAsync(NOMBRE_BD);
  }
  return dbRef;
};

export const initDB = async () => {
  if (initPromise) return initPromise;

  const run = async () => {
    const db = await getDb();
    await db.execAsync('PRAGMA foreign_keys = ON;');
    try {
      await db.execAsync('PRAGMA journal_mode = WAL;');
      await db.execAsync('PRAGMA synchronous = NORMAL;');
      await db.execAsync('PRAGMA temp_store = MEMORY;');
      await db.execAsync('PRAGMA cache_size = -8000;');
    } catch {
      /* omitir */
    }
    for (const ddl of DDL_QUERIES) {
      const sql = ddl?.trim();
      if (sql) await db.execAsync(sql);
    }
    const rolesBase = [
      ['ROL-ADMIN-UUID', 'ADMIN'],
      ['ROL-SUP-UUID', 'SUPERVISOR'],
      ['ROL-COB-UUID', 'COBRADOR'],
      ['ROL-CONT-UUID', 'CONTADOR'],
    ];
    for (const [rid, nombre] of rolesBase) {
      await db.runAsync(`INSERT OR IGNORE INTO Roles (id, nombre) VALUES (?, ?)`, [rid, nombre]);
    }
    const migraciones = [
      `ALTER TABLE Clientes ADD COLUMN latitud REAL`,
      `ALTER TABLE Clientes ADD COLUMN longitud REAL`,
      `ALTER TABLE Clientes ADD COLUMN cloud_coords_synced INTEGER DEFAULT 0`,
      `ALTER TABLE Clientes ADD COLUMN primer_nombre TEXT`,
      `ALTER TABLE Clientes ADD COLUMN segundo_nombre TEXT`,
      `ALTER TABLE Clientes ADD COLUMN primer_apellido TEXT`,
      `ALTER TABLE Clientes ADD COLUMN segundo_apellido TEXT`,
      `ALTER TABLE Clientes ADD COLUMN actividad_economica TEXT`,
      `ALTER TABLE Clientes ADD COLUMN cobrador_id TEXT`,
      `ALTER TABLE Clientes ADD COLUMN created_at TEXT`,
      `ALTER TABLE Prestamos ADD COLUMN numero_recibo_fisico TEXT`,
      `ALTER TABLE Prestamos ADD COLUMN cobrador_registro_id TEXT`,
      `ALTER TABLE Prestamos ADD COLUMN cobrador_entrega_id TEXT`,
      `ALTER TABLE Renovaciones_Log ADD COLUMN cobrador_opero_id TEXT`,
      `ALTER TABLE Renovaciones_Log ADD COLUMN cobrador_entrega_id TEXT`,
      `ALTER TABLE Renovaciones_Log ADD COLUMN plazo_semanas INTEGER`,
      `ALTER TABLE Renovaciones_Log ADD COLUMN efectivo_entregar REAL`,
      `ALTER TABLE Pagos ADD COLUMN registrado_por_admin INTEGER DEFAULT 0`,
      `ALTER TABLE Pagos ADD COLUMN operador_id TEXT`,
      `ALTER TABLE Pagos ADD COLUMN tipo_cobro TEXT`,
      `ALTER TABLE Gestiones_No_Pago ADD COLUMN registrado_por_admin INTEGER DEFAULT 0`,
      `ALTER TABLE Gestiones_No_Pago ADD COLUMN operador_id TEXT`,
      `ALTER TABLE Cierre_Caja ADD COLUMN deleted_at TEXT`,
      `ALTER TABLE Clientes ADD COLUMN latitud_cobro REAL`,
      `ALTER TABLE Clientes ADD COLUMN longitud_cobro REAL`,
      `ALTER TABLE Clientes ADD COLUMN documento_tipo TEXT`,
      `ALTER TABLE Clientes ADD COLUMN clasificacion_credito TEXT`,
      `CREATE TABLE IF NOT EXISTS Castigos_Perdida (
        id TEXT PRIMARY KEY,
        prestamo_id TEXT NOT NULL,
        cliente_id TEXT NOT NULL,
        admin_id TEXT,
        motivo TEXT NOT NULL,
        monto_perdida REAL NOT NULL,
        monto_desembolsado REAL NOT NULL,
        monto_pagado_acumulado REAL NOT NULL DEFAULT 0,
        saldo_anterior REAL NOT NULL,
        dias_vencido INTEGER DEFAULT 0,
        fecha_vencimiento TEXT,
        fecha_castigo TEXT NOT NULL,
        is_synced INTEGER DEFAULT 0,
        created_at TEXT DEFAULT (datetime('now')),
        updated_at TEXT DEFAULT (datetime('now')),
        deleted_at TEXT
      )`,
      `DROP TABLE IF EXISTS Feriados`,
      `DROP TABLE IF EXISTS Historial_Anticipos`,
    ];
    for (const sql of migraciones) {
      try {
        await db.execAsync(sql);
      } catch {
        /* columna ya existe o tabla no existía */
      }
    }
    try {
      await db.execAsync(
        `UPDATE Clientes SET created_at = COALESCE(created_at, updated_at, datetime('now')) WHERE created_at IS NULL`
      );
    } catch {
      /* omitir */
    }

    let migracionesDatosHechas = false;
    try {
      const ver = await db.getFirstAsync(
        `SELECT valor FROM Sync_Metadata WHERE clave = 'schema_migrations_v1' LIMIT 1`
      );
      migracionesDatosHechas = ver?.valor === '1';
    } catch {
      /* tabla aún no existe */
    }

    if (!migracionesDatosHechas) {
    try {
      const clientesCed = await db.getAllAsync(
        `SELECT id, cedula FROM Clientes WHERE cedula IS NOT NULL AND cedula <> ''`
      );
      for (const row of clientesCed) {
        const nueva = normalizarCedula(row.cedula);
        if (!nueva || nueva === row.cedula) continue;
        const dup = await db.getFirstAsync(
          `SELECT id FROM Clientes WHERE cedula = ? AND id <> ? LIMIT 1`,
          [nueva, row.id]
        );
        if (dup?.id) continue;
        await db.runAsync(`UPDATE Clientes SET cedula = ? WHERE id = ?`, [nueva, row.id]);
      }
      const fiadoresCed = await db.getAllAsync(
        `SELECT id, cedula FROM Fiadores WHERE cedula IS NOT NULL AND cedula <> ''`
      );
      for (const row of fiadoresCed) {
        const nueva = normalizarCedula(row.cedula);
        if (!nueva || nueva === row.cedula) continue;
        const dup = await db.getFirstAsync(
          `SELECT id FROM Fiadores WHERE cedula = ? AND id <> ? LIMIT 1`,
          [nueva, row.id]
        );
        if (dup?.id) continue;
        await db.runAsync(`UPDATE Fiadores SET cedula = ? WHERE id = ?`, [nueva, row.id]);
      }
    } catch {
      /* omitir */
    }

    const dupes = await db.getAllAsync(
      `SELECT cliente_id FROM Prestamos WHERE estado = 'Activo'
       GROUP BY cliente_id HAVING COUNT(*) > 1`
    );
    for (const { cliente_id } of dupes) {
      const activos = await db.getAllAsync(
        `SELECT id FROM Prestamos WHERE cliente_id = ? AND estado = 'Activo'
         ORDER BY fecha_desembolso DESC, id DESC`,
        [cliente_id]
      );
      for (const row of activos.slice(1)) {
        await db.runAsync(
          `UPDATE Prestamos SET estado = 'Pagado', saldo_pendiente = 0, is_synced = 0, updated_at = datetime('now')
           WHERE id = ?`,
          [row.id]
        );
      }
    }

    // Reparar FK huerfanas (datos viejos o sync incompleto)
    const reparosFk = [
      `UPDATE Clientes SET cobrador_id = NULL
       WHERE cobrador_id IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM Usuarios u WHERE u.id = Clientes.cobrador_id)`,
      `UPDATE Rutas SET cobrador_id = NULL
       WHERE cobrador_id IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM Usuarios u WHERE u.id = Rutas.cobrador_id)`,
      `UPDATE Prestamos SET fiador_id = NULL
       WHERE fiador_id IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM Fiadores f WHERE f.id = Prestamos.fiador_id)`,
      `UPDATE Prestamos SET cobrador_registro_id = NULL
       WHERE cobrador_registro_id IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM Usuarios u WHERE u.id = Prestamos.cobrador_registro_id)`,
      `UPDATE Prestamos SET cobrador_entrega_id = NULL
       WHERE cobrador_entrega_id IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM Usuarios u WHERE u.id = Prestamos.cobrador_entrega_id)`,
    ];
    for (const sql of reparosFk) {
      try {
        await db.runAsync(sql);
      } catch {
        /* omitir */
      }
    }

    try {
      const { repararUsuariosLocales } = await import('./queries');
      await repararUsuariosLocales();
    } catch {
      /* omitir */
    }

    try {
      await db.runAsync(
        `INSERT INTO Sync_Metadata (clave, valor) VALUES ('schema_migrations_v1', '1')
         ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor`
      );
    } catch {
      /* omitir */
    }
    }

    const indices = [
      `CREATE INDEX IF NOT EXISTS idx_prestamos_cliente_estado ON Prestamos(cliente_id, estado)`,
      `CREATE INDEX IF NOT EXISTS idx_cuotas_prestamo ON Cuotas_Calendario(prestamo_id, estado, fecha_programada)`,
      `CREATE INDEX IF NOT EXISTS idx_pagos_prestamo ON Pagos(prestamo_id, fecha_pago)`,
      `CREATE INDEX IF NOT EXISTS idx_pagos_sync ON Pagos(is_synced)`,
      `CREATE INDEX IF NOT EXISTS idx_clientes_cobrador ON Clientes(cobrador_id)`,
      `CREATE INDEX IF NOT EXISTS idx_garantias_cliente ON Garantias(cliente_id)`,
      `CREATE INDEX IF NOT EXISTS idx_pg_prestamo ON Prestamo_Garantias(prestamo_id)`,
    ];
    for (const sql of indices) {
      try {
        await db.execAsync(sql);
      } catch {
        /* omitir */
      }
    }

    return db;
  };

  initPromise = run().catch((err) => {
    initPromise = null;
    console.error('Error inicializando BD:', err);
    throw err;
  });

  return initPromise;
};

/** true si el rol usa SQLite local (cobrador en campo). */
export function rolUsaSqliteLocal(rol) {
  return rol === 'COBRADOR';
}

/** Fecha calendario Nicaragua YYYY-MM-DD. */
export const hoyISO = () => hoyNicaragua();

/** Borra SQLite local y vuelve a crear tablas vacías (dispositivo). */
export const reiniciarBaseDatosLocal = async () => {
  if (dbRef) {
    try {
      await dbRef.closeAsync();
    } catch {
      /* omitir */
    }
    dbRef = null;
  }
  initPromise = null;
  await SQLite.deleteDatabaseAsync(NOMBRE_BD);
  return initDB();
};
