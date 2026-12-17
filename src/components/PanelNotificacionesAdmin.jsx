import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ActivityIndicator } from 'react-native';
import Constants from 'expo-constants';
import {
  consultarEstadoPushAdmin,
  registrarPushTokenAdmin,
} from '../services/notificaciones';
import { COLORS } from '../constants/theme';

export default function PanelNotificacionesAdmin() {
  const [estado, setEstado] = useState({ cargando: true, registrado: false, error: null });
  const [activando, setActivando] = useState(false);

  const refrescar = useCallback(async () => {
    setEstado((s) => ({ ...s, cargando: true, error: null }));
    const res = await consultarEstadoPushAdmin();
    setEstado({
      cargando: false,
      registrado: !!res.registrado,
      push_token_at: res.push_token_at,
      error: null,
    });
  }, []);

  useEffect(() => {
    void refrescar();
  }, [refrescar]);

  const activar = async () => {
    setActivando(true);
    const res = await registrarPushTokenAdmin();
    setActivando(false);
    if (res.ok) {
      await refrescar();
    } else {
      setEstado((s) => ({ ...s, error: res.error }));
    }
  };

  return (
    <View style={styles.card}>
      <Text style={styles.titulo}>Avisos de cobros</Text>
      <Text style={styles.texto}>
        Sin consultas constantes al servidor. Si el aviso remoto está activo, el servidor envía 1 push cuando hay cobro.
        Si no, al abrir la app se revisa una sola vez si hubo cobros nuevos.
      </Text>
      {estado.cargando ? (
        <ActivityIndicator color={COLORS.primary} style={{ marginTop: 12 }} />
      ) : (
        <>
          <Text style={[styles.badge, estado.registrado ? styles.ok : styles.pendiente]}>
            {estado.registrado ? 'Aviso remoto (app cerrada)' : 'Aviso al abrir la app'}
          </Text>
          {estado.push_token_at ? (
            <Text style={styles.meta}>
              Token registrado: {String(estado.push_token_at).slice(0, 19).replace('T', ' ')}
            </Text>
          ) : null}
          {estado.error ? <Text style={styles.error}>{estado.error}</Text> : null}
          <TouchableOpacity
            style={[styles.btn, activando && styles.btnDisabled]}
            onPress={activar}
            disabled={activando}
          >
            <Text style={styles.btnText}>
              {activando ? 'Registrando…' : estado.registrado ? 'Actualizar token remoto' : 'Activar aviso remoto'}
            </Text>
          </TouchableOpacity>
          {!estado.registrado ? (
            <Text style={styles.ayuda}>
              Para avisos con la app totalmente cerrada hace falta una APK actualizada con avisos remotos
              (paquete Android: {Constants.expoConfig?.android?.package || 'com.credicrece.app'}).
              Mientras tanto, al abrir la app verá los cobros pendientes de aviso.
            </Text>
          ) : null}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 16,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  titulo: { fontSize: 16, fontWeight: '800', color: COLORS.text, marginBottom: 8 },
  texto: { fontSize: 14, color: '#64748b', lineHeight: 20 },
  badge: {
    marginTop: 12,
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    overflow: 'hidden',
    fontWeight: '700',
    fontSize: 13,
  },
  ok: { backgroundColor: '#dcfce7', color: '#166534' },
  pendiente: { backgroundColor: '#e0f2fe', color: '#0369a1' },
  meta: { marginTop: 6, fontSize: 12, color: '#94a3b8' },
  error: { marginTop: 8, fontSize: 13, color: '#b45309', lineHeight: 18 },
  btn: {
    marginTop: 14,
    backgroundColor: COLORS.primary,
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
  },
  btnDisabled: { opacity: 0.6 },
  btnText: { color: '#fff', fontWeight: '800', fontSize: 15 },
  ayuda: { marginTop: 10, fontSize: 12, color: '#64748b', lineHeight: 18 },
});
