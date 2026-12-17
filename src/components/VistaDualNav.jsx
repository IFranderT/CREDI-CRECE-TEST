import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { router } from 'expo-router';
import { useAuthStore } from '../store/useAuthStore';
import { RUTAS } from '../utils/navigation';
import { FaIcon } from './ui';
import { COLORS, SHADOW } from '../constants/theme';
import { esAdminPanel } from '../utils/rolOperativo';

/**
 * Visible para ADMIN y SUPERVISOR: panel ↔ modo campo.
 */
export default function VistaDualNav({ vistaActual }) {
  const { rol } = useAuthStore();
  if (!esAdminPanel(rol)) return null;

  const irAdmin = () => {
    if (vistaActual !== 'admin') router.replace(RUTAS.adminHome);
  };

  const irCampo = () => {
    if (vistaActual !== 'cobrador') router.replace(RUTAS.cobradorRuta);
  };

  return (
    <View style={styles.wrap}>
      <TouchableOpacity
        style={[styles.btn, vistaActual === 'admin' && styles.btnActive]}
        onPress={irAdmin}
        disabled={vistaActual === 'admin'}
        activeOpacity={0.85}
      >
        <FaIcon name="th-large" size={14} color={vistaActual === 'admin' ? '#fff' : COLORS.primary} />
        <Text style={[styles.btnTxt, vistaActual === 'admin' && styles.btnTxtActive]}>Panel admin</Text>
      </TouchableOpacity>
      <TouchableOpacity
        style={[styles.btn, vistaActual === 'cobrador' && styles.btnActiveCampo]}
        onPress={irCampo}
        disabled={vistaActual === 'cobrador'}
        activeOpacity={0.85}
      >
        <FaIcon name="route" size={14} color={vistaActual === 'cobrador' ? '#fff' : '#0f766e'} />
        <Text style={[styles.btnTxt, vistaActual === 'cobrador' && styles.btnTxtActive]}>Modo campo</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 16,
    padding: 4,
    backgroundColor: COLORS.white,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    ...SHADOW,
  },
  btn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    borderRadius: 10,
  },
  btnActive: { backgroundColor: COLORS.primary },
  btnActiveCampo: { backgroundColor: '#0f766e' },
  btnTxt: { fontSize: 13, fontWeight: '800', color: COLORS.textMuted },
  btnTxtActive: { color: '#fff' },
});
