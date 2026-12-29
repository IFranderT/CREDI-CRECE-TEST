import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, Alert, ActivityIndicator, TouchableOpacity, ScrollView } from 'react-native';
import { KeyboardFormScreen } from '../../src/components/KeyboardFormScreen';
import { SafeAreaView } from 'react-native-safe-area-context';
import { goBackOr, RUTAS } from '../../src/utils/navigation';
import { reservarIdClienteLocal } from '../../src/utils/id';
import { clienteVacio, nombreCompleto } from '../../src/utils/cliente';
import { validarCedula, formatearCedulaInput } from '../../src/utils/cedulaNic';
import { useAuthStore } from '../../src/store/useAuthStore';
import { esAdminCampo as checkAdminCampo } from '../../src/utils/rolOperativo';
import { guardarCliente, guardarUsuarioLocal, initDB } from '../../src/database/queries';
import { sincronizarCobrador } from '../../src/services/cobradorEngine';
import {
  adminCreateCliente,
  adminGetCobradores,
  adminCampoAgregarClienteMiRuta,
} from '../../src/services/adminCloud';
import { verificarConexionServidor } from '../../src/services/api';
import { capturarUbicacionRegistro } from '../../src/utils/geolocalizacion';
import { ScreenHeader, PrimaryButton, FormField, FaIcon } from '../../src/components/ui';
import { COLORS } from '../../src/constants/theme';

export default function NuevoClienteScreen() {
  const { usuario, rol } = useAuthStore();
  const esAdminCampo = checkAdminCampo(rol);
  const [form, setForm] = useState(clienteVacio());
  const [gps, setGps] = useState(null);
  const [gpsCargando, setGpsCargando] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [cobradores, setCobradores] = useState([]);
  const [cobradorAsignadoId, setCobradorAsignadoId] = useState(null);
  const [agregarMiRutaCampo, setAgregarMiRutaCampo] = useState(false);
  const [cargandoCobradores, setCargandoCobradores] = useState(false);

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const tipoDoc = form.documento_tipo === 'extranjero' ? 'extranjero' : 'nacional';

  const avisoCedula = useMemo(() => {
    if (tipoDoc !== 'nacional' || !form.cedula?.trim()) return null;
    return validarCedula(form.cedula, { tipo: 'nacional' }).aviso || null;
  }, [form.cedula, tipoDoc]);

  const cobradorSel = cobradores.find((c) => c.id === cobradorAsignadoId);

  const refrescarGps = async (silencioso = false) => {
    setGpsCargando(true);
    try {
      const loc = await capturarUbicacionRegistro();
      if (!loc.success) {
        setGps(null);
        if (!silencioso) Alert.alert('GPS no disponible', loc.error);
        return loc;
      }
      setGps({ latitud: loc.latitude, longitud: loc.longitude, precision: loc.accuracy });
      return loc;
    } finally {
      setGpsCargando(false);
    }
  };

  useEffect(() => {
    refrescarGps(true);
  }, []);

  useEffect(() => {
    if (!esAdminCampo) return;
    setCargandoCobradores(true);
    adminGetCobradores()
      .then((res) => {
        if (res.success) setCobradores(res.data || []);
        else Alert.alert('Cobradores', res.message || 'No se pudo cargar la lista de cobradores.');
      })
      .finally(() => setCargandoCobradores(false));
  }, [esAdminCampo]);

  const guardarAdminNube = async (loc, valCed) => {
    const online = await verificarConexionServidor();
    if (!online.online) {
      Alert.alert(
        'Sin internet',
        'Como administrador, el cliente se crea solo en la nube. Conéctese e intente de nuevo.'
      );
      return;
    }
    if (!cobradorAsignadoId) {
      Alert.alert('Cobrador requerido', 'Seleccione a qué cobrador se asignará este cliente.');
      return;
    }

    const nombre = nombreCompleto(form);
    const res = await adminCreateCliente({
      ...form,
      documento_tipo: tipoDoc,
      cedula: valCed.cedula,
      cobrador_id: cobradorAsignadoId,
      latitud: loc.latitude,
      longitud: loc.longitude,
      latitud_cobro: loc.latitude,
      longitud_cobro: loc.longitude,
    });

    if (!res.success) {
      Alert.alert('Error', res.message || 'No se pudo crear el cliente en la nube.');
      return;
    }

    if (agregarMiRutaCampo && usuario?.id && res.id) {
      const rutaRes = await adminCampoAgregarClienteMiRuta(usuario.id, res.id);
      if (!rutaRes.success) {
        Alert.alert(
          'Cliente creado',
          `${nombre} — ID ${res.id} asignado a ${cobradorSel?.nombre_completo || 'cobrador'}.\nNo se pudo agregar a su ruta campo: ${rutaRes.message || 'error'}`
        );
        goBackOr(RUTAS.cobradorCreditos);
        return;
      }
    }

    goBackOr(RUTAS.cobradorCreditos);
    Alert.alert(
      'Cliente registrado (nube)',
      `${nombre} — ID ${res.id}\nAsignado a: ${cobradorSel?.nombre_completo || cobradorAsignadoId}`
    );
  };

  const guardar = async () => {
    if (!form.primer_nombre || !form.primer_apellido) {
      return Alert.alert('Datos incompletos', 'Primer nombre y primer apellido son obligatorios.');
    }
    const valCed = validarCedula(form.cedula, { tipo: tipoDoc, requerido: false });
    if (!valCed.ok) return Alert.alert('Documento', valCed.error);
    if (guardando) return;

    setGuardando(true);
    try {
      const loc = await capturarUbicacionRegistro();
      if (!loc.success) {
        return Alert.alert(
          'Ubicacion requerida',
          `${loc.error}\n\nActive el GPS y pulse "Actualizar ubicacion" antes de guardar.`
        );
      }

      if (esAdminCampo) {
        await guardarAdminNube(loc, valCed);
        return;
      }

      await initDB();
      if (usuario?.id) {
        await guardarUsuarioLocal(usuario.id, usuario.rol, usuario.nombre, usuario.email);
      }

      const id = await reservarIdClienteLocal();
      const nombre = nombreCompleto(form);

      await guardarCliente({
        id,
        ...form,
        documento_tipo: tipoDoc,
        cedula: valCed.cedula,
        cobrador_id: usuario?.id,
        _sesion: usuario,
        latitud: loc.latitude,
        longitud: loc.longitude,
      });

      goBackOr(RUTAS.cobradorCreditos);

      const sync = await sincronizarCobrador(usuario?.id, { redescargarRuta: false });
      if (sync.success) {
        Alert.alert('Cliente registrado', `${nombre} — ID ${id} — sincronizado con nube.`);
      } else if (sync.offline) {
        Alert.alert('Guardado localmente', `${nombre} — ID ${id}. Se sincronizara al reconectar.`);
      } else {
        Alert.alert('Guardado localmente', sync.error || 'Sync pendiente. Intente desde la pestana Ruta.');
      }
    } catch (e) {
      Alert.alert('Error', e.message || 'No se pudo guardar el cliente');
    } finally {
      setGuardando(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardFormScreen contentContainerStyle={styles.content}>
        <ScreenHeader
          titulo="Nuevo cliente"
          subtitulo={
            esAdminCampo
              ? 'Solo nube · asigne cobrador al crear'
              : 'Se asigna a su cartera automaticamente'
          }
          backTo={RUTAS.cobradorCreditos}
        />

        <View style={[styles.gpsCard, !gps && styles.gpsCardWarn]}>
          <FaIcon name="map-marker-alt" color={gps ? COLORS.danger : '#b45309'} />
          <View style={{ flex: 1 }}>
            <Text style={styles.gpsTxt}>
              {gpsCargando
                ? 'Obteniendo ubicacion GPS...'
                : gps
                  ? `${gps.latitud}, ${gps.longitud}${gps.precision ? ` (±${gps.precision} m)` : ''}`
                  : 'Sin ubicacion — active el GPS'}
            </Text>
            {!gps && !gpsCargando ? (
              <Text style={styles.gpsWarn}>No se guardara el cliente sin coordenadas reales.</Text>
            ) : null}
          </View>
          <TouchableOpacity onPress={() => refrescarGps(false)} disabled={gpsCargando}>
            <Text style={styles.gpsBtn}>{gpsCargando ? '...' : 'Actualizar'}</Text>
          </TouchableOpacity>
        </View>

        {esAdminCampo ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Cobrador asignado *</Text>
            <Text style={styles.hintDoc}>
              El cliente quedará en la cartera y ruta de este cobrador.
            </Text>
            {cargandoCobradores ? (
              <ActivityIndicator color={COLORS.primary} style={{ marginVertical: 8 }} />
            ) : (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.cobScroll}>
                {cobradores.map((c) => {
                  const on = cobradorAsignadoId === c.id;
                  return (
                    <TouchableOpacity
                      key={c.id}
                      style={[styles.cobChip, on && styles.cobChipOn]}
                      onPress={() => setCobradorAsignadoId(c.id)}
                    >
                      <Text style={[styles.cobChipTxt, on && styles.cobChipTxtOn]} numberOfLines={1}>
                        {c.nombre_completo}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            )}
            {cobradorSel ? (
              <Text style={styles.cobSel}>Asignado a: {cobradorSel.nombre_completo}</Text>
            ) : (
              <Text style={styles.gpsWarn}>Seleccione un cobrador antes de registrar.</Text>
            )}
            <TouchableOpacity
              style={styles.miRutaRow}
              onPress={() => setAgregarMiRutaCampo((v) => !v)}
              activeOpacity={0.7}
            >
              <View style={[styles.checkBox, agregarMiRutaCampo && styles.checkBoxOn]}>
                {agregarMiRutaCampo ? <Text style={styles.checkMark}>✓</Text> : null}
              </View>
              <Text style={styles.miRutaTxt}>También agregar a mi ruta campo (hoy)</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Identidad</Text>
          <Text style={styles.labelDoc}>Documento / nacionalidad</Text>
          <View style={styles.tipoRow}>
            <TouchableOpacity
              style={[styles.tipoChip, tipoDoc === 'nacional' && styles.tipoChipOn]}
              onPress={() => set('documento_tipo', 'nacional')}
            >
              <Text style={[styles.tipoChipTxt, tipoDoc === 'nacional' && styles.tipoChipTxtOn]}>
                Nacional
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.tipoChip, tipoDoc === 'extranjero' && styles.tipoChipOn]}
              onPress={() => set('documento_tipo', 'extranjero')}
            >
              <Text style={[styles.tipoChipTxt, tipoDoc === 'extranjero' && styles.tipoChipTxtOn]}>
                Extranjero
              </Text>
            </TouchableOpacity>
          </View>
          <FormField label="Primer nombre" icon="user" value={form.primer_nombre} onChangeText={(v) => set('primer_nombre', v)} />
          <FormField label="Segundo nombre" icon="user" value={form.segundo_nombre} onChangeText={(v) => set('segundo_nombre', v)} />
          <FormField label="Primer apellido" icon="user-tag" value={form.primer_apellido} onChangeText={(v) => set('primer_apellido', v)} />
          <FormField label="Segundo apellido" icon="user-tag" value={form.segundo_apellido} onChangeText={(v) => set('segundo_apellido', v)} />
          <FormField
            label={tipoDoc === 'extranjero' ? 'Documento (opcional)' : 'Cédula (opcional)'}
            icon="id-card"
            value={form.cedula}
            onChangeText={(v) => set('cedula', formatearCedulaInput(v, tipoDoc))}
            placeholder={
              tipoDoc === 'extranjero'
                ? 'Pasaporte u otro ID'
                : 'Ej. 0012345678910A o …A/2'
            }
            maxLength={40}
            autoCapitalize="characters"
          />
          {avisoCedula ? <Text style={styles.avisoCed}>{avisoCedula}</Text> : null}
          <Text style={styles.hintDoc}>
            Puede dejarlo vacío. Para un 2º crédito del mismo titular use el mismo nombre con “ /2” y
            cédula con “/2” al final.
          </Text>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Contacto y trabajo</Text>
          <FormField label="Telefono" icon="phone" keyboardType="phone-pad" value={form.telefono} onChangeText={(v) => set('telefono', v)} />
          <FormField label="Direccion" icon="home" value={form.direccion} onChangeText={(v) => set('direccion', v)} />
          <FormField label="Actividad economica o laboral" icon="briefcase" value={form.actividad_economica} onChangeText={(v) => set('actividad_economica', v)} />
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Clasificación del cliente</Text>
          <Text style={styles.hintDoc}>Seleccione A, B o C. Si no cambia la opción, se guardará como Cliente C.</Text>
          <View style={styles.tipoRow}>
            {['A', 'B', 'C'].map((clasificacion) => {
              const selected = form.clasificacion_credito === clasificacion;
              return (
                <TouchableOpacity
                  key={clasificacion}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  style={[styles.tipoChip, selected && styles.tipoChipOn]}
                  onPress={() => set('clasificacion_credito', clasificacion)}
                >
                  <Text style={[styles.tipoChipTxt, selected && styles.tipoChipTxtOn]}>
                    Cliente {clasificacion}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        <PrimaryButton
          title={
            guardando
              ? 'Guardando...'
              : esAdminCampo
                ? 'Registrar en nube'
                : 'Registrar cliente'
          }
          icon="user-plus"
          onPress={guardar}
          disabled={guardando || gpsCargando || (esAdminCampo && !cobradorAsignadoId)}
        />
        {guardando && <ActivityIndicator style={{ marginTop: 16 }} color={COLORS.primary} />}
      </KeyboardFormScreen>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bgScreen },
  content: { padding: 20, paddingBottom: 40 },
  gpsCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: COLORS.white,
    padding: 12,
    borderRadius: 14,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  gpsCardWarn: { borderColor: '#fcd34d', backgroundColor: '#fffbeb' },
  gpsTxt: { fontSize: 13, fontWeight: '600', color: COLORS.text },
  gpsWarn: { fontSize: 11, color: '#b45309', marginTop: 4 },
  gpsBtn: { fontSize: 12, fontWeight: '800', color: COLORS.primary },
  section: {
    backgroundColor: COLORS.white,
    borderRadius: 16,
    padding: 16,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  sectionTitle: { fontSize: 16, fontWeight: '800', color: COLORS.text, marginBottom: 12 },
  labelDoc: { fontSize: 12, fontWeight: '700', color: COLORS.textMuted, marginBottom: 8 },
  tipoRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  tipoChip: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    backgroundColor: '#f8fafc',
  },
  tipoChipOn: { borderColor: COLORS.primary, backgroundColor: '#ecfeff' },
  tipoChipTxt: { fontSize: 14, fontWeight: '700', color: COLORS.textMuted },
  tipoChipTxtOn: { color: COLORS.primary },
  avisoCed: { fontSize: 12, color: '#b45309', marginTop: -4, marginBottom: 8, lineHeight: 16 },
  hintDoc: { fontSize: 11, color: COLORS.textMuted, marginTop: 2, lineHeight: 15, marginBottom: 8 },
  cobScroll: { marginBottom: 8 },
  cobChip: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: '#f8fafc',
    marginRight: 8,
    maxWidth: 180,
  },
  cobChipOn: { borderColor: COLORS.primary, backgroundColor: '#ecfeff' },
  cobChipTxt: { fontSize: 13, fontWeight: '700', color: COLORS.textMuted },
  cobChipTxtOn: { color: COLORS.primary },
  cobSel: { fontSize: 12, fontWeight: '700', color: '#0f766e', marginBottom: 8 },
  miRutaRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 4 },
  checkBox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#f8fafc',
  },
  checkBoxOn: { borderColor: COLORS.primary, backgroundColor: '#ecfeff' },
  checkMark: { color: COLORS.primary, fontWeight: '900', fontSize: 13 },
  miRutaTxt: { flex: 1, fontSize: 13, fontWeight: '600', color: COLORS.text },
});
