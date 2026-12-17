import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Switch, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { RUTAS } from '../../src/utils/navigation';
import { adminGetPermisos, adminSetPermisos } from '../../src/services/adminCloud';
import { LABELS_PERMISO } from '../../src/constants/permisos';
import { ScreenHeader, PrimaryButton } from '../../src/components/ui';
import { COLORS } from '../../src/constants/theme';

const COBRADOR_KEYS = [
  'ruta', 'clientes.ver', 'clientes.crear', 'prestamos.crear', 'prestamos.renovar', 'cobros', 'no_pago', 'cierre_caja',
];
const CONTADOR_KEYS = ['reportes'];
const SUPERVISOR_KEYS = [
  'cuenta', 'clientes', 'rutas', 'cumplimiento', 'tasas', 'prestamos', 'abonos',
  'renovaciones', 'reportes', 'prorrogas', 'campo',
  'ruta', 'clientes.ver', 'clientes.crear', 'prestamos.crear', 'prestamos.renovar', 'cobros', 'no_pago',
];

export default function PermisosScreen() {
  const [permisos, setPermisos] = useState(null);

  useEffect(() => {
    adminGetPermisos().then((r) => { if (r.success) setPermisos(r.data); });
  }, []);

  const toggle = (rol, clave) => {
    setPermisos((p) => {
      const lista = p[rol] || [];
      const next = lista.includes(clave) ? lista.filter((x) => x !== clave) : [...lista, clave];
      return { ...p, [rol]: next };
    });
  };

  const guardar = async () => {
    const res = await adminSetPermisos(permisos);
    if (res.success) Alert.alert('Guardado', 'Permisos actualizados en TiDB Cloud.');
    else Alert.alert('Error', res.message);
  };

  if (!permisos) return null;

  const renderRol = (rol, keys) => (
    <View style={styles.block}>
      <Text style={styles.rolTitle}>{rol}</Text>
      {keys.map((k) => (
        <View key={k} style={styles.row}>
          <Text style={styles.label}>{LABELS_PERMISO[k] || k}</Text>
          <Switch
            value={(permisos[rol] || []).includes(k)}
            onValueChange={() => toggle(rol, k)}
            trackColor={{ true: COLORS.primary }}
          />
        </View>
      ))}
    </View>
  );

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.content}>
        <ScreenHeader titulo="Permisos por rol" subtitulo="Admin tiene acceso total" backTo={RUTAS.adminHome} />
        <Text style={styles.note}>ADMIN siempre ve todo. Configure cobrador, contador y supervisora:</Text>
        {renderRol('COBRADOR', COBRADOR_KEYS)}
        {renderRol('CONTADOR', CONTADOR_KEYS)}
        {renderRol('SUPERVISOR', SUPERVISOR_KEYS)}
        <PrimaryButton title="Guardar permisos" icon="save" onPress={guardar} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bgScreen },
  content: { padding: 20, paddingBottom: 40 },
  note: { fontSize: 13, color: COLORS.textMuted, marginBottom: 16 },
  block: { backgroundColor: COLORS.white, borderRadius: 16, padding: 16, marginBottom: 16, borderWidth: 1, borderColor: COLORS.border },
  rolTitle: { fontWeight: '800', fontSize: 16, color: COLORS.primary, marginBottom: 12 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  label: { flex: 1, fontSize: 14, color: COLORS.text, paddingRight: 12 },
});
