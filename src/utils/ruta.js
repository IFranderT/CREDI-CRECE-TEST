/** Valor interno: cliente sin orden definido en la ruta (va al final) */
export const ORDEN_SIN_ASIGNAR = 999;

/** Prefijo visible "1. " — no muestra 999 ni valores invalidos */
export function etiquetaOrdenVisita(orden) {
  const n = Number(orden);
  if (!Number.isFinite(n) || n <= 0 || n >= ORDEN_SIN_ASIGNAR) return '';
  return `${n}. `;
}
