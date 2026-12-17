import React, { useState } from 'react';
import { View, Text, StyleSheet, Alert } from 'react-native';
import { cambiarPasswordUsuario } from '../services/api';
import { FormField, PrimaryButton } from './ui';
import { COLORS } from '../constants/theme';

export function CambioPasswordForm({ email, aviso, onSuccess }) {
  const [actual, setActual] = useState('');
  const [nueva, setNueva] = useState('');
  const [confirmar, setConfirmar] = useState('');
  const [cargando, setCargando] = useState(false);

  const guardar = async () => {
    if (!actual.trim() || !nueva.trim() || !confirmar.trim()) {
      return Alert.alert('Campos incompletos', 'Complete todos los campos.');
    }
    if (nueva.trim().length < 6) {
      return Alert.alert('Contraseña débil', 'La nueva contraseña debe tener al menos 6 caracteres.');
    }
    if (nueva.trim() !== confirmar.trim()) {
      return Alert.alert('No coincide', 'La confirmación no coincide con la nueva contraseña.');
    }
    if (nueva.trim() === actual.trim()) {
      return Alert.alert('Sin cambios', 'La nueva contraseña debe ser diferente a la actual.');
    }

    setCargando(true);
    const res = await cambiarPasswordUsuario({
      email,
      password_actual: actual.trim(),
      password_nueva: nueva.trim(),
    });
    setCargando(false);

    if (res.success) {
      setActual('');
      setNueva('');
      setConfirmar('');
      if (onSuccess) {
        Alert.alert('Listo', res.message || 'Contraseña actualizada.', [
          { text: 'Continuar', onPress: () => onSuccess(res.message) },
        ]);
      } else {
        Alert.alert('Listo', res.message || 'Contraseña actualizada.');
      }
      return;
    }
    Alert.alert('Error', res.message || 'No se pudo actualizar la contraseña.');
  };

  return (
    <View>
      {aviso ? (
        <View style={styles.aviso}>
          <Text style={styles.avisoTitulo}>{aviso.titulo}</Text>
          <Text style={styles.avisoTxt}>{aviso.texto}</Text>
        </View>
      ) : null}
      <View style={styles.card}>
        <FormField label="Contraseña actual" icon="lock" secureTextEntry value={actual} onChangeText={setActual} />
        <FormField label="Nueva contraseña" icon="key" secureTextEntry value={nueva} onChangeText={setNueva} />
        <FormField label="Confirmar nueva contraseña" icon="check" secureTextEntry value={confirmar} onChangeText={setConfirmar} />
        <PrimaryButton title="Guardar contraseña" icon="save" onPress={guardar} disabled={cargando} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  aviso: {
    backgroundColor: '#FEF3C7',
    borderRadius: 14,
    padding: 16,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  avisoTitulo: { fontSize: 15, fontWeight: '800', color: '#92400E', marginBottom: 6 },
  avisoTxt: { fontSize: 13, color: '#78350F', lineHeight: 20 },
  card: {
    backgroundColor: COLORS.white,
    borderRadius: 16,
    padding: 18,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 4,
  },
});
