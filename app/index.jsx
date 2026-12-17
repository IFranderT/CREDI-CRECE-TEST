import { useEffect, useState } from 'react';
import { View, ActivityIndicator, StyleSheet } from 'react-native';
import { Redirect } from 'expo-router';
import { useAuthStore } from '../src/store/useAuthStore';
import { useLicenciaStore } from '../src/store/useLicenciaStore';
import { COLORS } from '../src/constants/theme';
import { esAdminPanel } from '../src/utils/rolOperativo';

export default function Index() {
  const { rol } = useAuthStore();
  const { revisado, activo, cargando, revisar } = useLicenciaStore();
  const [authListo, setAuthListo] = useState(() => useAuthStore.persist?.hasHydrated?.() ?? false);

  useEffect(() => {
    if (authListo) return;
    const unsub = useAuthStore.persist?.onFinishHydration?.(() => setAuthListo(true));
    return () => unsub?.();
  }, [authListo]);

  useEffect(() => {
    if (!authListo || revisado) return;
    void revisar();
  }, [authListo, revisado, revisar]);

  if (!authListo || cargando || !revisado) {
    return (
      <View style={styles.centro}>
        <ActivityIndicator size="large" color={COLORS.primary} />
      </View>
    );
  }

  if (!activo) {
    return <Redirect href="/activacion" />;
  }

  if (esAdminPanel(rol)) return <Redirect href="/(admin)/dashboard" />;
  if (rol === 'COBRADOR') return <Redirect href="/(cobrador)/ruta-diaria" />;
  if (rol === 'CONTADOR') return <Redirect href="/(contador)/reportes" />;
  return <Redirect href="/(auth)" />;
}

const styles = StyleSheet.create({
  centro: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: COLORS.bgScreen },
});
