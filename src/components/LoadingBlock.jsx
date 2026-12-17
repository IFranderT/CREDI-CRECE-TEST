import React from 'react';
import { View, ActivityIndicator, Text, StyleSheet } from 'react-native';
import { COLORS } from '../constants/theme';

/** Indicador de carga reutilizable (evita pantalla “pegada”). */
export default function LoadingBlock({ mensaje = 'Cargando...', style }) {
  return (
    <View style={[styles.wrap, style]}>
      <ActivityIndicator size="large" color={COLORS.primary} />
      {mensaje ? <Text style={styles.txt}>{mensaje}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', justifyContent: 'center', paddingVertical: 32, gap: 12 },
  txt: { fontSize: 14, color: COLORS.textMuted, fontWeight: '600' },
});
