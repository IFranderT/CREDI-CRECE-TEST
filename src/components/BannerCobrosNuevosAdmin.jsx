import React, { useCallback, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { getCobrosPendientes } from '../services/adminCobrosAviso';
import { FaIcon } from './ui';
import { COLORS, fmt } from '../constants/theme';

export default function BannerCobrosNuevosAdmin() {
  const [pendientes, setPendientes] = useState({ ids: [], cantidad: 0, total: 0 });

  const refrescar = useCallback(async () => {
    const p = await getCobrosPendientes();
    setPendientes(p);
  }, []);

  useFocusEffect(
    useCallback(() => {
      void refrescar();
    }, [refrescar])
  );

  if (!pendientes.cantidad) return null;

  return (
    <TouchableOpacity
      style={styles.banner}
      activeOpacity={0.9}
      onPress={() => router.push('/(admin)/abonos')}
    >
      <View style={styles.iconWrap}>
        <FaIcon name="bell" size={18} color="#fff" />
      </View>
      <View style={styles.textWrap}>
        <Text style={styles.titulo}>
          {pendientes.cantidad === 1 ? '1 cobro nuevo' : `${pendientes.cantidad} cobros nuevos`}
        </Text>
        <Text style={styles.sub}>
          Total {fmt(pendientes.total)} · Toque para ver abonos del día
        </Text>
      </View>
      <FaIcon name="chevron-right" size={14} color="#fff" />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#0d9488',
    borderRadius: 14,
    padding: 14,
    marginBottom: 16,
  },
  iconWrap: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  textWrap: { flex: 1 },
  titulo: { color: '#fff', fontWeight: '800', fontSize: 15 },
  sub: { color: 'rgba(255,255,255,0.9)', fontSize: 12, marginTop: 2 },
});
