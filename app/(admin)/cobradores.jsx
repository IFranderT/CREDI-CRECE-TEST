import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, Alert, TouchableOpacity, Switch } from 'react-native';
import { KeyboardFormModal, KeyboardFormScreen } from '../../src/components/KeyboardFormScreen';
import { SafeAreaView } from 'react-native-safe-area-context';
import { RUTAS } from '../../src/utils/navigation';
import {
  adminGetCobradores,
  adminCreateCobrador,
  adminUpdateCobrador,
  adminGetContadores,
  adminCreateContador,
  adminUpdateContador,
  adminGetSupervisores,
  adminCreateSupervisor,
  adminUpdateSupervisor,
  adminResetPassword,
} from '../../src/services/adminCloud';
import { enviarCredencialesWhatsApp } from '../../src/services/whatsapp';
import { ScreenHeader, PrimaryButton, FormField, FaIcon } from '../../src/components/ui';
import { COLORS } from '../../src/constants/theme';

const UPDATE_FN = {
  COBRADOR: adminUpdateCobrador,
  CONTADOR: adminUpdateContador,
  SUPERVISOR: adminUpdateSupervisor,
};

export default function CobradoresScreen() {
  const [cobradores, setCobradores] = useState([]);
  const [contadores, setContadores] = useState([]);
  const [supervisores, setSupervisores] = useState([]);
  const [nombre, setNombre] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [nombreCont, setNombreCont] = useState('');
  const [emailCont, setEmailCont] = useState('');
  const [passwordCont, setPasswordCont] = useState('');
  const [nombreSup, setNombreSup] = useState('');
  const [emailSup, setEmailSup] = useState('');
  const [passwordSup, setPasswordSup] = useState('');
  const [guardandoCob, setGuardandoCob] = useState(false);
  const [guardandoCont, setGuardandoCont] = useState(false);
  const [guardandoSup, setGuardandoSup] = useState(false);
  const [editUser, setEditUser] = useState(null);
  const [editForm, setEditForm] = useState(null);
  const [guardandoEdit, setGuardandoEdit] = useState(false);

  const cargar = async () => {
    const [resC, resT, resS] = await Promise.all([
      adminGetCobradores({ todos: true }),
      adminGetContadores({ todos: true }),
      adminGetSupervisores({ todos: true }),
    ]);
    if (resC.success) setCobradores(resC.data);
    else if (resC.message) Alert.alert('Error', resC.message);
    if (resT.success) setContadores(resT.data);
    if (resS.success) setSupervisores(resS.data);
  };

  useEffect(() => { cargar(); }, []);

  const crearCobrador = async () => {
    const nombreTrim = nombre.trim();
    const emailTrim = email.trim().toLowerCase();
    const passTrim = password.trim();
    if (!nombreTrim || !emailTrim || !passTrim) return Alert.alert('Complete todos los campos');
    if (passTrim.length < 4) return Alert.alert('Contrasena corta', 'Minimo 4 caracteres.');
    setGuardandoCob(true);
    const res = await adminCreateCobrador({ nombre_completo: nombreTrim, email: emailTrim, password: passTrim });
    setGuardandoCob(false);
    if (res.success) {
      Alert.alert(res.actualizado ? 'Cobrador actualizado' : 'Cobrador creado', `${emailTrim} — rol COBRADOR.`);
      setNombre(''); setEmail(''); setPassword('');
      cargar();
    } else Alert.alert('Error', res.message || 'No se pudo crear el cobrador');
  };

  const crearContador = async () => {
    const nombreTrim = nombreCont.trim();
    const emailTrim = emailCont.trim().toLowerCase();
    const passTrim = passwordCont.trim();
    if (!nombreTrim || !emailTrim || !passTrim) return Alert.alert('Complete todos los campos');
    setGuardandoCont(true);
    const res = await adminCreateContador({ nombre_completo: nombreTrim, email: emailTrim, password: passTrim });
    setGuardandoCont(false);
    if (res.success) {
      Alert.alert(res.actualizado ? 'Contador actualizado' : 'Contador creado', `${emailTrim} — rol CONTADOR.`);
      setNombreCont(''); setEmailCont(''); setPasswordCont('');
      cargar();
    } else Alert.alert('Error', res.message);
  };

  const crearSupervisor = async () => {
    const nombreTrim = nombreSup.trim();
    const emailTrim = emailSup.trim().toLowerCase();
    const passTrim = passwordSup.trim();
    if (!nombreTrim || !emailTrim || !passTrim) return Alert.alert('Complete todos los campos');
    if (passTrim.length < 4) return Alert.alert('Contrasena corta', 'Minimo 4 caracteres.');
    setGuardandoSup(true);
    const res = await adminCreateSupervisor({ nombre_completo: nombreTrim, email: emailTrim, password: passTrim });
    setGuardandoSup(false);
    if (res.success) {
      Alert.alert(res.actualizado ? 'Supervisora actualizada' : 'Supervisora creada', `${emailTrim} — rol SUPERVISOR.`);
      setNombreSup(''); setEmailSup(''); setPasswordSup('');
      cargar();
    } else Alert.alert('Error', res.message || 'No se pudo crear la supervisora');
  };

  const abrirEditar = (u, rol) => {
    setEditUser({ ...u, rol });
    setEditForm({
      nombre_completo: u.nombre_completo || '',
      email: u.email || '',
      password: '',
      activo: u.activo !== 0,
    });
  };

  const guardarEdicion = async () => {
    if (!editUser || !editForm) return;
    const payload = {
      nombre_completo: editForm.nombre_completo.trim(),
      email: editForm.email.trim().toLowerCase(),
      activo: editForm.activo,
    };
    if (editForm.password.trim()) payload.password = editForm.password.trim();
    if (!payload.nombre_completo || !payload.email) {
      return Alert.alert('Nombre y email son obligatorios.');
    }
    setGuardandoEdit(true);
    const fn = UPDATE_FN[editUser.rol] || adminUpdateCobrador;
    const res = await fn(editUser.id, payload);
    setGuardandoEdit(false);
    if (res.success) {
      Alert.alert('Guardado', 'Usuario actualizado.');
      setEditUser(null);
      setEditForm(null);
      cargar();
    } else Alert.alert('Error', res.message);
  };

  const toggleActivo = async (u, rol) => {
    const activoAhora = Number(u.activo) === 1;
    Alert.alert(
      activoAhora ? 'Desactivar usuario' : 'Reactivar usuario',
      activoAhora
        ? `${u.nombre_completo} no podra entrar a la app. Se le sugerira desinstalarla.`
        : `${u.nombre_completo} volvera a tener acceso con su contraseña.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: activoAhora ? 'Desactivar' : 'Reactivar',
          style: activoAhora ? 'destructive' : 'default',
          onPress: async () => {
            const fn = UPDATE_FN[rol] || adminUpdateCobrador;
            const res = await fn(u.id, {
              nombre_completo: u.nombre_completo,
              email: u.email,
              activo: !activoAhora,
            });
            if (res.success) {
              Alert.alert('Listo', activoAhora ? 'Usuario desactivado.' : 'Usuario reactivado.');
              cargar();
            } else {
              Alert.alert('Error', res.message);
            }
          },
        },
      ]
    );
  };

  const TarjetaUsuario = ({ u, rol, icono, colorRol, inactivo, totalClientes }) => (
    <View style={[styles.card, inactivo && styles.cardInactivo]}>
      <View style={styles.cardTop}>
        <View style={[styles.avatar, { backgroundColor: inactivo ? '#f1f5f9' : colorRol.bg }]}>
          <FaIcon name={icono} color={inactivo ? COLORS.textMuted : colorRol.icon} size={18} />
        </View>
        <View style={styles.cardBody}>
          <Text style={[styles.nombre, inactivo && styles.textoInactivo]} numberOfLines={2}>
            {u.nombre_completo}
          </Text>
          <Text style={styles.email} numberOfLines={1}>
            {u.email}
          </Text>
          <View style={styles.tagsRow}>
            <View style={[styles.tag, styles.tagRol]}>
              <Text style={styles.tagRolTxt}>{rol}</Text>
            </View>
            <View style={[styles.tag, inactivo ? styles.tagInactivo : styles.tagActivo]}>
              <FaIcon
                name={inactivo ? 'ban' : 'check-circle'}
                size={10}
                color={inactivo ? COLORS.danger : COLORS.success}
              />
              <Text style={[styles.tagEstadoTxt, inactivo ? styles.tagInactivoTxt : styles.tagActivoTxt]}>
                {inactivo ? 'Sin acceso' : 'Activo'}
              </Text>
            </View>
          </View>
          {totalClientes != null ? (
            <Text style={styles.metaClientes}>{totalClientes} clientes asignados</Text>
          ) : null}
        </View>
      </View>

      <View style={styles.cardDivider} />

      <View style={styles.cardActions}>
        <TouchableOpacity
          style={[styles.actionBtn, inactivo ? styles.actionReactivar : styles.actionDesactivar]}
          onPress={() => toggleActivo(u, rol)}
        >
          <FaIcon
            name={inactivo ? 'user-check' : 'user-slash'}
            size={15}
            color={inactivo ? COLORS.success : COLORS.danger}
          />
          <Text style={[styles.actionTxt, inactivo ? styles.actionTxtOk : styles.actionTxtDanger]}>
            {inactivo ? 'Reactivar' : 'Desactivar'}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.actionBtn} onPress={() => resetearPassword(u, rol)}>
          <FaIcon name="key" size={15} color="#ea580c" />
          <Text style={styles.actionTxt}>Clave</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.actionBtn, styles.actionBtnLast]} onPress={() => abrirEditar(u, rol)}>
          <FaIcon name="pen" size={15} color={COLORS.primary} />
          <Text style={styles.actionTxt}>Editar</Text>
        </TouchableOpacity>
      </View>
    </View>
  );

  const resetearPassword = (u, rol) => {
    Alert.alert(
      'Restablecer contraseña',
      `Se generará una contraseña temporal para ${u.nombre_completo}.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Restablecer',
          onPress: async () => {
            const res = await adminResetPassword(u.id, rol);
            if (!res.success) return Alert.alert('Error', res.message);
            Alert.alert('Contraseña restablecida', `Nueva contraseña: ${res.password}`, [
              {
                text: 'Enviar por WhatsApp',
                onPress: () => enviarCredencialesWhatsApp({
                  nombre: res.nombre,
                  email: res.email,
                  password: res.password,
                  rol: res.rol || rol,
                }),
              },
              { text: 'Cerrar' },
            ]);
          },
        },
      ]
    );
  };

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardFormScreen contentContainerStyle={styles.content}>
        <ScreenHeader
          titulo="Usuarios"
          subtitulo="Crear, editar o desactivar acceso a la app"
          backTo={RUTAS.adminHome}
        />

        <View style={styles.form}>
          <Text style={styles.formTitle}>Nuevo cobrador</Text>
          <FormField label="Nombre completo" icon="user-tie" value={nombre} onChangeText={setNombre} />
          <FormField label="Email (login)" icon="envelope" autoCapitalize="none" keyboardType="email-address" value={email} onChangeText={setEmail} />
          <FormField label="Contrasena inicial" icon="lock" secureTextEntry value={password} onChangeText={setPassword} />
          <PrimaryButton title="Crear cobrador" icon="user-plus" onPress={crearCobrador} disabled={guardandoCob} />
        </View>

        {cobradores.map((c) => (
          <TarjetaUsuario
            key={c.id}
            u={c}
            rol="COBRADOR"
            icono="route"
            colorRol={{ bg: '#eff6ff', icon: COLORS.primary }}
            inactivo={Number(c.activo) === 0}
            totalClientes={c.total_clientes || 0}
          />
        ))}

        <View style={[styles.form, { marginTop: 8 }]}>
          <Text style={styles.formTitle}>Nueva supervisora</Text>
          <FormField label="Nombre completo" icon="user-shield" value={nombreSup} onChangeText={setNombreSup} />
          <FormField label="Email (login)" icon="envelope" autoCapitalize="none" keyboardType="email-address" value={emailSup} onChangeText={setEmailSup} />
          <FormField label="Contrasena inicial" icon="lock" secureTextEntry value={passwordSup} onChangeText={setPasswordSup} />
          <PrimaryButton title="Crear supervisora" icon="user-shield" onPress={crearSupervisor} color="#7c3aed" disabled={guardandoSup} />
        </View>

        {supervisores.map((c) => (
          <TarjetaUsuario
            key={c.id}
            u={c}
            rol="SUPERVISOR"
            icono="user-shield"
            colorRol={{ bg: '#f5f3ff', icon: '#7c3aed' }}
            inactivo={Number(c.activo) === 0}
          />
        ))}

        <View style={[styles.form, { marginTop: 8 }]}>
          <Text style={styles.formTitle}>Nuevo contador (finanzas)</Text>
          <FormField label="Nombre completo" icon="user" value={nombreCont} onChangeText={setNombreCont} />
          <FormField label="Email (login)" icon="envelope" autoCapitalize="none" keyboardType="email-address" value={emailCont} onChangeText={setEmailCont} />
          <FormField label="Contrasena inicial" icon="lock" secureTextEntry value={passwordCont} onChangeText={setPasswordCont} />
          <PrimaryButton title="Crear contador" icon="calculator" onPress={crearContador} color="#16a34a" disabled={guardandoCont} />
        </View>

        {contadores.map((c) => (
          <TarjetaUsuario
            key={c.id}
            u={c}
            rol="CONTADOR"
            icono="chart-bar"
            colorRol={{ bg: COLORS.successBg, icon: COLORS.success }}
            inactivo={Number(c.activo) === 0}
          />
        ))}
      </KeyboardFormScreen>

      <KeyboardFormModal
        visible={!!editUser}
        onClose={() => { setEditUser(null); setEditForm(null); }}
        boxStyle={styles.modalBox}
      >
              <Text style={styles.modalTitle}>Editar {editUser?.rol?.toLowerCase()}</Text>
              <FormField
                label="Nombre completo"
                icon="user"
                value={editForm?.nombre_completo || ''}
                onChangeText={(v) => setEditForm((f) => ({ ...f, nombre_completo: v }))}
              />
              <FormField
                label="Email (login)"
                icon="envelope"
                autoCapitalize="none"
                keyboardType="email-address"
                value={editForm?.email || ''}
                onChangeText={(v) => setEditForm((f) => ({ ...f, email: v }))}
              />
              <FormField
                label="Nueva contrasena (opcional)"
                icon="lock"
                secureTextEntry
                value={editForm?.password || ''}
                onChangeText={(v) => setEditForm((f) => ({ ...f, password: v }))}
              />
              <View style={styles.switchRow}>
                <View style={{ flex: 1, paddingRight: 12 }}>
                  <Text style={styles.switchLabel}>Acceso a la app</Text>
                  <Text style={styles.switchHint}>
                    {editForm?.activo
                      ? 'El usuario puede iniciar sesion.'
                      : 'Sin acceso. Al intentar entrar se le sugerira desinstalar la app.'}
                  </Text>
                </View>
                <Switch
                  value={!!editForm?.activo}
                  onValueChange={(v) => setEditForm((f) => ({ ...f, activo: v }))}
                  trackColor={{ false: COLORS.border, true: '#99f6e4' }}
                  thumbColor={editForm?.activo ? '#0f766e' : COLORS.textMuted}
                />
              </View>
              <PrimaryButton title="Guardar cambios" icon="save" onPress={guardarEdicion} disabled={guardandoEdit} />
              <TouchableOpacity style={styles.cancelBtn} onPress={() => { setEditUser(null); setEditForm(null); }}>
                <Text style={styles.cancelTxt}>Cancelar</Text>
              </TouchableOpacity>
      </KeyboardFormModal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bgScreen },
  content: { padding: 20, paddingBottom: 40 },
  form: { backgroundColor: COLORS.white, padding: 16, borderRadius: 18, marginBottom: 20, borderWidth: 1, borderColor: COLORS.border },
  formTitle: { fontWeight: '800', fontSize: 15, color: COLORS.primary, marginBottom: 12 },
  card: {
    backgroundColor: COLORS.white,
    padding: 14,
    borderRadius: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: 'hidden',
  },
  cardInactivo: { backgroundColor: '#f8fafc', borderColor: '#e2e8f0' },
  cardTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  cardBody: { flex: 1, minWidth: 0 },
  cardDivider: { height: 1, backgroundColor: COLORS.border, marginVertical: 12 },
  cardActions: {
    flexDirection: 'row',
    alignItems: 'stretch',
    borderRadius: 12,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: '#f8fafc',
  },
  actionBtn: {
    flex: 1,
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 10,
    paddingHorizontal: 4,
    borderRightWidth: 1,
    borderRightColor: COLORS.border,
  },
  actionDesactivar: { backgroundColor: '#fff5f5' },
  actionReactivar: { backgroundColor: '#f0fdf4' },
  actionTxt: { fontSize: 10, fontWeight: '700', color: COLORS.textMuted },
  actionTxtDanger: { color: COLORS.danger },
  actionTxtOk: { color: COLORS.success },
  actionBtnLast: { borderRightWidth: 0 },
  textoInactivo: { color: COLORS.textMuted },
  avatar: { width: 48, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  nombre: { fontWeight: '800', fontSize: 16, lineHeight: 21, color: COLORS.text },
  email: { fontSize: 12, color: COLORS.textMuted, marginTop: 3 },
  tagsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  tag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  tagRol: { backgroundColor: '#eff6ff' },
  tagRolTxt: { fontSize: 10, fontWeight: '800', color: COLORS.primary, letterSpacing: 0.3 },
  tagActivo: { backgroundColor: COLORS.successBg },
  tagInactivo: { backgroundColor: COLORS.dangerBg },
  tagActivoTxt: { fontSize: 10, fontWeight: '700', color: COLORS.success },
  tagInactivoTxt: { fontSize: 10, fontWeight: '700', color: COLORS.danger },
  metaClientes: { fontSize: 11, color: COLORS.textMuted, marginTop: 8, fontWeight: '600' },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  modalBox: { backgroundColor: COLORS.white, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, maxHeight: '85%' },
  modalTitle: { fontWeight: '800', fontSize: 18, color: COLORS.primary, marginBottom: 16 },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginVertical: 12 },
  switchLabel: { fontWeight: '700', color: COLORS.text },
  switchHint: { fontSize: 11, color: COLORS.textMuted, marginTop: 4, lineHeight: 16 },
  cancelBtn: { alignItems: 'center', padding: 14, marginTop: 8 },
  cancelTxt: { color: COLORS.textMuted, fontWeight: '600' },
});
