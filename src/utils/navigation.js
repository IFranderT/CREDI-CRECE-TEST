import { router } from 'expo-router';

/** Vuelve atrás si hay historial; si no, navega al fallback sin error. */
export function goBackOr(fallback) {
  if (router.canGoBack()) {
    router.back();
    return;
  }
  if (fallback) router.replace(fallback);
}

/** Reemplaza la ruta actual (evita volver a pantallas dinámicas incorrectas, ej. otro cliente). */
export function irA(ruta) {
  if (ruta) router.replace(ruta);
}

export function destinoTrasExpediente(from, esAdminCampo) {
  if (from === 'creditos' || esAdminCampo) return RUTAS.cobradorCreditos;
  if (from === 'ruta') return RUTAS.cobradorRuta;
  return esAdminCampo ? RUTAS.cobradorCreditos : RUTAS.cobradorRuta;
}

export const RUTAS = {
  adminHome: '/(admin)/dashboard',
  adminAbonos: '/(admin)/abonos',
  cobradorRuta: '/(cobrador)/ruta-diaria',
  cobradorCreditos: '/(cobrador)/creditos',
  cobradorEntregas: '/(cobrador)/entregas-pendientes',
  contadorHome: '/(contador)/reportes',
};

/** Expediente cliente — ruta con / para evitar conflicto con IPs (ej. cliente-192 + 192.168.x.x). */
export function irClienteDetalle(clienteId, prestamoId = '', { from = 'creditos' } = {}) {
  router.push({
    pathname: '/(cobrador)/cliente/[id]',
    params: {
      id: String(clienteId),
      prestamo: prestamoId ? String(prestamoId) : '',
      from,
    },
  });
}
