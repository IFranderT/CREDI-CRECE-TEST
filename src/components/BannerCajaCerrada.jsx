import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { FaIcon } from './ui';
import { COLORS, fmt } from '../constants/theme';

/** Banner visible cuando el cobrador ya cerró caja hoy. */
export default function BannerCajaCerrada({ cierre, compact = false }) {
  if (!cierre) return null;
  const monto = cierre.monto_efectivo ?? cierre.monto_total ?? 0;
  const trans = cierre.transacciones ?? 0;

  return (
    <View style={[styles.wrap, compact && styles.wrapCompact]}>
      <View style={styles.iconCircle}>
        <FaIcon name="lock" size={compact ? 16 : 20} color={COLORS.success} />
      </View>
      <View style={styles.body}>
        <Text style={[styles.titulo, compact && styles.tituloCompact]}>Caja cerrada hoy</Text>
        <Text style={styles.sub} numberOfLines={2}>
          Arqueo {fmt(monto)} · {trans} transacción{trans === 1 ? '' : 'es'}
        </Text>
        {!compact ? (
          <Text style={styles.hint}>Jornada finalizada. No puede volver a cerrar caja hoy.</Text>
        ) : null}
      </View>
      <FaIcon name="check-circle" size={compact ? 20 : 24} color={COLORS.success} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: COLORS.successBg,
    borderRadius: 16,
    padding: 16,
    marginBottom: 16,
    borderWidth: 2,
    borderColor: '#86efac',
  },
  wrapCompact: {
    padding: 14,
    marginTop: 8,
    marginBottom: 0,
  },
  iconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#86efac',
  },
  body: { flex: 1 },
  titulo: { fontSize: 17, fontWeight: '800', color: '#15803d' },
  tituloCompact: { fontSize: 15 },
  sub: { fontSize: 14, fontWeight: '700', color: COLORS.text, marginTop: 4 },
  hint: { fontSize: 12, color: COLORS.textMuted, marginTop: 6, fontWeight: '600' },
});
