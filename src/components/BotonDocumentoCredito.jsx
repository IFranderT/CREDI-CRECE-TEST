import React, { useMemo, useRef, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, Alert, StyleSheet } from 'react-native';
import ViewShot from 'react-native-view-shot';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { BrandMark } from './BrandLogo';
import LegalFooter from './LegalFooter';
import { FaIcon } from './ui';
import { BRAND, lineaLegalRecibo } from '../constants/brand';
import { COLORS, fmt, SHADOW } from '../constants/theme';
import { formatearFechaNI } from '../utils/prestamoFechas';
import { formatearMesesFinancieros } from '../utils/finanzas';
import { etiquetasDiasLegibles, parseDiasCobro } from '../utils/frecuenciaCobro';
import { codigoCliente } from '../utils/cliente';
import {
  mensajeDocumentoDesembolsoCliente,
  enriquecerDocumentoDesembolso,
  planCobroDesdeDocumento,
  resolverEfectivoDocumentoRenovacion,
} from '../utils/documentoDesembolso';
import { actualizarNumeroReciboFisico } from '../database/queries';
import { adminPatchReciboFisico } from '../services/adminCloud';
import { sincronizarCobrador } from '../services/cobradorEngine';
import {
  compartirComprobanteImagenManual,
  compartirWhatsAppCliente,
  limpiarArchivoDiferido,
  normalizarTelefonoWhatsApp,
} from '../services/whatsapp';

/**
 * Documento de desembolso / renovación: recibo físico + compartir (WA, imagen, PDF, imprimir).
 * @param {object} props
 * @param {object} props.documento - datos para ticket y mensajes (ver mensajeDocumentoDesembolso)
 * @param {string} props.prestamoId
 * @param {string} [props.telefono]
 * @param {string} [props.numeroReciboFisico]
 * @param {boolean} [props.modoNube] - admin: guarda directo en TiDB
 * @param {string} [props.cobradorId] - sync local tras guardar recibo
 * @param {boolean} [props.compact]
 */
export default function BotonDocumentoCredito({
  documento,
  prestamoId,
  telefono,
  numeroReciboFisico: reciboInicial = '',
  modoNube = false,
  desembolsadoPorAdmin = false,
  cobradorId = null,
  compact = true,
}) {
  const viewShotRef = useRef(null);
  const [procesando, setProcesando] = useState(null);
  const [numeroRecibo, setNumeroRecibo] = useState(reciboInicial || '');
  const [guardandoRecibo, setGuardandoRecibo] = useState(false);

  const d = useMemo(() => {
    const base = {
      ...documento,
      prestamoNuevoId: documento?.prestamoNuevoId || prestamoId,
      numeroReciboFisico: numeroRecibo.trim() || documento?.numeroReciboFisico || null,
    };
    return enriquecerDocumentoDesembolso(
      {
        ...base,
        codigo_cliente: codigoCliente(base.codigo_cliente ?? base.cliente_id ?? documento),
        cliente_id: base.cliente_id ?? (codigoCliente(documento) || null),
      },
      { desembolsadoPorAdmin: desembolsadoPorAdmin || modoNube }
    );
  }, [documento, prestamoId, numeroRecibo, desembolsadoPorAdmin, modoNube]);

  const planCobro = useMemo(() => planCobroDesdeDocumento(d), [d]);

  const tieneTelefono = !!normalizarTelefonoWhatsApp(telefono);
  const esRenovacion = d.tipo === 'renovacion';
  const tituloDoc = esRenovacion ? 'RENOVACIÓN DE CRÉDITO' : 'NUEVO DESEMBOLSO';

  const guardarReciboFisico = async () => {
    const n = String(numeroRecibo || '').trim();
    if (!n) return Alert.alert('Recibo físico', 'Ingrese el número del recibo firmado.');
    if (!prestamoId) return Alert.alert('Error', 'Falta referencia del préstamo.');
    setGuardandoRecibo(true);
    try {
      if (modoNube) {
        const res = await adminPatchReciboFisico(prestamoId, n);
        if (!res.success) {
          Alert.alert('Error', res.message || 'No se pudo guardar en la nube.');
          return;
        }
      } else {
        await actualizarNumeroReciboFisico(prestamoId, n);
        if (cobradorId) {
          void sincronizarCobrador(cobradorId, { redescargarRuta: false });
        }
      }
      Alert.alert('Listo', 'Número de recibo físico registrado.');
    } catch (e) {
      Alert.alert('Error', e.message || 'No se pudo guardar el recibo físico.');
    } finally {
      setGuardandoRecibo(false);
    }
  };

  const capturar = async () => {
    if (!viewShotRef.current) throw new Error('Vista no disponible');
    await new Promise((r) => setTimeout(r, 280));
    return viewShotRef.current.capture({ format: 'png', quality: 1, result: 'tmpfile' });
  };

  const conCaptura = async (modo, fn) => {
    setProcesando(modo);
    let uri = null;
    try {
      uri = await capturar();
      await fn(uri);
    } catch {
      Alert.alert('Error', 'No se pudo completar la acción del documento.');
    } finally {
      if (uri) limpiarArchivoDiferido(uri);
      setProcesando(null);
    }
  };

  const enviarTexto = async () => {
    if (!tieneTelefono) {
      Alert.alert('WhatsApp', 'Registre el teléfono del cliente (8 dígitos).');
      return;
    }
    setProcesando('text');
    try {
      const msg = mensajeDocumentoDesembolsoCliente({
        ...d,
        nombreCliente: d.clienteNombre || d.nombreCliente,
        diasCobro: d.diasCobro || d.dias_de_cobro,
      });
      const res = await compartirWhatsAppCliente(telefono, msg);
      if (!res.success) Alert.alert('WhatsApp', res.message || 'No se pudo abrir WhatsApp.');
    } finally {
      setProcesando(null);
    }
  };

  const enviarPdf = () => {
    void conCaptura('pdf', async () => {
      try {
        const html = generarHtmlDocumento(d, tituloDoc);
        const { uri: pdfUri } = await Print.printToFileAsync({ html });
        if (await Sharing.isAvailableAsync()) {
          await Sharing.shareAsync(pdfUri, {
            mimeType: 'application/pdf',
            dialogTitle: 'Documento de crédito (PDF)',
            UTI: 'com.adobe.pdf',
          });
          limpiarArchivoDiferido(pdfUri);
        } else {
          Alert.alert('PDF', 'Compartir no disponible en este dispositivo.');
        }
      } catch (e) {
        Alert.alert('PDF', e.message || 'No se pudo generar el PDF.');
      }
    });
  };

  const imprimir = () => {
    void conCaptura('print', async (uri) => {
      try {
        await Print.printAsync({ uri });
      } catch {
        try {
          await Print.printAsync({ html: generarHtmlDocumento(d, tituloDoc) });
        } catch {
          Alert.alert('Error', 'No se pudo imprimir.');
        }
      }
    });
  };

  const efRenov = esRenovacion ? resolverEfectivoDocumentoRenovacion(d) : null;
  const montoDestacado = esRenovacion
    ? fmt(efRenov.efectivoAEntregar)
    : fmt(d.montoDesembolso ?? d.efectivoEntregar);

  return (
    <View style={[styles.wrap, compact && styles.wrapCompact]}>
      <View style={styles.reciboBox}>
        <Text style={styles.reciboLbl}>N° recibo físico (puede registrarlo después)</Text>
        <View style={styles.reciboRow}>
          <TextInput
            style={styles.reciboInput}
            value={numeroRecibo}
            onChangeText={setNumeroRecibo}
            placeholder="Ej. 00125"
            placeholderTextColor={COLORS.textLight}
          />
          <TouchableOpacity
            style={[styles.btnGuardar, guardandoRecibo && styles.btnDisabled]}
            onPress={guardarReciboFisico}
            disabled={guardandoRecibo}
          >
            <FaIcon name="save" size={14} color="#fff" />
            <Text style={styles.btnGuardarTxt}>{guardandoRecibo ? '…' : 'Guardar'}</Text>
          </TouchableOpacity>
        </View>
      </View>

      <ViewShot ref={viewShotRef} options={{ format: 'png', quality: 1 }} collapsable={false}>
        <View style={styles.ticket} collapsable={false}>
          <View style={styles.headerBand}>
            <BrandMark size="md" light showSlogan={false} />
            <View style={styles.headerBadge}>
              <Text style={styles.headerBadgeTxt}>{tituloDoc}</Text>
            </View>
          </View>

          <View style={styles.body}>
            <View style={styles.montoBox}>
              <Text style={styles.montoLabel}>
                {esRenovacion ? 'EFECTIVO A ENTREGAR' : 'MONTO DESEMBOLSADO'}
              </Text>
              <Text style={styles.montoVal}>{montoDestacado}</Text>
            </View>
            <View style={styles.divider} />
            <View style={styles.grid}>
              <Fila label="Cliente" value={d.clienteNombre} />
              {d.codigo_cliente || d.cliente_id ? (
                <Fila label="Código cliente" value={d.codigo_cliente || d.cliente_id} mono />
              ) : null}
              {d.cedula ? <Fila label="Cédula" value={d.cedula} /> : null}
              <Fila label="Fecha desembolso" value={formatearFechaNI(d.fechaDesembolso)} />
              {esRenovacion ? (
                <>
                  <Fila
                    label="Monto recibo (renovación)"
                    value={fmt(d.baseNominal ?? d.nuevoDesembolso ?? d.montoDesembolso)}
                    highlight
                  />
                  <Fila
                    label="Saldo anterior (cobro)"
                    value={fmt(d.saldoAnterior ?? d.pagoSaldoAnterior ?? 0)}
                  />
                  <Fila
                    label={efRenov.labelDetalle}
                    value={fmt(efRenov.valorDetalle)}
                    highlight
                    sub={efRenov.caso === 'aporte' ? efRenov.nota : undefined}
                  />
                </>
              ) : null}
              <Fila label="Plazo" value={`${d.plazoSemanas} sem. (${formatearMesesFinancieros(d.plazoSemanas)})`} />
              <Fila label="Total a pagar" value={fmt(d.montoTotalPagar)} highlight />
              <Fila
                label={planCobro.esDiasMes ? 'Cuota por visita' : 'Cuota semanal'}
                value={fmt(planCobro.esDiasMes ? planCobro.cuotaDia : d.cuotaSemanal)}
              />
              {planCobro.esDiasMes && planCobro.visitasEstimadas ? (
                <Fila label="Visitas programadas" value={String(planCobro.visitasEstimadas)} />
              ) : null}
              <Fila
                label={planCobro.esDiasMes ? 'Días del mes' : 'Días de cobro'}
                value={planCobro.textoCompacto}
                sub="Sin cobro el día del desembolso"
              />
              <Fila label="Vencimiento" value={formatearFechaNI(d.fechaVencimiento)} highlight />
              <Fila
                label="Recibo físico"
                value={numeroRecibo.trim() || d.numeroReciboFisico || 'Pendiente'}
                last
              />
            </View>
            {esRenovacion ? (
              <Text style={styles.notaEntrega}>
                El saldo anterior se descuenta del efectivo y se registra como cobro del cobrador; el crédito
                anterior queda pagado.
              </Text>
            ) : null}
            {d.responsableUnificado ? (
              <Text style={styles.notaEntrega}>
                Registrado y entregado por: {d.responsableUnificado}
              </Text>
            ) : (
              <>
                {d.cobradorOpero ? (
                  <Text style={styles.notaEntrega}>Registrado por: {d.cobradorOpero}</Text>
                ) : null}
                {d.cobradorEntrega ? (
                  <Text style={styles.notaEntrega}>
                    Entrega: {d.cobradorEntrega} — recibo firmado + efectivo
                  </Text>
                ) : null}
              </>
            )}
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

      <View style={[styles.acciones, compact && styles.accionesCompact]}>
        <TouchableOpacity style={[styles.btn, styles.btnImage]} onPress={() => conCaptura('image', async (uri) => {
          const res = await compartirComprobanteImagenManual(uri);
          if (!res.success) Alert.alert('Imagen', res.message || 'No se pudo compartir.');
        })} disabled={!!procesando}>
          <FaIcon name="image" size={14} color="#128C7E" />
          <Text style={styles.btnImageTxt}>{procesando === 'image' ? '…' : 'Imagen'}</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.btn, styles.btnWa, !tieneTelefono && styles.btnDisabled]}
          onPress={enviarTexto}
          disabled={!!procesando}
        >
          <FaIcon name="whatsapp" size={14} color="#fff" brand />
          <Text style={styles.btnWaTxt}>{procesando === 'text' ? '…' : 'Texto WA'}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.btn, styles.btnPdf]} onPress={enviarPdf} disabled={!!procesando}>
          <FaIcon name="file-alt" size={14} color="#b45309" />
          <Text style={styles.btnPdfTxt}>{procesando === 'pdf' ? '…' : 'PDF'}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.btn, styles.btnPrint]} onPress={imprimir} disabled={!!procesando}>
          <FaIcon name="print" size={14} color={COLORS.primary} />
          <Text style={styles.btnPrintTxt}>{procesando === 'print' ? '…' : 'Imprimir'}</Text>
        </TouchableOpacity>
      </View>
      <Text style={styles.hint}>
        Texto WA con emojis · Imagen/PDF/imprimir usan el ticket de arriba · Guarde el N° recibo físico cuando lo tenga
      </Text>
    </View>
  );
}

function Fila({ label, value, sub, highlight, mono, last }) {
  return (
    <View style={[styles.gridRow, last && styles.gridRowLast]}>
      <Text style={styles.lbl}>{label}</Text>
      <View style={styles.valCol}>
        <Text style={[styles.val, highlight && styles.valHighlight, mono && styles.valMono]}>
          {value || '—'}
        </Text>
        {sub ? <Text style={styles.valSub}>{sub}</Text> : null}
      </View>
    </View>
  );
}

function generarHtmlDocumento(d, tituloDoc) {
  const doc = enriquecerDocumentoDesembolso(d, { desembolsadoPorAdmin: d.desembolsadoPorAdmin });
  const plan = planCobroDesdeDocumento(doc);
  const esRenovacion = doc.tipo === 'renovacion';
  const efRenov = esRenovacion ? resolverEfectivoDocumentoRenovacion(doc) : null;
  const monto = esRenovacion
    ? fmt(efRenov.efectivoAEntregar)
    : fmt(doc.montoDesembolso);
  const recibo = doc.numeroReciboFisico || 'Pendiente';
  const filasRenov = esRenovacion
    ? `<tr><td>Monto recibo</td><td>${fmt(doc.baseNominal ?? doc.nuevoDesembolso ?? doc.montoDesembolso)}</td></tr>
<tr><td>Saldo anterior (cobro)</td><td>${fmt(doc.saldoAnterior ?? doc.pagoSaldoAnterior ?? 0)}</td></tr>
<tr><td>${efRenov.labelDetalle}</td><td>${fmt(efRenov.valorDetalle)}</td></tr>`
    : '';
  const notaRenov = esRenovacion
    ? `<p style="font-size:11px;color:#065f46;margin-top:10px">${
        efRenov.caso === 'aporte'
          ? efRenov.nota
          : 'El saldo anterior se descuenta del efectivo y se registra como cobro del cobrador; el crédito anterior queda pagado.'
      }</p>`
    : '';
  const responsable = doc.responsableUnificado
    ? `<p style="font-size:12px;color:#b45309;text-align:center;margin-top:12px"><b>Registrado y entregado por:</b> ${doc.responsableUnificado}</p>`
    : [
        doc.cobradorOpero ? `<p style="font-size:12px">Registrado por: ${doc.cobradorOpero}</p>` : '',
        doc.cobradorEntrega
          ? `<p style="font-size:12px;color:#b45309">Entrega: ${doc.cobradorEntrega}</p>`
          : '',
      ].join('');
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${tituloDoc}</title>
<style>
body{font-family:Arial,sans-serif;padding:24px;color:#0f172a}
h1{color:#1E6DB7;margin:0;font-size:22px;display:inline}
h2{color:#E52329;margin:0 0 16px;font-size:22px;display:inline}
.monto{font-size:28px;font-weight:800;color:#1E6DB7;margin:16px 0}
table{width:100%;border-collapse:collapse}
td{padding:8px 0;border-bottom:1px solid #e2e8f0;font-size:13px}
td:first-child{color:#64748b;font-weight:600;width:42%}
td:last-child{text-align:right;font-weight:700}
.plan{margin:12px 0;padding:12px;background:#f0f9ff;border-radius:10px;border:1px solid #bae6fd}
.plan h3{margin:0 0 8px;font-size:12px;color:#0369a1}
.plan small{color:#64748b;font-size:10px}
.foot{margin-top:20px;font-size:11px;color:#64748b;text-align:center}
</style></head><body>
<h1>CREDI</h1><h2> CRECE</h2>
<div style="font-size:12px;color:#64748b;margin-bottom:16px">${BRAND.slogan}</div>
<div style="background:#eff6ff;padding:8px 12px;border-radius:8px;font-size:11px;font-weight:700;color:#1E6DB7;display:inline-block">${tituloDoc}</div>
<div class="monto">${esRenovacion ? 'Efectivo: ' : ''}${monto}</div>
<table>
<tr><td>Cliente</td><td>${doc.clienteNombre || ''}</td></tr>
${doc.codigo_cliente || doc.cliente_id ? `<tr><td>Código cliente</td><td>${doc.codigo_cliente || doc.cliente_id}</td></tr>` : ''}
<tr><td>Cédula</td><td>${doc.cedula || ''}</td></tr>
<tr><td>Fecha</td><td>${formatearFechaNI(doc.fechaDesembolso)}</td></tr>
${filasRenov}
<tr><td>Plazo</td><td>${doc.plazoSemanas} semanas</td></tr>
<tr><td>Total a pagar</td><td>${fmt(doc.montoTotalPagar)}</td></tr>
<tr><td>${plan.esDiasMes ? 'Cuota por visita' : 'Cuota semanal'}</td><td>${fmt(plan.esDiasMes ? plan.cuotaDia : doc.cuotaSemanal)}</td></tr>
${plan.esDiasMes && plan.visitasEstimadas ? `<tr><td>Visitas programadas</td><td>${plan.visitasEstimadas}</td></tr>` : ''}
<tr><td>${plan.esDiasMes ? 'Días del mes' : 'Días de cobro'}</td><td>${plan.textoCompacto}<br><span style="font-size:10px;color:#64748b">Sin cobro el día del desembolso</span></td></tr>
<tr><td>Vencimiento</td><td>${formatearFechaNI(doc.fechaVencimiento)}</td></tr>
<tr><td>Recibo físico</td><td>${recibo}</td></tr>
</table>
${notaRenov}
${responsable}
<div class="foot">${lineaLegalRecibo()}</div>
</body></html>`;
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', marginVertical: 8, width: '100%' },
  wrapCompact: { marginVertical: 6 },
  reciboBox: {
    width: '100%',
    maxWidth: 320,
    marginBottom: 10,
    backgroundColor: '#fffbeb',
    borderWidth: 1,
    borderColor: '#fcd34d',
    borderRadius: 12,
    padding: 10,
    alignSelf: 'center',
  },
  reciboLbl: { fontSize: 11, fontWeight: '700', color: '#92400e', marginBottom: 6 },
  reciboRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  reciboInput: {
    flex: 1,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.text,
    backgroundColor: COLORS.white,
  },
  btnGuardar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.primary,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
  },
  btnGuardarTxt: { color: '#fff', fontWeight: '800', fontSize: 12 },
  btnDisabled: { opacity: 0.55 },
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
  headerBadgeTxt: { fontSize: 9, fontWeight: '800', color: '#fff', letterSpacing: 1 },
  body: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8 },
  montoBox: { alignItems: 'center' },
  montoLabel: { fontSize: 9, fontWeight: '800', color: COLORS.textMuted, letterSpacing: 1.1 },
  montoVal: { fontSize: 32, fontWeight: '900', color: BRAND.colors.blue, marginTop: 2, lineHeight: 36 },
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
    fontWeight: '700',
    color: COLORS.text,
    flex: 1.2,
    textAlign: 'right',
    flexShrink: 1,
  },
  valHighlight: { color: BRAND.colors.blue },
  valMono: { fontFamily: 'monospace', fontSize: 11 },
  valCol: { flex: 1.2, alignItems: 'flex-end' },
  valSub: { fontSize: 8, color: COLORS.textMuted, marginTop: 2, textAlign: 'right' },
  notaEntrega: { fontSize: 9, color: '#b45309', marginTop: 8, fontWeight: '600', textAlign: 'center' },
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
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 14,
    justifyContent: 'center',
    maxWidth: 340,
  },
  accionesCompact: { marginTop: 10 },
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    minWidth: '47%',
    justifyContent: 'center',
  },
  btnImage: { backgroundColor: '#e8f8f0', borderColor: '#bbf7d0' },
  btnImageTxt: { fontWeight: '800', fontSize: 12, color: '#128C7E' },
  btnWa: { backgroundColor: '#25D366', borderColor: '#25D366' },
  btnWaTxt: { fontWeight: '800', fontSize: 12, color: '#fff' },
  btnPdf: { backgroundColor: '#fffbeb', borderColor: '#fcd34d' },
  btnPdfTxt: { fontWeight: '800', fontSize: 12, color: '#b45309' },
  btnPrint: { backgroundColor: '#eff6ff', borderColor: '#bfdbfe' },
  btnPrintTxt: { fontWeight: '800', fontSize: 12, color: COLORS.primary },
  hint: {
    fontSize: 10,
    color: COLORS.textMuted,
    textAlign: 'center',
    marginTop: 10,
    paddingHorizontal: 8,
    lineHeight: 14,
  },
});
