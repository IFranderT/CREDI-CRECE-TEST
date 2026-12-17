import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  Modal,
  TouchableOpacity,
  StyleSheet,
  TextInput,
  FlatList,
} from 'react-native';
import { FaIcon } from './ui';
import { COLORS } from '../constants/theme';

export default function ModalBuscarCliente({
  visible,
  onClose,
  clientes = [],
  elegibilidad = {},
  clienteId,
  onSelect,
}) {
  const [busqueda, setBusqueda] = useState('');

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    if (!q) return clientes;
    return clientes.filter(
      (c) =>
        String(c.nombre_completo || '').toLowerCase().includes(q) ||
        String(c.cedula || '').toLowerCase().includes(q)
    );
  }, [clientes, busqueda]);

  const seleccionar = (c) => {
    const eleg = elegibilidad[c.id];
    if (eleg && !eleg.puedeNuevoCredito) return;
    onSelect(c);
    setBusqueda('');
    onClose();
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={styles.sheet}>
          <View style={styles.head}>
            <Text style={styles.titulo}>Buscar cliente</Text>
            <TouchableOpacity onPress={onClose} hitSlop={12}>
              <FaIcon name="times" size={18} color={COLORS.textMuted} />
            </TouchableOpacity>
          </View>

          <View style={styles.searchWrap}>
            <FaIcon name="search" size={16} color={COLORS.textMuted} />
            <TextInput
              style={styles.search}
              placeholder="Nombre o cedula..."
              value={busqueda}
              onChangeText={setBusqueda}
              autoFocus
              clearButtonMode="while-editing"
            />
          </View>

          <FlatList
            data={filtrados}
            keyExtractor={(item) => item.id}
            keyboardShouldPersistTaps="handled"
            style={{ maxHeight: 420 }}
            ListEmptyComponent={
              <Text style={styles.empty}>No hay clientes con ese criterio</Text>
            }
            renderItem={({ item }) => {
              const eleg = elegibilidad[item.id];
              const bloqueado = eleg && !eleg.puedeNuevoCredito;
              const sel = clienteId === item.id;
              return (
                <TouchableOpacity
                  style={[styles.row, sel && styles.rowSel, bloqueado && styles.rowBloq]}
                  onPress={() => seleccionar(item)}
                  disabled={bloqueado}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.nombre, bloqueado && styles.txtBloq]}>{item.nombre_completo}</Text>
                    <Text style={styles.cedula}>{item.cedula}</Text>
                    {bloqueado && (
                      <Text style={styles.bloqHint}>{eleg.motivoBloqueoNuevo}</Text>
                    )}
                  </View>
                  {sel && <FaIcon name="check-circle" size={18} color="#0f766e" />}
                </TouchableOpacity>
              );
            }}
          />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: COLORS.white,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    padding: 20,
    paddingBottom: 28,
  },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
  titulo: { fontSize: 18, fontWeight: '800', color: COLORS.text },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: COLORS.bgScreen,
    borderRadius: 12,
    paddingHorizontal: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  search: { flex: 1, paddingVertical: 12, fontSize: 16, fontWeight: '600', color: COLORS.text },
  empty: { textAlign: 'center', color: COLORS.textMuted, padding: 24 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    borderRadius: 12,
    marginBottom: 6,
    backgroundColor: COLORS.bgScreen,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  rowSel: { borderColor: '#0f766e', backgroundColor: '#ecfdf5' },
  rowBloq: { opacity: 0.55 },
  nombre: { fontSize: 15, fontWeight: '700', color: COLORS.text },
  cedula: { fontSize: 12, color: COLORS.textMuted, marginTop: 2 },
  bloqHint: { fontSize: 11, color: COLORS.danger, marginTop: 4 },
  txtBloq: { color: COLORS.textMuted },
});
