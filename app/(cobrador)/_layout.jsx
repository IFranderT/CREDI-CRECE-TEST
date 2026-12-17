import { useEffect, useRef } from 'react';
import { Tabs, router } from 'expo-router';
import TabBarIcon from '../../src/components/TabBarIcon';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuthStore } from '../../src/store/useAuthStore';
import { initDB } from '../../src/database/db';
import { refrescarDatosCobrador } from '../../src/services/cobradorEngine';
import { operaComoCobrador, esAdminCampo } from '../../src/utils/rolOperativo';
import {
  iniciarSeguimientoGpsCobrador,
  detenerSeguimientoGpsCobrador,
} from '../../src/utils/gpsCacheCobrador';

import { COLORS } from '../../src/constants/theme';

const hidden = { href: null };

export default function CobradorLayout() {
  const { rol, usuario } = useAuthStore();
  const insets = useSafeAreaInsets();
  const tabPad = Math.max(insets.bottom, 10);
  const sesionSyncRef = useRef(false);
  const usuarioSyncRef = useRef(null);

  useEffect(() => {
    if (!rol) router.replace('/(auth)');
    else if (!operaComoCobrador(rol)) router.replace('/(auth)');
  }, [rol]);

  useEffect(() => {
    if (!operaComoCobrador(rol) || esAdminCampo(rol)) return;
    void iniciarSeguimientoGpsCobrador();
    return () => detenerSeguimientoGpsCobrador();
  }, [rol]);

  useEffect(() => {
    if (!operaComoCobrador(rol) || !usuario?.id) return;
    if (sesionSyncRef.current && usuarioSyncRef.current === usuario.id) return;
    sesionSyncRef.current = true;
    usuarioSyncRef.current = usuario.id;
    if (esAdminCampo(rol)) return;
    void (async () => {
      try {
        await initDB();
        await refrescarDatosCobrador(usuario.id, {
          forzar: false,
          minIntervalMs: 120000,
        });
      } catch (e) {
        console.warn('[sync inicio]', e?.message || e);
      }
    })();
  }, [rol, usuario?.id]);

  useEffect(() => {
    if (!rol) {
      sesionSyncRef.current = false;
      usuarioSyncRef.current = null;
    }
  }, [rol]);

  if (!rol || !operaComoCobrador(rol)) return null;

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: COLORS.primary,
        tabBarInactiveTintColor: '#94a3b8',
        tabBarStyle: {
          borderTopColor: '#e2e8f0',
          paddingTop: 4,
          paddingBottom: tabPad,
          height: 50 + tabPad,
        },
        tabBarIconStyle: { marginTop: -10 },
        tabBarLabelStyle: { fontSize: 11, fontWeight: '700', marginBottom: 2, marginTop: -2 },
      }}
    >
      <Tabs.Screen
        name="ruta-diaria"
        options={{
          title: 'Ruta',
          tabBarIcon: ({ color }) => <TabBarIcon name="route" color={color} />,
        }}
      />
      <Tabs.Screen
        name="creditos"
        options={{
          title: 'Creditos',
          tabBarIcon: ({ color }) => <TabBarIcon name="hand-holding-usd" color={color} />,
        }}
      />
      <Tabs.Screen
        name="cuenta"
        options={{
          title: 'Mi cuenta',
          tabBarIcon: ({ color }) => <TabBarIcon name="user-cog" color={color} />,
        }}
      />
      <Tabs.Screen name="mapa-ruta" options={hidden} />
      <Tabs.Screen name="nuevo-cliente" options={hidden} />
      <Tabs.Screen name="nuevo-prestamo" options={hidden} />
      <Tabs.Screen name="renovar-prestamo" options={hidden} />
      <Tabs.Screen name="cliente" options={hidden} />
      <Tabs.Screen name="cierre-caja" options={hidden} />
      <Tabs.Screen name="entregas-pendientes" options={hidden} />
      <Tabs.Screen name="prorrogas" options={hidden} />
      <Tabs.Screen name="cobros-historial" options={hidden} />
    </Tabs>
  );
}
