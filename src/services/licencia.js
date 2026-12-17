import axios from 'axios';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Application from 'expo-application';
import * as Crypto from 'expo-crypto';
import { getApiBaseUrl } from '../config/apiBase';
import { obtenerMetaDispositivoActivacion } from '../utils/deviceMeta';

const STORAGE_DEVICE = 'credi-crece-device-id';
const STORAGE_TOKEN = 'credi-crece-licencia-token';
const STORAGE_LICENCIA_OK = 'credi-crece-licencia-ok';

const api = axios.create({
  baseURL: getApiBaseUrl(),
  timeout: 20000,
  headers: { 'Content-Type': 'application/json' },
});

export async function obtenerDeviceId() {
  const guardado = await AsyncStorage.getItem(STORAGE_DEVICE);
  if (guardado) return guardado;

  let nativo = null;
  try {
    if (Application.getAndroidId) {
      nativo = Application.getAndroidId();
    }
  } catch {
    /* omitir */
  }

  const id =
    nativo && String(nativo).length >= 8
      ? `and-${nativo}`
      : `app-${Crypto.randomUUID()}`;

  await AsyncStorage.setItem(STORAGE_DEVICE, id);
  return id;
}

export async function obtenerTokenLocal() {
  return AsyncStorage.getItem(STORAGE_TOKEN);
}

export async function guardarActivacion(token) {
  await AsyncStorage.setItem(STORAGE_TOKEN, token);
}

export async function limpiarActivacion() {
  await AsyncStorage.multiRemove([STORAGE_TOKEN, STORAGE_LICENCIA_OK]);
}

export async function leerLicenciaCache() {
  const raw = await AsyncStorage.getItem(STORAGE_LICENCIA_OK);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function guardarLicenciaCache(activo) {
  await AsyncStorage.setItem(
    STORAGE_LICENCIA_OK,
    JSON.stringify({ activo: Boolean(activo), at: Date.now() })
  );
}

export async function cachearLicenciaActiva() {
  await guardarLicenciaCache(true);
}

export async function consultarEstadoLicencia() {
  const deviceId = await obtenerDeviceId();
  const token = await obtenerTokenLocal();
  if (!token) return { activo: false, deviceId, token: null };

  try {
    const { data } = await api.get('/licencia/estado', {
      params: { deviceId, token },
      headers: { 'X-Licencia-Token': token },
      timeout: 8000,
    });
    const activo = Boolean(data.activo);
    await guardarLicenciaCache(activo);
    return {
      activo,
      deviceId,
      token,
      offline: false,
    };
  } catch {
    const cache = await leerLicenciaCache();
    if (cache?.activo) {
      return { activo: true, deviceId, token, offline: true, fromCache: true };
    }
    return { activo: true, deviceId, token, offline: true };
  }
}

export async function solicitarCodigoLicencia(etiqueta) {
  const deviceId = await obtenerDeviceId();
  const meta = obtenerMetaDispositivoActivacion();
  try {
    const { data } = await api.post('/licencia/solicitar', {
      deviceId,
      etiqueta,
      ...meta,
    });
    if (data.yaActivado && data.token) {
      await guardarActivacion(data.token);
    }
    return data;
  } catch (error) {
    const status = error.response?.status;
    const msg = error.response?.data?.message;
    if (status === 404) {
      return {
        success: false,
        message:
          'El servidor aún no tiene el módulo de licencia. Actualice el backend en Vercel (git push) y redeploy.',
      };
    }
    if (status === 503) {
      return {
        success: false,
        message: msg || 'Correo SMTP no configurado en el servidor (Vercel → SMTP_*).',
      };
    }
    if (!error.response) {
      return {
        success: false,
        message: 'Sin conexión al servidor. Revise internet o la URL del API.',
      };
    }
    return {
      success: false,
      message: msg || 'No se pudo solicitar el código.',
    };
  }
}

export async function verificarCodigoLicencia(codigo) {
  const deviceId = await obtenerDeviceId();
  try {
    const { data } = await api.post('/licencia/verificar', {
      deviceId,
      codigo: String(codigo).replace(/\D/g, ''),
    });
    if (data.success && data.token) {
      await guardarActivacion(data.token);
    }
    return data;
  } catch (error) {
    return {
      success: false,
      message: error.response?.data?.message || 'Código incorrecto o expirado.',
    };
  }
}
