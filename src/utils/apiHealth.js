import axios from 'axios';
import { getApiBaseUrl } from '../config/apiBase';

let healthOk = false;
let healthAt = 0;

const HEALTH_TTL_OK_MS = 90000;
const HEALTH_TTL_FAIL_MS = 12000;

/**
 * Comprueba si el API responde (health lite, sin consultar TiDB).
 * Reintenta ante redes lentas o arranque en frío de Vercel.
 */
export async function probeApiHealth({
  force = false,
  timeout = 15000,
  retries = 2,
} = {}) {
  const now = Date.now();
  if (!force && healthOk && now - healthAt < HEALTH_TTL_OK_MS) {
    return { online: true, cached: true };
  }
  if (!force && !healthOk && now - healthAt < HEALTH_TTL_FAIL_MS) {
    return { online: false, cached: true };
  }

  const client = axios.create({
    baseURL: getApiBaseUrl(),
    timeout,
    headers: { 'Content-Type': 'application/json' },
  });

  let lastError = null;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const resp = await client.get('/health', { params: { lite: 1 } });
      if (resp.data?.success !== false) {
        healthOk = true;
        healthAt = Date.now();
        return { online: true, tidb: resp.data?.tidb, host: getApiBaseUrl() };
      }
      lastError = new Error(resp.data?.message || 'Health no disponible');
    } catch (e) {
      lastError = e;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
      }
    }
  }

  healthOk = false;
  healthAt = Date.now();
  return {
    online: false,
    error: lastError?.message || 'Sin respuesta del servidor',
    host: getApiBaseUrl(),
  };
}

export function invalidateApiHealth() {
  healthOk = false;
  healthAt = 0;
}
