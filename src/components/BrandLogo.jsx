import React from 'react';
import { Image, View, Text, StyleSheet } from 'react-native';
import { FontAwesome5 } from '@expo/vector-icons';
import { BRAND, LOGO } from '../constants/brand';
import { COLORS, SHADOW } from '../constants/theme';
import { SyncBadge } from './ui';
import LicenciaCountdown from './LicenciaCountdown';
import ErrorBoundarySimple from './ErrorBoundarySimple';

const SIZES = {
  xs: { width: 100, height: 40 },
  sm: { width: 140, height: 56 },
  md: { width: 200, height: 80 },
  lg: { width: 260, height: 104 },
  receipt: { width: 220, height: 88 },
  icon: { width: 40, height: 40 },
};

const MARK_SCALE = { xs: 0.72, sm: 0.85, md: 1, lg: 1.15 };

/**
 * Wordmark vectorial — sin fondo blanco del PNG. Ideal para headers y fondos claros/oscuros.
 */
export function BrandMark({
  size = 'md',
  showSlogan = false,
  light = false,
  centered = false,
  /** Por defecto off: el contador va en AppTopBar para no afectar recibos/PDF. */
  showLicenciaCountdown = false,
  style,
}) {
  const scale = MARK_SCALE[size] || 1;
  const blue = light ? '#fff' : BRAND.colors.blue;
  const red = light ? '#fecaca' : BRAND.colors.red;
  const sloganColor = light ? 'rgba(255,255,255,0.9)' : BRAND.colors.blue;

  return (
    <View style={[styles.markWrap, centered && styles.markCentered, style]}>
      {showLicenciaCountdown ? (
        <ErrorBoundarySimple fallback={null}>
          <LicenciaCountdown light={light} style={centered ? styles.countdownCentered : null} />
        </ErrorBoundarySimple>
      ) : null}
      <View style={styles.markRow}>
        <Text style={[styles.credi, { color: blue, fontSize: 20 * scale }]}>CREDI</Text>
        <View style={[styles.markIcon, { backgroundColor: light ? 'rgba(255,255,255,0.15)' : '#eff6ff' }]}>
          <FontAwesome5 name="chart-line" size={11 * scale} color={red} solid />
        </View>
        <Text style={[styles.crece, { color: red, fontSize: 20 * scale }]}>CRECE</Text>
      </View>
      <View style={[styles.markLine, { width: 148 * scale }]}>
        <View style={[styles.lineBlue, { backgroundColor: blue }]} />
        <View style={[styles.lineRed, { backgroundColor: red }]} />
      </View>
      {showSlogan ? (
        <Text style={[styles.markSlogan, { color: sloganColor, fontSize: 11 * scale }]}>{BRAND.slogan}</Text>
      ) : null}
    </View>
  );
}

/** PNG completo — solo en login, splash o comprobante sobre fondo blanco */
export function BrandLogo({ variant = 'full', size = 'md', style, showSlogan = false, onWhite = false }) {
  if (variant === 'mark') {
    return <BrandMark size={size} showSlogan={showSlogan} style={style} />;
  }

  if (variant === 'icon') {
    return (
      <View style={[styles.iconWrap, style]}>
        <Image source={LOGO} style={SIZES.icon} resizeMode="contain" accessibilityLabel={BRAND.nombre} />
      </View>
    );
  }

  const dim = SIZES[size] || SIZES.md;

  return (
    <View style={[styles.wrap, style]}>
      <View style={[onWhite ? null : styles.logoCard, onWhite && styles.logoOnWhite]}>
        <Image source={LOGO} style={dim} resizeMode="contain" accessibilityLabel={BRAND.nombre} />
      </View>
      {showSlogan ? <Text style={styles.slogan}>{BRAND.slogan}</Text> : null}
    </View>
  );
}

/** Barra superior unificada: marca + sync + títulos */
export function AppTopBar({ title, subtitle, sync, style }) {
  return (
    <View style={[styles.topBar, style]}>
      <View style={styles.topRow}>
        <BrandMark size="sm" showLicenciaCountdown />
        {sync ? (
          <View style={styles.syncWrap}>
            <SyncBadge {...sync} />
          </View>
        ) : null}
      </View>
      {title ? <Text style={styles.topTitle}>{title}</Text> : null}
      {subtitle ? <Text style={styles.topSub}>{subtitle}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  markWrap: { alignSelf: 'flex-start' },
  markCentered: { alignSelf: 'center', alignItems: 'center' },
  countdownCentered: { alignSelf: 'center', textAlign: 'center' },
  markRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  credi: { fontWeight: '900', letterSpacing: 0.5 },
  crece: { fontWeight: '900', letterSpacing: 0.5 },
  markIcon: {
    width: 22,
    height: 22,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  markLine: { flexDirection: 'row', height: 2, marginTop: 4, borderRadius: 1, overflow: 'hidden' },
  lineBlue: { flex: 1 },
  lineRed: { flex: 1 },
  markSlogan: { marginTop: 4, fontWeight: '600', letterSpacing: 0.2 },
  wrap: { alignItems: 'center', alignSelf: 'center', width: '100%' },
  slogan: {
    marginTop: 6,
    fontSize: 13,
    fontWeight: '600',
    color: BRAND.colors.blue,
    letterSpacing: 0.3,
  },
  logoCard: {
    backgroundColor: COLORS.white,
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 6,
    ...SHADOW,
  },
  logoOnWhite: {
    backgroundColor: 'transparent',
    shadowOpacity: 0,
    elevation: 0,
    alignItems: 'center',
    width: '100%',
  },
  iconWrap: {
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: '#fff',
  },
  topBar: {
    backgroundColor: COLORS.white,
    borderRadius: 18,
    padding: 16,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    ...SHADOW,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  syncWrap: { flexShrink: 0 },
  topTitle: {
    marginTop: 10,
    fontSize: 12,
    color: COLORS.textMuted,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  topSub: {
    marginTop: 2,
    fontSize: 20,
    fontWeight: '800',
    color: COLORS.text,
  },
});
