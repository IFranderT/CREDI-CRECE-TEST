import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Alert, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { RUTAS } from '../../src/utils/navigation';
import { adminGetPrestamos, adminUpdatePrestamoFrecuencia } from '../../src/services/adminCloud';
import { parseDiasCobro, etiquetaFrecuencia, resolverFrecuenciaCobro } from '../../src/utils/frecuenciaCobro';
import { codigoCliente, formatearBusquedaClienteInput, coincideBusquedaCliente } from '../../src/utils/cliente';
import ModalEditarFrecuenciaCobro from '../../src/components/ModalEditarFrecuenciaCobro';
import { ScreenHeader, FaIcon } from '../../src/components/ui';
import { COLORS, fmt } from '../../src/constants/theme';

export default function PrestamosAdminScreen() {
  const [prestamos, setPrestamos] = useState([]);
  const [seleccionado, setSeleccionado] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const [busqueda, setBusqueda] = useState('');

  const prestamosVisibles = useMemo(() => {
    if (!busqueda.trim()) return prestamos;
    return prestamos.filter((p) =>
      coincideBusquedaCliente(
        {
          nombre_completo: p.nombre_completo,
          cliente_id: p.cliente_id,
          codigo_cliente: p.cliente_id,
          cedula: p.cedula,
        },
        busqueda
      )
    );
  }, [prestamos, busqueda]);
  const cargar = () => {
    adminGetPrestamos().then((r) => {
      if (r.success) setPrestamos(r.data || []);
    });
  };

  useEffect(() => {
    cargar();
  }, []);

  const guardarFrecuencia = async (payload) => {
    if (!seleccionado) return;
    const dias = Array.isArray(payload) ? payload : payload?.dias_de_cobro;
    if (!dias?.length) return Alert.alert('Error', 'Marque al menos un día');
    setGuardando(true);
    try {
      const res = await adminUpdatePrestamoFrecuencia(seleccionado.id, payload);
      if (res.success) {
        Alert.alert(
          'Actualizado',
          `Frecuencia: ${etiquetaFrecuencia({
            tipo_frecuencia: payload?.tipo_frecuencia || res.data?.periodicidad,
            dias_de_cobro: dias,
          })}`
        );
        setSeleccionado(null);
        cargar();
      } else {
        Alert.alert('Error', res.message);
      }
    } finally {
      setGuardando(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.content}>
        <ScreenHeader titulo="Prestamos activos" subtitulo="Editar frecuencia de cobro" backTo={RUTAS.adminHome} />

        <Text style={styles.info}>
          Toque un préstamo para cambiar los días de cobro (solo administrador).
        </Text>

        {prestamos.length > 0 ? (
          <View style={styles.busquedaWrap}>
            <FaIcon name="search" size={14} color={COLORS.textMuted} />
            <TextInput
              style={styles.busquedaInput}
              placeholder="Buscar por nombre o codigo de cliente..."
              placeholderTextColor={COLORS.textLight}
              value={busqueda}
              onChangeText={(t) => setBusqueda(formatearBusquedaClienteInput(t))}
              clearButtonMode="while-editing"
            />
            {busqueda ? (
              <TouchableOpacity onPress={() => setBusqueda('')}>
                <FaIcon name="times-circle" size={16} color={COLORS.textMuted} />
              </TouchableOpacity>
            ) : null}
          </View>
        ) : null}

        {prestamos.length > 0 ? (
          <Text style={styles.contador}>
            {prestamosVisibles.length}
            {prestamosVisibles.length !== prestamos.length ? ` / ${prestamos.length}` : ''} préstamo
            {prestamosVisibles.length === 1 ? '' : 's'}
          </Text>
        ) : null}

        {prestamos.length > 0 && prestamosVisibles.length === 0 ? (
          <Text style={styles.sinResultados}>Ningun préstamo coincide con la busqueda.</Text>
        ) : null}

        {prestamosVisibles.map((p) => {
          const codigo = codigoCliente({ cliente_id: p.cliente_id, id: p.cliente_id });
          return (
          <TouchableOpacity key={p.id} style={styles.card} onPress={() => setSeleccionado(p)}>
            <View style={styles.cardHead}>
              {codigo ? (
                <View style={styles.idBadge}>
                  <Text style={styles.idTxt}>{codigo}</Text>
                </View>
              ) : null}
              <Text style={styles.nombre} numberOfLines={2}>
                {p.nombre_completo}
              </Text>
            </View>
            <Text style={styles.meta}>{p.cedula}</Text>            <Text style={styles.line}>Saldo: {fmt(p.saldo_pendiente)}</Text>
            <Text style={styles.freq}>
              {etiquetaFrecuencia({
                periodicidad: p.periodicidad,
                dias_de_cobro: p.dias_de_cobro,
              })}
            </Text>
            <Text style={styles.editHint}>Toque para editar días de cobro</Text>
          </TouchableOpacity>
          );
        })}
      </ScrollView>

      <ModalEditarFrecuenciaCobro
        visible={!!seleccionado}
        prestamo={seleccionado}
        onClose={() => !guardando && setSeleccionado(null)}
        onGuardar={guardarFrecuencia}
        guardando={guardando}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bgScreen },
  content: { padding: 20, paddingBottom: 40 },
  info: { fontSize: 13, color: COLORS.textMuted, marginBottom: 16, lineHeight: 20 },
  busquedaWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.white,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 12,
  },
  busquedaInput: { flex: 1, fontSize: 14, color: COLORS.text, paddingVertical: 2 },
  contador: { fontSize: 12, fontWeight: '700', color: COLORS.textMuted, marginBottom: 12 },
  sinResultados: { fontSize: 13, color: COLORS.textMuted, textAlign: 'center', marginBottom: 12 },
  card: {
    backgroundColor: COLORS.white,
    borderRadius: 14,
    padding: 16,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 4 },
  idBadge: { backgroundColor: '#eff6ff', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 },
  idTxt: { fontWeight: '800', color: COLORS.primary, fontSize: 12 },
  nombre: { fontSize: 16, fontWeight: '800', color: COLORS.text, flex: 1 },
  meta: { fontSize: 12, color: COLORS.textMuted, marginTop: 2 },
  line: { fontSize: 13, color: COLORS.text, marginTop: 6 },
  freq: { fontSize: 13, fontWeight: '700', color: '#0f766e', marginTop: 6 },
  editHint: { fontSize: 11, color: COLORS.primary, marginTop: 8, fontWeight: '600' },
});
