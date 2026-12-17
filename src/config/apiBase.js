import Constants from 'expo-constants';

const extra = Constants.expoConfig?.extra || {};

/** URL base del API (sin barra final). Producción: Vercel. */
export function getApiBaseUrl() {
  const fromEnv = process.env.EXPO_PUBLIC_API_URL?.trim();
  if (fromEnv) return fromEnv.replace(/\/$/, '');

  const fromExtra = extra.apiBaseUrl?.trim();
  if (fromExtra) return fromExtra.replace(/\/$/, '');

  const host = (extra.apiHost || 'credi-crece-api-2026.vercel.app').trim();
  const port = extra.apiPort ? String(extra.apiPort).trim() : '';

  const esIpLan = /^\d{1,3}(\.\d{1,3}){3}$/.test(host);
  const esVercel = host.includes('vercel.app') || host.includes('vercel.sh');

  if (esVercel || (!port && !esIpLan)) {
    return `https://${host.replace(/^https?:\/\//, '')}/api`;
  }

  return `http://${host}:${port || '3000'}/api`;
}
