import { Platform } from 'react-native';
import * as Device from 'expo-device';
import Constants from 'expo-constants';

/** Marca, modelo, SO y versión de app para solicitudes de activación. */
export function obtenerMetaDispositivoActivacion() {
  const marca = (Device.brand || Device.manufacturer || '').trim() || null;
  const modelo = (Device.modelName || Device.modelId || '').trim() || null;

  let os = Platform.OS;
  if (Device.osName || Device.osVersion) {
    os = `${Device.osName || Platform.OS} ${Device.osVersion || ''}`.trim();
  }

  const version = Constants.expoConfig?.version || '1.0.0';
  const build =
    Platform.OS === 'android'
      ? Constants.expoConfig?.android?.versionCode
      : Constants.expoConfig?.ios?.buildNumber;
  const appVersion = build != null ? `${version} (${build})` : version;

  return {
    deviceMarca: marca,
    deviceModelo: modelo,
    deviceOs: os,
    appVersion,
  };
}
