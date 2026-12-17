import React, { useCallback, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Alert,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  TextInput,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import ModalProrroga from './ModalProrroga';
import ModalNegociacionCredito from './ModalNegociacionCredito';
import { ScreenHeader } from './ui';
import { COLORS, fmt } from '../constants/theme';
import { formatearFechaNI } from '../utils/prestamoFechas';

const FILTROS = [
  { id: 'todos', label: 'Todos' },
  { id: 'vencidos', label: 'Vencidos' },
  { id: 'vencidos_sin_prorroga', label: 'Venc. sin prórroga' },
  { id: 'con_prorroga', label: 'Con prórroga' },
  { id: 'sin_prorroga', label: 'Sin prórroga' },
];

const PrestamoCard = React.memo(({ item, onPress }) => (
  <TouchableOpacity style={[styles.card, item.vencido && styles.cardVencido]} onPress={() => onPress(item)}>
    <View style={styles.cardTop}>
      <Text style={styles.nombre}>{item.nombre_completo}</Text>
      {item.vencido ? (
        <Text style={styles.badgeVencido}>{item.dias_vencido || 0}d venc.</Text>
      ) : null}
    </View>
    <Text style={styles.meta}>Cédula: {item.cedula}</Text>
    {item.cobrador ? <Text style={styles.meta}>Cobrador: {item.cobrador}</Text> : null}
    <Text style={styles.meta}>Saldo: {fmt(item.saldo_pendiente)}</Text>
    <Text style={styles.meta}>Cuota semanal: {fmt(item.cuota_semanal_base)}</Text>
    {item.fecha_vencimiento ? (
      <Text style={styles.meta}>
        Vencimiento: {formatearFechaNI(item.fecha_vencimiento)}
        {item.vencido ? ' (vencido)' : ''}
      </Text>
    ) : null}
    {item.prorrogas_count > 0 ? (
      <Text style={styles.prorrogaInfo}>
        {item.prorrogas_count} prórroga(s) · {item.semanas_prorroga_total} sem. extra
        {item.ultima_prorroga?.fecha_prorroga
          ? ` · última ${formatearFechaNI(item.ultima_prorroga.fecha_prorroga)}`
          : ''}
      </Text>
    ) : item.vencido ? (
      <Text style={styles.sinProrroga}>Vencido sin prórroga — toque para negociar</Text>
    ) : (
      <Text style={styles.sinProrroga}>Sin prórrogas — toque para agregar</Text>
    )}
    <Text style={styles.accionHint}>
      {item.vencido
        ? 'Negociar: prórroga, mora y/o perdonar saldo'
        : item.prorrogas_count > 0
          ? 'Toque para dar más semanas'
          : 'Toque para dar prórroga'}
    </Text>
  </TouchableOpacity>
));

export function PantallaProrrogas({
  titulo = 'Prórrogas',
  subtitulo = 'Más tiempo — misma cuota — interés congelado',
  backTo,
  cargarPrestamos,
  aplicarProrroga,
  infoTexto = 'Filtre por vencidos o prórrogas. Toque un cliente para prorrogar (más tiempo, misma cuota) o, en admin, negociar mora y/o un perdón de saldo.',
  vacioTexto = 'No hay préstamos en este filtro.',
  mostrarFiltros = true,
  /** Admin: prórroga + mora + perdón de saldo. Cobrador: solo prórroga. */
  negociacionCompleta = false,
  /** Admin: corregir plazo base / prórroga mal marcada. */
  corregirPlazoProrroga = null,
}) {
  const [prestamos, setPrestamos] = useState([]);
  const [resumen, setResumen] = useState(null);
  const [filtro, setFiltro] = useState('todos');
  const [busqueda, setBusqueda] = useState('');
  const [modalPrestamo, setModalPrestamo] = useState(null);
  const [cargando, setCargando] = useState(false);
  const [aplicando, setAplicando] = useState(false);

  const recargar = useCallback(async () => {
    setCargando(true);
    try {
      const result = await cargarPrestamos();
      if (result && !Array.isArray(result) && Array.isArray(result.filas)) {
        setPrestamos(result.filas || []);
        setResumen(result.resumen || null);
      } else if (result && !Array.isArray(result) && Array.isArray(result.data)) {
        setPrestamos(result.data || []);
        setResumen(result.resumen || null);
      } else {
        setPrestamos(result || []);
        setResumen(null);
      }
    } catch (e) {
      Alert.alert('Error', e?.message || 'No se pudieron cargar préstamos');
      setPrestamos([]);
      setResumen(null);
    } finally {
      setCargando(false);
    }
  }, [cargarPrestamos]);

  useFocusEffect(
    useCallback(() => {
      recargar();
      return () => setModalPrestamo(null);
    }, [recargar])
  );

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return (prestamos || []).filter((p) => {
      if (filtro === 'vencidos' && !p.vencido) return false;
      if (filtro === 'vencidos_sin_prorroga' && !(p.vencido && !(p.prorrogas_count > 0))) return false;
      if (filtro === 'con_prorroga' && !(p.prorrogas_count > 0)) return false;
      if (filtro === 'sin_prorroga' && p.prorrogas_count > 0) return false;
      if (!q) return true;
      const hay = `${p.nombre_completo || ''} ${p.cedula || ''} ${p.cobrador || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [prestamos, filtro, busqueda]);

  const counts = useMemo(() => {
    const all = prestamos || [];
    return {
      todos: all.length,
      vencidos: all.filter((p) => p.vencido).length,
      vencidos_sin_prorroga: all.filter((p) => p.vencido && !(p.prorrogas_count > 0)).length,
      con_prorroga: all.filter((p) => p.prorrogas_count > 0).length,
      sin_prorroga: all.filter((p) => !p.prorrogas_count).length,
    };
  }, [prestamos]);

  const aplicar = async (body) => {
    setAplicando(true);
    try {
      const res = await aplicarProrroga(body);
      if (res?.success) {
        const d = res.data || {};
        const msg =
          d.mensaje ||
          (body.monto_mora != null || body.nuevo_saldo != null
            ? `Negociación aplicada. Nuevo saldo ${fmt(d.nuevo_saldo ?? body.nuevo_saldo)}.`
            : `Se agregaron ${body.semanas_extra} semana(s). Cuota sin cambio (${fmt(d.nuevaCuotaSemanal || d.cuotaPorDiaDeCobro || d.cuota_por_visita)}).`);
        Alert.alert(
          body.monto_mora > 0 || body.nuevo_saldo != null || d.monto_perdonado || d.monto_mora
            ? 'Negociación aplicada'
            : 'Prórroga aplicada',
          msg
        );
        setModalPrestamo(null);
        await recargar();
      } else {
        Alert.alert('Error', res?.message || res?.error || 'No se pudo aplicar');
      }
    } catch (e) {
      Alert.alert('Error', e?.message || 'No se pudo aplicar');
    } finally {
      setAplicando(false);
    }
  };

  const corregirPlazo = async (body) => {
    if (!corregirPlazoProrroga) return;
    setAplicando(true);
    try {
      const res = await corregirPlazoProrroga(body);
      if (res?.success) {
        Alert.alert('Plazo corregido', res.data?.mensaje || 'Se actualizó el plazo base / prórroga.');
        setModalPrestamo(null);
        await recargar();
      } else {
        Alert.alert('Error', res?.message || res?.error || 'No se pudo corregir');
      }
    } catch (e) {
      Alert.alert('Error', e?.message || 'No se pudo corregir');
    } finally {
      setAplicando(false);
    }
  };

  const header = (
    <>
      <ScreenHeader titulo={titulo} subtitulo={subtitulo} backTo={backTo} />
      <Text style={styles.info}>{infoTexto}</Text>

      {mostrarFiltros ? (
        <View style={styles.filtros}>
          {FILTROS.map((f) => {
            const sel = filtro === f.id;
            const n = counts[f.id] ?? 0;
            return (
              <TouchableOpacity
                key={f.id}
                style={[styles.chip, sel && styles.chipSel]}
                onPress={() => setFiltro(f.id)}
              >
                <Text style={[styles.chipTxt, sel && styles.chipTxtSel]}>
                  {f.label} ({n})
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      ) : null}

      <TextInput
        style={styles.search}
        value={busqueda}
        onChangeText={setBusqueda}
        placeholder="Buscar por nombre, cédula o cobrador"
        placeholderTextColor={COLORS.textMuted}
      />

      {resumen ? (
        <View style={styles.resumenBox}>
          <Text style={styles.resumenLine}>
            Activos: {resumen.cantidad ?? prestamos.length}
            {resumen.vencidos != null ? ` · Vencidos: ${resumen.vencidos}` : ''}
            {counts.vencidos_sin_prorroga != null
              ? ` · Venc. sin prórroga: ${counts.vencidos_sin_prorroga}`
              : ''}
            {resumen.con_prorroga != null ? ` · Con prórroga: ${resumen.con_prorroga}` : ''}
          </Text>
          {resumen.saldo_total != null ? (
            <Text style={styles.resumenLine}>Saldo cartera: {fmt(resumen.saldo_total)}</Text>
          ) : null}
        </View>
      ) : null}

      {cargando && !prestamos.length ? (
        <ActivityIndicator size="large" color={COLORS.primary} style={{ marginVertical: 24 }} />
      ) : null}
      {!cargando && !filtrados.length ? <Text style={styles.vacio}>{vacioTexto}</Text> : null}
    </>
  );

  return (
    <SafeAreaView style={styles.safe}>
      <FlatList
        data={filtrados}
        keyExtractor={(item) => item.id || item.prestamo_id}
        renderItem={({ item }) => <PrestamoCard item={item} onPress={setModalPrestamo} />}
        ListHeaderComponent={header}
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={cargando} onRefresh={recargar} />}
        initialNumToRender={12}
        maxToRenderPerBatch={8}
        windowSize={7}
        removeClippedSubviews
      />

      {negociacionCompleta ? (
        <ModalNegociacionCredito
          visible={!!modalPrestamo}
          prestamo={modalPrestamo}
          onClose={() => setModalPrestamo(null)}
          onAplicar={aplicar}
          onCorregirPlazo={corregirPlazoProrroga ? corregirPlazo : undefined}
          aplicando={aplicando}
        />
      ) : (
        <ModalProrroga
          visible={!!modalPrestamo}
          prestamo={modalPrestamo}
          onClose={() => setModalPrestamo(null)}
          onAplicar={aplicar}
          aplicando={aplicando}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bgScreen },
  content: { padding: 20, paddingBottom: 40 },
  info: {
    fontSize: 13,
    color: COLORS.textMuted,
    lineHeight: 20,
    marginBottom: 12,
  },
  filtros: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 12,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  chipSel: {
    backgroundColor: '#fff7ed',
    borderColor: '#fdba74',
  },
  chipTxt: { fontSize: 12, fontWeight: '700', color: COLORS.textMuted },
  chipTxtSel: { color: '#c2410c' },
  search: {
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14,
    color: COLORS.text,
    marginBottom: 12,
  },
  resumenBox: {
    backgroundColor: '#fff7ed',
    borderRadius: 10,
    padding: 12,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: '#fed7aa',
    gap: 4,
  },
  resumenLine: { fontSize: 13, color: '#9a3412', fontWeight: '600' },
  vacio: { textAlign: 'center', color: COLORS.textMuted, marginVertical: 20 },
  card: {
    backgroundColor: COLORS.white,
    padding: 14,
    borderRadius: 12,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  cardVencido: {
    borderColor: '#fecaca',
    backgroundColor: '#fffafa',
  },
  cardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  nombre: { fontWeight: '700', flex: 1 },
  badgeVencido: {
    fontSize: 11,
    fontWeight: '800',
    color: '#b91c1c',
    backgroundColor: '#fef2f2',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    overflow: 'hidden',
  },
  meta: { fontSize: 12, color: COLORS.textMuted, marginTop: 4 },
  prorrogaInfo: {
    fontSize: 12,
    color: '#b45309',
    fontWeight: '700',
    marginTop: 8,
  },
  moraInfo: {
    fontSize: 12,
    color: '#b91c1c',
    fontWeight: '700',
    marginTop: 6,
  },
  sinProrroga: {
    fontSize: 12,
    color: COLORS.textMuted,
    fontStyle: 'italic',
    marginTop: 8,
  },
  accionHint: {
    fontSize: 11,
    color: COLORS.primary,
    fontWeight: '700',
    marginTop: 6,
  },
});
