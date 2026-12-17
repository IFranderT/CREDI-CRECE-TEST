import React, { useEffect, useMemo, useState } from 'react';
import {
  Modal,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ScrollView,
} from 'react-native';
import { FaIcon, PrimaryButton } from './ui';
import { COLORS } from '../constants/theme';
import {
  MESES,
  anioMesActual,
  formatearPeriodoLegible,
  periodoHoy,
  periodoMesActual,
  resolverPeriodoDesdeModal,
  validarFechaISO,
  validarPeriodo,
} from '../utils/periodoReporte';

const MODOS = [
  { id: 'hoy', label: 'Hoy', icon: 'calendar-day' },
  { id: 'mes-actual', label: 'Mes actual', icon: 'calendar' },
  { id: 'mes', label: 'Elegir mes', icon: 'calendar-alt' },
  { id: 'rango', label: 'Rango', icon: 'calendar-week' },
];

export default function ModalPeriodoReporte({
  visible,
  reporte,
  onCancel,
  onConfirm,
  generando = false,
}) {
  const [modo, setModo] = useState(reporte?.periodoDefecto || 'mes-actual');
  const { anio: anioIni, mes: mesIni } = anioMesActual();
  const hoy = periodoHoy();
  const mesAct = periodoMesActual();

  const [anio, setAnio] = useState(String(anioIni));
  const [mes, setMes] = useState(mesIni);
  const [desde, setDesde] = useState(mesAct.desde);
  const [hasta, setHasta] = useState(mesAct.hasta);
  const [fechaDia, setFechaDia] = useState(hoy.desde);
  const [error, setError] = useState('');

  const unSoloDia = !!reporte?.unSoloDia;

  useEffect(() => {
    if (!visible) return;
    const h = periodoHoy().desde;
    setModo(reporte?.periodoDefecto || 'mes-actual');
    setAnio(String(anioIni));
    setMes(mesIni);
    setDesde(mesAct.desde);
    setHasta(mesAct.hasta);
    setFechaDia(h);
    setError('');
  }, [
    visible,
    reporte?.key,
    anioIni,
    mesIni,
    mesAct.desde,
    mesAct.hasta,
    reporte?.periodoDefecto,
  ]);

  const periodoVista = useMemo(() => {
    if (unSoloDia) {
      const f = String(fechaDia || '').trim();
      return { desde: f, hasta: f };
    }
    return resolverPeriodoDesdeModal(modo, { anio, mes, desde, hasta });
  }, [unSoloDia, fechaDia, modo, anio, mes, desde, hasta]);

  const modosDisponibles = useMemo(() => (unSoloDia ? [] : MODOS), [unSoloDia]);

  const confirmar = () => {
    let periodo;
    if (unSoloDia) {
      const f = String(fechaDia || '').trim();
      if (!validarFechaISO(f)) {
        setError('Use una fecha válida en formato AAAA-MM-DD.');
        return;
      }
      periodo = { desde: f, hasta: f };
    } else {
      periodo = resolverPeriodoDesdeModal(modo, { anio, mes, desde, hasta });
      const err = validarPeriodo(periodo);
      if (err) {
        setError(err);
        return;
      }
    }
    setError('');
    onConfirm?.(periodo);
  };

  if (!reporte) return null;

  const esHoySeleccionado = String(fechaDia || '').trim() === hoy.desde;

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onCancel}>
      <View style={styles.overlay}>
        <View style={styles.box}>
          <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <Text style={styles.titulo}>Período del reporte</Text>
            <Text style={styles.sub}>{reporte.titulo}</Text>

            {modosDisponibles.length ? (
              <View style={styles.modos}>
                {modosDisponibles.map((m) => (
                  <TouchableOpacity
                    key={m.id}
                    style={[styles.modoBtn, modo === m.id && styles.modoBtnActivo]}
                    onPress={() => {
                      setModo(m.id);
                      setError('');
                    }}
                  >
                    <FaIcon
                      name={m.icon}
                      size={14}
                      color={modo === m.id ? '#fff' : COLORS.primary}
                    />
                    <Text style={[styles.modoTxt, modo === m.id && styles.modoTxtActivo]}>
                      {m.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            ) : null}

            {unSoloDia ? (
              <View style={styles.bloque}>
                <Text style={styles.label}>{reporte.etiquetaFecha || 'Fecha del día'}</Text>
                <View style={styles.fechaRow}>
                  <TextInput
                    style={[styles.input, styles.fechaInput]}
                    value={fechaDia}
                    onChangeText={(t) => {
                      setFechaDia(t);
                      setError('');
                    }}
                    placeholder={hoy.desde}
                    autoCapitalize="none"
                    keyboardType="numbers-and-punctuation"
                  />
                  <TouchableOpacity
                    style={[styles.hoyBtn, esHoySeleccionado && styles.hoyBtnActivo]}
                    onPress={() => {
                      setFechaDia(hoy.desde);
                      setError('');
                    }}
                  >
                    <FaIcon
                      name="calendar-day"
                      size={14}
                      color={esHoySeleccionado ? '#fff' : COLORS.primary}
                    />
                    <Text style={[styles.hoyBtnTxt, esHoySeleccionado && styles.hoyBtnTxtActivo]}>
                      Hoy
                    </Text>
                  </TouchableOpacity>
                </View>
                <Text style={styles.hint}>
                  {reporte.key === 'cartera'
                    ? 'AAAA-MM-DD · cartera al cierre de ese día (sin contar lo posterior)'
                    : 'AAAA-MM-DD · un solo día'}
                </Text>
              </View>
            ) : null}

            {!unSoloDia && modo === 'hoy' ? (
              <Text style={styles.hint}>Incluye solo las operaciones del día de hoy.</Text>
            ) : null}

            {!unSoloDia && modo === 'mes' ? (
              <View style={styles.bloque}>
                <Text style={styles.label}>Año</Text>
                <TextInput
                  style={styles.input}
                  value={anio}
                  onChangeText={setAnio}
                  keyboardType="number-pad"
                  maxLength={4}
                  placeholder="2026"
                />
                <Text style={styles.label}>Mes</Text>
                <View style={styles.mesesGrid}>
                  {MESES.map((nombre, idx) => {
                    const n = idx + 1;
                    const activo = mes === n;
                    return (
                      <TouchableOpacity
                        key={nombre}
                        style={[styles.mesChip, activo && styles.mesChipActivo]}
                        onPress={() => setMes(n)}
                      >
                        <Text style={[styles.mesChipTxt, activo && styles.mesChipTxtActivo]}>
                          {nombre.slice(0, 3)}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
            ) : null}

            {!unSoloDia && modo === 'rango' ? (
              <View style={styles.bloque}>
                <Text style={styles.label}>Desde (AAAA-MM-DD)</Text>
                <TextInput
                  style={styles.input}
                  value={desde}
                  onChangeText={setDesde}
                  placeholder={hoy.desde}
                  autoCapitalize="none"
                />
                <Text style={styles.label}>Hasta (AAAA-MM-DD)</Text>
                <TextInput
                  style={styles.input}
                  value={hasta}
                  onChangeText={setHasta}
                  placeholder={hoy.hasta}
                  autoCapitalize="none"
                />
              </View>
            ) : null}

            <View style={styles.resumen}>
              <FaIcon name="eye" size={14} color={COLORS.primary} />
              <Text style={styles.resumenTxt}>
                {formatearPeriodoLegible(periodoVista)} · se abre la vista previa
              </Text>
            </View>

            {error ? <Text style={styles.error}>{error}</Text> : null}

            <PrimaryButton
              title="Ver reporte"
              icon="eye"
              onPress={confirmar}
              disabled={generando}
            />
            <TouchableOpacity style={styles.cancelBtn} onPress={onCancel} disabled={generando}>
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
    maxHeight: '88%',
  },
  titulo: { fontSize: 18, fontWeight: '800', color: COLORS.primary },
  sub: { fontSize: 13, color: COLORS.textMuted, marginTop: 4, marginBottom: 16 },
  modos: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 14 },
  modoBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: COLORS.bgScreen,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  modoBtnActivo: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  modoTxt: { fontSize: 12, fontWeight: '700', color: COLORS.text },
  modoTxtActivo: { color: '#fff' },
  hint: { fontSize: 12, color: COLORS.textMuted, marginBottom: 12 },
  bloque: { marginBottom: 12 },
  label: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.textMuted,
    marginBottom: 6,
    marginTop: 4,
  },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    marginBottom: 8,
    backgroundColor: COLORS.white,
  },
  fechaRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  fechaInput: { flex: 1, marginBottom: 0 },
  hoyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: COLORS.bgScreen,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  hoyBtnActivo: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  hoyBtnTxt: { fontSize: 13, fontWeight: '700', color: COLORS.text },
  hoyBtnTxtActivo: { color: '#fff' },
  mesesGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  mesChip: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: COLORS.bgScreen,
    borderWidth: 1,
    borderColor: COLORS.border,
    minWidth: 52,
    alignItems: 'center',
  },
  mesChipActivo: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  mesChipTxt: { fontSize: 11, fontWeight: '700', color: COLORS.text },
  mesChipTxtActivo: { color: '#fff' },
  resumen: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#eff6ff',
    padding: 12,
    borderRadius: 12,
    marginBottom: 14,
  },
  resumenTxt: { flex: 1, fontSize: 13, fontWeight: '600', color: COLORS.primary },
  error: { color: COLORS.danger || '#dc2626', fontSize: 12, marginBottom: 10 },
  cancelBtn: { alignItems: 'center', padding: 14, marginTop: 4 },
  cancelTxt: { color: COLORS.textMuted, fontWeight: '600' },
});
