import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import * as FileSystem from 'expo-file-system/legacy';
import { BRAND } from '../constants/brand';
import { armarVistaReporte } from '../utils/vistaReporte';
import { fmt } from '../constants/theme';
import { nombreArchivoReporte } from '../utils/nombreArchivoReporte';

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * PDF en el teléfono (HTML → expo-print). Sin carga al servidor.
 */
export async function exportarReportePdfLocal({
  reporteMeta,
  data,
  periodo,
  cliente,
  nombreArchivo,
} = {}) {
  const vista = armarVistaReporte({ reporteMeta, data, periodo, cliente });
  const titulo = esc(vista.titulo);
  const periodoLabel = esc(vista.periodoLabel || '');

  const kpisHtml = (vista.kpis || [])
    .map(
      (k) =>
        `<div class="kpi"><div class="kl">${esc(k.label)}</div><div class="kv">${esc(k.value)}</div></div>`
    )
    .join('');

  const seccionesHtml = (vista.secciones || [])
    .map((sec) => {
      const head = (sec.columnas || [])
        .map((c) => `<th>${esc(c.label)}</th>`)
        .join('');
      const body = (sec.filas || [])
        .map(
          (f) =>
            `<tr>${(f.cells || []).map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`
        )
        .join('');
      const nota = sec.truncado
        ? `<p class="note">Vista PDF: primeras ${sec.filas.length} de ${sec.total} filas. Use Excel para el detalle completo.</p>`
        : '';
      return `
        <h2>${esc(sec.titulo)} <span class="count">(${sec.total})</span></h2>
        ${nota}
        <table><thead><tr>${head}</tr></thead><tbody>${body || '<tr><td colspan="8">Sin datos</td></tr>'}</tbody></table>
      `;
    })
    .join('');

  const html = `<!DOCTYPE html>
<html><head><meta charset="utf-8"/>
<style>
  body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:#0f172a;margin:24px;font-size:11px}
  h1{font-size:18px;margin:0 0 4px;color:#1E6DB7}
  .sub{color:#64748b;margin-bottom:16px}
  .brand{font-weight:700;color:#E52329;font-size:12px;margin-bottom:8px}
  .kpis{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:16px}
  .kpi{background:#eff6ff;border:1px solid #bfdbfe;border-radius:8px;padding:8px 10px;min-width:110px}
  .kl{font-size:9px;color:#64748b;text-transform:uppercase}
  .kv{font-size:13px;font-weight:700;margin-top:2px}
  h2{font-size:13px;margin:18px 0 8px;color:#155A9A}
  .count{color:#94a3b8;font-weight:500}
  table{width:100%;border-collapse:collapse;margin-bottom:8px}
  th,td{border:1px solid #e2e8f0;padding:5px 6px;text-align:left;vertical-align:top}
  th{background:#1E6DB7;color:#fff;font-size:9px}
  tr:nth-child(even) td{background:#f8fafc}
  .note{color:#ea580c;font-size:10px;margin:0 0 6px}
  .foot{margin-top:20px;color:#94a3b8;font-size:9px;text-align:center}
</style></head><body>
  <div class="brand">${esc(BRAND?.nombreCorto || 'Credi Crece')}</div>
  <h1>${titulo}</h1>
  <div class="sub">${periodoLabel ? `Período: ${periodoLabel} · ` : ''}Generado en el dispositivo</div>
  <div class="kpis">${kpisHtml}</div>
  ${seccionesHtml || '<p>Sin detalle tabular.</p>'}
  <div class="foot">Documento interno · ${esc(fmt(0).slice(0, 2))} · ${new Date().toISOString().slice(0, 10)}</div>
</body></html>`;

  const { uri } = await Print.printToFileAsync({ html });
  const nombre =
    nombreArchivo ||
    nombreArchivoReporte({ reporteMeta, periodo, cliente, extension: 'pdf' });

  let fileUri = uri;
  try {
    const dest = `${FileSystem.cacheDirectory}${nombre}`;
    await FileSystem.copyAsync({ from: uri, to: dest });
    fileUri = dest;
  } catch {
    fileUri = uri;
  }

  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(fileUri, {
      mimeType: 'application/pdf',
      dialogTitle: nombre,
      UTI: 'com.adobe.pdf',
    });
  }

  return { success: true, fileUri, nombre };
}
