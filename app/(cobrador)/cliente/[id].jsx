import React, { useEffect, useState } from 'react';

import { View, Text, StyleSheet, TouchableOpacity, Alert, ScrollView } from 'react-native';

import { SafeAreaView } from 'react-native-safe-area-context';

import { useLocalSearchParams, router } from 'expo-router';

import { irA, destinoTrasExpediente } from '../../../src/utils/navigation';

import { useAuthStore } from '../../../src/store/useAuthStore';

import { esAdminCampo as checkAdminCampo } from '../../../src/utils/rolOperativo';

import { usePermiso } from '../../../src/hooks/usePermiso';

import {

  obtenerDetalleCliente,

  obtenerPrestamoParaDocumento,

  registrarGestionNoPago,

  actualizarCoordsCliente,
  listarHistorialPrestamosCliente,

} from '../../../src/database/queries';

import { adminGetClientes, adminGetPrestamos, adminGetEstadoCuentaCliente, adminGetGarantiasPrestamo } from '../../../src/services/adminCloud';
import { cobradorGetHistorialPrestamosCliente } from '../../../src/services/cobradorCloud';
import { verificarConexionServidor } from '../../../src/services/api';
import { evaluarElegibilidadCredito } from '../../../src/utils/prestamoReglas';
import { obtenerGpsCampo, capturarUbicacionRegistro } from '../../../src/utils/geolocalizacion';
import { sincronizarCobrador } from '../../../src/services/cobradorEngine';
import ModalGarantias from '../../../src/components/ModalGarantias';
import ModalAgregarGarantias from '../../../src/components/ModalAgregarGarantias';
import ModalSituacionCuotas from '../../../src/components/ModalSituacionCuotas';
import ModalHistorialCumplimiento from '../../../src/components/ModalHistorialCumplimiento';
import LoadingBlock from '../../../src/components/LoadingBlock';
import BotonDocumentoCredito from '../../../src/components/BotonDocumentoCredito';
import { documentoDesdePrestamoRow } from '../../../src/utils/entregaDesembolso';
import { ScreenHeader, FaIcon } from '../../../src/components/ui';
import { COLORS, fmt } from '../../../src/constants/theme';

const MOTIVOS = [

  'No estaba en casa / local cerrado',

  'Promesa de pago posterior',

  'Negativa total a pagar',

  'Cliente viajando / ausente',

];



export default function PerfilClienteScreen() {

  const { id, prestamo, from } = useLocalSearchParams();

  const clienteId = String(id);

  const { usuario, rol } = useAuthStore();

  const esAdminCampo = checkAdminCampo(rol);

  const volverLista = () => irA(destinoTrasExpediente(from, esAdminCampo));

  const puedeNoPago = usePermiso('no_pago');

  const puedeRenovar = usePermiso('prestamos.renovar');

  const puedePrestamo = usePermiso('prestamos.crear');

  const [data, setData] = useState(null);

  const [docRow, setDocRow] = useState(null);

  const [modalGarantia, setModalGarantia] = useState(false);
  const [modalAgregarGarantia, setModalAgregarGarantia] = useState(false);
  const [modalCuotas, setModalCuotas] = useState(false);
  const [modalHistorialCumpl, setModalHistorialCumpl] = useState(false);
  const [cargando, setCargando] = useState(true);

  const [actualizandoGps, setActualizandoGps] = useState(null);
  const [historialPrestamos, setHistorialPrestamos] = useState([]);



  useEffect(() => {

    cargar();

  }, [clienteId, esAdminCampo]);



  const cargarHistorial = async () => {
    try {
      if (esAdminCampo) {
        const res = await adminGetEstadoCuentaCliente(clienteId);
        setHistorialPrestamos(res?.success ? res.prestamos || [] : []);
        return;
      }
      const online = await verificarConexionServidor();
      if (online.online && usuario?.id) {
        const res = await cobradorGetHistorialPrestamosCliente(usuario.id, clienteId);
        if (res?.success) {
          setHistorialPrestamos(res.data || []);
          return;
        }
      }
      setHistorialPrestamos(await listarHistorialPrestamosCliente(clienteId));
    } catch {
      setHistorialPrestamos([]);
    }
  };

  const cargar = async () => {
    setCargando(true);
    try {
    if (esAdminCampo) {

      const resEstado = await adminGetEstadoCuentaCliente(clienteId);

      if (!resEstado?.success || !resEstado.cliente) {

        setData(null);

        setDocRow(null);
        setHistorialPrestamos([]);

        return;

      }

      const cliente = resEstado.cliente;
      const historial = resEstado.prestamos || [];
      setHistorialPrestamos(historial);

      const prestamoActivo =
        resEstado.prestamo_activo || historial.find((p) => p.estado === 'Activo') || null;

      let garantias = [];
      if (prestamoActivo?.id) {
        const resGar = await adminGetGarantiasPrestamo(prestamoActivo.id);
        if (resGar?.success) garantias = resGar.data || [];
      }
      setData({ cliente, prestamo: prestamoActivo, garantias, pagos: resEstado.pagos || [] });

      if (prestamoActivo) {
        // Completar campos de renovación desde listado (estado-cuenta a veces no los trae).
        let renovExtra = {};
        try {
          const resPre = await adminGetPrestamos();
          const full = (resPre?.data || []).find((p) => p.id === prestamoActivo.id);
          if (full) {
            renovExtra = {
              renovacion_previa_id: full.renovacion_previa_id,
              saldo_pendiente_anterior: full.saldo_pendiente_anterior,
              nuevo_desembolso: full.nuevo_desembolso,
              base_nominal: full.base_nominal,
              efectivo_entregar: full.efectivo_entregar,
              numero_recibo_fisico: full.numero_recibo_fisico ?? prestamoActivo.numero_recibo_fisico,
              cobrador_registro_nombre: full.cobrador_registro_nombre,
              cobrador_entrega_nombre: full.cobrador_entrega_nombre,
              cobrador_opero_nombre: full.cobrador_opero_nombre,
            };
          }
        } catch {
          /* ignore */
        }

        setDocRow({
          ...prestamoActivo,
          ...renovExtra,
          nombre_completo: cliente.nombre_completo,
          cliente_id: cliente.id || clienteId,
          cedula: cliente.cedula,
          telefono: cliente.telefono,
          cobrador_registro_nombre:
            renovExtra.cobrador_registro_nombre ||
            renovExtra.cobrador_opero_nombre ||
            prestamoActivo.registrado_por,
          cobrador_entrega_nombre:
            renovExtra.cobrador_entrega_nombre || prestamoActivo.entregado_por,
        });
      } else {
        setDocRow(null);
      }

      return;

    }

    const d = await obtenerDetalleCliente(clienteId);

    setData(d);

    if (d?.prestamo?.id) {

      const row = await obtenerPrestamoParaDocumento(d.prestamo.id);

      setDocRow(row);

    } else {

      setDocRow(null);

    }

    await cargarHistorial();
    } finally {
      setCargando(false);
    }
  };



  const gestionarNoPago = async (motivo) => {

    const prestamoId = prestamo || data?.prestamo?.id;

    if (!prestamoId) return Alert.alert('Error', 'No hay prestamo activo.');

    const gps = await obtenerGpsCampo();

    const res = await registrarGestionNoPago(

      prestamoId,

      usuario?.id,

      motivo,

      gps.latitude ?? 0,

      gps.longitude ?? 0

    );

    if (res.success) {

      Alert.alert('Gestion registrada', `Motivo: ${motivo}`);

      volverLista();

      void sincronizarCobrador(usuario?.id, { redescargarRuta: false });

    } else {

      Alert.alert('Error', res.error);

    }

  };



  const actualizarUbicacionCliente = async (tipo = 'domicilio') => {
    setActualizandoGps(tipo);
    try {
      const loc = await capturarUbicacionRegistro();
      if (!loc.success) return Alert.alert('GPS no disponible', loc.error);
      await actualizarCoordsCliente(clienteId, loc.latitude, loc.longitude, { tipo });
      await cargar();
      sincronizarCobrador(usuario?.id, { redescargarRuta: false });
      Alert.alert(
        tipo === 'cobro' ? 'Punto de cobro actualizado' : 'Ubicación domicilio actualizada',
        `${loc.latitude}, ${loc.longitude}${loc.accuracy ? ` (±${loc.accuracy} m)` : ''}`
      );
    } catch (e) {
      Alert.alert('Error', e.message || 'No se pudo actualizar la ubicacion');
    } finally {
      setActualizandoGps(null);
    }
  };



  if (cargando || !data?.cliente) {

    return (

      <SafeAreaView style={styles.safe}>

        <View style={styles.content}>

          <ScreenHeader titulo="Expediente" onBack={volverLista} />

          <LoadingBlock mensaje={cargando ? 'Cargando expediente...' : 'Cliente no encontrado'} />

        </View>

      </SafeAreaView>

    );

  }



  const { cliente, prestamo: p, garantias, pagos } = data;

  const eleg = evaluarElegibilidadCredito({

    prestamo_id: p?.id,

    saldo_pendiente: p?.saldo_pendiente || 0,

  });



  return (

    <SafeAreaView style={styles.safe}>

      <ScrollView contentContainerStyle={styles.content}>

        <ScreenHeader

          titulo={cliente.nombre_completo}

          subtitulo={cliente.cedula}

          onBack={volverLista}

        />



        <View style={styles.accionesCumpl}>
          <TouchableOpacity
            style={styles.accionBtn}
            onPress={() => setModalCuotas(true)}
            activeOpacity={0.85}
          >
            <View style={[styles.accionIcon, { backgroundColor: '#fef2f2' }]}>
              <FaIcon name="exclamation-circle" size={18} color={COLORS.danger} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.accionTit}>Cuotas y mora</Text>
              <Text style={styles.accionSub}>Pendientes / atrasadas · nube</Text>
            </View>
            <FaIcon name="chevron-right" size={14} color={COLORS.textLight} />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.accionBtn}
            onPress={() => setModalHistorialCumpl(true)}
            activeOpacity={0.85}
          >
            <View style={[styles.accionIcon, { backgroundColor: '#eff6ff' }]}>
              <FaIcon name="history" size={18} color={COLORS.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.accionTit}>Historial</Text>
              <Text style={styles.accionSub}>Créditos y abonos · cumplimiento</Text>
            </View>
            <FaIcon name="chevron-right" size={14} color={COLORS.textLight} />
          </TouchableOpacity>
        </View>

        <View style={styles.card}>

          <Text style={styles.cardTitle}>Contacto</Text>

          <Text style={styles.line}>{cliente.telefono || 'Sin telefono'}</Text>

          <Text style={styles.line}>{cliente.direccion || 'Sin direccion'}</Text>

          <Text style={styles.line}>
            GPS domicilio:{' '}
            {cliente.latitud != null && cliente.longitud != null
              ? `${cliente.latitud}, ${cliente.longitud}`
              : 'Sin coordenadas'}
          </Text>
          <Text style={styles.line}>
            GPS punto de cobro:{' '}
            {cliente.latitud_cobro != null && cliente.longitud_cobro != null
              ? `${cliente.latitud_cobro}, ${cliente.longitud_cobro}`
              : 'Sin coordenadas'}
          </Text>
          <Text style={styles.gpsNota}>
            Al cobrar se guarda el GPS del cobrador en ese momento; puede no coincidir con estos puntos.
          </Text>
          <TouchableOpacity
            style={[styles.gpsBtn, actualizandoGps === 'domicilio' && styles.gpsBtnDisabled]}
            onPress={() => actualizarUbicacionCliente('domicilio')}
            disabled={!!actualizandoGps}
          >
            <Text style={styles.gpsBtnTxt}>
              {actualizandoGps === 'domicilio' ? 'Capturando GPS...' : 'Actualizar GPS domicilio'}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.gpsBtn, { marginTop: 8, backgroundColor: '#ecfdf5' }, actualizandoGps === 'cobro' && styles.gpsBtnDisabled]}
            onPress={() => actualizarUbicacionCliente('cobro')}
            disabled={!!actualizandoGps}
          >
            <Text style={[styles.gpsBtnTxt, { color: '#047857' }]}>
              {actualizandoGps === 'cobro' ? 'Capturando GPS...' : 'Actualizar GPS punto de cobro'}
            </Text>
          </TouchableOpacity>

        </View>



        {p && (

          <View style={styles.card}>

            <Text style={styles.cardTitle}>Prestamo activo</Text>

            <Text style={styles.line}>Desembolso: {fmt(p.monto_desembolsado)}</Text>

            <Text style={styles.line}>Saldo: {fmt(p.saldo_pendiente)}</Text>

            <Text style={styles.line}>Cuota semanal: {fmt(p.cuota_semanal_base)}</Text>

            <Text style={styles.line}>Plazo: {p.plazo_semanas} semanas</Text>

            <Text style={styles.lineEstado}>{eleg.estadoLabel}</Text>

            {docRow?.cobrador_registro_nombre || docRow?.cobrador_opero_nombre ? (
              <Text style={styles.lineMeta}>
                Registrado por: {docRow.cobrador_opero_nombre || docRow.cobrador_registro_nombre}
              </Text>
            ) : null}
            {docRow?.cobrador_entrega_nombre &&
            docRow.cobrador_entrega_nombre !==
              (docRow.cobrador_opero_nombre || docRow.cobrador_registro_nombre) ? (
              <Text style={styles.lineMeta}>
                Entrega de efectivo: {docRow.cobrador_entrega_nombre}
              </Text>
            ) : docRow?.cobrador_registro_nombre && !docRow?.cobrador_entrega_nombre ? (
              <Text style={styles.lineMeta}>
                Entrega: mismo cobrador ({docRow.cobrador_registro_nombre})
              </Text>
            ) : null}

            {docRow ? (

              <>

                <Text style={styles.docHint}>

                  Reenviar: texto WhatsApp, imagen, PDF o imprimir · recibo físico después

                </Text>

                <BotonDocumentoCredito

                  documento={documentoDesdePrestamoRow(docRow, null, { desembolsadoPorAdmin: esAdminCampo })}

                  prestamoId={p.id}

                  telefono={cliente.telefono}

                  numeroReciboFisico={p.numero_recibo_fisico || ''}

                  modoNube={esAdminCampo}

                  cobradorId={esAdminCampo ? null : usuario?.id}

                  compact

                />

              </>

            ) : null}

            {puedeRenovar && eleg.puedeRenovar && (

              <TouchableOpacity

                style={styles.renovarBtn}

                onPress={() => router.push(`/(cobrador)/renovar-prestamo?prestamoId=${p.id}&clienteId=${clienteId}&saldo=${p.saldo_pendiente}`)}

              >

                <Text style={styles.renovarTxt}>Renovar prestamo</Text>

              </TouchableOpacity>

            )}

          </View>

        )}



        {!p && puedePrestamo && eleg.puedeNuevoCredito && (

          <TouchableOpacity

            style={styles.nuevoBtn}

            onPress={() => router.push(`/(cobrador)/nuevo-prestamo?clienteId=${clienteId}`)}

          >

            <Text style={styles.nuevoBtnTxt}>Otorgar nuevo credito</Text>

          </TouchableOpacity>

        )}



        {p && puedePrestamo && eleg.puedeNuevoCredito && (

          <TouchableOpacity

            style={styles.nuevoBtn}

            onPress={() => router.push(`/(cobrador)/nuevo-prestamo?clienteId=${clienteId}`)}

          >

            <Text style={styles.nuevoBtnTxt}>Otorgar nuevo credito</Text>

          </TouchableOpacity>

        )}



        {historialPrestamos.length > 0 ? (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Historial de creditos ({historialPrestamos.length})</Text>
            {historialPrestamos.map((hp) => (
              <View key={hp.id} style={styles.histItem}>
                <Text style={styles.histTitulo}>
                  {hp.renovacion_previa_id ? 'Renovacion' : 'Credito'} · {hp.estado}
                  {hp.estado === 'Activo' ? ' (actual)' : ''}
                </Text>
                <Text style={styles.line}>
                  {hp.fecha_desembolso
                    ? new Date(hp.fecha_desembolso).toLocaleDateString('es-NI')
                    : '—'}{' '}
                  · Desembolso {fmt(hp.monto_desembolsado)}
                  {Number(hp.saldo_pendiente) > 0 ? ` · Saldo ${fmt(hp.saldo_pendiente)}` : ''}
                </Text>
                {hp.registrado_por ? (
                  <Text style={styles.lineMeta}>Registro: {hp.registrado_por}</Text>
                ) : null}
                {hp.entregado_por && hp.entregado_por !== hp.registrado_por ? (
                  <Text style={styles.lineMeta}>Entrega: {hp.entregado_por}</Text>
                ) : null}
              </View>
            ))}
          </View>
        ) : null}



        {puedeNoPago && (

        <View style={styles.card}>

          <Text style={styles.cardTitle}>Gestion sin pago (GPS obligatorio)</Text>

          {MOTIVOS.map((m) => (

            <TouchableOpacity key={m} style={styles.motivoBtn} onPress={() => gestionarNoPago(m)}>

              <Text style={styles.motivoTxt}>{m}</Text>

            </TouchableOpacity>

          ))}

        </View>

        )}



        {p?.estado === 'Activo' ? (
          <TouchableOpacity style={styles.garBtnAdd} onPress={() => setModalAgregarGarantia(true)}>
            <Text style={styles.garBtnAddTxt}>+ Agregar garantías al crédito</Text>
          </TouchableOpacity>
        ) : null}

        <TouchableOpacity style={styles.garBtn} onPress={() => setModalGarantia(true)}>

          <Text style={styles.garBtnTxt}>Ver garantías del crédito ({garantias.length})</Text>

        </TouchableOpacity>



        {pagos.length > 0 && (

          <View style={styles.card}>

            <Text style={styles.cardTitle}>Ultimos pagos</Text>

            {pagos.slice(0, 5).map((pg) => (

              <Text key={pg.id} style={styles.line}>

                {fmt(pg.monto_pagado)} — {new Date(pg.fecha_pago).toLocaleDateString('es-NI')}

              </Text>

            ))}

          </View>

        )}



        <ModalGarantias visible={modalGarantia} onClose={() => setModalGarantia(false)} garantias={garantias} />
        <ModalAgregarGarantias
          visible={modalAgregarGarantia}
          onClose={() => setModalAgregarGarantia(false)}
          prestamoId={p?.id}
          clienteId={clienteId}
          esAdminCampo={esAdminCampo}
          cobradorId={usuario?.id}
          onGuardado={cargar}
        />
        <ModalSituacionCuotas
          visible={modalCuotas}
          onClose={() => setModalCuotas(false)}
          clienteId={clienteId}
          esAdminCampo={esAdminCampo}
          cobradorId={usuario?.id}
        />
        <ModalHistorialCumplimiento
          visible={modalHistorialCumpl}
          onClose={() => setModalHistorialCumpl(false)}
          clienteId={clienteId}
          esAdminCampo={esAdminCampo}
          cobradorId={usuario?.id}
        />

      </ScrollView>

    </SafeAreaView>

  );

}



const styles = StyleSheet.create({

  safe: { flex: 1, backgroundColor: COLORS.bgScreen },

  content: { padding: 20, paddingBottom: 40 },

  loading: { textAlign: 'center', color: COLORS.textMuted, marginTop: 40 },

  card: { backgroundColor: COLORS.white, borderRadius: 16, padding: 18, marginBottom: 14, borderWidth: 1, borderColor: COLORS.border },

  cardTitle: { fontSize: 14, fontWeight: '800', color: COLORS.primary, marginBottom: 10 },

  accionesCumpl: { gap: 10, marginBottom: 14 },
  accionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: COLORS.white,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  accionIcon: {
    width: 42,
    height: 42,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  accionTit: { fontSize: 15, fontWeight: '800', color: COLORS.text },
  accionSub: { fontSize: 12, color: COLORS.textMuted, marginTop: 2 },

  line: { fontSize: 14, color: COLORS.text, marginBottom: 4 },

  gpsBtn: { marginTop: 10, backgroundColor: '#ecfdf5', padding: 12, borderRadius: 10, alignItems: 'center' },
  gpsBtnDisabled: { opacity: 0.6 },

  gpsNota: { fontSize: 11, color: '#64748b', marginTop: 8, lineHeight: 16 },

  gpsBtnTxt: { color: '#0f766e', fontWeight: '700', fontSize: 13 },

  lineEstado: { fontSize: 12, color: COLORS.textMuted, fontWeight: '700', marginTop: 8 },

  lineMeta: { fontSize: 12, color: COLORS.textMuted, marginTop: 2 },

  histItem: {
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingTop: 10,
    marginTop: 10,
    gap: 2,
  },

  histTitulo: { fontSize: 13, fontWeight: '700', color: COLORS.text },

  docHint: { fontSize: 11, color: COLORS.textMuted, marginTop: 10, marginBottom: 4, textAlign: 'center' },

  motivoBtn: { backgroundColor: COLORS.dangerBg, padding: 14, borderRadius: 12, marginBottom: 8 },

  motivoTxt: { color: COLORS.danger, fontWeight: '600', fontSize: 14 },

  garBtnAdd: { backgroundColor: '#ecfdf5', padding: 14, borderRadius: 12, alignItems: 'center', marginBottom: 10, borderWidth: 1, borderColor: '#99f6e4' },
  garBtnAddTxt: { color: '#0f766e', fontWeight: '800', fontSize: 14 },
  garBtn: { backgroundColor: '#eff6ff', padding: 16, borderRadius: 14, alignItems: 'center', marginBottom: 16 },
  garBtnTxt: { color: COLORS.primary, fontWeight: '700' },

  renovarBtn: { marginTop: 12, backgroundColor: '#fff7ed', padding: 14, borderRadius: 12, alignItems: 'center' },

  renovarTxt: { color: '#ea580c', fontWeight: '700' },

  nuevoBtn: { backgroundColor: '#ecfdf5', padding: 14, borderRadius: 12, alignItems: 'center', marginBottom: 14, borderWidth: 1, borderColor: '#6ee7b7' },

  nuevoBtnTxt: { color: '#0f766e', fontWeight: '700' },

});

