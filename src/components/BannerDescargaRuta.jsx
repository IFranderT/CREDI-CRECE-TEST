import React from 'react';
import { View, Text, ActivityIndicator, StyleSheet } from 'react-native';
import { FaIcon } from './ui';
import { COLORS } from '../constants/theme';

/** Banner visible mientras se descarga la ruta y clientes del cobrador. */
export function BannerDescargaRuta({ mensaje, compact = false }) {
  if (!mensaje) return null;
  return (
    <View style={[styles.wrap, compact && styles.wrapCompact]}>
      <ActivityIndicator size="small" color={COLORS.primary} />
      <FaIcon name="route" size={compact ? 14 : 16} color={COLORS.primary} />
      <View style={styles.textCol}>
        <Text style={[styles.titulo, compact && styles.tituloCompact]}>Descargando ruta</Text>
        <Text style={[styles.sub, compact && styles.subCompact]} numberOfLines={2}>
          {mensaje}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: 16,
    marginTop: 8,
    marginBottom: 4,
    padding: 14,
    borderRadius: 12,
    backgroundColor: '#ecfdf5',
    borderWidth: 1,
    borderColor: '#99f6e4',
  },
  wrapCompact: {
    marginHorizontal: 0,
    marginTop: 0,
    padding: 10,
  },
  textCol: { flex: 1 },
  titulo: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0f766e',
  },
  tituloCompact: { fontSize: 13 },
  sub: {
    fontSize: 12,
    color: COLORS.textMuted,
    marginTop: 2,
  },
  subCompact: { fontSize: 11 },
});
