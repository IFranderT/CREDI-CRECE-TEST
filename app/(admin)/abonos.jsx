import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
  TextInput,
  RefreshControl,
  ActivityIndicator,
  Modal,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { RUTAS } from '../../src/utils/navigation';
import {
  adminGetPagosDelDia,
  adminUpdatePago,
  adminDeletePago,
  adminGetSolicitudesCorreccion,
} from '../../src/services/adminCloud';
import { buildReciboDataFromPago } from '../../src/utils/reciboPago';
import { marcarCobrosVistosPorAdmin, getCobrosPendientes } from '../../src/services/adminCobrosAviso';
import BotonWhatsApp from '../../src/components/BotonWhatsApp';
import NavegadorFecha, { hoyISO, addDaysISO } from '../../src/components/NavegadorFecha';
import { fmtHora } from '../../src/utils/fechasNav';
import { ScreenHeader, PrimaryButton, FaIcon } from '../../src/components/ui';
import { COLORS, fmt, SHADOW } from '../../src/constants/theme';

function numMonto(v) {
  const n = parseFloat(String(v ?? '').replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
}

/** Normaliza filas de TiDB (Decimal, Date, JSON) para la UI. */
function normalizarPagoRow(p) {
  if (!p) return p;
  let dias = p.dias_de_cobro;
  if (typeof dias === 'string') {
    try {
      dias = JSON.parse(dias);
    } catch {
      dias = ['LUNES'];
    }
  }
  if (dias && typeof dias === 'object' && !Array.isArray(dias)) {
    dias = Object.values(dias);
  }
  return {
    ...p,
    monto_pagado: numMonto(p.monto_pagado),
    saldo_pendiente: numMonto(p.saldo_pendiente),
    plazo_semanas: Number(p.plazo_semanas) || 1,
    dias_de_cobro: dias,
    fecha_desembolso: p.fecha_desembolso,
    fecha_pago: p.fecha_pago,
  };
}

export default function AbonosAdminScreen() {
  const [fecha, setFecha] = useState(() => hoyISO());
  const [pagos, setPagos] = useState([]);
  const [solicitudes, setSolicitudes] = useState([]);
  const [seleccionado, setSeleccionado] = useState(null);
  const [comprobantePago, setComprobantePago] = useState(null);
  const [montoEdit, setMontoEdit] = useState('');
  const [cargando, setCargando] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [eliminando, setEliminando] = useState(false);
  const [idsNuevos, setIdsNuevos] = useState(new Set());

  const resumen = useMemo(() => {
    const total = pagos.reduce((s, p) => s + Number(p.monto_pagado || 0), 0);
    const cobradores = new Set(pagos.map((p) => p.cobrador_id || p.cobro_registrado_por_id).filter(Boolean)).size;
    const porCobrador = new Map();
    for (const p of pagos) {
      const id = p.cobrador_id || p.cobro_registrado_por_id || 'sin';
      const name = p.cobrador_nombre || 'Sin asignar';
      if (!porCobrador.has(id)) porCobrador.set(id, { name, cantidad: 0, monto: 0 });
      const row = porCobrador.get(id);
      row.cantidad += 1;
      row.monto += Number(p.monto_pagado || 0);
    }
    return {
      cantidad: pagos.length,
      total,
      cobradores,
      porCobrador: [...porCobrador.values()].sort((a, b) => b.cantidad - a.cantidad),
    };
  }, [pagos]);

  const reciboComprobante = useMemo(
    () => buildReciboDataFromPago(comprobantePago),
    [comprobantePago]
  );

  const reciboEditar = useMemo(() => {
    if (!seleccionado) return null;
    const base = pagos.find((x) => x.id === seleccionado.id) || seleccionado;
    return buildReciboDataFromPago({
      ...base,
      monto_pagado: parseFloat(montoEdit) || base.monto_pagado,
    });
  }, [seleccionado, montoEdit, pagos]);

  const cargar = useCallback(async () => {
    setCargando(true);
    const [resPagos, resSol] = await Promise.all([
      adminGetPagosDelDia({ fecha }),
      adminGetSolicitudesCorreccion({ estado: 'PENDIENTE' }),
    ]);
    if (resPagos.success) setPagos((resPagos.data || []).map(normalizarPagoRow));
    else if (!resPagos.offline) Alert.alert('Error', resPagos.message || 'No se pudieron cargar abonos');
    if (resSol.success) setSolicitudes(resSol.data || []);
    setCargando(false);
  }, [fecha]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      void (async () => {
        const pend = await getCobrosPendientes();
        if (active) setIdsNuevos(new Set(pend.ids || []));
        await cargar();
        await marcarCobrosVistosPorAdmin();
      })();
      return () => {
        active = false;
        setIdsNuevos(new Set());
      };
    }, [cargar])
  );

  const cambiarFecha = (nueva) => {
    const hoy = hoyISO();
    const f = nueva > hoy ? hoy : nueva;
    setFecha(f);
    setSeleccionado(null);
    setComprobantePago(null);
  };

  const abrirEditar = (p) => {
    const row = normalizarPagoRow(p);
    setComprobantePago(null);
    setSeleccionado(row);
    setMontoEdit(String(row.monto_pagado));
  };

  const abrirComprobante = (p) => {
    setSeleccionado(null);
    setComprobantePago(normalizarPagoRow(p));
  };

  const abrirDesdeSolicitud = (s) => {
    const p = pagos.find((x) => x.id === s.pago_id);
    if (p) {
      abrirEditar(p);
      return;
    }
    setSeleccionado({
      id: s.pago_id,
      nombre_completo: s.cliente_nombre,
      cedula: s.cedula,
      monto_pagado: s.monto_registrado,
      cobrador_nombre: s.cobrador_nombre,
      saldo_pendiente: 0,
    });
    setMontoEdit(String(s.monto_registrado || ''));
  };

  const guardar = async () => {
    if (!seleccionado?.id || guardando) return;
    const monto = numMonto(montoEdit);
    if (monto <= 0) return Alert.alert('Error', 'Ingrese un monto valido');
    setGuardando(true);
    try {
      const res = await adminUpdatePago(seleccionado.id, { monto_pagado: monto });
      if (res.success) {
        Alert.alert(
          'Abono corregido',
          esHoy
            ? 'El cambio quedó en la nube. El cobrador verá el monto actualizado en su dispositivo en breve.'
            : 'Corrección de día anterior guardada. El cobrador recibirá el ajuste automáticamente.'
        );
        setSeleccionado(null);
        await cargar();
      } else {
        Alert.alert('Error', res.message || 'No se pudo guardar. Verifique conexion al servidor.');
      }
    } finally {
      setGuardando(false);
    }
  };

  const eliminar = () => {
    if (!seleccionado?.id || eliminando) return;
    Alert.alert(
      'Anular abono',
      `¿Eliminar el cobro de ${fmt(seleccionado.monto_pagado)} a ${seleccionado.nombre_completo}?\n\nEl credito volvera a quedar pendiente como si no hubiera pasado. El cobrador recibira el ajuste en su telefono.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Anular cobro',
          style: 'destructive',
          onPress: async () => {
            setEliminando(true);
            try {
              const res = await adminDeletePago(seleccionado.id);
              if (res.success) {
                Alert.alert('Abono anulado', res.message || 'El cobro fue eliminado correctamente.');
                setSeleccionado(null);
                await cargar();
              } else {
                Alert.alert('Error', res.message || 'No se pudo anular el abono.');
              }
            } finally {
              setEliminando(false);
            }
          },
        },
      ]
    );
  };

  const esHoy = fecha === hoyISO();

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={cargando} onRefresh={cargar} />}
      >
        <ScreenHeader
          titulo="Abonos del dia"
          subtitulo="Consultar, corregir, anular cobros erróneos y compartir comprobantes."
          backTo={RUTAS.adminHome}
        />

        <NavegadorFecha fecha={fecha} onChange={cambiarFecha} />

        {!esHoy ? (
          <Text style={styles.avisoHistorico}>
            Día anterior: solo el administrador puede corregir montos. Los cobradores solo consultan días pasados.
          </Text>
        ) : null}

        <View style={styles.resumenRow}>
          <View style={[styles.resumenCard, styles.resumenCardPrimary]}>
            <FaIcon name="hand-holding-usd" size={18} color="#fff" />
            <Text style={styles.resumenVal}>{fmt(resumen.total)}</Text>
            <Text style={styles.resumenLbl}>Recaudado</Text>
          </View>
          <View style={styles.resumenCard}>
            <Text style={styles.resumenValDark}>{resumen.cantidad}</Text>
            <Text style={styles.resumenLblDark}>
              {resumen.cantidad === 1 ? 'Abono' : 'Abonos'}
            </Text>
          </View>
          <View style={styles.resumenCard}>
            <Text style={styles.resumenValDark}>{resumen.cobradores}</Text>
            <Text style={styles.resumenLblDark}>Cobradores</Text>
          </View>
        </View>

        {resumen.porCobrador.length > 1 ? (
          <View style={styles.desgloseCob}>
            <Text style={styles.desgloseTitulo}>Por quien cobró</Text>
            {resumen.porCobrador.map((c) => (
              <Text key={c.name} style={styles.desgloseLinea}>
                {c.name}: {c.cantidad} abono{c.cantidad === 1 ? '' : 's'} · {fmt(c.monto)}
              </Text>
            ))}
          </View>
        ) : null}

        {solicitudes.length > 0 && (
          <View style={styles.alertBox}>
            <Text style={styles.alertTitle}>
              {solicitudes.length} reporte(s) del cobrador — corrija el monto aqui
            </Text>
            {solicitudes.map((s) => (
              <TouchableOpacity key={s.id} style={styles.solCard} onPress={() => abrirDesdeSolicitud(s)}>
                <Text style={styles.solNombre}>{s.cliente_nombre}</Text>
                <Text style={styles.solMeta}>
                  {s.cobrador_nombre} · {fmt(s.monto_registrado)} · {s.motivo}
                </Text>
                <Text style={styles.solHint}>Toque para corregir</Text>
              </TouchableOpacity>
            ))}
          </View>
        )}

        {cargando && pagos.length === 0 ? (
          <ActivityIndicator size="large" color={COLORS.primary} style={{ marginTop: 32 }} />
        ) : pagos.length === 0 ? (
          <View style={styles.emptyBox}>
            <FaIcon name="inbox" size={36} color={COLORS.textLight} />
            <Text style={styles.emptyTitulo}>Sin abonos este dia</Text>
            <Text style={styles.emptySub}>
              {esHoy
                ? 'Los cobros de hoy aparecen cuando el cobrador sincroniza. Si Vielka cobró ayer, use «Ver ayer» o las flechas ←.'
                : 'Use las flechas o los dias de la semana para revisar otras fechas.'}
            </Text>
            {esHoy ? (
              <TouchableOpacity
                style={styles.btnVerAyer}
                onPress={() => cambiarFecha(addDaysISO(fecha, -1))}
              >
                <Text style={styles.btnVerAyerTxt}>Ver cobros de ayer</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        ) : (
          pagos.map((p) => {
            const tieneReporte = solicitudes.some((s) => s.pago_id === p.id);
            const corregidoAdmin = !!p.editado_por_admin_at;
            const esNuevo = idsNuevos.has(p.id);
            return (
              <View key={p.id} style={[styles.card, tieneReporte && styles.cardReporte, esNuevo && styles.cardNuevo]}>
                <TouchableOpacity onPress={() => abrirEditar(p)} activeOpacity={0.85}>
                  <Text style={styles.nombre}>{p.nombre_completo}</Text>
                  <Text style={styles.meta}>
                    {[p.cliente_id, p.cedula].filter(Boolean).join(' · ')}
                    {(p.cliente_id || p.cedula) && p.cobrador_nombre ? ' · ' : ''}
                    {p.cobrador_nombre || 'Cobrador'}
                  </Text>
                  {p.cobro_registrado_por_nombre &&
                  p.ruta_cobrador_nombre &&
                  p.ruta_cobrador_nombre !== p.cobrador_nombre ? (
                    <Text style={styles.registradoPor}>
                      Ruta del cliente: {p.ruta_cobrador_nombre}
                    </Text>
                  ) : null}
                  <Text style={styles.monto}>{fmt(p.monto_pagado)}</Text>
                  <Text style={styles.hora}>{fmtHora(p.fecha_pago)}</Text>
                  {esNuevo ? <Text style={styles.nuevoBadge}>Cobro nuevo</Text> : null}
                  {tieneReporte && <Text style={styles.reporteBadge}>Reportado por cobrador</Text>}
                  {corregidoAdmin ? <Text style={styles.corregidoBadge}>Corregido por admin</Text> : null}
                  <Text style={styles.editHint}>Toque el monto para editar</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.btnComprobante} onPress={() => abrirComprobante(p)}>
                  <FaIcon name="receipt" size={14} color={COLORS.primary} />
                  <Text style={styles.btnComprobanteTxt}>Comprobante</Text>
                </TouchableOpacity>
              </View>
            );
          })
        )}

      </ScrollView>

      <Modal
        visible={!!comprobantePago}
        transparent
        animationType="slide"
        onRequestClose={() => setComprobantePago(null)}
      >
        <View style={styles.overlay}>
          <TouchableOpacity
            style={styles.backdrop}
            activeOpacity={1}
            onPress={() => setComprobantePago(null)}
          />
          <View style={styles.sheet}>
            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.sheetContent}
            >
              <View style={styles.sheetHandle} />
              <Text style={styles.modalTitle}>Comprobante de pago</Text>
              <Text style={styles.modalSub}>{comprobantePago?.nombre_completo}</Text>
              {reciboComprobante ? (
                <BotonWhatsApp reciboData={reciboComprobante} compact />
              ) : (
                <Text style={styles.errorTxt}>No se pudo generar la vista del comprobante.</Text>
              )}
              <TouchableOpacity onPress={() => setComprobantePago(null)} style={styles.cancel}>
                <Text style={styles.cancelTxt}>Cerrar</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>

      <Modal
        visible={!!seleccionado}
        transparent
        animationType="slide"
        onRequestClose={() => setSeleccionado(null)}
      >
        <KeyboardAvoidingView
          style={styles.overlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={styles.overlayInner}>
            <TouchableOpacity
              style={styles.backdrop}
              activeOpacity={1}
              onPress={() => setSeleccionado(null)}
            />
            <View style={styles.sheet}>
              <ScrollView
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={styles.sheetContent}
              >
                <View style={styles.sheetHandle} />
                <Text style={styles.modalTitle}>Editar abono</Text>
                <Text style={styles.modalSub}>{seleccionado?.nombre_completo}</Text>
                <Text style={styles.label}>Monto cobrado (C$)</Text>
                <TextInput
                  style={styles.input}
                  keyboardType="decimal-pad"
                  value={montoEdit}
                  onChangeText={setMontoEdit}
                  selectTextOnFocus
                />
                <Text style={styles.saldoHint}>Saldo prestamo: {fmt(seleccionado?.saldo_pendiente)}</Text>
                <PrimaryButton
                  title={guardando ? 'Guardando...' : 'Guardar en nube'}
                  icon="save"
                  onPress={guardar}
                  disabled={guardando || eliminando}
                />
                <TouchableOpacity
                  style={styles.btnAnular}
                  onPress={eliminar}
                  disabled={guardando || eliminando}
                >
                  <FaIcon name="trash-alt" size={14} color="#b91c1c" />
                  <Text style={styles.btnAnularTxt}>
                    {eliminando ? 'Anulando...' : 'Anular cobro (como si no paso)'}
                  </Text>
                </TouchableOpacity>
                {reciboEditar ? (
                  <View style={styles.comprobanteEnEditar}>
                    <Text style={styles.comprobanteLbl}>Vista previa del comprobante</Text>
                    <BotonWhatsApp reciboData={reciboEditar} compact />
                  </View>
                ) : null}
                <TouchableOpacity onPress={() => setSeleccionado(null)} style={styles.cancel}>
                  <Text style={styles.cancelTxt}>Cancelar</Text>
                </TouchableOpacity>
              </ScrollView>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bgScreen },
  content: { padding: 20, paddingBottom: 40 },
  avisoHistorico: {
    fontSize: 12,
    color: '#92400e',
    backgroundColor: '#fffbeb',
    padding: 12,
    borderRadius: 12,
    marginBottom: 12,
    lineHeight: 18,
  },
  resumenRow: { flexDirection: 'row', gap: 10, marginBottom: 16 },
  resumenCard: {
    flex: 1,
    backgroundColor: COLORS.white,
    borderRadius: 14,
    padding: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
    ...SHADOW,
  },
  resumenCardPrimary: {
    flex: 1.4,
    backgroundColor: COLORS.primary,
    borderColor: COLORS.primary,
  },
  resumenVal: { fontSize: 16, fontWeight: '900', color: '#fff', marginTop: 6 },
  resumenLbl: { fontSize: 10, fontWeight: '700', color: 'rgba(255,255,255,0.85)', marginTop: 2 },
  resumenValDark: { fontSize: 22, fontWeight: '900', color: COLORS.text },
  resumenLblDark: { fontSize: 10, fontWeight: '700', color: COLORS.textMuted, marginTop: 2 },
  desgloseCob: {
    marginHorizontal: 16,
    marginBottom: 12,
    padding: 12,
    backgroundColor: '#f0fdfa',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#99f6e4',
  },
  desgloseTitulo: { fontSize: 11, fontWeight: '700', color: '#0f766e', marginBottom: 6 },
  desgloseLinea: { fontSize: 13, color: COLORS.text, marginTop: 2 },
  registradoPor: { fontSize: 11, color: '#b45309', marginTop: 2, fontStyle: 'italic' },
  alertBox: {
    backgroundColor: '#fffbeb',
    borderWidth: 1,
    borderColor: '#fcd34d',
    borderRadius: 14,
    padding: 14,
    marginBottom: 16,
  },
  alertTitle: { fontWeight: '800', color: '#92400e', marginBottom: 10, fontSize: 14 },
  solCard: {
    backgroundColor: '#fff',
    borderRadius: 10,
    padding: 12,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#fde68a',
  },
  solNombre: { fontWeight: '800', color: COLORS.text },
  solMeta: { fontSize: 12, color: COLORS.textMuted, marginTop: 4 },
  solHint: { fontSize: 11, color: '#b45309', fontWeight: '700', marginTop: 6 },
  emptyBox: {
    alignItems: 'center',
    paddingVertical: 48,
    paddingHorizontal: 24,
    backgroundColor: COLORS.white,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  emptyTitulo: { fontSize: 16, fontWeight: '800', color: COLORS.text, marginTop: 14 },
  emptySub: { fontSize: 13, color: COLORS.textMuted, textAlign: 'center', marginTop: 8, lineHeight: 20 },
  btnVerAyer: {
    marginTop: 16,
    paddingVertical: 10,
    paddingHorizontal: 18,
    backgroundColor: COLORS.primaryBg,
    borderRadius: 8,
  },
  btnVerAyerTxt: { color: COLORS.primary, fontWeight: '700', fontSize: 14 },
  card: {
    backgroundColor: COLORS.white,
    borderRadius: 14,
    padding: 16,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    ...SHADOW,
  },
  cardReporte: { borderColor: '#fcd34d', backgroundColor: '#fffbeb' },
  cardNuevo: { borderColor: '#14b8a6', backgroundColor: '#f0fdfa' },
  nombre: { fontWeight: '800', fontSize: 16, color: COLORS.text },
  meta: { fontSize: 12, color: COLORS.textMuted, marginTop: 4 },
  monto: { fontSize: 22, fontWeight: '900', color: '#0f766e', marginTop: 8 },
  hora: { fontSize: 12, color: COLORS.textMuted, marginTop: 4 },
  reporteBadge: { fontSize: 11, fontWeight: '800', color: '#b45309', marginTop: 6 },
  nuevoBadge: { fontSize: 11, fontWeight: '800', color: '#0d9488', marginTop: 6 },
  corregidoBadge: { fontSize: 11, fontWeight: '700', color: '#0f766e', marginTop: 4 },
  editHint: { fontSize: 11, color: '#0f766e', fontWeight: '600', marginTop: 8 },
  btnComprobante: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 12,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: COLORS.primary,
    backgroundColor: '#eff6ff',
  },
  btnComprobanteTxt: { color: COLORS.primary, fontWeight: '800', fontSize: 13 },
  btnAnular: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 12,
    paddingVertical: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#fecaca',
    backgroundColor: '#fef2f2',
  },
  btnAnularTxt: { color: '#b91c1c', fontWeight: '800', fontSize: 13 },
  comprobanteEnEditar: { marginTop: 16, alignItems: 'center' },
  comprobanteLbl: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.textMuted,
    marginBottom: 8,
    alignSelf: 'flex-start',
  },
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  overlayInner: { flex: 1, justifyContent: 'flex-end' },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
  },
  sheet: {
    backgroundColor: COLORS.white,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '92%',
    zIndex: 2,
    ...SHADOW,
  },
  sheetContent: { padding: 20, paddingBottom: 36 },
  sheetHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: COLORS.border,
    alignSelf: 'center',
    marginBottom: 16,
  },
  errorTxt: { color: COLORS.danger, textAlign: 'center', marginVertical: 16, fontWeight: '600' },
  modalTitle: { fontSize: 18, fontWeight: '800', color: COLORS.text },
  modalSub: { fontSize: 14, color: COLORS.textMuted, marginTop: 4, marginBottom: 16 },
  label: { fontSize: 13, fontWeight: '700', color: COLORS.textMuted, marginBottom: 6 },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    padding: 12,
    fontSize: 18,
    fontWeight: '700',
    color: COLORS.text,
    backgroundColor: COLORS.white,
    marginBottom: 8,
  },
  saldoHint: { fontSize: 12, color: COLORS.textMuted, marginBottom: 16 },
  cancel: { alignItems: 'center', padding: 12, marginTop: 8 },
  cancelTxt: { color: COLORS.textMuted, fontWeight: '600' },
});
