import React from 'react';
import { Modal, ScrollView, View, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import BotonDocumentoCredito from './BotonDocumentoCredito';
import { ScreenHeader, PrimaryButton } from './ui';
import { COLORS } from '../constants/theme';

/**
 * Modal con ticket, recibo físico posterior y compartir (WA, imagen, PDF, imprimir).
 */
export default function ModalDocumentoCredito({
  visible,
  onClose,
  titulo = 'Documento del crédito',
  subtitulo,
  documento,
  prestamoId,
  telefono,
  numeroReciboFisico = '',
  modoNube = false,
  cobradorId = null,
}) {
  if (!visible || !documento || !prestamoId) return null;

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={styles.safe}>
        <ScreenHeader titulo={titulo} subtitulo={subtitulo} onBack={onClose} />
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <BotonDocumentoCredito
            documento={documento}
            prestamoId={prestamoId}
            telefono={telefono}
            numeroReciboFisico={numeroReciboFisico}
            modoNube={modoNube}
            desembolsadoPorAdmin={modoNube}
            cobradorId={cobradorId}
            compact
          />
          <View style={styles.cerrar}>
            <PrimaryButton title="Cerrar" onPress={onClose} />
          </View>
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bgScreen },
  scroll: { padding: 16, paddingBottom: 40 },
  cerrar: { marginTop: 8 },
});
