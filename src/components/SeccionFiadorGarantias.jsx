import React, { useEffect, useState, useRef, memo } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Alert, Switch } from 'react-native';
import { FormField, PrimaryButton, FaIcon } from './ui';
import { COLORS, fmt } from '../constants/theme';
import {
  listarGarantiasCliente,
  obtenerGarantiasPrestamoAnterior,
} from '../database/queries';
import { formatearCedulaInput } from '../utils/cedulaNic';

export const articuloGarantiaVacio = () => ({
  tipo_articulo: '',
  marca: '',
  numero_serie: '',
  valor_estimado: '',
});

/**
 * Fiador opcional + garantias (reutilizar anteriores o registrar nuevas).
 * modoGarantias: 'omitir' | 'reutilizar' | 'nuevas'
 */
function SeccionFiadorGarantias({
  clienteId,
  prestamoAnteriorId = null,
  soloGarantias = false,
  fiador,
  onFiadorChange,
  modoGarantias,
  onModoGarantiasChange,
  garantiasSeleccionadas = [],
  onGarantiasSeleccionadasChange,
  articulosNuevos = [],
  onArticulosNuevosChange,
}) {
  const [garantiasAnteriores, setGarantiasAnteriores] = useState([]);
  const [todasCliente, setTodasCliente] = useState([]);
  const promptedRef = useRef(null);

  useEffect(() => {
    if (!clienteId) {
      setGarantiasAnteriores([]);
      setTodasCliente([]);
      return;
    }
    (async () => {
      const [prev, todas] = await Promise.all([
        obtenerGarantiasPrestamoAnterior(clienteId, prestamoAnteriorId),
        listarGarantiasCliente(clienteId),
      ]);
      setGarantiasAnteriores(prev);
      setTodasCliente(todas);
      if (
        !soloGarantias &&
        prev.length &&
        promptedRef.current !== `${clienteId}-${prestamoAnteriorId || 'n'}`
      ) {
        promptedRef.current = `${clienteId}-${prestamoAnteriorId || 'n'}`;
        Alert.alert(
          'Garantias del cliente',
          `Tiene ${prev.length} garantia(s) del credito anterior. Desea reutilizarlas o crear nuevas?`,
          [
            { text: 'Omitir', style: 'cancel', onPress: () => onModoGarantiasChange('omitir') },
            {
              text: 'Reutilizar',
              onPress: () => {
                onModoGarantiasChange('reutilizar');
                onGarantiasSeleccionadasChange(prev.map((g) => g.id));
              },
            },
            { text: 'Crear nuevas', onPress: () => onModoGarantiasChange('nuevas') },
          ]
        );
      }
    })();
  }, [clienteId, prestamoAnteriorId]);

  if (!clienteId) return null;

  const patchFiador = (patch) => onFiadorChange({ ...fiador, ...patch });

  const toggleGarantia = (id) => {
    if (garantiasSeleccionadas.includes(id)) {
      onGarantiasSeleccionadasChange(garantiasSeleccionadas.filter((x) => x !== id));
    } else {
      onGarantiasSeleccionadasChange([...garantiasSeleccionadas, id]);
    }
  };

  const actualizarArticulo = (idx, field, value) => {
    const next = articulosNuevos.map((a, i) => (i === idx ? { ...a, [field]: value } : a));
    onArticulosNuevosChange(next);
  };

  const agregarArticulo = () => {
    onArticulosNuevosChange([...articulosNuevos, articuloGarantiaVacio()]);
  };

  const quitarArticulo = (idx) => {
    onArticulosNuevosChange(articulosNuevos.filter((_, i) => i !== idx));
  };

  const listaReutilizar = garantiasAnteriores.length ? garantiasAnteriores : todasCliente;

  return (
    <View style={styles.wrap}>
      {!soloGarantias ? (
        <>
          <View style={styles.fiadorHead}>
            <Text style={styles.sectionTitle}>Fiador</Text>
            <View style={styles.switchRow}>
              <Text style={styles.switchLabel}>Incluir fiador</Text>
              <Switch
                value={!!fiador?.incluir}
                onValueChange={(v) => {
                  if (!v) {
                    onFiadorChange({ incluir: false, nombre: '', cedula: '', telefono: '', direccion: '' });
                  } else {
                    patchFiador({ incluir: true });
                  }
                }}
                trackColor={{ false: COLORS.border, true: '#99f6e4' }}
                thumbColor={fiador?.incluir ? '#0f766e' : COLORS.textMuted}
              />
            </View>
          </View>

          {fiador?.incluir ? (
            <View style={styles.fiadorFields}>
              <Text style={styles.reqHint}>Todos los campos marcados son obligatorios.</Text>
              <FormField
                label="Nombre completo del fiador *"
                icon="user-shield"
                value={fiador.nombre || ''}
                onChangeText={(v) => patchFiador({ nombre: v })}
                placeholder="Nombre y apellidos"
              />
              <FormField
                label="Cédula del fiador *"
                icon="id-card"
                value={fiador.cedula || ''}
                onChangeText={(v) => patchFiador({ cedula: formatearCedulaInput(v) })}
                placeholder="14 caracteres, sin guiones"
                maxLength={14}
                autoCapitalize="characters"
              />
              <FormField
                label="Telefono del fiador *"
                icon="phone"
                keyboardType="phone-pad"
                value={fiador.telefono || ''}
                onChangeText={(v) => patchFiador({ telefono: v })}
                placeholder="8888-8888"
              />
              <FormField
                label="Direccion del fiador"
                icon="home"
                value={fiador.direccion || ''}
                onChangeText={(v) => patchFiador({ direccion: v })}
                placeholder="Opcional"
              />
            </View>
          ) : (
            <Text style={styles.hint}>Active el interruptor si el credito lleva fiador.</Text>
          )}
        </>
      ) : null}

      <Text style={[styles.sectionTitle, { marginTop: soloGarantias ? 0 : 12 }]}>
        {soloGarantias ? 'Garantías del crédito' : 'Garantias (opcional)'}
      </Text>
      <View style={styles.modoRow}>
        {[
          { k: 'omitir', t: 'Sin garantias' },
          { k: 'reutilizar', t: 'Usar anteriores', disabled: !listaReutilizar.length },
          { k: 'nuevas', t: 'Registrar nuevas' },
        ].map((op) => (
          <TouchableOpacity
            key={op.k}
            style={[
              styles.modoChip,
              modoGarantias === op.k && styles.modoChipSel,
              op.disabled && styles.modoChipDis,
            ]}
            onPress={() => {
              if (op.disabled) return;
              onModoGarantiasChange(op.k);
              if (op.k === 'reutilizar' && garantiasAnteriores.length) {
                onGarantiasSeleccionadasChange(garantiasAnteriores.map((g) => g.id));
              }
              if (op.k === 'nuevas' && !articulosNuevos.length) {
                onArticulosNuevosChange([articuloGarantiaVacio()]);
              }
            }}
            disabled={op.disabled}
          >
            <Text style={[styles.modoTxt, modoGarantias === op.k && styles.modoTxtSel]}>{op.t}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {modoGarantias === 'reutilizar' && (
        <View style={styles.lista}>
          {listaReutilizar.length === 0 ? (
            <Text style={styles.hint}>No hay garantias previas para este cliente.</Text>
          ) : (
            listaReutilizar.map((g) => {
              const sel = garantiasSeleccionadas.includes(g.id);
              return (
                <TouchableOpacity
                  key={g.id}
                  style={[styles.gCard, sel && styles.gCardSel]}
                  onPress={() => toggleGarantia(g.id)}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={styles.gTitulo}>{g.tipo_articulo}</Text>
                    <Text style={styles.gMeta}>
                      {g.marca || 'Sin marca'}
                      {g.numero_serie ? ` · Serie ${g.numero_serie}` : ''}
                    </Text>
                    <Text style={styles.gValor}>{fmt(g.valor_estimado)}</Text>
                  </View>
                  <FaIcon name={sel ? 'check-square' : 'square'} size={20} color={sel ? '#0f766e' : COLORS.textMuted} />
                </TouchableOpacity>
              );
            })
          )}
        </View>
      )}

      {modoGarantias === 'nuevas' && (
        <View style={styles.lista}>
          {articulosNuevos.map((art, idx) => (
            <View key={idx} style={styles.artCard}>
              <View style={styles.artHead}>
                <Text style={styles.artLabel}>Articulo {idx + 1}</Text>
                {articulosNuevos.length > 1 && (
                  <TouchableOpacity onPress={() => quitarArticulo(idx)}>
                    <FaIcon name="trash" size={14} color={COLORS.danger} />
                  </TouchableOpacity>
                )}
              </View>
              <FormField
                label="Tipo (televisor, cocina...)"
                icon="box"
                value={art.tipo_articulo}
                onChangeText={(v) => actualizarArticulo(idx, 'tipo_articulo', v)}
                placeholder="Ej. Televisor"
              />
              <FormField
                label="Marca"
                icon="tag"
                value={art.marca}
                onChangeText={(v) => actualizarArticulo(idx, 'marca', v)}
                placeholder="Opcional"
              />
              <FormField
                label="Numero de serie"
                icon="barcode"
                value={art.numero_serie}
                onChangeText={(v) => actualizarArticulo(idx, 'numero_serie', v)}
                placeholder="Opcional"
              />
              <FormField
                label="Valor estimado"
                money
                icon="coins"
                keyboardType="decimal-pad"
                value={String(art.valor_estimado ?? '')}
                onChangeText={(v) => actualizarArticulo(idx, 'valor_estimado', v.replace(/[^0-9.]/g, ''))}
                placeholder="0.00"
              />
            </View>
          ))}
          <PrimaryButton title="Agregar articulo" icon="plus" onPress={agregarArticulo} color="#0891b2" />
        </View>
      )}
    </View>
  );
}

export default memo(SeccionFiadorGarantias);

const styles = StyleSheet.create({
  wrap: { marginBottom: 8 },
  fiadorHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  switchLabel: { fontSize: 13, fontWeight: '700', color: COLORS.textMuted },
  fiadorFields: { marginBottom: 4 },
  reqHint: { fontSize: 12, color: '#b45309', marginBottom: 8, fontWeight: '600' },
  sectionTitle: { fontSize: 15, fontWeight: '800', color: COLORS.text, marginBottom: 10 },
  modoRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  modoChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: COLORS.bgScreen,
    borderWidth: 2,
    borderColor: COLORS.border,
  },
  modoChipSel: { borderColor: '#0f766e', backgroundColor: '#ecfdf5' },
  modoChipDis: { opacity: 0.4 },
  modoTxt: { fontSize: 12, fontWeight: '700', color: COLORS.textMuted },
  modoTxtSel: { color: '#0f766e' },
  lista: { gap: 8 },
  hint: { fontSize: 13, color: COLORS.textMuted, fontStyle: 'italic', marginBottom: 8 },
  gCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 12,
    backgroundColor: COLORS.white,
    borderWidth: 2,
    borderColor: COLORS.border,
  },
  gCardSel: { borderColor: '#0f766e', backgroundColor: '#ecfdf5' },
  gTitulo: { fontWeight: '800', fontSize: 14 },
  gMeta: { fontSize: 12, color: COLORS.textMuted, marginTop: 2 },
  gValor: { fontSize: 13, fontWeight: '800', color: '#0f766e', marginTop: 4 },
  artCard: {
    backgroundColor: COLORS.white,
    padding: 12,
    borderRadius: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  artHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
  artLabel: { fontWeight: '800', color: '#0891b2', marginBottom: 4 },
});
