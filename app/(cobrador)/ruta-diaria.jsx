import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Alert,
  FlatList,
  ScrollView,
  StatusBar,
  RefreshControl,
  ActivityIndicator,
  TextInput,
  InteractionManager,
  Modal,
  PanResponder,
  Dimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect } from 'expo-router';
import { useAuthStore } from '../../src/store/useAuthStore';
import { esAdminCampo as checkAdminCampo } from '../../src/utils/rolOperativo';
import { usePermiso } from '../../src/hooks/usePermiso';
import { useTabScreenInsets } from '../../src/hooks/useTabScreenInsets';
import { useSyncStore } from '../../src/store/useSyncStore';
import {
  initDB,
  registrarPagoOffline,
  registrarGestionNoPago,
  obtenerAgendaHoy,
  obtenerEstadoVisitasHoy,
  obtenerRecibosVisitasHoy,
  obtenerEstadoCierreHoy,
  obtenerResumenCobroPrestamo,
  obtenerMapaPrestamosPorIds,
  obtenerResumenCajaHoy,
  obtenerResumenCajaHoyRapido,
  buscarClientesCobroFueraDia,
  agregarVisitaAdicionalDia,
  obtenerPagoSyncConfirmado,
} from '../../src/database/queries';
import { diaCobroHoy, debeSugerirCobroHoy, hoyCalendarioISO } from '../../src/utils/diasCobro';
import { montoCobroDelDia, cuotaDesdeFilaAgenda } from '../../src/utils/cuotasCalendario';
import { capMontoAlSaldo } from '../../src/utils/finanzas';
import { formatearFechaNI, prestamoEstaVencido } from '../../src/utils/prestamoFechas';
import { calcularVencimientoRecibo } from '../../src/utils/reciboVencimiento';
import { AppTopBar } from '../../src/components/BrandLogo';
import {
  codigoCliente,
  formatearBusquedaClienteInput,
  coincideBusquedaCliente,
} from '../../src/utils/cliente';
import VistaDualNav from '../../src/components/VistaDualNav';
import {
  sincronizarCobrador,
  contarPendientesCobrador,
  pushPendientesConReintento,
  contarPendientesPagos,
  listarDetallePagosPendientes,
  diagnosticarPagosPendientes,
  reportarErrorCobro,
  descargarRutaDelDia,
} from '../../src/services/cobradorEngine';
import { useDatosCobrador } from '../../src/hooks/useDatosCobrador';
import { useSyncTiempoReal } from '../../src/hooks/useSyncTiempoReal';
import { obtenerGpsCampo, resolverGpsParaCobro } from '../../src/utils/geolocalizacion';
import { getGpsCacheCobrador } from '../../src/utils/gpsCacheCobrador';
import { fmtHoraSolo, fmtMinutosEntre } from '../../src/utils/fechasNav';
import { aplicarEventoVisitaAgenda } from '../../src/utils/tiemposVisita';
import { esLiquidadoEnCuadricula } from '../../src/utils/visitaEtiquetas';
import { abrirNavegacionCliente, clienteTieneUbicacion } from '../../src/utils/navegacion';
import BotonWhatsApp from '../../src/components/BotonWhatsApp';
import ModalCobro from '../../src/components/ModalCobro';
import BannerCajaCerrada from '../../src/components/BannerCajaCerrada';
import { BannerDescargaRuta } from '../../src/components/BannerDescargaRuta';
import { PrimaryButton, FaIcon } from '../../src/components/ui';
import { COLORS, SHADOW, fmt } from '../../src/constants/theme';
import { armarReciboConVencimiento } from '../../src/utils/reciboVencimiento';
import {
  adminCampoCargarAgenda,
  adminCampoResumenCobro,
  adminCampoRegistrarPago,
  adminCampoRegistrarGestion,
  adminCampoBuscarClientes,
  mapAgendaAdminCampo,
} from '../../src/services/adminCampoCloud';

const MOTIVOS_NO_PAGO = [
  { id: 'no_casa', label: 'No estaba en casa', icon: 'home', color: '#b45309', bg: '#fffbeb' },
  { id: 'promesa', label: 'Promesa de pago', icon: 'handshake', color: '#1d4ed8', bg: '#eff6ff' },
  { id: 'negativa', label: 'Negativa a pagar', icon: 'ban', color: '#b91c1c', bg: '#fef2f2' },
];

function dedupeVisitas(items) {
  const map = new Map();
  for (const item of items) {
    const key = item.prestamo_id || item.cuota_id;
    if (!key || map.has(key)) continue;
    map.set(key, item);
  }
  return Array.from(map.values());
}

const visitaKey = (item) => item.prestamo_id || item.cliente_id;

const visitaGestionada = (item, estados) => {
  const key = visitaKey(item);
  const est =
    estados[key] ||
    item.estado_visita ||
    (item.tipo_visita === 'liquidado' || item.tipo_visita === 'cobrado' ? 'cobrado' : 'pendiente');
  return est === 'cobrado' || est === 'cobrado_admin' || est === 'no_pago';
};

const visitaPendienteSugeridaHoy = (item, prestamosPorId, hoy) => {
  if (visitaGestionada(item, {})) return false;
  if (item.adicional_dia) return true;
  if (String(item.etiqueta_visita || '').toLowerCase().includes('extra')) return true;
  const info = {
    fecha_desembolso: item.fecha_desembolso || prestamosPorId[item.prestamo_id]?.fecha_desembolso,
    dias_de_cobro: item.dias_de_cobro || prestamosPorId[item.prestamo_id]?.dias_de_cobro,
  };
  if (!info.dias_de_cobro && !info.fecha_desembolso) return true;
  return debeSugerirCobroHoy(info, hoy);
};

const FILTROS = [
  { id: 'todos', label: 'Todos' },
  { id: 'pendiente', label: 'Pendientes' },
  { id: 'cobrado', label: 'Cobrados' },
  { id: 'liquidado', label: 'Liquidados' },
  { id: 'no_pago', label: 'No pago' },
];

const STORAGE_ALCANCE_CAMPO = 'admin_campo_alcance';

function datosContratoVisita(item, prestamoExtra) {
  return {
    fecha_desembolso: item.fecha_desembolso ?? prestamoExtra?.fecha_desembolso,
    plazo_semanas: item.plazo_semanas ?? prestamoExtra?.plazo_semanas,
    dias_de_cobro: item.dias_de_cobro ?? prestamoExtra?.dias_de_cobro,
    periodicidad: item.periodicidad ?? prestamoExtra?.periodicidad,
    tipo_frecuencia: item.tipo_frecuencia ?? prestamoExtra?.tipo_frecuencia
      ?? item.periodicidad ?? prestamoExtra?.periodicidad,
  };
}

function fechaVencimientoVisita(item, prestamoExtra) {
  const cached = item.fecha_vencimiento ?? prestamoExtra?.fecha_vencimiento;
  if (cached) return cached;
  return calcularVencimientoRecibo(null, item, prestamoExtra);
}

function prestamoVencido(item, prestamoExtra) {
  const c = datosContratoVisita(item, prestamoExtra);
  if (!c.fecha_desembolso || c.plazo_semanas == null || c.plazo_semanas === '') return false;
  return prestamoEstaVencido(c);
}

function montoVisita(item, recibo, estados) {
  const key = visitaKey(item);
  const cobrado =
    item.tipo_visita === 'liquidado' ||
    item.tipo_visita === 'cobrado' ||
    estados[key] === 'cobrado' ||
    estados[key] === 'cobrado_admin';
  if (cobrado && recibo?.monto != null) return Number(recibo.monto);
  if (item.tipo_visita === 'liquidado' || item.tipo_visita === 'cobrado') {
    return Number(item.monto_pagado || item.monto_programado || 0);
  }
  const saldo = Math.max(0, Number(item.saldo_pendiente || 0));
  const prestamoLike = {
    cuota_semanal_base: item.cuota_semanal_base,
    dias_de_cobro: item.dias_de_cobro,
    saldo_pendiente: saldo,
  };
  const cuotaId = String(item.cuota_id || '');
  const cuotaLike =
    cuotaId && !cuotaId.startsWith('visita-') && !cuotaId.startsWith('pago-')
      ? cuotaDesdeFilaAgenda(item)
      : null;
  const montoRaw = montoCobroDelDia(cuotaLike, prestamoLike);
  return capMontoAlSaldo(montoRaw, saldo);
}

function saldoVisita(item, recibo) {
  if (recibo?.saldoRestante != null) return Number(recibo.saldoRestante);
  return Number(item.saldo_pendiente || 0);
}

function ProgressRuta({ completadas, total }) {
  const pct = total ? Math.round((completadas / total) * 100) : 0;
  return (
    <View style={styles.progressWrap}>
      <View style={styles.progressHead}>
        <Text style={styles.progressTitle}>Avance del dia</Text>
        <Text style={styles.progressPct}>{completadas}/{total} ({pct}%)</Text>
      </View>
      <View style={styles.progressBar}>
        <View style={[styles.progressFill, { width: `${pct}%` }]} />
      </View>
    </View>
  );
}

function BannerRecaudadoHoy({ monto, transacciones, pendienteSync }) {
  const n = Number(transacciones || 0);
  return (
    <View style={styles.recaudadoBanner}>
      <View style={styles.recaudadoIconWrap}>
        <FaIcon name="hand-holding-usd" size={20} color="#0f766e" />
      </View>
      <View style={styles.recaudadoInfo}>
        <Text style={styles.recaudadoLbl}>Recaudado hoy</Text>
        <Text style={styles.recaudadoMeta}>
          {n} {n === 1 ? 'abono' : 'abonos'}
          {pendienteSync ? ' · por sincronizar' : ''}
        </Text>
      </View>
      <Text style={styles.recaudadoMonto} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
        {fmt(monto)}
      </Text>
    </View>
  );
}

const VisitaRutaRow = React.memo(
  function VisitaRutaRow({
    item,
    estado,
    recibo,
    reciboData,
    expanded,
    busy,
    esAdminCampo,
    puedeCobrar,
    puedeNoPago,
    onCobrar,
    onNoPago,
    onToggleComprobante,
    onReportar,
    onReintentarSync,
    prestamoExtra,
  }) {
    const key = visitaKey(item);
    const monto = montoVisita(item, recibo, { [key]: estado });
    const saldo = saldoVisita(item, recibo);
    const esLiquidado = esLiquidadoEnCuadricula(item, recibo);
    const hecho = esLiquidado || (estado !== 'pendiente' && estado);
    const badge = (() => {
      if (esLiquidado) {
        return { txt: 'Liquidado', bg: '#dbeafe', color: '#1d4ed8' };
      }
      if (estado === 'cobrado_admin') {
        return {
          txt: esAdminCampo ? 'Cobrado (usted)' : 'Cobrado por administrador',
          bg: '#dbeafe',
          color: '#1d4ed8',
        };
      }
      if (estado === 'cobrado') return { txt: 'Cobrado', bg: COLORS.successBg, color: COLORS.success };
      if (estado === 'no_pago') return { txt: 'No pago', bg: COLORS.dangerBg, color: COLORS.danger };
      return { txt: 'Pendiente', bg: '#f1f5f9', color: COLORS.textMuted };
    })();
    const vencido = !hecho && prestamoVencido(item, prestamoExtra);
    const fechaVence = fechaVencimientoVisita(item, prestamoExtra);
    const venceLabel = fechaVence ? formatearFechaNI(fechaVence) : null;
    const cobrado = esLiquidado || estado === 'cobrado' || estado === 'cobrado_admin';
    const cardStyle =
      estado === 'cobrado' || estado === 'cobrado_admin'
        ? styles.cardCobrado
        : estado === 'no_pago'
          ? styles.cardNoPago
          : null;

    return (
      <View style={[styles.card, cardStyle]}>
        <View style={styles.cardHead}>
          <View style={styles.cardInfo}>
            <Text style={styles.cliente} numberOfLines={1}>
              {item.nombre_completo}
            </Text>
            {codigoCliente(item) || item.cedula ? (
              <Text style={styles.meta} numberOfLines={1}>
                {[codigoCliente(item), item.cedula].filter(Boolean).join(' · ')}
              </Text>
            ) : null}
            <View style={styles.badgeRow}>
              {vencido ? (
                <View style={[styles.badge, styles.badgeVencido]}>
                  <Text style={[styles.badgeTxt, styles.badgeVencidoTxt]}>Vencido</Text>
                </View>
              ) : null}
              {item.toca_hoy && !item.fuera_de_dia && estado === 'pendiente' ? (
                <View style={[styles.badge, styles.badgeTocaHoy]}>
                  <Text style={[styles.badgeTxt, styles.badgeTocaHoyTxt]}>Toca hoy</Text>
                </View>
              ) : null}
              {(item.fuera_de_dia ||
                String(item.etiqueta_visita || '').toLowerCase().includes('fuera')) && (
                <View style={[styles.badge, styles.badgeFueraDia]}>
                  <Text style={[styles.badgeTxt, styles.badgeFueraDiaTxt]}>Fuera de día</Text>
                </View>
              )}
              <View style={[styles.badge, { backgroundColor: badge.bg }]}>
                <Text style={[styles.badgeTxt, { color: badge.color }]}>{badge.txt}</Text>
              </View>
            </View>
            {esAdminCampo && item.cobrador_asignado ? (
              <Text style={styles.cobradorAsig} numberOfLines={1}>
                Cobrador: {item.cobrador_asignado}
              </Text>
            ) : null}
            {!esAdminCampo && estado === 'cobrado_admin' ? (
              <Text style={styles.cobradorAsig}>Cobrado por administrador — no volver a cobrar</Text>
            ) : null}
            {item.direccion ? (
              <Text style={styles.direccion} numberOfLines={1}>{item.direccion}</Text>
            ) : null}
            <View style={styles.metaFinRow}>
              <Text style={styles.saldo}>Saldo: {fmt(saldo)}</Text>
              {venceLabel ? (
                <Text
                  style={[styles.vence, vencido && styles.venceDanger]}
                  numberOfLines={1}
                >
                  Vence: {venceLabel}
                </Text>
              ) : null}
            </View>
            {hecho && item.fecha_evento ? (
              <Text style={styles.horaCobro}>
                {fmtHoraSolo(item.fecha_evento)}
                {item.minutos_desde_anterior != null
                  ? ` · +${fmtMinutosEntre(item.minutos_desde_anterior)} desde anterior`
                  : item.orden_cronologico === 1
                    ? ' · 1.ª visita del día'
                    : ''}
              </Text>
            ) : null}
          </View>
          <Text style={styles.monto}>{fmt(monto)}</Text>
        </View>

        <View style={styles.accionesGrid}>
          {clienteTieneUbicacion(item) && (
            <TouchableOpacity style={styles.btnMaps} onPress={() => abrirNavegacionCliente(item)}>
              <FaIcon name="directions" size={13} color="#1d4ed8" />
              <Text style={styles.btnMapsTxt}>Maps</Text>
            </TouchableOpacity>
          )}
          {puedeCobrar && !hecho && (
            <TouchableOpacity
              style={[styles.btnCobrar, busy && { opacity: 0.6 }]}
              onPress={() => onCobrar(item)}
              disabled={busy}
            >
              <FaIcon name="check-circle" size={13} color="#fff" />
              <Text style={styles.btnCobrarTxt}>Cobrar</Text>
            </TouchableOpacity>
          )}
          {puedeNoPago && !hecho && (
            <TouchableOpacity style={styles.btnNoPago} onPress={() => onNoPago(item)} disabled={busy}>
              <FaIcon name="times-circle" size={13} color={COLORS.danger} />
              <Text style={styles.btnNoPagoTxt}>No pago</Text>
            </TouchableOpacity>
          )}
          {cobrado && recibo ? (
            <>
              <TouchableOpacity style={styles.btnComprobante} onPress={() => onToggleComprobante(key)}>
                <FaIcon name="receipt" size={13} color="#0f766e" />
                <Text style={styles.btnComprobanteTxt} numberOfLines={1}>
                  {expanded ? 'Ocultar' : 'Comprobante'}
                </Text>
              </TouchableOpacity>
              {!esLiquidado && (
                <TouchableOpacity
                  style={styles.btnReporteIcono}
                  onPress={() => onReportar(item)}
                  accessibilityLabel="Reportar error"
                >
                  <FaIcon name="flag" size={14} color="#b45309" />
                </TouchableOpacity>
              )}
            </>
          ) : null}
        </View>

        {expanded && reciboData ? (
          <View style={styles.reciboWrap}>
            <BotonWhatsApp
              reciboData={reciboData}
              compact
              requiereSyncNube
              onReintentarSync={onReintentarSync}
            />
          </View>
        ) : null}
      </View>
    );
  },
  (a, b) =>
    a.item === b.item &&
    a.estado === b.estado &&
    a.recibo === b.recibo &&
    a.reciboData === b.reciboData &&
    a.expanded === b.expanded &&
    a.busy === b.busy &&
    a.esAdminCampo === b.esAdminCampo &&
    a.puedeCobrar === b.puedeCobrar &&
    a.puedeNoPago === b.puedeNoPago &&
    a.onReintentarSync === b.onReintentarSync
);

export default function RutaDiariaScreen() {
  const { usuario, cerrarSesion, rol } = useAuthStore();
  const esAdminCampo = checkAdminCampo(rol);
  const { scrollPaddingBottom } = useTabScreenInsets(24);
  const puedeCierre = usePermiso('cierre_caja');
  const puedeCobrar = usePermiso('cobros');
  const puedeNoPago = usePermiso('no_pago');
  const {
    pendientes,
    sincronizando,
    descargandoRuta,
    descargaRutaEtapa,
    rutaDesactualizada,
    setPendientes,
  } = useSyncStore();
  const setCobroActivo = useSyncStore((s) => s.setCobroActivo);
  const [agenda, setAgenda] = useState([]);
  const [estados, setEstados] = useState({});
  const [recibosHoy, setRecibosHoy] = useState({});
  const recibosHoyRef = useRef({});
  useEffect(() => {
    recibosHoyRef.current = recibosHoy;
  }, [recibosHoy]);
  const [prestamosPorId, setPrestamosPorId] = useState({});
  const [reciboExpandido, setReciboExpandido] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [refrescando, setRefrescando] = useState(false);
  const [procesandoId, setProcesandoId] = useState(null);
  const [cobroItem, setCobroItem] = useState(null);
  const [modalFueraDia, setModalFueraDia] = useState(false);
  const [busquedaFuera, setBusquedaFuera] = useState('');
  const [resultadosFuera, setResultadosFuera] = useState([]);
  const [cargandoFuera, setCargandoFuera] = useState(false);
  /** prestamo_id agregados a la lista del día mientras el modal está abierto */
  const [agregadosFueraIds, setAgregadosFueraIds] = useState(() => new Set());
  const [agregandoPrestamoId, setAgregandoPrestamoId] = useState(null);
  const [itemNoPago, setItemNoPago] = useState(null);
  const [filtro, setFiltro] = useState('todos');
  const [busqueda, setBusqueda] = useState('');
  const [alcanceCampo, setAlcanceCampo] = useState('todos');
  const [cierreHoy, setCierreHoy] = useState(null);
  const [recaudadoHoy, setRecaudadoHoy] = useState({
    monto: 0,
    transacciones: 0,
    pendienteSync: false,
  });
  const pushSyncRef = useRef(false);
  const pushAgainRef = useRef(false);
  const syncDeferTimerRef = useRef(null);
  const reconciliarRecaudadoTimerRef = useRef(null);
  const listaRef = useRef(null);
  const busquedaInputRef = useRef(null);
  /** Y del bloque de búsqueda dentro del ListHeader (no offset 0: el input quedaría bajo el encabezado). */
  const busquedaScrollOffsetRef = useRef(0);
  /** Texto inicial al abrir modal «Cobrar otro cliente». */
  const busquedaFueraInicialRef = useRef('');
  const reciboExpandidoRef = useRef(null);
  const [mantenerPosicionLista, setMantenerPosicionLista] = useState(true);
  const fabInit = useMemo(() => {
    const { width, height } = Dimensions.get('window');
    // Abajo a la derecha: no tapar «Cobrar otro cliente» ni otros botones del encabezado.
    return { x: width - 68, y: height - 180 };
  }, []);
  const fabPosRef = useRef({ ...fabInit });
  const [fabPos, setFabPos] = useState(fabInit);
  const fabDraggingRef = useRef(false);
  const fabStartRef = useRef({ ...fabInit });
  /** Evita que scroll programático a offset 0 dispare pull-to-refresh / descarga. */
  const ignoreRefreshRef = useRef(false);
  const [refreshHabilitado, setRefreshHabilitado] = useState(true);

  const conRefreshBloqueado = useCallback((fn) => {
    ignoreRefreshRef.current = true;
    setRefreshHabilitado(false);
    setMantenerPosicionLista(false);
    try {
      fn();
    } finally {
      setTimeout(() => {
        setMantenerPosicionLista(true);
        ignoreRefreshRef.current = false;
        setRefreshHabilitado(true);
      }, 900);
    }
  }, []);

  const scrollABusqueda = useCallback((animated = true) => {
    const offset = Math.max(0, busquedaScrollOffsetRef.current - 16);
    listaRef.current?.scrollToOffset({ offset, animated });
  }, []);

  const irArribaLista = useCallback(() => {
    conRefreshBloqueado(() => {
      requestAnimationFrame(() => {
        listaRef.current?.scrollToOffset({ offset: 1, animated: false });
        setTimeout(() => {
          listaRef.current?.scrollToOffset({ offset: 1, animated: false });
        }, 80);
      });
    });
  }, [conRefreshBloqueado]);

  const irABuscar = useCallback(() => {
    conRefreshBloqueado(() => {
      scrollABusqueda(true);
      setTimeout(() => {
        scrollABusqueda(false);
        busquedaInputRef.current?.focus?.();
      }, 380);
    });
  }, [conRefreshBloqueado, scrollABusqueda]);

  const fabPan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 8 || Math.abs(g.dy) > 8,
        onPanResponderGrant: () => {
          fabDraggingRef.current = false;
          fabStartRef.current = { ...fabPosRef.current };
        },
        onPanResponderMove: (_, g) => {
          if (Math.abs(g.dx) > 8 || Math.abs(g.dy) > 8) fabDraggingRef.current = true;
          const { width, height } = Dimensions.get('window');
          const next = {
            x: Math.max(8, Math.min(width - 56, fabStartRef.current.x + g.dx)),
            y: Math.max(48, Math.min(height - 120, fabStartRef.current.y + g.dy)),
          };
          setFabPos(next);
        },
        onPanResponderRelease: (_, g) => {
          const { width, height } = Dimensions.get('window');
          const next = {
            x: Math.max(8, Math.min(width - 56, fabStartRef.current.x + g.dx)),
            y: Math.max(48, Math.min(height - 120, fabStartRef.current.y + g.dy)),
          };
          fabPosRef.current = next;
          setFabPos(next);
          fabDraggingRef.current = false;
        },
      }),
    []
  );

  /** Tras cobro: clave a la que hay que llevar el scroll (una sola vez). */
  const scrollTrasCobroKeyRef = useRef(null);

  const aplicarResumenRecaudado = useCallback((r) => {
    setRecaudadoHoy({
      monto: Number(r.monto_recaudado ?? r.monto_confirmado ?? r.monto_total ?? 0),
      transacciones: Number(r.transacciones_cobros_hoy ?? r.transacciones_confirmadas ?? r.transacciones ?? 0),
      pendienteSync: Boolean(r.desalineado) || Number(r.pendientes_sync_total || r.pendientes_sync_hoy || 0) > 0,
    });
  }, []);

  const refrescarRecaudadoHoy = useCallback(
    async ({ completo = false } = {}) => {
      if (!usuario?.id) return;
      try {
        // Admin modo campo: cobros van a nube con su id; arqueo igual vía resumen de caja.
        if (!completo && !esAdminCampo) {
          const r = await obtenerResumenCajaHoyRapido(usuario.id);
          aplicarResumenRecaudado(r);
          return;
        }
        const r = await obtenerResumenCajaHoy(usuario.id, { reconciliarOnline: true });
        aplicarResumenRecaudado(r);
      } catch (e) {
        console.warn('[ruta recaudado]', e?.message || e);
      }
    },
    [usuario?.id, esAdminCampo, aplicarResumenRecaudado]
  );

  const programarReconciliacionRecaudado = useCallback(() => {
    if (reconciliarRecaudadoTimerRef.current) clearTimeout(reconciliarRecaudadoTimerRef.current);
    reconciliarRecaudadoTimerRef.current = setTimeout(() => {
      reconciliarRecaudadoTimerRef.current = null;
      void refrescarRecaudadoHoy({ completo: true });
    }, 10000);
  }, [refrescarRecaudadoHoy]);

  useEffect(() => {
    if (!esAdminCampo) return;
    AsyncStorage.getItem(STORAGE_ALCANCE_CAMPO).then((v) => {
      if (v === 'ruta' || v === 'todos') setAlcanceCampo(v);
    });
  }, [esAdminCampo]);

  const cambiarAlcanceCampo = useCallback(async (nuevo) => {
    setAlcanceCampo(nuevo);
    await AsyncStorage.setItem(STORAGE_ALCANCE_CAMPO, nuevo);
  }, []);

  const refrescarGpsSilencioso = useCallback(async () => {
    await obtenerGpsCampo(getGpsCacheCobrador());
  }, []);

  const visitas = useMemo(() => {
    const hoy = hoyCalendarioISO();
    const unicas = dedupeVisitas(agenda);
    return unicas.filter((item) => {
      if (visitaGestionada(item, estados)) return true;
      return visitaPendienteSugeridaHoy(item, prestamosPorId, hoy);
    });
  }, [agenda, prestamosPorId, estados]);

  const visitasFiltradas = useMemo(() => {
    const list = visitas.filter((item) => {
      const key = visitaKey(item);
      const est = estados[key] || item.estado_visita || (item.tipo_visita === 'liquidado' ? 'cobrado' : 'pendiente');
      if (filtro === 'liquidado') {
        if (!esLiquidadoEnCuadricula(item, recibosHoy[visitaKey(item)])) return false;
      }
      if (filtro === 'pendiente' && est !== 'pendiente') return false;
      if (filtro === 'cobrado' && est !== 'cobrado' && est !== 'cobrado_admin') return false;
      if (filtro === 'no_pago' && est !== 'no_pago') return false;
      if (!coincideBusquedaCliente(item, busqueda)) return false;
      return true;
    });
    // Tras cobro: el comprobante va arriba para no perderlo en el scroll.
    if (reciboExpandido) {
      const i = list.findIndex((v) => visitaKey(v) === reciboExpandido);
      if (i > 0) {
        const copy = list.slice();
        const [row] = copy.splice(i, 1);
        copy.unshift(row);
        return copy;
      }
    }
    return list;
  }, [visitas, estados, filtro, busqueda, recibosHoy, reciboExpandido]);

  // Tras cobro: scroll al comprobante (filtro pendiente / fuera de día).
  useEffect(() => {
    reciboExpandidoRef.current = reciboExpandido;
  }, [reciboExpandido]);

  useEffect(() => {
    const key = scrollTrasCobroKeyRef.current;
    if (!key || !reciboExpandido || reciboExpandido !== key) return;
    if (!visitasFiltradas?.length) return;
    const idx = visitasFiltradas.findIndex((v) => visitaKey(v) === key);
    if (idx < 0) return;

    setMantenerPosicionLista(false);
    const scroll = () => {
      InteractionManager.runAfterInteractions(() => {
        try {
          if (idx === 0) {
            listaRef.current?.scrollToOffset({ offset: 0, animated: true });
          } else {
            listaRef.current?.scrollToIndex({
              index: idx,
              animated: true,
              viewPosition: 0,
            });
          }
        } catch {
          listaRef.current?.scrollToOffset({ offset: 0, animated: true });
        }
      });
    };
    const t1 = setTimeout(scroll, 80);
    const t2 = setTimeout(scroll, 420);
    const t3 = setTimeout(() => {
      scrollTrasCobroKeyRef.current = null;
      setMantenerPosicionLista(true);
    }, 900);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
    };
  }, [reciboExpandido, visitasFiltradas, filtro]);

  const proximoPendiente = useMemo(
    () =>
      [...visitas]
        .filter((v) => {
          const e = estados[visitaKey(v)];
          return !e || e === 'pendiente';
        })
        .sort((a, b) => (a.orden_visita ?? 999) - (b.orden_visita ?? 999))[0] || null,
    [visitas, estados]
  );
  const completadas = useMemo(
    () => visitas.filter((v) => visitaGestionada(v, estados)).length,
    [visitas, estados]
  );
  const totalVisitas = visitas.length;

  const refrescarEstadoCaja = useCallback(async () => {
    if (!usuario?.id || esAdminCampo || !puedeCierre) {
      setCierreHoy(null);
      return;
    }
    try {
      const estado = await obtenerEstadoCierreHoy(usuario.id);
      setCierreHoy(estado.ya_cerrado ? estado.cierre : null);
    } catch (e) {
      console.warn('[ruta cierre]', e?.message || e);
    }
  }, [usuario?.id, esAdminCampo, puedeCierre]);

  const cargarAgendaLocal = useCallback(async () => {
    if (esAdminCampo) {
      const res = await adminCampoCargarAgenda({
        adminId: usuario?.id,
        alcance: alcanceCampo,
      });
      if (!res.success) {
        setCargando(false);
        if (res.offline) {
          Alert.alert(
            'Sin conexion',
            res.message || 'El administrador trabaja en la nube. Conecte internet y el servidor.'
          );
        } else {
          Alert.alert('Error', res.message || 'No se pudo cargar la agenda desde TiDB');
        }
        return;
      }
      const { agenda, estados, recibos, prestamosPorId: mapPrestamos } = mapAgendaAdminCampo(res);
      setAgenda(agenda);
      setEstados(estados);
      setRecibosHoy(recibos);
      setPrestamosPorId(mapPrestamos || {});
      setPendientes(0);
      setCierreHoy(null);
      const totalAdmin = Object.values(recibos).reduce((s, row) => s + Number(row?.monto || 0), 0);
      setRecaudadoHoy({
        monto: totalAdmin,
        transacciones: Object.keys(recibos).length,
        pendienteSync: false,
      });
      setCargando(false);
      return;
    }

    const items = await obtenerAgendaHoy(usuario?.id);
    const unicas = dedupeVisitas(items);
    const ids = unicas.map((v) => v.prestamo_id).filter(Boolean);
    const [est, recibosRaw, mapPrestamosDb] = await Promise.all([
      obtenerEstadoVisitasHoy(usuario?.id, ids),
      obtenerRecibosVisitasHoy(usuario?.id, ids),
      obtenerMapaPrestamosPorIds(ids),
    ]);
    const recibos = {};
    for (const [id, row] of Object.entries(recibosRaw)) {
      recibos[id] = armarReciboConVencimiento(row);
    }
    for (const item of unicas) {
      if (item.prestamo_id) {
        const prev = est[item.prestamo_id];
        if (prev && prev !== 'pendiente') {
          /* mantener cobrado / no_pago de obtenerEstadoVisitasHoy */
        } else if (item.estado_visita && item.estado_visita !== 'pendiente') {
          est[item.prestamo_id] = item.estado_visita;
        } else if (item.tipo_visita === 'liquidado') {
          est[item.prestamo_id] = 'cobrado';
        }
      }
    }
    const mapPrestamos = { ...mapPrestamosDb };
    for (const item of unicas) {
      if (!item.prestamo_id) continue;
      const merged = {
        fecha_desembolso:
          mapPrestamosDb[item.prestamo_id]?.fecha_desembolso ?? item.fecha_desembolso,
        dias_de_cobro: mapPrestamosDb[item.prestamo_id]?.dias_de_cobro ?? item.dias_de_cobro,
        plazo_semanas: mapPrestamosDb[item.prestamo_id]?.plazo_semanas ?? item.plazo_semanas,
        periodicidad: mapPrestamosDb[item.prestamo_id]?.periodicidad ?? item.periodicidad,
        saldo_pendiente:
          mapPrestamosDb[item.prestamo_id]?.saldo_pendiente ?? item.saldo_pendiente,
        cuota_semanal_base:
          mapPrestamosDb[item.prestamo_id]?.cuota_semanal_base ?? item.cuota_semanal_base,
      };
      // Una sola vez por préstamo: evita recalcular agenda en cada render de tarjeta.
      merged.fecha_vencimiento =
        mapPrestamosDb[item.prestamo_id]?.fecha_vencimiento ||
        calcularVencimientoRecibo(null, item, merged);
      mapPrestamos[item.prestamo_id] = merged;
    }
    setAgenda(unicas);
    setEstados(est);
    setRecibosHoy(recibos);
    setPrestamosPorId(mapPrestamos);
    setCargando(false);

    void (async () => {
      try {
        setPendientes(await contarPendientesCobrador(usuario?.id));
      } catch (_) {
        /* offline */
      }
      await Promise.all([refrescarEstadoCaja(), refrescarRecaudadoHoy()]);
    })();
  }, [usuario?.id, esAdminCampo, alcanceCampo, setPendientes, refrescarEstadoCaja, refrescarRecaudadoHoy]);

  useEffect(() => {
    if (!esAdminCampo) return;
    setCargando(true);
    void cargarAgendaLocal();
  }, [alcanceCampo, esAdminCampo, cargarAgendaLocal]);

  const syncEnBackground = useCallback(() => {
    void contarPendientesCobrador(usuario?.id)
      .then(setPendientes)
      .catch(() => {});

    if (useSyncStore.getState().cobroActivo) {
      pushAgainRef.current = true;
      return;
    }

    if (pushSyncRef.current) {
      pushAgainRef.current = true;
      return;
    }

    const ejecutar = async () => {
      if (useSyncStore.getState().cobroActivo) {
        pushAgainRef.current = true;
        return;
      }
      pushSyncRef.current = true;
      try {
        do {
          pushAgainRef.current = false;
          if (esAdminCampo) {
            await cargarAgendaLocal();
            break;
          }
          const pend = await contarPendientesCobrador(usuario?.id);
          setPendientes(pend);
          if (pend > 0) {
            // No invalidar health aquí: evita doble /health; el push fuerza sonda si hace falta.
            const res = await pushPendientesConReintento(usuario?.id, {
              silencioso: true,
              maxIntentos: 10,
              soloOperativo: true,
              // Tras cobro: subir ya; reconciliación pesada queda al sync periódico.
              omitirRecuperacion: true,
            });
            setPendientes(await contarPendientesCobrador(usuario?.id));
            // Habilitar comprobante al confirmar is_synced (sin esperar al poll).
            try {
              const prev = recibosHoyRef.current || {};
              let changed = false;
              const next = { ...prev };
              for (const key of Object.keys(prev)) {
                const rec = prev[key];
                if (!rec || rec.cloudConfirmed === true || Number(rec.is_synced) === 1) continue;
                const pagoId = rec.pagoId || rec.pago_id || rec.id;
                if (!pagoId) continue;
                if (await obtenerPagoSyncConfirmado(pagoId)) {
                  next[key] = { ...rec, is_synced: 1, cloudConfirmed: true };
                  changed = true;
                }
              }
              if (changed) setRecibosHoy(next);
            } catch {
              /* BotonWhatsApp sigue haciendo poll de respaldo */
            }
            const necesitaRecarga =
              (res.conflictosPago || 0) > 0 ||
              (res.anulaciones || 0) > 0 ||
              (res.saldoExcedido || 0) > 0;
            if (necesitaRecarga) {
              await cargarAgendaLocal();
            } else if (!res.offline && res.error) {
              console.warn('[sync cobro]', res.error);
            }
          }
          await Promise.all([refrescarEstadoCaja(), refrescarRecaudadoHoy()]);
        } while (pushAgainRef.current);
      } catch (e) {
        console.warn('[sync cobro]', e?.message || e);
      } finally {
        pushSyncRef.current = false;
      }
    };

    // Tras cobrar: subir pronto (antes 2.5s). Prioridad push; no descargar con pendientes.
    if (syncDeferTimerRef.current) clearTimeout(syncDeferTimerRef.current);
    syncDeferTimerRef.current = setTimeout(() => {
      syncDeferTimerRef.current = null;
      InteractionManager.runAfterInteractions(() => {
        void ejecutar();
      });
    }, 400);
  }, [usuario?.id, esAdminCampo, setPendientes, cargarAgendaLocal, refrescarEstadoCaja, refrescarRecaudadoHoy]);

  const { actualizar } = useDatosCobrador(usuario?.id, cargarAgendaLocal, {
    forzarAlEnfocar: false,
    soloNube: esAdminCampo,
    syncEnFocus: false,
    minIntervalMs: 120000,
  });

  const cargarAgenda = useCallback(async () => {
    if (ignoreRefreshRef.current) return;
    setRefrescando(true);
    try {
      await actualizar({ forzar: true });
    } finally {
      setRefrescando(false);
    }
  }, [actualizar]);

  const onPullRefresh = useCallback(() => {
    if (ignoreRefreshRef.current || refrescando) return;
    void cargarAgenda();
  }, [cargarAgenda, refrescando]);

  const cargarAgendaLocalSeguro = useCallback(async () => {
    // No recargar lista mientras se ve el comprobante (evita perder el scroll).
    if (reciboExpandidoRef.current || scrollTrasCobroKeyRef.current) return;
    return cargarAgendaLocal();
  }, [cargarAgendaLocal]);

  useSyncTiempoReal(cargarAgendaLocalSeguro, { habilitado: !esAdminCampo, recargarAlTerminar: true });

  useFocusEffect(
    useCallback(() => {
      void refrescarGpsSilencioso();
      const t = setTimeout(() => {
        void Promise.all([refrescarEstadoCaja(), refrescarRecaudadoHoy({ completo: true })]);
      }, 400);
      return () => clearTimeout(t);
    }, [refrescarGpsSilencioso, refrescarEstadoCaja, refrescarRecaudadoHoy])
  );

  const ejecutarSync = async () => {
    if (refrescando) return;
    setRefrescando(true);
    useSyncStore.getState().setSincronizando(true);
    const finUi = () => {
      setRefrescando(false);
      try {
        useSyncStore.getState().setSincronizando(false);
        useSyncStore.getState().setDescargaRuta(false, '');
      } catch {
        /* */
      }
    };
    try {
      if (esAdminCampo) {
        await cargarAgendaLocal();
        Alert.alert('Actualizado', 'Agenda recargada desde TiDB Cloud.');
        return;
      }

      const syncPromise = (async () => {
        const res = await pushPendientesConReintento(usuario?.id, {
          silencioso: true,
          maxIntentos: 3,
          soloOperativo: true, // rápido; el motor fuerza completo si hay renovación
        });
        let pendPagos = await contarPendientesPagos(usuario?.id);
        setPendientes(await contarPendientesCobrador(usuario?.id));

        let diag = {
          pendientes: res.detallePendientes || [],
          motivos: res.motivos || [],
          error: res.error,
        };
        if (pendPagos > 0) {
          try {
            diag = await Promise.race([
              diagnosticarPagosPendientes(usuario?.id),
              new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 12000)),
            ]);
            pendPagos = diag.pendientes?.length ?? pendPagos;
            setPendientes(await contarPendientesCobrador(usuario?.id));
          } catch (e) {
            if (!diag.motivos?.length) {
              const lista = await listarDetallePagosPendientes(usuario?.id).catch(() => []);
              diag.pendientes = lista;
              diag.motivos = lista.length
                ? lista.map((d) => `${d.linea}: no subió. Avise al admin con el código.`)
                : [`Diagnóstico: ${e?.message || 'sin detalle'}`];
            }
          }
        }

        // No encadenar otra sync/descarga pesada si aún hay pendientes: mostrar causa ya.
        if (pendPagos === 0 && !res.offline) {
          try {
            await Promise.race([
              sincronizarCobrador(usuario?.id, {
                redescargarRuta: false,
                revisarCartera: true,
                silencioso: true,
                soloOperativo: true,
              }),
              new Promise((_, rej) => setTimeout(() => rej(new Error('timeout pull')), 20000)),
            ]);
          } catch {
            /* pull opcional */
          }
        }

        await cargarAgendaLocal();
        await refrescarRecaudadoHoy({ completo: true }).catch(() => {});
        return { res, pendPagos, diag };
      })();

      const resultado = await Promise.race([
        syncPromise,
        new Promise((_, rej) =>
          setTimeout(() => rej(new Error('TIMEOUT_SYNC_55S')), 55000)
        ),
      ]);

      const { res, pendPagos, diag } = resultado;

      if (res.offline) {
        const lineas = (diag.pendientes || []).slice(0, 5).map((d) => `• ${d.linea || d}`);
        const motivos = (diag.motivos || []).slice(0, 5);
        Alert.alert(
          'Sin conexión al servidor',
          [
            res.error || diag.error || 'No hubo respuesta de credi-crece-api-2026.vercel.app.',
            lineas.length ? `\n\nPendientes en el teléfono:\n${lineas.join('\n')}` : '',
            motivos.length ? `\n\nPor qué:\n${motivos.map((m) => `• ${m}`).join('\n')}` : '',
            '\n\nLos cobros siguen guardados. Revise red y sincronice de nuevo.',
          ]
            .filter(Boolean)
            .join('')
        );
        return;
      }

      if (pendPagos > 0) {
        const lineas = (diag.pendientes || []).slice(0, 5).map((d) => `• ${d.linea || d}`);
        const motivos = (diag.motivos || res.motivos || []).filter(Boolean).slice(0, 6);
        Alert.alert(
          'Cobro no subió — causa',
          [
            `${pendPagos} cobro(s) siguen en el teléfono.`,
            lineas.length ? `\n\nCuáles:\n${lineas.join('\n')}` : '',
            motivos.length
              ? `\n\nPor qué no sube:\n${motivos.map((m) => `• ${m}`).join('\n')}`
              : '\n\nPor qué no sube: sin detalle. Anote el código y avise al admin.',
            res.error ? `\n\nError sync: ${res.error}` : '',
          ]
            .filter(Boolean)
            .join('')
        );
        return;
      }

      if (res.success === false && res.error) {
        Alert.alert('Sincronización incompleta', String(res.error));
        return;
      }

      const partes = ['Cobros subidos a la nube.'];
      if ((res.procesados || 0) > 0) partes.push(`${res.procesados} registro(s).`);
      if ((res.recuperados || 0) > 0) partes.push(`${res.recuperados} alineado(s).`);
      Alert.alert('Actualizado', partes.join(' '));
    } catch (e) {
      const msg =
        e?.message === 'TIMEOUT_SYNC_55S'
          ? 'La sincronización tardó demasiado (red lenta o servidor ocupado). Los cobros siguen en el teléfono. Intente de nuevo o avise al admin con el código del cliente pendiente.'
          : e?.message || 'Intente de nuevo.';
      let extra = '';
      try {
        const lista = await listarDetallePagosPendientes(usuario?.id);
        if (lista?.length) {
          extra = `\n\nPendientes:\n${lista
            .slice(0, 5)
            .map((d) => `• ${d.linea}`)
            .join('\n')}`;
        }
      } catch {
        /* */
      }
      Alert.alert('No se pudo sincronizar', `${msg}${extra}`);
    } finally {
      finUi();
    }
  };

  const actualizarRutaDesdeNube = async () => {
    if (esAdminCampo || descargandoRuta) return;
    try {
      // Primero sube pendientes; luego baja la ruta (paralelo nube↔local).
      await pushPendientesConReintento(usuario?.id, {
        silencioso: true,
        maxIntentos: 6,
        soloOperativo: true,
      });
      const res = await descargarRutaDelDia(usuario?.id);
      await cargarAgendaLocal();
      await refrescarRecaudadoHoy({ completo: true });
      if (res.offline) {
        Alert.alert('Sin internet', 'Conéctese e intente de nuevo para bajar la ruta.');
        return;
      }
      if (!res.success) {
        Alert.alert(
          'No se pudo actualizar la ruta',
          res.error ||
            'Intente de nuevo. Si persiste, sincronice cobros pendientes y vuelva a tocar Actualizar ruta.'
        );
        return;
      }
      if (res.conflictosCedula?.length) {
        const lineas = res.conflictosCedula.slice(0, 6).map((c) => {
          const veredicto = c.verdaderamente_duplicada
            ? 'cédula repetida en otro nombre'
            : 'mismo cliente, id fantasma local';
          return `• ${c.cedula}\n  nube: ${c.nube_id} ${c.nube_nombre || ''}\n  local: ${c.local_id} ${c.local_nombre || ''}\n  → ${veredicto}`;
        });
        Alert.alert(
          'Conflicto de cédula identificado',
          [
            `Se liberó ${res.conflictosCedula.length} choque(s) en el teléfono:`,
            '',
            ...lineas,
            '',
            'En la nube la cédula no estaba duplicada; el problema era un registro viejo local.',
          ].join('\n')
        );
        return;
      }
      Alert.alert(
        'Ruta actualizada',
        `${res.total || 0} visita(s) para hoy. Ya puede cobrar a los clientes nuevos o reasignados.`
      );
    } catch (e) {
      useSyncStore.getState().setDescargaRuta(false, '');
      Alert.alert('No se pudo actualizar la ruta', e?.message || 'Intente de nuevo.');
    }
  };

  const abrirModalCobro = useCallback((item) => {
    if (cierreHoy && !esAdminCampo) {
      Alert.alert('Caja cerrada', 'El dia ya fue cerrado. El administrador debe reabrir el dia para registrar mas cobros.');
      return;
    }
    setCobroActivo(true);
    setCobroItem(item);
  }, [cierreHoy, esAdminCampo, setCobroActivo]);

  const cerrarModalCobro = useCallback(() => {
    setCobroActivo(false);
    setCobroItem(null);
  }, [setCobroActivo]);

  const buscarFueraDia = useCallback(
    async (texto) => {
      const formatted = formatearBusquedaClienteInput(texto);
      setBusquedaFuera(formatted);
      if (!usuario?.id) {
        setResultadosFuera([]);
        return;
      }
      setCargandoFuera(true);
      try {
        let rows = [];
        if (esAdminCampo) {
          const res = await adminCampoBuscarClientes({
            adminId: usuario.id,
            alcance: alcanceCampo,
            q: formatted,
          });
          if (res?.offline) {
            Alert.alert('Sin conexion', res.message || 'Conecte internet para buscar clientes.');
            setResultadosFuera([]);
            return;
          }
          if (res?.success === false) {
            Alert.alert('Busqueda', res.message || 'No se pudo buscar clientes.');
            setResultadosFuera([]);
            return;
          }
          rows = res?.data?.clientes || res?.clientes || [];
        } else {
          // Solo excluir lo que ya se ve en «Visitas de hoy» (no toda la agenda interna).
          const excluir = (visitas || []).map((v) => v.prestamo_id).filter(Boolean);
          rows = await buscarClientesCobroFueraDia(usuario.id, formatted, excluir);
        }
        // Misma regla que créditos/ruta: CC-N = coincidencia exacta del código.
        // Solo activos con saldo; un resultado por cliente.
        const vistos = new Set();
        const filtrados = (rows || [])
          .filter((r) => {
            if (Number(r.saldo_pendiente) <= 0.01) return false;
            const est = String(r.estado_prestamo || r.estado || 'Activo').toLowerCase();
            if (est && est !== 'activo') return false;
            if (formatted.trim() && !coincideBusquedaCliente(r, formatted)) return false;
            const cid = r.cliente_id || r.codigo_cliente;
            if (cid && vistos.has(cid)) return false;
            if (cid) vistos.add(cid);
            return true;
          });
        setResultadosFuera(filtrados);
      } catch (e) {
        setResultadosFuera([]);
        Alert.alert('Busqueda', e?.message || 'No se pudo buscar clientes.');
      } finally {
        setCargandoFuera(false);
      }
    },
    [visitas, esAdminCampo, usuario?.id, alcanceCampo]
  );

  const abrirBuscarFueraDia = useCallback(() => {
    if (cierreHoy && !esAdminCampo) {
      Alert.alert('Caja cerrada', 'El dia ya fue cerrado. El administrador debe reabrir el dia para registrar mas cobros.');
      return;
    }
    const textoInicial = formatearBusquedaClienteInput(busqueda.trim());
    busquedaFueraInicialRef.current = textoInicial;
    setBusquedaFuera(textoInicial);
    setResultadosFuera([]);
    setAgregadosFueraIds(new Set());
    setAgregandoPrestamoId(null);
    setModalFueraDia(true);
  }, [cierreHoy, esAdminCampo, busqueda]);

  useEffect(() => {
    if (!modalFueraDia || !usuario?.id) return;
    void buscarFueraDia(busquedaFueraInicialRef.current);
  }, [modalFueraDia, usuario?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const elegirClienteFueraDia = useCallback(
    (item) => {
      setModalFueraDia(false);
      abrirModalCobro({ ...item, fuera_de_dia: true, etiqueta_visita: 'Fuera de día' });
    },
    [abrirModalCobro]
  );

  const agregarClienteAlDia = useCallback(
    async (item) => {
      if (!usuario?.id || !item?.prestamo_id) return;
      const pid = String(item.prestamo_id);
      if (agregadosFueraIds.has(pid) || agregandoPrestamoId === pid) return;
      setAgregandoPrestamoId(pid);
      try {
        const cobradorDestino =
          esAdminCampo && item.cobrador_asignado_id
            ? item.cobrador_asignado_id
            : usuario.id;
        await agregarVisitaAdicionalDia({
          cobradorId: cobradorDestino,
          prestamoId: item.prestamo_id,
          clienteId: item.cliente_id,
        });
        // Subir a nube: cobrador por sync; admin campo por POST directo.
        try {
          if (esAdminCampo) {
            const { getApiBaseUrl } = require('../../src/config/apiBase');
            await fetch(`${getApiBaseUrl()}/cobrador/visitas-adicionales`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                cobrador_id: cobradorDestino,
                prestamo_id: item.prestamo_id,
                cliente_id: item.cliente_id,
              }),
            });
          } else {
            void sincronizarCobrador(usuario.id, { silencioso: true, soloOperativo: true }).catch(
              () => {}
            );
          }
        } catch {
          /* queda local; se reintenta en sync */
        }
        setAgregadosFueraIds((prev) => {
          const next = new Set(prev);
          next.add(pid);
          return next;
        });
        // Agenda principal en segundo plano; el modal sigue abierto para seguir agregando.
        void cargarAgendaLocal().catch(() => {});
      } catch (e) {
        Alert.alert('No se pudo agregar', e?.message || 'Intente de nuevo.');
      } finally {
        setAgregandoPrestamoId(null);
      }
    },
    [usuario?.id, esAdminCampo, cargarAgendaLocal, agregadosFueraIds, agregandoPrestamoId]
  );

  const confirmarCobro = async ({ monto, tipo, numCuotas, fecha_pago: fechaPagoOp }) => {
    if (!cobroItem || procesandoId) return;
    const key = visitaKey(cobroItem);
    setProcesandoId(key);

    try {
      if (!esAdminCampo) {
        try {
          const estado = await obtenerEstadoCierreHoy(usuario?.id);
          if (estado.ya_cerrado) {
            setCierreHoy(estado.cierre);
            Alert.alert(
              'Caja cerrada',
              'El día ya fue cerrado. Solo el administrador puede cobrar; debe reabrir el día o usar modo campo.'
            );
            return;
          }
        } catch (_) {
          /* si falla la consulta, registrarPagoOffline también valida cierre */
        }
      }

      let gps = await obtenerGpsCampo(getGpsCacheCobrador());
      if (!gps.success) {
        if (!esAdminCampo) {
          const reintentar = await new Promise((resolve) => {
            Alert.alert(
              'GPS requerido',
              gps.error ||
                'Active la ubicación del teléfono. ¿Desea reintentar o registrar con la última posición conocida?',
              [
                { text: 'Cancelar', style: 'cancel', onPress: () => resolve('cancel') },
                { text: 'Reintentar', onPress: () => resolve('retry') },
                {
                  text: 'Usar última posición',
                  onPress: () => resolve('last'),
                },
              ]
            );
          });
          if (reintentar === 'retry') {
            gps = await obtenerGpsCampo(getGpsCacheCobrador());
            if (!gps.success) {
              Alert.alert('GPS', gps.error || 'No se pudo obtener ubicación.');
              return;
            }
          } else if (reintentar === 'last') {
            gps = { latitude: 0, longitude: 0 };
          } else {
            return;
          }
        } else {
          const continuar = await new Promise((resolve) => {
            Alert.alert(
              'GPS no disponible',
              gps.error || 'Active ubicacion y reintente, o registre sin coordenadas.',
              [
                { text: 'Cancelar', style: 'cancel', onPress: () => resolve(false) },
                { text: 'Registrar sin GPS', onPress: () => resolve(true) },
              ]
            );
          });
          if (!continuar) return;
          gps = { latitude: 0, longitude: 0 };
        }
      }

      const tipoPago =
        tipo === 'liquidacion'
          ? 'liquidacion'
          : cobroItem.fuera_de_dia
            ? 'fuera_dia'
            : tipo;

      const res = esAdminCampo
        ? await adminCampoRegistrarPago({
            prestamo_id: cobroItem.prestamo_id,
            operador_id: usuario?.id,
            monto_pagado: monto,
            latitud: gps.latitude ?? 0,
            longitud: gps.longitude ?? 0,
            tipo: tipoPago,
            num_cuotas: numCuotas,
            ...(fechaPagoOp ? { fecha_pago: fechaPagoOp } : {}),
          })
        : await registrarPagoOffline(
            cobroItem.prestamo_id,
            usuario?.id,
            monto,
            gps.latitude ?? 0,
            gps.longitude ?? 0,
            { tipo: tipoPago, numCuotas }
          );

      if (res.success) {
        const montoAplicado = Number(res.montoAplicado ?? res.monto_aplicado ?? monto);
        const saldoPrevio = Number(cobroItem.saldo_pendiente ?? 0);
        // Saldo del comprobante = saldo visto antes del cobro − monto (nunca el saldo previo).
        const saldoTrasCobro = res.liquidacion
          ? 0
          : Math.max(0, Number((saldoPrevio - montoAplicado).toFixed(2)));
        const saldoServidor = Number(res.saldoRestante ?? res.saldo_restante);
        const saldoEnRecibo =
          res.liquidacion
            ? 0
            : Number.isFinite(saldoServidor)
              ? saldoServidor
              : saldoTrasCobro;
        let prestamo = prestamosPorId[cobroItem.prestamo_id];
        let ultima_fecha_cuota = null;
        if (!prestamo && !esAdminCampo) {
          const resumenLocal = await obtenerResumenCobroPrestamo(cobroItem.prestamo_id);
          prestamo = resumenLocal?.prestamo ?? null;
          ultima_fecha_cuota = resumenLocal?.ultima_fecha_cuota ?? null;
        }
        const recibo = armarReciboConVencimiento(
          null,
          cobroItem,
          prestamo,
          {
            ultima_fecha_cuota,
            pagoId: res.pagoId,
            monto: montoAplicado,
            prestamoId: cobroItem.prestamo_id,
            saldoRestante: saldoEnRecibo,
            saldo_pendiente: saldoEnRecibo,
            // Quien acaba de operar (admin o cobrador). Al reenviar, buildReciboData respeta este valor.
            cobrador: usuario?.nombre,
            fechaPago: res.fecha_pago || (fechaPagoOp ? `${fechaPagoOp}T17:00:00` : new Date().toISOString()),
            nombre_completo: cobroItem.nombre_completo,
            telefono: cobroItem.telefono,
            liquidacion: res.liquidacion,
            // Nadie comparte hasta confirmar nube (admin campo: 1 solo si el POST ya guardó).
            is_synced: esAdminCampo && res.success && !res.offline ? 1 : 0,
            cloudConfirmed: !!(esAdminCampo && res.success && !res.offline),
          }
        );
        setRecibosHoy((r) => ({ ...r, [key]: recibo }));
        setEstados((e) => ({ ...e, [key]: esAdminCampo ? 'cobrado_admin' : 'cobrado' }));
        if (!esAdminCampo) {
          void refrescarRecaudadoHoy();
          programarReconciliacionRecaudado();
        } else {
          setRecaudadoHoy((prev) => ({
            monto: prev.monto + Number(montoAplicado || 0),
            transacciones: prev.transacciones + 1,
            pendienteSync: prev.pendienteSync,
          }));
        }
        const saldoRest = Math.max(0, Number(saldoEnRecibo ?? 0));
        const esLiquidacion = Boolean(res.liquidacion);
        const etiquetaCobro = esLiquidacion
          ? esAdminCampo
            ? 'Liquidación por administrador'
            : 'Liquidación'
          : esAdminCampo
            ? 'Cobrado por administrador'
            : cobroItem.fuera_de_dia
              ? 'Cobro fuera de día'
              : null;
        setAgenda((prev) =>
          aplicarEventoVisitaAgenda(
            prev,
            cobroItem.prestamo_id,
            {
              saldo_pendiente: saldoRest,
              estado_prestamo: esLiquidacion ? 'Pagado' : cobroItem.estado_prestamo ?? 'Activo',
              tipo_visita: esLiquidacion
                ? 'liquidado'
                : cobroItem.tipo_visita === 'activo'
                  ? 'cobrado'
                  : cobroItem.tipo_visita,
              estado_visita: esAdminCampo ? 'cobrado_admin' : 'cobrado',
              tipo_cobro: esLiquidacion ? 'liquidacion' : tipoPago,
              monto_programado: esLiquidacion ? montoAplicado : cobroItem.monto_programado,
              monto_pagado: esLiquidacion ? montoAplicado : (cobroItem.monto_pagado || 0) + montoAplicado,
              etiqueta_visita: etiquetaCobro,
              fuera_de_dia: !!cobroItem.fuera_de_dia,
              fecha_evento: new Date().toISOString(),
            },
            cobroItem
          )
        );
        setPrestamosPorId((prev) => ({
          ...prev,
          [cobroItem.prestamo_id]: {
            ...(prev[cobroItem.prestamo_id] || {}),
            saldo_pendiente: saldoRest,
            ...(esLiquidacion ? { estado: 'Pagado' } : {}),
          },
        }));
        // Mantener visible el cliente para el comprobante (filtro / fuera de día).
        scrollTrasCobroKeyRef.current = key;
        const estPost = esAdminCampo ? 'cobrado_admin' : 'cobrado';
        const visibleEnFiltro =
          filtro === 'todos' ||
          (filtro === 'cobrado' && (estPost === 'cobrado' || estPost === 'cobrado_admin')) ||
          (filtro === 'liquidado' && esLiquidacion);
        if (!visibleEnFiltro) {
          setFiltro(esLiquidacion ? 'liquidado' : 'cobrado');
        }
        if (busqueda.trim()) {
          setBusqueda('');
        }
        setReciboExpandido(key);
        setCobroActivo(false);
        setCobroItem(null);
        syncEnBackground();
        void refrescarGpsSilencioso();
        void refrescarRecaudadoHoy(esAdminCampo ? { completo: true } : undefined);
        if (res.liquidacion) {
          Alert.alert('Deuda liquidada', `Saldo cancelado. Ahorro por interés recalculado.`);
        }
      } else if (res.offline) {
        Alert.alert('Sin conexion', res.message || 'Conecte internet para registrar el cobro en la nube.');
      } else {
        Alert.alert('Error', res.error || res.message || 'No se pudo registrar');
      }
    } finally {
      setProcesandoId(null);
    }
  };

  const marcarNoPago = (item) => {
    if (cierreHoy && !esAdminCampo) {
      Alert.alert(
        'Caja cerrada',
        'El día ya fue cerrado. Solo el administrador puede gestionar días cerrados.'
      );
      return;
    }
    setItemNoPago(item);
  };

  const cerrarModalNoPago = useCallback(() => {
    setItemNoPago(null);
  }, []);

  const confirmarMotivoNoPago = async (motivo) => {
    const item = itemNoPago;
    if (!item || procesandoId) return;
    const key = visitaKey(item);
    setProcesandoId(key);
    setItemNoPago(null);
    try {
      if (!esAdminCampo) {
        try {
          const estado = await obtenerEstadoCierreHoy(usuario?.id);
          if (estado.ya_cerrado) {
            setCierreHoy(estado.cierre);
            Alert.alert(
              'Caja cerrada',
              'El día ya fue cerrado. Solo el administrador puede gestionar días cerrados.'
            );
            return;
          }
        } catch (_) {
          /* registrarGestionNoPago también valida */
        }
      }
      const gps = await resolverGpsParaCobro(getGpsCacheCobrador());
      if (!gps.success && !esAdminCampo) {
        Alert.alert(
          'GPS requerido',
          gps.error || 'Active la ubicación para registrar la gestión en campo.'
        );
        return;
      }
      const res = esAdminCampo
        ? await adminCampoRegistrarGestion({
            prestamo_id: item.prestamo_id,
            operador_id: usuario?.id,
            motivo,
            latitud: gps.latitude ?? 0,
            longitud: gps.longitude ?? 0,
          })
        : await registrarGestionNoPago(
            item.prestamo_id,
            usuario?.id,
            motivo,
            gps.latitude ?? 0,
            gps.longitude ?? 0
          );
      if (res.success) {
        setEstados((e) => ({ ...e, [key]: 'no_pago' }));
        setAgenda((prev) =>
          aplicarEventoVisitaAgenda(prev, item.prestamo_id, {
            estado_visita: 'no_pago',
            etiqueta_visita: motivo,
            fecha_evento: new Date().toISOString(),
          })
        );
        syncEnBackground();
        void refrescarGpsSilencioso();
      } else if (res.offline) {
        Alert.alert('Sin conexion', res.message || 'Conecte internet para guardar en la nube.');
      } else {
        Alert.alert('Error', res.error || res.message);
      }
    } finally {
      setProcesandoId(null);
    }
  };

  const buildReciboData = useCallback((key, nombre, item) => {
    const r = recibosHoy[key];
    if (!r) return null;
    const prestamo = prestamosPorId[item?.prestamo_id || key];
    // Quien cobró (del pago), no quien reenvía el comprobante (admin ≠ cobrador de campo).
    const cobradorRecibo =
      r.cobrador ||
      item?.cobrador_nombre ||
      item?.cobrador_asignado ||
      usuario?.nombre;
    return armarReciboConVencimiento(r, item, prestamo, {
      cliente: nombre || r.nombre_completo,
      telefono: item?.telefono || r.telefono,
      clienteId: item?.cliente_id || r.cliente_id,
      monto: r.monto,
      prestamoId: r.prestamoId || item?.prestamo_id,
      cobrador: cobradorRecibo,
      saldoRestante: r.saldoRestante ?? item?.saldo_pendiente,
      pagoId: r.pagoId,
      fechaPago: r.fechaPago,
      liquidacion: item?.tipo_visita === 'liquidado' || r.liquidacion,
      is_synced: Number(r.is_synced) === 1 ? 1 : 0,
      cloudConfirmed: r.cloudConfirmed === true || Number(r.is_synced) === 1,
    });
  }, [recibosHoy, prestamosPorId, usuario?.nombre]);

  const toggleComprobante = useCallback((prestamoId) => {
    setReciboExpandido((prev) => (prev === prestamoId ? null : prestamoId));
  }, []);

  const enviarReporteError = async (item, recibo, motivo) => {
    const res = await reportarErrorCobro({
      pagoId: recibo.pagoId,
      cobradorId: usuario?.id,
      prestamoId: item.prestamo_id,
      clienteNombre: item.nombre_completo,
      montoRegistrado: recibo.monto,
      motivo,
    });
    if (res.success) {
      syncEnBackground();
      Alert.alert(
        'Reporte enviado',
        res.offline
          ? 'Se enviara al administrador cuando haya internet.'
          : 'El administrador fue notificado. Corregira el monto en la nube. Cierre sesion y vuelva a entrar para ver el cambio.'
      );
    } else {
      Alert.alert('Error', res.error || 'No se pudo enviar el reporte');
    }
  };

  const reportarMontoIncorrecto = useCallback((item) => {
    const recibo = recibosHoy[visitaKey(item)];
    if (!recibo?.pagoId) {
      Alert.alert('Atencion', 'Espere a que se sincronice el cobro o toque el icono de sync arriba.');
      return;
    }
    Alert.alert(
      'Reportar error al administrador',
      `${item.nombre_completo} — ${fmt(recibo.monto)} registrado`,
      [
        { text: 'Monto incorrecto', onPress: () => enviarReporteError(item, recibo, 'Monto incorrecto') },
        { text: 'Cobro duplicado', onPress: () => enviarReporteError(item, recibo, 'Cobro duplicado') },
        { text: 'Cancelar', style: 'cancel' },
      ]
    );
  }, [recibosHoy]);

  const renderVisita = useCallback(
    ({ item }) => {
      const key = visitaKey(item);
      const estado = estados[key];
      const recibo = recibosHoy[key];
      const expanded = reciboExpandido === key;
      const cobrado =
        item.tipo_visita === 'liquidado' ||
        estado === 'cobrado' ||
        estado === 'cobrado_admin';
      const reciboData =
        expanded && cobrado && recibo ? buildReciboData(key, item.nombre_completo, item) : null;

      return (
        <VisitaRutaRow
          item={item}
          estado={estado}
          recibo={recibo}
          reciboData={reciboData}
          expanded={expanded}
          busy={procesandoId === key}
          esAdminCampo={esAdminCampo}
          puedeCobrar={puedeCobrar && (esAdminCampo || !cierreHoy)}
          puedeNoPago={puedeNoPago && (esAdminCampo || !cierreHoy)}
          onCobrar={abrirModalCobro}
          onNoPago={marcarNoPago}
          onToggleComprobante={toggleComprobante}
          onReportar={reportarMontoIncorrecto}
          onReintentarSync={syncEnBackground}
          prestamoExtra={prestamosPorId[item.prestamo_id]}
        />
      );
    },
    [
      estados,
      recibosHoy,
      reciboExpandido,
      procesandoId,
      esAdminCampo,
      puedeCobrar,
      puedeNoPago,
      cierreHoy,
      buildReciboData,
      abrirModalCobro,
      marcarNoPago,
      toggleComprobante,
      reportarMontoIncorrecto,
      syncEnBackground,
      prestamosPorId,
    ]
  );

  const listHeader = useMemo(() => (
    <>
      <AppTopBar
        title={`Ruta ${diaCobroHoy()}`}
        subtitle={esAdminCampo ? `${usuario?.nombre} · TiDB en linea` : usuario?.nombre}
        sync={{
          pendientes: esAdminCampo ? 0 : pendientes,
          onPress: ejecutarSync,
          sincronizando: sincronizando || descargandoRuta,
          descargandoRuta,
          descargaRutaEtapa,
        }}
      />
      {!esAdminCampo && descargandoRuta ? (
        <BannerDescargaRuta mensaje={descargaRutaEtapa || 'Descargando clientes y ruta…'} />
      ) : null}
      {!esAdminCampo && rutaDesactualizada && !descargandoRuta ? (
        <TouchableOpacity
          style={styles.bannerRutaDesact}
          onPress={actualizarRutaDesdeNube}
          activeOpacity={0.85}
        >
          <FaIcon name="cloud-download-alt" size={16} color="#92400e" />
          <View style={{ flex: 1 }}>
            <Text style={styles.bannerRutaDesactTitulo}>Hay cambios en la ruta</Text>
            <Text style={styles.bannerRutaDesactSub}>Toque para bajar los cambios ahora</Text>
          </View>
          <FaIcon name="sync" size={14} color="#92400e" />
        </TouchableOpacity>
      ) : null}
      <BannerRecaudadoHoy
        monto={recaudadoHoy.monto}
        transacciones={recaudadoHoy.transacciones}
        pendienteSync={recaudadoHoy.pendienteSync}
      />
      <VistaDualNav vistaActual="cobrador" />

      <TouchableOpacity
        style={styles.historialBtn}
        onPress={() => router.push('/(cobrador)/cobros-historial')}
      >
        <FaIcon name="history" size={16} color={COLORS.primary} />
        <View style={{ flex: 1 }}>
          <Text style={styles.historialTitulo}>Cobros de dias anteriores</Text>
          <Text style={styles.historialSub}>Consultar, comprobantes y cierre olvidado</Text>
        </View>
        <FaIcon name="chevron-right" size={14} color={COLORS.textMuted} />
      </TouchableOpacity>

      {esAdminCampo && (
        <View style={styles.alcanceWrap}>
          <Text style={styles.alcanceLabel}>Clientes a mostrar:</Text>
          <View style={styles.alcanceChips}>
            <TouchableOpacity
              style={[styles.alcanceChip, alcanceCampo === 'ruta' && styles.alcanceChipActivo]}
              onPress={() => cambiarAlcanceCampo('ruta')}
            >
              <FaIcon name="route" size={13} color={alcanceCampo === 'ruta' ? '#fff' : '#0f766e'} />
              <Text style={[styles.alcanceChipTxt, alcanceCampo === 'ruta' && styles.alcanceChipTxtActivo]}>
                Mi ruta
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.alcanceChip, alcanceCampo === 'todos' && styles.alcanceChipActivo]}
              onPress={() => cambiarAlcanceCampo('todos')}
            >
              <FaIcon name="users" size={13} color={alcanceCampo === 'todos' ? '#fff' : '#0f766e'} />
              <Text style={[styles.alcanceChipTxt, alcanceCampo === 'todos' && styles.alcanceChipTxtActivo]}>
                Todos
              </Text>
            </TouchableOpacity>
          </View>
          <Text style={styles.alcanceHint}>
            {alcanceCampo === 'ruta'
              ? 'Solo clientes en su ruta campo (Admin → Clientes → Mi ruta campo).'
              : 'Toda la cartera con cobro hoy.'}
          </Text>
        </View>
      )}

      {!cargando && visitas.length > 0 && (
        <ProgressRuta completadas={completadas} total={totalVisitas} />
      )}

      <TouchableOpacity style={styles.mapBtn} onPress={() => router.push('/(cobrador)/mapa-ruta')}>
        <FaIcon name="map-marked-alt" size={16} color="#0f766e" />
        <Text style={styles.mapBtnTxt}>Ver mapa de ruta</Text>
      </TouchableOpacity>

      {puedeCobrar ? (
        <TouchableOpacity
          style={styles.fueraDiaBtn}
          onPress={abrirBuscarFueraDia}
          activeOpacity={0.85}
        >
          <FaIcon name="user-plus" size={16} color="#1d4ed8" />
          <View style={{ flex: 1 }}>
            <Text style={styles.fueraDiaTitulo}>Cobrar otro cliente</Text>
            <Text style={styles.fueraDiaSub}>
              {esAdminCampo
                ? 'Aunque hoy no le toque el día de cobro (Mi ruta o toda la cartera)'
                : 'Aunque hoy no le toque por su día de cobro'}
            </Text>
          </View>
          <FaIcon name="chevron-right" size={14} color={COLORS.textMuted} />
        </TouchableOpacity>
      ) : null}

      {proximoPendiente && clienteTieneUbicacion(proximoPendiente) && (
        <TouchableOpacity
          style={styles.proximoBtn}
          onPress={() => abrirNavegacionCliente(proximoPendiente)}
        >
          <FaIcon name="location-arrow" size={16} color="#fff" />
          <View style={styles.proximoTxtWrap}>
            <Text style={styles.proximoLabel}>Proximo cliente</Text>
            <Text style={styles.proximoNombre} numberOfLines={1}>
              {proximoPendiente.nombre_completo}
            </Text>
          </View>
          <Text style={styles.proximoIr}>Como llegar</Text>
        </TouchableOpacity>
      )}

      <View
        collapsable={false}
        onLayout={(e) => {
          busquedaScrollOffsetRef.current = e.nativeEvent.layout.y;
        }}
      >
        <Text style={styles.seccion}>
          Visitas de hoy ({visitasFiltradas.length}{visitasFiltradas.length !== visitas.length ? ` / ${visitas.length}` : ''})
        </Text>

        {visitas.length > 0 && (
          <>
            <View style={styles.busquedaWrap}>
              <FaIcon name="search" size={14} color={COLORS.textMuted} />
              <TextInput
                ref={busquedaInputRef}
                style={styles.busquedaInput}
                placeholder="Buscar cliente, codigo, cedula o direccion..."
                placeholderTextColor={COLORS.textLight}
                value={busqueda}
                onChangeText={(t) => setBusqueda(formatearBusquedaClienteInput(t))}
                onFocus={() => scrollABusqueda(true)}
                clearButtonMode="while-editing"
              />
              {busqueda ? (
                <TouchableOpacity onPress={() => setBusqueda('')}>
                  <FaIcon name="times-circle" size={16} color={COLORS.textMuted} />
                </TouchableOpacity>
              ) : null}
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filtrosScroll}>
              {FILTROS.map((f) => (
                <TouchableOpacity
                  key={f.id}
                  style={[styles.filtroChip, filtro === f.id && styles.filtroChipActivo]}
                  onPress={() => setFiltro(f.id)}
                >
                  <Text style={[styles.filtroChipTxt, filtro === f.id && styles.filtroChipTxtActivo]}>
                    {f.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </>
        )}
      </View>
    </>
  ), [
    usuario,
    esAdminCampo,
    pendientes,
    ejecutarSync,
    actualizarRutaDesdeNube,
    sincronizando,
    descargandoRuta,
    descargaRutaEtapa,
    rutaDesactualizada,
    puedeCierre,
    alcanceCampo,
    cambiarAlcanceCampo,
    cargando,
    visitas.length,
    completadas,
    proximoPendiente,
    visitasFiltradas.length,
    busqueda,
    filtro,
    recaudadoHoy,
    puedeCobrar,
    abrirBuscarFueraDia,
    scrollABusqueda,
  ]);

  const listEmpty = useMemo(() => {
    if (descargandoRuta) {
      return (
        <View style={styles.empty}>
          <ActivityIndicator size="large" color="#0f766e" style={{ marginBottom: 16 }} />
          <Text style={styles.emptyTxt}>Descargando su ruta</Text>
          <Text style={styles.emptySub}>{descargaRutaEtapa || 'Obteniendo clientes desde la nube…'}</Text>
        </View>
      );
    }
    if (cargando) {
      return <ActivityIndicator size="large" color="#0f766e" style={{ marginTop: 40 }} />;
    }
    return (
      <View style={styles.empty}>
        <Text style={styles.emptyTxt}>
          {visitas.length === 0 ? `Sin visitas para ${diaCobroHoy()}` : 'Ningun cliente coincide con el filtro'}
        </Text>
        <Text style={styles.emptySub}>
          {visitas.length === 0
            ? 'Use «Cobrar otro cliente» si alguien paga hoy aunque no le toque. O asigne clientes en Admin.'
            : 'Pruebe otro texto o cambie el filtro.'}
        </Text>
      </View>
    );
  }, [cargando, descargandoRuta, descargaRutaEtapa, visitas.length]);

  const listFooter = useMemo(() => (
    <>
      {puedeCierre ? (
        <View style={styles.cierreFooterSlot}>
          {cierreHoy && !esAdminCampo ? (
            <BannerCajaCerrada cierre={cierreHoy} compact />
          ) : (
            <PrimaryButton
              title={esAdminCampo ? 'Cierre de caja (mi recaudo)' : 'Cierre de caja'}
              onPress={() => {
                router.push('/(cobrador)/cierre-caja');
                if (!esAdminCampo) {
                  void (async () => {
                    try {
                      const estado = await obtenerEstadoCierreHoy(usuario?.id);
                      if (estado.ya_cerrado) setCierreHoy(estado.cierre);
                    } catch (e) {
                      console.warn('[cierre btn]', e?.message || e);
                    }
                  })();
                }
              }}
              color={COLORS.bgCard}
            />
          )}
        </View>
      ) : null}
      {esAdminCampo ? (
        <View style={styles.adminCierreInfo}>
          <Text style={styles.adminCierreTxt}>
            Sus cobros de modo campo van a su caja de administrador. Use «Cierre de caja» para cerrar ese recaudo. En la ruta del cobrador asignado el cliente aparece como «Cobrado por administrador».
          </Text>
        </View>
      ) : null}
      <TouchableOpacity
        style={styles.irArribaBtn}
        onPress={irArribaLista}
        accessibilityLabel="Ir arriba"
      >
        <FaIcon name="arrow-up" size={14} color={COLORS.primary} />
        <Text style={styles.irArribaTxt}>Ir arriba</Text>
      </TouchableOpacity>
      <TouchableOpacity onPress={() => { cerrarSesion(); router.replace('/(auth)'); }} style={styles.logout}>
        <Text style={styles.logoutTxt}>Cerrar sesion</Text>
      </TouchableOpacity>
    </>
  ), [puedeCierre, esAdminCampo, cierreHoy, usuario?.id, cerrarSesion, irArribaLista]);

  const visitaKeyExtractor = useCallback((item) => visitaKey(item), []);

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <StatusBar barStyle="dark-content" />
      <FlatList
        ref={listaRef}
        data={visitasFiltradas}
        keyExtractor={visitaKeyExtractor}
        renderItem={renderVisita}
        ListHeaderComponent={listHeader}
        ListFooterComponent={listFooter}
        ListEmptyComponent={listEmpty}
        contentContainerStyle={[styles.content, { paddingBottom: scrollPaddingBottom }]}
        refreshControl={
          <RefreshControl
            refreshing={refrescando}
            onRefresh={onPullRefresh}
            enabled={refreshHabilitado}
          />
        }
        onScrollToIndexFailed={(info) => {
          setTimeout(() => {
            try {
              listaRef.current?.scrollToIndex({
                index: info.index,
                animated: true,
                viewPosition: 0.12,
              });
            } catch {
              listaRef.current?.scrollToOffset({
                offset: Math.max(0, info.averageItemLength * info.index),
                animated: true,
              });
            }
          }, 350);
        }}
        maintainVisibleContentPosition={
          mantenerPosicionLista ? { minIndexForVisible: 0 } : undefined
        }
        initialNumToRender={8}
        maxToRenderPerBatch={4}
        windowSize={5}
        updateCellsBatchingPeriod={50}
        removeClippedSubviews={false}
        keyboardShouldPersistTaps="handled"
        nestedScrollEnabled
      />
      {visitas.length > 0 ? (
        <View
          {...fabPan.panHandlers}
          style={[styles.fabBuscar, { left: fabPos.x, top: fabPos.y }]}
          accessibilityLabel="Ir a buscar"
        >
          <TouchableOpacity
            style={styles.fabBuscarBtn}
            onPress={irABuscar}
            activeOpacity={0.85}
            accessibilityLabel="Ir a buscar"
          >
            <FaIcon name="search" size={18} color="#0f766e" />
          </TouchableOpacity>
        </View>
      ) : null}
      <ModalCobro
        visible={!!cobroItem}
        item={cobroItem}
        onClose={cerrarModalCobro}
        onConfirm={confirmarCobro}
        procesando={!!procesandoId}
        fetchResumen={esAdminCampo ? adminCampoResumenCobro : undefined}
        permitirFechaPasada={esAdminCampo}
      />

      <Modal
        visible={!!itemNoPago}
        animationType="slide"
        transparent
        onRequestClose={cerrarModalNoPago}
      >
        <View style={styles.modalNoPagoOverlay}>
          <TouchableOpacity
            style={styles.modalNoPagoBackdrop}
            activeOpacity={1}
            onPress={cerrarModalNoPago}
          />
          <View style={styles.modalNoPagoSheet}>
            <View style={styles.modalNoPagoHandle} />
            <View style={styles.modalNoPagoHead}>
              <View style={styles.modalNoPagoIconWrap}>
                <FaIcon name="times-circle" size={22} color={COLORS.danger} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.modalNoPagoTitulo}>Gestión sin pago</Text>
                {itemNoPago?.nombre_completo ? (
                  <Text style={styles.modalNoPagoCliente} numberOfLines={2}>
                    {itemNoPago.nombre_completo}
                  </Text>
                ) : null}
              </View>
              <TouchableOpacity
                style={styles.modalNoPagoClose}
                onPress={cerrarModalNoPago}
                hitSlop={12}
              >
                <FaIcon name="times" size={16} color={COLORS.textMuted} />
              </TouchableOpacity>
            </View>
            <Text style={styles.modalNoPagoSub}>Seleccione el motivo de la visita</Text>
            <View style={styles.modalNoPagoLista}>
              {MOTIVOS_NO_PAGO.map((motivo) => (
                <TouchableOpacity
                  key={motivo.id}
                  style={[styles.motivoNoPagoBtn, { backgroundColor: motivo.bg }]}
                  onPress={() => confirmarMotivoNoPago(motivo.label)}
                  disabled={!!procesandoId}
                  activeOpacity={0.75}
                >
                  <View style={[styles.motivoNoPagoIcono, { backgroundColor: '#fff' }]}>
                    <FaIcon name={motivo.icon} size={16} color={motivo.color} />
                  </View>
                  <Text style={[styles.motivoNoPagoTxt, { color: motivo.color }]}>
                    {motivo.label}
                  </Text>
                  <FaIcon name="chevron-right" size={14} color={motivo.color} />
                </TouchableOpacity>
              ))}
            </View>
            <TouchableOpacity
              style={styles.motivoNoPagoCancelar}
              onPress={cerrarModalNoPago}
              disabled={!!procesandoId}
              activeOpacity={0.8}
            >
              <Text style={styles.motivoNoPagoCancelarTxt}>Cancelar</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <Modal
        visible={modalFueraDia}
        animationType="slide"
        transparent
        onRequestClose={() => setModalFueraDia(false)}
      >
        <View style={styles.modalFueraOverlay}>
          <View style={styles.modalFueraCard}>
            <View style={styles.modalFueraHead}>
              <Text style={styles.modalFueraTitulo}>Cobrar otro cliente</Text>
              <TouchableOpacity onPress={() => setModalFueraDia(false)} hitSlop={12}>
                <FaIcon name="times" size={18} color={COLORS.textMuted} />
              </TouchableOpacity>
            </View>
            <Text style={styles.modalFueraHint}>
              {esAdminCampo
                ? alcanceCampo === 'ruta'
                  ? 'Clientes de su ruta campo a los que hoy no les toca cobro. Busque y elija Cobrar o Agregar al día.'
                  : 'Cualquier crédito activo al que hoy no le toque. Busque y elija Cobrar o Agregar al día.'
                : 'Todos los clientes activos a los que hoy no les toca. Puede agregar varios a la lista o cobrar ya.'}
            </Text>
            <View style={styles.busquedaWrap}>
              <FaIcon name="search" size={14} color={COLORS.textMuted} />
              <TextInput
                style={styles.busquedaInput}
                placeholder="Nombre, código o cédula..."
                placeholderTextColor={COLORS.textLight}
                value={busquedaFuera}
                onChangeText={buscarFueraDia}
                autoFocus
              />
            </View>
            {cargandoFuera ? (
              <ActivityIndicator color="#0f766e" style={{ marginVertical: 20 }} />
            ) : (
              <FlatList
                data={resultadosFuera}
                keyExtractor={(it) => it.prestamo_id}
                style={{ maxHeight: 360 }}
                keyboardShouldPersistTaps="handled"
                ListEmptyComponent={
                  <Text style={styles.modalFueraEmpty}>
                    {cargandoFuera
                      ? 'Buscando…'
                      : 'No hay clientes fuera de día disponibles, o no hay coincidencias con la búsqueda.'}
                  </Text>
                }
                renderItem={({ item: row }) => {
                  const pid = String(row.prestamo_id || '');
                  const yaAgregado =
                    agregadosFueraIds.has(pid) ||
                    (visitas || []).some((v) => String(v.prestamo_id) === pid);
                  const agregando = agregandoPrestamoId === pid;
                  const vencidoFuera = prestamoVencido(row, null);
                  const fechaVenceFuera = fechaVencimientoVisita(row, null);
                  const venceLabelFuera = fechaVenceFuera
                    ? formatearFechaNI(fechaVenceFuera)
                    : null;
                  return (
                  <View style={styles.modalFueraRow}>
                    <Text style={styles.modalFueraNombre} numberOfLines={2}>
                      {row.nombre_completo}
                    </Text>
                    <Text style={styles.modalFueraMeta} numberOfLines={2}>
                      {[codigoCliente(row), row.cedula, row.cobrador_asignado]
                        .filter(Boolean)
                        .join(' · ')}
                      {row.dias_de_cobro ? ` · ${String(row.dias_de_cobro).replace(/[[\]"]/g, '')}` : ''}
                    </Text>
                    {venceLabelFuera ? (
                      <Text
                        style={[
                          styles.modalFueraVence,
                          vencidoFuera && styles.modalFueraVenceDanger,
                        ]}
                        numberOfLines={1}
                      >
                        {vencidoFuera ? 'Vencido · ' : ''}Vence: {venceLabelFuera}
                      </Text>
                    ) : null}
                    <Text style={styles.modalFueraSaldo}>
                      Saldo {fmt(row.saldo_pendiente)}
                      {row.monto_programado != null ? ` · cuota ~ ${fmt(row.monto_programado)}` : ''}
                    </Text>
                    <View style={styles.modalFueraAcciones}>
                      <TouchableOpacity
                        style={styles.modalFueraBtnPri}
                        onPress={() => elegirClienteFueraDia(row)}
                        activeOpacity={0.85}
                        hitSlop={{ top: 4, bottom: 4, left: 2, right: 2 }}
                      >
                        <FaIcon name="hand-holding-usd" size={14} color="#fff" />
                        <View style={styles.modalFueraBtnTxtCol}>
                          <Text style={styles.modalFueraBtnPriTxt}>Cobrar ahora</Text>
                          <Text style={styles.modalFueraBtnPriSub}>Registrar el pago</Text>
                        </View>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[
                          styles.modalFueraBtnSec,
                          yaAgregado && styles.modalFueraBtnAgregado,
                          agregando && styles.modalFueraBtnSecDisabled,
                        ]}
                        onPress={() => agregarClienteAlDia(row)}
                        disabled={yaAgregado || agregando}
                        activeOpacity={0.85}
                        hitSlop={{ top: 4, bottom: 4, left: 2, right: 2 }}
                      >
                        <FaIcon
                          name={yaAgregado ? 'check-circle' : 'calendar-plus'}
                          size={14}
                          color={yaAgregado ? '#15803d' : '#0369a1'}
                        />
                        <View style={styles.modalFueraBtnTxtCol}>
                          <Text
                            style={[
                              styles.modalFueraBtnSecTxt,
                              yaAgregado && styles.modalFueraBtnAgregadoTxt,
                            ]}
                          >
                            {agregando ? 'Agregando…' : yaAgregado ? 'Ya agregado' : 'Agregar a lista del día'}
                          </Text>
                          <Text
                            style={[
                              styles.modalFueraBtnSecSub,
                              yaAgregado && styles.modalFueraBtnAgregadoSub,
                            ]}
                          >
                            {yaAgregado
                              ? 'En la lista de hoy · puede seguir agregando otros'
                              : 'Visita extra · sin cobrar aún'}
                          </Text>
                        </View>
                      </TouchableOpacity>
                    </View>
                  </View>
                  );
                }}
              />
            )}
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bgScreen },
  content: { padding: 20 },
  cierreFooterSlot: { minHeight: 88, justifyContent: 'center', marginBottom: 8 },
  topBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12 },
  historialBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: COLORS.white,
    padding: 14,
    borderRadius: 14,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    ...SHADOW,
  },
  historialTitulo: { fontWeight: '800', color: COLORS.text, fontSize: 14 },
  historialSub: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
  brand: { fontSize: 22, fontWeight: '900', color: '#0f766e' },
  hola: { fontSize: 13, color: COLORS.textMuted, fontWeight: '600', marginTop: 2 },
  offlineBadge: { fontSize: 11, color: COLORS.warning, fontWeight: '700', marginBottom: 12, marginTop: -8 },
  bannerRutaDesact: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#fffbeb',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#fcd34d',
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 12,
  },
  bannerRutaDesactTitulo: { fontSize: 13, fontWeight: '800', color: '#92400e' },
  bannerRutaDesactSub: { fontSize: 11, color: '#a16207', marginTop: 1, fontWeight: '600' },
  progressWrap: { backgroundColor: COLORS.white, padding: 16, borderRadius: 16, marginBottom: 14, borderWidth: 1, borderColor: COLORS.border, ...SHADOW },
  progressHead: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 10 },
  progressTitle: { fontWeight: '800', fontSize: 14, color: COLORS.text },
  progressPct: { fontWeight: '800', fontSize: 14, color: '#0f766e' },
  progressBar: { height: 10, backgroundColor: '#e2e8f0', borderRadius: 8, overflow: 'hidden' },
  progressFill: { height: '100%', backgroundColor: '#0f766e', borderRadius: 8 },
  recaudadoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#ecfdf5',
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: '#6ee7b7',
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 12,
    ...SHADOW,
  },
  recaudadoIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#d1fae5',
    alignItems: 'center',
    justifyContent: 'center',
  },
  recaudadoInfo: { flex: 1, minWidth: 0 },
  recaudadoLbl: { fontSize: 12, fontWeight: '700', color: '#047857', textTransform: 'uppercase', letterSpacing: 0.3 },
  recaudadoMeta: { fontSize: 11, color: COLORS.textMuted, marginTop: 2, fontWeight: '600' },
  recaudadoMonto: {
    fontSize: 22,
    fontWeight: '900',
    color: '#0f766e',
    flexShrink: 0,
    maxWidth: '42%',
    textAlign: 'right',
  },
  mapBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: '#ecfdf5', padding: 14, borderRadius: 14, marginBottom: 12, borderWidth: 1, borderColor: '#6ee7b7' },
  mapBtnTxt: { color: '#0f766e', fontWeight: '800', fontSize: 14 },
  proximoBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#1d4ed8',
    padding: 14,
    borderRadius: 14,
    marginBottom: 12,
  },
  proximoTxtWrap: { flex: 1 },
  proximoLabel: { fontSize: 11, color: '#bfdbfe', fontWeight: '700' },
  proximoNombre: { fontSize: 15, color: '#fff', fontWeight: '800' },
  proximoIr: { fontSize: 13, color: '#fff', fontWeight: '800' },
  seccion: { fontSize: 14, fontWeight: '700', color: COLORS.textMuted, marginBottom: 8, marginTop: 8 },
  busquedaWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.white,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 10,
  },
  busquedaInput: { flex: 1, fontSize: 14, color: COLORS.text, paddingVertical: 2 },
  filtrosScroll: { marginBottom: 12, maxHeight: 36 },
  filtroChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginRight: 8,
  },
  filtroChipActivo: { backgroundColor: '#0f766e', borderColor: '#0f766e' },
  filtroChipTxt: { fontSize: 12, fontWeight: '700', color: COLORS.textMuted },
  filtroChipTxtActivo: { color: '#fff' },
  card: { backgroundColor: COLORS.white, borderRadius: 14, padding: 12, marginBottom: 10, borderWidth: 1.5, borderColor: COLORS.border, ...SHADOW },
  reciboWrap: { marginTop: 8, paddingBottom: 8, overflow: 'visible', alignItems: 'center' },
  cardCobrado: { borderColor: COLORS.success, backgroundColor: '#f0fdf4' },
  cardNoPago: { borderColor: COLORS.danger, backgroundColor: '#fef2f2' },
  cardHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 },
  cardInfo: { flex: 1, minWidth: 0, paddingRight: 4 },
  cliente: { fontSize: 15, fontWeight: '800', color: COLORS.text },
  badgeRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 4, marginTop: 4 },
  badge: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 },
  badgeVencido: { backgroundColor: '#fef3c7', borderWidth: 1, borderColor: '#f59e0b' },
  badgeVencidoTxt: { color: '#b45309' },
  badgeFueraDia: { backgroundColor: '#eff6ff', borderWidth: 1, borderColor: '#93c5fd' },
  badgeFueraDiaTxt: { color: '#1d4ed8' },
  badgeTocaHoy: { backgroundColor: '#ecfdf5', borderWidth: 1, borderColor: '#6ee7b7' },
  badgeTocaHoyTxt: { color: '#047857' },
  badgeTxt: { fontSize: 9, fontWeight: '800' },
  fueraDiaBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#eff6ff',
    padding: 14,
    borderRadius: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#93c5fd',
  },
  fueraDiaTitulo: { fontSize: 14, fontWeight: '800', color: '#1e3a8a' },
  fueraDiaSub: { fontSize: 12, color: '#1d4ed8', marginTop: 2 },
  modalFueraOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.45)',
    justifyContent: 'flex-end',
  },
  modalFueraCard: {
    backgroundColor: COLORS.bgScreen,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    padding: 16,
    paddingBottom: 28,
    maxHeight: '85%',
  },
  modalFueraHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  modalFueraTitulo: { fontSize: 17, fontWeight: '800', color: COLORS.text },
  modalFueraHint: { fontSize: 13, color: COLORS.textMuted, marginBottom: 12 },
  modalFueraEmpty: {
    textAlign: 'center',
    color: COLORS.textMuted,
    paddingVertical: 24,
    fontSize: 13,
  },
  modalFueraRow: {
    backgroundColor: COLORS.white,
    borderRadius: 14,
    padding: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  modalFueraNombre: { fontSize: 15, fontWeight: '800', color: COLORS.text },
  modalFueraMeta: { fontSize: 12, color: COLORS.textMuted, marginTop: 4, lineHeight: 16 },
  modalFueraVence: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.textMuted,
    marginTop: 6,
  },
  modalFueraVenceDanger: { color: COLORS.danger },
  modalFueraSaldo: { fontSize: 12, color: '#0f766e', marginTop: 6, fontWeight: '700' },
  modalFueraMonto: { fontSize: 15, fontWeight: '900', color: COLORS.success },
  modalFueraAcciones: { marginTop: 12, gap: 10 },
  modalFueraBtnTxtCol: { flex: 1 },
  modalFueraBtnSec: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#e0f2fe',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 14,
    minHeight: 56,
    borderWidth: 1,
    borderColor: '#bae6fd',
  },
  modalFueraBtnSecTxt: { fontSize: 14, fontWeight: '800', color: '#0369a1' },
  modalFueraBtnSecSub: { fontSize: 11, color: '#0284c7', marginTop: 2, fontWeight: '600' },
  modalFueraBtnSecDisabled: { opacity: 0.7 },
  modalFueraBtnAgregado: {
    backgroundColor: '#f0fdf4',
    borderColor: '#86efac',
  },
  modalFueraBtnAgregadoTxt: { color: '#15803d' },
  modalFueraBtnAgregadoSub: { color: '#16a34a' },
  modalFueraBtnPri: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#0f766e',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 14,
    minHeight: 56,
  },
  modalFueraBtnPriTxt: { fontSize: 14, fontWeight: '800', color: '#fff' },
  modalFueraBtnPriSub: { fontSize: 11, color: 'rgba(255,255,255,0.85)', marginTop: 2, fontWeight: '600' },
  modalNoPagoOverlay: { flex: 1, justifyContent: 'flex-end' },
  modalNoPagoBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(15,23,42,0.5)',
  },
  modalNoPagoSheet: {
    backgroundColor: COLORS.white,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 28,
  },
  modalNoPagoHandle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#e2e8f0',
    marginBottom: 14,
  },
  modalNoPagoHead: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    marginBottom: 6,
  },
  modalNoPagoIconWrap: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: COLORS.dangerBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalNoPagoTitulo: { fontSize: 18, fontWeight: '800', color: COLORS.text },
  modalNoPagoCliente: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.textMuted,
    marginTop: 2,
  },
  modalNoPagoClose: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalNoPagoSub: {
    fontSize: 13,
    color: COLORS.textMuted,
    marginBottom: 14,
    marginLeft: 56,
  },
  modalNoPagoLista: { gap: 10, marginBottom: 6 },
  motivoNoPagoBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 14,
    paddingVertical: 14,
    paddingHorizontal: 14,
  },
  motivoNoPagoIcono: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  motivoNoPagoTxt: { flex: 1, fontSize: 15, fontWeight: '800' },
  motivoNoPagoCancelar: {
    marginTop: 10,
    paddingVertical: 15,
    borderRadius: 14,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  motivoNoPagoCancelarTxt: {
    fontSize: 15,
    fontWeight: '800',
    color: COLORS.textMuted,
    textAlign: 'center',
  },
  meta: { fontSize: 11, color: COLORS.textMuted, marginTop: 2, fontWeight: '600' },
  cobradorAsig: { fontSize: 11, color: '#1d4ed8', marginTop: 2, fontWeight: '600' },
  direccion: { fontSize: 11, color: COLORS.text, marginTop: 2 },
  metaFinRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    marginTop: 3,
  },
  saldo: { fontSize: 11, color: '#0f766e', fontWeight: '700' },
  vence: {
    fontSize: 11,
    color: '#475569',
    fontWeight: '700',
    backgroundColor: '#f1f5f9',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    overflow: 'hidden',
  },
  venceDanger: {
    color: '#b91c1c',
    backgroundColor: '#fef2f2',
  },
  horaCobro: { fontSize: 11, color: COLORS.primary, marginTop: 2, fontWeight: '600' },
  monto: { fontSize: 17, fontWeight: '900', color: COLORS.success, flexShrink: 0 },
  accionesGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10, alignItems: 'center' },
  btnMaps: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: '#eff6ff',
    borderWidth: 1,
    borderColor: '#93c5fd',
  },
  btnMapsTxt: { color: '#1d4ed8', fontWeight: '700', fontSize: 12 },
  btnCobrar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: '#0f766e',
  },
  btnCobrarTxt: { color: COLORS.white, fontWeight: '700', fontSize: 12 },
  btnNoPago: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: COLORS.dangerBg,
  },
  btnNoPagoTxt: { color: COLORS.danger, fontWeight: '700', fontSize: 12 },
  btnComprobante: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flex: 1,
    minWidth: 100,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: '#ecfdf5',
    borderWidth: 1,
    borderColor: '#6ee7b7',
  },
  btnComprobanteTxt: { color: '#0f766e', fontWeight: '700', fontSize: 12, flex: 1 },
  btnReporteIcono: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#fffbeb',
    borderWidth: 1,
    borderColor: '#fcd34d',
    alignItems: 'center',
    justifyContent: 'center',
  },
  alcanceWrap: {
    backgroundColor: COLORS.white,
    borderRadius: 14,
    padding: 12,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  alcanceLabel: { fontSize: 12, fontWeight: '700', color: COLORS.textMuted, marginBottom: 8 },
  alcanceChips: { flexDirection: 'row', gap: 8 },
  alcanceChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: '#ecfdf5',
    borderWidth: 1,
    borderColor: '#99f6e4',
  },
  alcanceChipActivo: { backgroundColor: '#0f766e', borderColor: '#0f766e' },
  alcanceChipTxt: { fontSize: 13, fontWeight: '700', color: '#0f766e' },
  alcanceChipTxtActivo: { color: '#fff' },
  alcanceHint: { fontSize: 11, color: COLORS.textMuted, marginTop: 8, lineHeight: 16 },
  avisoAdmin: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: '#fffbeb',
    borderWidth: 1,
    borderColor: '#fcd34d',
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
  },
  avisoAdminTxt: { flex: 1, fontSize: 12, color: '#92400e', fontWeight: '600', lineHeight: 18 },
  empty: { alignItems: 'center', padding: 40, backgroundColor: COLORS.white, borderRadius: 18 },
  emptyTxt: { fontWeight: '700', color: COLORS.text },
  emptySub: { fontSize: 12, color: COLORS.textMuted, marginTop: 8, textAlign: 'center' },
  adminCierreInfo: {
    backgroundColor: '#f0fdf4',
    borderRadius: 14,
    padding: 14,
    marginTop: 8,
    borderWidth: 1,
    borderColor: '#86efac',
  },
  adminCierreTxt: { fontSize: 12, color: '#166534', lineHeight: 18, fontWeight: '600' },
  logout: { alignItems: 'center', padding: 16, marginTop: 12 },
  logoutTxt: { color: COLORS.textMuted },
  irArribaBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 8,
    marginBottom: 4,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: '#eff6ff',
    borderWidth: 1,
    borderColor: '#bfdbfe',
  },
  irArribaTxt: { color: COLORS.primary, fontWeight: '800', fontSize: 14 },
  fabBuscar: {
    position: 'absolute',
    width: 48,
    height: 48,
    borderRadius: 24,
    zIndex: 40,
    elevation: 6,
    shadowColor: '#0f172a',
    shadowOpacity: 0.18,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
  },
  fabBuscarBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: 'rgba(255,255,255,0.72)',
    borderWidth: 1,
    borderColor: 'rgba(15,118,110,0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
