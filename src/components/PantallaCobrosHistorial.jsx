import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  Modal,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import NavegadorFecha, { hoyISO } from './NavegadorFecha';
import { ScreenHeader, FaIcon, PrimaryButton } from './ui';
import BotonWhatsApp from './BotonWhatsApp';
import BannerCajaCerrada from './BannerCajaCerrada';
import { buildReciboDataFromPago } from '../utils/reciboPago';
import { codigoCliente } from '../utils/cliente';
import { fmtHora } from '../utils/fechasNav';
import { COLORS, fmt, SHADOW } from '../constants/theme';
import { useSyncStore } from '../store/useSyncStore';
import {
  obtenerResumenCajaPorFecha,
  registrarCierreCaja,
} from '../database/queries';
import { sincronizarCobrador } from '../services/cobradorEngine';
import { obtenerGpsCampo } from '../utils/geolocalizacion';
import { getGpsCacheCobrador } from '../utils/gpsCacheCobrador';

function normalizarPago(p) {
  let dias = p.dias_de_cobro;
  if (typeof dias === 'string') {
    try {
      dias = JSON.parse(dias);
    } catch {
      dias = ['LUNES'];
    }
  }
  return {
    ...p,
    monto_pagado: Number(p.monto_pagado) || 0,
    saldo_pendiente: Number(p.saldo_pendiente) || 0,
    dias_de_cobro: dias,
  };
}

export default function PantallaCobrosHistorial({
  titulo = 'Cobros del día',
  subtitulo = 'Consulta y reenvío de comprobantes',
  backTo,
  cargarPagos,
  soloLectura = true,
  cobradorId = null,
  permitirCierreOlvidado = false,
}) {
  const [fecha, setFecha] = useState(() => hoyISO());
  const [pagos, setPagos] = useState([]);
  const [cargando, setCargando] = useState(false);
  const [comprobante, setComprobante] = useState(null);
  const [cajaDia, setCajaDia] = useState(null);
  const [cargandoCaja, setCargandoCaja] = useState(false);
  const [cerrandoCaja, setCerrandoCaja] = useState(false);
  const datosVersion = useSyncStore((s) => s.datosVersion);
  const scrollRef = useRef(null);

  const irArribaScroll = useCallback(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    // En listas largas, animated:true a veces se corta a mitad; forzar 0 dos veces.
    scroller.scrollTo({ x: 0, y: 0, animated: false });
    requestAnimationFrame(() => {
      scroller.scrollTo({ x: 0, y: 0, animated: false });
    });
  }, []);

  const esHoy = fecha === hoyISO();
  const mostrarCierreOlvidado = permitirCierreOlvidado && !!cobradorId && !esHoy;

  const resumen = useMemo(() => {
    const total = pagos.reduce((s, p) => s + Number(p.monto_pagado || 0), 0);
    return { cantidad: pagos.length, total };
  }, [pagos]);

  const recibo = useMemo(() => (comprobante ? buildReciboDataFromPago(comprobante) : null), [comprobante]);

  const cargarCaja = useCallback(async () => {
    if (!mostrarCierreOlvidado) {
      setCajaDia(null);
      return;
    }
    setCargandoCaja(true);
    try {
      const r = await obtenerResumenCajaPorFecha(cobradorId, fecha);
      setCajaDia(r);
    } catch (e) {
      console.warn('[historial caja]', e?.message || e);
      setCajaDia(null);
    } finally {
      setCargandoCaja(false);
    }
  }, [mostrarCierreOlvidado, cobradorId, fecha]);

  const cargar = useCallback(async () => {
    setCargando(true);
    try {
      const res = await cargarPagos(fecha);
      if (res.success) setPagos((res.data || []).map(normalizarPago));
      else if (!res.offline) Alert.alert('Error', res.message || 'No se pudieron cargar cobros');
    } finally {
      setCargando(false);
    }
    await cargarCaja();
  }, [cargarPagos, fecha, cargarCaja]);

  useFocusEffect(
    useCallback(() => {
      // Si la pantalla quedó abierta de ayer, al volver enfoca el día calendario actual
      // solo la primera vez no — aquí recalculamos chips vía NavegadorFecha (hoyISO live).
      void cargar();
    }, [cargar])
  );

  useEffect(() => {
    if (datosVersion > 0) void cargar();
  }, [datosVersion, cargar]);

  const cerrarCajaOlvidada = () => {
    if (!mostrarCierreOlvidado || !cajaDia || cajaDia.ya_cerrado || cerrandoCaja) return;
    if ((cajaDia.pendientes_sync_total || 0) > 0 || cajaDia.desalineado) {
      Alert.alert(
        'No se puede cerrar aún',
        (cajaDia.pendientes_sync_total || 0) > 0
          ? `Hay ${cajaDia.pendientes_sync_total} registro(s) por sincronizar. Sincronice en la ruta y vuelva.`
          : 'Nube y celular no coinciden. Actualice o sincronice primero.'
      );
      return;
    }

    Alert.alert(
      'Cerrar caja olvidada',
      `Fecha: ${fecha}\nEfectivo: ${fmt(cajaDia.monto_total)}\nTransacciones: ${cajaDia.transacciones}`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Cerrar caja',
          onPress: () => {
            void (async () => {
              setCerrandoCaja(true);
              try {
                const gps = await obtenerGpsCampo(getGpsCacheCobrador());
                const reg = await registrarCierreCaja(
                  cobradorId,
                  cajaDia.monto_total,
                  cajaDia.transacciones,
                  gps.latitude ?? 0,
                  gps.longitude ?? 0,
                  { fecha }
                );
                if (!reg.success) {
                  Alert.alert(
                    reg.yaCerrado ? 'Caja ya cerrada' : 'No permitido',
                    reg.message || 'No se pudo registrar el cierre.'
                  );
                  void cargarCaja();
                  return;
                }
                if (!reg.sincronizado) {
                  void sincronizarCobrador(cobradorId, {
                    silencioso: true,
                    redescargarRuta: false,
                    revisarCartera: false,
                  });
                }
                Alert.alert('Cierre registrado', `Caja del ${fecha} guardada correctamente.`);
                void cargarCaja();
              } catch (e) {
                Alert.alert('Error', e?.message || 'No se pudo cerrar la caja.');
              } finally {
                setCerrandoCaja(false);
              }
            })();
          },
        },
      ]
    );
  };

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView ref={scrollRef} contentContainerStyle={styles.content}>
        <ScreenHeader titulo={titulo} subtitulo={subtitulo} backTo={backTo} />

        {soloLectura ? (
          <Text style={styles.aviso}>
            Solo consulta de cobros: no puede modificar pagos. Los días olvidados se cierran con el
            botón de abajo.
          </Text>
        ) : null}

        <NavegadorFecha fecha={fecha} onChange={setFecha} />

        <View style={styles.resumen}>
          <Text style={styles.resumenTxt}>
            {resumen.cantidad} cobro(s) · Total {fmt(resumen.total)}
          </Text>
        </View>

        {cargando ? <ActivityIndicator color={COLORS.primary} style={{ marginVertical: 20 }} /> : null}

        {!cargando && !pagos.length ? (
          <Text style={styles.vacio}>No hay cobros registrados este día.</Text>
        ) : null}

        {pagos.map((p) => (
          <View key={p.id} style={styles.card}>
            <View style={styles.cardHead}>
              <View style={{ flex: 1 }}>
                <Text style={styles.nombre}>{p.nombre_completo}</Text>
                <Text style={styles.meta}>
                  {[codigoCliente(p), p.cedula].filter(Boolean).join(' · ')}
                  {codigoCliente(p) || p.cedula ? ' · ' : ''}
                  {fmtHora(p.fecha_pago)}
                </Text>
                {Number(p.registrado_por_admin) === 1 ? (
                  <Text style={styles.adminTag}>Cobrado por administrador</Text>
                ) : null}
              </View>
              <Text style={styles.monto}>{fmt(p.monto_pagado)}</Text>
            </View>
            <Text style={styles.meta}>Saldo restante: {fmt(p.saldo_pendiente)}</Text>
            <TouchableOpacity style={styles.btnRecibo} onPress={() => setComprobante(p)}>
              <FaIcon name="file-invoice" size={14} color={COLORS.primary} />
              <Text style={styles.btnReciboTxt}>Ver / reenviar comprobante</Text>
            </TouchableOpacity>
          </View>
        ))}

        {mostrarCierreOlvidado ? (
          <View style={styles.cierreBox}>
            <Text style={styles.cierreTitulo}>Cierre de caja olvidada · {fecha}</Text>
            {esHoy ? null : cargandoCaja ? (
              <ActivityIndicator color={COLORS.primary} style={{ marginVertical: 12 }} />
            ) : cajaDia?.ya_cerrado ? (
              <BannerCajaCerrada cierre={cajaDia.cierre || cajaDia} compact />
            ) : (
              <>
                <Text style={styles.cierreMonto}>
                  Recaudado: {fmt(cajaDia?.monto_recaudado ?? cajaDia?.monto_total ?? 0)} ·{' '}
                  {cajaDia?.transacciones ?? 0} trans.
                </Text>
                {(cajaDia?.pendientes_sync_total || 0) > 0 || cajaDia?.desalineado ? (
                  <Text style={styles.cierreWarn}>
                    {(cajaDia?.pendientes_sync_total || 0) > 0
                      ? `Hay ${cajaDia.pendientes_sync_total} pendiente(s) por sincronizar.`
                      : 'Nube y celular no coinciden. Sincronice primero.'}
                  </Text>
                ) : (
                  <Text style={styles.cierreOk}>Listo para cerrar este día.</Text>
                )}
                <PrimaryButton
                  title={cerrandoCaja ? 'Cerrando…' : `Cerrar caja del ${fecha}`}
                  onPress={cerrarCajaOlvidada}
                  disabled={
                    cerrandoCaja ||
                    cargandoCaja ||
                    (cajaDia?.pendientes_sync_total || 0) > 0 ||
                    !!cajaDia?.desalineado
                  }
                  color={COLORS.bg}
                />
              </>
            )}
          </View>
        ) : null}

        <TouchableOpacity
          style={styles.irArribaBtn}
          onPress={irArribaScroll}
          accessibilityLabel="Ir arriba"
        >
          <FaIcon name="arrow-up" size={14} color={COLORS.primary} />
          <Text style={styles.irArribaTxt}>Ir arriba</Text>
        </TouchableOpacity>
      </ScrollView>

      <Modal visible={!!comprobante} animationType="slide" transparent onRequestClose={() => setComprobante(null)}>
        <View style={styles.modalBg}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitulo}>Comprobante</Text>
            {recibo ? <BotonWhatsApp reciboData={recibo} compact /> : null}
            <PrimaryButton title="Cerrar" onPress={() => setComprobante(null)} color={COLORS.bgCard} />
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bgScreen },
  content: { padding: 20, paddingBottom: 40 },
  aviso: {
    fontSize: 12,
    color: '#92400e',
    backgroundColor: '#fffbeb',
    padding: 12,
    borderRadius: 12,
    marginBottom: 12,
    lineHeight: 18,
  },
  resumen: {
    backgroundColor: COLORS.white,
    padding: 14,
    borderRadius: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    ...SHADOW,
  },
  resumenTxt: { fontWeight: '800', color: COLORS.text },
  vacio: { textAlign: 'center', color: COLORS.textMuted, marginVertical: 24 },
  card: {
    backgroundColor: COLORS.white,
    borderRadius: 14,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  cardHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  nombre: { fontWeight: '800', color: COLORS.text },
  meta: { fontSize: 12, color: COLORS.textMuted, marginTop: 4 },
  adminTag: { fontSize: 11, color: '#0f766e', fontWeight: '700', marginTop: 4 },
  monto: { fontSize: 18, fontWeight: '900', color: COLORS.primary },
  btnRecibo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 12,
    paddingVertical: 10,
    paddingHorizontal: 12,
    backgroundColor: '#eff6ff',
    borderRadius: 10,
  },
  btnReciboTxt: { color: COLORS.primary, fontWeight: '700', fontSize: 13 },
  modalBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  modalCard: {
    backgroundColor: COLORS.white,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 24,
    gap: 12,
  },
  modalTitulo: { fontSize: 18, fontWeight: '800', color: COLORS.text },
  cierreBox: {
    marginTop: 20,
    padding: 16,
    borderRadius: 14,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 10,
  },
  cierreTitulo: { fontWeight: '800', color: COLORS.text, fontSize: 14 },
  cierreMonto: { fontSize: 13, color: COLORS.textMuted, fontWeight: '600' },
  cierreWarn: { fontSize: 12, color: COLORS.warning, fontWeight: '700', lineHeight: 18 },
  cierreOk: { fontSize: 12, color: COLORS.success, fontWeight: '700' },
  irArribaBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 16,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: '#eff6ff',
    borderWidth: 1,
    borderColor: '#bfdbfe',
  },
  irArribaTxt: { color: COLORS.primary, fontWeight: '800', fontSize: 14 },
});
