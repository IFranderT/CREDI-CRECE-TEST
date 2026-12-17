import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Alert, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { RUTAS } from '../../src/utils/navigation';
import {
  adminGetRutas,
  adminGetCobradores,
  adminAsignarCobrador,
  adminSyncRutas,
  adminOptimizarRuta,
} from '../../src/services/adminCloud';
import { ScreenHeader, PrimaryButton } from '../../src/components/ui';
import { COLORS } from '../../src/constants/theme';

export default function RutasScreen() {
  const [rutas, setRutas] = useState([]);
  const [cobradores, setCobradores] = useState([]);
  const [cargando, setCargando] = useState(false);

  const cargar = async () => {
    const [r, c] = await Promise.all([adminGetRutas(), adminGetCobradores()]);
    if (r.success) setRutas(r.data);
    else Alert.alert('Error', r.message || 'Sin conexión al servidor');
    if (c.success) setCobradores(c.data);
  };

  useEffect(() => { cargar(); }, []);

  const syncRutas = async () => {
    setCargando(true);
    const res = await adminSyncRutas();
    setCargando(false);
    if (res.success) {
      Alert.alert('Rutas sincronizadas', `${res.creadas || 0} ruta(s) actualizadas.`);
      cargar();
    } else Alert.alert('Error', res.message);
  };

  const optimizar = async (rutaId) => {
    const res = await adminOptimizarRuta(rutaId);
    if (res.success) Alert.alert('Ruta optimizada', `${res.data?.length || 0} paradas ordenadas.`);
    else Alert.alert('Error', res.message);
  };

  const asignar = (rutaId) => {
    if (!cobradores.length) return Alert.alert('Sin cobradores', 'Registre cobradores primero.');
    Alert.alert(
      'Asignar cobrador',
      'El cobrador descargará esta ruta al iniciar sesión.',
      cobradores.map((c) => ({
        text: c.nombre_completo,
        onPress: async () => {
          const res = await adminAsignarCobrador(rutaId, c.id);
          if (res.success) {
            cargar();
            Alert.alert('Asignado', `${c.nombre_completo} vinculado a la ruta.`);
          } else Alert.alert('Error', res.message);
        },
      }))
    );
  };

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.content}>
        <ScreenHeader titulo="Rutas diarias" subtitulo="Gestión de visitas por cobrador" backTo={RUTAS.adminHome} />

        <PrimaryButton title="Sincronizar rutas de cobradores" icon="route" onPress={syncRutas} disabled={cargando} color="#0891b2" />

        <Text style={styles.nota}>
          Al crear un cobrador se genera su ruta automáticamente. Al asignar clientes se optimiza el orden de visita.
        </Text>

        {rutas.map((r) => (
          <View key={r.id} style={styles.card}>
            <Text style={styles.nombre}>{r.nombre}</Text>
            <Text style={styles.meta}>{r.descripcion}</Text>
            <Text style={styles.meta}>{r.total_clientes} clientes en ruta</Text>
            <Text style={styles.cobrador}>Cobrador: {r.cobrador_nombre || 'Sin asignar'}</Text>
            <View style={styles.row}>
              <TouchableOpacity style={[styles.btn, { flex: 1 }]} onPress={() => asignar(r.id)}>
                <Text style={styles.btnTxt}>Asignar cobrador</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.btnSec, { flex: 1 }]} onPress={() => optimizar(r.id)}>
                <Text style={styles.btnSecTxt}>Optimizar</Text>
              </TouchableOpacity>
            </View>
          </View>
        ))}

        {rutas.length === 0 && (
          <Text style={styles.empty}>Cree un cobrador o pulse «Sincronizar rutas» para generar rutas automáticas.</Text>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bgScreen },
  content: { padding: 20, paddingBottom: 40 },
  nota: { fontSize: 12, color: COLORS.textMuted, marginVertical: 16, lineHeight: 18 },
  card: { backgroundColor: COLORS.white, padding: 18, borderRadius: 16, marginBottom: 12, borderWidth: 1, borderColor: COLORS.border },
  nombre: { fontSize: 17, fontWeight: '800' },
  meta: { fontSize: 13, color: COLORS.textMuted, marginTop: 4 },
  cobrador: { fontSize: 14, fontWeight: '600', color: COLORS.primary, marginTop: 10 },
  row: { flexDirection: 'row', gap: 10, marginTop: 12 },
  btn: { backgroundColor: COLORS.primary, padding: 12, borderRadius: 12, alignItems: 'center' },
  btnTxt: { color: COLORS.white, fontWeight: '700', fontSize: 13 },
  btnSec: { backgroundColor: '#eff6ff', padding: 12, borderRadius: 12, alignItems: 'center' },
  btnSecTxt: { color: COLORS.primary, fontWeight: '700', fontSize: 13 },
  empty: { textAlign: 'center', color: COLORS.textMuted, marginTop: 24, lineHeight: 20 },
});
