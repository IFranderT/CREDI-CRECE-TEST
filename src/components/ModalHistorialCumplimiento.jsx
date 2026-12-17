import React, { useEffect, useState } from 'react';
import {
  Modal,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  LayoutAnimation,
  Platform,
  UIManager,
} from 'react-native';
import { FaIcon } from './ui';
import { COLORS, SHADOW, fmt } from '../constants/theme';
import { formatearFechaNI } from '../utils/prestamoFechas';
import { adminGetEstadoCuentaCliente } from '../services/adminCloud';
import { cobradorGetCumplimientoCliente } from '../services/cobradorCloud';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

const nivelStyle = (nivel) => {
  if (nivel === 'danger') return { bg: COLORS.dangerBg, fg: COLORS.danger };
  if (nivel === 'warn') return { bg: COLORS.warningBg, fg: COLORS.warning };
  if (nivel === 'info') return { bg: '#e0f2fe', fg: '#0369a1' };
  if (nivel === 'ok') return { bg: COLORS.successBg, fg: COLORS.success };
  return { bg: '#f1f5f9', fg: COLORS.textMuted };
};

const estadoCredito = (estado) => {
  const e = String(estado || '').toLowerCase();
  if (e === 'activo') return { label: 'Activo', bg: '#e0f2fe', fg: '#0369a1' };
  if (e === 'pagado') return { label: 'Pagado', bg: COLORS.successBg, fg: COLORS.success };
  return { label: estado || '—', bg: '#f1f5f9', fg: COLORS.textMuted };
};

/**
 * Modal: historial de créditos + abonos por fecha (cumplimiento).
 */
export default function ModalHistorialCumplimiento({
  visible,
  onClose,
  clienteId,
  esAdminCampo,
  cobradorId,
}) {
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState(null);
  const [historial, setHistorial] = useState(null);
  const [abierto, setAbierto] = useState({});

  useEffect(() => {
    if (!visible || !clienteId) return;
    let cancel = false;
    (async () => {
      setCargando(true);
      setError(null);
      setHistorial(null);
      setAbierto({});
      try {
        const res = esAdminCampo
          ? await adminGetEstadoCuentaCliente(clienteId)
          : await cobradorGetCumplimientoCliente(cobradorId, clienteId);
        if (cancel) return;
        if (!res?.success) {
          setError(res?.offline ? 'Sin internet. Conéctese para ver el historial.' : res?.message || 'No se pudo cargar');
          return;
        }
        setHistorial(res.historial || null);
        // Abrir el más reciente por defecto
        const first = res.historial?.creditos?.[0]?.id;
        if (first) setAbierto({ [first]: true });
      } catch (e) {
        if (!cancel) setError(e.message || 'Error de red');
      } finally {
        if (!cancel) setCargando(false);
      }
    })();
    return () => {
      cancel = true;
    };
  }, [visible, clienteId, esAdminCampo, cobradorId]);

  const toggle = (id) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setAbierto((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const badge = nivelStyle(historial?.cumplimiento_nivel);

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={styles.sheet}>
          <View style={styles.handle} />
          <View style={styles.head}>
            <View style={{ flex: 1 }}>
              <Text style={styles.titulo}>Historial y cumplimiento</Text>
              <Text style={styles.sub}>Créditos anteriores y abonos · nube</Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn} hitSlop={12}>
              <FaIcon name="times" size={16} color={COLORS.textMuted} />
            </TouchableOpacity>
          </View>

          {cargando ? (
            <View style={styles.center}>
              <ActivityIndicator color={COLORS.primary} size="large" />
              <Text style={styles.hint}>Consultando nube…</Text>
            </View>
          ) : error ? (
            <View style={styles.center}>
              <FaIcon name="wifi" size={28} color={COLORS.textLight} />
              <Text style={styles.errTxt}>{error}</Text>
            </View>
          ) : !historial?.creditos?.length ? (
            <View style={styles.center}>
              <Text style={styles.hint}>Sin créditos registrados.</Text>
            </View>
          ) : (
            <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
              <View style={[styles.statusBanner, { backgroundColor: badge.bg }]}>
                <Text style={[styles.statusTxt, { color: badge.fg }]}>
                  {historial.cumplimiento_etiqueta}
                </Text>
              </View>

              <View style={styles.kpiRow}>
                <Kpi label="Créditos" value={String(historial.creditos_totales)} />
                <Kpi label="Pagados" value={String(historial.creditos_pagados)} ok />
                <Kpi label="Abonos" value={String(historial.num_abonos)} />
              </View>
              <View style={styles.totalBox}>
                <Text style={styles.totalLbl}>Total abonado (histórico)</Text>
                <Text style={styles.totalVal}>{fmt(historial.total_abonado_historico)}</Text>
              </View>

              {historial.creditos.map((c, idx) => {
                const st = estadoCredito(c.estado);
                const open = !!abierto[c.id];
                return (
                  <View key={c.id} style={styles.credCard}>
                    <TouchableOpacity style={styles.credHead} onPress={() => toggle(c.id)} activeOpacity={0.75}>
                      <View style={{ flex: 1 }}>
                        <View style={styles.credTitleRow}>
                          <Text style={styles.credTitle}>
                            Crédito {historial.creditos.length - idx}
                          </Text>
                          <View style={[styles.chip, { backgroundColor: st.bg }]}>
                            <Text style={[styles.chipTxt, { color: st.fg }]}>{st.label}</Text>
                          </View>
                        </View>
                        <Text style={styles.credMeta}>
                          {formatearFechaNI(c.fecha_desembolso) || c.fecha_desembolso}
                          {c.numero_recibo_fisico ? ` · Rec. ${c.numero_recibo_fisico}` : ''}
                        </Text>
                        <Text style={styles.credMeta}>
                          Desembolso {fmt(c.monto_desembolsado)} · Abonado {fmt(c.total_abonado)}
                          {c.estado === 'Activo' ? ` · Saldo ${fmt(c.saldo_pendiente)}` : ''}
                        </Text>
                      </View>
                      <FaIcon
                        name={open ? 'chevron-up' : 'chevron-down'}
                        size={14}
                        color={COLORS.textMuted}
                      />
                    </TouchableOpacity>

                    {open ? (
                      <View style={styles.credBody}>
                        <View style={styles.miniRow}>
                          <Text style={styles.miniLbl}>Total contrato</Text>
                          <Text style={styles.miniVal}>{fmt(c.monto_total_pagar)}</Text>
                        </View>
                        <View style={styles.miniRow}>
                          <Text style={styles.miniLbl}>Cuota semanal</Text>
                          <Text style={styles.miniVal}>{fmt(c.cuota_semanal_base)}</Text>
                        </View>
                        <View style={[styles.miniRow, { marginBottom: 10 }]}>
                          <Text style={styles.miniLbl}>Plazo</Text>
                          <Text style={styles.miniVal}>{c.plazo_semanas} sem.</Text>
                        </View>

                        <Text style={styles.abonosTit}>
                          Abonos por fecha ({c.num_abonos})
                        </Text>
                        {c.pagos.length === 0 ? (
                          <Text style={styles.hint}>Sin abonos registrados.</Text>
                        ) : (
                          [...c.pagos].reverse().map((pg) => (
                            <View key={pg.id} style={styles.pagoRow}>
                              <View style={{ flex: 1 }}>
                                <Text style={styles.pagoFecha}>
                                  {formatearFechaNI(pg.fecha) || pg.fecha}
                                </Text>
                                <Text style={styles.pagoMeta}>
                                  {[pg.tipo_cobro, pg.cobrador_nombre].filter(Boolean).join(' · ') ||
                                    'Abono'}
                                </Text>
                              </View>
                              <Text style={styles.pagoMonto}>{fmt(pg.monto)}</Text>
                            </View>
                          ))
                        )}
                      </View>
                    ) : null}
                  </View>
                );
              })}
            </ScrollView>
          )}
        </View>
      </View>
    </Modal>
  );
}

function Kpi({ label, value, ok }) {
  return (
    <View style={[styles.kpi, ok && styles.kpiOk]}>
      <Text style={styles.kpiLbl}>{label}</Text>
      <Text style={[styles.kpiVal, ok && { color: COLORS.success }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.45)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: COLORS.white,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    maxHeight: '92%',
    minHeight: '48%',
    paddingBottom: 20,
    ...SHADOW,
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#cbd5e1',
    marginTop: 10,
    marginBottom: 4,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  titulo: { fontSize: 18, fontWeight: '800', color: COLORS.text },
  sub: { fontSize: 12, color: COLORS.textMuted, marginTop: 2 },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  center: { padding: 40, alignItems: 'center', gap: 12 },
  hint: { fontSize: 13, color: COLORS.textMuted, textAlign: 'center' },
  errTxt: { fontSize: 14, color: COLORS.danger, textAlign: 'center', marginTop: 8 },
  body: { padding: 16, paddingBottom: 32 },
  statusBanner: {
    borderRadius: 14,
    paddingVertical: 14,
    paddingHorizontal: 16,
    marginBottom: 12,
  },
  statusTxt: { fontSize: 16, fontWeight: '800', textAlign: 'center' },
  kpiRow: { flexDirection: 'row', gap: 8, marginBottom: 10 },
  kpi: {
    flex: 1,
    backgroundColor: '#f8fafc',
    borderRadius: 12,
    padding: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
  },
  kpiOk: { backgroundColor: COLORS.successBg, borderColor: '#bbf7d0' },
  kpiLbl: { fontSize: 10, fontWeight: '700', color: COLORS.textMuted, textTransform: 'uppercase' },
  kpiVal: { fontSize: 18, fontWeight: '800', color: COLORS.text, marginTop: 2 },
  totalBox: {
    backgroundColor: '#eff6ff',
    borderRadius: 12,
    padding: 14,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: '#bfdbfe',
  },
  totalLbl: { fontSize: 11, fontWeight: '700', color: COLORS.primary, textTransform: 'uppercase' },
  totalVal: { fontSize: 20, fontWeight: '800', color: COLORS.primaryDark, marginTop: 4 },
  credCard: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 10,
    overflow: 'hidden',
    backgroundColor: COLORS.white,
  },
  credHead: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    gap: 10,
  },
  credTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 },
  credTitle: { fontSize: 15, fontWeight: '800', color: COLORS.text },
  credMeta: { fontSize: 12, color: COLORS.textMuted, marginTop: 1 },
  chip: { borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 },
  chipTxt: { fontSize: 10, fontWeight: '800' },
  credBody: {
    paddingHorizontal: 14,
    paddingBottom: 14,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
    backgroundColor: '#fafbfc',
  },
  miniRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingTop: 10,
  },
  miniLbl: { fontSize: 12, color: COLORS.textMuted },
  miniVal: { fontSize: 12, fontWeight: '700', color: COLORS.text },
  abonosTit: {
    fontSize: 11,
    fontWeight: '800',
    color: COLORS.textMuted,
    textTransform: 'uppercase',
    marginBottom: 8,
    marginTop: 4,
  },
  pagoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 9,
    paddingHorizontal: 10,
    backgroundColor: COLORS.white,
    borderRadius: 10,
    marginBottom: 5,
    borderWidth: 1,
    borderColor: '#eef2f7',
  },
  pagoFecha: { fontSize: 13, fontWeight: '700', color: COLORS.text },
  pagoMeta: { fontSize: 11, color: COLORS.textMuted, marginTop: 1 },
  pagoMonto: { fontSize: 14, fontWeight: '800', color: COLORS.success },
});
