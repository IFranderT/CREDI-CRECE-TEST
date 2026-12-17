import React, { useState, useRef } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { BrandLogo } from '../src/components/BrandLogo';
import LegalFooter from '../src/components/LegalFooter';
import { BRAND } from '../src/constants/brand';
import { COLORS } from '../src/constants/theme';
import { solicitarCodigoLicencia, verificarCodigoLicencia } from '../src/services/licencia';
import { useLicenciaStore } from '../src/store/useLicenciaStore';

export default function ActivacionScreen() {
  const [codigo, setCodigo] = useState('');
  const [etiqueta, setEtiqueta] = useState('');
  const [cargando, setCargando] = useState(false);
  const [solicitado, setSolicitado] = useState(false);
  const solicitudEnCurso = useRef(false);
  const marcarActivo = useLicenciaStore((s) => s.marcarActivo);

  const solicitar = async () => {
    if (solicitudEnCurso.current || cargando) return;
    solicitudEnCurso.current = true;
    setCargando(true);
    try {
      const r = await solicitarCodigoLicencia(etiqueta.trim() || undefined);
      if (r.success) {
        if (r.yaActivado) {
          marcarActivo();
          router.replace('/');
          return;
        }
        setSolicitado(true);
        Alert.alert(
          'Código enviado',
          r.message ||
            'Se envió un código al administrador. Pídale el código de 6 dígitos e ingréselo abajo.'
        );
        return;
      }
      Alert.alert('Error', r.message || 'No se pudo enviar el código.');
    } finally {
      setCargando(false);
      solicitudEnCurso.current = false;
    }
  };

  const activar = async () => {
    const limpio = codigo.replace(/\D/g, '');
    if (limpio.length !== 6) {
      Alert.alert('Código', 'Ingrese los 6 dígitos que le compartió el administrador.');
      return;
    }
    setCargando(true);
    const r = await verificarCodigoLicencia(limpio);
    setCargando(false);
    if (r.success) {
      marcarActivo();
      router.replace('/');
      return;
    }
    Alert.alert('Activación', r.message || 'Código incorrecto.');
  };

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <BrandLogo size="lg" />
          <Text style={styles.titulo}>Activación de licencia</Text>
          <Text style={styles.sub}>
            {BRAND.nombre} requiere un código de activación. Solicite el código; se enviará al
            administrador por correo para que se lo comparta.
          </Text>
          <Text style={styles.avisoPriv}>
            Al solicitar, se envían al administrador el nombre indicado, datos del equipo (marca,
            modelo, versión de Android y de la app), la IP de conexión y la ciudad/país aproximados
            derivados de esa IP.
          </Text>

          <Text style={styles.label}>Nombre del cobrador o dispositivo (opcional)</Text>
          <TextInput
            style={styles.input}
            placeholder="Ej. Juan Pérez / Tablet 2"
            placeholderTextColor={COLORS.textLight}
            value={etiqueta}
            onChangeText={setEtiqueta}
            editable={!cargando}
            keyboardAppearance="light"
          />

          <TouchableOpacity
            style={[styles.btn, styles.btnSec]}
            onPress={solicitar}
            disabled={cargando}
          >
            {cargando && !solicitado ? (
              <ActivityIndicator color={COLORS.primary} />
            ) : (
              <Text style={styles.btnSecText}>Solicitar código de activación</Text>
            )}
          </TouchableOpacity>

          {solicitado ? (
            <View style={styles.cajaCodigo}>
              <Text style={styles.label}>Código de 6 dígitos</Text>
              <TextInput
                style={[styles.input, styles.inputCodigo]}
                placeholder="000000"
                placeholderTextColor={COLORS.textLight}
                keyboardType="number-pad"
                maxLength={6}
                value={codigo}
                onChangeText={(t) => setCodigo(t.replace(/\D/g, '').slice(0, 6))}
                editable={!cargando}
                keyboardAppearance="light"
              />
              <TouchableOpacity style={styles.btn} onPress={activar} disabled={cargando}>
                {cargando ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <Text style={styles.btnText}>Activar aplicación</Text>
                )}
              </TouchableOpacity>
            </View>
          ) : null}

          <LegalFooter />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bgScreen },
  flex: { flex: 1 },
  scroll: { padding: 24, paddingBottom: 40, alignItems: 'center' },
  titulo: {
    fontSize: 22,
    fontWeight: '700',
    color: COLORS.text,
    marginTop: 16,
    textAlign: 'center',
  },
  sub: {
    fontSize: 14,
    color: COLORS.textMuted,
    textAlign: 'center',
    marginTop: 8,
    marginBottom: 8,
    lineHeight: 20,
  },
  avisoPriv: {
    fontSize: 12,
    color: COLORS.textLight,
    textAlign: 'center',
    marginBottom: 20,
    lineHeight: 17,
    paddingHorizontal: 4,
  },
  label: { alignSelf: 'stretch', fontSize: 13, color: COLORS.textMuted, marginBottom: 6 },
  input: {
    alignSelf: 'stretch',
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    padding: 14,
    fontSize: 16,
    color: COLORS.text,
    marginBottom: 12,
  },
  inputCodigo: {
    textAlign: 'center',
    fontSize: 28,
    letterSpacing: 8,
    fontWeight: '700',
    color: COLORS.text,
  },
  btn: {
    alignSelf: 'stretch',
    backgroundColor: COLORS.primary,
    padding: 16,
    borderRadius: 10,
    alignItems: 'center',
    marginTop: 8,
  },
  btnText: { color: COLORS.white, fontWeight: '700', fontSize: 16 },
  btnSec: {
    alignSelf: 'stretch',
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.primary,
    padding: 16,
    borderRadius: 10,
    alignItems: 'center',
  },
  btnSecText: { color: COLORS.primary, fontWeight: '700', fontSize: 15 },
  cajaCodigo: { alignSelf: 'stretch', marginTop: 20 },
});
