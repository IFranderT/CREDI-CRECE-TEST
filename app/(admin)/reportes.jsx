import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { RUTAS } from '../../src/utils/navigation';
import { useExportarReporte } from '../../src/hooks/useExportarReporte';
import ModalPeriodoReporte from '../../src/components/ModalPeriodoReporte';
import ModalReporteCliente from '../../src/components/ModalReporteCliente';
import VistaPreviaReporte from '../../src/components/VistaPreviaReporte';
import { ScreenHeader, FaIcon } from '../../src/components/ui';
import { COLORS } from '../../src/constants/theme';

export default function ReportesScreen() {
  const {
    exportando,
    cargando,
    exportandoArchivo,
    repModal,
    repModalCliente,
    preview,
    solicitarExportar,
    confirmarPeriodo,
    confirmarCliente,
    cancelarPeriodo,
    cerrarPreview,
    exportarExcel,
    exportarPdf,
    lista,
  } = useExportarReporte({ prefijoWhatsApp: 'Enviar' });

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.content}>
        <ScreenHeader
          titulo="Reportería contable"
          subtitulo="Consultar en pantalla · Excel/PDF en el teléfono"
          backTo={RUTAS.adminHome}
        />

        {(cargando || exportandoArchivo) && (
          <ActivityIndicator size="large" color={COLORS.primary} style={{ marginVertical: 20 }} />
        )}

        {lista.map((r) => (
          <TouchableOpacity
            key={r.key}
            style={styles.btn}
            onPress={() => solicitarExportar(r)}
            disabled={exportando}
          >
            <View style={[styles.iconWrap, { backgroundColor: r.iconBg || '#eff6ff' }]}>
              <FaIcon name={r.icon} size={20} color={r.iconColor || COLORS.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.btnTitulo}>{r.titulo}</Text>
              <Text style={styles.btnSub}>{r.desc}</Text>
            </View>
            {r.periodo === 'rango' ? (
              <FaIcon name="calendar-alt" size={14} color={COLORS.textMuted} />
            ) : null}
            {r.periodo === 'cliente' ? (
              <FaIcon name="user" size={14} color={COLORS.textMuted} />
            ) : null}
          </TouchableOpacity>
        ))}
      </ScrollView>

      <ModalPeriodoReporte
        visible={!!repModal}
        reporte={repModal}
        generando={cargando}
        onCancel={cancelarPeriodo}
        onConfirm={confirmarPeriodo}
      />

      <ModalReporteCliente
        visible={!!repModalCliente}
        reporte={repModalCliente}
        generando={cargando}
        onCancel={cancelarPeriodo}
        onConfirm={confirmarCliente}
      />

      <VistaPreviaReporte
        visible={!!preview || cargando}
        reporteMeta={preview?.reporteMeta}
        data={preview?.data}
        periodo={preview?.periodo}
        cliente={preview?.cliente}
        cargando={cargando && !preview}
        exportando={exportandoArchivo}
        onClose={cerrarPreview}
        onExcel={exportarExcel}
        onPdf={exportarPdf}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bgScreen },
  content: { padding: 20 },
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.white,
    padding: 18,
    borderRadius: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  iconWrap: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
  },
  btnTitulo: { fontSize: 16, fontWeight: '700', color: COLORS.text },
  btnSub: { fontSize: 12, color: COLORS.textMuted, marginTop: 2 },
});
