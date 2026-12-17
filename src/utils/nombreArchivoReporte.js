/**
 * Nombre de archivo legible: título del reporte + fechas (si aplica).
 * Ej: Colocacion_2026-09-29.xlsx · Recuperacion_2026-09-01_a_2026-09-29.pdf
 */

export function slugNombreArchivo(texto, max = 48) {
  const s = String(texto || 'Reporte')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
  return (s || 'Reporte').slice(0, max);
}

function sufijoPeriodo(periodo, reporteMeta) {
  const tipo = reporteMeta?.periodo;
  if (tipo === 'ninguno') return '';

  if (tipo === 'cliente') return '';

  const desde = periodo?.desde || periodo?.fecha || null;
  const hasta = periodo?.hasta || null;
  if (!desde && !hasta) return '';
  if (desde && hasta && desde !== hasta) return `_${desde}_a_${hasta}`;
  return `_${desde || hasta}`;
}

/**
 * @param {{ reporteMeta?: object, periodo?: object, cliente?: object, extension: string }} opts
 */
export function nombreArchivoReporte({ reporteMeta, periodo, cliente, extension } = {}) {
  const base = slugNombreArchivo(reporteMeta?.titulo || reporteMeta?.key || 'Reporte');
  let extra = sufijoPeriodo(periodo, reporteMeta);

  if (reporteMeta?.periodo === 'cliente' && cliente) {
    const quien =
      cliente.codigo ||
      cliente.id ||
      cliente.cedula ||
      cliente.nombre_completo ||
      'cliente';
    extra = `_${slugNombreArchivo(quien, 28)}`;
  }

  const extRaw = String(extension || 'xlsx').replace(/^\./, '');
  return `${base}${extra}.${extRaw}`;
}
