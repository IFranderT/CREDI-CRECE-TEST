import React, { useCallback, useEffect, useState } from 'react';

import { View, Text, StyleSheet, TextInput, TouchableOpacity, Alert, ScrollView } from 'react-native';

import { SafeAreaView } from 'react-native-safe-area-context';

import { goBackOr, RUTAS } from '../../src/utils/navigation';

import { generarId } from '../../src/utils/id';

import {
  procesarRenovacion,
  parseTasaMensualInput,
  resumenTasaMensual,
  liquidacionRenovacion,
  generarAgendaDeCobro,
} from '../../src/utils/finanzas';

import { useParametrosFinancieros } from '../../src/hooks/useParametrosFinancieros';

import { FRECUENCIA_DEFAULT } from '../../src/utils/frecuenciaCobro';

import CampoTasaEditable from '../../src/components/CampoTasaEditable';
import SelectorClasificacionCredito from '../../src/components/SelectorClasificacionCredito';
import { normalizarClasificacionCredito, tasaMensualSugerida } from '../../src/utils/clasificacionCliente';

import { adminGetPrestamos, adminRenovacion } from '../../src/services/adminCloud';

import { notificarCreditoAprobado } from '../../src/services/notificaciones';

import { mensajeCreditoAprobadoCliente } from '../../src/utils/documentoDesembolso';

import { calcularFechasPrestamo } from '../../src/utils/prestamoFechas';

import ModalDocumentoCredito from '../../src/components/ModalDocumentoCredito';
import SelectorFechaOperacion from '../../src/components/SelectorFechaOperacion';

import { ScreenHeader, PrimaryButton } from '../../src/components/ui';

import { COLORS, fmt } from '../../src/constants/theme';
import { useLimpiarSimulacionAlSalir } from '../../src/hooks/useLimpiarSimulacionAlSalir';
import { useAuthStore } from '../../src/store/useAuthStore';
import { hoyCalendarioISO } from '../../src/utils/diasCobro';

export default function AprobacionesScreen() {
  const { usuario } = useAuthStore();
  const { listo: finListo } = useParametrosFinancieros();

  const [prestamos, setPrestamos] = useState([]);

  const [seleccionado, setSeleccionado] = useState(null);

  const [nuevoDesembolso, setNuevoDesembolso] = useState('5000');
  const [fechaOperacion, setFechaOperacion] = useState(() => hoyCalendarioISO());

  const [plazoBase, setPlazoBase] = useState('16');


  const [tasaMensualPct, setTasaMensualPct] = useState('10');
  const [clasificacionCredito, setClasificacionCredito] = useState('C');

  const [diasCobro] = useState(FRECUENCIA_DEFAULT);

  const [resultado, setResultado] = useState(null);

  const [docModal, setDocModal] = useState({ visible: false, documento: null, prestamoId: null, telefono: null });
  const [procesando, setProcesando] = useState(false);



  const plazoBaseNum = parseInt(plazoBase, 10) || 0;

  const prorrogaNum = 0;

  const plazoTotalNum = plazoBaseNum;

  const limpiarSimulacion = useCallback(() => setResultado(null), []);
  useLimpiarSimulacionAlSalir(limpiarSimulacion, [seleccionado?.id]);

  const resumenTasa = resumenTasaMensual(plazoBaseNum, tasaMensualPct);



  useEffect(() => {

    adminGetPrestamos().then((r) => {

      if (r.success) setPrestamos(r.data);

    });

  }, []);



  useEffect(() => {
    const clase = normalizarClasificacionCredito(seleccionado?.clasificacion_credito) || 'C';
    setClasificacionCredito(clase);
    setTasaMensualPct(String(tasaMensualSugerida(clase)));
    setResultado(null);
  }, [seleccionado?.id, seleccionado?.clasificacion_credito]);



  const calcular = () => {

    if (!seleccionado) return Alert.alert('Seleccione prestamo');

    const ps = parseInt(plazoBase, 10);

    const pr = 0;

    if (!ps) return Alert.alert('Ingrese semanas base');

    try {

      setResultado(

        procesarRenovacion(

          seleccionado.saldo_pendiente,

          parseFloat(nuevoDesembolso),

          ps,

          parseTasaMensualInput(tasaMensualPct),

          diasCobro,

          pr

        )

      );

    } catch (e) {

      Alert.alert('Error', e.message || 'No se pudo calcular');

    }

  };



  const aprobar = () => {
    if (!seleccionado || !resultado || procesando) return;
    const liq =
      resultado.liquidacion ||
      liquidacionRenovacion(resultado.saldoPendienteAnterior, resultado.nuevaBaseNominal);
    Alert.alert(
      'Confirmar renovación',
      `${liq.mensajeConfirmacion}\n\nEl crédito anterior queda pagado. El nuevo total será ${fmt(resultado.nuevoMontoTotalAPagar)}.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Confirmar', onPress: () => { void ejecutarAprobacion(); } },
      ]
    );
  };

  const ejecutarAprobacion = async () => {
    if (!seleccionado || !resultado || procesando) return;
    const npId = generarId();
    const hoy = fechaOperacion || hoyCalendarioISO();
    const ps = parseInt(plazoBase, 10);

    const pr = 0;

    const plazoTotal = ps;

    const liq =
      resultado.liquidacion ||
      (typeof liquidacionRenovacion === 'function'
        ? liquidacionRenovacion(resultado.saldoPendienteAnterior, resultado.nuevaBaseNominal)
        : { mensajeConfirmacion: 'Confirme la renovación.', mensajeExito: 'Renovación registrada.' });
    let agenda = [];
    try {
      if (typeof generarAgendaDeCobro === 'function') {
        agenda = generarAgendaDeCobro(
          hoy,
          plazoTotal,
          diasCobro,
          resultado.cuotaPorDiaDeCobro ??
            Number((resultado.nuevaCuotaSemanal / (diasCobro.length || 1)).toFixed(2))
        );
      }
    } catch {
      agenda = [];
    }

    setProcesando(true);
    try {
    const res = await adminRenovacion({
      prestamo_anterior_id: seleccionado.id,
      operador: usuario?.id
        ? { id: usuario.id, nombre: usuario.nombre || usuario.nombre_completo }
        : null,
      nuevo_prestamo: {
        id: npId,
        cliente_id: seleccionado.cliente_id,
        monto_desembolsado: resultado.nuevaBaseNominal,
        plazo_semanas: plazoTotal,
        plazo_base_semanas: ps,
        semanas_prorroga: pr,
        tasa_interes_aplicada: resultado.tasaInteresAplicada,
        cuota_semanal_base: resultado.nuevaCuotaSemanal,
        monto_total_pagar: resultado.nuevoMontoTotalAPagar,
        saldo_pendiente: resultado.nuevoMontoTotalAPagar,
        dias_de_cobro: diasCobro,
        clasificacion_credito: clasificacionCredito,
        fecha_desembolso: hoy,
        cobrador_registro_id: usuario?.id || null,
        cobrador_entrega_id: usuario?.id || null,
      },
      log: {
        id: generarId(),
        saldo_pendiente_anterior: resultado.saldoPendienteAnterior,
        nuevo_desembolso: resultado.nuevaBaseNominal,
        base_nominal: resultado.nuevaBaseNominal,
        tasa_aplicada: resultado.tasaInteresAplicada,
        monto_total_a_pagar: resultado.nuevoMontoTotalAPagar,
        cuota_semanal: resultado.nuevaCuotaSemanal,
        plazo_semanas: plazoTotal,
        semanas_prorroga: pr,
        efectivo_entregar: resultado.efectivoAEntregarAlCliente,
      },
    });



    if (res.success) {

      const fechas = calcularFechasPrestamo({

        fecha_desembolso: hoy,

        plazo_semanas: plazoTotal,

        dias_de_cobro: diasCobro,

      });

      const msgCliente = mensajeCreditoAprobadoCliente({

        tipo: 'renovacion',

        nombreCliente: seleccionado.nombre_completo,

        fechaDesembolso: hoy,

        montoDesembolso: parseFloat(nuevoDesembolso),

        plazoSemanas: plazoTotal,

        cuotaSemanal: resultado.nuevaCuotaSemanal,

        cuotaPorDia: resultado.cuotaPorDiaDeCobro,

        montoTotalPagar: resultado.nuevoMontoTotalAPagar,

        diasCobro,

        agenda,

        fechaVencimiento: fechas.fechaVencimiento,

      });

      const telefonoWa = res.cliente_whatsapp?.telefono || seleccionado.telefono;

      void notificarCreditoAprobado({

        nombreCliente: seleccionado.nombre_completo,

        mensaje: msgCliente,

        telefono: telefonoWa,

        clienteId: seleccionado.cliente_id,

      });



      const documento = {

        tipo: 'renovacion',

        clienteNombre: seleccionado.nombre_completo,

        codigo_cliente: String(seleccionado.id ?? seleccionado.cliente_id ?? ''),

        cliente_id: String(seleccionado.id ?? seleccionado.cliente_id ?? ''),

        cedula: seleccionado.cedula,

        fechaDesembolso: hoy,

        saldoAnterior: resultado.saldoPendienteAnterior,

        nuevoDesembolso: resultado.nuevaBaseNominal,

        montoDesembolso: resultado.nuevaBaseNominal,

        baseNominal: resultado.nuevaBaseNominal,

        plazoSemanas: plazoTotal,

        tasaAplicada: resultado.tasaInteresAplicada,

        tasaMensualPct: resultado.tasaMensualPct,

        tasaGlobalPct: resultado.tasaGlobalPct,

        interesTotal: resultado.interesTotal,

        montoTotalPagar: resultado.nuevoMontoTotalAPagar,

        cuotaSemanal: resultado.nuevaCuotaSemanal,

        efectivoEntregar: resultado.efectivoAEntregarAlCliente,

        pagoSaldoAnterior: resultado.saldoPendienteAnterior,

        fechaVencimiento: fechas.fechaVencimiento,

        ultimoDiaCobroSemana: fechas.ultimoDiaCobroSemana,

        prestamoNuevoId: npId,
        numeroReciboFisico: null,
        cobradorOpero: res.operador_nombre || usuario?.nombre || 'Administrador',
        desembolsadoPorAdmin: true,
        diasCobro,
        cuotaPorDiaDeCobro: resultado.cuotaPorDiaDeCobro,
        agenda,
      };

      setResultado(null);
      setSeleccionado(null);
      adminGetPrestamos().then((r) => {
        if (r.success) setPrestamos(r.data);
      });

      Alert.alert(
        'Renovación lista',
        `Se registró correctamente.\n${liq.mensajeExito}\nNuevo saldo: ${fmt(resultado.nuevoMontoTotalAPagar)}.`,
        [
          {
            text: 'Ver documento',
            onPress: () => {
              setDocModal({
                visible: true,
                documento,
                prestamoId: npId,
                telefono: telefonoWa,
                numeroRecibo: '',
              });
            },
          },
        ]
      );
    } else {
      Alert.alert('No se pudo renovar', res.message || 'Error al registrar en la nube.');
    }
    } catch (e) {
      const msg =
        e?.cause?.message ||
        e?.message ||
        String(e);
      Alert.alert(
        'No se pudo renovar',
        /Call to function/i.test(msg)
          ? 'No se pudo guardar. Cierre la app e intente de nuevo.'
          : msg
      );
    } finally {
      setProcesando(false);
    }
  };



  return (

    <SafeAreaView style={styles.safe}>

      <ScrollView contentContainerStyle={styles.content}>

        <ScreenHeader titulo="Renovaciones" subtitulo="Interés variable · TiDB" backTo={RUTAS.adminHome} />

        {prestamos.map((p) => (

          <TouchableOpacity

            key={p.id}

            style={[styles.card, seleccionado?.id === p.id && styles.sel]}

            onPress={() => {

              setSeleccionado(p);

              setResultado(null);

            }}

          >

            <Text style={styles.nombre}>{p.nombre_completo}</Text>

            <Text style={styles.meta}>Saldo: {fmt(p.saldo_pendiente)}</Text>

          </TouchableOpacity>

        ))}

        <TextInput

          style={styles.input}

          keyboardType="numeric"

          value={nuevoDesembolso}

          onChangeText={(v) => {

            setNuevoDesembolso(v);

            setResultado(null);

          }}

          placeholder="Nuevo desembolso C$"

        />

        <TextInput

          style={styles.input}

          keyboardType="numeric"

          value={plazoBase}

          onChangeText={(v) => {

            setPlazoBase(v);

            setResultado(null);

          }}

          placeholder="Semanas base (interes)"

        />

        {plazoTotalNum > 0 ? (
          <Text style={styles.metaHint}>
            Plazo total: {plazoTotalNum} sem{prorrogaNum > 0 ? ` (${plazoBaseNum}+${prorrogaNum})` : ''}
          </Text>
        ) : null}

        <CampoTasaEditable

          label="Tasa de interés (% mensual)"

          hint="Sobre semanas base: 4 sem = 1 mes (ej. 6 base = 15% global @ 10%/mes)."

          value={tasaMensualPct}

          onChange={(v) => {

            setTasaMensualPct(v);

            setResultado(null);

          }}

          resumenGlobal={plazoBaseNum > 0 ? resumenTasa.etiqueta : null}

        />

        <SelectorClasificacionCredito
          value={clasificacionCredito}
          editable={!normalizarClasificacionCredito(seleccionado?.clasificacion_credito)}
          preguntar={!normalizarClasificacionCredito(seleccionado?.clasificacion_credito)}
          onChange={(clase) => {
            setClasificacionCredito(clase);
            setTasaMensualPct(String(tasaMensualSugerida(clase)));
            setResultado(null);
          }}
        />

        <SelectorFechaOperacion
          fecha={fechaOperacion}
          onChange={(f) => {
            setFechaOperacion(f);
            setResultado(null);
          }}
          label="Fecha de la renovación"
        />

        <PrimaryButton title="Calcular" onPress={calcular} />

        {resultado && (

          <View style={styles.res}>

            <Text>Saldo actual: {fmt(resultado.saldoPendienteAnterior)}</Text>
            <Text>Se renueva con: {fmt(resultado.nuevaBaseNominal)}</Text>
            <Text>
              {resultado.liquidacion?.lineaEfectivo ||
                (resultado.efectivoAEntregarAlCliente < -0.009
                  ? `Ella paga: ${fmt(-resultado.efectivoAEntregarAlCliente)}`
                  : `Se le entrega: ${fmt(resultado.efectivoAEntregarAlCliente)}`)}
            </Text>

            <Text>

              Tasa: {resultado.tasaMensualPct}%/mes → {resultado.tasaGlobalPct}% global

            </Text>

            <Text>Interés total: {fmt(resultado.interesTotal)}</Text>

            <Text>Total a pagar: {fmt(resultado.nuevoMontoTotalAPagar)}</Text>

            <Text>Cuota sem: {fmt(resultado.nuevaCuotaSemanal)}</Text>

            <PrimaryButton
              title={procesando ? 'Registrando...' : 'Aprobar en TiDB'}
              onPress={aprobar}
              color={COLORS.success}
              disabled={procesando}
            />

          </View>

        )}

      </ScrollView>



      <ModalDocumentoCredito

        visible={docModal.visible}

        onClose={() => {

          setDocModal({ visible: false, documento: null, prestamoId: null, telefono: null });

          goBackOr(RUTAS.adminHome);

        }}

        titulo="Renovación aprobada"

        subtitulo="Admin · nube"

        documento={docModal.documento}

        prestamoId={docModal.prestamoId}

        telefono={docModal.telefono}

        numeroReciboFisico={docModal.numeroRecibo || ''}

        modoNube

      />

    </SafeAreaView>

  );

}



const styles = StyleSheet.create({

  safe: { flex: 1, backgroundColor: COLORS.bgScreen },

  content: { padding: 20, paddingBottom: 40 },

  card: {

    backgroundColor: COLORS.white,

    padding: 14,

    borderRadius: 12,

    marginBottom: 8,

    borderWidth: 2,

    borderColor: 'transparent',

  },

  sel: { borderColor: COLORS.primary, backgroundColor: '#eff6ff' },

  nombre: { fontWeight: '700' },

  meta: { fontSize: 12, color: COLORS.textMuted, marginTop: 4 },

  metaHint: { fontSize: 12, color: COLORS.textMuted, marginBottom: 8 },

  input: {

    backgroundColor: COLORS.white,

    padding: 14,

    borderRadius: 12,

    marginVertical: 8,

    borderWidth: 1,

    borderColor: COLORS.border,

    color: COLORS.text,

    fontSize: 16,

  },

  res: { backgroundColor: COLORS.white, padding: 16, borderRadius: 14, marginTop: 16, gap: 8 },

});

