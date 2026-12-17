import React, { useCallback, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  TextInput,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect } from 'expo-router';
import { RUTAS } from '../../src/utils/navigation';
import { ScreenHeader, FaIcon } from '../../src/components/ui';
import { COLORS, SHADOW, fmt } from '../../src/constants/theme';
import {
  adminValidarCargaMasiva,
  adminImportarCargaMasiva,
  adminValidarCargaMasivaGarantias,
  adminImportarCargaMasivaGarantias,
  adminGetCobradores,
} from '../../src/services/adminCloud';
import {
  descargarPlantillaCargaMasiva,
  filasDesdeCsv,
  parsearArchivoCarga,
  prepararFilasCarga,
} from '../../src/utils/plantillaCargaMasiva';
import {
  descargarPlantillaGarantias,
  prepararFilasGarantias,
  parsearArchivoGarantias,
} from '../../src/utils/plantillaCargaMasivaGarantias';

export default function CargaMasivaScreen() {
  const [modo, setModo] = useState('cartera');
  const [csvTexto, setCsvTexto] = useState('');
  const [filas, setFilas] = useState([]);
  const [preview, setPreview] = useState(null);
  const [cobradores, setCobradores] = useState([]);
  const [cargando, setCargando] = useState(false);
  const [importando, setImportando] = useState(false);
  const esGarantias = modo === 'garantias';

  const cargarCobradores = useCallback(async () => {
    const res = await adminGetCobradores();
    if (res.success) setCobradores(res.data || []);
  }, []);

  useFocusEffect(useCallback(() => { cargarCobradores(); }, [cargarCobradores]));

  const preparar = (nuevas) => (esGarantias ? prepararFilasGarantias(nuevas) : prepararFilasCarga(nuevas));

  const establecerFilas = (nuevas) => {
    setFilas(preparar(nuevas));
    setPreview(null);
  };

  const cambiarModo = (nuevo) => {
    setModo(nuevo);
    setFilas([]);
    setPreview(null);
    setCsvTexto('');
  };

  const leerCsvPegado = () => {
    const parsed = filasDesdeCsv(csvTexto);
    if (!parsed.length) {
      Alert.alert('Sin datos', 'Pegue CSV con encabezado y al menos una fila de datos.');
      return;
    }
    establecerFilas(parsed);
    Alert.alert('Listo', `${parsed.length} filas cargadas desde texto.`);
  };

  const elegirArchivo = async () => {
    try {
      const DocumentPicker = await import('expo-document-picker');
      const pick = await DocumentPicker.getDocumentAsync({
        type: [
          'text/csv',
          'application/vnd.ms-excel',
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        ],
        copyToCacheDirectory: true,
      });
      if (pick.canceled || !pick.assets?.[0]?.uri) return;
      setCargando(true);
      const parsed = esGarantias
        ? await parsearArchivoGarantias(pick.assets[0].uri)
        : await parsearArchivoCarga(pick.assets[0].uri);
      setCargando(false);
      if (!parsed.length) {
        Alert.alert('Archivo vacio', 'La primera hoja no tiene filas de datos.');
        return;
      }
      establecerFilas(parsed);
      Alert.alert('Archivo leido', `${parsed.length} filas listas para validar.`);
    } catch (e) {
      setCargando(false);
      const msg = e.message || 'No se pudo leer el archivo';
      if (/document-picker|Cannot find module/i.test(msg)) {
        Alert.alert(
          'Archivo no disponible',
          'Exporte Excel como CSV y peguelo abajo, o ejecute: npx expo install expo-document-picker'
        );
      } else {
        Alert.alert('Error', msg);
      }
    }
  };

  const validar = async () => {
    if (!filas.length) {
      Alert.alert('Sin filas', 'Cargue un Excel/CSV o pegue datos primero.');
      return;
    }
    setCargando(true);
    const payload = preparar(filas);
    const res = esGarantias
      ? await adminValidarCargaMasivaGarantias(payload)
      : await adminValidarCargaMasiva(payload);
    setCargando(false);
    if (res.offline) {
      Alert.alert('Sin conexion', res.message);
      return;
    }
    if (!res.success) {
      Alert.alert('Error del servidor', res.message || 'Validacion fallida');
      return;
    }
    setPreview(res.data);
    const { validas, errores: nErrores, detalle_errores: detalle } = res.data;
    if (nErrores > 0 && detalle?.length) {
      const txtErr = detalle
        .slice(0, 6)
        .map((e) => `Fila ${e.fila}: ${(e.errores || [e.error]).join(', ')}`)
        .join('\n');
      Alert.alert(
        'Validacion',
        `${validas} filas OK · ${nErrores} con error\n\n${txtErr}`,
        [{ text: 'OK' }]
      );
    } else {
      Alert.alert('Validacion', `${validas} filas OK · ${nErrores} con error`);
    }
  };

  const importar = () => {
    if (!filas.length) {
      Alert.alert('Sin filas', 'Valide o cargue datos antes de importar.');
      return;
    }
    const msg = esGarantias
      ? `Se vincularán garantías a préstamos activos por cédula (${filas.length} filas). ¿Continuar?`
      : `Se crearan clientes y prestamos activos (${filas.length} filas). Esta accion no se puede deshacer facilmente. ¿Continuar?`;
    Alert.alert('Importar a TiDB', msg, [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Importar',
          style: 'destructive',
          onPress: async () => {
            setImportando(true);
            const res = esGarantias
              ? await adminImportarCargaMasivaGarantias(preparar(filas))
              : await adminImportarCargaMasiva(preparar(filas), { optimizar_rutas: false });
            setImportando(false);
            if (res.offline) {
              Alert.alert('Sin conexion', res.message);
              return;
            }
            if (!res.success) {
              Alert.alert('Error', res.message);
              return;
            }
            const d = res.data;
            Alert.alert(
              'Importacion terminada',
              `Exitos: ${d.importados}\nFallos: ${d.fallidos}`,
              [{ text: 'OK', onPress: () => router.replace('/(admin)/dashboard') }]
            );
          },
        },
      ]
    );
  };

  const descargarPlantilla = async () => {
    setCargando(true);
    try {
      if (esGarantias) {
        await descargarPlantillaGarantias();
        Alert.alert(
          'Plantilla lista',
          'Hoja «Garantias»: 2 filas de EJEMPLO (cédula EJEMPLO…). Copie el formato, reemplace con datos reales y borre los ejemplos antes de importar.'
        );
      } else {
        await descargarPlantillaCargaMasiva(cobradores);
        Alert.alert(
          'Plantilla lista',
          'Hoja «Cartera»: 2 filas de ejemplo (cobrador EJEMPLO@borrar.com). Copie el formato, use emails reales de la hoja Cobradores y borre los ejemplos antes de importar.'
        );
      }
    } catch (e) {
      Alert.alert('Error', e.message);
    }
    setCargando(false);
  };

  return (
    <SafeAreaView style={styles.safe}>
      <ScreenHeader
        titulo="Carga masiva"
        subtitulo={esGarantias ? 'Garantías de cartera' : 'Cartera inicial (~200 créditos)'}
        backTo={RUTAS.adminHome}
      />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.tabs}>
          <TouchableOpacity
            style={[styles.tab, modo === 'cartera' && styles.tabActivo]}
            onPress={() => cambiarModo('cartera')}
          >
            <Text style={[styles.tabTxt, modo === 'cartera' && styles.tabTxtActivo]}>Préstamos</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.tab, modo === 'garantias' && styles.tabActivo]}
            onPress={() => cambiarModo('garantias')}
          >
            <Text style={[styles.tabTxt, modo === 'garantias' && styles.tabTxtActivo]}>Garantías</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.card}>
          <Text style={styles.titulo}>Plantilla Excel</Text>
          <Text style={styles.p}>
            {esGarantias
              ? 'Paso 2: tras importar préstamos, cargue garantías por cédula (cliente con crédito activo).'
              : 'Paso 1: descargue la plantilla «Cartera». Indique saldo_pendiente; el sistema registra el historial de pagos correspondiente.'}
          </Text>
          <TouchableOpacity style={styles.btnSec} onPress={descargarPlantilla} disabled={cargando}>
            <FaIcon name="file-excel" color="#059669" size={18} />
            <Text style={styles.btnSecTxt}>Descargar plantilla</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.btnSec} onPress={elegirArchivo} disabled={cargando || importando}>
            <FaIcon name="folder-open" color={COLORS.primary} size={18} />
            <Text style={styles.btnSecTxt}>Subir plantilla .xlsx / .csv</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.card}>
          <Text style={styles.titulo}>Opcional: pegar CSV</Text>
          <TextInput
            style={styles.area}
            multiline
            placeholder={
              esGarantias
                ? 'cedula,tipo_articulo,marca,numero_serie,valor_estimado'
                : 'cedula,documento_tipo,primer_nombre,...'
            }
            placeholderTextColor={COLORS.textMuted}
            value={csvTexto}
            onChangeText={setCsvTexto}
          />
          <TouchableOpacity style={styles.btnSec} onPress={leerCsvPegado}>
            <Text style={styles.btnSecTxt}>Usar texto pegado</Text>
          </TouchableOpacity>
        </View>

        {filas.length > 0 && (
          <View style={styles.badge}>
            <Text style={styles.badgeTxt}>{filas.length} filas en memoria</Text>
          </View>
        )}

        <View style={styles.row}>
          <TouchableOpacity
            style={[styles.btnPri, { flex: 1 }]}
            onPress={validar}
            disabled={cargando || importando || !filas.length}
          >
            {cargando ? <ActivityIndicator color="#fff" /> : <Text style={styles.btnPriTxt}>Validar</Text>}
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.btnImp, { flex: 1 }]}
            onPress={importar}
            disabled={importando || !filas.length || !preview?.validas}
          >
            {importando ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={styles.btnPriTxt}>Importar ({preview?.validas ?? '?'})</Text>
            )}
          </TouchableOpacity>
        </View>

        {preview && (
          <View style={styles.card}>
            <Text style={styles.titulo}>Vista previa</Text>
            <Text style={styles.resumen}>
              Validas: {preview.validas} · Errores: {preview.errores} · Total: {preview.total_recibidas}
            </Text>
            {(preview.preview || []).slice(0, 8).map((r) => (
              <View key={`${r.fila}-${r.cedula}`} style={styles.filaPrev}>
                <Text style={styles.filaTit}>{r.nombre_completo || r.tipo_articulo || r.cedula}</Text>
                <Text style={styles.filaSub}>
                  {esGarantias
                    ? `${r.cedula} · ${r.tipo_articulo} · ${fmt(r.valor_estimado)}`
                    : `${r.codigo_cliente || '—'} · ${r.cedula || 'sin doc'} · ${r.documento_tipo || 'nacional'} · ${r.cobrador} · ${fmt(r.monto_desembolsado)} · saldo ${fmt(r.saldo_pendiente)}`}
                </Text>
              </View>
            ))}
            {(preview.detalle_errores || []).slice(0, 5).map((e) => (
              <Text key={`err-${e.fila}`} style={styles.err}>
                Fila {e.fila}: {(e.errores || [e.error]).join(', ')}
              </Text>
            ))}
          </View>
        )}

        <View style={styles.card}>
          <Text style={styles.titulo}>{esGarantias ? 'Campos garantías' : 'Campos clave (cartera)'}</Text>
          {esGarantias ? (
            <>
              <Text style={styles.li}>• cedula: del cliente (debe existir con préstamo activo).</Text>
              <Text style={styles.li}>• tipo_articulo: obligatorio (ej. Televisor, Motocicleta).</Text>
              <Text style={styles.li}>• valor_estimado: monto en córdobas.</Text>
              <Text style={styles.li}>• Puede agregar garantías una a una desde el expediente del cliente.</Text>
            </>
          ) : (
            <>
              <Text style={styles.li}>
                • codigo_cliente: No del Excel (5 o CC-5). Luego sigue incremental.
              </Text>
              <Text style={styles.li}>
                • saldo_pendiente: lo que debe hoy. El pagado histórico se calcula como total − saldo.
              </Text>
              <Text style={styles.li}>
                • monto_pagado_historico / semanas_pagadas: opcionales; si no cuadran se recalculan/ignoran.
              </Text>
              <Text style={styles.li}>
                • Después: cobros, abonos, varias cuotas y liquidaciones en la app como de costumbre.
              </Text>
              <Text style={styles.li}>• documento_tipo: nacional o extranjero. Cédula opcional.</Text>
              <Text style={styles.li}>
                • plazo_semanas + semanas_prorroga: la app envía ambas; el servidor aplica prórrogas sin interés.
              </Text>
              <Text style={styles.li}>
                • saldo_pendiente manda; pagado = total producto − saldo (se recalcula al leer el Excel).
              </Text>
              <Text style={styles.li}>
                • Si el saldo es mayor al producto (ej. arrastre), el total se amplía y pagado queda 0.
              </Text>
              <Text style={styles.li}>
                • nombres en 4 columnas; cobrador1 / cobrador2; sin calendario de cuotas.
              </Text>
              <Text style={styles.li}>• Tras importar → Garantías → Rutas (optimizar).</Text>
            </>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bgScreen },
  content: { padding: 20, paddingBottom: 40, gap: 14 },
  card: { backgroundColor: COLORS.white, borderRadius: 16, padding: 16, gap: 10, ...SHADOW },
  titulo: { fontSize: 16, fontWeight: '800', color: COLORS.text },
  p: { fontSize: 13, color: COLORS.textMuted, lineHeight: 20 },
  li: { fontSize: 13, color: COLORS.textMuted, lineHeight: 20 },
  btnSec: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#f1f5f9',
  },
  btnSecTxt: { fontWeight: '700', color: COLORS.primary },
  area: {
    minHeight: 100,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 12,
    padding: 12,
    fontSize: 12,
    fontFamily: 'monospace',
    textAlignVertical: 'top',
    color: COLORS.text,
    backgroundColor: COLORS.white,
  },
  row: { flexDirection: 'row', gap: 10 },
  btnPri: {
    backgroundColor: COLORS.primary,
    padding: 14,
    borderRadius: 14,
    alignItems: 'center',
  },
  btnImp: {
    backgroundColor: '#059669',
    padding: 14,
    borderRadius: 14,
    alignItems: 'center',
  },
  btnPriTxt: { color: '#fff', fontWeight: '800' },
  badge: { alignSelf: 'flex-start', backgroundColor: '#dbeafe', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 20 },
  badgeTxt: { color: COLORS.primary, fontWeight: '700', fontSize: 12 },
  resumen: { fontWeight: '600', color: COLORS.textMuted },
  filaPrev: { borderTopWidth: 1, borderTopColor: '#f1f5f9', paddingTop: 8 },
  filaTit: { fontWeight: '700', fontSize: 14 },
  filaSub: { fontSize: 12, color: COLORS.textMuted },
  err: { color: COLORS.danger, fontSize: 12, marginTop: 4 },
  tabs: { flexDirection: 'row', gap: 8, marginBottom: 4 },
  tab: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: COLORS.white,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  tabActivo: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  tabTxt: { fontWeight: '700', color: COLORS.textMuted },
  tabTxtActivo: { color: '#fff' },
});
