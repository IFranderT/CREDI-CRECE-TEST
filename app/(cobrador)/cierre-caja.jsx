import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Alert,
  TouchableOpacity,
  ActivityIndicator,
  ScrollView,
  RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { goBackOr, RUTAS } from '../../src/utils/navigation';
import { useAuthStore } from '../../src/store/useAuthStore';
import { obtenerEstadoCierreHoy, registrarCierreCaja } from '../../src/database/queries';
import { sincronizarCobrador } from '../../src/services/cobradorEngine';
import { obtenerGpsCampo } from '../../src/utils/geolocalizacion';
import { getGpsCacheCobrador } from '../../src/utils/gpsCacheCobrador';
import { hoyISO } from '../../src/utils/zonaHoraria';
import { ScreenHeader, PrimaryButton, StatCard } from '../../src/components/ui';
import BannerCajaCerrada from '../../src/components/BannerCajaCerrada';
import { COLORS, fmt } from '../../src/constants/theme';

export default function CierreCajaScreen() {
  const router = useRouter();
  const { usuario } = useAuthStore();
  const [fechaHoy, setFechaHoy] = useState(() => hoyISO());
  const [cargando, setCargando] = useState(true);
  const [cerrando, setCerrando] = useState(false);
  const [refrescando, setRefrescando] = useState(false);
  const [resumen, setResumen] = useState({
    transacciones: 0,
    monto_total: 0,
    pendientes_sync: 0,
    ya_cerrado: false,
    cierre: null,
  });
  const montadoRef = useRef(false);

  const yaCerrado = resumen.ya_cerrado;
  const ocupado = cargando || cerrando;

  const cargar = useCallback(
    async ({ silencioso = false } = {}) => {
      if (!usuario?.id) return;
      const hoy = hoyISO();
      setFechaHoy(hoy);
      if (!silencioso) setCargando(true);
      try {
        const r = await obtenerEstadoCierreHoy(usuario.id);
        setResumen(r);
      } catch (e) {
        console.warn('[cierre cargar]', e?.message || e);
        Alert.alert('Error', 'No se pudo cargar el estado de caja. Intente de nuevo.');
      } finally {
        if (!silencioso) setCargando(false);
      }
    },
    [usuario?.id]
  );

  useEffect(() => {
    void cargar({ silencioso: montadoRef.current });
    montadoRef.current = true;
  }, [usuario?.id, cargar]);

  useFocusEffect(
    useCallback(() => {
      // Recalcula "hoy" cada vez que entra (evita chips/fecha pegados del día anterior).
      void cargar({ silencioso: montadoRef.current });
    }, [cargar])
  );

  const onRefresh = useCallback(async () => {
    setRefrescando(true);
    try {
      await cargar({ silencioso: true });
    } finally {
      setRefrescando(false);
    }
  }, [cargar]);

  const cerrar = () => {
    if (resumen.ya_cerrado || cerrando || cargando) return;
    const hoy = hoyISO();
    setFechaHoy(hoy);
    if ((resumen.pendientes_sync_total || 0) > 0 || resumen.desalineado) {
      Alert.alert(
        'No se puede cerrar aún',
        (resumen.pendientes_sync_total || 0) > 0
          ? `Hay ${resumen.pendientes_sync_total} registro(s) por sincronizar. Toque sync en la ruta y vuelva a intentar.`
          : 'Nube y celular no coinciden. Deslice hacia abajo para actualizar o sincronice primero.'
      );
      return;
    }

    Alert.alert(
      'Confirmar cierre',
      `Fecha: ${hoy}\nEfectivo: ${fmt(resumen.monto_total)}\nTransacciones: ${resumen.transacciones}`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Cerrar caja',
          onPress: () => {
            void (async () => {
              setCerrando(true);
              try {
                const gps = await obtenerGpsCampo(getGpsCacheCobrador());
                const reg = await registrarCierreCaja(
                  usuario.id,
                  resumen.monto_total,
                  resumen.transacciones,
                  gps.latitude ?? 0,
                  gps.longitude ?? 0,
                  { fecha: hoy }
                );

                if (!reg.success) {
                  if (reg.yaCerrado && reg.cierre) {
                    setResumen((prev) => ({
                      ...prev,
                      ya_cerrado: true,
                      cierre: reg.cierre,
                      monto_total: Number(reg.cierre.monto_efectivo ?? prev.monto_total),
                      transacciones: Number(reg.cierre.transacciones ?? prev.transacciones),
                    }));
                    Alert.alert('Caja ya cerrada', reg.message || 'Cierre ya registrado.');
                    return;
                  }
                  Alert.alert('No permitido', reg.message || 'No se pudo registrar el cierre.');
                  void cargar({ silencioso: true });
                  return;
                }

                setResumen((prev) => ({
                  ...prev,
                  ya_cerrado: true,
                  cierre: {
                    id: reg.id,
                    fecha_cierre: hoy,
                    monto_efectivo: reg.monto,
                    transacciones: reg.transacciones,
                    is_synced: reg.sincronizado ? 1 : 0,
                  },
                  monto_total: reg.monto,
                  transacciones: reg.transacciones,
                }));

                if (!reg.sincronizado) {
                  void sincronizarCobrador(usuario.id, {
                    silencioso: true,
                    redescargarRuta: false,
                    revisarCartera: false,
                  });
                }

                Alert.alert('Cierre registrado', `Caja del ${hoy} guardada correctamente.`, [
                  {
                    text: 'OK',
                    onPress: () => goBackOr(RUTAS.cobradorRuta),
                  },
                ]);
              } catch (e) {
                console.warn('[cierre registrar]', e?.message || e);
                Alert.alert('Error', e?.message || 'No se pudo registrar el cierre. Intente de nuevo.');
              } finally {
                setCerrando(false);
              }
            })();
          },
        },
      ]
    );
  };

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.page}>
        <ScreenHeader
          titulo={yaCerrado ? 'Caja cerrada' : 'Arqueo de caja'}
          subtitulo={`Resumen de hoy · ${fechaHoy}`}
          backTo={RUTAS.cobradorRuta}
        />

        <TouchableOpacity
          style={styles.linkOlvidados}
          onPress={() => router.push('/(cobrador)/cobros-historial')}
          disabled={ocupado}
        >
          <Text style={styles.linkOlvidadosTitulo}>¿Olvidó cerrar un día anterior?</Text>
          <Text style={styles.linkOlvidadosSub}>
            Vaya a Cobros de días anteriores y use el botón de abajo en ese día.
          </Text>
        </TouchableOpacity>

        <ScrollView
          style={styles.panelScroll}
          contentContainerStyle={styles.panelScrollContent}
          refreshControl={
            <RefreshControl refreshing={refrescando} onRefresh={onRefresh} colors={[COLORS.primary]} />
          }
        >
          <View style={styles.panel}>
            {ocupado ? (
              <View style={styles.estadoCarga}>
                <ActivityIndicator size="large" color={COLORS.primary} />
                <Text style={styles.estadoCargaTxt}>
                  {cerrando ? 'Registrando cierre de caja...' : 'Consultando estado de caja...'}
                </Text>
              </View>
            ) : null}

            <View
              style={[styles.panelInner, ocupado && styles.panelOculto]}
              pointerEvents={ocupado ? 'none' : 'auto'}
            >
              {yaCerrado ? <BannerCajaCerrada cierre={resumen.cierre || resumen} /> : null}

              <View style={styles.row}>
                <StatCard
                  label={resumen.paridad_nube ? 'Recaudado hoy (nube = celular)' : 'Recaudado hoy'}
                  value={fmt(resumen.monto_recaudado ?? resumen.monto_confirmado ?? resumen.monto_total)}
                  color={resumen.paridad_nube ? COLORS.success : COLORS.primary}
                  bg={resumen.paridad_nube ? COLORS.successBg : undefined}
                />
              </View>
              {resumen.desalineado ? (
                <Text style={styles.notaDesalineado}>
                  {(resumen.pendientes_sync_total || 0) > 0 ||
                  (resumen.pendientes_sync_hoy || 0) > 0 ||
                  (resumen.pendientes_sync_gestiones_hoy || 0) > 0
                    ? `Hay ${resumen.pendientes_sync_total || resumen.pendientes_sync_hoy || 0} registro(s) por subir. Sincronice antes de cerrar.`
                    : `Nube ${fmt(resumen.monto_confirmado)} vs celular ${fmt(resumen.monto_local)}. Deslice hacia abajo para alinear.`}
                </Text>
              ) : resumen.paridad_nube ? (
                <Text style={styles.notaOk}>Nube y celular coinciden.</Text>
              ) : (resumen.pendientes_sync_total || 0) > 0 ? (
                <Text style={styles.notaDesalineado}>
                  Montos coinciden pero hay {resumen.pendientes_sync_total} registro(s) por sincronizar.
                </Text>
              ) : null}
              {(resumen.pendientes_sync_total || 0) > 0 ||
              (resumen.pendientes_sync_hoy || 0) > 0 ||
              Number(resumen.monto_pendiente_dia || 0) > 0.02 ? (
                <View style={[styles.row, styles.gapTop]}>
                  <StatCard
                    label="Pendiente de subir"
                    value={fmt(resumen.monto_pendiente_dia || 0)}
                    color={COLORS.warning}
                    bg={COLORS.warningBg}
                  />
                </View>
              ) : null}
              <View style={[styles.row, styles.gapTop]}>
                <StatCard
                  label="Cobros hoy"
                  value={String(resumen.transacciones_cobros_hoy ?? resumen.transacciones)}
                  color={COLORS.primary}
                />
                <View style={{ width: 12 }} />
                <StatCard
                  label="No pago"
                  value={String(resumen.gestiones_no_pago ?? 0)}
                  color={COLORS.warning}
                  bg={COLORS.warningBg}
                />
              </View>
              <View style={[styles.row, styles.gapTop]}>
                <StatCard
                  label="Visitas gestionadas"
                  value={String(resumen.visitas_gestionadas ?? resumen.transacciones)}
                  color={COLORS.primary}
                />
              </View>

              {yaCerrado ? (
                <PrimaryButton
                  title="Volver a la ruta"
                  onPress={() => goBackOr(RUTAS.cobradorRuta)}
                  color={COLORS.bg}
                />
              ) : (
                <>
                  <View style={styles.nota}>
                    <Text style={styles.notaTxt}>
                      Esta pantalla solo cierra la caja de hoy ({fechaHoy}). Los días olvidados se
                      cierran en Cobros de días anteriores.
                    </Text>
                  </View>
                  <PrimaryButton
                    title="Realizar cierre de caja de hoy"
                    onPress={cerrar}
                    disabled={ocupado || (resumen.pendientes_sync_total || 0) > 0 || resumen.desalineado}
                    color={COLORS.bg}
                  />
                </>
              )}
            </View>
          </View>
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bgScreen },
  page: { flex: 1, padding: 20 },
  linkOlvidados: {
    backgroundColor: '#fffbeb',
    borderWidth: 1,
    borderColor: '#fcd34d',
    borderRadius: 12,
    padding: 12,
    marginBottom: 14,
  },
  linkOlvidadosTitulo: { fontSize: 13, fontWeight: '800', color: '#92400e' },
  linkOlvidadosSub: { fontSize: 12, color: '#a16207', marginTop: 4, lineHeight: 17 },
  panelScroll: { flex: 1 },
  panelScrollContent: { flexGrow: 1 },
  panel: {
    flex: 1,
    backgroundColor: COLORS.white,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: 'hidden',
    minHeight: 420,
  },
  panelInner: { padding: 16 },
  panelOculto: { opacity: 0.35 },
  estadoCarga: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 2,
    backgroundColor: 'rgba(255,255,255,0.92)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  estadoCargaTxt: { fontSize: 14, color: COLORS.textMuted, fontWeight: '600' },
  row: { flexDirection: 'row' },
  gapTop: { marginTop: 12 },
  nota: {
    backgroundColor: COLORS.bgScreen,
    padding: 14,
    borderRadius: 12,
    marginTop: 20,
    marginBottom: 16,
    borderLeftWidth: 4,
    borderLeftColor: COLORS.primary,
  },
  notaTxt: { fontSize: 13, color: COLORS.textMuted, lineHeight: 20 },
  notaDesalineado: {
    marginTop: 10,
    fontSize: 13,
    color: COLORS.warning,
    lineHeight: 20,
    fontWeight: '600',
  },
  notaOk: {
    marginTop: 10,
    fontSize: 13,
    color: COLORS.success,
    lineHeight: 20,
    fontWeight: '600',
  },
});
