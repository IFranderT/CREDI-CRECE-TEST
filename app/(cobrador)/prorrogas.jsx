import React from 'react';
import { SafeAreaView, StyleSheet, Text, View } from 'react-native';
import { ScreenHeader } from '../../src/components/ui';
import { RUTAS } from '../../src/utils/navigation';
import { COLORS } from '../../src/constants/theme';

export default function ProrrogasCobradorScreen() {
  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.content}>
        <ScreenHeader
          titulo="Prórrogas"
          subtitulo="Gestión exclusiva del administrador"
          backTo={RUTAS.cobradorCreditos}
        />
        <Text style={styles.mensaje}>
          Solo el administrador puede autorizar y registrar prórrogas.
        </Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bgScreen },
  content: { flex: 1, padding: 20 },
  mensaje: { color: COLORS.textMuted, fontSize: 15, lineHeight: 22 },
});
