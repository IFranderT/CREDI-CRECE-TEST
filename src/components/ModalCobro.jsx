import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  Modal,
  TouchableOpacity,
  StyleSheet,
  TextInput,
  ScrollView,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Alert,
} from 'react-native';
import { PrimaryButton, FaIcon } from './ui';
import { COLORS, fmt, MONEDA } from '../constants/theme';
import { codigoCliente } from '../utils/cliente';
import { obtenerResumenCobroPrestamo } from '../database/queries';
import { montoNCuotasVisita, capMontoAlSaldo } from '../utils/finanzas';
import { montoCobroDelDia, cuotaDesdeFilaAgenda } from '../utils/cuotasCalendario';
import SelectorFechaOperacion from './SelectorFechaOperacion';
import { hoyISO } from '../utils/fechasNav';

const OPCIONES = [
  { id: 'cuota', label: 'Monto sugerido', icon: 'calendar-day' },
  { id: 'multiples', label: 'Varias cuotas', icon: 'layer-group' },
  { id: 'personalizado', label: 'Otro monto', icon: 'edit' },
  { id: 'liquidacion', label: 'Liquidar deuda', icon: 'check-double' },
];

export default function ModalCobro({
  visible,
  item,
  onClose,
  onConfirm,
  procesando,
  fetchResumen,
  permitirFechaPasada = false,
}) {
  const [modo, setModo] = useState('cuota');
  const [numCuotas, setNumCuotas] = useState('2');
  const [montoCustom, setMontoCustom] = useState('');
  const [resumen, setResumen] = useState(null);
  const [cargando, setCargando] = useState(false);
  const [fechaOperacion, setFechaOperacion] = useState(() => hoyISO());

  useEffect(() => {
    if (!visible || !item?.prestamo_id) return;
    setModo('cuota');
    setNumCuotas('2');
    setMontoCustom('');
    setFechaOperacion(hoyISO());
    setCargando(true);
    const cargar = fetchResumen
      ? fetchResumen(item.prestamo_id).then((r) => (r?.success ? r.data : r))
      : obtenerResumenCobroPrestamo(item.prestamo_id);
    Promise.resolve(cargar)
      .then(setResumen)
      .finally(() => setCargando(false));
  }, [visible, item?.prestamo_id, fetchResumen]);

  if (!item) return null;

  const saldo = Math.max(0, Number(resumen?.prestamo?.saldo_pendiente ?? item.saldo_pendiente ?? 0));
  const prestamoLike = {
    cuota_semanal_base: resumen?.prestamo?.cuota_semanal_base ?? item.cuota_semanal_base,
    dias_de_cobro: resumen?.prestamo?.dias_de_cobro ?? item.dias_de_cobro,
    saldo_pendiente: saldo,
  };
  const cuotaId = String(item.cuota_id || '');
  const cuotaLike =
    cuotaId && !cuotaId.startsWith('visita-') && !cuotaId.startsWith('pago-')
      ? cuotaDesdeFilaAgenda(item)
      : null;
  const cuotaDesdeItem = montoCobroDelDia(cuotaLike, prestamoLike);
  const cuotaNube = Number(resumen?.cuotaDia);
  const cuotaDiaRaw =
    Number.isFinite(cuotaNube) && cuotaNube > 0
      ? montoCobroDelDia({ monto_programado: cuotaNube, monto_pagado: 0, estado: 'Programada' }, prestamoLike)
      : cuotaDesdeItem;
  const cuotaDia = capMontoAlSaldo(cuotaDiaRaw, saldo);
  const liq = resumen?.liquidacion;

  const montoSeleccionado = () => {
    if (modo === 'cuota') return cuotaDia;
    if (modo === 'multiples') {
      return capMontoAlSaldo(montoNCuotasVisita(cuotaDia, parseInt(numCuotas, 10) || 2), saldo);
    }
    if (modo === 'liquidacion') {
      const m = Number(liq?.montoLiquidacion);
      return capMontoAlSaldo(Number.isFinite(m) && m > 0 ? m : saldo, saldo);
    }
    const n = parseFloat(String(montoCustom).replace(',', '.'));
    return capMontoAlSaldo(Number.isFinite(n) ? n : 0, saldo);
  };

  const monto = montoSeleccionado();

  const ejecutarConfirmacion = () => {
    const payload = {
      monto,
      tipo: modo,
      numCuotas: modo === 'multiples' ? parseInt(numCuotas, 10) || 2 : undefined,
      fecha_pago: permitirFechaPasada ? fechaOperacion : undefined,
    };
    onConfirm(payload);
  };

  const confirmar = () => {
    if (!(Number.isFinite(monto) && monto > 0)) return;

    if (modo === 'liquidacion') {
      const anticipada = !!liq?.esAnticipado && !liq?.vencido;
      Alert.alert(
        '¿Liquidar la deuda?',
        `Va a cerrar el crédito de ${item.nombre_completo || 'este cliente'} por ${fmt(monto)}.\n\n` +
          (anticipada
            ? 'Es liquidación anticipada: el interés se recalcula y el saldo puede bajar. No use esto si solo quiere cobrar la cuota del día.\n\n'
            : 'Esto marca el crédito como pagado.\n\n') +
          '¿Está seguro?',
        [
          { text: 'Cancelar', style: 'cancel' },
          { text: 'Sí, liquidar', style: 'destructive', onPress: ejecutarConfirmacion },
        ]
      );
      return;
    }

    ejecutarConfirmacion();
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <View style={styles.box}>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            automaticallyAdjustKeyboardInsets
            contentContainerStyle={{ paddingBottom: 120 }}
          >
            <Text style={styles.title}>Registrar cobro</Text>
            <Text style={styles.sub}>{item.nombre_completo}</Text>
            {codigoCliente(item) || item.cedula ? (
              <Text style={styles.metaCodigo}>
                {[codigoCliente(item), item.cedula].filter(Boolean).join(' · ')}
              </Text>
            ) : null}
            <Text style={styles.meta}>Saldo: {fmt(saldo)} · Sugerido hoy: {fmt(cuotaDia)}</Text>

            {permitirFechaPasada ? (
              <SelectorFechaOperacion
                fecha={fechaOperacion}
                onChange={setFechaOperacion}
                label="Fecha del cobro"
              />
            ) : null}

            {cargando ? (
              <ActivityIndicator color={COLORS.primary} style={{ marginVertical: 24 }} />
            ) : (
              <>
                {OPCIONES.map((op) => (
                  <TouchableOpacity
                    key={op.id}
                    style={[styles.op, modo === op.id && styles.opSel]}
                    onPress={() => setModo(op.id)}
                  >
                    <FaIcon name={op.icon} size={16} color={modo === op.id ? COLORS.white : COLORS.primary} />
                    <Text style={[styles.opTxt, modo === op.id && styles.opTxtSel]}>{op.label}</Text>
                  </TouchableOpacity>
                ))}

                {modo === 'multiples' && (
                  <View style={styles.row}>
                    <Text style={styles.lbl}>Cantidad de cuotas:</Text>
                    {['2', '3', '4'].map((n) => (
                      <TouchableOpacity
                        key={n}
                        style={[styles.chip, numCuotas === n && styles.chipSel]}
                        onPress={() => setNumCuotas(n)}
                      >
                        <Text style={styles.chipTxt}>{n}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                )}

                {modo === 'personalizado' && (
                  <View style={styles.inputWrap}>
                    <Text style={styles.inputPrefix}>{MONEDA.simbolo}</Text>
                    <TextInput
                      style={[styles.input, styles.inputConPrefijo]}
                      keyboardType="decimal-pad"
                      placeholder="Monto a cobrar"
                      value={montoCustom}
                      onChangeText={(v) => setMontoCustom(v.replace(/[^0-9.]/g, ''))}
                    />
                  </View>
                )}

                {modo === 'liquidacion' && liq && (
                  <View style={styles.liqBox}>
                    <Text style={styles.liqTitle}>
                      {liq.vencido ? 'Liquidación (crédito vencido)' : 'Liquidación anticipada'}
                    </Text>
                    <Text style={styles.liqTxt}>{liq.mensaje}</Text>
                    <Text style={styles.liqMonto}>Total a pagar: {fmt(liq.montoLiquidacion)}</Text>
                    {liq.esAnticipado ? (
                      <Text style={styles.liqHint}>
                        Interés ajustado por {liq.semanasUsadas} sem. (vence {liq.fechaVencimiento || '—'})
                      </Text>
                    ) : (
                      <Text style={styles.liqHint}>
                        Sin descuento: el plazo ya venció ({liq.fechaVencimiento || '—'})
                      </Text>
                    )}
                  </View>
                )}

                <View style={styles.totalBox}>
                  <Text style={styles.totalLbl}>Monto a registrar</Text>
                  <Text style={styles.totalVal}>{fmt(monto)}</Text>
                  {modo === 'multiples' && (
                    <Text style={styles.hint}>Adelanta visitas — el próximo día puede no tocar pasar</Text>
                  )}
                </View>

                <PrimaryButton
                  title="Confirmar cobro"
                  icon="hand-holding-usd"
                  onPress={confirmar}
                  disabled={procesando || !(Number.isFinite(monto) && monto > 0)}
                />
                <TouchableOpacity style={styles.cancel} onPress={onClose}>
                  <Text style={styles.cancelTxt}>Cancelar</Text>
                </TouchableOpacity>
              </>
            )}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  box: { backgroundColor: COLORS.white, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, maxHeight: '90%' },
  title: { fontWeight: '800', fontSize: 20, color: COLORS.primary },
  sub: { fontSize: 16, fontWeight: '700', marginTop: 4 },
  meta: { fontSize: 12, color: COLORS.textMuted, marginBottom: 16 },
  metaCodigo: { fontSize: 12, color: COLORS.primary, fontWeight: '700', marginBottom: 6 },
  op: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 12, borderWidth: 1, borderColor: COLORS.border, marginBottom: 8 },
  opSel: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  opTxt: { fontWeight: '600', color: COLORS.text },
  opTxtSel: { color: COLORS.white },
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginVertical: 10 },
  lbl: { fontSize: 13, color: COLORS.textMuted, width: '100%' },
  chip: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: 20, backgroundColor: COLORS.bgScreen },
  chipSel: { backgroundColor: '#dbeafe' },
  chipTxt: { fontWeight: '700' },
  inputWrap: { position: 'relative', marginVertical: 10 },
  inputPrefix: {
    position: 'absolute',
    left: 14,
    top: 15,
    zIndex: 1,
    fontSize: 18,
    fontWeight: '800',
    color: COLORS.textMuted,
  },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    padding: 14,
    fontSize: 18,
    color: COLORS.text,
    backgroundColor: COLORS.white,
  },
  inputConPrefijo: { paddingLeft: 48 },
  liqBox: { backgroundColor: '#ecfdf5', padding: 14, borderRadius: 12, marginVertical: 8 },
  liqTitle: { fontWeight: '800', color: '#047857' },
  liqTxt: { fontSize: 12, color: COLORS.textMuted, marginTop: 4 },
  liqMonto: { fontSize: 18, fontWeight: '800', color: '#047857', marginTop: 8 },
  liqHint: { fontSize: 11, color: COLORS.textMuted, marginTop: 4 },
  totalBox: { alignItems: 'center', marginVertical: 16, padding: 12, backgroundColor: COLORS.bgScreen, borderRadius: 12 },
  totalLbl: { fontSize: 12, color: COLORS.textMuted },
  totalVal: { fontSize: 28, fontWeight: '800', color: COLORS.primary },
  hint: { fontSize: 11, color: COLORS.textMuted, marginTop: 6, textAlign: 'center' },
  cancel: { alignItems: 'center', padding: 14 },
  cancelTxt: { color: COLORS.textMuted, fontWeight: '600' },
});
