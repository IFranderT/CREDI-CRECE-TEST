import React, { useMemo } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ScrollView } from 'react-native';
import { FaIcon } from './ui';
import { COLORS, SHADOW } from '../constants/theme';
import { hoyISO, addDaysISO, fmtFechaLarga, fmtDiaChip } from '../utils/fechasNav';

export { hoyISO, addDaysISO, fmtFechaLarga };

export default function NavegadorFecha({ fecha, onChange, maxFecha }) {
  const hoy = hoyISO();
  const max = maxFecha || hoy;
  const esHoy = fecha === hoy;
  const puedeSiguiente = fecha < max;

  const ultimos7 = useMemo(() => {
    // Siempre anclar al día máximo (hoy) para que "hoy" no desaparezca
    // si el usuario quedó mirando un día anterior.
    return Array.from({ length: 7 }, (_, i) => addDaysISO(max, i - 6));
  }, [max]);

  return (
    <View style={styles.wrap}>
      <View style={styles.barra}>
        <TouchableOpacity
          style={styles.flecha}
          onPress={() => onChange(addDaysISO(fecha, -1))}
          accessibilityLabel="Día anterior"
        >
          <FaIcon name="chevron-left" size={16} color={COLORS.primary} />
        </TouchableOpacity>

        <View style={styles.centro}>
          <Text style={styles.fechaTxt} numberOfLines={2}>
            {fmtFechaLarga(fecha)}
          </Text>
          {esHoy ? (
            <View style={styles.hoyBadge}>
              <Text style={styles.hoyBadgeTxt}>Hoy</Text>
            </View>
          ) : (
            <TouchableOpacity style={styles.btnHoy} onPress={() => onChange(hoy)}>
              <FaIcon name="calendar-day" size={12} color={COLORS.primary} />
              <Text style={styles.btnHoyTxt}>Ir a hoy</Text>
            </TouchableOpacity>
          )}
        </View>

        <TouchableOpacity
          style={[styles.flecha, !puedeSiguiente && styles.flechaDisabled]}
          onPress={() => puedeSiguiente && onChange(addDaysISO(fecha, 1))}
          disabled={!puedeSiguiente}
          accessibilityLabel="Día siguiente"
        >
          <FaIcon
            name="chevron-right"
            size={16}
            color={puedeSiguiente ? COLORS.primary : COLORS.textLight}
          />
        </TouchableOpacity>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsRow}>
        {ultimos7.map((dia) => {
          const activo = dia === fecha;
          const esHoyChip = dia === hoy;
          const { sem, num } = fmtDiaChip(dia);
          return (
            <TouchableOpacity
              key={dia}
              style={[styles.chip, activo && styles.chipActivo]}
              onPress={() => onChange(dia > max ? max : dia)}
            >
              <Text style={[styles.chipSem, activo && styles.chipTxtActivo]}>{sem}</Text>
              <Text style={[styles.chipNum, activo && styles.chipTxtActivo]}>{num}</Text>
              {esHoyChip && !activo ? <View style={styles.chipDot} /> : null}
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    backgroundColor: COLORS.white,
    borderRadius: 18,
    padding: 14,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    ...SHADOW,
  },
  barra: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flecha: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: '#eff6ff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  flechaDisabled: { backgroundColor: '#f1f5f9', opacity: 0.6 },
  centro: { flex: 1, alignItems: 'center', paddingHorizontal: 4 },
  fechaTxt: { fontSize: 15, fontWeight: '800', color: COLORS.text, textAlign: 'center', lineHeight: 20 },
  hoyBadge: {
    marginTop: 6,
    backgroundColor: COLORS.successBg,
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 10,
  },
  hoyBadgeTxt: { fontSize: 10, fontWeight: '800', color: COLORS.success },
  btnHoy: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
    backgroundColor: '#eff6ff',
  },
  btnHoyTxt: { fontSize: 11, fontWeight: '700', color: COLORS.primary },
  chipsRow: { gap: 8, paddingTop: 14, paddingHorizontal: 2 },
  chip: {
    width: 48,
    alignItems: 'center',
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  chipActivo: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  chipSem: { fontSize: 10, fontWeight: '700', color: COLORS.textMuted, textTransform: 'capitalize' },
  chipNum: { fontSize: 16, fontWeight: '900', color: COLORS.text, marginTop: 2 },
  chipTxtActivo: { color: '#fff' },
  chipDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: COLORS.success, marginTop: 4 },
});
