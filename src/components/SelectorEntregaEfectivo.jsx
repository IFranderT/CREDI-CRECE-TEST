import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ActivityIndicator } from 'react-native';
import { listarOpcionesEntregaDesembolso } from '../database/queries';
import { COLORS } from '../constants/theme';

/**
 * Por defecto asume que quien esta en linea entrega el efectivo ("Yo").
 * Solo muestra cobrador/admin si el usuario toca "Otra persona entrega".
 * Si se pasa opcionesExternas (p.ej. admin solo-nube), no consulta SQLite.
 */
export default function SelectorEntregaEfectivo({
  cobradorActualId,
  valor,
  onChange,
  titulo = 'Quien entrega el efectivo y recibo firmado',
  opcionesExternas = null,
}) {
  const [opciones, setOpciones] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [mostrarOtros, setMostrarOtros] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const aplicar = (rows) => {
      if (cancelled) return;
      setOpciones(rows || []);
      const yo = (rows || []).find((r) => r.grupo === 'yo') || (rows || [])[0];
      if (yo?.id && !valor) onChange?.(yo.id);
      if (valor && yo?.id && valor !== yo.id) setMostrarOtros(true);
      setCargando(false);
    };

    if (Array.isArray(opcionesExternas)) {
      setCargando(false);
      aplicar(opcionesExternas);
      return () => {
        cancelled = true;
      };
    }

    if (!cobradorActualId) {
      setOpciones([]);
      setCargando(false);
      return () => {
        cancelled = true;
      };
    }

    setCargando(true);
    listarOpcionesEntregaDesembolso(cobradorActualId)
      .then((rows) => aplicar(rows))
      .catch(() => aplicar([]))
      .finally(() => {
        if (!cancelled) setCargando(false);
      });

    return () => {
      cancelled = true;
    };
  }, [cobradorActualId, opcionesExternas]);

  if (cargando) {
    return (
      <View style={styles.card}>
        <ActivityIndicator color={COLORS.primary} />
      </View>
    );
  }

  const yo = opciones.find((o) => o.grupo === 'yo');
  const otros = opciones.filter((o) => o.grupo !== 'yo');
  const entregaSoyYo = !valor || (yo && valor === yo.id);
  const seleccionado = opciones.find((o) => o.id === valor);

  if (!mostrarOtros && entregaSoyYo && yo) {
    return (
      <View style={styles.card}>
        <Text style={styles.titulo}>{titulo}</Text>
        <View style={[styles.opcion, styles.opcionSel]}>
          <Text style={[styles.opcionTxt, styles.opcionTxtSel]}>
            Entrego yo ({yo.nombreCorto || 'en linea'})
          </Text>
          <Text style={styles.check}>✓</Text>
        </View>
        {otros.length > 0 ? (
          <TouchableOpacity
            onPress={() => setMostrarOtros(true)}
            style={styles.linkBtn}
            activeOpacity={0.7}
          >
            <Text style={styles.linkTxt}>Otra persona entrega el dinero</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    );
  }

  return (
    <View style={styles.card}>
      <Text style={styles.titulo}>{titulo}</Text>
      <Text style={styles.hint}>
        Solo elija otra persona si quien lleva el efectivo al cliente no es usted.
      </Text>
      {opciones.map((op) => {
        const sel = valor === op.id;
        return (
          <TouchableOpacity
            key={op.id}
            style={[styles.opcion, sel && styles.opcionSel]}
            onPress={() => onChange?.(op.id)}
            activeOpacity={0.75}
          >
            <Text style={[styles.opcionTxt, sel && styles.opcionTxtSel]}>{op.nombre}</Text>
            {sel ? <Text style={styles.check}>✓</Text> : null}
          </TouchableOpacity>
        );
      })}
      {yo && seleccionado && seleccionado.id !== yo.id ? (
        <TouchableOpacity
          onPress={() => {
            onChange?.(yo.id);
            setMostrarOtros(false);
          }}
          style={styles.linkBtn}
          activeOpacity={0.7}
        >
          <Text style={styles.linkTxt}>Volver a: entrego yo</Text>
        </TouchableOpacity>
      ) : yo ? (
        <TouchableOpacity
          onPress={() => {
            onChange?.(yo.id);
            setMostrarOtros(false);
          }}
          style={styles.linkBtn}
          activeOpacity={0.7}
        >
          <Text style={styles.linkTxt}>Cerrar — entrego yo</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.white,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 14,
    marginBottom: 16,
    gap: 8,
  },
  titulo: { fontSize: 15, fontWeight: '800', color: COLORS.text },
  hint: { fontSize: 12, color: COLORS.textMuted, lineHeight: 18, marginBottom: 4 },
  opcion: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: '#f8fafc',
  },
  opcionSel: { borderColor: COLORS.primary, backgroundColor: '#ecfeff' },
  opcionTxt: { fontSize: 14, fontWeight: '600', color: COLORS.text, flex: 1 },
  opcionTxtSel: { color: COLORS.primary, fontWeight: '800' },
  check: { fontSize: 16, color: COLORS.primary, fontWeight: '800', marginLeft: 8 },
  linkBtn: { paddingVertical: 8 },
  linkTxt: { fontSize: 13, fontWeight: '700', color: COLORS.primary },
});
