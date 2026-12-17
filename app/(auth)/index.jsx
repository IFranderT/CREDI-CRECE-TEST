import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Alert,
  ScrollView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { useAuthStore } from '../../src/store/useAuthStore';
import { loginServidorReal } from '../../src/services/api';
import { registrarPushTokenAdmin } from '../../src/services/notificaciones';
import {
  validarLoginOfflineLocal,
  marcarUsuarioInactivoLocal,
  initDB,
} from '../../src/database/queries';
import { prepararSesionCobrador, refrescarDatosCobrador } from '../../src/services/cobradorEngine';
import { BannerDescargaRuta } from '../../src/components/BannerDescargaRuta';
import { BrandLogo } from '../../src/components/BrandLogo';
import LegalFooter from '../../src/components/LegalFooter';
import { BRAND } from '../../src/constants/brand';
import { COLORS } from '../../src/constants/theme';
import { esAdminPanel } from '../../src/utils/rolOperativo';

export default function LoginScreen() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [cargando, setCargando] = useState(false);
  const [mensajeCarga, setMensajeCarga] = useState('');
  const { iniciarSesion } = useAuthStore();

  const manejarLogin = async () => {
    if (!email || !password) return Alert.alert('Campos vacios', 'Ingrese email y contrasena.');
    setCargando(true);

    const resultadoNube = await loginServidorReal(email.trim(), password.trim());

    if (resultadoNube.success) {
      const u = resultadoNube.usuario;
      iniciarSesion(u, u.rol, resultadoNube.permisos);

      if (esAdminPanel(u.rol)) {
        setCargando(false);
        void registrarPushTokenAdmin();
        router.replace('/(admin)/dashboard');
        return;
      }

      if (u.rol === 'CONTADOR') {
        setCargando(false);
        router.replace('/(contador)/reportes');
        return;
      }

      try {
        setMensajeCarga('Preparando dispositivo…');
        await prepararSesionCobrador(u.id, { ...u, password: password.trim() });
        // Descarga inicial completa una vez; luego sync incremental (cobros ↔ nube).
        setMensajeCarga('Descargando ruta y cartera de la nube…');
        const syncRes = await refrescarDatosCobrador(u.id, {
          forzar: true,
          minIntervalMs: 0,
          redescargarRuta: true,
          revisarCartera: true,
        });
        if (syncRes?.descargaRuta && syncRes.descargaRuta.success === false && !syncRes.descargaRuta.offline) {
          Alert.alert(
            'Ruta incompleta',
            syncRes.descargaRuta.error ||
              'No se pudo bajar toda la ruta. En la pantalla principal toque «Actualizar ruta».'
          );
        }
      } catch (e) {
        console.warn('[login cobrador sync]', e?.message || e);
      }
      setMensajeCarga('');
      setCargando(false);
      router.replace('/(cobrador)/ruta-diaria');
      return;
    }

    if (resultadoNube.isOffline) {
      await initDB();
      const resultadoLocal = await validarLoginOfflineLocal(email, password);
      setCargando(false);
      if (resultadoLocal.success) {
        if (esAdminPanel(resultadoLocal.usuario.rol)) {
          Alert.alert('Sin conexión', 'El administrador/supervisora requiere conexión a internet.');
          return;
        }
        iniciarSesion(resultadoLocal.usuario, resultadoLocal.usuario.rol, resultadoLocal.permisos);
        await prepararSesionCobrador(resultadoLocal.usuario.id, resultadoLocal.usuario);
        Alert.alert('Modo offline', 'Trabajando con datos locales. Sincronizara al recuperar red.');
        router.replace('/(cobrador)/ruta-diaria');
      } else if (resultadoLocal.code === 'cuenta_inactiva') {
        Alert.alert('Cuenta desactivada', resultadoLocal.message, [{ text: 'Entendido' }]);
      } else {
        Alert.alert('Error', resultadoLocal.message);
      }
    } else if (resultadoNube.code === 'cuenta_inactiva') {
      await initDB();
      await marcarUsuarioInactivoLocal(email.trim());
      setCargando(false);
      Alert.alert(
        'Cuenta desactivada',
        resultadoNube.message ||
          'Su cuenta fue desactivada. Ya no tiene acceso. Puede desinstalar la aplicación de su teléfono.',
        [{ text: 'Entendido' }]
      );
    } else {
      setCargando(false);
      Alert.alert('Acceso denegado', resultadoNube.message);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.blobBlue} pointerEvents="none" />
      <View style={styles.blobRed} pointerEvents="none" />

      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.flex}
      >
        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.hero}>
            <BrandLogo size="lg" showSlogan onWhite />
            <Text style={styles.ubicacion}>{BRAND.ciudad}, {BRAND.pais}</Text>
          </View>

          <View style={styles.card}>
            <View style={styles.cardAccent}>
              <View style={styles.accentBlue} />
              <View style={styles.accentRed} />
            </View>

            <Text style={styles.cardTitle}>Iniciar sesion</Text>
            <Text style={styles.cardSub}>Ingrese sus credenciales para continuar</Text>

            <Text style={styles.label}>Correo o usuario</Text>
            <TextInput
              style={styles.input}
              placeholder="usuario@empresa.com"
              placeholderTextColor={COLORS.textLight}
              value={email}
              onChangeText={setEmail}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
            />

            <Text style={styles.label}>Contrasena</Text>
            <TextInput
              style={styles.input}
              placeholder="••••••••"
              placeholderTextColor={COLORS.textLight}
              secureTextEntry
              value={password}
              onChangeText={setPassword}
            />

            <TouchableOpacity
              style={[styles.btn, cargando && styles.btnDisabled]}
              onPress={manejarLogin}
              disabled={cargando}
              activeOpacity={0.85}
            >
              {cargando ? (
                <View style={styles.cargaWrap}>
                  <ActivityIndicator color="#fff" />
                  {mensajeCarga ? (
                    <Text style={styles.cargaTxt}>{mensajeCarga}</Text>
                  ) : null}
                </View>
              ) : (
                <Text style={styles.btnTxt}>Entrar</Text>
              )}
            </TouchableOpacity>
            {cargando && mensajeCarga ? (
              <BannerDescargaRuta mensaje={mensajeCarga} compact />
            ) : null}
          </View>

          <LegalFooter variant="login" />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: '#f4f7fb',
  },
  flex: { flex: 1 },
  scroll: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 24,
    paddingVertical: 32,
  },
  blobBlue: {
    position: 'absolute',
    top: -72,
    right: -48,
    width: 240,
    height: 240,
    borderRadius: 120,
    backgroundColor: 'rgba(30, 109, 183, 0.09)',
  },
  blobRed: {
    position: 'absolute',
    bottom: 48,
    left: -64,
    width: 200,
    height: 200,
    borderRadius: 100,
    backgroundColor: 'rgba(229, 35, 41, 0.06)',
  },
  hero: {
    alignItems: 'center',
    width: '100%',
    marginBottom: 32,
  },
  ubicacion: {
    marginTop: 12,
    fontSize: 13,
    color: COLORS.textMuted,
    fontWeight: '600',
    letterSpacing: 0.3,
  },
  card: {
    backgroundColor: COLORS.white,
    borderRadius: 28,
    paddingHorizontal: 24,
    paddingBottom: 28,
    paddingTop: 0,
    borderWidth: 1,
    borderColor: 'rgba(226, 232, 240, 0.9)',
    shadowColor: '#1E6DB7',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.08,
    shadowRadius: 24,
    elevation: 6,
    overflow: 'hidden',
  },
  cardAccent: {
    flexDirection: 'row',
    height: 4,
    marginBottom: 24,
    marginHorizontal: -24,
  },
  accentBlue: { flex: 1, backgroundColor: BRAND.colors.blue },
  accentRed: { flex: 1, backgroundColor: BRAND.colors.red },
  cardTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: COLORS.text,
    textAlign: 'center',
    letterSpacing: -0.3,
  },
  cardSub: {
    fontSize: 13,
    color: COLORS.textMuted,
    textAlign: 'center',
    marginTop: 6,
    marginBottom: 22,
    fontWeight: '500',
  },
  label: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.textMuted,
    marginBottom: 8,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  input: {
    backgroundColor: '#f8fafc',
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 15,
    color: COLORS.text,
    marginBottom: 16,
    fontSize: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  btn: {
    backgroundColor: COLORS.primary,
    borderRadius: 16,
    paddingVertical: 17,
    alignItems: 'center',
    marginTop: 8,
    shadowColor: COLORS.primary,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.28,
    shadowRadius: 12,
    elevation: 4,
  },
  btnDisabled: { opacity: 0.75 },
  btnTxt: { color: '#fff', fontWeight: '800', fontSize: 16, letterSpacing: 0.3 },
  cargaWrap: { alignItems: 'center', gap: 8, paddingHorizontal: 8 },
  cargaTxt: { color: '#fff', fontSize: 12, fontWeight: '600', textAlign: 'center' },
});
