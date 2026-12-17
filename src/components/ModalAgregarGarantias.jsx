import React, { useState } from 'react';
import { Modal, View, Text, StyleSheet, TouchableOpacity, ScrollView, Alert, ActivityIndicator } from 'react-native';
import SeccionFiadorGarantias, { articuloGarantiaVacio } from './SeccionFiadorGarantias';
import { PrimaryButton } from './ui';
import { COLORS } from '../constants/theme';
import { aplicarGarantiasPrestamo } from '../database/queries';
import { adminAgregarGarantiasPrestamo } from '../services/adminCloud';
import { sincronizarCobrador } from '../services/cobradorEngine';

export default function ModalAgregarGarantias({
  visible,
  onClose,
  prestamoId,
  clienteId,
  esAdminCampo = false,
  cobradorId,
  onGuardado,
}) {
  const [modoGarantias, setModoGarantias] = useState('nuevas');
  const [garantiasSel, setGarantiasSel] = useState([]);
  const [articulos, setArticulos] = useState([articuloGarantiaVacio()]);
  const [guardando, setGuardando] = useState(false);

  const cerrar = () => {
    if (guardando) return;
    onClose?.();
  };

  const guardar = async () => {
    if (!prestamoId || !clienteId) return;
    if (modoGarantias === 'omitir') {
      Alert.alert('Sin cambios', 'Seleccione garantías nuevas o reutilizadas.');
      return;
    }
    const garantiasNuevas =
      modoGarantias === 'nuevas'
        ? articulos.filter((a) => a.tipo_articulo?.trim() && Number(a.valor_estimado) > 0)
        : [];
    const garantiasReutilizarIds = modoGarantias === 'reutilizar' ? garantiasSel : [];

    if (!garantiasNuevas.length && !garantiasReutilizarIds.length) {
      Alert.alert('Datos incompletos', 'Registre al menos una garantía válida.');
      return;
    }

    setGuardando(true);
    try {
      if (esAdminCampo) {
        const res = await adminAgregarGarantiasPrestamo(prestamoId, {
          garantias_nuevas: garantiasNuevas.map((a) => ({
            tipo_articulo: a.tipo_articulo.trim(),
            marca: a.marca?.trim() || null,
            numero_serie: a.numero_serie?.trim() || null,
            valor_estimado: Number(a.valor_estimado),
          })),
          garantias_reutilizar_ids: garantiasReutilizarIds,
        });
        if (!res.success) throw new Error(res.message || 'No se pudieron guardar las garantías');
      } else {
        await aplicarGarantiasPrestamo(prestamoId, clienteId, {
          garantiasReutilizarIds,
          garantiasNuevas: garantiasNuevas.map((a) => ({
            tipo_articulo: a.tipo_articulo.trim(),
            marca: a.marca?.trim() || null,
            numero_serie: a.numero_serie?.trim() || null,
            valor_estimado: Number(a.valor_estimado),
          })),
        });
        if (cobradorId) {
          void sincronizarCobrador(cobradorId, { redescargarRuta: false });
        }
      }
      Alert.alert('Listo', 'Garantías agregadas al crédito activo.');
      onGuardado?.();
      onClose?.();
    } catch (e) {
      Alert.alert('Error', e.message || 'No se pudieron guardar las garantías');
    } finally {
      setGuardando(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={cerrar}>
      <View style={styles.overlay}>
        <View style={styles.box}>
          <Text style={styles.titulo}>Agregar garantías</Text>
          <Text style={styles.sub}>Crédito activo — puede registrar después de la carga masiva.</Text>
          <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <SeccionFiadorGarantias
              soloGarantias
              clienteId={clienteId}
              prestamoAnteriorId={prestamoId}
              fiador={{ incluir: false }}
              onFiadorChange={() => {}}
              modoGarantias={modoGarantias}
              onModoGarantiasChange={setModoGarantias}
              garantiasSeleccionadas={garantiasSel}
              onGarantiasSeleccionadasChange={setGarantiasSel}
              articulosNuevos={articulos}
              onArticulosNuevosChange={setArticulos}
            />
            {guardando ? <ActivityIndicator color={COLORS.primary} style={{ marginVertical: 12 }} /> : null}
            <PrimaryButton title="Guardar garantías" icon="save" onPress={guardar} disabled={guardando} />
            <TouchableOpacity style={styles.cancelBtn} onPress={cerrar} disabled={guardando}>
              <Text style={styles.cancelTxt}>Cancelar</Text>
            </TouchableOpacity>
          </ScrollView>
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
    maxHeight: '92%',
  },
  titulo: { fontSize: 18, fontWeight: '800', color: COLORS.primary },
  sub: { fontSize: 12, color: COLORS.textMuted, marginBottom: 12 },
  cancelBtn: { alignItems: 'center', padding: 14 },
  cancelTxt: { color: COLORS.textMuted, fontWeight: '600' },
});
