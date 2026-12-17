import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ScrollView, StatusBar, RefreshControl, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect } from 'expo-router';
import { useAuthStore } from '../../src/store/useAuthStore';
import { adminGetKpis } from '../../src/services/adminCloud';
import { fetchAdminCached } from '../../src/utils/adminFetchCache';
import { SyncBadge, MenuCard, FaIcon } from '../../src/components/ui';
import { AppTopBar } from '../../src/components/BrandLogo';
import LegalFooter from '../../src/components/LegalFooter';
import VistaDualNav from '../../src/components/VistaDualNav';
import BannerCobrosNuevosAdmin from '../../src/components/BannerCobrosNuevosAdmin';
import { COLORS, SHADOW, fmt } from '../../src/constants/theme';
import { puedeConfigurarSistema } from '../../src/utils/rolOperativo';

const MODULOS = [
  { icon: 'user-cog', titulo: 'Mi cuenta', desc: 'Cambiar contraseña', ruta: '/(admin)/cuenta', color: '#475569', perm: 'cuenta' },
  { icon: 'users', titulo: 'Usuarios', desc: 'Cobradores y contadores', ruta: '/(admin)/cobradores', color: '#8b5cf6', perm: 'cobradores', soloAdmin: true },
  { icon: 'user-friends', titulo: 'Clientes', desc: 'Asignar cartera', ruta: '/(admin)/clientes', color: '#2563eb', perm: 'clientes' },
  { icon: 'file-upload', titulo: 'Carga masiva', desc: 'Importar cartera desde Excel', ruta: '/(admin)/carga-masiva', color: '#7c3aed', perm: 'carga_masiva', soloAdmin: true },
  { icon: 'balance-scale', titulo: 'Integridad saldos', desc: 'Auditoría pagos, cuotas y rutas', ruta: '/(admin)/integridad-saldos', color: '#0f766e', perm: 'integridad', soloAdmin: true },
  { icon: 'route', titulo: 'Rutas', desc: 'Ruta diaria', ruta: '/(admin)/rutas', color: '#0891b2', perm: 'rutas' },
  { icon: 'clipboard-check', titulo: 'Cumplimiento', desc: 'Ruta del dia por cobrador', ruta: '/(admin)/cumplimiento-ruta', color: '#0d9488', perm: 'cumplimiento' },
  { icon: 'map-marker-alt', titulo: 'Cumplimiento GPS', desc: 'Visitas reales vs ubicacion cliente', ruta: '/(admin)/cumplimiento-gps', color: '#059669', perm: 'cumplimiento' },
  { icon: 'shield-alt', titulo: 'Permisos', desc: 'Roles cobrador/contador', ruta: '/(admin)/permisos', color: '#6366f1', perm: 'permisos', soloAdmin: true },
  { icon: 'percent', titulo: 'Tasas', desc: 'Auto y sugerencias %/mes', ruta: '/(admin)/tasas', color: '#0f766e', perm: 'tasas' },
  { icon: 'hand-holding-usd', titulo: 'Prestamos', desc: 'Editar dias de cobro', ruta: '/(admin)/prestamos', color: '#059669', perm: 'prestamos' },
  { icon: 'ban', titulo: 'Castigo perdida', desc: 'Dar de baja creditos vencidos', ruta: '/(admin)/castigo-perdida', color: '#b91c1c', perm: 'prestamos' },
  { icon: 'receipt', titulo: 'Abonos del dia', desc: 'Corregir, comprobante WhatsApp', ruta: '/(admin)/abonos', color: '#14b8a6', perm: 'abonos' },
  { icon: 'sync-alt', titulo: 'Renovaciones', desc: 'Aprobar solicitudes', ruta: '/(admin)/aprobaciones', color: '#ea580c', perm: 'renovaciones' },
  { icon: 'undo', titulo: 'Corregir crédito', desc: 'Nuevos o renovaciones: monto, plazo, días', ruta: '/(admin)/corregir-renovacion', color: '#b45309', perm: 'renovaciones' },
  { icon: 'chart-bar', titulo: 'Reportes', desc: 'Finanzas', ruta: '/(admin)/reportes', color: '#16a34a', perm: 'reportes' },
  { icon: 'database', titulo: 'Respaldo SQL', desc: 'Exportar toda la nube', ruta: '/(admin)/respaldo-nube', color: '#334155', perm: 'respaldo', soloAdmin: true },
  { icon: 'calendar-alt', titulo: 'Prorrogas y negociacion', desc: 'Plazo, mora o perdonar saldo', ruta: '/(admin)/prorrogas', color: '#dc2626', perm: 'prorrogas' },
  { icon: 'info-circle', titulo: 'Acerca de', desc: 'App, desarrollador y version', ruta: '/(admin)/acerca-de', color: '#64748b', offlineOk: true },
];

export default function AdminDashboard() {
  const { usuario, cerrarSesion, rol } = useAuthStore();
  const [kpis, setKpis] = useState(null);
  const [online, setOnline] = useState(true);
  const [serverHost, setServerHost] = useState('');

  const cargar = useCallback(async (forzar = false, mostrarAlerta = false) => {
    // Cache key v2: colocacion = solo Activo; historial aparte.
    const res = await fetchAdminCached('kpis_v2', forzar ? 0 : 30000, () => adminGetKpis());
    if (res.offline) {
      setOnline(false);
      setServerHost('credi-crece-api-2026.vercel.app');
      if (mostrarAlerta) {
        Alert.alert(
          'Sin conexión al servidor',
          'Hay internet pero no se pudo contactar el API. Espere unos segundos y deslice hacia abajo para actualizar.'
        );
      }
      return;
    }
    setOnline(true);
    if (res.success) setKpis(res.data);
  }, []);

  useFocusEffect(useCallback(() => { void cargar(false, false); }, [cargar]));

  const modulosVisibles = MODULOS.filter((m) => !m.soloAdmin || puedeConfigurarSistema(rol));
  const tituloPanel = rol === 'SUPERVISOR' ? 'Panel Supervisora' : 'Panel Administrador';

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar barStyle="dark-content" />
      <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={false} onRefresh={() => cargar(true, true)} />}>
        <AppTopBar
          title={tituloPanel}
          subtitle={usuario?.nombre}
          sync={{ pendientes: 0, onPress: () => cargar(true, true), sincronizando: false }}
        />

        <VistaDualNav vistaActual="admin" />

        <BannerCobrosNuevosAdmin />

        {!online && (
          <Text style={styles.warn}>
            Sin conexión al servidor ({serverHost || 'API'}) — deslice para reintentar
          </Text>
        )}

        {kpis && (
          <>
            <View style={styles.kpiRow}>
              <View style={[styles.kpi, { backgroundColor: '#eff6ff' }]}>
                <FaIcon name="hand-holding-usd" color={COLORS.primary} />
                <Text style={styles.kpiLabel}>Colocacion activa</Text>
                <Text style={styles.kpiVal}>{fmt(kpis.colocacion)}</Text>
                <Text style={styles.kpiHint}>
                  {(kpis.activos ?? kpis.prestamos) != null
                    ? `${kpis.activos ?? kpis.prestamos} credito(s) abiertos`
                    : 'Solo creditos abiertos'}
                </Text>
              </View>
              <View style={[styles.kpi, { backgroundColor: '#fff7ed' }]}>
                <FaIcon name="wallet" color="#c2410c" />
                <Text style={styles.kpiLabel}>Cartera pendiente</Text>
                <Text style={[styles.kpiVal, { color: '#c2410c' }]}>{fmt(kpis.cartera)}</Text>
                <Text style={styles.kpiHint}>Saldo por recuperar</Text>
              </View>
            </View>
            <View style={styles.histBox}>
              <Text style={styles.histTitle}>Historial acumulado</Text>
              <View style={styles.histRow}>
                <View style={styles.histItem}>
                  <Text style={styles.histLabel}>Colocado total</Text>
                  <Text style={styles.histVal}>
                    {kpis.colocacion_historica != null
                      ? fmt(kpis.colocacion_historica)
                      : '—'}
                  </Text>
                </View>
                <View style={styles.histItem}>
                  <Text style={styles.histLabel}>Recuperacion</Text>
                  <Text style={[styles.histVal, { color: COLORS.success }]}>
                    {fmt(kpis.recuperacion)}
                  </Text>
                </View>
              </View>
            </View>
          </>
        )}

        <Text style={styles.seccion}>Modulos</Text>
        <View style={styles.grid}>
          {modulosVisibles.map((m) => (
            <MenuCard
              key={m.titulo}
              icon={m.icon}
              titulo={m.titulo}
              desc={m.desc}
              color={m.color}
              disabled={!online && !m.offlineOk}
              onPress={() => router.push(m.ruta)}
            />
          ))}
        </View>

        <LegalFooter variant="default" style={{ marginTop: 16 }} />

        <TouchableOpacity style={styles.logout} onPress={() => { cerrarSesion(); router.replace('/(auth)'); }}>
          <FaIcon name="sign-out-alt" color={COLORS.danger} size={16} />
          <Text style={styles.logoutTxt}>Cerrar sesion</Text>
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bgScreen },
  content: { padding: 20, paddingBottom: 40 },
  warn: { color: COLORS.danger, fontWeight: '700', marginBottom: 12 },
  kpiRow: { flexDirection: 'row', gap: 10, marginBottom: 10 },
  kpi: { flex: 1, padding: 16, borderRadius: 16, gap: 4, ...SHADOW },
  kpiLabel: { fontSize: 12, color: COLORS.textMuted, fontWeight: '600' },
  kpiVal: { fontSize: 18, fontWeight: '800', color: COLORS.primary },
  kpiHint: { fontSize: 10, color: COLORS.textMuted, fontWeight: '600', marginTop: 2 },
  histBox: {
    backgroundColor: COLORS.white,
    borderRadius: 14,
    padding: 14,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  histTitle: { fontSize: 12, fontWeight: '800', color: COLORS.textMuted, marginBottom: 10 },
  histRow: { flexDirection: 'row', gap: 12 },
  histItem: { flex: 1, gap: 2 },
  histLabel: { fontSize: 11, color: COLORS.textMuted, fontWeight: '600' },
  histVal: { fontSize: 15, fontWeight: '800', color: COLORS.primary },
  seccion: { fontSize: 15, fontWeight: '700', color: COLORS.textMuted, marginBottom: 14 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  logout: { marginTop: 20, padding: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: COLORS.white, borderRadius: 14 },
  logoutTxt: { color: COLORS.danger, fontWeight: '700' },
});
