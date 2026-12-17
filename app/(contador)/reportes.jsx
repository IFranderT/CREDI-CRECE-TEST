import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useExportarReporte } from '../../src/hooks/useExportarReporte';
import ModalPeriodoReporte from '../../src/components/ModalPeriodoReporte';
import ModalReporteCliente from '../../src/components/ModalReporteCliente';
import VistaPreviaReporte from '../../src/components/VistaPreviaReporte';
import { useAuthStore } from '../../src/store/useAuthStore';
import { useTabScreenInsets } from '../../src/hooks/useTabScreenInsets';
import { ScreenHeader, FaIcon } from '../../src/components/ui';
import { BrandMark } from '../../src/components/BrandLogo';
import { COLORS } from '../../src/constants/theme';

export default function ContadorReportesScreen() {
  const { usuario } = useAuthStore();
  const { scrollPaddingBottom } = useTabScreenInsets(24);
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
  } = useExportarReporte({ prefijoWhatsApp: 'Reporte' });

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: scrollPaddingBottom }]}>
        <ScreenHeader titulo="Reportes financieros" subtitulo={usuario?.nombre} />
        <BrandMark size="sm" showSlogan style={{ marginBottom: 12 }} />
        <Text style={styles.info}>
          Elija el reporte, consulte los datos en pantalla y, si quiere, exporte Excel o PDF desde el
          teléfono.
        </Text>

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
  content: { padding: 20, paddingBottom: 40 },
  info: { fontSize: 13, color: COLORS.textMuted, marginBottom: 16 },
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
