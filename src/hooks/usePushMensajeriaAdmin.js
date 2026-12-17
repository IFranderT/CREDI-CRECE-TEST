import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { revisarYNotificarCobrosNuevosAdmin } from '../services/adminCobrosAviso';
import {
  configurarPushRecibidoAdmin,
  consultarEstadoPushAdmin,
  registrarPushTokenAdmin,
  revisarAperturaDesdeNotificacionAdmin,
} from '../services/notificaciones';

/**
 * Sin polling al servidor.
 * - Al abrir o volver a la app: 1 consulta de cobros nuevos → notificación local.
 * - Al tocar la notificación → lista de abonos (listener en notificaciones.js).
 * - La notificación se quita al ver la lista de abonos.
 * - Push remoto opcional: complementa el aviso al sincronizar cobro.
 */
export function usePushMensajeriaAdmin(habilitado = true) {
  const busyRef = useRef(false);
  const tokenIntentadoRef = useRef(false);

  useEffect(() => {
    if (!habilitado) return;

    const revisarAvisosAlAbrir = async () => {
      if (busyRef.current) return;
      if (AppState.currentState !== 'active') return;

      busyRef.current = true;
      try {
        await revisarYNotificarCobrosNuevosAdmin();
      } catch (e) {
        console.warn('[avisos al abrir]', e?.message || e);
      } finally {
        busyRef.current = false;
      }
    };

    const prepararPushRemoto = async () => {
      const estado = await consultarEstadoPushAdmin();
      if (estado.registrado) return;
      if (!tokenIntentadoRef.current) {
        tokenIntentadoRef.current = true;
        await registrarPushTokenAdmin();
      }
    };

    const alEntrarApp = async () => {
      await prepararPushRemoto();
      await revisarAvisosAlAbrir();
    };

    void revisarAperturaDesdeNotificacionAdmin();
    void alEntrarApp();
    const cleanupPush = configurarPushRecibidoAdmin();

    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void alEntrarApp();
    });

    return () => {
      cleanupPush?.();
      sub.remove();
    };
  }, [habilitado]);
}
