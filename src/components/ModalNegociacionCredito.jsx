import React, { useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  Modal,
  TouchableOpacity,
  StyleSheet,
  TextInput,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  Alert,
} from 'react-native';
import { PrimaryButton, FaIcon } from './ui';
import { COLORS, fmt } from '../constants/theme';
import { previewProrroga, resumirSituacionProrroga } from '../utils/prorrogas';
import { etiquetaFrecuencia } from '../utils/frecuenciaCobro';
import { calcularCreditoConProrroga, TASA_MENSUAL_DEFAULT } from '../utils/finanzas';

/**
 * Admin: prórroga, cargo por mora y/o perdón de saldo.
 * También corrige plazo base / semanas de prórroga mal marcadas.
 */
export default function ModalNegociacionCredito({
  visible,
  prestamo,
  onClose,
  onAplicar,
  onCorregirPlazo,
  aplicando = false,
}) {
  const [semanasExtra, setSemanasExtra] = useState('4');
  const [montoMora, setMontoMora] = useState('');
  const [nuevoSaldo, setNuevoSaldo] = useState('');
  const [comentario, setComentario] = useState('');
  const [plazoBase, setPlazoBase] = useState('');
  const [semanasProrrogaCorr, setSemanasProrrogaCorr] = useState('');
  const [recalcularCuota, setRecalcularCuota] = useState(true);
  const [recalcularInteres, setRecalcularInteres] = useState(true);

  const plazoTotalActual = Number(prestamo?.plazo_semanas) || 0;
  const semProrrogaActual = Number(prestamo?.semanas_prorroga_total) || 0;
  const plazoBaseActual = Math.max(1, plazoTotalActual - semProrrogaActual);

  useEffect(() => {
    if (visible && prestamo) {
      setSemanasExtra(prestamo.vencido ? '4' : '4');
      setMontoMora('');
      setNuevoSaldo('');
      setComentario('');
      setPlazoBase(String(plazoBaseActual));
      setSemanasProrrogaCorr(String(semProrrogaActual));
      setRecalcularCuota(true);
      setRecalcularInteres(true);
    }
  }, [visible, prestamo?.id, plazoBaseActual, semProrrogaActual]);

  const situacion = useMemo(
    () => (prestamo ? resumirSituacionProrroga(prestamo) : null),
    [prestamo]
  );

  const saldoActual = Number(prestamo?.saldo_pendiente) || 0;
  const extra = parseInt(semanasExtra, 10) || 0;
  const mora =
    montoMora.trim() === '' ? 0 : Number(Number(montoMora).toFixed(2));
  const saldoTrasMora = Number((saldoActual + (Number.isFinite(mora) && mora > 0 ? mora : 0)).toFixed(2));
  const saldoNegociado = nuevoSaldo.trim() === '' ? null : Number(nuevoSaldo);
  const perdon =
    saldoNegociado != null &&
    Number.isFinite(saldoNegociado) &&
    saldoNegociado < saldoTrasMora - 0.001
      ? Number((saldoTrasMora - saldoNegociado).toFixed(2))
      : 0;
  const saldoFinalPreview =
    perdon > 0
      ? Number(saldoNegociado.toFixed(2))
      : saldoTrasMora;

  const previewProrrogaCalc = useMemo(() => {
    if (!prestamo || extra < 1) return null;
    return previewProrroga(prestamo, extra);
  }, [prestamo, extra]);

  const baseCorr = parseInt(plazoBase, 10) || 0;
  const prorrogaCorr = parseInt(semanasProrrogaCorr, 10);
  const prorrogaCorrOk = Number.isFinite(prorrogaCorr) && prorrogaCorr >= 0 ? prorrogaCorr : 0;
  const totalCorr = baseCorr > 0 ? baseCorr + prorrogaCorrOk : 0;
  const capital = Number(prestamo?.monto_desembolsado) || 0;
  const totalPagarActual = Number(prestamo?.monto_total_pagar) || 0;
  const previewInteres = useMemo(() => {
    if (!recalcularInteres || baseCorr < 1 || capital <= 0) return null;
    return calcularCreditoConProrroga(
      capital,
      baseCorr,
      prorrogaCorrOk,
      prestamo?.dias_de_cobro || ['LUNES'],
      TASA_MENSUAL_DEFAULT
    );
  }, [recalcularInteres, baseCorr, prorrogaCorrOk, capital, prestamo?.dias_de_cobro]);
  const totalPagarCorr = previewInteres?.montoTotalPagar ?? totalPagarActual;
  const cuotaCorrPreview =
    recalcularCuota && totalCorr > 0 && totalPagarCorr > 0
      ? Number((totalPagarCorr / totalCorr).toFixed(2))
      : Number(prestamo?.cuota_semanal_base) || 0;

  if (!prestamo) return null;

  const confirmar = async () => {
    const body = {
      prestamo_id: prestamo.id,
      comentario: comentario.trim() || undefined,
    };
    if (extra >= 1) body.semanas_extra = extra;
    if (Number.isFinite(mora) && mora > 0) body.monto_mora = mora;
    if (perdon > 0) body.nuevo_saldo = Number(saldoNegociado.toFixed(2));

    if (!(body.semanas_extra >= 1) && body.nuevo_saldo == null && !(body.monto_mora > 0)) {
      return Alert.alert(
        'Negociación incompleta',
        'Indique semanas de prórroga, un cargo por mora y/o un nuevo saldo menor (perdón).'
      );
    }
    if (montoMora.trim() !== '' && (!Number.isFinite(mora) || mora < 0)) {
      return Alert.alert('Mora inválida', 'El cargo por mora debe ser un monto válido (≥ 0).');
    }
    if (saldoNegociado != null && (!Number.isFinite(saldoNegociado) || saldoNegociado < 0)) {
      return Alert.alert('Saldo inválido', 'El nuevo saldo debe ser un número válido.');
    }
    if (nuevoSaldo.trim() !== '' && perdon <= 0) {
      return Alert.alert(
        'Saldo inválido',
        `Para perdonar, el nuevo saldo debe ser menor a ${fmt(saldoTrasMora)}${
          mora > 0 ? ' (saldo actual + mora)' : ''
        }.`
      );
    }

    const partes = [];
    if (body.monto_mora > 0) partes.push(`mora +${fmt(body.monto_mora)}`);
    if (perdon > 0) partes.push(`perdonar ${fmt(perdon)}`);
    if (extra >= 1) partes.push(`prórroga ${extra} sem.`);
    Alert.alert(
      'Confirmar negociación',
      `¿Aplicar ${partes.join(' y ')}?\nSaldo final ≈ ${fmt(saldoFinalPreview)}`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Aplicar',
          onPress: () => onAplicar?.(body),
        },
      ]
    );
  };

  const confirmarCorreccion = () => {
    if (!onCorregirPlazo) return;
    if (baseCorr < 1) {
      return Alert.alert('Plazo base', 'Indique semanas base (≥ 1).');
    }
    if (prorrogaCorrOk < 0 || !Number.isFinite(parseInt(semanasProrrogaCorr, 10))) {
      return Alert.alert('Prórroga', 'Indique semanas de prórroga (0 o más).');
    }
    const interesLine = previewInteres
      ? `Interés global ${(previewInteres.tasaInteresAplicada * 100).toFixed(1)}%` +
        ` (C$ ${previewInteres.interesTotal.toFixed(2)}) · total ${fmt(previewInteres.montoTotalPagar)}\n`
      : 'Interés global sin cambiar.\n';
    Alert.alert(
      'Corregir plazo',
      `Base ${baseCorr} + prórroga ${prorrogaCorrOk} = ${totalCorr} sem.\n` +
        interesLine +
        `Cuota ${recalcularCuota ? `recalculada ≈ ${fmt(cuotaCorrPreview)}` : 'sin cambiar'}.\n\n` +
        'Se reemplaza el historial de prórrogas con semanas extra.',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Corregir',
          onPress: () =>
            onCorregirPlazo?.({
              prestamo_id: prestamo.id,
              plazo_base: baseCorr,
              semanas_prorroga: prorrogaCorrOk,
              recalcular_cuota: recalcularCuota,
              recalcular_interes: recalcularInteres,
              comentario: comentario.trim() || undefined,
            }),
        },
      ]
    );
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={styles.titulo}>Negociación / prórroga</Text>
              <Text style={styles.sub}>{prestamo.nombre_completo}</Text>
            </View>
            <TouchableOpacity onPress={onClose} hitSlop={12}>
              <FaIcon name="times" size={22} color={COLORS.textMuted} />
            </TouchableOpacity>
          </View>

          <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <View style={styles.bloque}>
              <Text style={styles.bloqueTitulo}>Situación</Text>
              {situacion?.vencido ? (
                <Text style={styles.alerta}>
                  Crédito vencido — puede sumar mora, dar más tiempo (prórroga) y/o perdonar parte
                  del saldo.
                </Text>
              ) : (
                <Text style={styles.hint}>
                  Prórroga = más semanas (misma cuota). Mora = suma al saldo. Perdón = baja el
                  saldo acordado.
                </Text>
              )}
              <Text style={styles.linea}>Saldo pendiente: {fmt(saldoActual)}</Text>
              <Text style={styles.linea}>Cuota semanal: {fmt(situacion?.cuotaSemanal)}</Text>
              <Text style={styles.linea}>
                Por visita ({etiquetaFrecuencia(situacion?.dias)}): {fmt(situacion?.cuotaPorVisita)}
              </Text>
              <Text style={styles.linea}>
                Plazo: {plazoBaseActual} base
                {semProrrogaActual > 0 ? ` + ${semProrrogaActual} prórroga` : ''} = {plazoTotalActual}{' '}
                sem.
              </Text>
              <Text style={styles.linea}>Vencimiento: {situacion?.vencimientoLabel}</Text>
              {Array.isArray(prestamo.historial_prorrogas) && prestamo.historial_prorrogas.length ? (
                <Text style={styles.meta}>
                  Historial: {prestamo.prorrogas_count} registro(s) ·{' '}
                  {prestamo.semanas_prorroga_total || 0} sem. extra
                </Text>
              ) : null}
            </View>

            {onCorregirPlazo ? (
              <View style={styles.bloqueCorr}>
                <Text style={styles.bloqueTitulo}>Corregir plazo base / prórroga</Text>
                <Text style={styles.hint}>
                  Si las semanas base o de prórroga quedaron mal marcadas, ajústelas aquí (no suma
                  otra prórroga: reemplaza el marcado). El interés global se calcula solo con la
                  base (10%/mes × meses); la prórroga no suma interés.
                </Text>
                <Text style={styles.label}>Semanas base</Text>
                <TextInput
                  style={styles.input}
                  keyboardType="numeric"
                  value={plazoBase}
                  onChangeText={setPlazoBase}
                  placeholder={`Actual ${plazoBaseActual}`}
                />
                <Text style={styles.label}>Semanas de prórroga</Text>
                <TextInput
                  style={styles.input}
                  keyboardType="numeric"
                  value={semanasProrrogaCorr}
                  onChangeText={setSemanasProrrogaCorr}
                  placeholder={`Actual ${semProrrogaActual} (0 = sin prórroga)`}
                />
                <TouchableOpacity
                  style={styles.checkRow}
                  onPress={() => setRecalcularInteres((v) => !v)}
                >
                  <FaIcon
                    name={recalcularInteres ? 'check-square' : 'square'}
                    size={18}
                    color={COLORS.primary}
                  />
                  <Text style={styles.checkTxt}>
                    Recalcular interés global según semanas base
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.checkRow}
                  onPress={() => setRecalcularCuota((v) => !v)}
                >
                  <FaIcon
                    name={recalcularCuota ? 'check-square' : 'square'}
                    size={18}
                    color={COLORS.primary}
                  />
                  <Text style={styles.checkTxt}>
                    Recalcular cuota = total ÷ (base + prórroga)
                  </Text>
                </TouchableOpacity>
                {totalCorr > 0 ? (
                  <Text style={styles.previewLine}>
                    Nuevo plazo {totalCorr} sem
                    {previewInteres
                      ? ` · interés ${(previewInteres.tasaInteresAplicada * 100).toFixed(1)}% (C$ ${previewInteres.interesTotal.toFixed(2)}) · total ${fmt(totalPagarCorr)}`
                      : ` · total ${fmt(totalPagarCorr)}`}
                    {' · '}
                    cuota ≈ {fmt(cuotaCorrPreview)}
                  </Text>
                ) : null}
                <PrimaryButton
                  title={aplicando ? 'Corrigiendo…' : 'Corregir plazo'}
                  icon="edit"
                  onPress={confirmarCorreccion}
                  disabled={aplicando}
                />
              </View>
            ) : null}

            <Text style={styles.label}>1. Prórroga — semanas extra (misma cuota)</Text>
            <Text style={styles.hint}>Deje 0 si solo quiere mora o perdonar saldo.</Text>
            <TextInput
              style={styles.input}
              keyboardType="numeric"
              value={semanasExtra}
              onChangeText={setSemanasExtra}
              placeholder="Ej. 4 (o 0)"
            />
            {previewProrrogaCalc && extra >= 1 ? (
              <Text style={styles.previewLine}>
                +{previewProrrogaCalc.visitasAgregadas} visitas · nuevo vencimiento{' '}
                {previewProrrogaCalc.nuevoVencimientoLabel}
              </Text>
            ) : null}

            <Text style={styles.label}>2. Cargo por mora (opcional)</Text>
            <Text style={styles.hint}>
              Suma al saldo y al total a pagar. No genera interés automático: usted decide el monto.
              Vacío = sin mora.
            </Text>
            <TextInput
              style={styles.input}
              keyboardType="decimal-pad"
              value={montoMora}
              onChangeText={setMontoMora}
              placeholder="Ej. 500"
            />
            {mora > 0 && Number.isFinite(mora) ? (
              <Text style={styles.moraTxt}>
                +{fmt(mora)} de mora → saldo {fmt(saldoTrasMora)}
              </Text>
            ) : null}

            <Text style={styles.label}>3. Perdonar / bajar saldo (opcional)</Text>
            <Text style={styles.hint}>
              Nuevo saldo acordado (menor al saldo
              {mora > 0 ? ' después de la mora' : ' actual'}). Vacío = no perdonar.
            </Text>
            <TextInput
              style={styles.input}
              keyboardType="decimal-pad"
              value={nuevoSaldo}
              onChangeText={setNuevoSaldo}
              placeholder={`Máx. ${saldoTrasMora.toFixed(2)} (no perdonar si vacío)`}
            />
            {perdon > 0 ? (
              <Text style={styles.perdonTxt}>
                Se perdonan {fmt(perdon)} → nuevo saldo {fmt(saldoNegociado)}
              </Text>
            ) : null}

            {(mora > 0 || perdon > 0) && (
              <Text style={styles.finalTxt}>Saldo resultante: {fmt(saldoFinalPreview)}</Text>
            )}

            <Text style={styles.label}>Nota / acuerdo (opcional)</Text>
            <TextInput
              style={[styles.input, styles.inputArea]}
              value={comentario}
              onChangeText={setComentario}
              placeholder="Ej. Mora por atraso 3 semanas / acuerdo en campo"
              multiline
            />

            <PrimaryButton
              title={aplicando ? 'Aplicando…' : 'Aplicar negociación'}
              icon="handshake"
              onPress={confirmar}
              color={COLORS.warning}
              disabled={aplicando}
            />
            <TouchableOpacity style={styles.cancelar} onPress={onClose}>
              <Text style={styles.cancelarTxt}>Cancelar</Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: COLORS.bgScreen,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '92%',
    padding: 20,
    paddingBottom: 28,
  },
  header: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: 16, gap: 12 },
  titulo: { fontSize: 18, fontWeight: '800', color: COLORS.text },
  sub: { fontSize: 13, color: COLORS.textMuted, marginTop: 4 },
  bloque: {
    backgroundColor: COLORS.white,
    borderRadius: 14,
    padding: 14,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 6,
  },
  bloqueTitulo: { fontWeight: '800', color: COLORS.primary, marginBottom: 4 },
  alerta: {
    fontSize: 12,
    color: '#9a3412',
    backgroundColor: '#fff7ed',
    padding: 10,
    borderRadius: 8,
    marginBottom: 4,
    lineHeight: 18,
  },
  hint: { fontSize: 12, color: COLORS.textMuted, marginBottom: 8, lineHeight: 18 },
  linea: { fontSize: 14, color: COLORS.text },
  meta: { fontSize: 12, color: COLORS.textMuted, marginTop: 4 },
  label: { fontWeight: '700', color: COLORS.textMuted, marginBottom: 6, marginTop: 4 },
  input: {
    backgroundColor: COLORS.white,
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    fontSize: 16,
    color: COLORS.text,
    marginBottom: 12,
  },
  inputArea: { minHeight: 72, textAlignVertical: 'top' },
  previewLine: { fontSize: 12, color: '#92400e', marginBottom: 12, marginTop: -4 },
  moraTxt: {
    fontSize: 13,
    fontWeight: '700',
    color: '#9a3412',
    marginBottom: 12,
    marginTop: -4,
  },
  perdonTxt: {
    fontSize: 13,
    fontWeight: '700',
    color: '#166534',
    marginBottom: 12,
    marginTop: -4,
  },
  finalTxt: {
    fontSize: 14,
    fontWeight: '800',
    color: COLORS.primary,
    marginBottom: 12,
  },
  cancelar: { alignItems: 'center', paddingVertical: 14 },
  cancelarTxt: { color: COLORS.textMuted, fontWeight: '600' },
  bloqueCorr: {
    backgroundColor: '#f0f9ff',
    borderRadius: 14,
    padding: 14,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#bae6fd',
  },
  checkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 12,
  },
  checkTxt: { flex: 1, fontSize: 13, color: COLORS.text, fontWeight: '600' },
});
