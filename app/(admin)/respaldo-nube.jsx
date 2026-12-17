import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { descargarRespaldoNubeSql } from '../../src/utils/descargarRespaldoNube';
import { ScreenHeader, FaIcon } from '../../src/components/ui';
import { RUTAS } from '../../src/utils/navigation';
import { COLORS, SHADOW } from '../../src/constants/theme';

export default function RespaldoNubeScreen() {
  const [generando, setGenerando] = useState(false);
  const [ultimo, setUltimo] = useState(null);

  const generar = async () => {
    Alert.alert(
      'Respaldo SQL',
      'Se exportará toda la base de datos de la nube (estructura y datos). Con poca cartera suele tardar unos segundos. ¿Continuar?',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Generar',
          onPress: async () => {
            setGenerando(true);
            const res = await descargarRespaldoNubeSql();
            setGenerando(false);
            if (res.success) {
              setUltimo(res.meta);
              Alert.alert(
                'Listo',
                `Archivo .sql generado.\nTablas: ${res.meta?.tablas ?? '—'}\nFilas: ${res.meta?.filas ?? '—'}\nUse "Guardar" o comparta el archivo.`
              );
            } else if (!res.offline) {
              Alert.alert('Error', res.message || 'No se pudo generar el respaldo');
            }
          },
        },
      ]
    );
  };

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.content}>
        <ScreenHeader
          titulo="Respaldo de nube"
          subtitulo="Archivo .sql completo"
          backTo={RUTAS.adminHome}
        />

        <View style={styles.card}>
          <FaIcon name="database" size={28} color={COLORS.primary} />
          <Text style={styles.titulo}>Exportar TiDB Cloud</Text>
          <Text style={styles.txt}>
            El servidor genera un archivo SQL con todas las tablas: usuarios, clientes, préstamos,
            cuotas, pagos, rutas y parámetros.
          </Text>
          <Text style={styles.txt}>
            Guarde el archivo en un lugar seguro (Google Drive, PC). Para restaurar use MySQL/TiDB
            desde una computadora con acceso al cluster.
          </Text>

          <TouchableOpacity
            style={[styles.btn, generando && styles.btnDisabled]}
            onPress={generar}
            disabled={generando}
          >
            {generando ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <>
                <FaIcon name="download" size={16} color="#fff" />
                <Text style={styles.btnTxt}>Generar y compartir .sql</Text>
              </>
            )}
          </TouchableOpacity>

          {generando && (
            <Text style={styles.aviso}>Generando respaldo… no cierre la app.</Text>
          )}
        </View>

        {ultimo && (
          <View style={styles.meta}>
            <Text style={styles.metaTit}>Último respaldo</Text>
            <Text style={styles.metaLine}>Tablas: {ultimo.tablas ?? '—'}</Text>
            <Text style={styles.metaLine}>Filas exportadas: {ultimo.filas ?? '—'}</Text>
            {ultimo.generado_at ? (
              <Text style={styles.metaLine}>Fecha: {ultimo.generado_at}</Text>
            ) : null}
          </View>
        )}

        <View style={styles.nota}>
          <Text style={styles.notaTit}>Importante</Text>
          <Text style={styles.notaTxt}>
            • Requiere internet y backend en marcha.{'\n'}
            • Incluye hashes de contraseña de usuarios.{'\n'}
            • No reemplace la BD en producción sin revisar el archivo.{'\n'}
            • TiDB Cloud también ofrece copias automáticas en su panel.
          </Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bgScreen },
  content: { padding: 20, paddingBottom: 40 },
  card: {
    backgroundColor: COLORS.white,
    borderRadius: 18,
    padding: 20,
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    ...SHADOW,
  },
  titulo: { fontSize: 18, fontWeight: '800', color: COLORS.text },
  txt: { fontSize: 14, color: COLORS.textMuted, textAlign: 'center', lineHeight: 20 },
  btn: {
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: COLORS.primary,
    paddingVertical: 14,
    paddingHorizontal: 24,
    borderRadius: 14,
    width: '100%',
    justifyContent: 'center',
  },
  btnDisabled: { opacity: 0.7 },
  btnTxt: { color: '#fff', fontWeight: '800', fontSize: 15 },
  aviso: { fontSize: 12, color: COLORS.warning, fontWeight: '600', fontStyle: 'italic' },
  meta: {
    marginTop: 16,
    padding: 14,
    backgroundColor: COLORS.successBg,
    borderRadius: 12,
  },
  metaTit: { fontWeight: '800', color: COLORS.success, marginBottom: 6 },
  metaLine: { fontSize: 13, color: COLORS.text, marginTop: 2 },
  nota: {
    marginTop: 20,
    padding: 14,
    backgroundColor: '#fff7ed',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#fed7aa',
  },
  notaTit: { fontWeight: '800', color: '#c2410c', marginBottom: 8 },
  notaTxt: { fontSize: 13, color: '#9a3412', lineHeight: 20 },
});
