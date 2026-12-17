import React, { useEffect, useState } from 'react';
import {
  Modal,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
} from 'react-native';
import { FaIcon } from './ui';
import { COLORS, SHADOW, fmt } from '../constants/theme';
import { formatearFechaNI } from '../utils/prestamoFechas';
import { adminGetEstadoCuentaCliente } from '../services/adminCloud';
import { cobradorGetCumplimientoCliente } from '../services/cobradorCloud';

const nivelStyle = (nivel) => {
  if (nivel === 'danger') return { bg: COLORS.dangerBg, fg: COLORS.danger };
  if (nivel === 'warn') return { bg: COLORS.warningBg, fg: COLORS.warning };
  if (nivel === 'info') return { bg: '#e0f2fe', fg: '#0369a1' };
  if (nivel === 'ok') return { bg: COLORS.successBg, fg: COLORS.success };
  return { bg: '#f1f5f9', fg: COLORS.textMuted };
};

const estadoVisita = (estado) => {
  if (estado === 'atrasada') return { label: 'Atrasada', bg: COLORS.dangerBg, fg: COLORS.danger };
  if (estado === 'hoy') return { label: 'Hoy', bg: '#e0f2fe', fg: '#0369a1' };
  if (estado === 'cubierta') return { label: 'Cubierta', bg: COLORS.successBg, fg: COLORS.success };
  return { label: 'Próxima', bg: '#f1f5f9', fg: COLORS.textMuted };
};

/**
 * Modal: cuotas / visitas pendientes o en mora (consulta nube).
 */
export default function ModalSituacionCuotas({
  visible,
  onClose,
  clienteId,
  esAdminCampo,
  cobradorId,
}) {
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState(null);
  const [situacion, setSituacion] = useState(null);

  useEffect(() => {
    if (!visible || !clienteId) return;
    let cancel = false;
    (async () => {
      setCargando(true);
      setError(null);
      setSituacion(null);
      try {
        const res = esAdminCampo
          ? await adminGetEstadoCuentaCliente(clienteId)
          : await cobradorGetCumplimientoCliente(cobradorId, clienteId);
        if (cancel) return;
        if (!res?.success) {
          setError(res?.offline ? 'Sin internet. Conéctese para ver la situación.' : res?.message || 'No se pudo cargar');
          return;
        }
        setSituacion(res.situacion || null);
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

  const badge = nivelStyle(situacion?.estado_nivel);

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={styles.sheet}>
          <View style={styles.handle} />
          <View style={styles.head}>
            <View style={{ flex: 1 }}>
              <Text style={styles.titulo}>Cuotas y mora</Text>
              <Text style={styles.sub}>Situación del crédito activo · nube</Text>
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
          ) : !situacion?.tiene_activo ? (
            <View style={styles.center}>
              <Text style={styles.hint}>{situacion?.mensaje || 'Sin crédito activo'}</Text>
            </View>
          ) : (
            <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
              <View style={[styles.statusBanner, { backgroundColor: badge.bg }]}>
                <Text style={[styles.statusTxt, { color: badge.fg }]}>{situacion.estado_etiqueta}</Text>
              </View>

              <View style={styles.kpiRow}>
                <Kpi label="Saldo" value={fmt(situacion.saldo_pendiente)} accent />
                <Kpi label="Semanal" value={fmt(situacion.cuota_semanal)} />
                <Kpi label="c/u visita" value={fmt(situacion.cuota_visita)} />
              </View>

              <View style={styles.metaCard}>
                <MetaRow label="Vencimiento" value={formatearFechaNI(situacion.vencimiento) || '—'} danger={situacion.vencido_plazo} />
                <MetaRow label="Abonado (activo)" value={fmt(situacion.total_pagado_activo)} />
                <MetaRow
                  label="Visitas restantes ~"
                  value={
                    situacion.visitas_restantes_est != null
                      ? String(situacion.visitas_restantes_est)
                      : '—'
                  }
                />
                <MetaRow
                  label="Días de cobro"
                  value={(situacion.dias_cobro || []).join(' · ') || '—'}
                  last
                />
              </View>

              {situacion.visitas_atrasadas?.length > 0 ? (
                <Seccion titulo={`Atrasadas (${situacion.visitas_atrasadas.length})`} tono="danger">
                  {situacion.visitas_atrasadas.map((v) => (
                    <VisitaRow key={`a-${v.n}-${v.fecha}`} visita={v} />
                  ))}
                </Seccion>
              ) : null}

              {situacion.visitas_hoy?.length > 0 ? (
                <Seccion titulo="Hoy" tono="info">
                  {situacion.visitas_hoy.map((v) => (
                    <VisitaRow key={`h-${v.n}-${v.fecha}`} visita={v} />
                  ))}
                </Seccion>
              ) : null}

              <Seccion titulo="Próximas visitas" tono="muted">
                {(situacion.visitas_proximas || []).length === 0 ? (
                  <Text style={styles.hint}>No hay visitas futuras estimadas.</Text>
                ) : (
                  situacion.visitas_proximas.map((v) => (
                    <VisitaRow key={`p-${v.n}-${v.fecha}`} visita={v} />
                  ))
                )}
              </Seccion>

              {situacion.nota ? <Text style={styles.nota}>{situacion.nota}</Text> : null}
            </ScrollView>
          )}
        </View>
      </View>
    </Modal>
  );
}

function Kpi({ label, value, accent }) {
  return (
    <View style={[styles.kpi, accent && styles.kpiAccent]}>
      <Text style={styles.kpiLbl}>{label}</Text>
      <Text style={[styles.kpiVal, accent && { color: COLORS.primary }]} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

function MetaRow({ label, value, danger, last }) {
  return (
    <View style={[styles.metaRow, !last && styles.metaRowBorder]}>
      <Text style={styles.metaLbl}>{label}</Text>
      <Text style={[styles.metaVal, danger && { color: COLORS.danger, fontWeight: '800' }]}>{value}</Text>
    </View>
  );
}

function Seccion({ titulo, children, tono }) {
  const c =
    tono === 'danger'
      ? COLORS.danger
      : tono === 'info'
        ? '#0369a1'
        : COLORS.textMuted;
  return (
    <View style={styles.seccion}>
      <Text style={[styles.seccionTit, { color: c }]}>{titulo}</Text>
      {children}
    </View>
  );
}

function VisitaRow({ visita }) {
  const st = estadoVisita(visita.estado);
  return (
    <View style={styles.visitaRow}>
      <View style={{ flex: 1 }}>
        <Text style={styles.visitaFecha}>{formatearFechaNI(visita.fecha) || visita.fecha}</Text>
        <Text style={styles.visitaDia}>
          #{visita.n}
          {visita.dia ? ` · ${visita.dia}` : ''}
        </Text>
      </View>
      <Text style={styles.visitaMonto}>{fmt(visita.monto)}</Text>
      <View style={[styles.chip, { backgroundColor: st.bg }]}>
        <Text style={[styles.chipTxt, { color: st.fg }]}>{st.label}</Text>
      </View>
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
    marginBottom: 14,
  },
  statusTxt: { fontSize: 16, fontWeight: '800', textAlign: 'center' },
  kpiRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  kpi: {
    flex: 1,
    backgroundColor: '#f8fafc',
    borderRadius: 12,
    padding: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  kpiAccent: { backgroundColor: '#eff6ff', borderColor: '#bfdbfe' },
  kpiLbl: { fontSize: 10, fontWeight: '700', color: COLORS.textMuted, textTransform: 'uppercase' },
  kpiVal: { fontSize: 13, fontWeight: '800', color: COLORS.text, marginTop: 4 },
  metaCard: {
    backgroundColor: COLORS.white,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 14,
    overflow: 'hidden',
  },
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  metaRowBorder: { borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  metaLbl: { fontSize: 13, color: COLORS.textMuted },
  metaVal: { fontSize: 13, fontWeight: '700', color: COLORS.text, maxWidth: '58%', textAlign: 'right' },
  seccion: { marginBottom: 14 },
  seccionTit: { fontSize: 12, fontWeight: '800', textTransform: 'uppercase', marginBottom: 8, letterSpacing: 0.4 },
  visitaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 12,
    backgroundColor: '#f8fafc',
    borderRadius: 12,
    marginBottom: 6,
    borderWidth: 1,
    borderColor: '#eef2f7',
  },
  visitaFecha: { fontSize: 13, fontWeight: '700', color: COLORS.text },
  visitaDia: { fontSize: 11, color: COLORS.textMuted, marginTop: 1 },
  visitaMonto: { fontSize: 13, fontWeight: '800', color: COLORS.text },
  chip: { borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4 },
  chipTxt: { fontSize: 10, fontWeight: '800' },
  nota: {
    fontSize: 11,
    color: COLORS.textMuted,
    lineHeight: 16,
    marginTop: 4,
    fontStyle: 'italic',
  },
});
