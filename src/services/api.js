// src/services/api.js
import axios from 'axios';
import { getApiBaseUrl } from '../config/apiBase';
import { adjuntarOperadorAxios, precargarOperadorId } from './httpOperador';
import { probeApiHealth } from '../utils/apiHealth';

export const API_BASE_URL = getApiBaseUrl();

const clienteBackend = axios.create({
  baseURL: API_BASE_URL,
  timeout: 20000,
  headers: { 'Content-Type': 'application/json' },
});
adjuntarOperadorAxios(clienteBackend);

export const verificarConexionServidor = async (opts = {}) => {
  const probe = await probeApiHealth({
    force: !!opts.force,
    timeout: opts.timeout || 15000,
    retries: opts.retries ?? 2,
  });
  return {
    online: probe.online,
    tidb: probe.tidb || (probe.online ? 'skipped' : 'disconnected'),
    error: probe.error || null,
    host: probe.host || null,
  };
};

export const loginServidorReal = async (email, password) => {
  try {
    const respuesta = await clienteBackend.post('/auth/login', { email, password });
    return respuesta.data;
  } catch (error) {
    if (!error.response || error.message.includes('Network Error') || error.code === 'ECONNABORTED') {
      return {
        success: false,
        isOffline: true,
        message: 'Servidor central inalcanzable. Activando modo offline.',
      };
    }
    return {
      success: false,
      isOffline: false,
      code: error.response?.data?.code || null,
      message: error.response?.data?.message || 'Error en las credenciales de acceso.',
    };
  }
};

export const cambiarPasswordUsuario = async ({ email, password_actual, password_nueva }) => {
  try {
    const respuesta = await clienteBackend.post('/auth/cambiar-password', {
      email,
      password_actual,
      password_nueva,
    });
    return respuesta.data;
  } catch (error) {
    return {
      success: false,
      message: error.response?.data?.message || error.message || 'No se pudo cambiar la contraseña.',
    };
  }
};

/** @deprecated use cambiarPasswordUsuario */
export const cambiarPasswordAdmin = cambiarPasswordUsuario;

export const enviarLotePagosAlServidor = async (listaPagos) => {
  try {
    const respuesta = await clienteBackend.post('/pagos/sync-masivo', { pagos: listaPagos });
    if (respuesta.status === 200 && respuesta.data.success) {
      return { success: true, procesados: respuesta.data.procesados };
    }
    return { success: false };
  } catch (error) {
    return { success: false, error: error.message };
  }
};

export const pullDatosRemotos = async (since, cobradorId = null) => {
  try {
    const params = { since };
    if (cobradorId) params.cobrador_id = cobradorId;
    const respuesta = await clienteBackend.get('/sync/pull', { params });
    return respuesta.data;
  } catch (error) {
    return { success: false, error: error.message };
  }
};

export const pushGestionesRemotas = async (gestiones) => {
  try {
    const respuesta = await clienteBackend.post('/sync/push-gestiones', { gestiones });
    return respuesta.data;
  } catch (error) {
    return { success: false, error: error.message };
  }
};

export const obtenerCierreHoyNube = async (cobradorId, fecha) => {
  try {
    const params = fecha ? { fecha } : {};
    const respuesta = await clienteBackend.get(`/cobrador/cierre-hoy/${cobradorId}`, { params });
    return respuesta.data;
  } catch (error) {
    return { success: false, error: error.message };
  }
};

export const obtenerResumenCierreNube = async (cobradorId, fecha) => {
  try {
    const respuesta = await clienteBackend.get(`/cobrador/cierre-caja/${cobradorId}/resumen`, {
      params: { fecha },
    });
    return respuesta.data;
  } catch (error) {
    const data = error.response?.data;
    return { success: false, message: data?.message || error.message };
  }
};

export const registrarCierreCajaNube = async (cobradorId, payload) => {
  try {
    const respuesta = await clienteBackend.post(`/cobrador/cierre-caja/${cobradorId}`, payload);
    return { success: true, status: respuesta.status, ...respuesta.data };
  } catch (error) {
    const status = error.response?.status;
    const data = error.response?.data;
    if (status === 409 && data) {
      return { success: false, ya_cerrado: true, status, ...data };
    }
    return {
      success: false,
      status,
      message: data?.message || error.message,
      error: error.message,
    };
  }
};

export const registrarPushTokenNube = async (token, operadorId = null) => {
  try {
    const uid = operadorId || (await precargarOperadorId());
    if (!uid) {
      return { success: false, message: 'Sin sesión de operador. Vuelva a iniciar sesión.' };
    }
    const respuesta = await clienteBackend.post('/auth/push-token', { token, operador_id: uid });
    return respuesta.data;
  } catch (error) {
    return { success: false, message: error.response?.data?.message || error.message };
  }
};

export const consultarEstadoPushTokenNube = async (operadorId = null) => {
  try {
    const uid = operadorId || (await precargarOperadorId());
    if (!uid) return { success: false, registrado: false };
    const respuesta = await clienteBackend.get('/auth/push-token/estado', {
      params: { operador_id: uid },
    });
    return respuesta.data;
  } catch (error) {
    return { success: false, registrado: false, message: error.response?.data?.message || error.message };
  }
};

/** Renovación atómica en nube (cobrador). Todo o nada. */
export const renovarPrestamoEnNubeCobrador = async (cobradorId, payload) => {
  try {
    await precargarOperadorId();
    const online = await verificarConexionServidor();
    if (!online.online) {
      return { success: false, offline: true, message: 'Sin internet para renovar en la nube.' };
    }
    const respuesta = await clienteBackend.post(
      `/cobrador/renovaciones/${encodeURIComponent(cobradorId)}`,
      payload,
      { timeout: 60000 }
    );
    return respuesta.data;
  } catch (error) {
    return {
      success: false,
      status: error.response?.status || null,
      message:
        error.response?.data?.message ||
        error.message ||
        'No se pudo registrar la renovación en la nube.',
    };
  }
};
