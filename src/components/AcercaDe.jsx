import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator, Alert } from 'react-native';
import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import { BRAND, lineasDerechosApp } from '../constants/brand';
import { COLORS } from '../constants/theme';
import { buscarYApplicarOta, leerEstadoOta } from '../utils/otaUpdates';
import { getApiBaseUrl } from '../config/apiBase';

const OTA_REVISION =
  Constants.expoConfig?.extra?.otaRevision || Constants.expoConfig?.version || '1.0.0';

function versionNativa() {
  const v = Constants.expoConfig?.version || '1.0.0';
  const build =
    Constants.expoConfig?.android?.versionCode ?? Constants.expoConfig?.ios?.buildNumber;
  return build != null ? `${v} (build ${build})` : v;
}

function mensajeResultadoOta(resultado) {
  if (resultado.aplicado) return 'Actualización descargada. La app se reiniciará.';
  if (resultado.motivo === 'sin_update') {
    return `Ya tiene la última versión OTA disponible.\n\nCanal: ${resultado.channel ?? '—'}\nRuntime: ${resultado.runtimeVersion ?? '—'}`;
  }
  if (resultado.motivo === 'dev_o_deshabilitado') {
    return 'Las actualizaciones OTA solo funcionan en el APK de producción.';
  }
  if (resultado.motivo === 'error') {
    return `No se pudo comprobar actualización.\n\n${resultado.error ?? 'Error desconocido'}\n\nCanal: ${resultado.channel ?? '—'}`;
  }
  return 'No hay actualización nueva en este momento.';
}

export function AcercaDe({ mostrarEncabezado = true }) {
  const [otaId, setOtaId] = useState(null);
  const [otaFecha, setOtaFecha] = useState(null);
  const [buscando, setBuscando] = useState(false);
  const [diag, setDiag] = useState(null);
  const enDesarrollo = __DEV__ || !Updates.isEnabled;

  useEffect(() => {
    if (Updates.isEnabled) {
      setOtaId(Updates.updateId ? Updates.updateId.slice(0, 8) : null);
      setOtaFecha(Updates.createdAt ? new Date(Updates.createdAt).toLocaleString('es-NI') : null);
      setDiag(leerEstadoOta());
    }
  }, []);

  const onBuscarActualizacion = async () => {
    setBuscando(true);
    try {
      const resultado = await buscarYApplicarOta();
      setDiag(leerEstadoOta());
      if (!resultado.aplicado) {
        Alert.alert('Actualización', mensajeResultadoOta(resultado));
      }
    } finally {
      setBuscando(false);
    }
  };

  return (
    <View style={styles.card}>
      {mostrarEncabezado ? <Text style={styles.titulo}>Acerca de</Text> : null}
      <Text style={styles.appNombre}>{BRAND.nombre}</Text>
      <Text style={styles.slogan}>{BRAND.slogan}</Text>
      <Text style={styles.parrafo}>
        Aplicación de microfinanzas para gestión de cartera, cobros en campo con geolocalización,
        sincronización con la nube y reportes para contabilidad.
      </Text>
      <View style={styles.fila}>
        <Text style={styles.label}>Credi Crece</Text>
        <Text style={styles.valor}>RUC {BRAND.ruc}</Text>
      </View>
      <View style={styles.fila}>
        <Text style={styles.label}>Proyecto</Text>
        <Text style={styles.valor}>{BRAND.titularApp}</Text>
      </View>
      <View style={styles.fila}>
        <Text style={styles.label}>Ubicación</Text>
        <Text style={styles.valor}>{BRAND.ciudad}, {BRAND.pais}</Text>
      </View>
      <View style={styles.fila}>
        <Text style={styles.label}>Versión instalada</Text>
        <Text style={styles.valor}>{versionNativa()}</Text>
      </View>
      <View style={styles.fila}>
        <Text style={styles.label}>Servidor API</Text>
        <Text style={styles.valorMono}>{getApiBaseUrl()}</Text>
      </View>
      <View style={styles.fila}>
        <Text style={styles.label}>Actualización OTA</Text>
        <Text style={styles.valorHighlight}>v{OTA_REVISION}</Text>
      </View>
      {otaId ? (
        <View style={styles.fila}>
          <Text style={styles.label}>Paquete OTA</Text>
          <Text style={styles.valorMono}>{otaId}{otaFecha ? ` · ${otaFecha}` : ''}</Text>
        </View>
      ) : null}
      {diag && !enDesarrollo ? (
        <View style={styles.fila}>
          <Text style={styles.label}>Canal / Runtime</Text>
          <Text style={styles.valorMono}>
            {diag.channel ?? 'sin canal'} · {diag.runtimeVersion ?? '—'}
            {diag.isEmbeddedLaunch ? ' · bundle del APK' : ' · bundle OTA'}
          </Text>
        </View>
      ) : null}
      {!enDesarrollo ? (
        <TouchableOpacity
          style={[styles.btnOta, buscando && styles.btnOtaDisabled]}
          onPress={onBuscarActualizacion}
          disabled={buscando}
        >
          {buscando ? (
            <ActivityIndicator color="#fff" size="small" />
          ) : (
            <Text style={styles.btnOtaText}>Buscar actualización</Text>
          )}
        </TouchableOpacity>
      ) : null}
      <View style={styles.copyBlock}>
        {lineasDerechosApp().map((linea) => (
          <Text key={linea} style={styles.copy}>
            {linea}
          </Text>
        ))}
      </View>
      <Text style={styles.nota}>
        {enDesarrollo
          ? `Modo desarrollo (Expo): los cambios del código se ven al recargar. En APK de producción se aplican por EAS Update (v${OTA_REVISION}).`
          : `Si ve OTA v${OTA_REVISION}, ya tiene las últimas correcciones. Use "Buscar actualización" con internet si no se aplicó sola.`}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.white,
    borderRadius: 16,
    padding: 18,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  titulo: { fontSize: 13, fontWeight: '800', color: COLORS.textMuted, marginBottom: 8, textTransform: 'uppercase' },
  appNombre: { fontSize: 20, fontWeight: '900', color: COLORS.primary },
  slogan: { fontSize: 13, color: COLORS.textMuted, marginBottom: 12, fontStyle: 'italic' },
  parrafo: { fontSize: 13, color: COLORS.text, lineHeight: 20, marginBottom: 14 },
  fila: { marginBottom: 8 },
  label: { fontSize: 11, fontWeight: '700', color: COLORS.textMuted, textTransform: 'uppercase' },
  valor: { fontSize: 14, color: COLORS.text, fontWeight: '600', marginTop: 2 },
  valorHighlight: { fontSize: 15, color: '#0f766e', fontWeight: '800', marginTop: 2 },
  valorMono: { fontSize: 12, color: COLORS.textMuted, marginTop: 2, fontFamily: 'monospace' },
  btnOta: {
    marginTop: 8,
    backgroundColor: COLORS.primary,
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
  },
  btnOtaDisabled: { opacity: 0.7 },
  btnOtaText: { color: '#fff', fontWeight: '800', fontSize: 14 },
  copyBlock: { alignItems: 'center', marginTop: 12, marginBottom: 4, gap: 2 },
  copy: { fontSize: 10, color: COLORS.textMuted, textAlign: 'center' },
  nota: { fontSize: 11, color: COLORS.textMuted, marginTop: 10, lineHeight: 16 },
});
