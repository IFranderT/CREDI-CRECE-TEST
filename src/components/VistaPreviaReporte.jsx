import React, { useCallback, useMemo, useState } from 'react';
import {
  Modal,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  FlatList,
  ActivityIndicator,
  ScrollView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FaIcon } from './ui';
import { COLORS, SHADOW } from '../constants/theme';
import { armarVistaReporte } from '../utils/vistaReporte';

function TarjetaFila({ item }) {
  return (
    <View style={styles.card}>
      <View style={styles.cardTop}>
        <View style={{ flex: 1, paddingRight: 8 }}>
          {!!item.codigo && <Text style={styles.cardCode}>{item.codigo}</Text>}
          <Text style={styles.cardTitle} numberOfLines={2}>
            {item.titulo}
          </Text>
        </View>
        {!!item.badge && (
          <View style={styles.badge}>
            <Text style={styles.badgeTxt} numberOfLines={1}>
              {item.badge}
            </Text>
          </View>
        )}
      </View>
      <View style={styles.cardGrid}>
        {(item.fields || []).map((f) => (
          <View key={f.key} style={[styles.field, f.money && styles.fieldMoney]}>
            <Text style={styles.fieldLabel}>{f.label}</Text>
            <Text style={[styles.fieldValue, f.money && styles.fieldValueMoney]} numberOfLines={2}>
              {f.value}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

/**
 * Previsualización móvil: tarjetas (no tabla densa) + Excel/PDF en el dispositivo.
 */
export default function VistaPreviaReporte({
  visible,
  reporteMeta,
  data,
  periodo,
  cliente,
  cargando = false,
  exportando = false,
  onClose,
  onExcel,
  onPdf,
}) {
  const [secIdx, setSecIdx] = useState(0);

  const vista = useMemo(
    () => (data ? armarVistaReporte({ reporteMeta, data, periodo, cliente }) : null),
    [reporteMeta, data, periodo, cliente]
  );

  const seccion = vista?.secciones?.[secIdx] || vista?.secciones?.[0] || null;
  const exportBusy = exportando || cargando;

  const renderFila = useCallback(({ item }) => <TarjetaFila item={item} />, []);

  if (!visible) return null;

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        <View style={styles.header}>
          <View style={{ flex: 1, paddingRight: 8 }}>
            <Text style={styles.eyebrow}>Consulta · nube</Text>
            <Text style={styles.titulo} numberOfLines={2}>
              {vista?.titulo || reporteMeta?.titulo || 'Reporte'}
            </Text>
            {!!vista?.periodoLabel && <Text style={styles.periodo}>{vista.periodoLabel}</Text>}
          </View>
          <TouchableOpacity style={styles.closeBtn} onPress={onClose} disabled={exportBusy}>
            <FaIcon name="times" size={18} color={COLORS.text} />
          </TouchableOpacity>
        </View>

        {cargando && !data ? (
          <View style={styles.center}>
            <ActivityIndicator size="large" color={COLORS.primary} />
            <Text style={styles.muted}>Cargando datos del servidor…</Text>
          </View>
        ) : (
          <>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={styles.kpisScroll}
              contentContainerStyle={styles.kpis}
            >
              {(vista?.kpis || []).map((k, i) => (
                <View key={i} style={styles.kpi}>
                  <Text style={styles.kpiLabel} numberOfLines={1}>
                    {k.label}
                  </Text>
                  <Text style={styles.kpiValue} numberOfLines={1}>
                    {k.value}
                  </Text>
                </View>
              ))}
            </ScrollView>

            {(vista?.secciones?.length || 0) > 1 ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.tabsScroll}
                contentContainerStyle={styles.tabs}
              >
                {vista.secciones.map((s, i) => (
                  <TouchableOpacity
                    key={s.titulo}
                    style={[styles.tab, i === secIdx && styles.tabOn]}
                    onPress={() => setSecIdx(i)}
                  >
                    <Text style={[styles.tabTxt, i === secIdx && styles.tabTxtOn]} numberOfLines={1}>
                      {s.titulo} ({s.total})
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            ) : seccion ? (
              <Text style={styles.secHint}>
                {seccion.titulo} · {seccion.total} registro{seccion.total === 1 ? '' : 's'}
              </Text>
            ) : null}

            {seccion ? (
              <FlatList
                style={styles.list}
                contentContainerStyle={styles.listContent}
                data={seccion.filas}
                keyExtractor={(item) => item.id}
                renderItem={renderFila}
                initialNumToRender={12}
                maxToRenderPerBatch={16}
                windowSize={7}
                ListEmptyComponent={<Text style={styles.empty}>Sin registros en esta sección.</Text>}
                ListFooterComponent={
                  seccion.truncado ? (
                    <Text style={styles.trunc}>
                      Mostrando {seccion.filas.length} de {seccion.total}. Use Excel para el resto.
                    </Text>
                  ) : (
                    <View style={{ height: 8 }} />
                  )
                }
              />
            ) : (
              <View style={styles.center}>
                <Text style={styles.muted}>Solo indicadores — no hay detalle.</Text>
              </View>
            )}

            <View style={styles.actions}>
              <TouchableOpacity
                style={[styles.actBtn, styles.actExcel]}
                onPress={onExcel}
                disabled={exportBusy}
              >
                {exportBusy ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <>
                    <FaIcon name="file-excel" size={16} color="#fff" />
                    <Text style={styles.actTxt}>Excel</Text>
                  </>
                )}
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.actBtn, styles.actPdf]}
                onPress={onPdf}
                disabled={exportBusy}
              >
                {exportBusy ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <>
                    <FaIcon name="file-pdf" size={16} color="#fff" />
                    <Text style={styles.actTxt}>PDF</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          </>
        )}
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bgScreen },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 12,
    backgroundColor: COLORS.white,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  eyebrow: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.primary,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  titulo: { fontSize: 22, fontWeight: '800', color: COLORS.text, marginTop: 2 },
  periodo: { fontSize: 13, color: COLORS.textMuted, marginTop: 4 },
  closeBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: COLORS.bgScreen,
    alignItems: 'center',
    justifyContent: 'center',
  },
  kpisScroll: { flexGrow: 0, flexShrink: 0 },
  kpis: {
    paddingHorizontal: 14,
    paddingTop: 8,
    paddingBottom: 6,
    gap: 8,
    alignItems: 'flex-start',
  },
  kpi: {
    backgroundColor: COLORS.white,
    borderRadius: 10,
    paddingVertical: 6,
    paddingHorizontal: 10,
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  kpiLabel: {
    fontSize: 9,
    fontWeight: '700',
    color: COLORS.textMuted,
    textTransform: 'uppercase',
  },
  kpiValue: { fontSize: 14, fontWeight: '800', color: COLORS.text, marginTop: 2 },
  tabsScroll: { flexGrow: 0, flexShrink: 0 },
  tabs: {
    paddingHorizontal: 14,
    paddingBottom: 6,
    gap: 6,
    alignItems: 'flex-start',
  },
  tab: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignSelf: 'flex-start',
  },
  tabOn: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  tabTxt: { fontSize: 11, fontWeight: '700', color: COLORS.textMuted },
  tabTxtOn: { color: '#fff' },
  secHint: {
    marginHorizontal: 16,
    marginBottom: 6,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.textMuted,
  },
  list: { flex: 1 },
  listContent: { paddingHorizontal: 14, paddingBottom: 8 },
  card: {
    backgroundColor: COLORS.white,
    borderRadius: 16,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    ...SHADOW,
  },
  cardTop: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: 10 },
  cardCode: {
    fontSize: 12,
    fontWeight: '800',
    color: COLORS.primary,
    marginBottom: 2,
  },
  cardTitle: { fontSize: 16, fontWeight: '800', color: COLORS.text },
  badge: {
    backgroundColor: '#eff6ff',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#bfdbfe',
    maxWidth: 110,
  },
  badgeTxt: { fontSize: 11, fontWeight: '800', color: COLORS.primary },
  cardGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  field: {
    width: '47%',
    flexGrow: 1,
    backgroundColor: '#f8fafc',
    borderRadius: 12,
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  fieldMoney: { backgroundColor: '#ecfdf5' },
  fieldLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: COLORS.textMuted,
    textTransform: 'uppercase',
    marginBottom: 2,
  },
  fieldValue: { fontSize: 13, fontWeight: '600', color: COLORS.text },
  fieldValueMoney: { fontWeight: '800', color: '#15803d' },
  empty: { textAlign: 'center', color: COLORS.textMuted, padding: 28 },
  trunc: {
    textAlign: 'center',
    color: COLORS.warning,
    fontSize: 12,
    padding: 14,
    fontWeight: '600',
  },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, padding: 24 },
  muted: { color: COLORS.textMuted, textAlign: 'center' },
  actions: { flexDirection: 'row', gap: 10, paddingHorizontal: 16, paddingTop: 10 },
  actBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    borderRadius: 14,
  },
  actExcel: { backgroundColor: '#15803d' },
  actPdf: { backgroundColor: COLORS.brandRed },
  actTxt: { color: '#fff', fontWeight: '800', fontSize: 15 },
});
