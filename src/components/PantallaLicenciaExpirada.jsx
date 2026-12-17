import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { COLORS } from '../constants/theme';
import { LICENCIA_EXPIRA_DIA } from '../utils/licenciaVigencia';

/** Pantalla de bloqueo total cuando vence la licencia de uso. */
export default function PantallaLicenciaExpirada() {
  const [y, m, d] = String(LICENCIA_EXPIRA_DIA || '2026-12-31').split('-');
  const fechaTxt = `${d}/${m}/${y}`;

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <View style={styles.card}>
        <View style={styles.iconWrap}>
          <Text style={styles.iconTxt}>!</Text>
        </View>
        <Text style={styles.marca}>CREDI CRECE</Text>
        <Text style={styles.titulo}>Licencia expirada</Text>
        <Text style={styles.cuerpo}>
          El periodo de uso de esta aplicación terminó el {fechaTxt}. El acceso queda bloqueado.
        </Text>
        <Text style={styles.pie}>
          Contacte al administrador del sistema para renovar la licencia.
        </Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: COLORS.bgScreen,
    justifyContent: 'center',
    padding: 24,
  },
  card: {
    backgroundColor: COLORS.white,
    borderRadius: 20,
    padding: 28,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
  },
  iconWrap: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: COLORS.dangerBg,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  iconTxt: {
    fontSize: 32,
    fontWeight: '900',
    color: COLORS.danger,
  },
  marca: {
    fontSize: 18,
    fontWeight: '900',
    color: COLORS.primary,
    letterSpacing: 0.5,
  },
  titulo: {
    marginTop: 16,
    fontSize: 22,
    fontWeight: '800',
    color: COLORS.text,
    textAlign: 'center',
  },
  cuerpo: {
    marginTop: 10,
    fontSize: 15,
    lineHeight: 22,
    color: COLORS.textMuted,
    textAlign: 'center',
  },
  pie: {
    marginTop: 18,
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.danger,
    textAlign: 'center',
  },
});
