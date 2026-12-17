import React, { useMemo, useState, useEffect } from 'react';
import { Modal, View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { FaIcon, PrimaryButton } from './ui';
import { COLORS } from '../constants/theme';

const DIAS = ['Lu', 'Ma', 'Mi', 'Ju', 'Vi', 'Sa', 'Do'];
const MESES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

const parseISO = (iso) => {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return new Date();
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
};

const toISO = (d) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

/** Calendario mensual puro JS (sin módulo nativo — sirve en OTA). */
export default function ModalCalendarioFecha({
  visible,
  titulo = 'Elegir fecha',
  valor,
  minFecha,
  onClose,
  onSelect,
}) {
  const inicial = parseISO(valor);
  const [cursor, setCursor] = useState(() => new Date(inicial.getFullYear(), inicial.getMonth(), 1));
  const [sel, setSel] = useState(toISO(inicial));

  useEffect(() => {
    if (!visible) return;
    const d = parseISO(valor);
    setCursor(new Date(d.getFullYear(), d.getMonth(), 1));
    setSel(toISO(d));
  }, [visible, valor]);

  const celdas = useMemo(() => {
    const y = cursor.getFullYear();
    const m = cursor.getMonth();
    const primero = new Date(y, m, 1);
    // Lunes = 0 … Domingo = 6
    const offset = (primero.getDay() + 6) % 7;
    const diasMes = new Date(y, m + 1, 0).getDate();
    const out = [];
    for (let i = 0; i < offset; i += 1) out.push(null);
    for (let d = 1; d <= diasMes; d += 1) out.push(new Date(y, m, d));
    while (out.length % 7 !== 0) out.push(null);
    return out;
  }, [cursor]);

  const min = minFecha ? String(minFecha).slice(0, 10) : null;

  const prevMes = () => setCursor((c) => new Date(c.getFullYear(), c.getMonth() - 1, 1));
  const nextMes = () => setCursor((c) => new Date(c.getFullYear(), c.getMonth() + 1, 1));

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={styles.sheet}>
          <View style={styles.head}>
            <Text style={styles.titulo}>{titulo}</Text>
            <TouchableOpacity onPress={onClose} hitSlop={12}>
              <FaIcon name="times" size={18} color={COLORS.textMuted} />
            </TouchableOpacity>
          </View>

          <View style={styles.nav}>
            <TouchableOpacity onPress={prevMes} style={styles.navBtn} hitSlop={8}>
              <FaIcon name="chevron-left" size={16} color={COLORS.primary} />
            </TouchableOpacity>
            <Text style={styles.mesLabel}>
              {MESES[cursor.getMonth()]} {cursor.getFullYear()}
            </Text>
            <TouchableOpacity onPress={nextMes} style={styles.navBtn} hitSlop={8}>
              <FaIcon name="chevron-right" size={16} color={COLORS.primary} />
            </TouchableOpacity>
          </View>

          <View style={styles.weekRow}>
            {DIAS.map((d) => (
              <Text key={d} style={styles.weekDay}>
                {d}
              </Text>
            ))}
          </View>

          <View style={styles.grid}>
            {celdas.map((d, i) => {
              if (!d) return <View key={`e-${i}`} style={styles.cell} />;
              const iso = toISO(d);
              const disabled = min && iso < min;
              const activo = iso === sel;
              return (
                <TouchableOpacity
                  key={iso}
                  style={[styles.cell, activo && styles.cellActivo, disabled && styles.cellOff]}
                  disabled={disabled}
                  onPress={() => setSel(iso)}
                >
                  <Text
                    style={[
                      styles.cellTxt,
                      activo && styles.cellTxtActivo,
                      disabled && styles.cellTxtOff,
                    ]}
                  >
                    {d.getDate()}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <Text style={styles.selHint}>Fecha: {sel}</Text>
          <PrimaryButton
            title="Usar esta fecha"
            icon="check"
            onPress={() => {
              onSelect?.(sel);
              onClose?.();
            }}
          />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: COLORS.white || '#fff',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    padding: 20,
    paddingBottom: 28,
  },
  head: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  titulo: { fontSize: 18, fontWeight: '800', color: COLORS.text || '#0f172a' },
  nav: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  navBtn: { padding: 8 },
  mesLabel: { fontSize: 16, fontWeight: '700', color: COLORS.text || '#0f172a' },
  weekRow: { flexDirection: 'row', marginBottom: 4 },
  weekDay: {
    flex: 1,
    textAlign: 'center',
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.textMuted || '#64748b',
  },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: {
    width: '14.28%',
    aspectRatio: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
  },
  cellActivo: { backgroundColor: '#0f766e' },
  cellOff: { opacity: 0.35 },
  cellTxt: { fontSize: 14, fontWeight: '600', color: '#0f172a' },
  cellTxtActivo: { color: '#fff' },
  cellTxtOff: { color: '#94a3b8' },
  selHint: {
    textAlign: 'center',
    marginVertical: 10,
    fontSize: 13,
    fontWeight: '600',
    color: '#0f766e',
  },
});
