import React, { useEffect, useMemo, useState } from 'react';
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
import { previewProrroga, resumirSituacionProrroga } from '../utils/prorrogas';
import { etiquetaFrecuencia } from '../utils/frecuenciaCobro';

export default function ModalProrroga({
  visible,
  prestamo,
  onClose,
  onAplicar,
  aplicando = false,
}) {
  const [semanasExtra, setSemanasExtra] = useState('4');

  useEffect(() => {
    if (visible) setSemanasExtra('4');
  }, [visible, prestamo?.id]);

  const situacion = useMemo(
    () => (prestamo ? resumirSituacionProrroga(prestamo) : null),
    [prestamo]
  );

  const extra = parseInt(semanasExtra, 10) || 0;
  const preview = useMemo(() => {
    if (!prestamo || extra < 1) return null;
    return previewProrroga(prestamo, extra);
  }, [prestamo, extra]);

  if (!prestamo) return null;

  const confirmar = async () => {
    if (!extra || extra < 1) {
      return Alert.alert('Semanas inválidas', 'Indique cuántas semanas de prórroga desea dar.');
    }
    await onAplicar?.({
      prestamo_id: prestamo.id,
      semanas_extra: extra,
      comentario: 'Prórroga — interés congelado, misma cuota',
    });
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
              <Text style={styles.titulo}>Prórroga de crédito</Text>
              <Text style={styles.sub}>{prestamo.nombre_completo}</Text>
            </View>
            <TouchableOpacity onPress={onClose} hitSlop={12}>
              <FaIcon name="times" size={22} color={COLORS.textMuted} />
            </TouchableOpacity>
          </View>

          <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <View style={styles.bloque}>
              <Text style={styles.bloqueTitulo}>Situación actual</Text>
              {situacion?.vencido ? (
                <Text style={styles.alerta}>
                  Crédito vencido — puede dar prórroga (más tiempo, misma cuota) para facilitar el
                  cobro. El administrador también puede negociar un perdón de saldo.
                </Text>
              ) : null}
              <Text style={styles.linea}>Saldo pendiente: {fmt(situacion?.saldoPendiente)}</Text>
              <Text style={styles.linea}>Cuota semanal: {fmt(situacion?.cuotaSemanal)}</Text>
              <Text style={styles.linea}>
                Por visita ({etiquetaFrecuencia(situacion?.dias)}): {fmt(situacion?.cuotaPorVisita)}
              </Text>
              <Text style={styles.linea}>Semanas restantes (aprox.): {situacion?.semanasRestantes}</Text>
              <Text style={styles.linea}>Vencimiento actual: {situacion?.vencimientoLabel}</Text>
              {Array.isArray(prestamo.historial_prorrogas) && prestamo.historial_prorrogas.length ? (
                <View style={styles.histBox}>
                  <Text style={styles.histTitulo}>
                    Prórrogas previas ({prestamo.prorrogas_count || prestamo.historial_prorrogas.length}
                    {prestamo.semanas_prorroga_total
                      ? ` · ${prestamo.semanas_prorroga_total} sem.`
                      : ''}
                    )
                  </Text>
                  {prestamo.historial_prorrogas.slice(0, 5).map((h) => (
                    <Text key={h.id || `${h.fecha_prorroga}-${h.semanas_extra}`} style={styles.histLine}>
                      · {h.fecha_prorroga || '—'} — +{h.semanas_extra} sem.
                      {h.comentario ? ` (${h.comentario})` : ''}
                    </Text>
                  ))}
                  {prestamo.historial_prorrogas.length > 5 ? (
                    <Text style={styles.histLine}>
                      … y {prestamo.historial_prorrogas.length - 5} más
                    </Text>
                  ) : null}
                </View>
              ) : null}
            </View>

            <Text style={styles.label}>Semanas de prórroga a agregar</Text>
            <TextInput
              style={styles.input}
              keyboardType="numeric"
              value={semanasExtra}
              onChangeText={setSemanasExtra}
              placeholder="Ej. 4"
            />

            {preview ? (
              <View style={styles.preview}>
                <Text style={styles.previewTitulo}>Con esta prórroga</Text>
                <Text style={styles.linea}>
                  Cuota por visita: {fmt(preview.cuotaPorVisita)} (sin cambio)
                </Text>
                <Text style={styles.linea}>Cuota semanal: {fmt(preview.cuotaSemanal)} (sin cambio)</Text>
                <Text style={styles.linea}>
                  Se agregan {preview.visitasAgregadas} visita(s) al calendario
                </Text>
                <Text style={styles.linea}>Nuevo plazo total: {preview.plazoTotalSemanas} semanas</Text>
                <Text style={styles.linea}>Nuevo vencimiento: {preview.nuevoVencimientoLabel}</Text>
                <Text style={styles.nota}>{preview.mensaje}</Text>
              </View>
            ) : null}

            <PrimaryButton
              title={aplicando ? 'Aplicando…' : 'Aplicar prórroga'}
              icon="calendar-plus"
              onPress={confirmar}
              color={COLORS.warning}
              disabled={aplicando || !preview}
            />
            <TouchableOpacity style={styles.cancelar} onPress={onClose}>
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
  },
  header: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: 16, gap: 12 },
  titulo: { fontSize: 18, fontWeight: '800', color: COLORS.text },
  sub: { fontSize: 13, color: COLORS.textMuted, marginTop: 4 },
  bloque: {
    backgroundColor: COLORS.white,
    borderRadius: 14,
    padding: 14,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 6,
  },
  bloqueTitulo: { fontWeight: '800', color: COLORS.primary, marginBottom: 4 },
  histBox: {
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    gap: 4,
  },
  histTitulo: { fontSize: 12, fontWeight: '800', color: '#92400e', marginBottom: 2 },
  histLine: { fontSize: 12, color: COLORS.textMuted, lineHeight: 18 },
  alerta: {
    fontSize: 12,
    color: '#b45309',
    backgroundColor: '#fffbeb',
    padding: 10,
    borderRadius: 8,
    marginBottom: 4,
    lineHeight: 18,
  },
  linea: { fontSize: 14, color: COLORS.text },
  label: { fontWeight: '700', color: COLORS.textMuted, marginBottom: 8 },
  input: {
    backgroundColor: COLORS.white,
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    fontSize: 16,
    color: COLORS.text,
    marginBottom: 16,
  },
  preview: {
    backgroundColor: '#fffbeb',
    borderRadius: 14,
    padding: 14,
    marginBottom: 16,
    borderLeftWidth: 4,
    borderLeftColor: COLORS.warning,
    gap: 6,
  },
  previewTitulo: { fontWeight: '800', color: '#92400e', marginBottom: 4 },
  nota: { fontSize: 12, color: COLORS.textMuted, lineHeight: 18, marginTop: 6 },
  cancelar: { alignItems: 'center', paddingVertical: 14 },
  cancelarTxt: { color: COLORS.textMuted, fontWeight: '600' },
});
