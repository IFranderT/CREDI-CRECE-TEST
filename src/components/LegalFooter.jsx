import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { BRAND, lineaEmpresaApp, lineaLegalRecibo, lineasDerechosApp } from '../constants/brand';
import { COLORS } from '../constants/theme';

function PieApp({ compact = false, style }) {
  const derechos = lineasDerechosApp();
  return (
    <View style={[compact ? styles.appWrapCompact : styles.appWrap, style]}>
      <Text style={[styles.empresaLinea, compact && styles.empresaLineaCompact]}>{lineaEmpresaApp()}</Text>
      <View style={[styles.sep, compact && styles.sepCompact]} />
      <Text style={[styles.derechosAnio, compact && styles.derechosCompact]}>{derechos[0]}</Text>
      <Text style={[styles.derechosTxt, compact && styles.derechosCompact]}>{derechos[1]}</Text>
    </View>
  );
}

/**
 * Pie legal reutilizable — RUC empresa en comprobantes; pie app con aviso de proyecto demo.
 * @param {'default'|'receipt'|'login'} variant
 */
export default function LegalFooter({ variant = 'default', style }) {
  if (variant === 'receiptCompact') {
    return (
      <View style={[styles.receiptWrapCompact, style]}>
        <Text style={styles.receiptCompactLine}>{lineaLegalRecibo()}</Text>
        <Text style={styles.receiptValidCompact}>Documento válido como comprobante de pago</Text>
      </View>
    );
  }

  if (variant === 'receipt') {
    return (
      <View style={[styles.receiptWrap, style]}>
        <Text style={styles.receiptLine}>{lineaLegalRecibo()}</Text>
        <Text style={styles.receiptValid}>Documento válido como comprobante de pago</Text>
      </View>
    );
  }

  if (variant === 'login') {
    return <PieApp style={[styles.loginWrap, style]} />;
  }

  return <PieApp style={style} />;
}

const styles = StyleSheet.create({
  appWrap: { alignItems: 'center', paddingVertical: 10, gap: 4, width: '100%' },
  appWrapCompact: { alignItems: 'center', paddingVertical: 6, gap: 3, width: '100%' },
  empresaLinea: {
    fontSize: 11,
    fontWeight: '800',
    color: BRAND.colors.blue,
    textAlign: 'center',
    letterSpacing: 0.2,
  },
  empresaLineaCompact: { fontSize: 10 },
  sep: {
    width: 48,
    height: 1,
    backgroundColor: COLORS.border,
    marginVertical: 4,
  },
  sepCompact: { width: 36, marginVertical: 2 },
  derechosAnio: {
    fontSize: 10,
    fontWeight: '700',
    color: COLORS.textMuted,
    textAlign: 'center',
    lineHeight: 14,
  },
  derechosTxt: {
    fontSize: 9,
    color: COLORS.textLight,
    textAlign: 'center',
    fontStyle: 'italic',
    lineHeight: 13,
  },
  derechosCompact: { fontSize: 8, lineHeight: 12 },
  receiptWrap: { alignItems: 'center', gap: 6, width: '100%' },
  receiptWrapCompact: { alignItems: 'center', gap: 3, width: '100%', paddingVertical: 2 },
  receiptCompactLine: {
    fontSize: 9,
    fontWeight: '600',
    color: COLORS.textMuted,
    textAlign: 'center',
    lineHeight: 13,
  },
  receiptValidCompact: { fontSize: 8, color: COLORS.textLight, fontStyle: 'italic', textAlign: 'center' },
  receiptLine: { fontSize: 10, fontWeight: '600', color: COLORS.textMuted, textAlign: 'center' },
  receiptValid: { fontSize: 9, color: COLORS.textLight, fontStyle: 'italic' },
  loginWrap: {
    marginTop: 20,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
});
