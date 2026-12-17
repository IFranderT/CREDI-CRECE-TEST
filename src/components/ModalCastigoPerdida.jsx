import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  Modal,
  TouchableOpacity,
  StyleSheet,
  TextInput,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  Alert,
} from 'react-native';
import { PrimaryButton, FaIcon } from './ui';
import { COLORS, fmt } from '../constants/theme';
import { MOTIVOS_CASTIGO_PERDIDA } from '../constants/estadosPrestamo';

export default function ModalCastigoPerdida({
  visible,
  item,
  onClose,
  onConfirmar,
  procesando = false,
}) {
  const [motivo, setMotivo] = useState('');

  useEffect(() => {
    if (visible) setMotivo('');
  }, [visible, item?.prestamo_id]);

  if (!item) return null;

  const confirmar = () => {
    const motivoFinal = motivo.trim();
    if (motivoFinal.length < 3) {
      return Alert.alert('Motivo requerido', 'Indique el motivo del castigo (mínimo 3 caracteres).');
    }
    Alert.alert(
      'Confirmar castigo a pérdida',
      `${item.nombre_completo}\nSaldo: ${fmt(item.saldo_pendiente)}\n\nEsta acción quita el saldo de cartera activa y no se puede deshacer desde la app.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Castigar',
          style: 'destructive',
          onPress: () => onConfirmar?.({ motivo: motivoFinal }),
        },
      ]
    );
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={styles.titulo}>Castigar a pérdida</Text>
              <Text style={styles.sub}>{item.nombre_completo}</Text>
            </View>
            <TouchableOpacity onPress={onClose} hitSlop={12} disabled={procesando}>
              <FaIcon name="times" size={22} color={COLORS.textMuted} />
            </TouchableOpacity>
          </View>

          <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <View style={styles.bloque}>
              <Text style={styles.bloqueTitulo}>Situación del crédito</Text>
              <Text style={styles.linea}>Cédula: {item.cedula}</Text>
              <Text style={styles.linea}>Cobrador: {item.cobrador || '—'}</Text>
              <Text style={styles.linea}>Saldo a castigar: {fmt(item.saldo_pendiente)}</Text>
              <Text style={styles.linea}>Pagado acumulado: {fmt(item.total_pagos)}</Text>
              <Text style={styles.linea}>Venció: {item.fecha_vencimiento || '—'}</Text>
              <Text style={styles.alerta}>
                {item.dias_vencido ?? 0} días vencido — el saldo sale de cartera activa
              </Text>
            </View>

            <Text style={styles.label}>Motivo del castigo</Text>
            <View style={styles.chips}>
              {MOTIVOS_CASTIGO_PERDIDA.map((m) => (
                <TouchableOpacity
                  key={m}
                  style={[styles.chip, motivo === m && styles.chipOn]}
                  onPress={() => setMotivo(m)}
                >
                  <Text style={[styles.chipTxt, motivo === m && styles.chipTxtOn]}>{m}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <TextInput
              style={styles.input}
              placeholder="Detalle adicional (opcional si eligió motivo)"
              value={motivo}
              onChangeText={setMotivo}
              multiline
            />

            <PrimaryButton
              title={procesando ? 'Procesando…' : 'Confirmar castigo'}
              icon="ban"
              onPress={confirmar}
              color={COLORS.danger}
              disabled={procesando}
            />
            <TouchableOpacity style={styles.cancelar} onPress={onClose} disabled={procesando}>
              <Text style={styles.cancelarTxt}>Cancelar</Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: COLORS.bgScreen,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '92%',
    padding: 20,
    paddingBottom: 28,
    borderTopWidth: 3,
    borderTopColor: COLORS.danger,
  },
  header: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: 16, gap: 12 },
  titulo: { fontSize: 18, fontWeight: '800', color: COLORS.danger },
  sub: { fontSize: 13, color: COLORS.textMuted, marginTop: 4 },
  bloque: {
    backgroundColor: COLORS.white,
    borderRadius: 14,
    padding: 14,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#fecaca',
    gap: 6,
  },
  bloqueTitulo: { fontWeight: '800', color: COLORS.danger, marginBottom: 4 },
  linea: { fontSize: 14, color: COLORS.text },
  alerta: {
    fontSize: 12,
    color: COLORS.danger,
    backgroundColor: '#fef2f2',
    padding: 10,
    borderRadius: 8,
    marginTop: 4,
    lineHeight: 18,
    fontWeight: '600',
  },
  label: { fontWeight: '700', color: COLORS.textMuted, marginBottom: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 10 },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: '#f1f5f9',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  chipOn: { backgroundColor: '#fef2f2', borderColor: COLORS.danger },
  chipTxt: { fontSize: 11, color: COLORS.textMuted, fontWeight: '600' },
  chipTxtOn: { color: COLORS.danger },
  input: {
    backgroundColor: COLORS.white,
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    fontSize: 15,
    color: COLORS.text,
    minHeight: 72,
    textAlignVertical: 'top',
    marginBottom: 16,
  },
  cancelar: { alignItems: 'center', paddingVertical: 14 },
  cancelarTxt: { color: COLORS.textMuted, fontWeight: '600' },
});
