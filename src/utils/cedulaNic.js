/** Cédula NIC típica: 13 dígitos + letra; opcional sufijo /2, /3… para 2º registro. */
const CEDULA_NIC_RE = /^\d{13}[A-Z](\/\d+)?$/;

export function normalizarCedula(input) {
  if (input == null) return '';
  return String(input).trim().toUpperCase().replace(/[-\s]/g, '');
}

export function esFormatoCedulaNacional(cedula) {
  return CEDULA_NIC_RE.test(normalizarCedula(cedula));
}

export function esCodigoSinDocumento(cedula) {
  return /^SINDOC-/i.test(String(cedula || ''));
}

export function codigoSinDocumento(clienteId) {
  return `SINDOC-${String(clienteId || '').trim()}`;
}

/**
 * @param {string} input
 * @param {{ tipo?: 'nacional'|'extranjero', requerido?: boolean }} [opts]
 * @returns {{ ok: boolean, cedula: string|null, aviso?: string|null, error?: string, sin_documento?: boolean }}
 */
export function validarCedula(input, opts = {}) {
  const tipo = opts.tipo === 'extranjero' ? 'extranjero' : 'nacional';
  const requerido = opts.requerido === true;
  const cedula = normalizarCedula(input);

  if (!cedula) {
    if (requerido) {
      return { ok: false, error: 'Documento requerido.', cedula: null };
    }
    return { ok: true, cedula: null, aviso: null, sin_documento: true };
  }

  if (cedula.length > 40) {
    return { ok: false, error: 'Documento demasiado largo (máx. 40 caracteres).', cedula };
  }

  let aviso = null;
  if (tipo === 'nacional' && !esFormatoCedulaNacional(cedula) && !esCodigoSinDocumento(cedula)) {
    aviso =
      'Formato NIC típico: 13 dígitos + letra (ej. 0012345678910A). Puede agregar /2 al final para un segundo cliente del mismo titular.';
  }

  return { ok: true, cedula, aviso, tipo };
}

export function formatearCedulaInput(texto, tipo = 'nacional') {
  const s = String(texto || '').toUpperCase();
  if (tipo === 'extranjero') {
    return s.replace(/\s+/g, '').slice(0, 40);
  }
  return s.replace(/[-\s]/g, '').replace(/[^0-9A-Z/]/g, '').slice(0, 40);
}

export function etiquetaDocumento(cedula) {
  if (!cedula || esCodigoSinDocumento(cedula)) return 'Sin documento';
  return cedula;
}

export { CEDULA_NIC_RE as CEDULA_RE };
