import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { adminGetAvisosCobros } from '../services/adminCloud';
import { notificarAdminCobroRecibido, registrarPushTokenAdmin } from '../services/notificaciones';

const STORAGE_ULTIMO_AVISO = 'admin_ultimo_aviso_cobro_at';
/** Poll de avisos admin — 2 min (ahorra invocaciones Vercel vs 45 s). */
const POLL_MS = 120000;

export function useAvisosCobrosAdmin(habilitado = true) {
  const vistosRef = useRef(new Set());
  const busyRef = useRef(false);
  const timerRef = useRef(null);

  useEffect(() => {
    if (!habilitado) return;

    const revisar = async () => {
      if (busyRef.current || AppState.currentState !== 'active') return;
      busyRef.current = true;
      try {
        await registrarPushTokenAdmin();
        const desde =
          (await AsyncStorage.getItem(STORAGE_ULTIMO_AVISO)) ||
          new Date(Date.now() - 3600000).toISOString();
        const res = await adminGetAvisosCobros({ desde });
        if (!res?.success || !res.cobros?.length) return;

        const nuevos = res.cobros.filter((c) => c.id && !vistosRef.current.has(c.id));
        if (!nuevos.length) return;

        for (const c of nuevos) vistosRef.current.add(c.id);

        const total = nuevos.reduce((s, c) => s + Number(c.monto_pagado || 0), 0);
        const ultimo = nuevos[0];
        await notificarAdminCobroRecibido({
          cobradorNombre: ultimo.cobrador_nombre,
          clienteNombre: ultimo.cliente_nombre,
          monto: total,
          cantidad: nuevos.length,
        });

        const maxFecha = nuevos.reduce((max, c) => {
          const t = new Date(c.fecha_pago).toISOString();
          return t > max ? t : max;
        }, desde);
        await AsyncStorage.setItem(STORAGE_ULTIMO_AVISO, maxFecha);
      } catch (e) {
        console.warn('[avisos cobros admin]', e?.message || e);
      } finally {
        busyRef.current = false;
      }
    };

    void revisar();
    timerRef.current = setInterval(() => void revisar(), POLL_MS);

    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void revisar();
    });

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      sub.remove();
    };
  }, [habilitado]);
}
