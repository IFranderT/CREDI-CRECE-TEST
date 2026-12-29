export const nombreCompleto = (c) => {
  const parts = [c.primer_nombre, c.segundo_nombre, c.primer_apellido, c.segundo_apellido].filter(Boolean);
  if (parts.length) return parts.join(' ').replace(/\s+/g, ' ').trim();
  return c.nombre_completo || '';
};

/** Código interno del cliente (CC-1, CC-2…). */
export const codigoCliente = (itemOrId) => {
  if (itemOrId == null || itemOrId === '') return '';
  if (typeof itemOrId === 'string' || typeof itemOrId === 'number') return String(itemOrId).trim();
  return String(
    itemOrId.codigo_cliente ?? itemOrId.cliente_id ?? itemOrId.clienteId ?? itemOrId.id ?? ''
  ).trim();
};

/** True si el texto parece búsqueda por código (números o CC-N). */
export const esBusquedaPorCodigo = (texto) => {
  const t = String(texto || '').trim();
  if (!t) return false;
  return /^CC-?\d*$/i.test(t) || /^\d+$/.test(t);
};

/** Dígitos del código de búsqueda (CC-12 → "12"). Vacío si solo hay prefijo. */
export const digitosCodigoBusqueda = (texto) => {
  const t = String(texto || '').trim();
  if (!esBusquedaPorCodigo(t)) return '';
  return t.replace(/^CC-?/i, '').replace(/\D/g, '');
};

/** Normaliza un código de cliente a dígitos (CC-10 → "10"). */
export const digitosCodigoCliente = (itemOrId) => {
  const c = codigoCliente(itemOrId).trim();
  if (!c) return '';
  const m = c.match(/^CC-?(\d+)$/i);
  if (m) return m[1];
  if (/^\d+$/.test(c)) return c;
  return '';
};

/**
 * Formatea el input de búsqueda: anteponer CC- si es numérico; texto libre si hay letras (nombre).
 */
export const formatearBusquedaClienteInput = (texto) => {
  const t = String(texto ?? '');
  if (!t) return '';

  const trimmed = t.trim();
  if (/^CC-?\d*$/i.test(trimmed)) {
    const digits = trimmed.replace(/^CC-?/i, '').replace(/\D/g, '');
    if (!digits) return trimmed.toUpperCase().startsWith('CC') ? 'CC-' : 'CC-';
    return `CC-${digits}`;
  }
  if (/^\d+$/.test(trimmed)) {
    return `CC-${trimmed}`;
  }
  return t;
};

/** Términos normalizados para filtrar por nombre (no código). */
export const terminosBusquedaCliente = (texto) => {
  const raw = String(texto || '').trim().toLowerCase();
  if (!raw) return [];
  if (esBusquedaPorCodigo(raw)) return [];
  return [raw];
};

/**
 * Coincide un cliente/visita con el texto de búsqueda.
 * Con máscara CC- (numérico): coincidencia exacta del código (CC-1 ≠ CC-10).
 * Con letras: coincidencia parcial en nombre/cédula/etc.
 */
export const coincideBusquedaCliente = (item, texto, camposExtra = []) => {
  const raw = String(texto || '').trim();
  if (!raw) return true;

  if (esBusquedaPorCodigo(raw)) {
    const digits = digitosCodigoBusqueda(raw);
    if (!digits) return true; // solo "CC-" mientras escribe
    const codigoDigits = digitosCodigoCliente(item);
    return codigoDigits === digits;
  }

  const terms = terminosBusquedaCliente(raw);
  if (!terms.length) return true;
  const blob = [
    item?.nombre_completo,
    nombreCompleto(item),
    codigoCliente(item),
    item?.cedula,
    item?.direccion,
    item?.telefono,
    ...camposExtra,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return terms.some((term) => blob.includes(term));
};

export const clienteVacio = () => ({
  primer_nombre: '',
  segundo_nombre: '',
  primer_apellido: '',
  segundo_apellido: '',
  cedula: '',
  documento_tipo: 'nacional',
  telefono: '',
  direccion: '',
  actividad_economica: '',
  clasificacion_credito: 'C',
});
