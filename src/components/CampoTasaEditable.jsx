import React, { useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet } from 'react-native';
import { COLORS } from '../constants/theme';

/** Tasa mensual % bloqueada por defecto; tocar Editar para cambiar. */
export default function CampoTasaEditable({
  label = 'Tasa de interes (% mensual)',
  hint,
  value,
  onChange,
  resumenGlobal,
}) {
  const [editando, setEditando] = useState(false);

  const cerrar = () => {
    if (!value || Number.isNaN(parseFloat(value))) onChange('10');
    setEditando(false);
  };

  return (
    <View style={styles.wrap}>
      <View style={styles.head}>
        <Text style={styles.label}>{label}</Text>
        <TouchableOpacity
          style={[styles.editBtn, editando && styles.editBtnActivo]}
          onPress={() => (editando ? cerrar() : setEditando(true))}
        >
          <Text style={[styles.editTxt, editando && styles.editTxtActivo]}>{editando ? 'Listo' : 'Editar'}</Text>
        </TouchableOpacity>
      </View>
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}
      <View style={[styles.inputBox, !editando && styles.inputBoxLocked]}>
        <TextInput
          style={styles.input}
          value={value}
          onChangeText={onChange}
          keyboardType="decimal-pad"
          editable={editando}
          selectTextOnFocus={editando}
        />
        <Text style={styles.suffix}>% / mes</Text>
      </View>
      {!editando && <Text style={styles.lockedNote}>Bloqueado — toque Editar para modificar la tasa</Text>}
      {resumenGlobal ? <Text style={styles.global}>{resumenGlobal}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginBottom: 12 },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  label: { fontSize: 13, fontWeight: '700', color: COLORS.textMuted, flex: 1 },
  editBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#ecfdf5',
    borderWidth: 1,
    borderColor: '#6ee7b7',
  },
  editBtnActivo: { backgroundColor: '#0f766e', borderColor: '#0f766e' },
  editTxt: { fontSize: 12, fontWeight: '800', color: '#0f766e' },
  editTxtActivo: { color: '#fff' },
  hint: { fontSize: 11, color: COLORS.textMuted, marginBottom: 6 },
  inputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    paddingRight: 14,
  },
  inputBoxLocked: { backgroundColor: '#f8fafc' },
  input: { flex: 1, padding: 14, fontSize: 16, fontWeight: '700', color: COLORS.text },
  suffix: { fontSize: 13, fontWeight: '700', color: COLORS.textMuted },
  lockedNote: { fontSize: 11, color: COLORS.textLight, marginTop: 4 },
  global: { fontSize: 12, color: '#0f766e', fontWeight: '700', marginTop: 6 },
});
