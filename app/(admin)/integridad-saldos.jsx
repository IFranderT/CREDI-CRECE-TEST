import React, { useCallback, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  RefreshControl,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { RUTAS } from '../../src/utils/navigation';
import { adminGetAuditoriaIntegridad } from '../../src/services/adminCloud';
import { ScreenHeader, FaIcon } from '../../src/components/ui';
import { COLORS, fmt } from '../../src/constants/theme';

function Badge({ label, tone }) {
  const bg =
    tone === 'ok' ? COLORS.successBg : tone === 'warn' ? '#fef3c7' : COLORS.dangerBg;
  const color =
    tone === 'ok' ? COLORS.success : tone === 'warn' ? '#b45309' : COLORS.danger;
  return (
    <View style={[styles.badge, { backgroundColor: bg }]}>
      <Text style={[styles.badgeTxt, { color }]}>{label}</Text>
    </View>
  );
}

function Seccion({ titulo, count, children }) {
  return (
    <View style={styles.seccion}>
      <Text style={styles.seccionTitulo}>
        {titulo} {count != null ? `(${count})` : ''}
      </Text>
      {children}
    </View>
  );
}

function TarjetaHallazgo({ titulo, subtitulo, detalle, tone = 'warn' }) {
  return (
    <View style={[styles.card, tone === 'ok' && styles.cardOk]}>
      <Text style={styles.cardTitulo}>{titulo}</Text>
      {subtitulo ? <Text style={styles.cardSub}>{subtitulo}</Text> : null}
      {detalle ? <Text style={styles.cardDet}>{detalle}</Text> : null}
    </View>
  );
}

export default function IntegridadSaldosScreen() {
  const [data, setData] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState(null);

  const cargar = useCallback(async () => {
    setCargando(true);
    setError(null);
    const res = await adminGetAuditoriaIntegridad();
    setCargando(false);
    if (res.offline) {
      setError(res.message || 'Sin conexión');
      return;
    }
    if (!res.success) {
      setError(res.message || 'No se pudo auditar');
      return;
    }
    setData(res.data);
  }, []);

  useFocusEffect(useCallback(() => { void cargar(); }, [cargar]));

  const calificacion = data?.calificacion || '—';
  const toneCal =
    calificacion === 'excelente' ? 'ok' : calificacion === 'buena' ? 'warn' : 'warn';

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={cargando} onRefresh={cargar} />}
      >
        <ScreenHeader
          titulo="Integridad de saldos"
          subtitulo="Auditoría TiDB — saldos, pagos y rutas"
          backTo={RUTAS.adminHome}
        />

        <Text style={styles.info}>
          Compara el saldo registrado de cada préstamo con la suma de sus pagos.
        </Text>

        {cargando && !data ? (
          <ActivityIndicator size="large" color={COLORS.primary} style={{ marginVertical: 32 }} />
        ) : null}

        {error ? (
          <View style={styles.errorBox}>
            <FaIcon name="exclamation-triangle" size={18} color={COLORS.danger} />
            <Text style={styles.errorTxt}>{error}</Text>
          </View>
        ) : null}

        {data ? (
          <>
            <View style={styles.veredicto}>
              <View style={{ flex: 1 }}>
                <Text style={styles.veredictoLbl}>Calificación</Text>
                <Text style={styles.veredictoVal}>
                  {calificacion === 'excelente'
                    ? 'Excelente'
                    : calificacion === 'buena'
                      ? 'Buena'
                      : 'Revisar'}
                </Text>
                <Text style={styles.veredictoMeta}>
                  {data.problemas_total} hallazgo(s) · tolerancia C$ {data.tolerancia}
                </Text>
              </View>
              <Badge
                label={data.problemas_total === 0 ? 'Sin hallazgos' : `${data.problemas_total} alertas`}
                tone={data.problemas_total === 0 ? 'ok' : toneCal}
              />
            </View>

            <View style={styles.resumenGrid}>
              <View style={styles.resumenCard}>
                <Text style={styles.resumenVal}>{data.resumen.prestamos_activos}</Text>
                <Text style={styles.resumenLbl}>Activos</Text>
              </View>
              <View style={styles.resumenCard}>
                <Text style={styles.resumenVal}>{fmt(data.resumen.cartera_activa)}</Text>
                <Text style={styles.resumenLbl}>Cartera</Text>
              </View>
              <View style={styles.resumenCard}>
                <Text style={styles.resumenVal}>{data.resumen.total_pagos}</Text>
                <Text style={styles.resumenLbl}>Pagos</Text>
              </View>
              <View style={styles.resumenCard}>
                <Text style={styles.resumenVal}>{data.saldos_activos.ok}</Text>
                <Text style={styles.resumenLbl}>Saldos OK</Text>
              </View>
            </View>

            <Seccion titulo="Saldos activos con descuadre" count={data.saldos_activos.criticos.length}>
              {data.saldos_activos.criticos.length === 0 ? (
                <TarjetaHallazgo titulo="Ninguno" tone="ok" detalle="Todos los activos cuadran saldo vs pagos." />
              ) : (
                data.saldos_activos.criticos.map((c) => (
                  <TarjetaHallazgo
                    key={c.prestamo_id}
                    titulo={`${c.nombre} (${c.cedula})`}
                    subtitulo={`Saldo C$ ${c.saldo.toFixed(2)} · Pagos C$ ${c.total_pagos.toFixed(2)}`}
                    detalle={c.issues.join('\n')}
                  />
                ))
              )}
            </Seccion>

            <Seccion titulo="Estados inconsistentes" count={data.estados_inconsistentes.length}>
              {data.estados_inconsistentes.length === 0 ? (
                <TarjetaHallazgo titulo="Ninguno" tone="ok" />
              ) : (
                data.estados_inconsistentes.map((e) => (
                  <TarjetaHallazgo
                    key={e.prestamo_id}
                    titulo={`${e.nombre_completo} (${e.cedula})`}
                    detalle={`Estado ${e.estado} · Saldo C$ ${Number(e.saldo_pendiente).toFixed(2)} · Pagos C$ ${Number(e.total_pagos).toFixed(2)}`}
                  />
                ))
              )}
            </Seccion>

            <Seccion titulo="Múltiples pagos mismo día" count={data.pagos_duplicados_dia.length}>
              {data.pagos_duplicados_dia.length === 0 ? (
                <TarjetaHallazgo titulo="Ninguno" tone="ok" />
              ) : (
                data.pagos_duplicados_dia.map((d) => (
                  <TarjetaHallazgo
                    key={`${d.prestamo_id}-${d.dia}`}
                    titulo={`${d.nombre_completo} — ${d.dia}`}
                    detalle={`${d.n_pagos} pagos · C$ ${Number(d.monto_total).toFixed(2)}`}
                  />
                ))
              )}
            </Seccion>

            <Seccion
              titulo="Clientes en varias rutas"
              count={data.rutas.clientes_en_varias_rutas.length}
            >
              {data.rutas.clientes_en_varias_rutas.length === 0 ? (
                <TarjetaHallazgo titulo="Ninguno" tone="ok" />
              ) : (
                data.rutas.clientes_en_varias_rutas.map((d) => (
                  <TarjetaHallazgo
                    key={d.id}
                    titulo={d.nombre_completo}
                    detalle={`Rutas: ${d.en_rutas_de}`}
                  />
                ))
              )}
            </Seccion>

            <Seccion
              titulo="Cobrador asignado ≠ ruta"
              count={data.rutas.cobrador_desalineado.length}
            >
              {data.rutas.cobrador_desalineado.length === 0 ? (
                <TarjetaHallazgo titulo="Ninguno" tone="ok" />
              ) : (
                data.rutas.cobrador_desalineado.map((d) => (
                  <TarjetaHallazgo
                    key={d.id}
                    titulo={d.nombre_completo}
                    detalle={`Asignado: ${d.cobrador_asignado || '—'} · Ruta: ${d.cobrador_ruta || '—'}`}
                  />
                ))
              )}
            </Seccion>

            <Seccion
              titulo="2+ préstamos activos por cliente"
              count={data.clientes_multiples_activos.length}
            >
              {data.clientes_multiples_activos.length === 0 ? (
                <TarjetaHallazgo titulo="Ninguno" tone="ok" />
              ) : (
                data.clientes_multiples_activos.map((m) => (
                  <TarjetaHallazgo
                    key={m.cedula}
                    titulo={m.nombre_completo}
                    detalle={`${m.prestamos_activos} activos`}
                  />
                ))
              )}
            </Seccion>

            {data.timestamp ? (
              <Text style={styles.corte}>Corte: {data.timestamp.replace('T', ' ').slice(0, 19)} UTC</Text>
            ) : null}
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bgScreen },
  content: { padding: 20, paddingBottom: 40 },
  info: { fontSize: 13, color: COLORS.textMuted, lineHeight: 20, marginBottom: 16 },
  errorBox: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'center',
    backgroundColor: COLORS.dangerBg,
    padding: 14,
    borderRadius: 12,
    marginBottom: 16,
  },
  errorTxt: { flex: 1, color: COLORS.danger, fontWeight: '600' },
  veredicto: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: COLORS.white,
    padding: 16,
    borderRadius: 14,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  veredictoLbl: { fontSize: 12, color: COLORS.textMuted, fontWeight: '600' },
  veredictoVal: { fontSize: 22, fontWeight: '900', color: COLORS.text, marginTop: 2 },
  veredictoMeta: { fontSize: 12, color: COLORS.textMuted, marginTop: 4 },
  badge: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 20 },
  badgeTxt: { fontSize: 11, fontWeight: '800' },
  resumenGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 18 },
  resumenCard: {
    width: '48%',
    backgroundColor: COLORS.white,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  resumenVal: { fontSize: 16, fontWeight: '800', color: COLORS.primary },
  resumenLbl: { fontSize: 11, color: COLORS.textMuted, marginTop: 4 },
  seccion: { marginBottom: 18 },
  seccionTitulo: { fontSize: 14, fontWeight: '800', color: COLORS.text, marginBottom: 8 },
  card: {
    backgroundColor: COLORS.white,
    padding: 12,
    borderRadius: 12,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#fecaca',
  },
  cardOk: { borderColor: '#bbf7d0' },
  cardTitulo: { fontWeight: '800', fontSize: 14, color: COLORS.text },
  cardSub: { fontSize: 12, color: COLORS.textMuted, marginTop: 4 },
  cardDet: { fontSize: 12, color: COLORS.danger, marginTop: 6, lineHeight: 18 },
  corte: { textAlign: 'center', fontSize: 11, color: COLORS.textMuted, marginTop: 8 },
});
