import React, { useCallback, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
  Image,
  Modal,
  Linking,
  Alert,
  Dimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { RUTAS } from '../../src/utils/navigation';
import { adminGetCumplimientoDetalle, adminGetCumplimientoResumen } from '../../src/services/adminCloud';
import { hoyISO } from '../../src/utils/zonaHoraria';
import { fmtHoraSolo, fmtMinutosEntre } from '../../src/utils/fechasNav';
import {
  RADIO_M,
  googleMapsCompararUrl,
  refCoordsVisita,
  refsClienteVisita,
  staticOsmMapUrl,
  visitaCoords,
} from '../../src/utils/gpsMapUtils';
import { ScreenHeader, FaIcon, PrimaryButton } from '../../src/components/ui';
import { COLORS, fmt } from '../../src/constants/theme';

const MAP_W = Math.min(Dimensions.get('window').width - 40, 520);

function diasRecientes(cant = 7) {
  const hoy = hoyISO();
  const base = new Date(`${hoy}T12:00:00`);
  const out = [];
  for (let i = 0; i < cant; i += 1) {
    const d = new Date(base);
    d.setDate(base.getDate() - i);
    out.push(d.toISOString().slice(0, 10));
  }
  return out;
}

function labelGps(v) {
  const esNoPago = v.estado_visita === 'no_pago';
  if (v.gps_estado === 'en_rango') {
    const txt = esNoPago
      ? `No pago en zona del cliente (${v.distancia_metros} m)`
      : `En rango (${v.distancia_metros} m)`;
    return { txt, color: COLORS.success, bg: COLORS.successBg };
  }
  if (v.gps_estado === 'fuera_rango') {
    const txt = esNoPago
      ? `No pago lejos del cliente (${v.distancia_metros} m)`
      : `Cobro lejos de referencia (${v.distancia_metros} m)`;
    return { txt, color: COLORS.danger, bg: '#fef2f2' };
  }
  if (v.gps_estado === 'sin_gps_visita') {
    return { txt: esNoPago ? 'Sin GPS en no pago' : 'Sin GPS en cobro', color: COLORS.warning, bg: COLORS.warningBg };
  }
  if (v.gps_estado === 'sin_ref_cliente') return { txt: 'Cliente sin GPS ref.', color: COLORS.textMuted, bg: '#f1f5f9' };
  return { txt: 'Pendiente', color: COLORS.textMuted, bg: '#f1f5f9' };
}

function tituloVisita(v) {
  if (v.etiqueta_visita) return v.etiqueta_visita;
  if (v.tipo_visita === 'liquidado') return 'Liquidación';
  if (v.estado_visita === 'cobrado_admin') return 'Cobrado por administrador';
  if (v.estado_visita === 'no_pago') return 'No pago';
  return v.estado_visita || 'Visita';
}

function lineaHoraVisita(v) {
  if (!v?.fecha_evento) return null;
  const hora = fmtHoraSolo(v.fecha_evento);
  const entre = fmtMinutosEntre(v.minutos_desde_anterior);
  if (entre) return `${hora} · +${entre} desde el anterior`;
  if (v.orden_cronologico === 1) return `${hora} · 1.ª visita del día`;
  return hora;
}

function DetalleVisitaModal({ visita, onClose }) {
  if (!visita) return null;
  const refs = refsClienteVisita(visita);
  const ref = refCoordsVisita(visita);
  const visit = visitaCoords(visita);
  const g = labelGps(visita);
  const mapUrl = staticOsmMapUrl(refs, visit ? { ...visit, enRango: visita.cumple_gps } : null, {
    width: MAP_W,
    height: 220,
    zoom: visit && ref ? 17 : 16,
  });
  const mapsUrl = googleMapsCompararUrl(ref, visit);

  const abrirMaps = () => {
    if (!mapsUrl) return Alert.alert('Sin coordenadas', 'No hay puntos GPS para abrir en mapas.');
    Linking.openURL(mapsUrl).catch(() => Alert.alert('Mapas', 'No se pudo abrir Google Maps.'));
  };

  return (
    <Modal visible animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.modalOverlay}>
        <View style={styles.modalBox}>
          <ScrollView>
            <Text style={styles.modalTitle}>{visita.nombre_completo}</Text>
            {visita.cliente_id || visita.codigo_cliente ? (
              <Text style={styles.modalCodigo}>
                {[visita.codigo_cliente || visita.cliente_id, visita.cedula].filter(Boolean).join(' · ')}
              </Text>
            ) : null}
            <Text style={styles.modalSub}>{tituloVisita(visita)}</Text>
            {lineaHoraVisita(visita) ? (
              <Text style={styles.horaVisita}>{lineaHoraVisita(visita)}</Text>
            ) : null}
            <View style={[styles.gpsChipLarge, { backgroundColor: g.bg }]}>
              <Text style={[styles.gpsChipTxtLarge, { color: g.color }]}>{g.txt}</Text>
            </View>

            {mapUrl ? (
              <TouchableOpacity onPress={abrirMaps} activeOpacity={0.9}>
                <Image source={{ uri: mapUrl }} style={styles.mapImg} resizeMode="cover" />
                <Text style={styles.mapHint}>
                  Verde = punto de cobro · Amarillo = domicilio · Azul/Rojo = GPS del cobrador al registrar
                </Text>
              </TouchableOpacity>
            ) : (
              <Text style={styles.sinMapa}>Sin coordenadas suficientes para mostrar mapa.</Text>
            )}

            <View style={styles.coordBox}>
              <Text style={styles.coordTit}>Referencias del cliente</Text>
              {refs.length ? refs.map((r) => (
                <Text key={`${r.tipo}-${r.lat}`} style={styles.coordTxt}>
                  {r.tipo === 'cobro' ? 'Punto de cobro' : 'Domicilio'}: {r.lat.toFixed(6)}, {r.lng.toFixed(6)}
                </Text>
              )) : (
                <Text style={styles.coordTxt}>Sin GPS de domicilio ni punto de cobro</Text>
              )}
              <Text style={[styles.coordTit, { marginTop: 10 }]}>
                GPS del cobrador ({visita.estado_visita === 'no_pago' ? 'no pago' : 'cobro'})
              </Text>
              <Text style={styles.coordTxt}>
                {visit ? `${visit.lat.toFixed(6)}, ${visit.lng.toFixed(6)}` : 'Sin GPS en la visita'}
              </Text>
              {visita.distancia_metros != null ? (
                <Text style={styles.distTxt}>
                  Distancia a la referencia más cercana: {visita.distancia_metros} m (radio {RADIO_M} m).
                  {visita.estado_visita !== 'no_pago' && visita.gps_estado === 'fuera_rango'
                    ? ' Puede ser válido si encontró al cliente en otro lugar.'
                    : ''}
                  {visita.estado_visita === 'no_pago' && visita.gps_estado === 'fuera_rango'
                    ? ' Revise si el no pago fue real.'
                    : ''}
                </Text>
              ) : null}
              {visita.direccion ? <Text style={styles.dirTxt}>{visita.direccion}</Text> : null}
            </View>

            <PrimaryButton title="Abrir comparación en Google Maps" icon="map-marked-alt" onPress={abrirMaps} />
            <TouchableOpacity style={styles.cerrarBtn} onPress={onClose}>
              <Text style={styles.cerrarTxt}>Cerrar</Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

export default function CumplimientoGpsScreen() {
  const [fecha, setFecha] = useState(hoyISO());
  const [cobradores, setCobradores] = useState([]);
  const [expandido, setExpandido] = useState(null);
  const [visitas, setVisitas] = useState({});
  const [cargando, setCargando] = useState(true);
  const [cargandoDet, setCargandoDet] = useState(null);
  const [vista, setVista] = useState('lista');
  const [detalle, setDetalle] = useState(null);

  const cargar = useCallback(async () => {
    setCargando(true);
    const res = await adminGetCumplimientoResumen(fecha, { gps: 1 });
    if (res.success) setCobradores(res.data?.cobradores || []);
    setCargando(false);
  }, [fecha]);

  useFocusEffect(
    useCallback(() => {
      void cargar();
    }, [cargar])
  );

  const expandir = async (cob) => {
    const id = cob.cobrador_id;
    if (expandido === id) {
      setExpandido(null);
      return;
    }
    setExpandido(id);
    if (visitas[id]) return;
    setCargandoDet(id);
    const res = await adminGetCumplimientoDetalle(fecha, id, { gps: 1 });
    setCargandoDet(null);
    if (res.success) {
      const v = res.data?.cobradores?.[0]?.visitas || [];
      setVisitas((prev) => ({ ...prev, [id]: v }));
    }
  };

  const visitasExpandidas = useMemo(() => {
    if (!expandido) return [];
    return (visitas[expandido] || []).filter(
      (v) =>
        v.estado_visita === 'cobrado' ||
        v.estado_visita === 'cobrado_admin' ||
        v.estado_visita === 'no_pago' ||
        v.tipo_visita === 'liquidado' ||
        v.tipo_visita === 'cobrado'
    );
  }, [expandido, visitas]);

  const visitasMapa = useMemo(
    () =>
      visitasExpandidas.filter((v) => {
        const ref = refCoordsVisita(v);
        const visit = visitaCoords(v);
        return ref || visit;
      }),
    [visitasExpandidas]
  );

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={cargando} onRefresh={cargar} />}
      >
        <ScreenHeader
          titulo="Cumplimiento GPS"
          subtitulo={`Mapa de visitas · radio ${RADIO_M} m`}
          backTo={RUTAS.adminHome}
        />

        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.diasRow}>
          {diasRecientes(7).map((d) => (
            <TouchableOpacity
              key={d}
              style={[styles.chip, fecha === d && styles.chipOn]}
              onPress={() => {
                setFecha(d);
                setExpandido(null);
                setVisitas({});
              }}
            >
              <Text style={[styles.chipTxt, fecha === d && styles.chipTxtOn]}>
                {d === hoyISO() ? 'Hoy' : d.slice(5)}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        {cobradores.map((c) => {
          const gps = c.gps || {};
          const pct = gps.porcentaje_gps;
          const activo = expandido === c.cobrador_id;
          return (
            <View key={c.cobrador_id} style={styles.card}>
              <TouchableOpacity style={styles.cardHead} onPress={() => expandir(c)}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.nombre}>{c.cobrador}</Text>
                  <Text style={styles.meta}>
                    Ruta {c.visitadas}/{c.total_visitas} · Recaudado {fmt(c.monto_cobrado)}
                  </Text>
                  {pct != null ? (
                    <Text style={styles.gpsPct}>
                      GPS en rango: {pct}% ({gps.en_rango}/{gps.verificables_gps} verificables)
                    </Text>
                  ) : (
                    <Text style={styles.gpsPct}>Sin visitas verificables GPS</Text>
                  )}
                  {c.tiempos?.duracion_ruta_minutos != null ? (
                    <Text style={styles.tiemposMeta}>
                      Ruta: {fmtHoraSolo(c.tiempos.hora_primera_visita)} –{' '}
                      {fmtHoraSolo(c.tiempos.hora_ultima_visita)}
                      {c.tiempos.promedio_minutos_entre_visitas != null
                        ? ` · prom. ${fmtMinutosEntre(c.tiempos.promedio_minutos_entre_visitas)} entre visitas`
                        : ''}
                    </Text>
                  ) : null}
                </View>
                {cargandoDet === c.cobrador_id ? (
                  <ActivityIndicator size="small" color={COLORS.primary} />
                ) : (
                  <FaIcon name={activo ? 'chevron-up' : 'chevron-down'} size={14} color={COLORS.textMuted} />
                )}
              </TouchableOpacity>

              {activo ? (
                <View style={styles.tabs}>
                  <TouchableOpacity
                    style={[styles.tab, vista === 'lista' && styles.tabOn]}
                    onPress={() => setVista('lista')}
                  >
                    <Text style={[styles.tabTxt, vista === 'lista' && styles.tabTxtOn]}>Lista</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.tab, vista === 'mapa' && styles.tabOn]}
                    onPress={() => setVista('mapa')}
                  >
                    <Text style={[styles.tabTxt, vista === 'mapa' && styles.tabTxtOn]}>
                      Mapa ({visitasMapa.length})
                    </Text>
                  </TouchableOpacity>
                </View>
              ) : null}

              {activo && vista === 'lista'
                ? visitasExpandidas.map((v) => {
                    const g = labelGps(v);
                    return (
                      <TouchableOpacity
                        key={`${v.prestamo_id}-${v.cliente_id}`}
                        style={styles.visita}
                        onPress={() => setDetalle(v)}
                      >
                        <View style={{ flex: 1 }}>
                          <Text style={styles.visitaNombre}>{v.nombre_completo}</Text>
                          <Text style={styles.visitaSub}>
                            {[v.codigo_cliente || v.cliente_id, v.cedula].filter(Boolean).join(' · ')}
                            {(v.codigo_cliente || v.cliente_id || v.cedula) && tituloVisita(v) ? ' · ' : ''}
                            {tituloVisita(v)}
                            {v.ref_gps_tipo ? ` · Ref: ${v.ref_gps_tipo}` : ''}
                          </Text>
                          {lineaHoraVisita(v) ? (
                            <Text style={styles.horaVisita}>{lineaHoraVisita(v)}</Text>
                          ) : null}
                        </View>
                        <View style={[styles.gpsChip, { backgroundColor: g.bg }]}>
                          <Text style={[styles.gpsChipTxt, { color: g.color }]}>{g.txt}</Text>
                        </View>
                        <FaIcon name="chevron-right" size={12} color={COLORS.textMuted} style={{ marginLeft: 6 }} />
                      </TouchableOpacity>
                    );
                  })
                : null}

              {activo && vista === 'mapa'
                ? visitasMapa.map((v) => {
                    const ref = refCoordsVisita(v);
                    const visit = visitaCoords(v);
                    const mapUrl = staticOsmMapUrl(ref, visit ? { ...visit, enRango: v.cumple_gps } : null, {
                      width: MAP_W - 32,
                      height: 140,
                    });
                    const g = labelGps(v);
                    return (
                      <TouchableOpacity
                        key={`map-${v.prestamo_id}`}
                        style={styles.mapCard}
                        onPress={() => setDetalle(v)}
                      >
                        <View style={styles.mapCardHead}>
                          <Text style={styles.visitaNombre}>{v.nombre_completo}</Text>
                          <View style={[styles.gpsChip, { backgroundColor: g.bg }]}>
                            <Text style={[styles.gpsChipTxt, { color: g.color }]}>{g.txt}</Text>
                          </View>
                        </View>
                        <Text style={styles.visitaSub}>
                          {[v.codigo_cliente || v.cliente_id, v.cedula].filter(Boolean).join(' · ')}
                          {(v.codigo_cliente || v.cliente_id || v.cedula) && tituloVisita(v) ? ' · ' : ''}
                          {tituloVisita(v)}
                        </Text>
                        {mapUrl ? (
                          <Image source={{ uri: mapUrl }} style={styles.mapThumb} resizeMode="cover" />
                        ) : (
                          <Text style={styles.sinMapa}>Sin mapa</Text>
                        )}
                      </TouchableOpacity>
                    );
                  })
                : null}

              {activo && !visitasExpandidas.length && !cargandoDet ? (
                <Text style={styles.vacioDet}>Sin visitas registradas este día.</Text>
              ) : null}
            </View>
          );
        })}

        {!cargando && !cobradores.length ? (
          <Text style={styles.vacio}>Sin datos de cobradores para esta fecha.</Text>
        ) : null}
      </ScrollView>

      <DetalleVisitaModal visita={detalle} onClose={() => setDetalle(null)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bgScreen },
  content: { padding: 20, paddingBottom: 40 },
  diasRow: { marginBottom: 16, maxHeight: 44 },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginRight: 8,
  },
  chipOn: { backgroundColor: '#0f766e', borderColor: '#0f766e' },
  chipTxt: { fontSize: 13, fontWeight: '700', color: COLORS.textMuted },
  chipTxtOn: { color: COLORS.white },
  card: {
    backgroundColor: COLORS.white,
    borderRadius: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: 'hidden',
  },
  cardHead: { flexDirection: 'row', alignItems: 'center', padding: 16 },
  nombre: { fontSize: 16, fontWeight: '800', color: COLORS.text },
  meta: { fontSize: 12, color: COLORS.textMuted, marginTop: 4 },
  gpsPct: { fontSize: 12, fontWeight: '700', color: '#0f766e', marginTop: 6 },
  tabs: { flexDirection: 'row', borderTopWidth: 1, borderTopColor: COLORS.border },
  tab: { flex: 1, paddingVertical: 10, alignItems: 'center' },
  tabOn: { backgroundColor: '#ecfdf5' },
  tabTxt: { fontSize: 13, fontWeight: '700', color: COLORS.textMuted },
  tabTxtOn: { color: '#0f766e' },
  visita: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  visitaNombre: { fontSize: 14, fontWeight: '700', color: COLORS.text },
  visitaSub: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
  horaVisita: { fontSize: 11, color: COLORS.primary, fontWeight: '600', marginTop: 2 },
  tiemposMeta: { fontSize: 11, color: COLORS.textMuted, marginTop: 4 },
  gpsChip: { borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4, maxWidth: 130 },
  gpsChipTxt: { fontSize: 10, fontWeight: '800', textAlign: 'center' },
  mapCard: {
    padding: 12,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  mapCardHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  mapThumb: { width: '100%', height: 140, borderRadius: 10, marginTop: 8, backgroundColor: '#e2e8f0' },
  vacio: { textAlign: 'center', color: COLORS.textMuted, marginTop: 24 },
  vacioDet: { textAlign: 'center', color: COLORS.textMuted, padding: 16, fontSize: 12 },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  modalBox: {
    backgroundColor: COLORS.white,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    maxHeight: '92%',
  },
  modalTitle: { fontSize: 18, fontWeight: '800', color: COLORS.text },
  modalCodigo: { fontSize: 12, fontWeight: '700', color: COLORS.primary, marginBottom: 4 },
  modalSub: { fontSize: 13, color: COLORS.textMuted, marginTop: 4, marginBottom: 10 },
  gpsChipLarge: { alignSelf: 'flex-start', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6, marginBottom: 12 },
  gpsChipTxtLarge: { fontSize: 12, fontWeight: '800' },
  mapImg: { width: '100%', height: 220, borderRadius: 12, backgroundColor: '#e2e8f0' },
  mapHint: { fontSize: 10, color: COLORS.textMuted, marginTop: 6, marginBottom: 12, lineHeight: 15 },
  sinMapa: { fontSize: 12, color: COLORS.textMuted, fontStyle: 'italic', marginVertical: 8 },
  coordBox: {
    backgroundColor: COLORS.bgScreen,
    borderRadius: 12,
    padding: 14,
    marginBottom: 16,
  },
  coordTit: { fontSize: 11, fontWeight: '800', color: COLORS.textMuted, textTransform: 'uppercase' },
  coordTxt: { fontSize: 13, color: COLORS.text, marginTop: 4, fontFamily: 'monospace' },
  distTxt: { fontSize: 13, fontWeight: '700', color: '#0f766e', marginTop: 10 },
  dirTxt: { fontSize: 12, color: COLORS.textMuted, marginTop: 8 },
  cerrarBtn: { alignItems: 'center', padding: 14, marginTop: 4 },
  cerrarTxt: { color: COLORS.textMuted, fontWeight: '600' },
});
