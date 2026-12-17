import axios from 'axios';
import { getApiBaseUrl } from '../config/apiBase';
import { adjuntarOperadorAxios } from './httpOperador';
import { verificarConexionServidor } from './api';

const api = axios.create({ baseURL: getApiBaseUrl(), timeout: 30000 });
adjuntarOperadorAxios(api);

async function requireOnline(fn) {
  const online = await verificarConexionServidor();
  if (!online.online) return { success: false, offline: true, message: 'Sin conexión a internet' };
  try {
    return await fn();
  } catch (e) {
    return {
      success: false,
      message: e.response?.data?.message || e.message,
    };
  }
}

export const cobradorGetPrestamosActivos = (cobradorId) =>
  requireOnline(() =>
    api.get(`/cobrador/prestamos/${cobradorId}`).then((r) => r.data)
  );

export const cobradorAplicarProrroga = (cobradorId, body) =>
  requireOnline(() =>
    api.post(`/cobrador/prorrogas/${cobradorId}`, body).then((r) => r.data)
  );

export const cobradorGetPagosPorFecha = (cobradorId, fecha) =>
  requireOnline(() =>
    api.get(`/cobrador/pagos/${cobradorId}`, { params: { fecha } }).then((r) => r.data)
  );

export const cobradorGetHistorialPrestamosCliente = (cobradorId, clienteId) =>
  requireOnline(() =>
    api.get(`/cobrador/clientes/${clienteId}/prestamos/${cobradorId}`).then((r) => r.data)
  );

export const cobradorGetCumplimientoCliente = (cobradorId, clienteId) =>
  requireOnline(() =>
    api.get(`/cobrador/clientes/${clienteId}/cumplimiento/${cobradorId}`).then((r) => r.data)
  );
