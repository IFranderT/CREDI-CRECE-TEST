import React, { useCallback, useState } from 'react';

import {

  View,

  Text,

  StyleSheet,

  ScrollView,

  RefreshControl,

} from 'react-native';

import { SafeAreaView } from 'react-native-safe-area-context';

import { useFocusEffect } from 'expo-router';

import { useAuthStore } from '../../src/store/useAuthStore';

import { RUTAS } from '../../src/utils/navigation';

import { initDB, obtenerEntregasPendientes } from '../../src/database/queries';

import BotonDocumentoCredito from '../../src/components/BotonDocumentoCredito';

import { datosMensajeDesdeEntrega } from '../../src/utils/entregaDesembolso';
import { resolverEfectivoDocumentoRenovacion } from '../../src/utils/documentoDesembolso';

import { ScreenHeader, FaIcon } from '../../src/components/ui';

import { COLORS, fmt, SHADOW } from '../../src/constants/theme';



export default function EntregasPendientesScreen() {

  const { usuario } = useAuthStore();

  const [lista, setLista] = useState([]);

  const [cargando, setCargando] = useState(true);



  const cargar = useCallback(async () => {

    if (!usuario?.id) return;

    await initDB();

    const rows = await obtenerEntregasPendientes(usuario.id);

    setLista(rows);

    setCargando(false);

  }, [usuario?.id]);



  useFocusEffect(

    useCallback(() => {

      setCargando(true);

      cargar();

    }, [cargar])

  );



  return (

    <SafeAreaView style={styles.safe}>

      <ScrollView

        contentContainerStyle={styles.content}

        refreshControl={<RefreshControl refreshing={cargando} onRefresh={cargar} />}

      >

        <ScreenHeader

          titulo="Entregas pendientes"

          subtitulo="Recibo físico y efectivo"

          backTo={RUTAS.cobradorCreditos}

        />



        <Text style={styles.info}>

          Otro cobrador registró el desembolso. Usted debe llevar el recibo físico firmado y el efectivo.

          Puede registrar el N° de recibo después y compartir el documento (WhatsApp con emojis, imagen, PDF o

          imprimir).

        </Text>



        {lista.length === 0 && !cargando ? (

          <View style={styles.empty}>

            <FaIcon name="check-circle" size={32} color={COLORS.primary} />

            <Text style={styles.emptyTxt}>No hay entregas pendientes</Text>

          </View>

        ) : (

          lista.map((row) => {

            const esRenovacion = !!row.renovacion_previa_id;

            const documento = datosMensajeDesdeEntrega(row, usuario?.nombre);

            return (

              <View key={row.prestamo_id} style={styles.card}>

                <View style={styles.cardHead}>

                  <Text style={styles.cliente}>{row.nombre_completo}</Text>

                  <View style={[styles.badge, esRenovacion ? styles.badgeRen : styles.badgeNuevo]}>

                    <Text style={styles.badgeTxt}>{esRenovacion ? 'Renovación' : 'Nuevo'}</Text>

                  </View>

                </View>

                {row.cobrador_registro_nombre ? (

                  <Text style={styles.meta}>Registrado por: {row.cobrador_registro_nombre}</Text>

                ) : null}

                <Text style={styles.linea}>
                  {(() => {
                    const ef = resolverEfectivoDocumentoRenovacion({
                      saldoAnterior: row.saldo_pendiente_anterior,
                      baseNominal: row.base_nominal ?? row.nuevo_desembolso ?? row.monto_desembolsado,
                      efectivoEntregar: row.efectivo_entregar,
                    });
                    return ef.caso === 'aporte'
                      ? `Cliente aporta: ${fmt(ef.aporteCliente)} · Entregar: ${fmt(0)}`
                      : `Efectivo a entregar: ${fmt(ef.efectivoAEntregar ?? row.efectivo_entregar ?? row.monto_desembolsado)}`;
                  })()}
                </Text>



                <BotonDocumentoCredito

                  documento={documento}

                  prestamoId={row.prestamo_id}

                  telefono={row.telefono}

                  numeroReciboFisico={row.numero_recibo_fisico || ''}

                  cobradorId={usuario?.id}

                  compact

                />

              </View>

            );

          })

        )}

      </ScrollView>

    </SafeAreaView>

  );

}



const styles = StyleSheet.create({

  safe: { flex: 1, backgroundColor: COLORS.bg },

  content: { padding: 16, paddingBottom: 40 },

  info: { fontSize: 13, color: COLORS.textMuted, lineHeight: 20, marginBottom: 16 },

  empty: { alignItems: 'center', marginTop: 48, gap: 12 },

  emptyTxt: { fontSize: 15, color: COLORS.textMuted, fontWeight: '600' },

  card: {

    backgroundColor: COLORS.white,

    borderRadius: 16,

    padding: 16,

    marginBottom: 14,

    borderWidth: 1,

    borderColor: COLORS.border,

    ...SHADOW,

  },

  cardHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8, marginBottom: 8 },

  cliente: { fontSize: 16, fontWeight: '800', color: COLORS.text, flex: 1 },

  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12 },

  badgeRen: { backgroundColor: '#ffedd5' },

  badgeNuevo: { backgroundColor: '#dbeafe' },

  badgeTxt: { fontSize: 10, fontWeight: '800', color: COLORS.text },

  meta: { fontSize: 12, color: COLORS.textMuted, marginBottom: 6 },

  linea: { fontSize: 13, color: COLORS.text, fontWeight: '600', marginBottom: 8 },

});

