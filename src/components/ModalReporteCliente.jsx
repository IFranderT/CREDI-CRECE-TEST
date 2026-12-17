import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Modal,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ScrollView,
  ActivityIndicator,
} from 'react-native';
import { FaIcon, PrimaryButton } from './ui';
import { COLORS } from '../constants/theme';
import { adminGetClientes } from '../services/adminCloud';

export default function ModalReporteCliente({
  visible,
  reporte,
  onCancel,
  onConfirm,
  generando = false,
}) {
  const [clientes, setClientes] = useState([]);
  const [cargando, setCargando] = useState(false);
  const [busqueda, setBusqueda] = useState('');
  const [seleccionado, setSeleccionado] = useState(null);

  const cargar = useCallback(async () => {
    setCargando(true);
    try {
      const res = await adminGetClientes();
      if (res.success) setClientes(res.data || []);
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    if (!visible) return;
    setBusqueda('');
    setSeleccionado(null);
    void cargar();
  }, [visible, cargar]);

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    if (!q) return clientes;
    return clientes.filter(
      (c) =>
        String(c.nombre_completo || '').toLowerCase().includes(q) ||
        String(c.cedula || '').toLowerCase().includes(q) ||
        String(c.telefono || '').includes(q)
    );
  }, [clientes, busqueda]);

  const confirmar = () => {
    if (!seleccionado) return;
    onConfirm?.(seleccionado);
  };

  if (!reporte) return null;

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onCancel}>
      <View style={styles.overlay}>
        <View style={styles.box}>
          <Text style={styles.titulo}>Elegir cliente</Text>
          <Text style={styles.sub}>{reporte.titulo}</Text>

          <TextInput
            style={styles.input}
            placeholder="Buscar por nombre, cedula o telefono"
            value={busqueda}
            onChangeText={setBusqueda}
            autoCapitalize="none"
          />

          {cargando ? (
            <ActivityIndicator color={COLORS.primary} style={{ marginVertical: 24 }} />
          ) : (
            <ScrollView style={styles.lista} keyboardShouldPersistTaps="handled">
              {filtrados.map((c) => {
                const activo = seleccionado?.id === c.id;
                return (
                  <TouchableOpacity
                    key={c.id}
                    style={[styles.item, activo && styles.itemActivo]}
                    onPress={() => setSeleccionado(c)}
                  >
                    <Text style={[styles.nombre, activo && styles.nombreActivo]}>{c.nombre_completo}</Text>
                    <Text style={[styles.meta, activo && styles.metaActivo]}>{c.cedula}</Text>
                    {c.cobrador_nombre ? (
                      <Text style={[styles.meta, activo && styles.metaActivo]}>Cobrador: {c.cobrador_nombre}</Text>
                    ) : null}
                  </TouchableOpacity>
                );
              })}
              {!filtrados.length ? (
                <Text style={styles.vacio}>No se encontraron clientes.</Text>
              ) : null}
            </ScrollView>
          )}

          <PrimaryButton
            title="Ver reporte"
            icon="eye"
            onPress={() => seleccionado && onConfirm?.(seleccionado)}
            disabled={generando || !seleccionado}
          />
          <TouchableOpacity style={styles.cancelBtn} onPress={onCancel} disabled={generando}>
            <Text style={styles.cancelTxt}>Cancelar</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  box: {
    backgroundColor: COLORS.white,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    maxHeight: '88%',
  },
  titulo: { fontSize: 18, fontWeight: '800', color: COLORS.primary },
  sub: { fontSize: 13, color: COLORS.textMuted, marginTop: 4, marginBottom: 12 },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    marginBottom: 12,
    backgroundColor: COLORS.white,
  },
  lista: { maxHeight: 320, marginBottom: 14 },
  item: {
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 8,
    backgroundColor: COLORS.bgScreen,
  },
  itemActivo: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  nombre: { fontWeight: '800', color: COLORS.text },
  nombreActivo: { color: '#fff' },
  meta: { fontSize: 12, color: COLORS.textMuted, marginTop: 4 },
  metaActivo: { color: 'rgba(255,255,255,0.9)' },
  vacio: { textAlign: 'center', color: COLORS.textMuted, padding: 24 },
  cancelBtn: { alignItems: 'center', padding: 14, marginTop: 4 },
  cancelTxt: { color: COLORS.textMuted, fontWeight: '600' },
});
