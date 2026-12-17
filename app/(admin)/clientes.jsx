import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Alert, TouchableOpacity, Modal, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { RUTAS } from '../../src/utils/navigation';
import { useAuthStore } from '../../src/store/useAuthStore';
import {
  adminGetClientes,
  adminGetCobradores,
  adminAsignarClienteCobrador,
  adminUpdateCliente,
  adminCampoGetMiRuta,
  adminCampoAgregarClienteMiRuta,
  adminCampoQuitarClienteMiRuta,
} from '../../src/services/adminCloud';
import { nombreCompleto, formatearBusquedaClienteInput, coincideBusquedaCliente } from '../../src/utils/cliente';
import { validarCedula, formatearCedulaInput } from '../../src/utils/cedulaNic';
import { capturarUbicacionRegistro } from '../../src/utils/geolocalizacion';
import { ScreenHeader, FaIcon, FormField, PrimaryButton } from '../../src/components/ui';
import LoadingBlock from '../../src/components/LoadingBlock';
import { COLORS } from '../../src/constants/theme';

const clienteToForm = (c) => ({
  primer_nombre: c.primer_nombre || '',
  segundo_nombre: c.segundo_nombre || '',
  primer_apellido: c.primer_apellido || '',
  segundo_apellido: c.segundo_apellido || '',
  cedula: c.cedula?.startsWith?.('SINDOC-') ? '' : c.cedula || '',
  documento_tipo: c.documento_tipo === 'extranjero' ? 'extranjero' : 'nacional',
  telefono: c.telefono || '',
  direccion: c.direccion || '',
  actividad_economica: c.actividad_economica || '',
  latitud: c.latitud != null ? String(c.latitud) : '',
  longitud: c.longitud != null ? String(c.longitud) : '',
  latitud_cobro: c.latitud_cobro != null ? String(c.latitud_cobro) : '',
  longitud_cobro: c.longitud_cobro != null ? String(c.longitud_cobro) : '',
  cobrador_id: c.cobrador_id || null,
});

export default function ClientesScreen() {
  const { usuario } = useAuthStore();
  const [clientes, setClientes] = useState([]);
  const [cobradores, setCobradores] = useState([]);
  const [miRutaIds, setMiRutaIds] = useState(new Set());
  const [filtroCobrador, setFiltroCobrador] = useState(null);
  const [asignando, setAsignando] = useState(null);
  const [asignandoRuta, setAsignandoRuta] = useState(null);
  const [editando, setEditando] = useState(null);
  const [form, setForm] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const [capturandoGps, setCapturandoGps] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [busqueda, setBusqueda] = useState('');

  const clientesVisibles = useMemo(() => {
    if (!busqueda.trim()) return clientes;
    return clientes.filter((c) =>
      coincideBusquedaCliente(
        {
          ...c,
          nombre_completo: nombreCompleto(c),
          cliente_id: c.id,
          codigo_cliente: c.id,
        },
        busqueda
      )
    );
  }, [clientes, busqueda]);

  const cargar = async () => {
    setCargando(true);
    try {
    const [cRes, cobRes, rutaRes] = await Promise.all([
      adminGetClientes(filtroCobrador),
      adminGetCobradores(),
      usuario?.id ? adminCampoGetMiRuta(usuario.id) : Promise.resolve({ success: true, data: { cliente_ids: [] } }),
    ]);
    if (cRes.success) setClientes(cRes.data);
    else Alert.alert('Error', cRes.message);
    if (cobRes.success) setCobradores(cobRes.data);
    if (rutaRes.success) setMiRutaIds(new Set(rutaRes.data?.cliente_ids || []));
    } finally {
      setCargando(false);
    }
  };

  useEffect(() => { cargar(); }, [filtroCobrador]);

  const asignar = async (clienteId, cobradorId) => {
    setAsignando(clienteId);
    const res = await adminAsignarClienteCobrador(clienteId, cobradorId);
    setAsignando(null);
    if (res.success) {
      Alert.alert('Asignado', res.mensaje || 'Cliente vinculado a la ruta del cobrador.');
      cargar();
    } else Alert.alert('Error', res.message);
  };

  const toggleMiRutaCampo = async (clienteId) => {
    if (!usuario?.id) return;
    setAsignandoRuta(clienteId);
    const enRuta = miRutaIds.has(clienteId);
    const res = enRuta
      ? await adminCampoQuitarClienteMiRuta(usuario.id, clienteId)
      : await adminCampoAgregarClienteMiRuta(usuario.id, clienteId);
    setAsignandoRuta(null);
    if (res.success) {
      setMiRutaIds(new Set(res.cliente_ids || []));
    } else {
      Alert.alert('Error', res.message || 'No se pudo actualizar su ruta campo');
    }
  };

  const abrirEditar = (c) => {
    setEditando(c);
    setForm(clienteToForm(c));
  };

  const patchForm = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  const capturarGpsCliente = async (tipo = 'cobro') => {
    setCapturandoGps(tipo);
    try {
      const loc = await capturarUbicacionRegistro();
      if (!loc.success) return Alert.alert('GPS no disponible', loc.error);
      const lat = String(loc.latitude);
      const lng = String(loc.longitude);
      if (tipo === 'domicilio') {
        setForm((f) => ({ ...f, latitud: lat, longitud: lng }));
      } else {
        setForm((f) => ({ ...f, latitud_cobro: lat, longitud_cobro: lng }));
      }
      Alert.alert(
        tipo === 'domicilio' ? 'GPS domicilio' : 'GPS punto de cobro',
        `${lat}, ${lng}${loc.accuracy ? ` (±${loc.accuracy} m)` : ''}`
      );
    } catch (e) {
      Alert.alert('Error', e.message || 'No se pudo capturar la ubicación');
    } finally {
      setCapturandoGps(null);
    }
  };

  const copiarDomicilioAPuntoCobro = () => {
    if (!form?.latitud || !form?.longitud) {
      return Alert.alert('Sin domicilio', 'Primero registre el GPS del domicilio.');
    }
    setForm((f) => ({
      ...f,
      latitud_cobro: f.latitud,
      longitud_cobro: f.longitud,
    }));
    Alert.alert('Copiado', 'Se copió el GPS del domicilio al punto de cobro.');
  };

  const guardarEdicion = async () => {
    if (!editando || !form) return;
    if (!form.primer_nombre?.trim() || !form.primer_apellido?.trim()) {
      return Alert.alert('Datos incompletos', 'Primer nombre y primer apellido son obligatorios.');
    }
    const tipoDoc = form.documento_tipo === 'extranjero' ? 'extranjero' : 'nacional';
    const valCed = validarCedula(form.cedula, { tipo: tipoDoc, requerido: false });
    if (!valCed.ok) return Alert.alert('Documento', valCed.error);
    setGuardando(true);
    const payload = {
      ...form,
      documento_tipo: tipoDoc,
      cedula: valCed.cedula,
      latitud: form.latitud ? Number(form.latitud) : null,
      longitud: form.longitud ? Number(form.longitud) : null,
      latitud_cobro: form.latitud_cobro ? Number(form.latitud_cobro) : null,
      longitud_cobro: form.longitud_cobro ? Number(form.longitud_cobro) : null,
    };
    const res = await adminUpdateCliente(editando.id, payload);
    setGuardando(false);
    if (res.success) {
      Alert.alert('Guardado', 'Datos del cliente actualizados en la nube.');
      setEditando(null);
      setForm(null);
      cargar();
    } else Alert.alert('Error', res.message || 'No se pudo actualizar');
  };

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.content}>
        <ScreenHeader
          titulo="Clientes"
          subtitulo="Asignar cobrador y su ruta campo (modo campo)"
          backTo={RUTAS.adminHome}
        />

        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filters}>
          <TouchableOpacity
            style={[styles.chip, !filtroCobrador && styles.chipActive]}
            onPress={() => setFiltroCobrador(null)}
          >
            <Text style={[styles.chipTxt, !filtroCobrador && styles.chipTxtActive]}>Todos</Text>
          </TouchableOpacity>
          {cobradores.map((c) => (
            <TouchableOpacity
              key={c.id}
              style={[styles.chip, filtroCobrador === c.id && styles.chipActive]}
              onPress={() => setFiltroCobrador(c.id)}
            >
              <Text style={[styles.chipTxt, filtroCobrador === c.id && styles.chipTxtActive]}>{c.nombre_completo}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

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

        {cargando && clientes.length === 0 ? (
          <LoadingBlock mensaje="Cargando clientes..." />
        ) : null}

        {!cargando && clientes.length > 0 && clientesVisibles.length === 0 ? (
          <Text style={styles.sinResultados}>Ningun cliente coincide con la busqueda.</Text>
        ) : null}

        {clientesVisibles.map((c) => (
          <View key={c.id} style={styles.card}>
            <View style={styles.cardHead}>
              <View style={styles.idBadge}><Text style={styles.idTxt}>{c.id}</Text></View>
              <Text style={styles.nombre}>{nombreCompleto(c)}</Text>
              <TouchableOpacity style={styles.editBtn} onPress={() => abrirEditar(c)}>
                <FaIcon name="pen" size={14} color={COLORS.primary} />
              </TouchableOpacity>
            </View>
            <Text style={styles.meta}>{c.cedula} · {c.telefono || 'Sin tel.'}</Text>
            {c.direccion ? <Text style={styles.meta}>{c.direccion}</Text> : null}
            {c.actividad_economica ? <Text style={styles.meta}>{c.actividad_economica}</Text> : null}
            <View style={styles.cobradorRow}>
              <FaIcon name="user-tie" size={12} color={COLORS.primary} />
              <Text style={styles.cobrador}>{c.cobrador_nombre || 'Sin cobrador'}</Text>
            </View>
            <Text style={styles.asignLabel}>Asignar cobrador:</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              {cobradores.map((cob) => (
                <TouchableOpacity
                  key={cob.id}
                  style={[styles.chipSm, c.cobrador_id === cob.id && styles.chipActive]}
                  onPress={() => asignar(c.id, cob.id)}
                  disabled={asignando === c.id}
                >
                  <Text style={styles.chipTxtSm} numberOfLines={2}>
                    {cob.nombre_completo || cob.id}
                  </Text>
                </TouchableOpacity>
              ))}
              <TouchableOpacity style={styles.chipSm} onPress={() => asignar(c.id, null)}>
                <Text style={styles.chipTxtSm}>Quitar</Text>
              </TouchableOpacity>
            </ScrollView>
            <TouchableOpacity
              style={[styles.miRutaBtn, miRutaIds.has(c.id) && styles.miRutaBtnActivo]}
              onPress={() => toggleMiRutaCampo(c.id)}
              disabled={asignandoRuta === c.id}
            >
              <FaIcon
                name={miRutaIds.has(c.id) ? 'check-circle' : 'route'}
                size={14}
                color={miRutaIds.has(c.id) ? '#fff' : COLORS.primary}
              />
              <Text style={[styles.miRutaBtnTxt, miRutaIds.has(c.id) && styles.miRutaBtnTxtActivo]}>
                {miRutaIds.has(c.id) ? 'En mi ruta campo' : 'Agregar a mi ruta campo'}
              </Text>
            </TouchableOpacity>
          </View>
        ))}
      </ScrollView>

      <Modal visible={!!editando} animationType="slide" transparent onRequestClose={() => setEditando(null)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalBox}>
            <ScrollView keyboardShouldPersistTaps="handled">
              <Text style={styles.modalTitle}>Editar cliente {editando?.id}</Text>
              <FormField label="Primer nombre *" icon="user" value={form?.primer_nombre || ''} onChangeText={(v) => patchForm('primer_nombre', v)} />
              <FormField label="Segundo nombre" icon="user" value={form?.segundo_nombre || ''} onChangeText={(v) => patchForm('segundo_nombre', v)} />
              <FormField label="Primer apellido *" icon="user" value={form?.primer_apellido || ''} onChangeText={(v) => patchForm('primer_apellido', v)} />
              <FormField label="Segundo apellido" icon="user" value={form?.segundo_apellido || ''} onChangeText={(v) => patchForm('segundo_apellido', v)} />
              <Text style={styles.gpsLabel}>Documento / nacionalidad</Text>
              <View style={styles.tipoRow}>
                <TouchableOpacity
                  style={[styles.tipoChip, form?.documento_tipo !== 'extranjero' && styles.tipoChipOn]}
                  onPress={() => patchForm('documento_tipo', 'nacional')}
                >
                  <Text style={styles.tipoChipTxt}>Nacional</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.tipoChip, form?.documento_tipo === 'extranjero' && styles.tipoChipOn]}
                  onPress={() => patchForm('documento_tipo', 'extranjero')}
                >
                  <Text style={styles.tipoChipTxt}>Extranjero</Text>
                </TouchableOpacity>
              </View>
              <FormField
                label={form?.documento_tipo === 'extranjero' ? 'Documento (opcional)' : 'Cédula (opcional)'}
                icon="id-card"
                value={form?.cedula || ''}
                onChangeText={(v) =>
                  patchForm(
                    'cedula',
                    formatearCedulaInput(v, form?.documento_tipo === 'extranjero' ? 'extranjero' : 'nacional')
                  )
                }
                placeholder={
                  form?.documento_tipo === 'extranjero' ? 'Pasaporte u otro ID' : 'Ej. 0012345678910A o …A/2'
                }
                maxLength={40}
                autoCapitalize="characters"
              />
              {form?.documento_tipo !== 'extranjero' && form?.cedula
                ? (() => {
                    const a = validarCedula(form.cedula, { tipo: 'nacional' }).aviso;
                    return a ? <Text style={styles.avisoCed}>{a}</Text> : null;
                  })()
                : null}
              <FormField label="Telefono" icon="phone" keyboardType="phone-pad" value={form?.telefono || ''} onChangeText={(v) => patchForm('telefono', v)} />
              <FormField label="Direccion" icon="home" value={form?.direccion || ''} onChangeText={(v) => patchForm('direccion', v)} />
              <FormField label="Actividad economica" icon="briefcase" value={form?.actividad_economica || ''} onChangeText={(v) => patchForm('actividad_economica', v)} />
              <Text style={styles.gpsLabel}>GPS domicilio (casa registrada)</Text>
              <Text style={styles.gpsHint}>Dirección habitual del cliente. Puede ser distinta al punto de cobro.</Text>
              <TouchableOpacity
                style={[styles.gpsBtn, capturandoGps === 'domicilio' && styles.gpsBtnDisabled]}
                onPress={() => capturarGpsCliente('domicilio')}
                disabled={!!capturandoGps}
              >
                <FaIcon name="home" size={14} color={COLORS.primary} />
                <Text style={styles.gpsBtnTxt}>
                  {capturandoGps === 'domicilio' ? 'Capturando…' : 'Capturar GPS domicilio'}
                </Text>
              </TouchableOpacity>
              <FormField label="Latitud domicilio" icon="map-marker-alt" keyboardType="decimal-pad" value={form?.latitud || ''} onChangeText={(v) => patchForm('latitud', v)} />
              <FormField label="Longitud domicilio" icon="map-marker-alt" keyboardType="decimal-pad" value={form?.longitud || ''} onChangeText={(v) => patchForm('longitud', v)} />
              <Text style={[styles.gpsLabel, { marginTop: 16 }]}>GPS punto de cobro (referencia ruta)</Text>
              <Text style={styles.gpsHint}>
                Donde suele cobrarse. El GPS del cobrador al cobrar puede diferir si encuentra al cliente en otro lugar.
              </Text>
              <TouchableOpacity
                style={[styles.gpsBtn, capturandoGps === 'cobro' && styles.gpsBtnDisabled]}
                onPress={() => capturarGpsCliente('cobro')}
                disabled={!!capturandoGps}
              >
                <FaIcon name="map-pin" size={14} color={COLORS.primary} />
                <Text style={styles.gpsBtnTxt}>
                  {capturandoGps === 'cobro' ? 'Capturando…' : 'Capturar GPS punto de cobro'}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.gpsBtnSec} onPress={copiarDomicilioAPuntoCobro}>
                <Text style={styles.gpsBtnSecTxt}>Copiar domicilio → punto de cobro</Text>
              </TouchableOpacity>
              <FormField label="Latitud punto de cobro" icon="map-pin" keyboardType="decimal-pad" value={form?.latitud_cobro || ''} onChangeText={(v) => patchForm('latitud_cobro', v)} />
              <FormField label="Longitud punto de cobro" icon="map-pin" keyboardType="decimal-pad" value={form?.longitud_cobro || ''} onChangeText={(v) => patchForm('longitud_cobro', v)} />
              <Text style={styles.asignLabel}>Cobrador asignado:</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
                {cobradores.map((cob) => (
                  <TouchableOpacity
                    key={cob.id}
                    style={[styles.chipSm, form?.cobrador_id === cob.id && styles.chipActive]}
                    onPress={() => patchForm('cobrador_id', cob.id)}
                  >
                    <Text style={styles.chipTxtSm} numberOfLines={2}>
                    {cob.nombre_completo || cob.id}
                  </Text>
                  </TouchableOpacity>
                ))}
                <TouchableOpacity style={styles.chipSm} onPress={() => patchForm('cobrador_id', null)}>
                  <Text style={styles.chipTxtSm}>Ninguno</Text>
                </TouchableOpacity>
              </ScrollView>
              <PrimaryButton title="Guardar cambios" icon="save" onPress={guardarEdicion} disabled={guardando} />
              <TouchableOpacity style={styles.cancelBtn} onPress={() => { setEditando(null); setForm(null); }}>
                <Text style={styles.cancelTxt}>Cancelar</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bgScreen },
  content: { padding: 20, paddingBottom: 40 },
  filters: { marginBottom: 16, maxHeight: 44 },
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
    marginBottom: 16,
  },
  busquedaInput: { flex: 1, fontSize: 14, color: COLORS.text, paddingVertical: 2 },
  sinResultados: { fontSize: 13, color: COLORS.textMuted, textAlign: 'center', marginBottom: 12 },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, backgroundColor: COLORS.white, marginRight: 8, borderWidth: 1, borderColor: COLORS.border },
  chipActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  chipTxt: { fontWeight: '600', color: COLORS.textMuted, fontSize: 13 },
  chipTxtActive: { color: COLORS.white },
  card: { backgroundColor: COLORS.white, padding: 16, borderRadius: 16, marginBottom: 12, borderWidth: 1, borderColor: COLORS.border },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 6 },
  idBadge: { backgroundColor: '#eff6ff', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 },
  idTxt: { fontWeight: '800', color: COLORS.primary, fontSize: 12 },
  nombre: { fontWeight: '800', fontSize: 16, flex: 1 },
  editBtn: { padding: 8, borderRadius: 10, backgroundColor: '#eff6ff' },
  meta: { fontSize: 12, color: COLORS.textMuted, marginTop: 2 },
  cobradorRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8 },
  cobrador: { fontSize: 12, color: COLORS.primary, fontWeight: '600' },
  asignLabel: { fontSize: 11, color: COLORS.textMuted, marginTop: 12, marginBottom: 6 },
  gpsLabel: { fontSize: 12, fontWeight: '700', color: COLORS.text, marginTop: 8, marginBottom: 4 },
  gpsHint: { fontSize: 11, color: COLORS.textMuted, marginBottom: 8, lineHeight: 16 },
  gpsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: '#eff6ff',
    borderWidth: 1,
    borderColor: '#bfdbfe',
    marginBottom: 12,
  },
  gpsBtnDisabled: { opacity: 0.6 },
  gpsBtnTxt: { fontSize: 13, fontWeight: '700', color: COLORS.primary },
  gpsBtnSec: {
    alignSelf: 'flex-start',
    marginBottom: 12,
    paddingVertical: 4,
  },
  gpsBtnSecTxt: { fontSize: 12, fontWeight: '600', color: COLORS.textMuted, textDecorationLine: 'underline' },
  chipSm: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 12,
    backgroundColor: COLORS.bgScreen,
    marginRight: 6,
    maxWidth: 140,
  },
  chipTxtSm: { fontSize: 11, fontWeight: '600', flexShrink: 1 },
  miRutaBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: '#eff6ff',
    borderWidth: 1,
    borderColor: '#bfdbfe',
  },
  miRutaBtnActivo: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  miRutaBtnTxt: { fontSize: 12, fontWeight: '700', color: COLORS.primary },
  miRutaBtnTxtActivo: { color: COLORS.white },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  modalBox: { backgroundColor: COLORS.white, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, maxHeight: '92%' },
  modalTitle: { fontWeight: '800', fontSize: 18, color: COLORS.primary, marginBottom: 16 },
  cancelBtn: { alignItems: 'center', padding: 14, marginTop: 8 },
  cancelTxt: { color: COLORS.textMuted, fontWeight: '600' },
  tipoRow: { flexDirection: 'row', gap: 8, marginBottom: 10 },
  tipoChip: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    backgroundColor: '#f8fafc',
  },
  tipoChipOn: { borderColor: COLORS.primary, backgroundColor: '#eff6ff' },
  tipoChipTxt: { fontSize: 13, fontWeight: '700', color: COLORS.text },
  avisoCed: { fontSize: 12, color: '#b45309', marginBottom: 8, lineHeight: 16 },
});
