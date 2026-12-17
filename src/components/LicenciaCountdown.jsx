import React, { useEffect, useState } from 'react';
import { Text, StyleSheet } from 'react-native';
import { etiquetaLicenciaCountdown, licenciaExpirada } from '../utils/licenciaVigencia';
import { COLORS } from '../constants/theme';

/** Contador diminuto de vigencia de licencia (encima del logo). */
export default function LicenciaCountdown({ light = false, style }) {
  const [label, setLabel] = useState(() => {
    try {
      return etiquetaLicenciaCountdown();
    } catch {
      return 'Licencia · vence 31/12/2026';
    }
  });
  const [expirada, setExpirada] = useState(() => {
    try {
      return licenciaExpirada();
    } catch {
      return false;
    }
  });

  useEffect(() => {
    const tick = () => {
      try {
        const now = Date.now();
        setExpirada(licenciaExpirada(now));
        setLabel(etiquetaLicenciaCountdown(now));
      } catch {
        /* no tumbar la UI */
      }
    };
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, []);

  const color = light
    ? expirada
      ? '#fecaca'
      : 'rgba(255,255,255,0.72)'
    : expirada
      ? COLORS.danger
      : COLORS.textMuted;

  return (
    <Text style={[styles.txt, { color }, style]} numberOfLines={1}>
      {label}
    </Text>
  );
}

const styles = StyleSheet.create({
  txt: {
    fontSize: 9,
    fontWeight: '600',
    letterSpacing: 0.2,
    marginBottom: 4,
    opacity: 0.9,
  },
});
