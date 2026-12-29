export const CLASIFICACIONES_CREDITO = ['A', 'B', 'C'];

export const TASA_MENSUAL_POR_CLASIFICACION = Object.freeze({
  A: 6,
  B: 8,
  C: 10,
});

export function normalizarClasificacionCredito(valor) {
  const clase = String(valor || '').trim().toUpperCase();
  return CLASIFICACIONES_CREDITO.includes(clase) ? clase : null;
}

export function tasaMensualSugerida(clasificacion) {
  const clase = normalizarClasificacionCredito(clasificacion) || 'C';
  return TASA_MENSUAL_POR_CLASIFICACION[clase];
}
