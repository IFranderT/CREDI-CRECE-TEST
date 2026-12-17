import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  Modal,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
} from 'react-native';
import SelectorFrecuenciaCobro from './SelectorFrecuenciaCobro';
import { PrimaryButton, FaIcon } from './ui';
import { COLORS, fmt } from '../constants/theme';
import {
  etiquetaFrecuencia,
  resolverFrecuenciaCobro,
  TIPO_SEMANAL,
  TIPO_DIAS_MES,
  FRECUENCIA_DEFAULT,
} from '../utils/frecuenciaCobro';

export default function ModalEditarFrecuenciaCobro({
  visible,
  prestamo,
  onClose,
  onGuardar,
  guardando = false,
}) {
  const [tipo, setTipo] = useState(TIPO_SEMANAL);
  const [diasEdit, setDiasEdit] = useState(FRECUENCIA_DEFAULT);
  const [diasMes, setDiasMes] = useState([15, 30]);

  useEffect(() => {
    if (!visible || !prestamo) return;
    const r = resolverFrecuenciaCobro({
      periodicidad: prestamo.periodicidad,
      dias_de_cobro: prestamo.dias_de_cobro,
    });
    setTipo(r.tipo);
    setDiasEdit(r.diasSemana.length ? r.diasSemana : FRECUENCIA_DEFAULT);
    setDiasMes(r.diasMes.length ? r.diasMes : [15, 30]);
  }, [visible, prestamo?.id, prestamo?.dias_de_cobro, prestamo?.periodicidad]);

  if (!prestamo) return null;

  const payload =
    tipo === TIPO_DIAS_MES
      ? { tipo_frecuencia: TIPO_DIAS_MES, dias_de_cobro: diasMes, dias_mes: diasMes }
      : { tipo_frecuencia: TIPO_SEMANAL, dias_de_cobro: diasEdit };

  const valido =
    tipo === TIPO_DIAS_MES ? diasMes.length > 0 : diasEdit.length > 0;

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <TouchableOpacity style={styles.backdrop} activeOpacity={1} onPress={onClose} />
        <View style={styles.box}>
          <View style={styles.handle} />
          <ScrollView
            keyboardShouldPersistTaps="handled"
            automaticallyAdjustKeyboardInsets
            contentContainerStyle={styles.scrollContent}
          >
            <View style={styles.headerRow}>
              <Text style={styles.title}>Días de cobro</Text>
              <TouchableOpacity onPress={onClose} hitSlop={12} accessibilityLabel="Cerrar">
                <FaIcon name="times" size={22} color={COLORS.textMuted} />
              </TouchableOpacity>
            </View>
            <Text style={styles.sub}>{prestamo.nombre_completo}</Text>
            <Text style={styles.meta}>
              Saldo: {fmt(prestamo.saldo_pendiente)} · Actual:{' '}
              {etiquetaFrecuencia({
                periodicidad: prestamo.periodicidad,
                dias_de_cobro: prestamo.dias_de_cobro,
              })}
            </Text>
            <Text style={styles.nota}>
              Solo el administrador puede cambiar la frecuencia después de creado el préstamo.
            </Text>

            <SelectorFrecuenciaCobro
              tipo={tipo}
              dias={diasEdit}
              diasMes={diasMes}
              titulo="Nueva frecuencia"
              onChange={(next) => {
                setTipo(next.tipo || TIPO_SEMANAL);
                setDiasEdit(next.dias || FRECUENCIA_DEFAULT);
                setDiasMes(next.diasMes || [15, 30]);
              }}
            />

            <PrimaryButton
              title={guardando ? 'Guardando…' : 'Guardar en nube'}
              icon="save"
              onPress={() => onGuardar(payload)}
              disabled={guardando || !valido}
            />
            {guardando ? (
              <ActivityIndicator color={COLORS.primary} style={{ marginTop: 12 }} />
            ) : null}
            <TouchableOpacity onPress={onClose} style={styles.cancel} disabled={guardando}>
              <Text style={styles.cancelTxt}>Cancelar</Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(15,23,42,0.45)' },
  backdrop: { ...StyleSheet.absoluteFillObject },
  box: {
    backgroundColor: COLORS.white,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '92%',
    paddingBottom: 24,
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#cbd5e1',
    marginTop: 10,
    marginBottom: 6,
  },
  scrollContent: { padding: 20, paddingBottom: 40 },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  title: { fontSize: 20, fontWeight: '800', color: COLORS.text },
  sub: { fontSize: 15, fontWeight: '700', color: COLORS.primary, marginBottom: 4 },
  meta: { fontSize: 13, color: COLORS.textMuted, marginBottom: 8 },
  nota: { fontSize: 12, color: '#b45309', marginBottom: 8, lineHeight: 16 },
  cancel: { alignItems: 'center', marginTop: 16, padding: 8 },
  cancelTxt: { color: COLORS.textMuted, fontWeight: '700' },
});
