import React, { useCallback, useMemo, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  RefreshControl,
  ActivityIndicator,
  Alert,
  TextInput,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { useAuthStore } from '../../src/store/useAuthStore';
import { esAdminCampo as checkAdminCampo } from '../../src/utils/rolOperativo';
import { usePermiso } from '../../src/hooks/usePermiso';
import { useTabScreenInsets } from '../../src/hooks/useTabScreenInsets';
import { useDatosCobrador } from '../../src/hooks/useDatosCobrador';
import { useSyncStore } from '../../src/store/useSyncStore';
import {
  obtenerParadasRutaMapa,
  contarEntregasPendientes,
  listarClientesCobrador,
  obtenerPrestamoParaDocumento,
} from '../../src/database/queries';
import { adminGetClientes, adminGetPrestamos } from '../../src/services/adminCloud';
import { documentoDesdePrestamoRow } from '../../src/utils/entregaDesembolso';
import ModalDocumentoCredito from '../../src/components/ModalDocumentoCredito';
import { normalizarCedula } from '../../src/utils/cedulaNic';
import { RUTAS, irClienteDetalle } from '../../src/utils/navigation';
import { evaluarElegibilidadCredito } from '../../src/utils/prestamoReglas';
import {
  codigoCliente,
  formatearBusquedaClienteInput,
  coincideBusquedaCliente,
} from '../../src/utils/cliente';
import { BrandMark } from '../../src/components/BrandLogo';
import VistaDualNav from '../../src/components/VistaDualNav';
import { FaIcon } from '../../src/components/ui';
import { COLORS, SHADOW, fmt } from '../../src/constants/theme';

export default function CreditosScreen() {
  const { usuario, rol } = useAuthStore();
  const esAdminCampo = checkAdminCampo(rol);
  const { scrollPaddingBottom } = useTabScreenInsets(24);
  const sincronizando = useSyncStore((s) => s.sincronizando);
  const puedeCliente = usePermiso('clientes.crear');
  const puedePrestamo = usePermiso('prestamos.crear');
  const puedeRenovar = usePermiso('prestamos.renovar');
  const puedeProrroga = usePermiso('prorrogas');
  const [clientes, setClientes] = useState([]);
  const [prestamosNube, setPrestamosNube] = useState({});
  const [cargando, setCargando] = useState(true);
  const [entregasPend, setEntregasPend] = useState(0);
  const [docModal, setDocModal] = useState({
    visible: false,
    documento: null,
    prestamoId: null,
    telefono: null,
    numeroRecibo: '',
    subtitulo: '',
  });
  const [cargandoDoc, setCargandoDoc] = useState(false);
  const [busqueda, setBusqueda] = useState('');

  const clientesFiltrados = useMemo(() => {
    if (!busqueda.trim()) return clientes;
    return clientes.filter((item) => coincideBusquedaCliente(item, busqueda));
  }, [clientes, busqueda]);

  const recargarLocal = useCallback(async () => {
    if (esAdminCampo) {
      const [resCli, resPre] = await Promise.all([adminGetClientes(), adminGetPrestamos()]);
      if (resCli.success) {
        const activosLista = (resPre?.data || []).filter((p) => p.estado === 'Activo');
        const activos = new Map(activosLista.map((p) => [p.cliente_id, p]));
        const porId = {};
        for (const p of activosLista) porId[p.id] = p;
        setPrestamosNube(porId);
        setClientes(
          (resCli.data || []).map((c) => {
            const p = activos.get(c.id);
            return {
              cliente_id: c.id,
              nombre_completo: c.nombre_completo,
              cedula: normalizarCedula(c.cedula) || c.cedula,
              telefono: c.telefono,
              direccion: c.direccion,
              cobrador_asignado: c.cobrador_nombre,
              prestamo_id: p?.id,
              saldo_pendiente: p?.saldo_pendiente,
              estado: p?.estado,
            };
          })
        );
      }
    } else {
      const lista = await listarClientesCobrador(usuario?.id);
      const paradas = await obtenerParadasRutaMapa(usuario?.id);
      const paradaPorCliente = new Map(paradas.map((p) => [p.cliente_id, p]));
      setClientes(
        lista.map((c) => {
          const p = paradaPorCliente.get(c.id);
          return {
            cliente_id: c.id,
            nombre_completo: c.nombre_completo,
            cedula: normalizarCedula(c.cedula) || c.cedula,
            telefono: c.telefono,
            direccion: c.direccion,
            prestamo_id: p?.prestamo_id,
            saldo_pendiente: p?.saldo_pendiente,
            estado: p?.estado_prestamo,
          };
        })
      );
    }
    setCargando(false);
  }, [usuario?.id, esAdminCampo]);

  const { actualizar } = useDatosCobrador(usuario?.id, recargarLocal, {
    soloNube: esAdminCampo,
    syncEnFocus: false,
    minIntervalMs: 60000,
  });

  useFocusEffect(
    useCallback(() => {
      if (!usuario?.id) return;
      contarEntregasPendientes(usuario.id).then(setEntregasPend);
    }, [usuario?.id])
  );

  const refrescar = useCallback(async () => {
    setCargando(true);
    await actualizar({ forzar: true });
  }, [actualizar]);

  const abrirDocumento = async (item) => {
    if (!item.prestamo_id || cargandoDoc) return;
    setCargandoDoc(true);
    try {
      let row = null;
      if (esAdminCampo) {
        // Siempre refrescar de nube: el cache puede no traer saldo/efectivo de renovación.
        const resPre = await adminGetPrestamos();
        if (resPre.success) {
          const lista = resPre.data || [];
          const porId = {};
          for (const p of lista) if (p?.id) porId[p.id] = p;
          setPrestamosNube(porId);
          row = porId[item.prestamo_id] || null;
        }
        if (!row) row = prestamosNube[item.prestamo_id] || null;
      } else {
        row = await obtenerPrestamoParaDocumento(item.prestamo_id);
      }
      if (!row) {
        Alert.alert('Documento', 'No se encontró el préstamo activo.');
        return;
      }
      setDocModal({
        visible: true,
        documento: documentoDesdePrestamoRow(row, null, { desembolsadoPorAdmin: esAdminCampo }),
        prestamoId: item.prestamo_id,
        telefono: row.telefono || item.telefono,
        numeroRecibo: row.numero_recibo_fisico || '',
        subtitulo: item.nombre_completo,
      });
    } catch {
      Alert.alert('Error', 'No se pudo cargar el documento del crédito.');
    } finally {
      setCargandoDoc(false);
    }
  };

  const ocupado = cargando || sincronizando;

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: scrollPaddingBottom }]}
        refreshControl={<RefreshControl refreshing={ocupado} onRefresh={refrescar} />}
      >
        <VistaDualNav vistaActual="cobrador" />
        <View style={styles.topCard}>
          <BrandMark size="sm" showSlogan />
          <Text style={styles.sub}>Creditos y renovaciones</Text>
        </View>

        <View style={styles.accionesRapidas}>
          {puedeCliente && (
            <TouchableOpacity style={styles.chip} onPress={() => router.push('/(cobrador)/nuevo-cliente')}>
              <FaIcon name="user-plus" size={14} color="#fff" />
              <Text style={styles.chipTxt}>Nuevo cliente</Text>
            </TouchableOpacity>
          )}
          {puedePrestamo && (
            <TouchableOpacity style={styles.chip} onPress={() => router.push('/(cobrador)/nuevo-prestamo')}>
              <FaIcon name="plus-circle" size={14} color="#fff" />
              <Text style={styles.chipTxt}>Nuevo prestamo</Text>
            </TouchableOpacity>
          )}
          {puedeProrroga && (
            <TouchableOpacity style={styles.chipSec} onPress={() => router.push('/(cobrador)/prorrogas')}>
              <FaIcon name="calendar-alt" size={14} color="#dc2626" />
              <Text style={styles.chipSecTxt}>Prorrogas</Text>
            </TouchableOpacity>
          )}
        </View>

        {entregasPend > 0 ? (
          <TouchableOpacity
            style={styles.entregasBanner}
            onPress={() => router.push(RUTAS.cobradorEntregas)}
          >
            <FaIcon name="hand-holding-usd" size={16} color="#fff" />
            <View style={{ flex: 1 }}>
              <Text style={styles.entregasTitulo}>
                {entregasPend} entrega{entregasPend > 1 ? 's' : ''} pendiente{entregasPend > 1 ? 's' : ''}
              </Text>
              <Text style={styles.entregasSub}>Recibo físico y efectivo por llevar al cliente</Text>
            </View>
            <FaIcon name="chevron-right" size={14} color="#fff" />
          </TouchableOpacity>
        ) : null}

        <Text style={styles.seccion}>
          {esAdminCampo ? 'Todos los clientes' : 'Mis clientes'}
          {' '}
          ({clientesFiltrados.length}
          {clientesFiltrados.length !== clientes.length ? ` / ${clientes.length}` : ''})
        </Text>

        {clientes.length > 0 ? (
          <View style={styles.busquedaWrap}>
            <FaIcon name="search" size={14} color={COLORS.textMuted} />
            <TextInput
              style={styles.busquedaInput}
              placeholder="Buscar por nombre o codigo de cliente..."
              placeholderTextColor={COLORS.textLight}
              value={busqueda}
              onChangeText={(t) => setBusqueda(formatearBusquedaClienteInput(t))}
              clearButtonMode="while-editing"
            />
            {busqueda ? (
              <TouchableOpacity onPress={() => setBusqueda('')}>
                <FaIcon name="times-circle" size={16} color={COLORS.textMuted} />
              </TouchableOpacity>
            ) : null}
          </View>
        ) : null}

        {ocupado && clientes.length === 0 ? (
          <ActivityIndicator size="large" color="#0f766e" style={{ marginTop: 40 }} />
        ) : clientes.length === 0 ? (
          <View style={styles.empty}>
            <Text style={styles.emptyTxt}>
              {esAdminCampo ? 'Sin clientes en la nube' : 'Sin clientes asignados'}
            </Text>
            <Text style={styles.emptySub}>Deslice hacia abajo para sincronizar con la nube.</Text>
          </View>
        ) : clientesFiltrados.length === 0 ? (
          <View style={styles.empty}>
            <Text style={styles.emptyTxt}>Ningun cliente coincide con la busqueda</Text>
            <Text style={styles.emptySub}>Pruebe otro nombre o codigo.</Text>
          </View>
        ) : (
          clientesFiltrados.map((item) => {
            const eleg = evaluarElegibilidadCredito(item);
            return (
            <View key={item.cliente_id} style={styles.card}>
              <TouchableOpacity
                onPress={() => irClienteDetalle(item.cliente_id, item.prestamo_id, { from: 'creditos' })}
              >
                <Text style={styles.cliente}>{item.nombre_completo}</Text>
                <Text style={styles.meta}>
                  {[codigoCliente(item), item.cedula].filter(Boolean).join(' · ')}
                </Text>
                {esAdminCampo && item.cobrador_asignado ? (
                  <Text style={styles.cobradorAsignado}>Cobrador: {item.cobrador_asignado}</Text>
                ) : null}
                <View style={[styles.estadoChip, eleg.puedeRenovar ? styles.estadoRenovar : styles.estadoNuevo]}>
                  <Text style={styles.estadoChipTxt}>{eleg.estadoLabel}</Text>
                </View>
                {item.prestamo_id && Number(item.saldo_pendiente) > 0 && (
                  <Text style={styles.saldo}>Saldo pendiente: {fmt(item.saldo_pendiente)}</Text>
                )}
              </TouchableOpacity>

              <View style={styles.accionesGrid}>
                {item.prestamo_id ? (
                  <TouchableOpacity
                    style={styles.btnDocumento}
                    onPress={() => abrirDocumento(item)}
                    disabled={cargandoDoc}
                  >
                    <FaIcon name="file-alt" size={13} color="#1E6DB7" />
                    <Text style={styles.btnDocumentoTxt}>
                      {cargandoDoc ? '…' : 'Reenviar documento'}
                    </Text>
                  </TouchableOpacity>
                ) : null}
                {puedePrestamo && eleg.puedeNuevoCredito && (
                  <TouchableOpacity
                    style={styles.btnCredito}
                    onPress={() => router.push(`/(cobrador)/nuevo-prestamo?clienteId=${item.cliente_id}`)}
                  >
                    <FaIcon name="plus" size={13} color="#0f766e" />
                    <Text style={styles.btnCreditoTxt}>Nuevo credito</Text>
                  </TouchableOpacity>
                )}
                {puedeRenovar && eleg.puedeRenovar && (
                  <TouchableOpacity
                    style={styles.btnRenovar}
                    onPress={() =>
                      router.push(
                        `/(cobrador)/renovar-prestamo?prestamoId=${item.prestamo_id}&clienteId=${item.cliente_id}&saldo=${item.saldo_pendiente}`
                      )
                    }
                  >
                    <FaIcon name="sync-alt" size={13} color="#ea580c" />
                    <Text style={styles.btnRenovarTxt}>Renovar</Text>
                  </TouchableOpacity>
                )}
                {!eleg.puedeNuevoCredito && !eleg.puedeRenovar && (
                  <Text style={styles.hint}>Sin acciones disponibles</Text>
                )}
              </View>
            </View>
            );
          })
        )}
      </ScrollView>

      <ModalDocumentoCredito
        visible={docModal.visible}
        onClose={() =>
          setDocModal({
            visible: false,
            documento: null,
            prestamoId: null,
            telefono: null,
            numeroRecibo: '',
            subtitulo: '',
          })
        }
        titulo="Documento del crédito"
        subtitulo={docModal.subtitulo}
        documento={docModal.documento}
        prestamoId={docModal.prestamoId}
        telefono={docModal.telefono}
        numeroReciboFisico={docModal.numeroRecibo}
        modoNube={esAdminCampo}
        cobradorId={esAdminCampo ? null : usuario?.id}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bgScreen },
  content: { padding: 20 },
  topCard: {
    backgroundColor: COLORS.white,
    borderRadius: 18,
    padding: 16,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    ...SHADOW,
  },
  sub: { fontSize: 13, color: COLORS.textMuted, fontWeight: '600', marginTop: 8, marginBottom: 0 },
  accionesRapidas: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 20 },
  entregasBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#ea580c',
    padding: 14,
    borderRadius: 14,
    marginBottom: 16,
  },
  entregasTitulo: { color: '#fff', fontWeight: '800', fontSize: 14 },
  entregasSub: { color: 'rgba(255,255,255,0.9)', fontSize: 11, marginTop: 2 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#0f766e',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 14,
  },
  chipTxt: { color: COLORS.white, fontWeight: '700', fontSize: 13 },
  chipSec: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#fff',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: '#fecaca',
  },
  chipSecTxt: { color: '#dc2626', fontWeight: '700', fontSize: 13 },
  seccion: { fontSize: 14, fontWeight: '700', color: COLORS.textMuted, marginBottom: 12 },
  busquedaWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.white,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 12,
  },
  busquedaInput: { flex: 1, fontSize: 14, color: COLORS.text, paddingVertical: 2 },
  card: {
    backgroundColor: COLORS.white,
    borderRadius: 18,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    ...SHADOW,
  },
  cliente: { fontSize: 16, fontWeight: '800', color: COLORS.text },
  meta: { fontSize: 12, color: COLORS.textMuted, marginTop: 4 },
  cobradorAsignado: { fontSize: 12, color: COLORS.primary, fontWeight: '600', marginTop: 4 },
  estadoChip: { alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8, marginTop: 8 },
  estadoRenovar: { backgroundColor: '#fff7ed' },
  estadoNuevo: { backgroundColor: '#ecfdf5' },
  estadoChipTxt: { fontSize: 11, fontWeight: '700', color: COLORS.textMuted },
  saldo: { fontSize: 13, color: '#ea580c', marginTop: 6, fontWeight: '700' },
  hint: { fontSize: 12, color: COLORS.textMuted, fontStyle: 'italic', flex: 1, textAlign: 'center', paddingVertical: 8 },
  accionesGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
  btnDocumento: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    width: '100%',
    padding: 11,
    borderRadius: 12,
    backgroundColor: '#eff6ff',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#bfdbfe',
  },
  btnDocumentoTxt: { color: '#1E6DB7', fontWeight: '700', fontSize: 13 },
  btnCredito: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
    minWidth: '45%',
    padding: 11,
    borderRadius: 12,
    backgroundColor: '#ecfdf5',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#6ee7b7',
  },
  btnCreditoTxt: { color: '#0f766e', fontWeight: '700', fontSize: 13 },
  btnRenovar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
    minWidth: '45%',
    padding: 11,
    borderRadius: 12,
    backgroundColor: '#fff7ed',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#fed7aa',
  },
  btnRenovarTxt: { color: '#ea580c', fontWeight: '700', fontSize: 13 },
  empty: { alignItems: 'center', padding: 40, backgroundColor: COLORS.white, borderRadius: 18 },
  emptyTxt: { fontWeight: '700', color: COLORS.text },
  emptySub: { fontSize: 12, color: COLORS.textMuted, marginTop: 8, textAlign: 'center' },
});
