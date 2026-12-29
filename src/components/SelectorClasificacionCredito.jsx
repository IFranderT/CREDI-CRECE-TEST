import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { COLORS } from '../constants/theme';
import {
  CLASIFICACIONES_CREDITO,
  normalizarClasificacionCredito,
  tasaMensualSugerida,
} from '../utils/clasificacionCliente';

export default function SelectorClasificacionCredito({
  value = 'C',
  onChange,
  editable = true,
  preguntar = false,
}) {
  const selected = normalizarClasificacionCredito(value) || 'C';
  return (
    <View style={styles.box}>
      <Text style={styles.title}>Clasificación del cliente</Text>
      {preguntar ? (
        <Text style={styles.hint}>Este cliente aún no tiene clasificación. Seleccione A, B o C.</Text>
      ) : null}
      <View style={styles.row}>
        {(editable ? CLASIFICACIONES_CREDITO : [selected]).map((clase) => {
          const active = clase === selected;
          return (
            <TouchableOpacity
              key={clase}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              style={[styles.option, active && styles.optionOn]}
              onPress={() => editable && onChange?.(clase)}
              disabled={!editable}
            >
              <Text style={[styles.letter, active && styles.textOn]}>Cliente {clase}</Text>
              <Text style={[styles.rate, active && styles.textOn]}>
                {tasaMensualSugerida(clase)}% / mes
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
      <Text style={styles.hint}>La tasa sugerida se puede editar antes de calcular.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { marginTop: 12, gap: 8 },
  title: { color: COLORS.text, fontSize: 13, fontWeight: '800' },
  hint: { color: COLORS.textMuted, fontSize: 11, lineHeight: 15 },
  row: { flexDirection: 'row', gap: 8 },
  option: {
    flex: 1,
    paddingVertical: 9,
    paddingHorizontal: 4,
    alignItems: 'center',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: '#f8fafc',
  },
  optionOn: { borderColor: COLORS.primary, backgroundColor: '#ecfeff' },
  letter: { fontSize: 12, fontWeight: '800', color: COLORS.textMuted },
  rate: { marginTop: 2, fontSize: 10, fontWeight: '700', color: COLORS.textMuted },
  textOn: { color: COLORS.primary },
});
