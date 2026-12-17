import { router } from 'expo-router';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import { Platform } from 'react-native';
import { BRAND } from '../constants/brand';
import { precargarOperadorId } from './httpOperador';
import { obtenerTelefonoCliente } from '../database/queries';
import {
  compartirWhatsAppCliente,
  normalizarTelefonoWhatsApp,
} from './whatsapp';
import { mensajeComprobanteDesdeRecibo } from '../utils/documentoDesembolso';

const CANAL_CLIENTE = 'credi-crece-cobros';
const CANAL_ADMIN = 'cobros-admin';

function traducirErrorPush(mensaje) {
  const msg = String(mensaje || '');
  if (/Google Play services|not initialized|MISSING_/i.test(msg)) {
    return (
      'Esta versión de la APK no incluye el canal de Android para avisos remotos. ' +
      'Con la app abierta recibirá avisos automáticamente; para avisos con la app cerrada hace falta instalar una APK actualizada.'
    );
  }
  return msg || 'No se pudo registrar el aviso remoto.';
}

/** En Expo Go las push/locales nativas no están soportadas — solo en development build o APK/IPA. */
export const notificacionesNativasDisponibles = () =>
  Constants.appOwnership !== 'expo' && Device.isDevice;

let modNotificaciones = null;
let handlerConfigurado = false;
let listenerWhatsAppRegistrado = false;

async function obtenerModuloNotificaciones() {
  if (!notificacionesNativasDisponibles()) return null;
  if (!modNotificaciones) {
    modNotificaciones = await import('expo-notifications');
  }
  if (!handlerConfigurado) {
    modNotificaciones.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowAlert: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      }),
    });
    handlerConfigurado = true;
  }
  return modNotificaciones;
}

/** Busca teléfono en parámetros o en la ficha local del cliente. */
export async function resolverTelefonoCliente({ telefono, clienteId }) {
  const directo = String(telefono || '').trim();
  if (directo) return directo;
  if (clienteId) return obtenerTelefonoCliente(clienteId);
  return null;
}

async function abrirWhatsAppDesdeNotificacion(data) {
  if (!data) return;
  const tel = await resolverTelefonoCliente({
    telefono: data.telefono || data.whatsapp_phone,
    clienteId: data.clienteId,
  });
  if (!tel) return;

  let mensaje = null;
  if (data.tipo === 'comprobante') {
    mensaje = mensajeComprobanteDesdeRecibo({
      cliente: data.cliente,
      nombreCliente: data.cliente,
      telefono: data.telefono,
      monto: data.monto,
      saldoRestante: data.saldoRestante,
      liquidacion: data.liquidacion,
      fechaPago: data.fechaPago,
      fechaVencimiento: data.fechaVencimiento,
      fecha_desembolso: data.fecha_desembolso,
      plazo_semanas: data.plazo_semanas,
      dias_de_cobro: data.dias_de_cobro,
      pagoId: data.pagoId,
      prestamoId: data.prestamoId,
    });
  } else if (data.mensaje) {
    mensaje = data.mensaje;
  }
  if (!mensaje) return;

  await compartirWhatsAppCliente(tel, mensaje);
}

function irAbonosAdmin() {
  router.push('/(admin)/abonos');
}

function registrarListenerWhatsApp(Notifications) {
  if (listenerWhatsAppRegistrado) return;
  Notifications.addNotificationResponseReceivedListener((response) => {
    const data = response?.notification?.request?.content?.data;
    if (data?.tipo === 'cobro_cobrador') {
      irAbonosAdmin();
      return;
    }
    void abrirWhatsAppDesdeNotificacion(data);
  });
  listenerWhatsAppRegistrado = true;
}

export async function descartarNotificacionesCobrosAdmin() {
  if (!notificacionesNativasDisponibles()) return;
  try {
    const Notifications = await obtenerModuloNotificaciones();
    if (!Notifications) return;
    await Notifications.dismissAllNotificationsAsync();
  } catch {
    /* omitir */
  }
}

export async function revisarAperturaDesdeNotificacionAdmin() {
  if (!notificacionesNativasDisponibles()) return;
  try {
    const Notifications = await obtenerModuloNotificaciones();
    if (!Notifications) return;
    const last = await Notifications.getLastNotificationResponseAsync();
    if (last?.notification?.request?.content?.data?.tipo === 'cobro_cobrador') {
      irAbonosAdmin();
    }
  } catch {
    /* omitir */
  }
}

export async function initNotificaciones() {
  if (!notificacionesNativasDisponibles()) return false;

  const Notifications = await obtenerModuloNotificaciones();
  if (!Notifications) return false;

  const { status: existing } = await Notifications.getPermissionsAsync();
  let finalStatus = existing;
  if (existing !== 'granted') {
    const { status } = await Notifications.requestPermissionsAsync({
      ios: { allowAlert: true, allowBadge: true, allowSound: true },
    });
    finalStatus = status;
  }
  if (finalStatus !== 'granted') return false;

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(CANAL_CLIENTE, {
      name: 'Comprobantes Credi Crece',
      description: 'Avisos de cobros y créditos — toque para abrir WhatsApp del cliente',
      importance: Notifications.AndroidImportance.HIGH,
      lightColor: BRAND.colors.blue,
      sound: 'default',
      vibrationPattern: [0, 180, 80, 180],
    });
    await Notifications.setNotificationChannelAsync(CANAL_ADMIN, {
      name: 'Cobros de cobradores',
      description: 'Aviso al admin cuando un cobrador sincroniza un cobro',
      importance: Notifications.AndroidImportance.HIGH,
      sound: 'default',
      vibrationPattern: [0, 120, 60, 120],
    });
  }

  registrarListenerWhatsApp(Notifications);
  return true;
}

/**
 * Desactivado: el cobrador elige en la app (imagen / texto / imprimir).
 * Se mantiene el export vacío por compatibilidad con imports antiguos.
 */
export async function notificarComprobanteCliente() {
  return;
}

/** Tras préstamo aprobado (nuevo o renovación) — toque abre WhatsApp con el plan de cobro. */
export async function notificarCreditoAprobado({
  nombreCliente,
  mensaje,
  telefono,
  clienteId,
}) {
  if (!notificacionesNativasDisponibles() || !mensaje) return;

  try {
    const Notifications = await obtenerModuloNotificaciones();
    if (!Notifications) return;

    const tel = await resolverTelefonoCliente({ telefono, clienteId });
    const waPhone = normalizarTelefonoWhatsApp(tel);

    const cuerpo = waPhone
      ? `Crédito aprobado para ${nombreCliente}. Toque para enviar detalle por WhatsApp.`
      : `Crédito aprobado para ${nombreCliente}. Registre teléfono en la ficha.`;

    await Notifications.scheduleNotificationAsync({
      content: {
        title: `${BRAND.nombre} · Crédito aprobado`,
        body: cuerpo,
        data: {
          tipo: 'credito_aprobado',
          cliente: nombreCliente,
          clienteId: clienteId || null,
          telefono: tel,
          whatsapp_phone: waPhone,
          mensaje,
        },
        ...(Platform.OS === 'android' ? { channelId: CANAL_CLIENTE } : {}),
      },
      trigger: null,
    });
  } catch (e) {
    console.warn('Notificacion credito:', e.message);
  }
}

/** Recordatorio matutino de ruta (opcional, cobrador) */
export async function notificarInicioRuta(totalVisitas) {
  if (!totalVisitas || !notificacionesNativasDisponibles()) return;

  try {
    const Notifications = await obtenerModuloNotificaciones();
    if (!Notifications) return;

    await Notifications.scheduleNotificationAsync({
      content: {
        title: `${BRAND.nombre} · Ruta del día`,
        body: `Tienes ${totalVisitas} visita(s) programadas. ${BRAND.slogan}.`,
        data: { tipo: 'ruta' },
        ...(Platform.OS === 'android' ? { channelId: CANAL_CLIENTE } : {}),
      },
      trigger: null,
    });
  } catch {
    /* omitir */
  }
}

/** Notificación local al admin cuando un cobrador sincroniza (fallback sin push remoto). */
export async function notificarAdminCobroRecibido({ cobradorNombre, clienteNombre, monto, cantidad = 1 }) {
  if (!notificacionesNativasDisponibles()) return;
  try {
    const Notifications = await obtenerModuloNotificaciones();
    if (!Notifications) return;

    const cobrador = cobradorNombre || 'Cobrador';
    const title = cantidad > 1 ? `${cantidad} cobros sincronizados` : 'Cobro registrado';
    const body =
      cantidad > 1
        ? `${cobrador} · Total C$${Number(monto).toFixed(2)}`
        : `${cobrador} · ${clienteNombre || 'Cliente'} · C$${Number(monto).toFixed(2)}`;

    await Notifications.scheduleNotificationAsync({
      content: {
        title: `${BRAND.nombre} · ${title}`,
        body,
        data: { tipo: 'cobro_cobrador', cantidad, monto, ruta: '/(admin)/abonos' },
        ...(Platform.OS === 'android' ? { channelId: CANAL_ADMIN } : {}),
      },
      trigger: null,
    });
  } catch (e) {
    console.warn('[notif admin cobro]', e.message);
  }
}

/** Escucha pushes remotos y sincroniza pendientes de cobros. */
export function configurarPushRecibidoAdmin() {
  if (!notificacionesNativasDisponibles()) return () => {};

  let sub = null;
  void (async () => {
    const Notifications = await obtenerModuloNotificaciones();
    if (!Notifications) return;
    sub = Notifications.addNotificationReceivedListener((notification) => {
      const data = notification?.request?.content?.data;
      if (data?.tipo === 'cobro_cobrador') {
        void import('./adminCobrosAviso').then((m) => m.sincronizarPendientesCobrosAdmin());
      }
    });
  })();

  return () => {
    try {
      sub?.remove?.();
    } catch {
      /* omitir */
    }
  };
}

/** Registra token Expo Push del admin en la nube. Devuelve { ok, error?, modoFallback? }. */
export async function registrarPushTokenAdmin() {
  if (!notificacionesNativasDisponibles()) {
    return {
      ok: false,
      modoFallback: true,
      error: 'Use la APK instalada (no Expo Go). Con la app abierta igual puede recibir avisos desde TiDB.',
    };
  }
  try {
    const operadorId = await precargarOperadorId();
    if (!operadorId) {
      return { ok: false, modoFallback: true, error: 'Sin sesión. Cierre sesión y vuelva a entrar.' };
    }

    const ok = await initNotificaciones();
    if (!ok) {
      return {
        ok: false,
        modoFallback: true,
        error:
          'Permiso de notificaciones denegado. Actívelo en Ajustes → Credi Crece → Notificaciones. Con la app abierta puede usar avisos desde TiDB.',
      };
    }

    const Notifications = await obtenerModuloNotificaciones();
    if (!Notifications) {
      return { ok: false, modoFallback: true, error: 'Notificaciones no disponibles en este dispositivo.' };
    }

    const projectId = Constants.expoConfig?.extra?.eas?.projectId;
    if (!projectId) {
      return { ok: false, modoFallback: true, error: 'Falta configuración EAS del proyecto.' };
    }

    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
    if (!token?.startsWith('ExponentPushToken')) {
      return {
        ok: false,
        modoFallback: true,
        error: traducirErrorPush('No se obtuvo token push'),
      };
    }

    const { registrarPushTokenNube } = await import('./api');
    const res = await registrarPushTokenNube(token, operadorId);
    if (res?.success) {
      console.log('[push token admin] registrado en nube');
      return { ok: true };
    }
    const msg = res?.message || 'El servidor TiDB no guardó el token.';
    console.warn('[push token admin] nube rechazó:', msg);
    return { ok: false, modoFallback: true, error: msg };
  } catch (e) {
    const msg = traducirErrorPush(e.message);
    console.warn('[push token admin]', msg);
    return { ok: false, modoFallback: true, error: msg };
  }
}

/** Consulta si el token del admin ya está en la nube. */
export async function consultarEstadoPushAdmin() {
  try {
    const { consultarEstadoPushTokenNube } = await import('./api');
    return await consultarEstadoPushTokenNube();
  } catch (e) {
    return { success: false, registrado: false, message: e.message };
  }
}
