import Constants from 'expo-constants';
import { AppState } from 'react-native';
import * as Updates from 'expo-updates';

const projectId = Constants.expoConfig?.extra?.eas?.projectId;
const EAS_UPDATE_URL = projectId ? `https://u.expo.dev/${projectId}` : null;
const OTA_CHANNEL = 'production';

/** Asegura que las peticiones OTA apunten al canal production. */
function prepararCanalOta() {
  if (__DEV__ || !Updates.isEnabled) return;

  const canal = Updates.channel;
  if (canal === OTA_CHANNEL) return;

  if (!EAS_UPDATE_URL) return;

  try {
    Updates.setUpdateRequestHeadersOverride({ 'expo-channel-name': OTA_CHANNEL });
  } catch (e1) {
    try {
      Updates.setUpdateURLAndRequestHeadersOverride({
        updateUrl: EAS_UPDATE_URL,
        requestHeaders: { 'expo-channel-name': OTA_CHANNEL },
      });
    } catch (e2) {
      console.warn('[OTA] No se pudo fijar canal:', e2?.message || e1?.message);
    }
  }
}

export function leerEstadoOta() {
  if (__DEV__ || !Updates.isEnabled) {
    return {
      enabled: false,
      channel: null,
      runtimeVersion: null,
      updateId: null,
      createdAt: null,
      isEmbeddedLaunch: true,
      enDesarrollo: true,
    };
  }
  return {
    enabled: Updates.isEnabled,
    channel: Updates.channel ?? null,
    runtimeVersion: Updates.runtimeVersion ?? null,
    updateId: Updates.updateId ?? null,
    createdAt: Updates.createdAt ?? null,
    isEmbeddedLaunch: Updates.isEmbeddedLaunch ?? true,
    enDesarrollo: false,
  };
}

/** Busca update OTA y recarga la app si hay bundle nuevo (solo builds de producción). */
export async function buscarYApplicarOta() {
  if (__DEV__ || !Updates.isEnabled) {
    return { aplicado: false, motivo: 'dev_o_deshabilitado', ...leerEstadoOta() };
  }

  try {
    prepararCanalOta();
    const check = await Updates.checkForUpdateAsync();
    if (!check.isAvailable) {
      return {
        aplicado: false,
        motivo: 'sin_update',
        ...leerEstadoOta(),
      };
    }

    const fetched = await Updates.fetchUpdateAsync();
    if (!fetched.isNew) {
      return {
        aplicado: false,
        motivo: 'ya_descargado',
        ...leerEstadoOta(),
      };
    }

    await Updates.reloadAsync();
    return { aplicado: true, ...leerEstadoOta() };
  } catch (error) {
    console.warn('[OTA]', error?.message || error);
    return {
      aplicado: false,
      motivo: 'error',
      error: error?.message || String(error),
      ...leerEstadoOta(),
    };
  }
}

const reintentosMs = [3000, 12000, 45000];
let programado = false;

/** Varias oportunidades al abrir la app + al volver a primer plano. */
export function programarBusquedaOta() {
  if (__DEV__ || !Updates.isEnabled || programado) return () => {};
  programado = true;

  const timers = reintentosMs.map((ms) => setTimeout(() => void buscarYApplicarOta(), ms));

  const sub = AppState.addEventListener('change', (state) => {
    if (state === 'active') void buscarYApplicarOta();
  });

  return () => {
    timers.forEach(clearTimeout);
    sub.remove();
    programado = false;
  };
}
