import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import {
  DIAS_COBRO_OPCIONES,
  DIAS_MES_PRESETS,
  etiquetaFrecuencia,
  toggleDiaCobro,
  toggleDiaMes,
  parseDiasCobro,
  TIPO_SEMANAL,
  TIPO_DIAS_MES,
  ordenarDiasMes,
} from '../utils/frecuenciaCobro';
import { diaCobroHoy, esDiaDesembolso, hoyCalendarioISO } from '../utils/diasCobro';
import { COLORS } from '../constants/theme';

/**
 * @param {'SEMANAL'|'DIAS_MES'} tipo
 * @param {string[]} dias — weekdays if SEMANAL
 * @param {number[]} diasMes — day-of-month if DIAS_MES
 * @param {(next: { tipo: string, dias: string[], diasMes: number[] }) => void} onChange
 */
export default function SelectorFrecuenciaCobro({
  tipo = TIPO_SEMANAL,
  dias = [],
  diasMes = [15, 30],
  onChange,
  style,
  titulo = 'Frecuencia de cobro',
  fechaDesembolso = null,
  soloSemanal = false,
}) {
  // Estado local: la pestaña cambia al tocar aunque el padre no actualice `tipo` a tiempo.
  const [modo, setModo] = useState(!soloSemanal && tipo === TIPO_DIAS_MES ? TIPO_DIAS_MES : TIPO_SEMANAL);
  useEffect(() => {
    setModo(!soloSemanal && tipo === TIPO_DIAS_MES ? TIPO_DIAS_MES : TIPO_SEMANAL);
  }, [tipo, soloSemanal]);

  const hoyDia = diaCobroHoy();
  const refDesembolso = fechaDesembolso || hoyCalendarioISO();
  const marcaHoy =
    modo === TIPO_SEMANAL && parseDiasCobro(dias).some((d) => d === hoyDia);
  const omiteHoy = marcaHoy && esDiaDesembolso(refDesembolso, hoyCalendarioISO());

  const emit = (nextTipo, nextDias, nextMes) => {
    const tipoFinal = soloSemanal ? TIPO_SEMANAL : nextTipo;
    setModo(tipoFinal === TIPO_DIAS_MES ? TIPO_DIAS_MES : TIPO_SEMANAL);
    onChange?.({
      tipo: tipoFinal,
      dias: nextDias,
      diasMes: nextMes,
    });
  };

  return (
    <View style={[styles.card, style]}>
      <Text style={styles.titulo}>{titulo}</Text>
      <Text style={styles.label}>
        {soloSemanal
          ? 'Elija los días de cobro semanal (el interés sigue: 1 mes = 4 semanas)'
          : 'Elija cómo se programa la ruta (el interés sigue: 1 mes = 4 semanas)'}
      </Text>

      {!soloSemanal ? (
        <View style={styles.modoRow}>
        <TouchableOpacity
          style={[styles.modoChip, modo === TIPO_SEMANAL && styles.modoChipSel]}
          onPress={() =>
            emit(
              TIPO_SEMANAL,
              dias.length ? dias : ['LUNES', 'MIERCOLES', 'VIERNES'],
              diasMes
            )
          }
        >
          <Text style={[styles.modoTxt, modo === TIPO_SEMANAL && styles.modoTxtSel]}>Semanal</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.modoChip, modo === TIPO_DIAS_MES && styles.modoChipSel]}
          onPress={() =>
            emit(TIPO_DIAS_MES, dias, diasMes.length ? diasMes : [15, 30])
          }
        >
          <Text style={[styles.modoTxt, modo === TIPO_DIAS_MES && styles.modoTxtSel]}>
            Días del mes
          </Text>
        </TouchableOpacity>
        </View>
      ) : null}

      <Text style={styles.hint}>
        {etiquetaFrecuencia({
          tipo_frecuencia: modo,
          dias_de_cobro: modo === TIPO_SEMANAL ? dias : diasMes,
          dias_mes: diasMes,
        })}
      </Text>

      {soloSemanal || modo === TIPO_SEMANAL ? (
        <>
          <Text style={styles.subLabel}>Marque los días de la semana</Text>
          {omiteHoy ? (
            <Text style={styles.avisoDesembolso}>
              Si incluye el día de hoy, no se cobrará ese mismo día del desembolso; la primera visita
              será la próxima semana.
            </Text>
          ) : null}
          <View style={styles.diasRow}>
            {DIAS_COBRO_OPCIONES.map((d) => {
              const sel = dias.includes(d.key);
              return (
                <TouchableOpacity
                  key={d.key}
                  style={[styles.diaChip, sel && styles.diaChipSel]}
                  onPress={() => emit(TIPO_SEMANAL, toggleDiaCobro(dias, d.key), diasMes)}
                  activeOpacity={0.7}
                >
                  <Text style={[styles.diaTxt, sel && styles.diaTxtSel]}>{d.label}</Text>
                  {sel ? <Text style={styles.check}>✓</Text> : null}
                </TouchableOpacity>
              );
            })}
          </View>
        </>
      ) : (
        <>
          <Text style={styles.subLabel}>Atajos (opcional)</Text>
          <View style={styles.diasRow}>
            {DIAS_MES_PRESETS.map((p) => {
              const sel =
                diasMes.length === p.dias.length && p.dias.every((x) => diasMes.includes(x));
              return (
                <TouchableOpacity
                  key={p.id}
                  style={[styles.diaChip, styles.presetChip, sel && styles.diaChipSel]}
                  onPress={() => emit(TIPO_DIAS_MES, dias, [...p.dias])}
                >
                  <Text style={[styles.diaTxt, sel && styles.diaTxtSel]}>{p.label}</Text>
                </TouchableOpacity>
              );
            })}
            {diasMes.length > 0 ? (
              <TouchableOpacity
                style={[styles.diaChip, styles.presetChip, styles.clearChip]}
                onPress={() => emit(TIPO_DIAS_MES, dias, [])}
              >
                <Text style={styles.clearTxt}>Limpiar</Text>
              </TouchableOpacity>
            ) : null}
          </View>
          <Text style={[styles.subLabel, { marginTop: 10 }]}>
            Marque uno o más días del mes (1–31)
          </Text>
          <View style={styles.diasRow}>
            {Array.from({ length: 31 }, (_, i) => i + 1).map((n) => {
              const sel = diasMes.includes(n);
              return (
                <TouchableOpacity
                  key={n}
                  style={[styles.diaChip, styles.diaNumChip, sel && styles.diaChipSel]}
                  onPress={() => emit(TIPO_DIAS_MES, dias, toggleDiaMes(diasMes, n))}
                  activeOpacity={0.7}
                >
                  <Text style={[styles.diaTxt, styles.diaNumTxt, sel && styles.diaTxtSel]}>{n}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
          {diasMes.length > 0 ? (
            <Text style={styles.seleccionados}>
              Seleccionados: {ordenarDiasMes(diasMes).join(', ')} ({diasMes.length} día
              {diasMes.length === 1 ? '' : 's'}/mes)
            </Text>
          ) : (
            <Text style={styles.avisoDesembolso}>Seleccione al menos un día del mes.</Text>
          )}
          <Text style={styles.micro}>
            Puede marcar varios (ej. 8, 15 y 28). Si el día cae domingo, la visita pasa al lunes. En
            meses cortos (feb.), el 29–31 se ajusta al último día del mes. Vencimiento = desembolso +
            plazo×7 días.
          </Text>
        </>
      )}
    </View>
  );
}

/** Compat: API antigua onChange(dias[]) */
export function useFrecuenciaChangeAdapter(setDiasCobro, setTipo, setDiasMes) {
  return (next) => {
    if (Array.isArray(next)) {
      setDiasCobro?.(next);
      return;
    }
    setTipo?.(next.tipo);
    setDiasCobro?.(next.dias);
    setDiasMes?.(ordenarDiasMes(next.diasMes || []));
  };
}

const styles = StyleSheet.create({
  card: {
    marginVertical: 12,
    backgroundColor: COLORS.white,
    borderRadius: 16,
    padding: 16,
    borderWidth: 2,
    borderColor: '#0f766e',
  },
  titulo: { fontSize: 16, fontWeight: '800', color: '#0f766e', marginBottom: 4 },
  label: { fontWeight: '600', fontSize: 12, color: COLORS.textMuted, marginBottom: 8 },
  subLabel: { fontWeight: '700', fontSize: 13, color: COLORS.text, marginBottom: 6 },
  hint: { fontSize: 12, color: '#0f766e', fontWeight: '600', marginBottom: 8 },
  micro: { fontSize: 11, color: COLORS.textMuted, marginTop: 8, lineHeight: 15 },
  modoRow: { flexDirection: 'row', gap: 8, marginBottom: 10 },
  modoChip: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 12,
    alignItems: 'center',
    backgroundColor: '#f8fafc',
    borderWidth: 2,
    borderColor: COLORS.border,
  },
  modoChipSel: { backgroundColor: '#ecfdf5', borderColor: '#0f766e' },
  modoTxt: { fontWeight: '800', fontSize: 13, color: COLORS.textMuted },
  modoTxtSel: { color: '#0f766e' },
  avisoDesembolso: {
    fontSize: 11,
    color: '#b45309',
    fontWeight: '600',
    marginBottom: 12,
    lineHeight: 16,
    textAlign: 'center',
  },
  diasRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, justifyContent: 'flex-start' },
  diaChip: {
    minWidth: 52,
    paddingVertical: 12,
    paddingHorizontal: 8,
    borderRadius: 12,
    alignItems: 'center',
    backgroundColor: '#f8fafc',
    borderWidth: 2,
    borderColor: COLORS.border,
  },
  diaNumChip: {
    minWidth: 40,
    width: '11.5%',
    maxWidth: 48,
    paddingVertical: 10,
    paddingHorizontal: 2,
  },
  presetChip: { minWidth: 72, paddingHorizontal: 12 },
  clearChip: { borderColor: '#fca5a5', backgroundColor: '#fef2f2' },
  clearTxt: { fontWeight: '800', fontSize: 12, color: '#b91c1c' },
  diaChipSel: { backgroundColor: '#ecfdf5', borderColor: '#0f766e' },
  diaTxt: { fontWeight: '800', fontSize: 14, color: COLORS.textMuted },
  diaNumTxt: { fontSize: 13 },
  diaTxtSel: { color: '#0f766e' },
  check: { fontSize: 10, color: '#0f766e', marginTop: 2, fontWeight: '900' },
  seleccionados: {
    marginTop: 8,
    fontSize: 12,
    fontWeight: '700',
    color: '#0f766e',
  },
});
