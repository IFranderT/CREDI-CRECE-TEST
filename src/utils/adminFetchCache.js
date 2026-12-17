/** Cache corto en memoria para pantallas admin (evita recargar al cambiar de modulo). */

const store = new Map();

export async function fetchAdminCached(key, ttlMs, fetcher) {
  const now = Date.now();
  const hit = store.get(key);
  if (hit && now - hit.at < ttlMs) return hit.data;

  const data = await fetcher();
  if (data?.success) store.set(key, { at: now, data });
  return data;
}

export function invalidateAdminCache(prefix) {
  for (const k of store.keys()) {
    if (k.startsWith(prefix)) store.delete(k);
  }
}
