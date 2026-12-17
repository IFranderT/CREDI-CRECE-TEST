/**
 * @deprecated Use sincronizarCobrador from src/services/cobradorEngine.js
 * Wrapper de compatibilidad para docs/scripts antiguos.
 */
import { sincronizarCobrador } from '../services/cobradorEngine';
import { useAuthStore } from '../store/useAuthStore';

function resolverCobradorId(cobradorId) {
  return cobradorId || useAuthStore.getState().usuario?.id || null;
}

export const sincronizarTransaccionesLocales = async (cobradorId = null) => {
  const id = resolverCobradorId(cobradorId);
  if (!id) return { status: 'Fallo', procesados: 0, error: 'Sin cobrador' };

  const res = await sincronizarCobrador(id, { redescargarRuta: false, silencioso: true });
  return {
    status: res.success || res.partial ? 'Éxito' : 'Fallo',
    procesados: res.procesados || 0,
    partial: Boolean(res.partial),
    error: res.error,
    mensajePartial: res.mensajePartial,
  };
};

export const sincronizarAlLogin = async (cobradorId = null) => {
  const id = resolverCobradorId(cobradorId);
  if (!id) return { success: false, error: 'Sin cobrador' };

  const res = await sincronizarCobrador(id, { redescargarRuta: true, revisarCartera: true });
  return {
    success: res.success !== false,
    procesados: res.procesados || 0,
    partial: Boolean(res.partial),
    error: res.error,
  };
};
