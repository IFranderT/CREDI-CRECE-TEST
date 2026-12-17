import React from 'react';
import { View, Text, Modal, TouchableOpacity, StyleSheet, ScrollView } from 'react-native';
import { COLORS, fmt } from '../constants/theme';

export default function ModalGarantias({ visible, onClose, garantias = [] }) {
  return (
    <Modal visible={visible} animationType="slide" transparent>
      <View style={styles.overlay}>
        <View style={styles.sheet}>
          <Text style={styles.titulo}>Expediente de garantias</Text>
          <Text style={styles.sub}>{garantias.length} articulo(s) registrados</Text>
          <ScrollView style={{ maxHeight: 320 }}>
            {garantias.length === 0 ? (
              <Text style={styles.empty}>Sin garantias vinculadas</Text>
            ) : (
              garantias.map((g) => (
                <View key={g.id} style={styles.item}>
                  <Text style={styles.itemTitulo}>{g.tipo_articulo}</Text>
                  <Text style={styles.itemMeta}>
                    {g.marca || 'Sin marca'}
                    {g.numero_serie ? ` · Serie ${g.numero_serie}` : ''}
                    {g.estado ? ` · ${g.estado}` : ''}
                  </Text>
                  <Text style={styles.valor}>{fmt(g.valor_estimado)}</Text>
                </View>
              ))
            )}
          </ScrollView>
          <TouchableOpacity style={styles.cerrar} onPress={onClose}>
            <Text style={styles.cerrarTxt}>Cerrar</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: COLORS.white, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 24, maxHeight: '70%' },
  titulo: { fontSize: 20, fontWeight: '800', color: COLORS.text },
  sub: { fontSize: 13, color: COLORS.textMuted, marginBottom: 16 },
  empty: { textAlign: 'center', color: COLORS.textMuted, padding: 24 },
  item: { backgroundColor: COLORS.bgScreen, padding: 14, borderRadius: 12, marginBottom: 8 },
  itemTitulo: { fontWeight: '700', fontSize: 15 },
  itemMeta: { fontSize: 12, color: COLORS.textMuted, marginTop: 4 },
  valor: { fontWeight: '800', color: COLORS.primary, marginTop: 6 },
  cerrar: { marginTop: 16, backgroundColor: COLORS.primary, padding: 14, borderRadius: 14, alignItems: 'center' },
  cerrarTxt: { color: COLORS.white, fontWeight: '700' },
});
