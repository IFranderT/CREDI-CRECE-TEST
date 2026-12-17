import AsyncStorage from '@react-native-async-storage/async-storage';
import { adminGetAvisosCobros } from './adminCloud';
import { notificarAdminCobroRecibido, descartarNotificacionesCobrosAdmin } from './notificaciones';

const KEY_VISTOS = 'admin_cobros_vistos_at';
const KEY_PENDIENTES = 'admin_cobros_pendientes';

const hace24h = () => new Date(Date.now() - 24 * 3600000).toISOString();

export async function getCobrosVistosAt() {
  return (await AsyncStorage.getItem(KEY_VISTOS)) || hace24h();
}

export async function getCobrosPendientes() {
  try {
    const raw = await AsyncStorage.getItem(KEY_PENDIENTES);
    if (!raw) return { ids: [], cantidad: 0, total: 0 };
    const p = JSON.parse(raw);
    return {
      ids: Array.isArray(p.ids) ? p.ids : [],
      cantidad: Number(p.cantidad) || 0,
      total: Number(p.total) || 0,
    };
  } catch {
    return { ids: [], cantidad: 0, total: 0 };
  }
}

async function guardarPendientes(cobros) {
  const ids = [...new Set(cobros.map((c) => c.id).filter(Boolean))];
  const total = cobros.reduce((s, c) => s + Number(c.monto_pagado || 0), 0);
  await AsyncStorage.setItem(
    KEY_PENDIENTES,
    JSON.stringify({
      ids,
      cantidad: ids.length,
      total,
      actualizadoAt: new Date().toISOString(),
    })
  );
  return { ids, cantidad: ids.length, total };
}

/** Marca cobros como vistos (al entrar a Abonos) y quita avisos del sistema. */
export async function marcarCobrosVistosPorAdmin() {
  await AsyncStorage.setItem(KEY_VISTOS, new Date().toISOString());
  await AsyncStorage.removeItem(KEY_PENDIENTES);
  await descartarNotificacionesCobrosAdmin();
}

/** Consulta TiDB y actualiza la lista de cobros pendientes de revisar. */
export async function sincronizarPendientesCobrosAdmin() {
  const desde = await getCobrosVistosAt();
  const res = await adminGetAvisosCobros({ desde });
  if (!res?.success || !res.cobros?.length) {
    return { nuevos: 0, pendientes: await getCobrosPendientes(), cobrosNuevos: [] };
  }

  const prev = await getCobrosPendientes();
  const prevIds = new Set(prev.ids);
  const cobrosNuevos = res.cobros.filter((c) => c.id && !prevIds.has(c.id));
  await guardarPendientes(res.cobros);
  return { nuevos: cobrosNuevos.length, pendientes: await getCobrosPendientes(), cobrosNuevos };
}

/**
 * Al abrir la app: notifica solo cobros que aún no se avisaron en esta ronda pendiente.
 * Los cobros siguen pendientes hasta que el admin abra la lista de abonos.
 */
export async function revisarYNotificarCobrosNuevosAdmin() {
  const { nuevos, cobrosNuevos, pendientes } = await sincronizarPendientesCobrosAdmin();
  if (!nuevos || !cobrosNuevos?.length) {
    return { notificado: false, pendientes };
  }

  const total = cobrosNuevos.reduce((s, c) => s + Number(c.monto_pagado || 0), 0);
  const ultimo = cobrosNuevos[0];
  await notificarAdminCobroRecibido({
    cobradorNombre: ultimo.cobrador_nombre,
    clienteNombre: ultimo.cliente_nombre,
    monto: total,
    cantidad: cobrosNuevos.length,
  });

  return { notificado: true, pendientes: await getCobrosPendientes() };
}
