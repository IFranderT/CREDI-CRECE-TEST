import { getDb } from './db';

export const ROL_IDS_LOCAL = {
  ADMIN: 'ROL-ADMIN-UUID',
  SUPERVISOR: 'ROL-SUP-UUID',
  COBRADOR: 'ROL-COB-UUID',
  CONTADOR: 'ROL-CONT-UUID',
};

/** Roles base para que FK de Usuarios/Clientes no fallen en SQLite. */
export const asegurarRolesLocales = async () => {
  const db = await getDb();
  for (const [id, nombre] of Object.entries(ROL_IDS_LOCAL)) {
    await db.runAsync(`INSERT OR IGNORE INTO Roles (id, nombre) VALUES (?, ?)`, [id, nombre]);
  }
};
