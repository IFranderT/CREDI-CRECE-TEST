import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  Alert,
  RefreshControl,
  ActivityIndicator,
  TextInput,
  Modal,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { RUTAS } from '../../src/utils/navigation';
import {
  adminListRenovacionesRecientes,
  adminListPrestamosNuevosRecientes,
  adminRevertirRenovacion,
  adminCorregirRenovacion,
  adminCorregirPrestamo,
  adminGetCobradores,
} from '../../src/services/adminCloud';
import { useAuthStore } from '../../src/store/useAuthStore';
import { ScreenHeader, PrimaryButton, FaIcon } from '../../src/components/ui';
import SelectorFrecuenciaCobro from '../../src/components/SelectorFrecuenciaCobro';
import {
  FRECUENCIA_DEFAULT,
  parseDiasCobro,
  resolverFrecuenciaCobro,
  TIPO_DIAS_MES,
  TIPO_SEMANAL,
} from '../../src/utils/frecuenciaCobro';
import { calcularCreditoConProrroga } from '../../src/utils/finanzas';
import { COLORS, fmt, SHADOW } from '../../src/constants/theme';

function fechaCorta(v) {
  if (!v) return '—';
  return String(v).slice(0, 10);
}

function num(v) {
  const n = parseFloat(String(v ?? '').replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
}

function parseDiasRaw(raw) {
  try {
    const r = resolverFrecuenciaCobro({ dias_de_cobro: raw, tipo_frecuencia: null });
    if (r.tipo === TIPO_DIAS_MES) {
      return { tipo: TIPO_DIAS_MES, dias: FRECUENCIA_DEFAULT, diasMes: r.diasMes || [15, 30] };
    }
    return {
      tipo: TIPO_SEMANAL,
      dias: r.diasSemana?.length ? r.diasSemana : parseDiasCobro(raw),
      diasMes: [15, 30],
    };
  } catch {
    return { tipo: TIPO_SEMANAL, dias: [...FRECUENCIA_DEFAULT], diasMes: [15, 30] };
  }
}

export default function CorregirRenovacionScreen() {
  const usuario = useAuthStore((s) => s.usuario);
  const [tipoLista, setTipoLista] = useState('renovaciones'); // renovaciones | nuevos
  const [q, setQ] = useState('');
  const [filas, setFilas] = useState([]);
  const [cargando, setCargando] = useState(false);
  const [seleccionado, setSeleccionado] = useState(null);
  const [modo, setModo] = useState('editar'); // editar | revertir (solo renov)
  const [monto, setMonto] = useState('');
  const [plazo, setPlazo] = useState('');
  const [plazoBase, setPlazoBase] = useState('');
  const [semanasProrroga, setSemanasProrroga] = useState('0');
  const [tasaMensual, setTasaMensual] = useState('10');
  const [recibo, setRecibo] = useState('');
  const [motivo, setMotivo] = useState('');
  const [tipoFreq, setTipoFreq] = useState(TIPO_SEMANAL);
  const [diasCobro, setDiasCobro] = useState(FRECUENCIA_DEFAULT);
  const [diasMes, setDiasMes] = useState([15, 30]);
  const [cobradores, setCobradores] = useState([]);
  const [cobradorId, setCobradorId] = useState(null);
  const [procesando, setProcesando] = useState(false);

  const esNuevo = tipoLista === 'nuevos';

  const previewNuevo = useMemo(() => {
    if (!esNuevo) return null;
    const m = num(monto);
    const base = Math.max(1, Math.floor(num(plazoBase)) || 1);
    const pr = Math.max(0, Math.floor(num(semanasProrroga)) || 0);
    if (!(m > 0)) return null;
    try {
      return calcularCreditoConProrroga(m, base, pr, diasCobro, num(tasaMensual) / 100 || 0.1, {
        tipo_frecuencia: tipoFreq,
        dias_mes: diasMes,
      });
    } catch {
      return null;
    }
  }, [esNuevo, monto, plazoBase, semanasProrroga, diasCobro, tasaMensual, tipoFreq, diasMes]);

  const cargar = useCallback(
    async (buscar = q, tipo = tipoLista) => {
      setCargando(true);
      try {
        const params = {
          q: String(buscar || '').trim() || undefined,
          dias: 45,
        };
        const res =
          tipo === 'nuevos'
            ? await adminListPrestamosNuevosRecientes({ ...params, sin_cobros: 1 })
            : await adminListRenovacionesRecientes(params);
        if (res?.success) setFilas(res.data || []);
        else Alert.alert('Error', res?.message || 'No se pudieron cargar créditos');
      } finally {
        setCargando(false);
      }
    },
    [q, tipoLista]
  );

  useFocusEffect(
    useCallback(() => {
      void cargar('', tipoLista);
      void adminGetCobradores()
        .then((r) => {
          if (r?.success) setCobradores(r.data || []);
        })
        .catch(() => {});
    }, [cargar, tipoLista])
  );

  useEffect(() => {
    if (!seleccionado) return;
    setMonto(String(seleccionado.monto_desembolsado ?? ''));
    setRecibo(String(seleccionado.numero_recibo_fisico || ''));
    setTasaMensual('10');
    setMotivo('');
    setModo('editar');
    if (esNuevo) {
      const pr = Math.max(0, Math.floor(Number(seleccionado.semanas_prorroga) || 0));
      const total = Math.max(1, Math.floor(Number(seleccionado.plazo_semanas) || 1));
      const base = Math.max(1, Number(seleccionado.plazo_base) || total - pr);
      setPlazoBase(String(base));
      setSemanasProrroga(String(pr));
      setPlazo(String(total));
      const freq = parseDiasRaw(seleccionado.dias_de_cobro);
      setTipoFreq(freq.tipo);
      setDiasCobro(freq.dias);
      setDiasMes(freq.diasMes);
      setCobradorId(seleccionado.cobrador_id || null);
    } else {
      setPlazo(String(seleccionado.plazo_semanas ?? ''));
    }
  }, [seleccionado, esNuevo]);

  const operador = () => ({
    id: usuario?.id,
    nombre: usuario?.nombre_completo || usuario?.nombre,
  });

  const guardarCorreccionRenov = () => {
    if (!seleccionado?.prestamo_nuevo_id || procesando) return;
    const m = num(monto);
    const p = Math.floor(num(plazo));
    const pr = Math.max(0, Math.floor(Number(seleccionado.semanas_prorroga) || 0));
    if (m <= 0) return Alert.alert('Error', 'Ingrese un monto de renovación válido.');
    if (p < 1) return Alert.alert('Error', 'Ingrese un plazo en semanas válido.');
    const plazoTxt =
      pr > 0
        ? `${p} sem total (${Math.max(1, p - pr)}+${pr} prórroga — se conserva)`
        : `${p} semanas`;
    Alert.alert(
      'Guardar corrección',
      `Se actualizará la renovación de ${seleccionado.nombre_completo}:\n\n` +
        `Monto: ${fmt(m)}\nPlazo: ${plazoTxt}\nTasa mensual: ${tasaMensual}%\n\n` +
        `El crédito anterior NO se reabre. La prórroga original NO se borra al corregir monto.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Guardar', onPress: () => void ejecutarCorreccionRenov(m, p) },
      ]
    );
  };

  const ejecutarCorreccionRenov = async (m, p) => {
    setProcesando(true);
    try {
      const res = await adminCorregirRenovacion(seleccionado.prestamo_nuevo_id, {
        monto_desembolsado: m,
        plazo_semanas: p,
        tasa_mensual: num(tasaMensual) || 10,
        numero_recibo_fisico: recibo.trim() || null,
        motivo: motivo.trim() || 'Corrección de monto/plazo de renovación',
        operador: operador(),
      });
      if (res?.success) {
        const d = res.data?.despues || {};
        const pr = Number(d.semanas_prorroga || 0);
        const plazoOk =
          pr > 0 ? `${d.plazo_semanas} sem (${d.plazo_base}+${pr})` : `${d.plazo_semanas} sem`;
        Alert.alert(
          'Renovación corregida',
          `Monto: ${fmt(d.monto_desembolsado)}\n` +
            `Plazo: ${plazoOk}\n` +
            `Total a pagar: ${fmt(d.monto_total_pagar)}\n` +
            `Cuota: ${fmt(d.cuota_semanal_base)}\n` +
            `Saldo: ${fmt(d.saldo_pendiente)}`
        );
        setSeleccionado(null);
        await cargar(q, tipoLista);
      } else {
        Alert.alert('Error', res?.message || 'No se pudo corregir');
      }
    } catch (e) {
      Alert.alert('Error', e?.message || 'No se pudo corregir');
    } finally {
      setProcesando(false);
    }
  };

  const guardarCorreccionNuevo = () => {
    if (!seleccionado?.prestamo_id || procesando) return;
    if (Number(seleccionado.cobros || 0) > 0) {
      return Alert.alert(
        'No se puede corregir',
        'Este crédito nuevo ya tiene cobros. Anúlelos primero en «Abonos del día».'
      );
    }
    const m = num(monto);
    const base = Math.floor(num(plazoBase));
    const pr = Math.max(0, Math.floor(num(semanasProrroga)));
    if (m <= 0) return Alert.alert('Error', 'Ingrese un monto válido.');
    if (base < 1) return Alert.alert('Error', 'Plazo base debe ser ≥ 1 semana.');
    const diasAgenda = tipoFreq === TIPO_DIAS_MES ? diasMes : diasCobro;
    if (!diasAgenda?.length) return Alert.alert('Error', 'Seleccione días de cobro.');
    const prev = previewNuevo;
    Alert.alert(
      'Guardar corrección (crédito nuevo)',
      `${seleccionado.nombre_completo}\n\n` +
        `Monto: ${fmt(m)}\n` +
        `Plazo: ${base}+${pr} = ${base + pr} sem\n` +
        `Total: ${fmt(prev?.montoTotalPagar)}\n` +
        `Cuota: ${fmt(prev?.cuotaSemanalBase)}\n` +
        `Solo sin cobros. Interés sobre base (prórroga sin interés extra).`,
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Guardar', onPress: () => void ejecutarCorreccionNuevo(m, base, pr) },
      ]
    );
  };

  const ejecutarCorreccionNuevo = async (m, base, pr) => {
    setProcesando(true);
    try {
      const res = await adminCorregirPrestamo(seleccionado.prestamo_id, {
        monto_desembolsado: m,
        plazo_base: base,
        semanas_prorroga: pr,
        tasa_mensual: num(tasaMensual) || 10,
        numero_recibo_fisico: recibo.trim() || null,
        dias_de_cobro: tipoFreq === TIPO_DIAS_MES ? diasMes : diasCobro,
        tipo_frecuencia: tipoFreq,
        dias_mes: tipoFreq === TIPO_DIAS_MES ? diasMes : undefined,
        cobrador_id: cobradorId || null,
        motivo: motivo.trim() || 'Corrección de crédito nuevo',
        operador: operador(),
      });
      if (res?.success) {
        const d = res.data?.despues || {};
        Alert.alert(
          'Crédito corregido',
          `Monto: ${fmt(d.monto_desembolsado)}\n` +
            `Plazo: ${d.plazo_base}+${d.semanas_prorroga} = ${d.plazo_semanas} sem\n` +
            `Total: ${fmt(d.monto_total_pagar)}\n` +
            `Cuota: ${fmt(d.cuota_semanal_base)}\n` +
            `Saldo: ${fmt(d.saldo_pendiente)}`
        );
        setSeleccionado(null);
        await cargar(q, tipoLista);
      } else {
        Alert.alert('Error', res?.message || 'No se pudo corregir');
      }
    } catch (e) {
      Alert.alert('Error', e?.message || 'No se pudo corregir');
    } finally {
      setProcesando(false);
    }
  };

  const confirmarRevertir = () => {
    if (!seleccionado?.prestamo_nuevo_id || procesando) return;
    const cobros = Number(seleccionado.cobros_nuevo || 0);
    if (cobros > 0) {
      Alert.alert(
        'No se puede revertir',
        `Este crédito nuevo ya tiene ${cobros} cobro(s). Anule esos abonos primero en «Abonos del día», o use «Corregir monto/plazo» si solo hay que ajustar cifras.`
      );
      return;
    }
    Alert.alert(
      'Revertir renovación',
      `Se ANULA toda la renovación de ${seleccionado.nombre_completo}.\n\n` +
        `• Crédito nuevo: se elimina\n` +
        `• Crédito anterior: vuelve a Activo\n` +
        `• Pago de cierre por renovación: se anula\n\n¿Continuar?`,
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Revertir', style: 'destructive', onPress: () => void ejecutarRevertir() },
      ]
    );
  };

  const ejecutarRevertir = async () => {
    setProcesando(true);
    try {
      const res = await adminRevertirRenovacion(seleccionado.prestamo_nuevo_id, {
        motivo: motivo.trim() || 'Corrección operativa: renovación mal aplicada',
        operador: operador(),
      });
      if (res?.success) {
        Alert.alert(
          'Renovación revertida',
          `Saldo restaurado: ${fmt(res.data?.saldo_anterior_restaurado)}`
        );
        setSeleccionado(null);
        await cargar(q, tipoLista);
      } else {
        Alert.alert('Error', res?.message || 'No se pudo revertir');
      }
    } catch (e) {
      Alert.alert('Error', e?.message || 'No se pudo revertir');
    } finally {
      setProcesando(false);
    }
  };

  const renderItem = ({ item }) => {
    if (esNuevo) {
      const pr = Math.max(0, Math.floor(Number(item.semanas_prorroga) || 0));
      const plazoTotal = Math.max(1, Number(item.plazo_semanas) || 1);
      const base = Math.max(1, Number(item.plazo_base) || plazoTotal - pr);
      const plazoTxt = pr > 0 ? `${plazoTotal} sem (${base}+${pr})` : `${plazoTotal} sem`;
      return (
        <TouchableOpacity style={styles.card} onPress={() => setSeleccionado(item)} activeOpacity={0.85}>
          <View style={styles.cardTop}>
            <Text style={styles.nombre}>{item.nombre_completo}</Text>
            <Text style={styles.codigo}>{item.cliente_id}</Text>
          </View>
          <Text style={styles.meta}>
            {fechaCorta(item.fecha_desembolso)} · Recibo {item.numero_recibo_fisico || '—'} ·{' '}
            {item.cobrador}
          </Text>
          <Text style={styles.line}>
            Monto {fmt(item.monto_desembolsado)} · Total {fmt(item.monto_total_pagar)} · {plazoTxt}
          </Text>
          <Text style={styles.ok}>Sin cobros — se puede corregir monto, plazo, días y cobrador</Text>
        </TouchableOpacity>
      );
    }

    const cobros = Number(item.cobros_nuevo || 0);
    const pr = Math.max(0, Math.floor(Number(item.semanas_prorroga) || 0));
    const plazoTotal = Math.max(1, Number(item.plazo_semanas) || 1);
    const plazoTxt =
      pr > 0 ? `${plazoTotal} sem (${Math.max(1, plazoTotal - pr)}+${pr})` : `${plazoTotal} sem`;
    return (
      <TouchableOpacity style={styles.card} onPress={() => setSeleccionado(item)} activeOpacity={0.85}>
        <View style={styles.cardTop}>
          <Text style={styles.nombre}>{item.nombre_completo}</Text>
          <Text style={styles.codigo}>{item.cliente_id}</Text>
        </View>
        <Text style={styles.meta}>
          {fechaCorta(item.fecha_desembolso || item.fecha_renovacion)} · Recibo{' '}
          {item.numero_recibo_fisico || '—'} · {item.cobrador}
        </Text>
        <Text style={styles.line}>
          Monto {fmt(item.monto_desembolsado)} · Total {fmt(item.monto_total_pagar)} · {plazoTxt} ·
          Cuota {fmt(item.monto_total_pagar / plazoTotal)}
        </Text>
        <Text style={styles.line}>
          Saldo cerrado en renovación: {fmt(item.saldo_pendiente_anterior)}
        </Text>
        {cobros > 0 ? (
          <Text style={styles.warn}>
            {cobros} cobro(s) en el nuevo — se puede corregir monto/plazo; revertir solo si anula cobros
          </Text>
        ) : (
          <Text style={styles.ok}>Sin cobros en el nuevo — puede corregir o revertir</Text>
        )}
      </TouchableOpacity>
    );
  };

  const keyExtractor = (item) =>
    esNuevo ? item.prestamo_id : item.prestamo_nuevo_id;

  return (
    <SafeAreaView style={styles.safe}>
      <FlatList
        data={filas}
        keyExtractor={keyExtractor}
        renderItem={renderItem}
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl refreshing={cargando} onRefresh={() => cargar(q, tipoLista)} />
        }
        ListHeaderComponent={
          <>
            <ScreenHeader
              titulo="Corregir crédito"
              subtitulo="Renovaciones o créditos nuevos (sin cobros)"
              backTo={RUTAS.adminHome}
            />
            <View style={styles.tabs}>
              <TouchableOpacity
                style={[styles.tab, tipoLista === 'renovaciones' && styles.tabOn]}
                onPress={() => {
                  setTipoLista('renovaciones');
                  setSeleccionado(null);
                  void cargar(q, 'renovaciones');
                }}
              >
                <Text style={[styles.tabTxt, tipoLista === 'renovaciones' && styles.tabTxtOn]}>
                  Renovaciones
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.tab, tipoLista === 'nuevos' && styles.tabOn]}
                onPress={() => {
                  setTipoLista('nuevos');
                  setSeleccionado(null);
                  void cargar(q, 'nuevos');
                }}
              >
                <Text style={[styles.tabTxt, tipoLista === 'nuevos' && styles.tabTxtOn]}>
                  Créditos nuevos
                </Text>
              </TouchableOpacity>
            </View>
            <Text style={styles.info}>
              {esNuevo
                ? 'Solo créditos nuevos sin ningún cobro. Puede corregir monto, semanas base, prórroga, días de cobro, cobrador y recibo.'
                : 'Use «Corregir» si la renovación es del cliente correcto pero falló el monto o el plazo (la prórroga se conserva). Use «Revertir» solo si se aplicó al cliente equivocado.'}
            </Text>
            <View style={styles.searchRow}>
              <TextInput
                style={[styles.input, { flex: 1, marginBottom: 0 }]}
                value={q}
                onChangeText={setQ}
                placeholder="CC-44, nombre o recibo"
                placeholderTextColor="#94a3b8"
                autoCapitalize="characters"
                returnKeyType="search"
                onSubmitEditing={() => cargar(q, tipoLista)}
              />
              <TouchableOpacity style={styles.btnBuscar} onPress={() => cargar(q, tipoLista)}>
                <FaIcon name="search" size={16} color="#fff" />
              </TouchableOpacity>
            </View>
            {cargando && !filas.length ? (
              <ActivityIndicator color={COLORS.primary} style={{ marginVertical: 24 }} />
            ) : null}
            {!cargando && !filas.length ? (
              <Text style={styles.vacio}>
                {esNuevo
                  ? 'No hay créditos nuevos recientes sin cobros.'
                  : 'No hay renovaciones recientes para mostrar.'}
              </Text>
            ) : null}
          </>
        }
      />

      <Modal
        visible={!!seleccionado}
        transparent
        animationType="slide"
        onRequestClose={() => setSeleccionado(null)}
      >
        <KeyboardAvoidingView
          style={styles.modalWrap}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={styles.modalCard}>
            <ScrollView keyboardShouldPersistTaps="handled">
              <Text style={styles.modalTitulo}>{seleccionado?.nombre_completo}</Text>
              <Text style={styles.meta}>
                {seleccionado?.cliente_id} · Recibo {seleccionado?.numero_recibo_fisico || '—'}
              </Text>

              {!esNuevo ? (
                <View style={styles.tabs}>
                  <TouchableOpacity
                    style={[styles.tab, modo === 'editar' && styles.tabOn]}
                    onPress={() => setModo('editar')}
                  >
                    <Text style={[styles.tabTxt, modo === 'editar' && styles.tabTxtOn]}>
                      Corregir monto/plazo
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.tab, modo === 'revertir' && styles.tabOnDanger]}
                    onPress={() => setModo('revertir')}
                  >
                    <Text style={[styles.tabTxt, modo === 'revertir' && styles.tabTxtOn]}>
                      Revertir todo
                    </Text>
                  </TouchableOpacity>
                </View>
              ) : null}

              {esNuevo || modo === 'editar' ? (
                <>
                  <Text style={styles.label}>Monto desembolso (C$)</Text>
                  <TextInput
                    style={styles.input}
                    value={monto}
                    onChangeText={setMonto}
                    keyboardType="decimal-pad"
                    placeholder="7000"
                    placeholderTextColor="#94a3b8"
                  />

                  {esNuevo ? (
                    <>
                      <Text style={styles.label}>Plazo base (semanas con interés)</Text>
                      <TextInput
                        style={styles.input}
                        value={plazoBase}
                        onChangeText={setPlazoBase}
                        keyboardType="number-pad"
                        placeholder="20"
                        placeholderTextColor="#94a3b8"
                      />
                      <Text style={styles.label}>Semanas prórroga (sin interés extra)</Text>
                      <TextInput
                        style={styles.input}
                        value={semanasProrroga}
                        onChangeText={setSemanasProrroga}
                        keyboardType="number-pad"
                        placeholder="4"
                        placeholderTextColor="#94a3b8"
                      />
                      {previewNuevo ? (
                        <Text style={styles.ok}>
                          Total {fmt(previewNuevo.montoTotalPagar)} · Cuota{' '}
                          {fmt(previewNuevo.cuotaSemanalBase)} ·{' '}
                          {previewNuevo.plazoBaseSemanas}+{previewNuevo.semanasProrroga} sem
                        </Text>
                      ) : null}
                      <SelectorFrecuenciaCobro
                        tipo={tipoFreq}
                        dias={diasCobro}
                        diasMes={diasMes}
                        fechaDesembolso={seleccionado?.fecha_desembolso}
                        onChange={(next) => {
                          setTipoFreq(next.tipo);
                          setDiasCobro(next.dias || FRECUENCIA_DEFAULT);
                          setDiasMes(next.diasMes || [15, 30]);
                        }}
                        style={{ marginTop: 8, marginBottom: 4 }}
                      />
                      <Text style={styles.label}>Cobrador / ruta</Text>
                      <View style={styles.cobRow}>
                        {cobradores.map((c) => (
                          <TouchableOpacity
                            key={c.id}
                            style={[
                              styles.cobChip,
                              cobradorId === c.id && styles.cobChipOn,
                            ]}
                            onPress={() => setCobradorId(c.id)}
                          >
                            <Text
                              style={[
                                styles.cobChipTxt,
                                cobradorId === c.id && styles.cobChipTxtOn,
                              ]}
                            >
                              {c.nombre_completo}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    </>
                  ) : (
                    <>
                      {Number(seleccionado?.semanas_prorroga) > 0 ? (
                        <Text style={styles.ok}>
                          Prórroga vigente: +{Math.floor(Number(seleccionado.semanas_prorroga))}{' '}
                          sem (se conserva). Plazo abajo = total.
                        </Text>
                      ) : null}
                      <Text style={styles.label}>Plazo total (semanas, incluye prórroga)</Text>
                      <TextInput
                        style={styles.input}
                        value={plazo}
                        onChangeText={setPlazo}
                        keyboardType="number-pad"
                        placeholder="24"
                        placeholderTextColor="#94a3b8"
                      />
                    </>
                  )}

                  <Text style={styles.label}>Tasa mensual (%)</Text>
                  <TextInput
                    style={styles.input}
                    value={tasaMensual}
                    onChangeText={setTasaMensual}
                    keyboardType="decimal-pad"
                    placeholder="10"
                    placeholderTextColor="#94a3b8"
                  />
                  <Text style={styles.label}>Recibo físico</Text>
                  <TextInput
                    style={styles.input}
                    value={recibo}
                    onChangeText={setRecibo}
                    placeholder="2207"
                    placeholderTextColor="#94a3b8"
                  />
                  <Text style={styles.label}>Motivo</Text>
                  <TextInput
                    style={[styles.input, styles.motivo]}
                    value={motivo}
                    onChangeText={setMotivo}
                    placeholder={
                      esNuevo
                        ? 'Ej. Monto mal capturado; debía ser 8000 con 20+4'
                        : 'Ej. Plazo mal capturado; debía ser 16 semanas'
                    }
                    placeholderTextColor="#94a3b8"
                    multiline
                  />
                  <PrimaryButton
                    title={procesando ? 'Guardando...' : 'Guardar corrección'}
                    icon="save"
                    onPress={esNuevo ? guardarCorreccionNuevo : guardarCorreccionRenov}
                    disabled={procesando}
                  />
                </>
              ) : (
                <>
                  <Text style={styles.warnBox}>
                    Esto deshace la renovación completa: elimina el crédito nuevo y reactiva el
                    anterior. Si solo se equivocó el monto o el plazo, use la pestaña «Corregir
                    monto/plazo».
                  </Text>
                  <Text style={styles.label}>Motivo</Text>
                  <TextInput
                    style={[styles.input, styles.motivo]}
                    value={motivo}
                    onChangeText={setMotivo}
                    placeholder="Ej. Renovación aplicada al cliente equivocado"
                    placeholderTextColor="#94a3b8"
                    multiline
                  />
                  <PrimaryButton
                    title={procesando ? 'Revirtiendo...' : 'Confirmar reversión'}
                    icon="undo"
                    onPress={confirmarRevertir}
                    disabled={procesando}
                  />
                </>
              )}

              <TouchableOpacity style={styles.cancel} onPress={() => setSeleccionado(null)}>
                <Text style={styles.cancelTxt}>Cerrar</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#f8fafc' },
  content: { padding: 16, paddingBottom: 40 },
  info: { color: '#475569', fontSize: 13, lineHeight: 18, marginBottom: 12 },
  searchRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  input: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: '#0f172a',
    fontSize: 15,
    marginBottom: 4,
  },
  btnBuscar: {
    backgroundColor: COLORS.primary,
    borderRadius: 10,
    paddingHorizontal: 16,
    justifyContent: 'center',
    ...SHADOW,
  },
  card: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    ...SHADOW,
  },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  nombre: { flex: 1, fontWeight: '700', color: '#0f172a', fontSize: 15 },
  codigo: { color: COLORS.primary, fontWeight: '700' },
  meta: { color: '#64748b', fontSize: 12, marginTop: 4 },
  line: { color: '#334155', fontSize: 13, marginTop: 4 },
  ok: { color: '#059669', fontSize: 12, marginTop: 6, fontWeight: '600' },
  warn: { color: '#c2410c', fontSize: 12, marginTop: 6, fontWeight: '600' },
  vacio: { textAlign: 'center', color: '#94a3b8', marginTop: 24 },
  modalWrap: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.45)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    padding: 20,
    paddingBottom: 28,
    maxHeight: '92%',
  },
  modalTitulo: { fontSize: 17, fontWeight: '800', color: '#0f172a' },
  tabs: { flexDirection: 'row', gap: 8, marginTop: 14, marginBottom: 10 },
  tab: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
  },
  tabOn: { backgroundColor: '#dbeafe' },
  tabOnDanger: { backgroundColor: '#ffedd5' },
  tabTxt: { fontSize: 12, fontWeight: '700', color: '#64748b', textAlign: 'center' },
  tabTxtOn: { color: '#0f172a' },
  label: { marginTop: 10, marginBottom: 4, color: '#475569', fontWeight: '600', fontSize: 13 },
  motivo: { minHeight: 64, textAlignVertical: 'top' },
  warnBox: {
    backgroundColor: '#fff7ed',
    borderColor: '#fdba74',
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    color: '#9a3412',
    fontSize: 13,
    lineHeight: 18,
    marginBottom: 8,
  },
  cobRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 8 },
  cobChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: '#f1f5f9',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  cobChipOn: { backgroundColor: '#dbeafe', borderColor: '#93c5fd' },
  cobChipTxt: { fontSize: 12, fontWeight: '600', color: '#64748b' },
  cobChipTxtOn: { color: '#0f172a' },
  cancel: { alignItems: 'center', paddingVertical: 14 },
  cancelTxt: { color: '#64748b', fontWeight: '600' },
});
