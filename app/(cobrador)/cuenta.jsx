import React from 'react';
import { View, Text, ScrollView, StyleSheet, TouchableOpacity } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { useAuthStore } from '../../src/store/useAuthStore';
import { esAdminCampo, etiquetaRol } from '../../src/utils/rolOperativo';
import { useTabScreenInsets } from '../../src/hooks/useTabScreenInsets';
import { CambioPasswordForm } from '../../src/components/CambioPasswordForm';
import { AcercaDe } from '../../src/components/AcercaDe';
import { BrandMark } from '../../src/components/BrandLogo';
import VistaDualNav from '../../src/components/VistaDualNav';
import { FaIcon } from '../../src/components/ui';
import { COLORS } from '../../src/constants/theme';

export default function CuentaCobradorScreen() {
  const { usuario, cerrarSesion, rol } = useAuthStore();
  const { scrollPaddingBottom } = useTabScreenInsets(24);

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: scrollPaddingBottom }]}
        keyboardShouldPersistTaps="handled"
      >
        <VistaDualNav vistaActual="cobrador" />
        <View style={styles.hero}>
          <BrandMark size="sm" showSlogan />
          <Text style={styles.nombre}>{usuario?.nombre}</Text>
          <Text style={styles.email}>{usuario?.email}</Text>
          <View style={[styles.rolBadge, esAdminCampo(rol) && styles.rolBadgeAdmin]}>
            <Text style={styles.rolTxt}>
              {esAdminCampo(rol) ? `${etiquetaRol(rol)} · MODO CAMPO` : 'COBRADOR'}
            </Text>
          </View>
        </View>

        <CambioPasswordForm email={usuario?.email} />

        <AcercaDe />

        <TouchableOpacity
          style={styles.logout}
          onPress={() => { cerrarSesion(); router.replace('/(auth)'); }}
        >
          <FaIcon name="sign-out-alt" color={COLORS.danger} size={16} />
          <Text style={styles.logoutTxt}>Cerrar sesion</Text>
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bgScreen },
  content: { padding: 20 },
  hero: {
    alignItems: 'center',
    backgroundColor: COLORS.white,
    borderRadius: 18,
    padding: 20,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  nombre: { fontSize: 18, fontWeight: '800', color: COLORS.text, marginTop: 12 },
  email: { fontSize: 13, color: COLORS.textMuted, marginTop: 4 },
  rolBadge: {
    marginTop: 10,
    backgroundColor: '#eff6ff',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 8,
  },
  rolBadgeAdmin: { backgroundColor: '#ecfdf5' },
  rolTxt: { fontSize: 11, fontWeight: '800', color: COLORS.primary },
  logout: {
    marginTop: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    padding: 16,
    backgroundColor: COLORS.white,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  logoutTxt: { color: COLORS.danger, fontWeight: '700' },
});
