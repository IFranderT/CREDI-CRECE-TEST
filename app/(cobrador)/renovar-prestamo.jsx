import React, { useCallback, useEffect, useRef, useState } from 'react';

import { View, Text, StyleSheet, Alert } from 'react-native';
import { KeyboardFormScreen } from '../../src/components/KeyboardFormScreen';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useLocalSearchParams, router } from 'expo-router';
import { goBackOr, RUTAS } from '../../src/utils/navigation';

import { generarId } from '../../src/utils/id';

import { useAuthStore } from '../../src/store/useAuthStore';
import { esAdminCampo as checkAdminCampo } from '../../src/utils/rolOperativo';

import { initDB, hoyISO, mensajeErrorSqlite } from '../../src/database/db';

import {
  listarOpcionesEntregaDesembolso,
  obtenerDetalleCliente,
  obtenerTelefonoCliente,
} from '../../src/database/queries';
import { notificarCreditoAprobado } from '../../src/services/notificaciones';
import { mensajeCreditoAprobadoCliente } from '../../src/utils/documentoDesembolso';
import ModalDocumentoCredito from '../../src/components/ModalDocumentoCredito';
import { generarAgendaDeCobro } from '../../src/utils/finanzas';
import { calcularFechasPrestamo } from '../../src/utils/prestamoFechas';

import { registrarRenovacionConRefinanciamiento } from '../../src/database/queries_extended';

import {

  procesarRenovacion,
  parseTasaMensualInput,
  resumenTasaMensual,
  formatearMesesFinancieros,
  liquidacionRenovacion,
} from '../../src/utils/finanzas';

import { useParametrosFinancieros } from '../../src/hooks/useParametrosFinancieros';

import {
  FRECUENCIA_DEFAULT,
  etiquetaFrecuencia,
  resolverFrecuenciaCobro,
  TIPO_SEMANAL,
  TIPO_DIAS_MES,
} from '../../src/utils/frecuenciaCobro';

import SelectorFrecuenciaCobro from '../../src/components/SelectorFrecuenciaCobro';

import CampoTasaEditable from '../../src/components/CampoTasaEditable';
import SelectorClasificacionCredito from '../../src/components/SelectorClasificacionCredito';
import {
  normalizarClasificacionCredito,
  tasaMensualSugerida,
} from '../../src/utils/clasificacionCliente';

import SeccionFiadorGarantias from '../../src/components/SeccionFiadorGarantias';
import SelectorEntregaEfectivo from '../../src/components/SelectorEntregaEfectivo';
import SelectorFechaOperacion from '../../src/components/SelectorFechaOperacion';
import { fiadorVacio, validarFiador, fiadorParaGuardar } from '../../src/utils/fiador';

import { sincronizarCobrador, validarRenovacionClienteListo } from '../../src/services/cobradorEngine';
import { adminGetClientes, adminGetCobradores, adminRenovacion } from '../../src/services/adminCloud';
import { verificarConexionServidor, renovarPrestamoEnNubeCobrador } from '../../src/services/api';
import { hoyCalendarioISO } from '../../src/utils/diasCobro';

import { BRAND } from '../../src/constants/brand';

import { ScreenHeader, PrimaryButton, FormField } from '../../src/components/ui';
import LoadingBlock from '../../src/components/LoadingBlock';

import { COLORS, fmt } from '../../src/constants/theme';
import { useLimpiarSimulacionAlSalir } from '../../src/hooks/useLimpiarSimulacionAlSalir';



export default function RenovarPrestamoScreen() {

  const { prestamoId, clienteId, saldo } = useLocalSearchParams();

  const { usuario, rol } = useAuthStore();
  const esAdminCampo = checkAdminCampo(rol);

  const { listo: finListo } = useParametrosFinancieros();

  const saldoParam = Array.isArray(saldo) ? saldo[0] : saldo;
  const [saldoNum, setSaldoNum] = useState(
    () => Number(parseFloat(String(saldoParam ?? '0'))) || 0
  );

  const [nuevoDesembolso, setNuevoDesembolso] = useState('5000');

  const [plazoBase, setPlazoBase] = useState('16');


  const [tasaMensualPct, setTasaMensualPct] = useState('10');
  const [clasificacionCredito, setClasificacionCredito] = useState('C');

  const [diasCobro, setDiasCobro] = useState(FRECUENCIA_DEFAULT);
  const [tipoFrecuencia, setTipoFrecuencia] = useState(TIPO_SEMANAL);
  const [diasMes, setDiasMes] = useState([15, 30]);

  const [resultado, setResultado] = useState(null);


  const [fiador, setFiador] = useState(fiadorVacio());

  const [modoGarantias, setModoGarantias] = useState('omitir');

  const [garantiasSeleccionadas, setGarantiasSeleccionadas] = useState([]);

  const [articulosNuevos, setArticulosNuevos] = useState([]);

  const [numeroReciboFisico, setNumeroReciboFisico] = useState('');
  const [docModal, setDocModal] = useState({ visible: false, documento: null, prestamoId: null, telefono: null });

  const [clienteInfo, setClienteInfo] = useState({
    nombre: '', cedula: '', telefono: '', codigo: '', clasificacion_credito: null,
  });
  const [entregaEfectivoId, setEntregaEfectivoId] = useState(null);
  const [opcionesEntregaNube, setOpcionesEntregaNube] = useState(null);
  const [cargandoInicial, setCargandoInicial] = useState(true);
  const [procesando, setProcesando] = useState(false);
  const renovandoRef = useRef(false);
  const [fechaOperacion, setFechaOperacion] = useState(() => hoyCalendarioISO());



  const plazoBaseNum = parseInt(plazoBase, 10) || 0;

  const prorrogaNum = 0;

  const plazoTotalNum = plazoBaseNum;

  const resumenTasa = resumenTasaMensual(plazoBaseNum, tasaMensualPct);

  const limpiarSimulacion = useCallback(() => {
    setResultado(null);
    setNumeroReciboFisico('');
  }, []);

  const clienteKey = Array.isArray(clienteId) ? clienteId[0] : clienteId;
  const prestamoKey = Array.isArray(prestamoId) ? prestamoId[0] : prestamoId;
  useLimpiarSimulacionAlSalir(limpiarSimulacion, [clienteKey, prestamoKey]);



  useEffect(() => {

    initDB();

    if (!clienteId) {
      setCargandoInicial(false);
      return;
    }

    setCargandoInicial(true);
    validarRenovacionClienteListo(String(clienteId), prestamoId ? String(prestamoId) : null, {
      admin: esAdminCampo,
      cobradorId: esAdminCampo ? null : usuario?.id,
    }).then((val) => {

      if (!val.ok) {

        Alert.alert('No permitido', val.error, [{ text: 'OK', onPress: () => goBackOr(RUTAS.cobradorCreditos) }]);

        return;

      }

      if (val.prestamo) {
        const freq = resolverFrecuenciaCobro({
          periodicidad: val.prestamo.periodicidad,
          tipo_frecuencia: val.prestamo.tipo_frecuencia || val.prestamo.periodicidad,
          dias_de_cobro: val.prestamo.dias_de_cobro,
          dias_mes: val.prestamo.dias_mes,
        });
        setTipoFrecuencia(TIPO_SEMANAL);
        setDiasCobro(freq.diasSemana.length ? freq.diasSemana : FRECUENCIA_DEFAULT);
      }

      if (val.prestamo?.saldo_pendiente != null) {

        const sp = Number(val.prestamo.saldo_pendiente) || 0;

        if (sp > 0) setSaldoNum(sp);

      }

    });

    if (esAdminCampo) {
      Promise.all([adminGetClientes(), adminGetCobradores()])
        .then(([cliRes, cobRes]) => {
          const c = (cliRes.data || []).find((row) => String(row.id) === String(clienteId));
          if (c) {
            const clase = normalizarClasificacionCredito(c.clasificacion_credito) || 'C';
            setClasificacionCredito(clase);
            setTasaMensualPct(String(tasaMensualSugerida(clase)));
            setClienteInfo({
              nombre: c.nombre_completo || '',
              cedula: c.cedula || '',
              telefono: c.telefono || '',
              codigo: c.id || String(clienteId),
              clasificacion_credito: normalizarClasificacionCredito(c.clasificacion_credito),
            });
          }
          const cobs = cobRes?.success ? cobRes.data || [] : [];
          const yo = {
            id: usuario?.id,
            nombre: `Yo (${usuario?.nombre || 'admin'})`,
            nombreCorto: usuario?.nombre || 'admin',
            grupo: 'yo',
          };
          const otros = cobs
            .filter((x) => x.id !== usuario?.id)
            .map((x) => ({
              id: x.id,
              nombre: `Cobrador: ${x.nombre_completo}`,
              nombreCorto: x.nombre_completo,
              grupo: 'cobrador',
            }));
          setOpcionesEntregaNube([yo, ...otros].filter((o) => o.id));
        })
        .finally(() => setCargandoInicial(false));
      return;
    }

    obtenerDetalleCliente(String(clienteId))
      .then((d) => {
        if (d?.cliente) {
          const clase = normalizarClasificacionCredito(d.cliente.clasificacion_credito) || 'C';
          setClasificacionCredito(clase);
          setTasaMensualPct(String(tasaMensualSugerida(clase)));
          setClienteInfo({
            nombre: d.cliente.nombre_completo || '',
            cedula: d.cliente.cedula || '',
            telefono: d.cliente.telefono || '',
            codigo: d.cliente.id || String(clienteId),
            clasificacion_credito: normalizarClasificacionCredito(d.cliente.clasificacion_credito),
          });
        }
      })
      .finally(() => setCargandoInicial(false));

  }, [clienteId, prestamoId, esAdminCampo, usuario?.id]);



  const calcular = () => {

    const ps = parseInt(plazoBase, 10);

    const pr = 0;

    if (!ps) return Alert.alert('Plazo invalido', 'Ingrese semanas base.');

    if (tipoFrecuencia === TIPO_DIAS_MES) {
      if (!diasMes?.length) return Alert.alert('Marque al menos un día del mes');
    } else if (!diasCobro.length) {
      return Alert.alert('Marque al menos un dia de cobro');
    }

    const diasAgenda = tipoFrecuencia === TIPO_DIAS_MES ? diasMes : diasCobro;

    try {
      setResultado(
        procesarRenovacion(
          saldoNum,
          parseFloat(nuevoDesembolso),
          ps,
          parseTasaMensualInput(tasaMensualPct),
          diasAgenda,
          pr,
          {
            tipo_frecuencia: tipoFrecuencia,
            fecha_desembolso: esAdminCampo ? fechaOperacion || hoyCalendarioISO() : hoyCalendarioISO(),
            ...(tipoFrecuencia === TIPO_DIAS_MES ? { dias_mes: diasMes } : {}),
          }
        )
      );
    } catch (e) {
      Alert.alert('Error', e.message || 'No se pudo calcular la renovación.');
    }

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

    }

    return true;

  };



  const confirmar = async () => {
    if (!resultado || !prestamoId || !clienteId || procesando || renovandoRef.current) return;
    if (!validarGarantias()) return;
    const valFiador = validarFiador(fiador);
    if (!valFiador.ok) return Alert.alert('Fiador incompleto', valFiador.error);
    const val = await validarRenovacionClienteListo(String(clienteId), String(prestamoId), {
      admin: esAdminCampo,
      cobradorId: esAdminCampo ? null : usuario?.id,
    });
    if (!val.ok) return Alert.alert('No permitido', val.error);
    if (!entregaEfectivoId && !usuario?.id) {
      return Alert.alert('Entrega', 'Seleccione quien entregara el efectivo al cliente.');
    }
    const liq =
      resultado.liquidacion ||
      liquidacionRenovacion(resultado.saldoPendienteAnterior, resultado.nuevaBaseNominal);
    Alert.alert(
      'Confirmar renovación',
      `${liq.mensajeConfirmacion}\n\nEl crédito anterior queda pagado. El nuevo total será ${fmt(resultado.nuevoMontoTotalAPagar)}.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Confirmar',
          onPress: () => {
            if (renovandoRef.current) return;
            void ejecutarRenovacion();
          },
        },
      ]
    );
  };

  const ejecutarRenovacion = async () => {
    if (!resultado || !prestamoId || !clienteId || procesando || renovandoRef.current) return;
    renovandoRef.current = true;
    setProcesando(true);
    const datosFiador = fiadorParaGuardar(fiador);
    const plazoBaseN = parseInt(plazoBase, 10);

    const prorrogaN = 0;

    const plazoTotalN = plazoBaseN;
    const diasAgenda = tipoFrecuencia === TIPO_DIAS_MES ? diasMes : diasCobro;
    const freqPayload = {
      dias_de_cobro: diasAgenda,
      periodicidad: tipoFrecuencia,
      tipo_frecuencia: tipoFrecuencia,
      ...(tipoFrecuencia === TIPO_DIAS_MES ? { dias_mes: diasMes } : {}),
    };

    const nuevoId = generarId();
    const hoy = esAdminCampo ? fechaOperacion || hoyCalendarioISO() : hoyCalendarioISO();
    const liq =
      resultado.liquidacion ||
      liquidacionRenovacion(resultado.saldoPendienteAnterior, resultado.nuevaBaseNominal);

    let res;
    let sync = { success: true };
    try {
    const opcionesEntrega = esAdminCampo
      ? opcionesEntregaNube || []
      : await listarOpcionesEntregaDesembolso(usuario?.id);
    const entregaId = entregaEfectivoId || usuario?.id;
    if (!entregaId) {
      Alert.alert('Entrega', 'Seleccione quien entregara el efectivo al cliente.');
      return;
    }
    const entregaSel = opcionesEntrega.find((o) => o.id === entregaId);
    const nombreEntrega =
      entregaId === usuario?.id
        ? null
        : entregaSel?.nombre?.replace(/^Cobrador: |^Admin: /, '') || entregaSel?.nombre;

    if (esAdminCampo) {
      const online = await verificarConexionServidor();
      if (!online.online) {
        return Alert.alert(
          'Sin internet',
          'Como administrador, la renovacion se registra solo en la nube. Conectese a internet e intente de nuevo.'
        );
      }

      res = await adminRenovacion({
        prestamo_anterior_id: String(prestamoId),
        operador: usuario?.id
          ? { id: usuario.id, nombre: usuario.nombre || usuario.nombre_completo }
          : null,
        nuevo_prestamo: {
          id: nuevoId,
          cliente_id: String(clienteId),
          clasificacion_credito: clasificacionCredito,
          monto_desembolsado: resultado.nuevaBaseNominal,
          plazo_semanas: plazoTotalN,
          plazo_base_semanas: plazoBaseN,
          semanas_prorroga: prorrogaN,
          tasa_interes_aplicada: resultado.tasaInteresAplicada,
          cuota_semanal_base: resultado.nuevaCuotaSemanal,
          monto_total_pagar: resultado.nuevoMontoTotalAPagar,
          saldo_pendiente: resultado.nuevoMontoTotalAPagar,
          ...freqPayload,
          fecha_desembolso: hoy,
          cobrador_registro_id: usuario?.id || null,
          cobrador_entrega_id: entregaId,
          numero_recibo_fisico: numeroReciboFisico.trim() || null,
        },
        log: {
          id: generarId(),
          saldo_pendiente_anterior: resultado.saldoPendienteAnterior,
          nuevo_desembolso: resultado.nuevaBaseNominal,
          base_nominal: resultado.nuevaBaseNominal,
          tasa_aplicada: resultado.tasaInteresAplicada,
          monto_total_a_pagar: resultado.nuevoMontoTotalAPagar,
          cuota_semanal: resultado.nuevaCuotaSemanal,
          cobrador_entrega_id: entregaId,
          plazo_semanas: plazoTotalN,
          efectivo_entregar: resultado.efectivoAEntregarAlCliente,
          semanas_prorroga: prorrogaN,
        },
      });

      if (!res.success) return Alert.alert('No se pudo renovar', res.message || 'No se pudo registrar en la nube.');

      res = { success: true, nuevoPrestamoId: nuevoId, clienteWhatsapp: res.cliente_whatsapp };
    } else {
      const online = await verificarConexionServidor();
      const payloadRenov = {
        prestamo_anterior_id: String(prestamoId),
        pago_id: null,
        operador: usuario?.id
          ? { id: usuario.id, nombre: usuario.nombre || usuario.nombre_completo }
          : null,
        nuevo_prestamo: {
          id: nuevoId,
          cliente_id: String(clienteId),
          clasificacion_credito: clasificacionCredito,
          monto_desembolsado: resultado.nuevaBaseNominal,
          plazo_semanas: plazoTotalN,
          plazo_base_semanas: plazoBaseN,
          semanas_prorroga: prorrogaN,
          tasa_interes_aplicada: resultado.tasaInteresAplicada ?? resultado.tasaAplicada,
          cuota_semanal_base: resultado.nuevaCuotaSemanal,
          monto_total_pagar: resultado.nuevoMontoTotalAPagar,
          saldo_pendiente: resultado.nuevoMontoTotalAPagar,
          ...freqPayload,
          fecha_desembolso: hoy,
          cobrador_registro_id: usuario?.id || null,
          cobrador_entrega_id: entregaId,
          numero_recibo_fisico: numeroReciboFisico.trim() || null,
        },
        log: {
          id: generarId(),
          saldo_pendiente_anterior: resultado.saldoPendienteAnterior,
          nuevo_desembolso: resultado.nuevaBaseNominal,
          base_nominal: resultado.nuevaBaseNominal,
          tasa_aplicada: resultado.tasaInteresAplicada ?? resultado.tasaAplicada,
          monto_total_a_pagar: resultado.nuevoMontoTotalAPagar,
          cuota_semanal: resultado.nuevaCuotaSemanal,
          cobrador_entrega_id: entregaId,
          plazo_semanas: plazoTotalN,
          efectivo_entregar: resultado.efectivoAEntregarAlCliente,
          semanas_prorroga: prorrogaN,
        },
      };

      if (online.online && usuario?.id) {
        // Nube primero (atómico): evita liquidar saldo sin crear el crédito nuevo.
        const nube = await renovarPrestamoEnNubeCobrador(usuario.id, payloadRenov);
        const apiLista = nube.success;
        const apiVieja =
          !apiLista &&
          (nube.status === 404 ||
            /404|no encontrada|Cannot POST|renovaciones/i.test(String(nube.message || '')));

        if (!apiLista && !apiVieja && !nube.offline) {
          return Alert.alert(
            'No se pudo renovar',
            nube.message || 'No se pudo registrar la renovación en la nube.'
          );
        }

        if (apiLista) {
          res = await registrarRenovacionConRefinanciamiento(
            String(prestamoId),
            {
              id: nube.id || nuevoId,
              cliente_id: String(clienteId),
              clasificacion_credito: clasificacionCredito,
              monto_desembolsado: resultado.nuevaBaseNominal,
              plazo_semanas: plazoTotalN,
              plazo_base_semanas: plazoBaseN,
              semanas_prorroga: prorrogaN,
              tasa_interes_aplicada: resultado.tasaInteresAplicada ?? resultado.tasaAplicada,
              ...freqPayload,
              fecha_desembolso: hoy,
              fiador: datosFiador,
              garantiasReutilizarIds: modoGarantias === 'reutilizar' ? garantiasSeleccionadas : [],
              garantiasNuevas: modoGarantias === 'nuevas' ? articulosNuevos : [],
              numero_recibo_fisico: numeroReciboFisico.trim() || null,
            },
            {
              ...resultado,
              nuevoMontoSolicitado: resultado.nuevaBaseNominal,
              nuevaBaseNominal: resultado.nuevaBaseNominal,
              efectivoAEntregarAlCliente: resultado.efectivoAEntregarAlCliente,
              saldoPendienteAnterior: resultado.saldoPendienteAnterior,
            },
            {
              cobradorOperoId: usuario?.id,
              cobradorEntregaId: entregaId,
              numeroReciboFisico: numeroReciboFisico.trim() || null,
              esAdmin: false,
              marcarSynced: true,
              pagoSaldoId: nube.pago_id || null,
              renovacionLogId: nube.renovacion_log_id || null,
            }
          );
          if (!res.success) {
            res = {
              success: true,
              nuevoPrestamoId: nube.id || nuevoId,
              clienteWhatsapp: nube.cliente_whatsapp,
            };
          } else {
            res = {
              ...res,
              nuevoPrestamoId: nube.id || res.nuevoPrestamoId || nuevoId,
              clienteWhatsapp: nube.cliente_whatsapp,
            };
          }
          sync = { success: true };
        } else {
          // API aún sin ruta o offline parcial: local + sync con protecciones.
          res = await registrarRenovacionConRefinanciamiento(
            String(prestamoId),
            {
              id: nuevoId,
              cliente_id: String(clienteId),
              monto_desembolsado: resultado.nuevaBaseNominal,
              plazo_semanas: plazoTotalN,
              plazo_base_semanas: plazoBaseN,
              semanas_prorroga: prorrogaN,
              tasa_interes_aplicada: resultado.tasaInteresAplicada ?? resultado.tasaAplicada,
              ...freqPayload,
              fecha_desembolso: hoy,
              fiador: datosFiador,
              garantiasReutilizarIds: modoGarantias === 'reutilizar' ? garantiasSeleccionadas : [],
              garantiasNuevas: modoGarantias === 'nuevas' ? articulosNuevos : [],
              numero_recibo_fisico: numeroReciboFisico.trim() || null,
            },
            {
              ...resultado,
              nuevoMontoSolicitado: resultado.nuevaBaseNominal,
              nuevaBaseNominal: resultado.nuevaBaseNominal,
              efectivoAEntregarAlCliente: resultado.efectivoAEntregarAlCliente,
              saldoPendienteAnterior: resultado.saldoPendienteAnterior,
            },
            {
              cobradorOperoId: usuario?.id,
              cobradorEntregaId: entregaId,
              numeroReciboFisico: numeroReciboFisico.trim() || null,
              esAdmin: false,
            }
          );
          if (!res.success) {
            return Alert.alert(
              'No se pudo renovar',
              res.error?.message || mensajeErrorSqlite(res.error) || 'Error al guardar en el teléfono.'
            );
          }
          sync = await sincronizarCobrador(usuario?.id);
        }
      } else {
        res = await registrarRenovacionConRefinanciamiento(
          String(prestamoId),
          {
            id: nuevoId,
            cliente_id: String(clienteId),
            monto_desembolsado: resultado.nuevaBaseNominal,
            plazo_semanas: plazoTotalN,
            plazo_base_semanas: plazoBaseN,
            semanas_prorroga: prorrogaN,
            tasa_interes_aplicada: resultado.tasaInteresAplicada ?? resultado.tasaAplicada,
            ...freqPayload,
            fecha_desembolso: hoy,
            fiador: datosFiador,
            garantiasNuevas: modoGarantias === 'nuevas' ? articulosNuevos : [],
            garantiasReutilizarIds: modoGarantias === 'reutilizar' ? garantiasSeleccionadas : [],
            numero_recibo_fisico: numeroReciboFisico.trim() || null,
          },
          {
            ...resultado,
            nuevoMontoSolicitado: resultado.nuevaBaseNominal,
            nuevaBaseNominal: resultado.nuevaBaseNominal,
            efectivoAEntregarAlCliente: resultado.efectivoAEntregarAlCliente,
            saldoPendienteAnterior: resultado.saldoPendienteAnterior,
          },
          {
            cobradorOperoId: usuario?.id,
            cobradorEntregaId: entregaId,
            numeroReciboFisico: numeroReciboFisico.trim() || null,
            esAdmin: esAdminCampo,
          }
        );

        if (!res.success) {
          return Alert.alert(
            'No se pudo renovar',
            res.error?.message || mensajeErrorSqlite(res.error) || 'Error al guardar en el teléfono.'
          );
        }

        sync = await sincronizarCobrador(usuario?.id);
      }
    }

    let documento = null;
    let telefonoCliente = clienteInfo.telefono?.trim() || '';
    try {
      const fechas = calcularFechasPrestamo({
        fecha_desembolso: hoy,
        plazo_semanas: plazoTotalN,
        dias_de_cobro: diasAgenda,
        tipo_frecuencia: tipoFrecuencia,
        dias_mes: tipoFrecuencia === TIPO_DIAS_MES ? diasMes : undefined,
      });
      const agendaCliente =
        typeof generarAgendaDeCobro === 'function'
          ? generarAgendaDeCobro(
              hoy,
              plazoTotalN,
              diasAgenda,
              resultado.cuotaPorDiaDeCobro ??
                Number((resultado.nuevaCuotaSemanal / (diasAgenda.length || 1)).toFixed(2)),
              { tipo_frecuencia: tipoFrecuencia, ...(tipoFrecuencia === TIPO_DIAS_MES ? { dias_mes: diasMes } : {}) }
            )
          : [];
      telefonoCliente =
        res.clienteWhatsapp?.telefono ||
        clienteInfo.telefono?.trim() ||
        (esAdminCampo ? '' : await obtenerTelefonoCliente(String(clienteId)));
      const msgCliente = mensajeCreditoAprobadoCliente({
        tipo: 'renovacion',
        nombreCliente: clienteInfo.nombre,
        fechaDesembolso: hoy,
        montoDesembolso: resultado.nuevaBaseNominal,
        nuevoDesembolso: resultado.nuevaBaseNominal,
        saldoAnterior: resultado.saldoPendienteAnterior,
        efectivoEntregar: resultado.efectivoAEntregarAlCliente,
        plazoSemanas: plazoTotalN,
        cuotaSemanal: resultado.nuevaCuotaSemanal,
        cuotaPorDia:
          resultado.cuotaPorDiaDeCobro ??
          Number((resultado.nuevaCuotaSemanal / (diasAgenda.length || 1)).toFixed(2)),
        montoTotalPagar: resultado.nuevoMontoTotalAPagar,
        diasCobro: diasAgenda,
        tipo_frecuencia: tipoFrecuencia,
        dias_mes: tipoFrecuencia === TIPO_DIAS_MES ? diasMes : undefined,
        agenda: agendaCliente,
        fechaVencimiento: fechas.fechaVencimiento,
      });
      documento = {
        tipo: 'renovacion',
        clienteNombre: clienteInfo.nombre,
        codigo_cliente: String(clienteId),
        cliente_id: String(clienteId),
        cedula: clienteInfo.cedula,
        fechaDesembolso: hoy,
        saldoAnterior: resultado.saldoPendienteAnterior,
        nuevoDesembolso: resultado.nuevaBaseNominal,
        montoDesembolso: resultado.nuevaBaseNominal,
        baseNominal: resultado.nuevaBaseNominal,
        plazoSemanas: plazoTotalN,
        tasaAplicada: resultado.tasaAplicada,
        tasaMensualPct: resultado.tasaMensualPct,
        tasaGlobalPct: resultado.tasaGlobalPct,
        interesTotal: resultado.interesTotal,
        montoTotalPagar: resultado.nuevoMontoTotalAPagar,
        cuotaSemanal: resultado.nuevaCuotaSemanal,
        cuotaPorDia: resultado.cuotaPorDiaDeCobro,
        visitasProgramadas: resultado.visitasProgramadas ?? null,
        efectivoEntregar: resultado.efectivoAEntregarAlCliente,
        pagoSaldoAnterior: resultado.saldoPendienteAnterior,
        fechaVencimiento: fechas.fechaVencimiento,
        ultimoDiaCobroSemana: fechas.ultimoDiaCobroSemana,
        cobradorOpero: usuario?.nombre,
        cobradorEntrega: nombreEntrega,
        prestamoNuevoId: res.nuevoPrestamoId,
        numeroReciboFisico: numeroReciboFisico.trim() || null,
        diasCobro: diasAgenda,
        tipo_frecuencia: tipoFrecuencia,
        periodicidad: tipoFrecuencia,
        dias_mes: tipoFrecuencia === TIPO_DIAS_MES ? diasMes : undefined,
        agenda: agendaCliente,
      };
      void notificarCreditoAprobado({
        nombreCliente: clienteInfo.nombre,
        mensaje: msgCliente,
        telefono: telefonoCliente,
        clienteId: String(clienteId),
      });
    } catch (docErr) {
      console.warn('Renovación guardada; documento omitido', mensajeErrorSqlite(docErr));
    }

    const avisoEntrega =
      entregaId && entregaId !== usuario?.id
        ? `\n\n${entregaSel?.nombre || 'Responsable'} verá la entrega en "Entregas pendientes".`
        : '';
    const syncLine = esAdminCampo
      ? 'Registrado en la nube.'
      : sync.success
        ? 'Sincronizado con la nube.'
        : 'Guardado local — sync pendiente.';

    Alert.alert(
      'Renovación lista',
      `Se registró correctamente.\n${liq?.mensajeExito || ''}\nNuevo saldo: ${fmt(resultado.nuevoMontoTotalAPagar)}.\n${syncLine}${avisoEntrega}`,
      documento
        ? [
            {
              text: 'Ver documento',
              onPress: () => {
                setDocModal({
                  visible: true,
                  documento,
                  prestamoId: res.nuevoPrestamoId,
                  telefono: telefonoCliente,
                  numeroRecibo: numeroReciboFisico.trim(),
                });
              },
            },
          ]
        : [{ text: 'OK' }]
    );
    } catch (e) {
      Alert.alert('No se pudo renovar', mensajeErrorSqlite(e));
    } finally {
      renovandoRef.current = false;
      setProcesando(false);
    }
  };



  return (

    <SafeAreaView style={styles.safe}>

      <KeyboardFormScreen contentContainerStyle={styles.content}>

        <ScreenHeader
          titulo="Renovar prestamo"
          subtitulo={
            [clienteInfo.codigo, clienteInfo.nombre].filter(Boolean).join(' · ') ||
            `${BRAND.nombre} · Saldo ${fmt(saldoNum)}`
          }
          backTo={RUTAS.cobradorCreditos}
        />

        {!finListo || cargandoInicial ? (
          <LoadingBlock mensaje="Cargando datos de renovación..." />
        ) : null}

        {finListo && !cargandoInicial ? (
        <>
        <View style={styles.explicacionBox}>
          <Text style={styles.explicacionTitulo}>Cómo funciona la renovación</Text>
          <Text style={styles.explicacion}>
            El recibo y el interés se calculan sobre el monto de renovación. El saldo anterior se cobra al cobrador y el crédito viejo queda pagado.
          </Text>
          <Text style={styles.explicacion}>
            Si el recibo es mayor al saldo, se le entrega la diferencia. Si es menor, ella paga la diferencia. Si es igual, no hay entrega ni aporte.
          </Text>
        </View>

        <Text style={styles.saldoActual}>
          Saldo pendiente actual: {fmt(saldoNum)}
        </Text>

        {clienteId && (

          <View style={styles.section}>

            <Text style={styles.sectionTitle}>Fiador y garantias</Text>

            <SeccionFiadorGarantias

              clienteId={String(clienteId)}

              prestamoAnteriorId={prestamoId ? String(prestamoId) : null}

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



        <FormField

          label="Monto de renovación / recibo (C$)"

          icon="money-bill-wave"

          keyboardType="numeric"

          value={nuevoDesembolso}

          onChangeText={(v) => { setNuevoDesembolso(v); setResultado(null); }}

        />
        <Text style={styles.mesesHint}>Sobre este monto se calcula el interés. No es el efectivo en mano.</Text>

        <FormField

          label="Semanas base (interes)"

          icon="calendar-week"

          keyboardType="numeric"

          value={plazoBase}

          onChangeText={(v) => { setPlazoBase(v); setResultado(null); }}

        />

        {plazoBaseNum > 0 && (

          <Text style={styles.mesesHint}>= {formatearMesesFinancieros(plazoBaseNum)} · define la tasa global</Text>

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

          onChange={(v) => { setTasaMensualPct(v); setResultado(null); }}

          resumenGlobal={plazoBaseNum > 0 ? resumenTasa.etiqueta : null}

        />

        <SelectorClasificacionCredito
          value={clasificacionCredito}
          editable={!clienteInfo?.clasificacion_credito}
          preguntar={!clienteInfo?.clasificacion_credito}
          onChange={(clase) => {
            setClasificacionCredito(clase);
            setTasaMensualPct(String(tasaMensualSugerida(clase)));
            setResultado(null);
          }}
        />



        <Text style={styles.sectionTitle}>Frecuencia de cobro</Text>

        <SelectorFrecuenciaCobro
          soloSemanal
          tipo={tipoFrecuencia}
          dias={diasCobro}
          diasMes={diasMes}
          fechaDesembolso={esAdminCampo ? fechaOperacion : hoyISO()}
          onChange={(next) => {
            if (Array.isArray(next)) {
              setDiasCobro(next);
              return;
            }
            setTipoFrecuencia(next.tipo || TIPO_SEMANAL);
            setDiasCobro(next.dias || FRECUENCIA_DEFAULT);
            setDiasMes(next.diasMes || [15, 30]);
            setResultado(null);
          }}
        />



        <SelectorEntregaEfectivo
          cobradorActualId={usuario?.id}
          valor={entregaEfectivoId}
          onChange={setEntregaEfectivoId}
          opcionesExternas={esAdminCampo ? opcionesEntregaNube : null}
        />

        {esAdminCampo ? (
          <SelectorFechaOperacion
            fecha={fechaOperacion}
            onChange={(f) => {
              setFechaOperacion(f);
              setResultado(null);
            }}
            label="Fecha de la renovación"
          />
        ) : null}

        <PrimaryButton title="Simular renovacion" icon="calculator" onPress={calcular} />

        {resultado && (

          <View style={styles.res}>

            <Text style={styles.resTitulo}>Simulación</Text>
            <Text style={styles.line}>Saldo actual: {fmt(resultado.saldoPendienteAnterior)}</Text>
            <Text style={styles.line}>Se renueva con: {fmt(resultado.nuevaBaseNominal)}</Text>
            <Text style={[styles.line, styles.lineHighlight]}>
              {resultado.liquidacion?.lineaEfectivo ||
                (resultado.efectivoAEntregarAlCliente < -0.009
                  ? `Ella paga: ${fmt(-resultado.efectivoAEntregarAlCliente)}`
                  : `Se le entrega: ${fmt(resultado.efectivoAEntregarAlCliente)}`)}
            </Text>
            <Text style={styles.lineHint}>
              El cobro del saldo suma al cumplimiento del cobrador y deja el crédito anterior en Pagado.
            </Text>
            <Text style={styles.line}>
              Tasa: {resultado.tasaMensualPct}%/mes → {resultado.tasaGlobalPct}% global
            </Text>
            {resultado.semanasProrroga > 0 ? (
              <Text style={styles.line}>
                Plazo: {resultado.plazoTotalSemanas} sem ({resultado.plazoBaseSemanas}+{resultado.semanasProrroga})
              </Text>
            ) : null}
            <Text style={styles.line}>Interés (sobre el recibo): {fmt(resultado.interesTotal)}</Text>
            <Text style={styles.line}>Total a pagar del nuevo crédito: {fmt(resultado.nuevoMontoTotalAPagar)}</Text>
            <Text style={styles.line}>
              {tipoFrecuencia === TIPO_DIAS_MES ? 'Cuota por visita' : 'Cuota semanal'}:{' '}
              {fmt(
                tipoFrecuencia === TIPO_DIAS_MES
                  ? resultado.cuotaPorDiaDeCobro
                  : resultado.nuevaCuotaSemanal
              )}
            </Text>

            <Text style={styles.line}>

              Por visita (
              {etiquetaFrecuencia({
                tipo_frecuencia: tipoFrecuencia,
                dias_de_cobro: tipoFrecuencia === TIPO_DIAS_MES ? diasMes : diasCobro,
                dias_mes: diasMes,
              })}
              ): {fmt(resultado.cuotaPorDiaDeCobro)}

            </Text>

            <FormField
              label="N° recibo físico (opcional)"
              icon="file-alt"
              value={numeroReciboFisico}
              onChangeText={setNumeroReciboFisico}
              placeholder="Puede registrarlo después"
            />

            <PrimaryButton
              title={procesando ? 'Registrando...' : 'Confirmar renovacion'}
              icon="sync-alt"
              onPress={confirmar}
              color={COLORS.success}
              disabled={procesando}
            />

          </View>

        )}
        </>
        ) : null}

      </KeyboardFormScreen>

      <ModalDocumentoCredito
        visible={docModal.visible}
        onClose={() => {
          setDocModal({ visible: false, documento: null, prestamoId: null, telefono: null });
          goBackOr(RUTAS.cobradorCreditos);
        }}
        titulo="Renovación de crédito"
        subtitulo={clienteInfo.nombre}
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

  explicacionBox: {
    backgroundColor: '#ecfdf5',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#a7f3d0',
    padding: 14,
    marginBottom: 14,
    gap: 6,
  },

  explicacionTitulo: { fontSize: 14, fontWeight: '800', color: '#065f46', marginBottom: 2 },

  explicacion: { fontSize: 12.5, color: '#064e3b', lineHeight: 18 },

  saldoActual: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.text,
    marginBottom: 12,
  },

  section: { marginBottom: 8 },

  sectionTitle: { fontSize: 15, fontWeight: '800', color: COLORS.text, marginTop: 8, marginBottom: 10 },

  mesesHint: { fontSize: 12, color: '#0f766e', fontWeight: '700', marginTop: -4, marginBottom: 12 },

  res: {
    marginTop: 16,
    backgroundColor: COLORS.white,
    padding: 16,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 8,
  },

  resTitulo: { fontSize: 15, fontWeight: '800', color: COLORS.primary || COLORS.text, marginBottom: 4 },

  line: { fontSize: 14, color: COLORS.text, fontWeight: '600' },

  lineHighlight: { fontSize: 15, color: '#065f46', fontWeight: '800' },

  lineHint: { fontSize: 12, color: COLORS.textMuted, fontWeight: '500', marginBottom: 4, lineHeight: 17 },

});


