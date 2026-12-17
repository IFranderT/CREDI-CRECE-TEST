import { useEffect, useRef } from 'react';

import { AppState } from 'react-native';

import { useAuthStore } from '../store/useAuthStore';

import { useSyncStore } from '../store/useSyncStore';

import {

  pushPendientesConReintento,

  contarPendientesCobrador,

  contarPendientesPagos,

  aplicarCorreccionesAdminDesdeNube,

  actualizarCoordsClientesDesdeNube,

  revisarYDescargarCarteraSiCambio,

} from '../services/cobradorEngine';

import { verificarConexionServidor } from '../services/api';
import { invalidateApiHealth } from '../utils/apiHealth';

import { initDB } from '../database/db';



/** Sync normal sin cobros pendientes. */

const PUSH_INTERVAL_MS = 120000;

/** Sync más frecuente mientras hay cobros sin subir. */

const PUSH_INTERVAL_PENDIENTE_MS = 10000;

/** Al volver internet, reintentar cada pocos segundos. */

const RECONNECT_POLL_MS = 6000;

/** Consulta correcciones admin — COUNT ligero; payload solo si hay cambios. */

const AVISO_BASE_MS = 120000;

const AVISO_MAX_MS = 300000;

const AVISO_RAPIDO_MS = 60000;



/**

 * Sync automatico para cobrador:

 * - Reintenta subir cobros hasta vaciar cola (sin salir de la app)

 * - No descarga ruta mientras haya cobros pendientes

 * - Intervalo corto si hay pendientes

 */

export function useSyncTiempoReal(onSyncComplete, { recargarAlTerminar = false, habilitado = true } = {}) {

  const { usuario, rol } = useAuthStore();

  const { setPendientes, setSincronizando, setUltimoSync, setRequiereReinicioSesion } = useSyncStore();

  const pushBusyRef = useRef(false);

  const correccionesBusyRef = useRef(false);

  const onCompleteRef = useRef(onSyncComplete);
  const onCompleteDebounceRef = useRef(null);

  const invocarOnCompleteDebounced = () => {
    if (onCompleteDebounceRef.current) clearTimeout(onCompleteDebounceRef.current);
    // Más holgado: evita “saltos” de lista / re-render mientras se ve el comprobante.
    onCompleteDebounceRef.current = setTimeout(() => {
      onCompleteDebounceRef.current = null;
      onCompleteRef.current?.();
    }, 8000);
  };

  const appActiveRef = useRef(AppState.currentState === 'active');

  const wasOfflineRef = useRef(false);

  const avisoIntervalRef = useRef(AVISO_BASE_MS);

  const vaciosSeguidosRef = useRef(0);

  const timersRef = useRef({ push: null, aviso: null, boot: null, pushDelay: null, reconnect: null });

  const pushIntervalRef = useRef(PUSH_INTERVAL_MS);

  onCompleteRef.current = onSyncComplete;



  const programarPushInterval = () => {

    if (timersRef.current.push) clearInterval(timersRef.current.push);

    timersRef.current.push = setInterval(() => void subirPendientes(), pushIntervalRef.current);

  };



  const subirPendientes = async ({ recargar = recargarAlTerminar } = {}) => {

    if (rol !== 'COBRADOR' || !usuario?.id || pushBusyRef.current || !appActiveRef.current) return;

    if (useSyncStore.getState().cobroActivo) return;



    try {

      const pendientes = await contarPendientesCobrador(usuario.id);

      setPendientes(pendientes);

      pushIntervalRef.current = pendientes > 0 ? PUSH_INTERVAL_PENDIENTE_MS : PUSH_INTERVAL_MS;

      programarPushInterval();



      const net = await verificarConexionServidor({
        force: pendientes > 0 || wasOfflineRef.current,
      });

      if (!net.online) {
        wasOfflineRef.current = true;
        return;
      }

      if (wasOfflineRef.current) {
        wasOfflineRef.current = false;
        invalidateApiHealth();
      }



      pushBusyRef.current = true;

      setSincronizando(true);



      if (pendientes > 0) {

        const res = await pushPendientesConReintento(usuario.id, {
          silencioso: true,
          maxIntentos: 8,
          // true = cobros rápidos; si hay renovación pendiente el motor fuerza sync completo
          soloOperativo: true,
        });

        setPendientes(await contarPendientesCobrador(usuario.id));

        if (res.success || (res.procesados || 0) > 0 || (res.pendientesRestantes || 0) < pendientes) {

          setUltimoSync(new Date().toISOString());

          if (recargar) invocarOnCompleteDebounced();

        }

      } else {

        await initDB();

        // Solo detecta cambios; no descarga ruta en background (evita “Descargando…” al trabajar).
        const cartera = await revisarYDescargarCarteraSiCambio(usuario.id, { descargar: false });

        if (cartera.cambio) {

          setUltimoSync(new Date().toISOString());

        } else {

          const coordsRes = await actualizarCoordsClientesDesdeNube(usuario.id);

          if (coordsRes.actualizados > 0) {

            setUltimoSync(new Date().toISOString());

            if (recargar) invocarOnCompleteDebounced();

          }

        }

      }

    } catch (e) {

      console.warn('[sync push]', e?.message || e);

    } finally {

      setSincronizando(false);

      pushBusyRef.current = false;

    }

  };



  const revisarCorreccionesAdmin = async () => {

    if (rol !== 'COBRADOR' || !usuario?.id || correccionesBusyRef.current || !appActiveRef.current) return;

    if (useSyncStore.getState().cobroActivo) return;

    try {

      correccionesBusyRef.current = true;

      const pendOperativos = await contarPendientesCobrador(usuario.id);
      if (pendOperativos > 0) {

        await pushPendientesConReintento(usuario.id, { silencioso: true, maxIntentos: 3 });

        setPendientes(await contarPendientesCobrador(usuario.id));

      }

      const res = await aplicarCorreccionesAdminDesdeNube(usuario.id);

      await initDB();

      const cartera = await revisarYDescargarCarteraSiCambio(usuario.id, { descargar: false });

      const coordsRes = await actualizarCoordsClientesDesdeNube(usuario.id);

      const huboCoords = (coordsRes.actualizados || 0) > 0;

      const huboCartera = cartera.cambio && cartera.success;



      if (!res.success || res.offline) {

        if (huboCoords || huboCartera) {

          setUltimoSync(new Date().toISOString());

          invocarOnCompleteDebounced();

        }

        return;

      }



      if (res.aplicados > 0 || res.anulaciones > 0 || (res.gestionesPurgadas || 0) > 0 || (res.correccionesAdmin || 0) > 0 || huboCoords || huboCartera) {

        vaciosSeguidosRef.current = 0;

        avisoIntervalRef.current = AVISO_RAPIDO_MS;

        setRequiereReinicioSesion(false, 0);

        setUltimoSync(new Date().toISOString());

        invocarOnCompleteDebounced();

      } else {

        vaciosSeguidosRef.current += 1;

        if (vaciosSeguidosRef.current >= 3) {

          avisoIntervalRef.current = Math.min(AVISO_MAX_MS, avisoIntervalRef.current + 60000);

        }

      }

    } catch (e) {

      console.warn('[sync correcciones]', e?.message || e);

    } finally {

      correccionesBusyRef.current = false;

    }

  };



  const gestionarPollReconexion = async () => {
    if (!usuario?.id || pushBusyRef.current || !appActiveRef.current) return;
    const pend = await contarPendientesCobrador(usuario.id);
    setPendientes(pend);
    if (pend === 0) return;
    invalidateApiHealth();
    const net = await verificarConexionServidor({ force: true });
    if (!net.online) {
      wasOfflineRef.current = true;
      return;
    }
    if (wasOfflineRef.current || pend > 0) {
      wasOfflineRef.current = false;
      await subirPendientes({ recargar: recargarAlTerminar });
    }
  };



  const clearTimers = () => {

    if (timersRef.current.boot) clearTimeout(timersRef.current.boot);

    if (timersRef.current.push) clearInterval(timersRef.current.push);

    if (timersRef.current.pushDelay) clearTimeout(timersRef.current.pushDelay);

    if (timersRef.current.aviso) clearTimeout(timersRef.current.aviso);

    if (timersRef.current.reconnect) clearInterval(timersRef.current.reconnect);

    if (onCompleteDebounceRef.current) clearTimeout(onCompleteDebounceRef.current);

    timersRef.current = { push: null, aviso: null, boot: null, pushDelay: null, reconnect: null };

  };



  const startTimers = () => {

    clearTimers();

    if (!habilitado || rol !== 'COBRADOR' || !appActiveRef.current) return;



    timersRef.current.boot = setTimeout(async () => {

      await subirPendientes();

      const res = await aplicarCorreccionesAdminDesdeNube(usuario.id, { forzar: true });

      if (

        res.success &&

        ((res.anulaciones || 0) > 0 || (res.aplicados || 0) > 0 || (res.correccionesAdmin || 0) > 0)

      ) {

        setUltimoSync(new Date().toISOString());

        invocarOnCompleteDebounced();

      }

      await revisarCorreccionesAdmin();

    }, 1500);



    programarPushInterval();

    timersRef.current.reconnect = setInterval(() => {
      void gestionarPollReconexion();
    }, RECONNECT_POLL_MS);



    const scheduleAviso = () => {

      timersRef.current.aviso = setTimeout(() => {

        void revisarCorreccionesAdmin().finally(() => {

          if (appActiveRef.current && habilitado && rol === 'COBRADOR') {

            scheduleAviso();

          }

        });

      }, avisoIntervalRef.current);

    };

    scheduleAviso();

  };



  useEffect(() => {

    if (!habilitado || rol !== 'COBRADOR') return;



    startTimers();



    const sub = AppState.addEventListener('change', (state) => {

      appActiveRef.current = state === 'active';

      if (state === 'active') {

        startTimers();

        void (async () => {

          await subirPendientes();

          const res = await aplicarCorreccionesAdminDesdeNube(usuario.id, { forzar: true });

          if (

            res.success &&

            ((res.anulaciones || 0) > 0 || (res.aplicados || 0) > 0 || (res.correccionesAdmin || 0) > 0)

          ) {

            setUltimoSync(new Date().toISOString());

            invocarOnCompleteDebounced();

          }

          await revisarCorreccionesAdmin();

        })();

      } else {

        clearTimers();

      }

    });



    return () => {

      clearTimers();

      sub.remove();

    };

  }, [rol, usuario?.id, habilitado]);



  return {

    sincronizarAhora: () => subirPendientes({ recargar: true }),

    aplicarCorreccionesAhora: () => revisarCorreccionesAdmin(),

  };

}


