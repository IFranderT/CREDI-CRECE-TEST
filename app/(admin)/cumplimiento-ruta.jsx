import React, { useCallback, useState, useRef, memo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { RUTAS } from '../../src/utils/navigation';
import {
  adminGetCumplimientoResumen,
  adminGetCumplimientoDetalle,
  adminReabrirCierreDia,
  adminCerrarCierreDia,
} from '../../src/services/adminCloud';
import { fetchAdminCached, invalidateAdminCache } from '../../src/utils/adminFetchCache';
import { fmtHoraSolo, fmtMinutosEntre } from '../../src/utils/fechasNav';
import NavegadorFecha, { hoyISO } from '../../src/components/NavegadorFecha';
import { ScreenHeader, FaIcon, StatCard } from '../../src/components/ui';
import { COLORS, SHADOW, fmt } from '../../src/constants/theme';

const CACHE_TTL_MS = 45000;

function resolverEstadoVisita(visita) {
  const estado = visita?.estado_visita;
  if (estado === 'cobrado' || estado === 'cobrado_admin' || estado === 'no_pago') return estado;
  if (estado === 'pendiente') return 'pendiente';
  if (visita?.pago_hoy_id) {
    const lbl = String(visita?.etiqueta_visita || '').toLowerCase();
    return lbl.includes('admin') ? 'cobrado_admin' : 'cobrado';
  }
  if (visita?.tipo_visita === 'liquidado' || visita?.tipo_visita === 'cobrado') {
    const lbl = String(visita?.etiqueta_visita || '').toLowerCase();
    return lbl.includes('admin') ? 'cobrado_admin' : 'cobrado';
  }
  if (visita?.motivo_no_pago) return 'no_pago';
  return 'pendiente';
}

function colorEstado(visita) {
  if (typeof visita !== 'string' && visita?.tipo_visita === 'liquidado') {
    const porAdmin =
      visita?.estado_visita === 'cobrado_admin' ||
      Number(visita?.registrado_por_admin) === 1 ||
      String(visita?.etiqueta_visita || '').toLowerCase().includes('admin');
    return {
      bg: porAdmin ? '#dbeafe' : '#ecfdf5',
      text: porAdmin ? '#1d4ed8' : '#047857',
      label: porAdmin ? 'Liquidado admin' : 'Liquidado',
    };
  }
  const estado = typeof visita === 'string' ? visita : resolverEstadoVisita(visita);
  if (estado === 'cobrado') return { bg: COLORS.successBg, text: COLORS.success, label: 'Cobrado' };
  if (estado === 'cobrado_admin') return { bg: '#dbeafe', text: '#1d4ed8', label: 'Cobrado admin' };
  if (estado === 'no_pago') return { bg: COLORS.warningBg, text: COLORS.warning, label: 'No pago' };
  return { bg: '#f1f5f9', text: COLORS.textMuted, label: 'Pendiente' };
}

function textoMontoVisita(visita) {
  const estado = resolverEstadoVisita(visita);
  const cobrado =
    visita?.tipo_visita === 'liquidado' ||
    estado === 'cobrado' ||
    estado === 'cobrado_admin';
  if (cobrado) {
    const m = visita?.monto_cobrado ?? visita?.monto_programado;
    return m ? `Cobró ${fmt(m)}` : null;
  }
  return visita?.monto_programado ? `Cuota ${fmt(visita.monto_programado)}` : null;
}

function lineaHoraVisita(v) {
  if (!v?.fecha_evento) return null;
  const hora = fmtHoraSolo(v.fecha_evento);
  const entre = fmtMinutosEntre(v.minutos_desde_anterior);
  if (entre) return `${hora} · +${entre} desde el anterior`;
  if (v.orden_cronologico === 1) return `${hora} · 1.ª visita del día`;
  return hora;
}

function BarraProgreso({ pct }) {
  const p = Math.min(100, Math.max(0, pct || 0));
  const color = p >= 80 ? COLORS.success : p >= 50 ? COLORS.warning : COLORS.danger;
  return (
    <View style={styles.barWrap}>
      <View style={[styles.barFill, { width: `${p}%`, backgroundColor: color }]} />
    </View>
  );
}

/** Monto recaudado en barra ancha (evita partir C$ en cuadrículas estrechas). */
function BannerRecaudado({ label = 'Recaudado', monto, variant = 'cobrador' }) {
  const esGlobal = variant === 'global';
  return (
    <View
      style={[
        styles.recaudadoBanner,
        esGlobal ? styles.recaudadoBannerGlobal : styles.recaudadoBannerCobrador,
      ]}
    >
      <Text style={styles.recaudadoBannerLbl}>{label}</Text>
      <View style={styles.recaudadoBannerValWrap}>
        <Text
          style={[
            styles.recaudadoBannerVal,
            { color: esGlobal ? COLORS.success : COLORS.primary },
          ]}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.5}
        >
          {fmt(monto)}
        </Text>
      </View>
    </View>
  );
}

const TarjetaCobrador = memo(function TarjetaCobrador({
  item,
  expandido,
  onToggle,
  cargandoDetalle,
  onReabrirDia,
  onCerrarDia,
  reabriendoId,
  cerrandoId,
  labelRecaudado,
  esHoy,
}) {
  return (
    <View style={styles.card}>
      <TouchableOpacity style={styles.cardHead} onPress={onToggle} activeOpacity={0.85}>
        <View style={{ flex: 1 }}>
          <Text style={styles.cobradorNombre}>{item.cobrador}</Text>
          <Text style={styles.cobradorMeta}>
            {item.visitadas}/{item.total_visitas} visitas · {item.porcentaje}%
          </Text>
          {item.tiempos?.duracion_ruta_minutos != null ? (
            <Text style={styles.tiemposMeta}>
              {fmtHoraSolo(item.tiempos.hora_primera_visita)} –{' '}
              {fmtHoraSolo(item.tiempos.hora_ultima_visita)}
              {item.tiempos.promedio_minutos_entre_visitas != null
                ? ` · prom. ${fmtMinutosEntre(item.tiempos.promedio_minutos_entre_visitas)} entre visitas`
                : ''}
            </Text>
          ) : null}
          <BarraProgreso pct={item.porcentaje} />
        </View>
        {cargandoDetalle ? (
          <ActivityIndicator size="small" color={COLORS.primary} />
        ) : (
          <FaIcon name={expandido ? 'chevron-up' : 'chevron-down'} size={14} color={COLORS.textMuted} />
        )}
      </TouchableOpacity>

      <View style={styles.statsRow}>
        <View style={[styles.miniStat, { backgroundColor: COLORS.successBg }]}>
          <Text style={[styles.miniVal, { color: COLORS.success }]}>{item.cobrado}</Text>
          <Text style={styles.miniLbl}>Cobrados</Text>
        </View>
        {(item.liquidado ?? 0) > 0 ? (
          <View style={[styles.miniStat, { backgroundColor: '#ecfdf5' }]}>
            <Text style={[styles.miniVal, { color: '#047857' }]}>{item.liquidado}</Text>
            <Text style={styles.miniLbl}>Liquidados</Text>
          </View>
        ) : null}
        <View style={[styles.miniStat, { backgroundColor: COLORS.warningBg }]}>
          <Text style={[styles.miniVal, { color: COLORS.warning }]}>{item.no_pago}</Text>
          <Text style={styles.miniLbl}>No pago</Text>
        </View>
        <View style={[styles.miniStat, { backgroundColor: '#f1f5f9' }]}>
          <Text style={[styles.miniVal, { color: COLORS.textMuted }]}>{item.pendiente}</Text>
          <Text style={styles.miniLbl}>Pendiente</Text>
        </View>
      </View>
      <BannerRecaudado label={labelRecaudado} monto={item.monto_cobrado} />

      {item.cierre_caja ? (
        <View style={styles.cierreOk}>
          <FaIcon name="lock" size={12} color={COLORS.success} />
          <Text style={styles.cierreTxt}>
            Caja cerrada · {fmt(item.cierre_caja.monto_efectivo)} · {item.cierre_caja.transacciones} trans.
          </Text>
          {esHoy ? (
            <TouchableOpacity
              style={styles.btnReabrir}
              onPress={() => onReabrirDia?.(item)}
              disabled={reabriendoId === item.cobrador_id}
            >
              {reabriendoId === item.cobrador_id ? (
                <ActivityIndicator size="small" color="#b45309" />
              ) : (
                <Text style={styles.btnReabrirTxt}>Reabrir dia</Text>
              )}
            </TouchableOpacity>
          ) : null}
        </View>
      ) : (
        <View style={styles.cierrePend}>
          <FaIcon name="lock-open" size={12} color={COLORS.textMuted} />
          <Text style={styles.cierreTxtPend}>Sin cierre de caja</Text>
          <TouchableOpacity
            style={styles.btnCerrar}
            onPress={() => onCerrarDia?.(item)}
            disabled={cerrandoId === item.cobrador_id}
          >
            {cerrandoId === item.cobrador_id ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <Text style={styles.btnCerrarTxt}>
                {esHoy ? 'Cerrar caja' : 'Cerrar caja olvidada'}
              </Text>
            )}
          </TouchableOpacity>
        </View>
      )}

      {expandido && item.visitas?.length > 0 && (
        <View style={styles.detalle}>
          {item.visitas.map((v) => {
            const e = colorEstado(v);
            const montoTxt = textoMontoVisita(v);
            return (
              <View key={`${v.prestamo_id}-${v.cliente_id}`} style={styles.visitaRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.visitaNombre}>{v.nombre_completo}</Text>
                  <Text style={styles.visitaSub}>
                    #{v.orden_visita ?? '—'} · {v.cedula}
                    {montoTxt ? ` · ${montoTxt}` : ''}
                  </Text>
                  {v.etiqueta_visita && v.tipo_visita === 'liquidado' ? (
                    <Text style={styles.etiquetaLiq}>{v.etiqueta_visita}</Text>
                  ) : v.etiqueta_visita ? (
                    <Text style={styles.etiquetaVisita}>{v.etiqueta_visita}</Text>
                  ) : null}
                  {v.motivo_no_pago ? (
                    <Text style={styles.motivo}>Motivo: {v.motivo_no_pago}</Text>
                  ) : null}
                  {lineaHoraVisita(v) ? (
                    <Text style={styles.horaVisita}>{lineaHoraVisita(v)}</Text>
                  ) : null}
                </View>
                <View style={[styles.estadoChip, { backgroundColor: e.bg }]}>
                  <Text style={[styles.estadoChipTxt, { color: e.text }]}>{e.label}</Text>
                </View>
              </View>
            );
          })}
        </View>
      )}

      {expandido && !cargandoDetalle && !item.visitas?.length && (
        <Text style={styles.sinVisitas}>
          {esHoy ? 'Sin visitas programadas para hoy' : 'Sin visitas programadas para este día'}
        </Text>
      )}
    </View>
  );
});

export default function CumplimientoRutaScreen() {
  const [fecha, setFecha] = useState(() => hoyISO());
  const [data, setData] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [expandido, setExpandido] = useState(null);
  const [cargandoDetalle, setCargandoDetalle] = useState(null);
  const [reabriendoId, setReabriendoId] = useState(null);
  const [cerrandoId, setCerrandoId] = useState(null);
  const fechaRef = useRef(fecha);
  fechaRef.current = fecha;

  const esHoy = fecha === hoyISO();
  const labelRecaudado = esHoy ? 'Recaudado hoy' : 'Recaudado del día';

  const cargarResumen = useCallback(async (forzar = false, fechaOverride) => {
    const dia = fechaOverride || fechaRef.current;
    if (forzar) invalidateAdminCache(`cumplimiento:${dia}`);
    setCargando(true);
    const res = await fetchAdminCached(
      `cumplimiento:${dia}`,
      forzar ? 0 : CACHE_TTL_MS,
      () => adminGetCumplimientoResumen(dia)
    );
    if (res.success) setData(res.data);
    else if (!res.offline) Alert.alert('Error', res.message || 'No se pudo cargar el cumplimiento');
    setCargando(false);
  }, []);

  const cambiarFecha = useCallback(
    (nueva) => {
      if (!nueva || nueva === fechaRef.current) return;
      setFecha(nueva);
      setExpandido(null);
      setData(null);
      void cargarResumen(true, nueva);
    },
    [cargarResumen]
  );

  const cargarDetalleCobrador = useCallback(async (cobradorId) => {
    setCargandoDetalle(cobradorId);
    const res = await adminGetCumplimientoDetalle(fechaRef.current, cobradorId);
    setCargandoDetalle(null);
    if (!res.success) {
      Alert.alert('Error', res.message || 'No se pudo cargar el detalle');
      return;
    }
    const fila = res.data?.cobradores?.[0];
    if (!fila) return;
    setData((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        cobradores: prev.cobradores.map((c) =>
          c.cobrador_id === cobradorId
            ? {
                ...c,
                ...fila,
                // Conservar totales de cobros del resumen batch (fuente de cierre).
                monto_cobrado: c.monto_cobrado ?? fila.monto_cobrado,
                cobros_registrados: c.cobros_registrados ?? fila.cobros_registrados ?? fila.cobrado,
                visitas: fila.visitas || [],
              }
            : c
        ),
      };
    });
  }, []);

  const onCerrarDia = useCallback(
    (cob) => {
      const dia = fechaRef.current;
      const monto = Number(cob.monto_cobrado || 0);
      const trans = Number(cob.cobros_registrados ?? cob.cobrado ?? 0);
      const esDiaHoy = dia === hoyISO();
      Alert.alert(
        esDiaHoy ? 'Cerrar caja del cobrador' : 'Cerrar caja olvidada',
        `Registrar cierre de ${cob.cobrador} el ${dia}?\n\nEfectivo: ${fmt(monto)}\nCobros: ${trans}`,
        [
          { text: 'Cancelar', style: 'cancel' },
          {
            text: 'Cerrar caja',
            onPress: async () => {
              setCerrandoId(cob.cobrador_id);
              const res = await adminCerrarCierreDia(cob.cobrador_id, dia, {
                monto_efectivo: monto,
                transacciones: trans,
              });
              setCerrandoId(null);
              if (res.success) {
                invalidateAdminCache(`cumplimiento:${dia}`);
                await cargarResumen(true, dia);
                Alert.alert('Listo', res.message || 'Caja cerrada.');
              } else if (res.ya_cerrado) {
                invalidateAdminCache(`cumplimiento:${dia}`);
                await cargarResumen(true, dia);
                Alert.alert('Ya estaba cerrada', res.message || 'La caja ya estaba registrada.');
              } else {
                Alert.alert('Error', res.message || 'No se pudo cerrar la caja');
              }
            },
          },
        ]
      );
    },
    [cargarResumen]
  );

  const onReabrirDia = useCallback(
    (cob) => {
      const dia = fechaRef.current;
      Alert.alert(
        'Reabrir dia del cobrador',
        `Permitir a ${cob.cobrador} volver a operar y cerrar caja de nuevo el ${dia}?`,
        [
          { text: 'Cancelar', style: 'cancel' },
          {
            text: 'Reabrir',
            style: 'destructive',
            onPress: async () => {
              setReabriendoId(cob.cobrador_id);
              const res = await adminReabrirCierreDia(cob.cobrador_id, dia);
              setReabriendoId(null);
              if (res.success) {
                invalidateAdminCache(`cumplimiento:${dia}`);
                await cargarResumen(true, dia);
                Alert.alert('Listo', res.message || 'Dia reabierto.');
              } else {
                Alert.alert('Error', res.message || 'No se pudo reabrir');
              }
            },
          },
        ]
      );
    },
    [cargarResumen]
  );

  const onToggleCobrador = useCallback(
    (cobradorId) => {
      setExpandido((prev) => {
        if (prev === cobradorId) return null;
        const cob = data?.cobradores?.find((c) => c.cobrador_id === cobradorId);
        if (cob && !cob.visitas?.length) cargarDetalleCobrador(cobradorId);
        return cobradorId;
      });
    },
    [data, cargarDetalleCobrador]
  );

  useFocusEffect(
    useCallback(() => {
      void cargarResumen(false, fechaRef.current);
    }, [cargarResumen])
  );

  const global = data?.resumen_global;
  const cobradores = data?.cobradores || [];

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl refreshing={cargando} onRefresh={() => cargarResumen(true)} />
        }
      >
        <ScreenHeader
          titulo="Cumplimiento de ruta"
          subtitulo={data ? `${data.dia_cobro} · ${data.fecha}` : fecha}
          backTo={RUTAS.adminHome}
        />

        <NavegadorFecha fecha={fecha} onChange={cambiarFecha} />

        {!esHoy ? (
          <Text style={styles.avisoHistorico}>
            Consultando un día anterior. Puede revisar visitas, cobros y cierres de esa fecha.
          </Text>
        ) : null}

        {cargando && !data ? (
          <View style={styles.loadingBox}>
            <ActivityIndicator size="large" color={COLORS.primary} />
            <Text style={styles.loadingTxt}>Cargando resumen…</Text>
          </View>
        ) : (
          <>
            {global && (
              <View style={styles.globalCard}>
                <Text style={styles.globalTitulo}>
                  {esHoy ? 'Resumen del dia' : `Resumen del ${fecha}`}
                </Text>
                <View style={styles.globalRow}>
                  <StatCard
                    label="Cumplimiento"
                    value={`${global.porcentaje}%`}
                    color={global.porcentaje >= 70 ? COLORS.success : COLORS.warning}
                    bg={global.porcentaje >= 70 ? COLORS.successBg : COLORS.warningBg}
                  />
                  <View style={{ width: 10 }} />
                  <StatCard
                    label="Visitas hechas"
                    value={`${global.visitadas}/${global.total_visitas}`}
                    color={COLORS.primary}
                  />
                </View>
                <BannerRecaudado
                  label={labelRecaudado}
                  monto={global.monto_cobrado}
                  variant="global"
                />
              </View>
            )}

            <Text style={styles.seccion}>Por cobrador ({cobradores.length})</Text>
            <Text style={styles.hint}>Toque un cobrador para ver el detalle de visitas</Text>

            {cobradores.length === 0 ? (
              <View style={styles.empty}>
                <Text style={styles.emptyTxt}>No hay cobradores activos</Text>
              </View>
            ) : (
              cobradores.map((c) => (
                <TarjetaCobrador
                  key={c.cobrador_id}
                  item={c}
                  expandido={expandido === c.cobrador_id}
                  cargandoDetalle={cargandoDetalle === c.cobrador_id}
                  onToggle={() => onToggleCobrador(c.cobrador_id)}
                  onReabrirDia={onReabrirDia}
                  onCerrarDia={onCerrarDia}
                  reabriendoId={reabriendoId}
                  cerrandoId={cerrandoId}
                  labelRecaudado={labelRecaudado}
                  esHoy={esHoy}
                />
              ))
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bgScreen },
  content: { padding: 20, paddingBottom: 40 },
  avisoHistorico: {
    fontSize: 12,
    color: COLORS.textMuted,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 14,
    lineHeight: 18,
  },
  loadingBox: { alignItems: 'center', marginTop: 48, gap: 12 },
  loadingTxt: { color: COLORS.textMuted, fontWeight: '600' },
  globalCard: {
    backgroundColor: COLORS.white,
    borderRadius: 18,
    padding: 16,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: COLORS.border,
    ...SHADOW,
  },
  globalTitulo: {
    fontSize: 13,
    fontWeight: '800',
    color: COLORS.textMuted,
    marginBottom: 12,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  globalRow: { flexDirection: 'row' },
  seccion: { fontSize: 14, fontWeight: '700', color: COLORS.textMuted, marginBottom: 4 },
  hint: { fontSize: 12, color: COLORS.textMuted, marginBottom: 12, fontStyle: 'italic' },
  card: {
    backgroundColor: COLORS.white,
    borderRadius: 18,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    ...SHADOW,
  },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  cobradorNombre: { fontSize: 17, fontWeight: '800', color: COLORS.text },
  cobradorMeta: { fontSize: 12, color: COLORS.textMuted, marginTop: 4, marginBottom: 8, fontWeight: '600' },
  tiemposMeta: { fontSize: 11, color: COLORS.primary, fontWeight: '600', marginBottom: 6 },
  horaVisita: { fontSize: 11, color: COLORS.primary, fontWeight: '600', marginTop: 2 },
  barWrap: { height: 6, backgroundColor: '#e2e8f0', borderRadius: 3, overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: 3 },
  statsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
  miniStat: { flex: 1, minWidth: '28%', borderRadius: 12, padding: 10, alignItems: 'center' },
  miniVal: { fontSize: 18, fontWeight: '800' },
  miniLbl: { fontSize: 10, color: COLORS.textMuted, marginTop: 2, fontWeight: '600' },
  recaudadoBanner: {
    marginTop: 10,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderWidth: 1,
    alignSelf: 'stretch',
  },
  recaudadoBannerGlobal: {
    backgroundColor: COLORS.successBg,
    borderColor: '#86efac',
  },
  recaudadoBannerCobrador: {
    backgroundColor: '#eff6ff',
    borderColor: '#bfdbfe',
  },
  recaudadoBannerLbl: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginBottom: 4,
  },
  recaudadoBannerValWrap: { width: '100%', minHeight: 28, justifyContent: 'center' },
  recaudadoBannerVal: { fontSize: 22, fontWeight: '800', width: '100%' },
  cierreOk: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 12,
    padding: 10,
    backgroundColor: COLORS.successBg,
    borderRadius: 10,
  },
  cierreTxt: { fontSize: 12, color: COLORS.success, fontWeight: '600', flex: 1, minWidth: 120 },
  btnReabrir: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#fff7ed',
    borderWidth: 1,
    borderColor: '#fdba74',
  },
  btnReabrirTxt: { fontSize: 11, fontWeight: '800', color: '#b45309' },
  cierrePend: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 12,
    padding: 10,
    backgroundColor: '#f8fafc',
    borderRadius: 10,
  },
  cierreTxtPend: { fontSize: 12, color: COLORS.textMuted, fontWeight: '600', flex: 1, minWidth: 100 },
  btnCerrar: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: COLORS.primary,
    minWidth: 120,
    alignItems: 'center',
  },
  btnCerrarTxt: { fontSize: 11, fontWeight: '800', color: '#fff' },
  detalle: { marginTop: 14, borderTopWidth: 1, borderTopColor: COLORS.border, paddingTop: 8 },
  visitaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
    gap: 10,
  },
  visitaNombre: { fontSize: 14, fontWeight: '700', color: COLORS.text },
  visitaSub: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
  etiquetaVisita: { fontSize: 11, color: COLORS.primary, marginTop: 3, fontWeight: '600' },
  etiquetaLiq: { fontSize: 11, color: '#047857', marginTop: 3, fontWeight: '600' },
  motivo: { fontSize: 11, color: COLORS.warning, marginTop: 4, fontStyle: 'italic' },
  estadoChip: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8 },
  estadoChipTxt: { fontSize: 11, fontWeight: '800' },
  sinVisitas: { fontSize: 13, color: COLORS.textMuted, marginTop: 12, textAlign: 'center', fontStyle: 'italic' },
  empty: { alignItems: 'center', padding: 40, backgroundColor: COLORS.white, borderRadius: 18 },
  emptyTxt: { fontWeight: '700', color: COLORS.text },
});
