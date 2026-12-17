import { useCallback, useRef } from 'react';
import { useFocusEffect } from 'expo-router';
import { initDB } from '../database/db';
import { refrescarDatosCobrador, contarPendientesCobrador } from '../services/cobradorEngine';
import { useSyncStore } from '../store/useSyncStore';

/**
 * Actualiza datos del cobrador: muestra SQLite local al instante y sincroniza en segundo plano.
 */
export function useDatosCobrador(
  usuarioId,
  recargarLocal,
  {
    forzarAlEnfocar = false,
    admin = false,
    soloNube = false,
    syncEnFocus = true,
    minIntervalMs = 45000,
    localPrimero = true,
  } = {}
) {
  const datosVersion = useSyncStore((s) => s.datosVersion);
  const setPendientes = useSyncStore((s) => s.setPendientes);
  const syncBusyRef = useRef(false);

  const actualizarPendientes = useCallback(() => {
    if (soloNube) {
      setPendientes(0);
      return;
    }
    void contarPendientesCobrador(usuarioId)
      .then(setPendientes)
      .catch(() => {});
  }, [setPendientes, soloNube]);

  const actualizar = useCallback(
    async ({ forzar = false, soloLocal = false } = {}) => {
      if (!usuarioId) return;
      await initDB();

      if (soloNube) {
        await recargarLocal?.();
        setPendientes(0);
        return;
      }

      if (soloLocal || localPrimero) {
        await recargarLocal?.();
        actualizarPendientes();
        if (soloLocal) return;
      }

      if (!syncEnFocus && !forzar) return;
      if (syncBusyRef.current) return;

      syncBusyRef.current = true;
      try {
        const hizoSync = await refrescarDatosCobrador(usuarioId, {
          forzar,
          minIntervalMs: forzar ? 0 : minIntervalMs,
          admin,
        });
        if (hizoSync) {
          await recargarLocal?.();
          actualizarPendientes();
        }
      } finally {
        syncBusyRef.current = false;
      }
    },
    [usuarioId, recargarLocal, actualizarPendientes, admin, soloNube, syncEnFocus, minIntervalMs, localPrimero]
  );

  useFocusEffect(
    useCallback(() => {
      void actualizar({ forzar: forzarAlEnfocar }).catch((e) => {
        console.warn('[useDatosCobrador]', e?.message || e);
      });
    }, [actualizar, forzarAlEnfocar])
  );

  useFocusEffect(
    useCallback(() => {
      if (datosVersion === 0) return;
      void recargarLocal?.().catch((e) => {
        console.warn('[useDatosCobrador datosVersion]', e?.message || e);
      });
    }, [datosVersion, recargarLocal])
  );

  return { actualizar };
}
