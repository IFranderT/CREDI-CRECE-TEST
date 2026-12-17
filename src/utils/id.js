import * as Crypto from 'expo-crypto';
import { getDb } from '../database/db';

export const generarId = () => Crypto.randomUUID();

/** Reserva CC-N local (offline). Se reconcilia con TiDB al sincronizar. */
export async function reservarIdClienteLocal() {
  const db = await getDb();
  const row = await db.getFirstAsync(`SELECT valor FROM Sync_Metadata WHERE clave = 'SEC_CLIENTE'`);
  const n = parseInt(row?.valor || '0', 10) + 1;
  await db.runAsync(
    `INSERT INTO Sync_Metadata (clave, valor) VALUES ('SEC_CLIENTE', ?)
     ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor`,
    [String(n)]
  );
  return `CC-${n}`;
}

export async function sincronizarSecuenciaLocal(valorNube) {
  const db = await getDb();
  const local = parseInt(
    (await db.getFirstAsync(`SELECT valor FROM Sync_Metadata WHERE clave = 'SEC_CLIENTE'`))?.valor || '0',
    10
  );
  const max = Math.max(local, parseInt(valorNube || '0', 10));
  await db.runAsync(
    `INSERT INTO Sync_Metadata (clave, valor) VALUES ('SEC_CLIENTE', ?)
     ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor`,
    [String(max)]
  );
}
