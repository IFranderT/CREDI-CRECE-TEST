import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { BrandMark } from './BrandLogo';
import LegalFooter from './LegalFooter';
import { BRAND } from '../constants/brand';
import { COLORS, fmt } from '../constants/theme';

export default function ReciboPago({ cliente, codigoCliente, cedula, monto, prestamoId, cobrador, saldoRestante, pagoId, liquidacion }) {
  const fecha = new Date().toLocaleString('es-NI', { dateStyle: 'medium', timeStyle: 'short' });

  return (
    <View style={styles.recibo}>
      <View style={styles.header}>
        <BrandMark size="sm" light showSlogan />
      </View>
      <Text style={styles.tipo}>{liquidacion ? 'LIQUIDACIÓN DE DEUDA' : 'COMPROBANTE DE PAGO'}</Text>
      <Text style={styles.monto}>{fmt(monto)}</Text>
      <View style={styles.linea} />
      <Text style={styles.fila}>Cliente: {cliente}</Text>
      {codigoCliente ? <Text style={styles.fila}>Código: {codigoCliente}</Text> : null}
      {cedula ? <Text style={styles.fila}>Cédula: {cedula}</Text> : null}
      <Text style={styles.fila}>Saldo: {fmt(saldoRestante)}</Text>
      <Text style={styles.fila}>Cobrador: {cobrador}</Text>
      <Text style={styles.fila}>Ref: {pagoId?.slice(0, 8)}</Text>
      <Text style={styles.fila}>Fecha: {fecha}</Text>
      <View style={styles.linea} />
      <View style={styles.footer}>
        <LegalFooter variant="receipt" />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  recibo: {
    backgroundColor: '#fff',
    width: 320,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: 'hidden',
  },
  header: {
    backgroundColor: BRAND.colors.blue,
    padding: 16,
    alignItems: 'center',
  },
  tipo: {
    textAlign: 'center',
    fontSize: 10,
    fontWeight: '800',
    color: BRAND.colors.blue,
    letterSpacing: 1,
    marginTop: 14,
  },
  monto: { fontSize: 28, fontWeight: '900', color: BRAND.colors.blue, textAlign: 'center', marginVertical: 8 },
  linea: { borderBottomWidth: 1, borderStyle: 'dashed', borderColor: '#ccc', marginVertical: 8, marginHorizontal: 16 },
  fila: { fontSize: 13, marginBottom: 4, color: COLORS.text, paddingHorizontal: 16 },
  footer: {
    backgroundColor: '#f8fafc',
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
});
