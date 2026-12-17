import React from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { goBackOr, RUTAS } from '../../src/utils/navigation';
import { AcercaDe } from '../../src/components/AcercaDe';
import { ScreenHeader } from '../../src/components/ui';
import { COLORS } from '../../src/constants/theme';

export default function AcercaDeAdminScreen() {
  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.content}>
        <ScreenHeader
          titulo="Acerca de"
          subtitulo="Credi Crece"
          onBack={() => goBackOr(RUTAS.adminHome)}
        />
        <AcercaDe mostrarEncabezado={false} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bgScreen },
  content: { padding: 20, paddingBottom: 40 },
});
