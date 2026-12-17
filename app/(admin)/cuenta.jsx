import React from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import { goBackOr, RUTAS } from '../../src/utils/navigation';
import { useAuthStore } from '../../src/store/useAuthStore';
import { CambioPasswordForm } from '../../src/components/CambioPasswordForm';
import PanelNotificacionesAdmin from '../../src/components/PanelNotificacionesAdmin';
import { ScreenHeader } from '../../src/components/ui';
import { COLORS } from '../../src/constants/theme';

export default function CuentaAdminScreen() {
  const { obligatorio } = useLocalSearchParams();
  const { usuario } = useAuthStore();
  const esObligatorio = obligatorio === '1';

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <ScreenHeader
          titulo="Mi cuenta"
          subtitulo={usuario?.email}
          onBack={esObligatorio ? undefined : () => goBackOr(RUTAS.adminHome)}
        />
        <PanelNotificacionesAdmin />
        <CambioPasswordForm
          email={usuario?.email}
          aviso={esObligatorio ? {
            titulo: 'Actualice su contraseña',
            texto: 'Por seguridad, defina una contraseña personal antes de continuar usando el panel de administración.',
          } : null}
          onSuccess={() => router.replace('/(admin)/dashboard')}
        />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bgScreen },
  content: { padding: 20, paddingBottom: 40 },
});
