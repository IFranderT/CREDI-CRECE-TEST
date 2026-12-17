import React, { useCallback, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  Alert,
  RefreshControl,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { RUTAS } from '../../src/utils/navigation';
import { adminCastigarPerdida, adminGetReporte } from '../../src/services/adminCloud';
import ModalCastigoPerdida from '../../src/components/ModalCastigoPerdida';
import { ScreenHeader } from '../../src/components/ui';
import { COLORS, fmt } from '../../src/constants/theme';

const VencidoCard = React.memo(({ item, disabled, onPress }) => (
  <TouchableOpacity
    style={styles.card}
    onPress={() => onPress(item)}
    disabled={disabled}
  >
    <Text style={styles.nombre}>{item.nombre_completo}</Text>
    <Text style={styles.meta}>{item.cedula} · {item.cobrador}</Text>
    <Text style={styles.line}>Saldo: {fmt(item.saldo_pendiente)}</Text>
    <Text style={styles.line}>Pagado: {fmt(item.total_pagos)} · Venció: {item.fecha_vencimiento}</Text>
    <Text style={styles.vencido}>{item.dias_vencido} días vencido</Text>
  </TouchableOpacity>
));

export default function CastigoPerdidaScreen() {
  const [filas, setFilas] = useState([]);
  const [corte, setCorte] = useState('');
  const [cargando, setCargando] = useState(true);
  const [procesando, setProcesando] = useState(false);
  const [seleccionado, setSeleccionado] = useState(null);

  const cargar = useCallback(async () => {
    setCargando(true);
    const res = await adminGetReporte('vencidos');
    if (res?.success && res.data) {
      setFilas(res.data.filas || []);
      setCorte(res.data.corte || '');
    } else {
      Alert.alert('Error', res?.message || 'No se pudo cargar préstamos vencidos');
    }
    setCargando(false);
  }, []);

  useFocusEffect(
    useCallback(() => {
      void cargar();
      return () => setSeleccionado(null);
    }, [cargar])
  );

  const aplicarCastigo = async ({ motivo }) => {
    if (!seleccionado) return;
    setProcesando(true);
    try {
      const res = await adminCastigarPerdida(seleccionado.prestamo_id, { motivo });
      if (res.success) {
        Alert.alert(
          'Castigo registrado',
          `${seleccionado.nombre_completo}\nMonto castigado: ${fmt(res.data?.monto_perdida ?? seleccionado.saldo_pendiente)}`
        );
        setSeleccionado(null);
        await cargar();
      } else {
        Alert.alert('Error', res.message || 'No se pudo registrar el castigo');
      }
    } catch (e) {
      Alert.alert('Error', e?.message || 'No se pudo registrar el castigo');
    } finally {
      setProcesando(false);
    }
  };

  const header = (
    <>
      <ScreenHeader
        titulo="Castigo a pérdida"
        subtitulo="Solo créditos vencidos — decisión admin"
        backTo={RUTAS.adminHome}
      />
      <Text style={styles.info}>
        Toque un cliente vencido para ver su situación y castigar a pérdida. El saldo sale de
        cartera activa y queda en reportes de pérdidas.
      </Text>
      {corte ? <Text style={styles.corte}>Corte vencidos: {corte}</Text> : null}
      {cargando && !filas.length ? (
        <ActivityIndicator size="large" color={COLORS.primary} style={{ marginVertical: 24 }} />
      ) : null}
      {!cargando && !filas.length ? (
        <Text style={styles.vacio}>No hay préstamos vencidos activos para castigar.</Text>
      ) : null}
    </>
  );

  return (
    <SafeAreaView style={styles.safe}>
      <FlatList
        data={filas}
        keyExtractor={(item) => item.prestamo_id}
        renderItem={({ item }) => (
          <VencidoCard item={item} disabled={procesando} onPress={setSeleccionado} />
        )}
        ListHeaderComponent={header}
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={cargando} onRefresh={cargar} />}
        initialNumToRender={12}
        maxToRenderPerBatch={8}
        windowSize={7}
        removeClippedSubviews
      />

      <ModalCastigoPerdida
        visible={!!seleccionado}
        item={seleccionado}
        onClose={() => !procesando && setSeleccionado(null)}
        onConfirmar={aplicarCastigo}
        procesando={procesando}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bgScreen },
  content: { padding: 20, paddingBottom: 40 },
  info: { fontSize: 13, color: COLORS.textMuted, marginBottom: 8, lineHeight: 20 },
  corte: { fontSize: 12, color: COLORS.textMuted, marginBottom: 16, fontWeight: '600' },
  card: {
    backgroundColor: COLORS.white,
    borderRadius: 14,
    padding: 16,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#fecaca',
  },
  nombre: { fontSize: 16, fontWeight: '800', color: COLORS.text },
  meta: { fontSize: 12, color: COLORS.textMuted, marginTop: 2 },
  line: { fontSize: 13, color: COLORS.text, marginTop: 6 },
  vencido: { fontSize: 12, fontWeight: '700', color: COLORS.danger, marginTop: 4 },
  vacio: { textAlign: 'center', color: COLORS.textMuted, marginTop: 24 },
});
