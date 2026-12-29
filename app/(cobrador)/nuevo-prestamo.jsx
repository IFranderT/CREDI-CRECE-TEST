import React, { useCallback, useEffect, useState } from 'react';

import { View, Text, StyleSheet, Alert, TouchableOpacity } from 'react-native';
import { KeyboardFormScreen } from '../../src/components/KeyboardFormScreen';
import { SafeAreaView } from 'react-native-safe-area-context';

import { router, useLocalSearchParams } from 'expo-router';
import { goBackOr, RUTAS } from '../../src/utils/navigation';

import { generarId } from '../../src/utils/id';

import { useAuthStore } from '../../src/store/useAuthStore';
import { esAdminCampo as checkAdminCampo } from '../../src/utils/rolOperativo';

import {
  adminGetClientes,
  adminGetPrestamos,
  adminGetCobradores,
  adminCreatePrestamo,
  adminAsignarClienteCobrador,
  adminAgregarGarantiasPrestamo,
  adminPatchReciboFisico,
} from '../../src/services/adminCloud';
import { verificarConexionServidor } from '../../src/services/api';
import {
  listarClientesCobrador,
  validarNuevoPrestamoCliente,
  crearPrestamoLocal,
  obtenerMapaPrestamosActivos,
  listarOpcionesEntregaDesembolso,
  obtenerTelefonoCliente,
} from '../../src/database/queries';
import { notificarCreditoAprobado } from '../../src/services/notificaciones';
import { mensajeCreditoAprobadoCliente } from '../../src/utils/documentoDesembolso';
import ModalDocumentoCredito from '../../src/components/ModalDocumentoCredito';
import { calcularFechasPrestamo } from '../../src/utils/prestamoFechas';

import { evaluarElegibilidadCredito } from '../../src/utils/prestamoReglas';
import { normalizarCedula } from '../../src/utils/cedulaNic';

import {

  calcularCuotaYDistribucion,

  calcularCreditoConProrroga,

  parseTasaMensualInput,

  resumenTasaMensual,

  formatearMesesFinancieros,

  generarAgendaDeCobro,

} from '../../src/utils/finanzas';

import { useParametrosFinancieros } from '../../src/hooks/useParametrosFinancieros';

import { FRECUENCIA_DEFAULT, etiquetaFrecuencia, TIPO_SEMANAL, TIPO_DIAS_MES } from '../../src/utils/frecuenciaCobro';

import SelectorFrecuenciaCobro from '../../src/components/SelectorFrecuenciaCobro';

import CampoTasaEditable from '../../src/components/CampoTasaEditable';
import SelectorClasificacionCredito from '../../src/components/SelectorClasificacionCredito';
import {
  normalizarClasificacionCredito,
  tasaMensualSugerida,
} from '../../src/utils/clasificacionCliente';

import ModalBuscarCliente from '../../src/components/ModalBuscarCliente';

import SeccionFiadorGarantias from '../../src/components/SeccionFiadorGarantias';
import SelectorEntregaEfectivo from '../../src/components/SelectorEntregaEfectivo';
import SelectorFechaOperacion from '../../src/components/SelectorFechaOperacion';
import { fiadorVacio, validarFiador, fiadorParaGuardar } from '../../src/utils/fiador';

import { initDB, hoyISO } from '../../src/database/db';

import { sincronizarCobrador } from '../../src/services/cobradorEngine';

import { BRAND } from '../../src/constants/brand';

import { ScreenHeader, PrimaryButton, FormField } from '../../src/components/ui';
import LoadingBlock from '../../src/components/LoadingBlock';

import { COLORS, fmt } from '../../src/constants/theme';
import { useLimpiarSimulacionAlSalir } from '../../src/hooks/useLimpiarSimulacionAlSalir';



export default function NuevoPrestamoScreen() {

  const { clienteId: preselect } = useLocalSearchParams();

  const { usuario, rol } = useAuthStore();

  const { listo: finListo } = useParametrosFinancieros();

  const [clientes, setClientes] = useState([]);

  const [clienteId, setClienteId] = useState(preselect ? String(preselect) : null);

  const [monto, setMonto] = useState('5000');

  const [plazoBase, setPlazoBase] = useState('12');


  const [tasaMensualPct, setTasaMensualPct] = useState('10');
  const [clasificacionCredito, setClasificacionCredito] = useState('C');

  const [diasCobro, setDiasCobro] = useState(FRECUENCIA_DEFAULT);
  const [tipoFrecuencia, setTipoFrecuencia] = useState(TIPO_SEMANAL);
  const [diasMes, setDiasMes] = useState([15, 30]);

  const [preview, setPreview] = useState(null);


  const [elegibilidad, setElegibilidad] = useState({});

  const [guardando, setGuardando] = useState(false);
  const [cargandoInicial, setCargandoInicial] = useState(true);
  const [fechaOperacion, setFechaOperacion] = useState(() => hoyISO());
  const esAdmin = checkAdminCampo(rol);

  const [modalCliente, setModalCliente] = useState(false);

  const [fiador, setFiador] = useState(fiadorVacio());

  const [modoGarantias, setModoGarantias] = useState('omitir');

  const [garantiasSeleccionadas, setGarantiasSeleccionadas] = useState([]);

  const [articulosNuevos, setArticulosNuevos] = useState([]);

  const [numeroReciboFisico, setNumeroReciboFisico] = useState('');
  const [entregaEfectivoId, setEntregaEfectivoId] = useState(null);
  const [docModal, setDocModal] = useState({ visible: false, documento: null, prestamoId: null, telefono: null });
  const [opcionesEntregaNube, setOpcionesEntregaNube] = useState(null);
  const [cobradores, setCobradores] = useState([]);
  const [cobradorAsignarId, setCobradorAsignarId] = useState(null);

  const clienteSel = clientes.find((c) => c.id === clienteId);

  const limpiarSimulacion = useCallback(() => {
    setPreview(null);
    setNumeroReciboFisico('');
  }, []);

  const preselectKey = Array.isArray(preselect) ? preselect[0] : preselect;
  useLimpiarSimulacionAlSalir(limpiarSimulacion, [clienteId, preselectKey]);

  useEffect(() => {
    if (preselectKey) setClienteId(String(preselectKey));
  }, [preselectKey]);



  const plazoBaseNum = parseInt(plazoBase, 10) || 0;

  const prorrogaNum = 0;
  const plazoTotalNum = plazoBaseNum;

  const resumenTasa = resumenTasaMensual(plazoBaseNum, tasaMensualPct);



  useEffect(() => {
    if (!clienteId || !clienteSel) return;
    const clase = normalizarClasificacionCredito(clienteSel.clasificacion_credito) || 'C';
    setClasificacionCredito(clase);
    setTasaMensualPct(String(tasaMensualSugerida(clase)));
    setPreview(null);
  }, [clienteId, clienteSel?.clasificacion_credito]);



  useEffect(() => {

    initDB().then(async () => {
      setCargandoInicial(true);
      try {
      if (checkAdminCampo(rol)) {
        const [cliRes, prestRes, cobRes] = await Promise.all([
          adminGetClientes(),
          adminGetPrestamos(),
          adminGetCobradores(),
        ]);
        const lista = cliRes?.data || [];
        setClientes(
          lista.map((c) => ({ ...c, cedula: normalizarCedula(c.cedula) || c.cedula }))
        );
        const activos = prestRes?.data || [];
        const activosMap = {};
        for (const p of activos) {
          if (!activosMap[p.cliente_id]) activosMap[p.cliente_id] = p;
        }
        const map = {};
        for (const c of lista) {
          const activo = activosMap[c.id];
          map[c.id] = evaluarElegibilidadCredito({
            prestamo_id: activo?.id,
            saldo_pendiente: activo?.saldo_pendiente || 0,
            estado: activo?.estado,
          });
        }
        setElegibilidad(map);

        const cobs = cobRes?.success ? cobRes.data || [] : [];
        setCobradores(cobs);
        const yo = {
          id: usuario?.id,
          nombre: `Yo (${usuario?.nombre || 'admin'})`,
          nombreCorto: usuario?.nombre || 'admin',
          grupo: 'yo',
        };
        const otros = cobs
          .filter((c) => c.id !== usuario?.id)
          .map((c) => ({
            id: c.id,
            nombre: `Cobrador: ${c.nombre_completo}`,
            nombreCorto: c.nombre_completo,
            grupo: 'cobrador',
          }));
        setOpcionesEntregaNube([yo, ...otros].filter((o) => o.id));

        if (preselect) {
          const sel = map[String(preselect)];
          if (sel && !sel.puedeNuevoCredito) {
            Alert.alert('No permitido', sel.motivoBloqueoNuevo, [
              { text: 'OK', onPress: () => goBackOr(RUTAS.cobradorCreditos) },
            ]);
          }
        }
        return;
      }

      const lista = await listarClientesCobrador(usuario?.id);
      setClientes(
        lista.map((c) => ({ ...c, cedula: normalizarCedula(c.cedula) || c.cedula }))
      );

      const activosMap = await obtenerMapaPrestamosActivos(lista.map((c) => c.id));
      const map = {};
      for (const c of lista) {
        const activo = activosMap[c.id];
        map[c.id] = evaluarElegibilidadCredito({
          prestamo_id: activo?.id,
          saldo_pendiente: activo?.saldo_pendiente || 0,
          estado: activo?.estado,
        });
      }
      setElegibilidad(map);

      if (preselect) {

        const sel = map[String(preselect)];

        if (sel && !sel.puedeNuevoCredito) {

          Alert.alert('No permitido', sel.motivoBloqueoNuevo, [{ text: 'OK', onPress: () => goBackOr(RUTAS.cobradorCreditos) }]);

        }

      }
      } finally {
        setCargandoInicial(false);
      }
    });

  }, [usuario?.id, preselect, rol]);



  const calcular = () => {

    const ps = parseInt(plazoBase, 10);

    const pr = 0;

    const m = parseFloat(monto);

    if (!clienteId) return Alert.alert('Seleccione un cliente');

    if (!m || !ps) return Alert.alert('Ingrese monto y semanas base validas');

    if (!diasCobro.length && tipoFrecuencia !== TIPO_DIAS_MES) {
      return Alert.alert('Marque al menos un dia de cobro');
    }
    if (tipoFrecuencia === TIPO_DIAS_MES && (!diasMes || !diasMes.length)) {
      return Alert.alert('Marque al menos un día del mes');
    }
    const diasAgenda = tipoFrecuencia === TIPO_DIAS_MES ? diasMes : diasCobro;
    const calc = calcularCreditoConProrroga(
      m,
      ps,
      pr,
      diasAgenda,
      parseTasaMensualInput(tasaMensualPct),
      { tipo_frecuencia: tipoFrecuencia, ...(tipoFrecuencia === TIPO_DIAS_MES ? { dias_mes: diasMes } : {}) }
    );

    setPreview(calc);

  };



  const seleccionarCliente = (c) => {

    const id = typeof c === 'string' ? c : c.id;

    const eleg = elegibilidad[id];

    if (eleg && !eleg.puedeNuevoCredito) {

      return Alert.alert('No permitido', eleg.motivoBloqueoNuevo);

    }

    setClienteId(id);

    setPreview(null);

    setModoGarantias('omitir');

    setGarantiasSeleccionadas([]);

    setArticulosNuevos([]);

    setFiador(fiadorVacio());

    const row = clientes.find((x) => x.id === id);
    setCobradorAsignarId(row?.cobrador_id || null);

  };



  const validarGarantias = () => {

    if (modoGarantias === 'reutilizar' && !garantiasSeleccionadas.length) {

      Alert.alert('Garantias', 'Seleccione al menos una garantia anterior o elija otra opcion.');

      return false;

    }

    if (modoGarantias === 'nuevas') {

      const validas = articulosNuevos.filter((a) => String(a.tipo_articulo || '').trim());

      if (!validas.length) {

        Alert.alert('Garantias', 'Agregue al menos un articulo con tipo.');

        return false;

      }

      for (const a of validas) {

        if (!parseFloat(a.valor_estimado)) {

          Alert.alert('Garantias', `Indique valor estimado para "${a.tipo_articulo}".`);

          return false;

        }

      }

    }

    return true;

  };

  const armarDocumentoYAvisar = ({
    prestamoId,
    hoy,
    agenda,
    entregaSel,
    telefonoCliente,
  }) => {
    const fechas = calcularFechasPrestamo({
      fecha_desembolso: hoy,
      plazo_semanas: plazoTotalNum,
      dias_de_cobro: tipoFrecuencia === TIPO_DIAS_MES ? diasMes : diasCobro,
      tipo_frecuencia: tipoFrecuencia,
      periodicidad: tipoFrecuencia,
    });

    const cuotaVisita =
      agenda[0]?.monto_programado != null
        ? Number(agenda[0].monto_programado)
        : preview.cuotaPorDiaDeCobro;

    const msgCliente = mensajeCreditoAprobadoCliente({
      tipo: 'nuevo',
      nombreCliente: clienteSel?.nombre_completo,
      fechaDesembolso: hoy,
      montoDesembolso: parseFloat(monto),
      plazoSemanas: plazoTotalNum,
      cuotaSemanal: preview.cuotaSemanalBase,
      cuotaPorDia: cuotaVisita,
      montoTotalPagar: preview.montoTotalPagar,
      diasCobro: tipoFrecuencia === TIPO_DIAS_MES ? diasMes : diasCobro,
      dias_mes: tipoFrecuencia === TIPO_DIAS_MES ? diasMes : undefined,
      tipo_frecuencia: tipoFrecuencia,
      periodicidad: tipoFrecuencia,
      agenda,
      fechaVencimiento: fechas.fechaVencimiento,
    });

    const documento = {
      tipo: 'nuevo',
      clienteNombre: clienteSel?.nombre_completo,
      codigo_cliente: clienteId ? String(clienteId) : '',
      cliente_id: clienteId ? String(clienteId) : null,
      cedula: clienteSel?.cedula,
      fechaDesembolso: hoy,
      montoDesembolso: parseFloat(monto),
      plazoSemanas: plazoTotalNum,
      tasaAplicada: preview.tasaInteresAplicada,
      tasaMensualPct: Number((preview.tasaMensual * 100).toFixed(2)),
      tasaGlobalPct: Number((preview.tasaInteresAplicada * 100).toFixed(2)),
      interesTotal: preview.interesTotal,
      montoTotalPagar: preview.montoTotalPagar,
      cuotaSemanal: preview.cuotaSemanalBase,
      cuotaPorDia: cuotaVisita,
      efectivoEntregar: parseFloat(monto),
      fechaVencimiento: fechas.fechaVencimiento,
      ultimoDiaCobroSemana: fechas.ultimoDiaCobroSemana,
      cobradorOpero: usuario?.nombre,
      cobradorEntrega:
        entregaEfectivoId === usuario?.id
          ? null
          : entregaSel?.nombre?.replace(/^Cobrador: |^Admin: /, '') || null,
      prestamoNuevoId: prestamoId,
      numeroReciboFisico: numeroReciboFisico.trim() || null,
      diasCobro: tipoFrecuencia === TIPO_DIAS_MES ? diasMes : diasCobro,
      dias_mes: tipoFrecuencia === TIPO_DIAS_MES ? diasMes : undefined,
      tipo_frecuencia: tipoFrecuencia,
      periodicidad: tipoFrecuencia,
      agenda,
    };

    void notificarCreditoAprobado({
      nombreCliente: clienteSel?.nombre_completo,
      mensaje: msgCliente,
      telefono: telefonoCliente,
      clienteId,
    });

    const aviso =
      entregaEfectivoId && entregaEfectivoId !== usuario?.id
        ? ` ${entregaSel?.nombre || 'Responsable'} verá la entrega en "Entregas pendientes".`
        : '';

    setDocModal({
      visible: true,
      documento,
      prestamoId,
      telefono: telefonoCliente,
      numeroRecibo: numeroReciboFisico.trim(),
    });
    Alert.alert(
      esAdmin ? 'Préstamo creado (nube)' : 'Préstamo creado',
      `Crédito registrado.${aviso} Use el documento para WhatsApp, imagen, PDF o imprimir.`
    );
  };

  const guardarAdminNube = async ({
    prestamoId,
    hoy,
    diasAgenda,
    agenda,
    plazoBaseN,
    prorrogaN,
    plazoTotalN,
  }) => {
    const online = await verificarConexionServidor();
    if (!online.online) {
      Alert.alert(
        'Sin internet',
        'Como administrador, el desembolso se registra solo en la nube. Conéctese e intente de nuevo.'
      );
      return;
    }

    let cobradorCliente = clienteSel?.cobrador_id || cobradorAsignarId;
    if (!cobradorCliente) {
      Alert.alert(
        'Sin cobrador',
        'Este cliente no tiene cobrador. Seleccione a quién se asignará antes de crear el crédito.'
      );
      return;
    }
    if (cobradorAsignarId && cobradorAsignarId !== clienteSel?.cobrador_id) {
      const asig = await adminAsignarClienteCobrador(clienteId, cobradorAsignarId);
      if (!asig.success) {
        Alert.alert('Asignación', asig.message || 'No se pudo asignar el cobrador.');
        return;
      }
      setClientes((prev) =>
        prev.map((c) => (c.id === clienteId ? { ...c, cobrador_id: cobradorAsignarId } : c))
      );
      cobradorCliente = cobradorAsignarId;
    }

    if (!entregaEfectivoId) {
      Alert.alert('Entrega', 'Seleccione quien entregara el efectivo al cliente.');
      return;
    }

    const entregaSel = (opcionesEntregaNube || []).find((o) => o.id === entregaEfectivoId);
    const freqPayload = {
      dias_de_cobro: diasAgenda,
      periodicidad: tipoFrecuencia,
      tipo_frecuencia: tipoFrecuencia,
      ...(tipoFrecuencia === TIPO_DIAS_MES ? { dias_mes: diasMes } : {}),
      frecuencia_semana: diasAgenda.length || 1,
    };

    const res = await adminCreatePrestamo({
      id: prestamoId,
      cliente_id: String(clienteId),
      monto_desembolsado: parseFloat(monto),
      plazo_semanas: plazoTotalN,
      plazo_base_semanas: plazoBaseN,
      semanas_prorroga: prorrogaN,
      tasa_interes_aplicada: preview.tasaInteresAplicada,
      clasificacion_credito: clasificacionCredito,
      cuota_semanal_base: preview.cuotaSemanalBase,
      monto_total_pagar: preview.montoTotalPagar,
      saldo_pendiente: preview.montoTotalPagar,
      ...freqPayload,
      fecha_desembolso: hoy,
      numero_recibo_fisico: numeroReciboFisico.trim() || null,
      cobrador_registro_id: usuario?.id || null,
      cobrador_entrega_id: entregaEfectivoId,
      fiador: fiadorParaGuardar(fiador),
      operador: usuario?.id
        ? { id: usuario.id, nombre: usuario.nombre || usuario.nombre_completo }
        : null,
    });

    if (!res.success) {
      Alert.alert('Error', res.message || 'No se pudo crear el préstamo en la nube.');
      return;
    }

    if (modoGarantias === 'nuevas' || modoGarantias === 'reutilizar') {
      const garPayload = {
        garantias_nuevas: modoGarantias === 'nuevas' ? articulosNuevos : [],
        garantias_reutilizar_ids: modoGarantias === 'reutilizar' ? garantiasSeleccionadas : [],
      };
      if (garPayload.garantias_nuevas.length || garPayload.garantias_reutilizar_ids.length) {
        const gRes = await adminAgregarGarantiasPrestamo(res.id || prestamoId, garPayload);
        if (!gRes.success) {
          Alert.alert(
            'Crédito creado',
            `El préstamo se registró, pero las garantías fallaron: ${gRes.message || 'error'}`
          );
        }
      }
    }

    if (numeroReciboFisico.trim() && res.id) {
      await adminPatchReciboFisico(res.id, numeroReciboFisico.trim());
    }

    const telefonoCliente =
      clienteSel?.telefono?.trim() ||
      res.cliente_whatsapp?.telefono ||
      null;

    armarDocumentoYAvisar({
      prestamoId: res.id || prestamoId,
      hoy,
      agenda,
      entregaSel,
      telefonoCliente,
    });
  };

  const guardar = async () => {

    if (!clienteId || !preview || guardando) return Alert.alert('Calcule la cuota antes de crear');

    if (!validarGarantias()) return;

    const valFiador = validarFiador(fiador);

    if (!valFiador.ok) return Alert.alert('Fiador incompleto', valFiador.error);

    setGuardando(true);

    try {

      const prestamoId = generarId();

      const plazoBaseN = parseInt(plazoBase, 10);

      const prorrogaN = 0;
      const plazoTotalN = plazoBaseN;

      const hoy = esAdmin ? fechaOperacion || hoyISO() : hoyISO();

      const diasAgenda = tipoFrecuencia === TIPO_DIAS_MES ? diasMes : diasCobro;
      let agenda = generarAgendaDeCobro(
        hoy,
        plazoTotalN,
        diasAgenda,
        preview.cuotaPorDiaDeCobro,
        { tipo_frecuencia: tipoFrecuencia, ...(tipoFrecuencia === TIPO_DIAS_MES ? { dias_mes: diasMes } : {}) }
      );
      if (tipoFrecuencia === TIPO_DIAS_MES && agenda.length) {
        const total = Number(preview.montoTotalPagar || 0);
        const base = Number((total / agenda.length).toFixed(2));
        agenda = agenda.map((c) => ({ ...c, monto_programado: base }));
        const sum = agenda.reduce((s, c) => s + Number(c.monto_programado || 0), 0);
        const diff = Number((total - sum).toFixed(2));
        if (agenda.length && Math.abs(diff) >= 0.01) {
          const last = agenda[agenda.length - 1];
          last.monto_programado = Number((Number(last.monto_programado) + diff).toFixed(2));
        }
      }

      if (esAdmin) {
        await guardarAdminNube({
          prestamoId,
          hoy,
          diasAgenda,
          agenda,
          plazoBaseN,
          prorrogaN,
          plazoTotalN,
        });
        return;
      }

      const val = await validarNuevoPrestamoCliente(clienteId);

      if (!val.ok) return Alert.alert('No permitido', val.error);

      if (!entregaEfectivoId) {
        return Alert.alert('Entrega', 'Seleccione quien entregara el efectivo al cliente.');
      }

      const opcionesEntrega = await listarOpcionesEntregaDesembolso(usuario?.id);
      const entregaSel = opcionesEntrega.find((o) => o.id === entregaEfectivoId);

      await crearPrestamoLocal({

        prestamoId,

        clienteId,

        monto: parseFloat(monto),

        plazoBase: plazoBaseN,

        semanasProrroga: prorrogaN,

        clasificacionCredito,

        preview,

        diasCobro: diasAgenda,
        periodicidad: tipoFrecuencia,
        agenda,

        cerrarPrestamoAnteriorId:

          val.prestamo && Number(val.prestamo.saldo_pendiente) <= 0 ? val.prestamo.id : null,

        fiador: fiadorParaGuardar(fiador),

        garantiasReutilizarIds: modoGarantias === 'reutilizar' ? garantiasSeleccionadas : [],

        garantiasNuevas: modoGarantias === 'nuevas' ? articulosNuevos : [],

        numeroReciboFisico: numeroReciboFisico.trim() || null,

        cobradorRegistroId: usuario?.id,

        cobradorEntregaId: entregaEfectivoId,

        fechaDesembolso: hoy,

      });

      void sincronizarCobrador(usuario?.id, {
        redescargarRuta: false,
        soloOperativo: false,
        silencioso: false,
      });

      const telefonoCliente =
        clienteSel?.telefono?.trim() || (await obtenerTelefonoCliente(clienteId));

      armarDocumentoYAvisar({
        prestamoId,
        hoy,
        agenda,
        entregaSel,
        telefonoCliente,
      });

    } catch (e) {

      Alert.alert('Error', e.message || 'No se pudo crear el prestamo');

    } finally {

      setGuardando(false);

    }

  };



  return (

    <SafeAreaView style={styles.safe}>

      <KeyboardFormScreen contentContainerStyle={styles.content}>

        <ScreenHeader
          titulo="Nuevo prestamo"
          subtitulo={esAdmin ? `${BRAND.nombre} · Solo nube` : BRAND.nombre}
          backTo={RUTAS.cobradorCreditos}
        />

        {!finListo || cargandoInicial ? (
          <LoadingBlock mensaje="Preparando formulario de crédito..." />
        ) : null}

        {finListo && !cargandoInicial ? (
        <>
        <View style={styles.section}>

          <Text style={styles.sectionTitle}>1. Cliente</Text>

          <TouchableOpacity style={styles.clienteBtn} onPress={() => setModalCliente(true)}>

            <View style={{ flex: 1 }}>

              <Text style={styles.clienteBtnLabel}>Cliente seleccionado</Text>

              <Text style={styles.clienteBtnNombre}>

                {clienteSel ? clienteSel.nombre_completo : 'Toque para buscar...'}

              </Text>

              {clienteSel?.cedula ? <Text style={styles.clienteBtnMeta}>{clienteSel.cedula}</Text> : null}
              {esAdmin && clienteSel?.cobrador_id ? (
                <Text style={styles.clienteBtnMeta}>
                  Cobrador: {clienteSel.cobrador_nombre || cobradores.find((c) => c.id === clienteSel.cobrador_id)?.nombre_completo || 'asignado'}
                </Text>
              ) : null}

            </View>

            <Text style={styles.clienteBtnCambiar}>Buscar</Text>

          </TouchableOpacity>

          {esAdmin && clienteId ? (
            <View style={styles.asigBox}>
              <Text style={styles.asigTitle}>
                {clienteSel?.cobrador_id
                  ? 'Cobrador de cartera (puede cambiarlo)'
                  : 'Asignar cobrador (obligatorio)'}
              </Text>
              <View style={styles.asigRow}>
                {cobradores.map((c) => {
                  const on = (cobradorAsignarId || clienteSel?.cobrador_id) === c.id;
                  return (
                    <TouchableOpacity
                      key={c.id}
                      style={[styles.asigChip, on && styles.asigChipOn]}
                      onPress={() => setCobradorAsignarId(c.id)}
                    >
                      <Text style={[styles.asigChipTxt, on && styles.asigChipTxtOn]} numberOfLines={1}>
                        {c.nombre_completo}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          ) : null}

        </View>



        {clienteId && (

          <View style={styles.section}>

            <Text style={styles.sectionTitle}>2. Fiador y garantias</Text>

            <SeccionFiadorGarantias

              clienteId={clienteId}

              prestamoAnteriorId={null}

              fiador={fiador}

              onFiadorChange={setFiador}

              modoGarantias={modoGarantias}

              onModoGarantiasChange={setModoGarantias}

              garantiasSeleccionadas={garantiasSeleccionadas}

              onGarantiasSeleccionadasChange={setGarantiasSeleccionadas}

              articulosNuevos={articulosNuevos}

              onArticulosNuevosChange={setArticulosNuevos}

            />

          </View>

        )}



        <View style={styles.section}>

          <Text style={styles.sectionTitle}>{clienteId ? '3' : '2'}. Datos del credito</Text>



          <FormField

            label="Monto a desembolsar (C$)"

            icon="money-bill-wave"

            keyboardType="numeric"

            value={monto}

            onChangeText={(v) => { setMonto(v); setPreview(null); }}

            placeholder="5000"

          />



          <FormField

            label="Semanas base (interes)"

            icon="calendar-week"

            keyboardType="numeric"

            value={plazoBase}

            onChangeText={(v) => { setPlazoBase(v); setPreview(null); }}

            placeholder="6"

          />

          {plazoBaseNum > 0 && (

            <Text style={styles.mesesHint}>

              = {formatearMesesFinancieros(plazoBaseNum)} · define la tasa global

            </Text>

          )}

          {plazoTotalNum > 0 && (

            <Text style={styles.mesesHint}>

              Plazo total del recibo: {plazoTotalNum} sem

              {prorrogaNum > 0 ? ` (${plazoBaseNum}+${prorrogaNum})` : ''}

            </Text>

          )}



          <CampoTasaEditable

            label="Tasa de interes (% mensual)"

            hint="Sobre semanas base: cada 4 sem = 1 mes (ej. 6 base = 15% global @ 10%/mes)."

            value={tasaMensualPct}

            onChange={(v) => { setTasaMensualPct(v); setPreview(null); }}

            resumenGlobal={plazoBaseNum > 0 ? resumenTasa.etiqueta : null}

          />

          {clienteSel ? (
            <SelectorClasificacionCredito
              value={clasificacionCredito}
              editable={!normalizarClasificacionCredito(clienteSel.clasificacion_credito)}
              preguntar={!normalizarClasificacionCredito(clienteSel.clasificacion_credito)}
              onChange={(clase) => {
                setClasificacionCredito(clase);
                setTasaMensualPct(String(tasaMensualSugerida(clase)));
                setPreview(null);
              }}
            />
          ) : null}

        </View>



        <View style={styles.section}>

          <Text style={styles.sectionTitle}>{clienteId ? '4' : '3'}. Frecuencia de cobro</Text>

          <SelectorFrecuenciaCobro
            soloSemanal
            tipo={tipoFrecuencia}
            dias={diasCobro}
            diasMes={diasMes}
            fechaDesembolso={esAdmin ? fechaOperacion : hoyISO()}
            onChange={(next) => {
              if (Array.isArray(next)) {
                setDiasCobro(next);
              } else {
                setTipoFrecuencia(next.tipo || TIPO_SEMANAL);
                setDiasCobro(next.dias || FRECUENCIA_DEFAULT);
                setDiasMes(next.diasMes || [15, 30]);
              }
              setPreview(null);
            }}
          />

        </View>



        <SelectorEntregaEfectivo
          cobradorActualId={usuario?.id}
          valor={entregaEfectivoId}
          onChange={setEntregaEfectivoId}
          opcionesExternas={esAdmin ? opcionesEntregaNube : null}
        />

        {esAdmin ? (
          <SelectorFechaOperacion
            fecha={fechaOperacion}
            onChange={(f) => {
              setFechaOperacion(f);
              setPreview(null);
            }}
            label="Fecha del desembolso"
          />
        ) : null}

        <PrimaryButton title="Calcular cuota" icon="calculator" onPress={calcular} />



        {preview && (

          <View style={styles.res}>

            <Text style={styles.resTitle}>Resumen</Text>

            <Text style={styles.resLine}>Interes total: {fmt(preview.interesTotal)}</Text>

            <Text style={styles.resLine}>Total a pagar: {fmt(preview.montoTotalPagar)}</Text>

            {preview.semanasProrroga > 0 ? (
              <Text style={styles.resLine}>
                Plazo: {preview.plazoTotalSemanas} sem ({preview.plazoBaseSemanas} base + {preview.semanasProrroga} prórroga)
              </Text>
            ) : null}

            <Text style={styles.resLine}>
              {tipoFrecuencia === TIPO_DIAS_MES ? 'Cuota por visita:' : 'Cuota semanal:'}{' '}
              {fmt(
                tipoFrecuencia === TIPO_DIAS_MES
                  ? preview.cuotaPorDiaDeCobro
                  : preview.cuotaSemanalBase
              )}
            </Text>
            <Text style={styles.resLine}>
              Plan (
              {etiquetaFrecuencia({
                tipo_frecuencia: tipoFrecuencia,
                dias_de_cobro: tipoFrecuencia === TIPO_DIAS_MES ? diasMes : diasCobro,
                dias_mes: diasMes,
              })}
              )
            </Text>

            <FormField
              label="N° recibo físico (opcional)"
              icon="file-alt"
              value={numeroReciboFisico}
              onChangeText={setNumeroReciboFisico}
              placeholder="Puede registrarlo después"
            />

            <PrimaryButton
              title={guardando ? 'Guardando...' : esAdmin ? 'Crear en nube' : 'Crear prestamo'}
              icon="hand-holding-usd"
              onPress={guardar}
              color={COLORS.success}
              disabled={guardando}
            />

          </View>

        )}
        </>
        ) : null}

      </KeyboardFormScreen>



      <ModalBuscarCliente

        visible={modalCliente}

        onClose={() => setModalCliente(false)}

        clientes={clientes}

        elegibilidad={elegibilidad}

        clienteId={clienteId}

        onSelect={seleccionarCliente}

      />

      <ModalDocumentoCredito
        visible={docModal.visible}
        onClose={() => {
          setDocModal({ visible: false, documento: null, prestamoId: null, telefono: null });
          goBackOr(RUTAS.cobradorCreditos);
        }}
        titulo="Nuevo desembolso"
        subtitulo={clienteSel?.nombre_completo}
        documento={docModal.documento}
        prestamoId={docModal.prestamoId}
        telefono={docModal.telefono}
        numeroReciboFisico={docModal.numeroRecibo || ''}
        cobradorId={usuario?.id}
      />

    </SafeAreaView>

  );

}



const styles = StyleSheet.create({

  safe: { flex: 1, backgroundColor: COLORS.bgScreen },

  content: { padding: 20, paddingBottom: 48 },

  section: { marginBottom: 8 },

  sectionTitle: { fontSize: 15, fontWeight: '800', color: COLORS.text, marginBottom: 10, marginTop: 8 },

  clienteBtn: {

    flexDirection: 'row',

    alignItems: 'center',

    backgroundColor: COLORS.white,

    padding: 14,

    borderRadius: 12,

    borderWidth: 2,

    borderColor: '#0f766e',

  },

  clienteBtnLabel: { fontSize: 11, color: COLORS.textMuted, fontWeight: '700' },

  clienteBtnNombre: { fontSize: 16, fontWeight: '800', color: COLORS.text, marginTop: 2 },

  clienteBtnMeta: { fontSize: 12, color: COLORS.textMuted, marginTop: 2 },

  clienteBtnCambiar: { fontSize: 13, fontWeight: '800', color: '#0f766e' },

  asigBox: { marginTop: 12, gap: 8 },
  asigTitle: { fontSize: 12, fontWeight: '800', color: '#b45309' },
  asigRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  asigChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: '#f8fafc',
    maxWidth: '48%',
  },
  asigChipOn: { borderColor: COLORS.primary, backgroundColor: '#ecfeff' },
  asigChipTxt: { fontSize: 12, fontWeight: '700', color: COLORS.textMuted },
  asigChipTxtOn: { color: COLORS.primary },

  mesesHint: { fontSize: 12, color: '#0f766e', fontWeight: '700', marginTop: -4, marginBottom: 12 },

  res: { backgroundColor: COLORS.white, padding: 16, borderRadius: 14, marginTop: 16, gap: 8, borderWidth: 1, borderColor: COLORS.border },

  resTitle: { fontSize: 16, fontWeight: '800', color: '#0f766e', marginBottom: 4 },

  resLine: { fontSize: 14, fontWeight: '600', color: COLORS.text },

});


