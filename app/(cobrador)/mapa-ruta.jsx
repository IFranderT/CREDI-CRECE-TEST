import React, { useCallback, useEffect, useMemo, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  View,
  Text,
  StyleSheet,
  ActivityIndicator,
  TouchableOpacity,
  ScrollView,
  Linking,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect } from 'expo-router';
import { RUTAS } from '../../src/utils/navigation';
import { useAuthStore } from '../../src/store/useAuthStore';
import { esAdminCampo as checkAdminCampo } from '../../src/utils/rolOperativo';
import { initDB, obtenerParadasRutaMapa } from '../../src/database/queries';
import { refrescarDatosCobrador } from '../../src/services/cobradorEngine';
import { adminCampoCargarAgenda, mapAgendaAdminCampo } from '../../src/services/adminCampoCloud';
import { diaCobroHoy } from '../../src/utils/diasCobro';
import { ScreenHeader } from '../../src/components/ui';
import { COLORS, fmt } from '../../src/constants/theme';

function toPuntos(lista) {
  return lista
    .filter((p) => Number.isFinite(Number(p.latitud)) && Number.isFinite(Number(p.longitud)))
    .map((p) => ({
      id: p.cliente_id,
      nombre: p.nombre_completo,
      direccion: p.direccion,
      lat: Number(p.latitud),
      lng: Number(p.longitud),
      orden: p.orden_visita || 0,
      monto: p.monto_programado || 0,
    }))
    .sort((a, b) => (a.orden || 99) - (b.orden || 99));
}

function abrirEnGoogleMaps(puntos) {
  if (!puntos.length) return;
  const dest = `${puntos[0].lat},${puntos[0].lng}`;
  const waypoints =
    puntos.length > 1
      ? puntos
          .slice(1, 6)
          .map((p) => `${p.lat},${p.lng}`)
          .join('|')
      : '';
  const url = waypoints
    ? `https://www.google.com/maps/dir/?api=1&destination=${dest}&waypoints=${waypoints}&travelmode=driving`
    : `https://www.google.com/maps/dir/?api=1&destination=${dest}&travelmode=driving`;
  Linking.openURL(url).catch(() => Alert.alert('Mapas', 'No se pudo abrir Google Maps.'));
}

const STORAGE_ALCANCE_CAMPO = 'admin_campo_alcance';

export default function MapaRutaScreen() {
  const { usuario, rol } = useAuthStore();
  const esAdminCampo = checkAdminCampo(rol);
  const [puntos, setPuntos] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState(null);
  const [alcanceCampo, setAlcanceCampo] = useState('todos');
  const hoy = diaCobroHoy();

  useEffect(() => {
    if (!esAdminCampo) return;
    AsyncStorage.getItem(STORAGE_ALCANCE_CAMPO).then((v) => {
      if (v === 'ruta' || v === 'todos') setAlcanceCampo(v);
    });
  }, [esAdminCampo]);

  const cargar = useCallback(async () => {
    setCargando(true);
    setError(null);
    await initDB();

    if (esAdminCampo) {
      const res = await adminCampoCargarAgenda({
        adminId: usuario?.id,
        alcance: alcanceCampo,
      });
      if (!res.success) {
        setError(res.message || 'Sin conexion. El admin trabaja directo en la nube.');
        setPuntos([]);
      } else {
        const { agenda } = mapAgendaAdminCampo(res);
        setPuntos(toPuntos(agenda));
      }
    } else {
      const descarga = await refrescarDatosCobrador(usuario?.id, { forzar: true, minIntervalMs: 0 });
      if (descarga.offline) {
        setError('Sin internet. Conectese para descargar la ruta.');
      } else if (!descarga.success) {
        setError(descarga.error || 'No se pudo descargar la ruta.');
      }
      const paradas = await obtenerParadasRutaMapa(usuario?.id);
      setPuntos(toPuntos(paradas));
    }
    setCargando(false);
  }, [usuario?.id, esAdminCampo, alcanceCampo]);

  useFocusEffect(useCallback(() => { cargar(); }, [cargar]));

  const resumen = useMemo(() => `${puntos.length} cliente(s) con GPS`, [puntos.length]);

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.headerWrap}>
        <ScreenHeader titulo="Ruta en mapa" subtitulo={`${hoy} · Esteli`} backTo={RUTAS.cobradorRuta} />
      </View>
      {cargando ? (
        <ActivityIndicator size="large" color={COLORS.primary} style={{ marginTop: 40 }} />
      ) : puntos.length === 0 ? (
        <View style={styles.emptyWrap}>
          <Text style={styles.empty}>Sin clientes con GPS en su ruta</Text>
          <Text style={styles.emptySub}>
            {error || 'Admin → Clientes: asigne clientes a este cobrador. Luego cierre sesion y entre de nuevo.'}
          </Text>
          <TouchableOpacity style={styles.retry} onPress={cargar}>
            <Text style={styles.retryTxt}>Reintentar descarga</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <>
          <View style={styles.actions}>
            <Text style={styles.legendTxt}>{resumen} · orden optimo Esteli</Text>
            <TouchableOpacity style={styles.mapsBtn} onPress={() => abrirEnGoogleMaps(puntos)}>
              <Text style={styles.mapsBtnTxt}>Abrir ruta en Google Maps</Text>
            </TouchableOpacity>
          </View>
          <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
            {puntos.map((p) => (
              <TouchableOpacity
                key={p.id}
                style={styles.card}
                onPress={() =>
                  Linking.openURL(
                    `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}&travelmode=driving`
                  )
                }
              >
                <Text style={styles.cardOrden}>{p.orden}.</Text>
                <View style={styles.cardBody}>
                  <Text style={styles.cardNombre}>{p.nombre}</Text>
                  <Text style={styles.cardDir}>{p.direccion || 'Sin direccion'}</Text>
                  {p.monto ? <Text style={styles.cardMonto}>{fmt(p.monto)}</Text> : null}
                </View>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bgScreen },
  headerWrap: { paddingHorizontal: 16 },
  emptyWrap: { padding: 24, alignItems: 'center' },
  empty: { fontSize: 16, fontWeight: '600', color: COLORS.text, textAlign: 'center' },
  emptySub: { fontSize: 14, color: COLORS.textMuted, marginTop: 8, textAlign: 'center' },
  retry: { marginTop: 16, backgroundColor: COLORS.primary, paddingHorizontal: 20, paddingVertical: 12, borderRadius: 8 },
  retryTxt: { color: COLORS.white, fontWeight: '600' },
  actions: { padding: 16, gap: 10 },
  legendTxt: { fontSize: 13, color: COLORS.textMuted },
  mapsBtn: { backgroundColor: COLORS.primary, padding: 14, borderRadius: 10, alignItems: 'center' },
  mapsBtnTxt: { color: COLORS.white, fontWeight: '700' },
  list: { flex: 1 },
  listContent: { padding: 16, paddingTop: 0, gap: 10 },
  card: {
    flexDirection: 'row',
    backgroundColor: COLORS.white,
    borderRadius: 10,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  cardOrden: { fontSize: 18, fontWeight: '700', color: COLORS.primary, width: 28 },
  cardBody: { flex: 1 },
  cardNombre: { fontSize: 15, fontWeight: '600', color: COLORS.text },
  cardDir: { fontSize: 13, color: COLORS.textMuted, marginTop: 4 },
  cardMonto: { fontSize: 13, color: COLORS.success, marginTop: 4, fontWeight: '600' },
});
