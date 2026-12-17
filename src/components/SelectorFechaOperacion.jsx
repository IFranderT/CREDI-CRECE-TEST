import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import NavegadorFecha from './NavegadorFecha';
import { FaIcon } from './ui';
import { COLORS } from '../constants/theme';
import { hoyISO } from '../utils/fechasNav';

/**
 * Solo admin: elige el día del cobro / renovación / crédito nuevo.
 * Por defecto hoy; no permite fechas futuras.
 */
export default function SelectorFechaOperacion({ fecha, onChange, label = 'Fecha de la operación' }) {
  const hoy = hoyISO();
  const valor = fecha || hoy;
  const esPasado = valor < hoy;

  return (
    <View style={styles.wrap}>
      <View style={styles.head}>
        <FaIcon name="calendar-alt" size={14} color={COLORS.primary} />
        <Text style={styles.label}>{label}</Text>
      </View>
      <NavegadorFecha fecha={valor} onChange={onChange} maxFecha={hoy} />
      {esPasado ? (
        <View style={styles.warn}>
          <FaIcon name="exclamation-triangle" size={12} color="#b45309" />
          <Text style={styles.warnTxt}>
            Se registrará con fecha {valor} (día pasado). El cobro irá a la caja del cobrador de ese día.
          </Text>
        </View>
      ) : (
        <Text style={styles.hint}>Puede cambiar a un día anterior si está cargando operaciones atrasadas.</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    marginVertical: 10,
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#f0fdfa',
    borderWidth: 1,
    borderColor: '#99f6e4',
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  label: { fontSize: 13, fontWeight: '700', color: COLORS.text },
  hint: { marginTop: 8, fontSize: 11, color: COLORS.textMuted, lineHeight: 15 },
  warn: {
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    backgroundColor: '#fffbeb',
    borderRadius: 8,
    padding: 8,
  },
  warnTxt: { flex: 1, fontSize: 11, color: '#92400e', lineHeight: 15 },
});
