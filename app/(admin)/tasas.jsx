import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TextInput, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { RUTAS } from '../../src/utils/navigation';
import { adminGetParametrosFinancieros, adminSetParametrosFinancieros } from '../../src/services/adminCloud';
import { resumenTasaMensual } from '../../src/utils/finanzas';
import { ScreenHeader, PrimaryButton } from '../../src/components/ui';
import { COLORS } from '../../src/constants/theme';

export default function TasasScreen() {
  const [tasaAuto, setTasaAuto] = useState('10');
  const [sugerencias, setSugerencias] = useState('8,10,12,15');
  const [cargando, setCargando] = useState(true);

  useEffect(() => {
    adminGetParametrosFinancieros().then((r) => {
      if (r.success && r.data) {
        setTasaAuto(String(r.data.tasa_mensual_pct ?? 10));
        const sug = r.data.tasas_mensuales_sugeridas;
        setSugerencias(Array.isArray(sug) ? sug.join(',') : '8,10,12,15');
      }
      setCargando(false);
    });
  }, []);

  const ejemplo = resumenTasaMensual(6, tasaAuto);

  const guardar = async () => {
    const sugs = sugerencias
      .split(',')
      .map((s) => parseFloat(s.trim()))
      .filter((n) => !Number.isNaN(n) && n > 0);
    if (!sugs.length) return Alert.alert('Error', 'Ingrese al menos una tasa sugerida por mes.');
    const res = await adminSetParametrosFinancieros({
      tasa_mensual_pct: parseFloat(tasaAuto),
      tasas_mensuales_sugeridas: sugs,
    });
    if (res.success) {
      Alert.alert(
        'Guardado',
        `Tasa Auto: ${tasaAuto}%/mes. Los cobradores la reciben al sincronizar la ruta.`
      );
    } else Alert.alert('Error', res.message || 'No se pudo guardar');
  };

  if (cargando) return null;

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <ScreenHeader
          titulo="Tasas de interes"
          subtitulo="Credi Crece · configuracion Auto"
          backTo={RUTAS.adminHome}
        />

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Tasa Auto (mensual)</Text>
          <Text style={styles.info}>
            Por defecto usa esta tasa por cada mes de 4 semanas. Cualquier plazo vale: 6 sem (1.5 meses) con 10%/mes = 15% global.
          </Text>
          <Text style={styles.label}>Tasa mensual % (Auto)</Text>
          <TextInput
            style={styles.input}
            keyboardType="decimal-pad"
            value={tasaAuto}
            onChangeText={setTasaAuto}
            placeholder="10"
          />
          <Text style={styles.ejemplo}>Referencia plazo 6 sem: {ejemplo.etiqueta}</Text>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Sugerencias para cobrador</Text>
          <Text style={styles.info}>Atajos en pantalla de prestamo. Todas son % por mes (no global).</Text>
          <Text style={styles.label}>Tasas sugeridas %/mes (separadas por coma)</Text>
          <TextInput
            style={styles.input}
            value={sugerencias}
            onChangeText={setSugerencias}
            placeholder="8,10,12,15"
          />
        </View>

        <PrimaryButton title="Guardar en nube" icon="save" onPress={guardar} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bgScreen },
  content: { padding: 20, paddingBottom: 40 },
  card: {
    backgroundColor: COLORS.white,
    borderRadius: 16,
    padding: 16,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  cardTitle: { fontSize: 16, fontWeight: '800', color: '#0f766e', marginBottom: 8 },
  info: { fontSize: 13, color: COLORS.textMuted, lineHeight: 20, marginBottom: 12 },
  label: { fontWeight: '700', fontSize: 13, color: COLORS.textMuted, marginBottom: 6 },
  input: {
    backgroundColor: COLORS.bgScreen,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    padding: 14,
    fontSize: 16,
    color: COLORS.text,
    marginBottom: 8,
  },
  ejemplo: { fontSize: 13, fontWeight: '700', color: '#0f766e' },
});
