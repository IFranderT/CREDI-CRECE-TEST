import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, Alert, StyleSheet } from 'react-native';
import ViewShot from 'react-native-view-shot';
import * as Print from 'expo-print';
import { BrandMark } from './BrandLogo';
import LegalFooter from './LegalFooter';
import { FaIcon } from './ui';
import { BRAND, lineaLegalRecibo } from '../constants/brand';
import { COLORS, fmt, SHADOW } from '../constants/theme';
import { formatearFechaNI, normalizarFechaISO } from '../utils/prestamoFechas';
import {
  mensajeComprobanteDesdeRecibo,
  resolverVencimientoMensaje,
} from '../utils/documentoDesembolso';
import { adminCampoResumenCobro } from '../services/adminCampoCloud';
import { obtenerPagoSyncConfirmado, obtenerResumenCobroPrestamo } from '../database/queries';
import {
  armarReciboConVencimiento,
  calcularVencimientoRecibo,
} from '../utils/reciboVencimiento';
import {
  compartirComprobanteImagenManual,
  compartirWhatsAppCliente,
  limpiarArchivoDiferido,
  normalizarTelefonoWhatsApp,
} from '../services/whatsapp';

function reciboYaEnNube(recibo) {
  if (!recibo) return false;
  if (recibo.cloudConfirmed === true) return true;
  if (Number(recibo.is_synced) === 1) return true;
  return false;
}

/**
 * Comprobante WhatsApp/imagen/impresión.
 * Por defecto no se puede compartir hasta que el cobro esté en la nube (prioridad sync).
 * Admin/abonos: pasar cloudConfirmed o is_synced=1.
 */
export default function BotonWhatsApp({
  reciboData,
  compact = true,
  /** Si false, no exige sync (p. ej. pantallas admin con pago ya en TiDB). */
  requiereSyncNube = true,
  onReintentarSync = null,
}) {
  const viewShotRef = useRef(null);
  const [procesando, setProcesando] = useState(null);
  const [dato, setDato] = useState(reciboData || {});
  const [syncOk, setSyncOk] = useState(() => !requiereSyncNube || reciboYaEnNube(reciboData));
  const [reintentando, setReintentando] = useState(false);

  useEffect(() => {
    setDato(reciboData || {});
    if (!requiereSyncNube || reciboYaEnNube(reciboData)) {
      setSyncOk(true);
    } else {
      setSyncOk(false);
    }
  }, [reciboData, requiereSyncNube]);

  // Poll SQLite hasta is_synced=1 (tras push en background).
  useEffect(() => {
    if (!requiereSyncNube || syncOk) return;
    const pagoId = reciboData?.pagoId || reciboData?.pago_id || reciboData?.id;
    if (!pagoId) return;

    let cancelado = false;
    const check = async () => {
      try {
        const ok = await obtenerPagoSyncConfirmado(pagoId);
        if (!cancelado && ok) setSyncOk(true);
      } catch {
        /* offline / db */
      }
    };
    void check();
    // Poll corto: el bloqueo sigue siendo is_synced=1; solo se detecta antes.
    const t = setInterval(check, 400);
    return () => {
      cancelado = true;
      clearInterval(t);
    };
  }, [reciboData?.pagoId, reciboData?.pago_id, reciboData?.id, requiereSyncNube, syncOk]);

  useEffect(() => {
    const pid = reciboData?.prestamoId ?? reciboData?.prestamo_id;
    if (!pid || calcularVencimientoRecibo(reciboData)) return;

    let cancelado = false;
    void (async () => {
      const local = await obtenerResumenCobroPrestamo(pid);
      if (!cancelado && local?.prestamo) {
        setDato((prev) => {
          const saldoPrev =
            prev.saldoRestante != null && Number.isFinite(Number(prev.saldoRestante))
              ? Number(prev.saldoRestante)
              : null;
          return armarReciboConVencimiento(prev, null, local.prestamo, {
            ultima_fecha_cuota: local.ultima_fecha_cuota,
            // No pisar el saldo del cobro con el saldo actual del préstamo.
            ...(saldoPrev != null ? { saldoRestante: saldoPrev } : {}),
          });
        });
        if (
          calcularVencimientoRecibo(
            armarReciboConVencimiento(reciboData, null, local.prestamo, {
              ultima_fecha_cuota: local.ultima_fecha_cuota,
            })
          )
        ) {
          return;
        }
      }
      try {
        const res = await adminCampoResumenCobro(pid);
        if (cancelado || !res?.success) return;
        const prestamo = res.data?.prestamo;
        if (!prestamo) return;
        setDato((prev) => {
          const saldoPrev =
            prev.saldoRestante != null && Number.isFinite(Number(prev.saldoRestante))
              ? Number(prev.saldoRestante)
              : null;
          return armarReciboConVencimiento(prev, null, prestamo, {
            ultima_fecha_cuota: res.data?.ultima_fecha_cuota,
            ...(saldoPrev != null ? { saldoRestante: saldoPrev } : {}),
          });
        });
      } catch {
        /* sin conexión */
      }
    })();

    return () => {
      cancelado = true;
    };
  }, [reciboData]);

  const d = useMemo(() => armarReciboConVencimiento(dato), [dato]);
  const tieneTelefono = !!normalizarTelefonoWhatsApp(d.telefono);

  const completarDato = async () => {
    let next = armarReciboConVencimiento(dato);
    if (calcularVencimientoRecibo(next)) return next;

    const pid = next.prestamoId ?? next.prestamo_id;
    if (!pid) return next;

    const local = await obtenerResumenCobroPrestamo(pid);
    if (local?.prestamo) {
      next = armarReciboConVencimiento(next, null, local.prestamo, {
        ultima_fecha_cuota: local.ultima_fecha_cuota,
        ...(next.saldoRestante != null && Number.isFinite(Number(next.saldoRestante))
          ? { saldoRestante: Number(next.saldoRestante) }
          : {}),
      });
      if (calcularVencimientoRecibo(next)) {
        setDato(next);
        return next;
      }
    }

    try {
      const res = await adminCampoResumenCobro(pid);
      if (res?.success && res.data?.prestamo) {
        next = armarReciboConVencimiento(next, null, res.data.prestamo, {
          ultima_fecha_cuota: res.data?.ultima_fecha_cuota,
          ...(next.saldoRestante != null && Number.isFinite(Number(next.saldoRestante))
            ? { saldoRestante: Number(next.saldoRestante) }
            : {}),
        });
        setDato(next);
      }
    } catch {
      /* offline */
    }
    return next;
  };

  const capturarRecibo = async () => {
    if (!viewShotRef.current) throw new Error('Vista no disponible');
    await new Promise((r) => setTimeout(r, 420));
    return viewShotRef.current.capture({
      format: 'png',
      quality: 1,
      result: 'tmpfile',
    });
  };

  const bloquearPorSync = requiereSyncNube && !syncOk;

  const avisarSyncPendiente = () => {
    Alert.alert(
      'Espere la nube',
      'El cobro aún no está confirmado en el servidor. Cuando se sincronice podrá enviar el comprobante.'
    );
  };

  const conCaptura = async (modo, fn) => {
    if (bloquearPorSync) {
      avisarSyncPendiente();
      return;
    }
    if (!d?.pagoId && !d?.monto) return;
    setProcesando(modo);
    let uri = null;
    let completo = d;
    try {
      completo = await completarDato();
      await new Promise((r) => setTimeout(r, 320));
      uri = await capturarRecibo();
      await fn(uri, completo);
    } catch {
      Alert.alert('Error', 'No se pudo completar la acción del comprobante.');
    } finally {
      if (uri) limpiarArchivoDiferido(uri);
      setProcesando(null);
    }
  };

  const enviarImagen = () => {
    if (bloquearPorSync) {
      avisarSyncPendiente();
      return;
    }
    void conCaptura('image', async (uri) => {
      const res = await compartirComprobanteImagenManual(uri);
      if (!res.success) {
        Alert.alert('Imagen', res.message || 'No se pudo abrir el menú de compartir.');
      }
    });
  };

  const enviarTexto = async () => {
    if (bloquearPorSync) {
      avisarSyncPendiente();
      return;
    }
    if (!d?.monto) return;
    if (!tieneTelefono) {
      Alert.alert(
        'WhatsApp texto',
        'Registre el teléfono del cliente (8 dígitos) para abrir el chat directo con el mensaje.'
      );
      return;
    }
    setProcesando('text');
    try {
      const completo = await completarDato();
      const res = await compartirWhatsAppCliente(
        completo.telefono,
        mensajeComprobanteDesdeRecibo(completo)
      );
      if (!res.success) {
        Alert.alert('WhatsApp', res.message || 'No se pudo abrir WhatsApp.');
      }
    } catch {
      Alert.alert('Error', 'No se pudo abrir WhatsApp con el mensaje.');
    } finally {
      setProcesando(null);
    }
  };

  const imprimir = () => {
    if (bloquearPorSync) {
      avisarSyncPendiente();
      return;
    }
    void conCaptura('print', async (uri, completo) => {
      const rec = completo || d;
      try {
        await Print.printAsync({ uri });
      } catch {
        try {
          await Print.printAsync({ html: generarHtmlRecibo(rec) });
        } catch {
          Alert.alert('Error', 'No se pudo imprimir. Verifique que haya una impresora configurada.');
        }
      }
    });
  };

  const reintentarSync = async () => {
    if (!onReintentarSync || reintentando) return;
    setReintentando(true);
    try {
      await onReintentarSync();
      const pagoId = reciboData?.pagoId || reciboData?.pago_id || reciboData?.id;
      if (pagoId && (await obtenerPagoSyncConfirmado(pagoId))) {
        setSyncOk(true);
      }
    } catch {
      Alert.alert('Sync', 'No se pudo sincronizar. Revise la conexión e intente de nuevo.');
    } finally {
      setReintentando(false);
    }
  };

  const fechaVencimiento = resolverVencimientoMensaje(d) || d.fechaVencimiento;
  const textoVencimiento = formatearFechaNI(fechaVencimiento);
  const fechaCobroIso = d.fechaPago ? normalizarFechaISO(d.fechaPago, null) : null;
  const fecha = fechaCobroIso
    ? (() => {
        const fp = String(d.fechaPago || '');
        const tieneHora = fp.includes('T') && /\d{2}:\d{2}/.test(fp);
        if (!tieneHora) return formatearFechaNI(fechaCobroIso);
        const dt = new Date(fp.includes('T') ? fp : `${fechaCobroIso}T12:00:00`);
        return Number.isNaN(dt.getTime())
          ? formatearFechaNI(fechaCobroIso)
          : dt.toLocaleString('es-NI', { dateStyle: 'medium', timeStyle: 'short' });
      })()
    : '—';
  const esLiquidacion = d.liquidacion;

  return (
    <View style={[styles.wrap, compact && styles.wrapCompact]}>
      <ViewShot ref={viewShotRef} options={{ format: 'png', quality: 1 }} collapsable={false}>
        <View style={styles.ticket} collapsable={false}>
          <View style={styles.headerBand}>
            <BrandMark size="md" light showSlogan={false} />
            <View style={styles.headerBadge}>
              <Text style={styles.headerBadgeTxt}>
                {esLiquidacion ? 'LIQUIDACIÓN DE DEUDA' : 'COMPROBANTE DE PAGO'}
              </Text>
            </View>
          </View>

          <View style={styles.body}>
            <View style={styles.montoBox}>
              <Text style={styles.montoLabel}>MONTO RECIBIDO</Text>
              <Text style={styles.montoVal}>{fmt(d.monto)}</Text>
              {esLiquidacion ? (
                <Text style={styles.liqChipTxt}>Deuda cancelada · interés recalculado</Text>
              ) : null}
            </View>

            <View style={styles.divider} />

            <View style={styles.grid}>
              <Fila label="Cliente" value={d.cliente} />
              {d.codigo_cliente || d.cliente_id ? (
                <Fila label="Código cliente" value={d.codigo_cliente || d.cliente_id} mono />
              ) : null}
              {d.cedula ? <Fila label="Cédula" value={d.cedula} /> : null}
              <Fila label="Saldo restante" value={fmt(d.saldoRestante)} highlight />
              <Fila label="Cobrador" value={d.cobrador} />
              <Fila label="Referencia" value={d.pagoId?.slice(0, 8)?.toUpperCase()} mono />
              <Fila label="Fecha de cobro" value={fecha} />
              <Fila label="Vencimiento crédito" value={textoVencimiento} highlight last />
            </View>
          </View>

          <View style={styles.footer}>
            <LegalFooter variant="receiptCompact" />
          </View>

          <View style={styles.stripe}>
            <View style={styles.stripeBlue} />
            <View style={styles.stripeRed} />
          </View>
        </View>
      </ViewShot>

      {bloquearPorSync ? (
        <View style={styles.syncBanner}>
          <FaIcon name="cloud-upload-alt" size={16} color="#b45309" />
          <Text style={styles.syncBannerTxt}>
            Subiendo cobro a la nube… El comprobante se habilita al confirmarse.
          </Text>
          {onReintentarSync ? (
            <TouchableOpacity
              style={styles.syncRetry}
              onPress={() => void reintentarSync()}
              disabled={reintentando}
            >
              <Text style={styles.syncRetryTxt}>{reintentando ? 'Subiendo…' : 'Reintentar sync'}</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}

      <View style={[styles.acciones, compact && styles.accionesCompact]}>
        <TouchableOpacity
          style={[styles.btn, styles.btnImage, bloquearPorSync && styles.btnDisabled]}
          onPress={enviarImagen}
          disabled={!!procesando || bloquearPorSync}
        >
          <FaIcon name="image" size={15} color={bloquearPorSync ? '#94a3b8' : '#128C7E'} />
          <Text style={[styles.btnImageTxt, bloquearPorSync && styles.btnTxtDisabled]}>
            {procesando === 'image' ? 'Generando…' : 'Imagen'}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[
            styles.btn,
            styles.btnWa,
            (!tieneTelefono || bloquearPorSync) && styles.btnDisabled,
          ]}
          onPress={enviarTexto}
          disabled={!!procesando || bloquearPorSync}
        >
          <FaIcon name="whatsapp" size={15} color="#fff" brand />
          <Text style={styles.btnWaTxt}>
            {procesando === 'text' ? 'Abriendo…' : 'Texto WA'}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.btn, styles.btnPrint, bloquearPorSync && styles.btnDisabled]}
          onPress={imprimir}
          disabled={!!procesando || bloquearPorSync}
        >
          <FaIcon name="print" size={15} color={bloquearPorSync ? '#94a3b8' : COLORS.primary} />
          <Text style={[styles.btnPrintTxt, bloquearPorSync && styles.btnTxtDisabled]}>
            {procesando === 'print' ? 'Imprimiendo…' : 'Imprimir'}
          </Text>
        </TouchableOpacity>
      </View>

      <Text style={styles.hint}>
        {bloquearPorSync
          ? 'Prioridad: confirmar el cobro en la nube antes de compartir el comprobante.'
          : 'Imagen: elige contacto en el menú · Texto WA: mensaje con emoji al número del cliente · Imprimir: ticket'}
      </Text>
    </View>
  );
}

function Fila({ label, value, highlight, mono, last }) {
  return (
    <View style={[styles.gridRow, last && styles.gridRowLast]}>
      <Text style={styles.lbl}>{label}</Text>
      <Text style={[styles.val, highlight && styles.valHighlight, mono && styles.valMono]}>
        {value || '—'}
      </Text>
    </View>
  );
}

function generarHtmlRecibo(d) {
  const fecha = (d.fechaPago ? new Date(d.fechaPago) : new Date()).toLocaleString('es-NI');
  const venc = formatearFechaNI(resolverVencimientoMensaje(d) || d.fechaVencimiento);
  const monto = fmt(d.monto);
  const saldo = fmt(d.saldoRestante);
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>Comprobante Credi Crece</title>
<style>
  body{font-family:Arial,sans-serif;padding:24px;color:#0f172a}
  h1{color:#1E6DB7;margin:0 0 4px;font-size:22px}
  h2{color:#E52329;margin:0 0 16px;font-size:22px;display:inline}
  .sub{color:#64748b;font-size:12px;margin-bottom:20px}
  .monto{font-size:32px;font-weight:800;color:#1E6DB7;margin:16px 0}
  table{width:100%;border-collapse:collapse}
  td{padding:8px 0;border-bottom:1px solid #e2e8f0;font-size:13px}
  td:first-child{color:#64748b;font-weight:600;width:40%}
  td:last-child{text-align:right;font-weight:700}
  .foot{margin-top:20px;font-size:11px;color:#64748b;text-align:center}
</style></head><body>
  <h1>CREDI</h1><h2> CRECE</h2>
  <div class="sub">${BRAND.slogan} · ${lineaLegalRecibo()}</div>
  <div style="background:#eff6ff;padding:6px 14px;border-radius:20px;font-size:11px;font-weight:800;color:#1E6DB7;display:inline-block;margin-bottom:12px">RUC ${BRAND.ruc}</div>
  <div style="background:#eff6ff;padding:8px 12px;border-radius:8px;font-size:11px;font-weight:700;color:#1E6DB7;display:inline-block">COMPROBANTE DE PAGO</div>
  <div class="monto">${monto}</div>
  <table>
    <tr><td>Cliente</td><td>${d.cliente || ''}</td></tr>
    ${d.codigo_cliente || d.cliente_id ? `<tr><td>Código cliente</td><td>${d.codigo_cliente || d.cliente_id}</td></tr>` : ''}
    ${d.cedula ? `<tr><td>Cédula</td><td>${d.cedula}</td></tr>` : ''}
    <tr><td>Saldo restante</td><td>${saldo}</td></tr>
    <tr><td>Cobrador</td><td>${d.cobrador || ''}</td></tr>
    <tr><td>Referencia</td><td>${(d.pagoId || '').slice(0, 8).toUpperCase()}</td></tr>
    <tr><td>Fecha de cobro</td><td>${fecha}</td></tr>
    <tr><td>Vencimiento crédito</td><td>${venc}</td></tr>
  </table>
  <div class="foot">Documento válido como comprobante de pago · ${lineaLegalRecibo()}</div>
</body></html>`;
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', marginVertical: 8, width: '100%' },
  wrapCompact: { marginVertical: 6 },
  ticket: {
    width: 320,
    backgroundColor: '#ffffff',
    borderRadius: 20,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: COLORS.border,
    alignSelf: 'center',
    ...SHADOW,
  },
  headerBand: {
    backgroundColor: BRAND.colors.blue,
    paddingTop: 16,
    paddingBottom: 12,
    paddingHorizontal: 16,
    alignItems: 'center',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
  },
  headerBadge: {
    marginTop: 8,
    backgroundColor: 'rgba(255,255,255,0.18)',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.35)',
  },
  headerBadgeTxt: {
    fontSize: 9,
    fontWeight: '800',
    color: '#fff',
    letterSpacing: 1,
  },
  body: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8 },
  montoBox: { alignItems: 'center' },
  montoLabel: { fontSize: 9, color: COLORS.textMuted, fontWeight: '800', letterSpacing: 1.1 },
  montoVal: { fontSize: 32, fontWeight: '900', color: BRAND.colors.blue, marginTop: 2, lineHeight: 36 },
  liqChipTxt: { fontSize: 9, fontWeight: '700', color: '#047857', marginTop: 4, textAlign: 'center' },
  divider: { height: 1, backgroundColor: COLORS.border, marginVertical: 10 },
  grid: { gap: 0 },
  gridRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 10,
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  gridRowLast: { borderBottomWidth: 0, paddingBottom: 4 },
  lbl: { fontSize: 11, color: COLORS.textMuted, fontWeight: '600', flex: 1 },
  val: {
    fontSize: 12,
    color: COLORS.text,
    fontWeight: '700',
    flex: 1.2,
    textAlign: 'right',
    flexShrink: 1,
  },
  valHighlight: { color: BRAND.colors.blue },
  valMono: { fontFamily: 'monospace', fontSize: 11 },
  footer: {
    backgroundColor: '#f8fafc',
    paddingTop: 8,
    paddingBottom: 10,
    paddingHorizontal: 12,
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  stripe: {
    flexDirection: 'row',
    height: 4,
    borderBottomLeftRadius: 20,
    borderBottomRightRadius: 20,
    overflow: 'hidden',
  },
  stripeBlue: { flex: 1, backgroundColor: BRAND.colors.blue },
  stripeRed: { flex: 1, backgroundColor: BRAND.colors.red },
  acciones: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
    width: 320,
    alignSelf: 'center',
  },
  accionesCompact: { width: '100%', maxWidth: 320 },
  btn: {
    flex: 1,
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 12,
    paddingHorizontal: 4,
    borderRadius: 12,
    minHeight: 56,
  },
  btnImage: {
    backgroundColor: '#ecfdf5',
    borderWidth: 1.5,
    borderColor: '#25D366',
  },
  btnImageTxt: { color: '#128C7E', fontWeight: '800', fontSize: 11, textAlign: 'center' },
  btnWa: { backgroundColor: '#25D366' },
  btnWaTxt: { color: '#fff', fontWeight: '800', fontSize: 11, textAlign: 'center' },
  btnDisabled: { opacity: 0.45, backgroundColor: '#f1f5f9', borderColor: '#cbd5e1' },
  btnTxtDisabled: { color: '#94a3b8' },
  btnPrint: {
    backgroundColor: COLORS.white,
    borderWidth: 1.5,
    borderColor: COLORS.primary,
  },
  btnPrintTxt: { color: COLORS.primary, fontWeight: '800', fontSize: 11, textAlign: 'center' },
  syncBanner: {
    width: 320,
    maxWidth: '100%',
    alignSelf: 'center',
    marginTop: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: '#fffbeb',
    borderWidth: 1,
    borderColor: '#fbbf24',
    alignItems: 'center',
    gap: 8,
  },
  syncBannerTxt: {
    fontSize: 12,
    fontWeight: '700',
    color: '#92400e',
    textAlign: 'center',
    lineHeight: 16,
  },
  syncRetry: {
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: '#b45309',
  },
  syncRetryTxt: { color: '#fff', fontWeight: '800', fontSize: 12 },
  hint: {
    marginTop: 8,
    fontSize: 10,
    color: COLORS.textMuted,
    textAlign: 'center',
    paddingHorizontal: 8,
    maxWidth: 320,
    lineHeight: 14,
  },
});
