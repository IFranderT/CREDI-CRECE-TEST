import React, { useRef } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, TextInput } from 'react-native';
import { FontAwesome5 } from '@expo/vector-icons';
import { COLORS, MONEDA, SHADOW } from '../../constants/theme';
import { goBackOr } from '../../utils/navigation';
import { useScrollToField } from '../KeyboardFormScreen';

export function FaIcon({ name, size = 20, color = COLORS.primary, solid = true }) {
  return <FontAwesome5 name={name} size={size} color={color} solid={solid} />;
}

export function ScreenHeader({ titulo, subtitulo, onBack, backTo, right }) {
  const handleBack = onBack ?? (backTo ? () => goBackOr(backTo) : undefined);

  return (
    <View style={styles.header}>
      <View style={styles.left}>
        {handleBack && (
          <TouchableOpacity onPress={handleBack} style={styles.backBtn}>
            <FaIcon name="arrow-left" size={18} />
          </TouchableOpacity>
        )}
        <View style={{ flex: 1 }}>
          <Text style={styles.titulo}>{titulo}</Text>
          {subtitulo ? <Text style={styles.sub}>{subtitulo}</Text> : null}
        </View>
      </View>
      {right}
    </View>
  );
}

export function FormField({ label, icon, prefix, money, onFocus, ...inputProps }) {
  const wrapRef = useRef(null);
  const scrollToField = useScrollToField();
  const pref = prefix ?? (money ? MONEDA.simbolo : null);
  const leftPad = (icon ? 44 : 0) + (pref ? 36 : 0);

  const handleFocus = (e) => {
    onFocus?.(e);
    if (scrollToField) scrollToField(wrapRef);
  };

  return (
    <View style={styles.field} ref={wrapRef} collapsable={false}>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <View style={styles.inputWrap}>
        {icon ? (
          <View style={styles.iconBox}>
            <FaIcon name={icon} size={16} color={COLORS.textMuted} />
          </View>
        ) : null}
        {pref ? <Text style={[styles.prefix, icon && { left: 44 }]}>{pref}</Text> : null}
        <TextInput
          style={[styles.input, leftPad > 0 && { paddingLeft: leftPad }]}
          placeholderTextColor={COLORS.textLight}
          onFocus={handleFocus}
          {...inputProps}
        />
      </View>
    </View>
  );
}

export function StatCard({ label, value, color = COLORS.primary, bg = '#eff6ff', icon }) {
  return (
    <View style={[styles.stat, { backgroundColor: bg, borderColor: color + '33' }]}>
      {icon ? <FaIcon name={icon} size={18} color={color} /> : null}
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={[styles.statValue, { color }]}>{value}</Text>
    </View>
  );
}

export function SyncBadge({ pendientes, onPress, sincronizando, descargandoRuta, descargaRutaEtapa }) {
  const ocupado = sincronizando || descargandoRuta;
  const ok = pendientes === 0 && !ocupado;
  const etiqueta = descargandoRuta
    ? (descargaRutaEtapa ? 'Bajando…' : 'Bajando ruta')
    : null;
  return (
    <TouchableOpacity
      onPress={onPress}
      style={[styles.sync, ok ? styles.syncOk : styles.syncPending]}
      disabled={ocupado}
    >
      <View style={styles.syncRow}>
        <FaIcon
          name={ocupado ? 'sync' : ok ? 'cloud' : 'cloud-upload-alt'}
          size={12}
          color={ok ? COLORS.success : COLORS.warning}
        />
        <Text style={styles.syncTxt} numberOfLines={1}>
          {descargandoRuta ? etiqueta : ocupado ? 'Sincronizando…' : ok ? 'Nube al dia' : `${pendientes} pend.`}
        </Text>
      </View>
    </TouchableOpacity>
  );
}

export function PrimaryButton({ title, onPress, color = COLORS.primary, disabled, icon }) {
  return (
    <TouchableOpacity
      style={[styles.btn, { backgroundColor: color, opacity: disabled ? 0.6 : 1 }]}
      onPress={onPress}
      disabled={disabled}
    >
      <View style={styles.btnRow}>
        {icon ? <FaIcon name={icon} size={16} color="#fff" /> : null}
        <Text style={styles.btnTxt}>{title}</Text>
      </View>
    </TouchableOpacity>
  );
}

export function MenuCard({ icon, titulo, desc, onPress, disabled, color = COLORS.primary }) {
  return (
    <TouchableOpacity
      style={[styles.menuCard, disabled && { opacity: 0.5 }]}
      onPress={onPress}
      disabled={disabled}
    >
      <View style={[styles.menuIconWrap, { backgroundColor: color + '18' }]}>
        <FaIcon name={icon} size={22} color={color} />
      </View>
      <Text style={styles.menuTitulo}>{titulo}</Text>
      <Text style={styles.menuDesc}>{desc}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 },
  left: { flexDirection: 'row', alignItems: 'center', flex: 1 },
  backBtn: { marginRight: 12, padding: 10, backgroundColor: COLORS.white, borderRadius: 12, ...SHADOW },
  titulo: { fontSize: 22, fontWeight: '800', color: COLORS.text },
  sub: { fontSize: 13, color: COLORS.textMuted, marginTop: 2 },
  field: { marginBottom: 12 },
  label: { fontSize: 13, fontWeight: '700', color: COLORS.textMuted, marginBottom: 6 },
  inputWrap: { position: 'relative' },
  iconBox: { position: 'absolute', left: 14, top: 15, zIndex: 1 },
  prefix: {
    position: 'absolute',
    left: 14,
    top: 15,
    zIndex: 1,
    fontSize: 15,
    fontWeight: '800',
    color: COLORS.textMuted,
  },
  input: {
    backgroundColor: COLORS.white,
    padding: 14,
    borderRadius: 14,
    fontSize: 15,
    borderWidth: 1,
    borderColor: COLORS.border,
    color: COLORS.text,
  },
  stat: { flex: 1, padding: 16, borderRadius: 16, borderWidth: 1, gap: 6, ...SHADOW },
  statLabel: { fontSize: 12, color: COLORS.textMuted, fontWeight: '600' },
  statValue: { fontSize: 18, fontWeight: '800' },
  sync: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 20 },
  syncOk: { backgroundColor: COLORS.successBg },
  syncPending: { backgroundColor: COLORS.warningBg },
  syncRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  syncTxt: { fontSize: 12, fontWeight: '700', color: COLORS.text },
  btn: { padding: 16, borderRadius: 14, alignItems: 'center', ...SHADOW },
  btnRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  btnTxt: { color: COLORS.white, fontWeight: '700', fontSize: 15 },
  menuCard: {
    width: '48%',
    backgroundColor: COLORS.white,
    padding: 16,
    borderRadius: 18,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    ...SHADOW,
  },
  menuIconWrap: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginBottom: 10 },
  menuTitulo: { fontSize: 14, fontWeight: '800', color: COLORS.text },
  menuDesc: { fontSize: 11, color: COLORS.textMuted, marginTop: 4, lineHeight: 15 },
});
