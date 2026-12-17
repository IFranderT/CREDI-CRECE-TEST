import * as Location from 'expo-location';
import { Platform } from 'react-native';
import { getGpsCacheCobrador, setGpsCacheCobrador, coordsGpsValidas } from './gpsCacheCobrador';

/**
 * Solicita permisos de geolocalización
 */
export const solicitarPermisosGPS = async () => {
    try {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status !== 'granted') {
            console.warn('⚠️ Permiso de geolocalización denegado');
            return { success: false, status };
        }
        console.log('✔ Permiso de geolocalización otorgado');
        return { success: true, status };
    } catch (error) {
        console.error('❌ Error solicitando permisos GPS:', error.message);
        return { success: false, error };
    }
};

async function asegurarProveedorUbicacion() {
  try {
    const enabled = await Location.hasServicesEnabledAsync();
    if (!enabled) {
      return { success: false, error: 'Active el GPS del telefono en Configuracion.' };
    }
    if (Platform.OS === 'android' && Location.enableNetworkProviderAsync) {
      try {
        await Location.enableNetworkProviderAsync();
      } catch {
        /* omitir */
      }
    }
    return { success: true };
  } catch (e) {
    return { success: false, error: e.message };
  }
}

/**
 * Obtiene ubicacion actual sin coordenadas por defecto (para registro de clientes).
 */
export const capturarUbicacionRegistro = async () => {
  const perm = await solicitarPermisosGPS();
  if (!perm.success) {
    return { success: false, error: 'Permiso de ubicacion denegado. Active el GPS.' };
  }
  const prov = await asegurarProveedorUbicacion();
  if (!prov.success) return prov;
  try {
    const location = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.High,
      mayShowUserSettingsDialog: true,
    });
    const { latitude, longitude, accuracy } = location.coords;
    if (!coordsGpsValidas(latitude, longitude)) {
      return { success: false, error: 'No se pudo leer una ubicacion valida.' };
    }
    setGpsCacheCobrador(latitude, longitude);
    return {
      success: true,
      latitude: Number(latitude.toFixed(8)),
      longitude: Number(longitude.toFixed(8)),
      accuracy: accuracy != null ? Math.round(accuracy) : null,
      timestamp: new Date().toISOString(),
    };
  } catch (error) {
    return { success: false, error: error.message || 'No se pudo obtener GPS. Intente al aire libre.' };
  }
};

/**
 * GPS rapido para cobros en campo: usa ultima posicion conocida o cache reciente.
 */
export const obtenerGpsCampo = async (cache = null) => {
  const ahora = Date.now();
  const merged = cache || getGpsCacheCobrador();
  if (
    merged?.latitude != null &&
    merged?.longitude != null &&
    merged?.ts &&
    ahora - merged.ts < 300000
  ) {
    return {
      success: true,
      latitude: merged.latitude,
      longitude: merged.longitude,
      cached: true,
    };
  }

  const perm = await solicitarPermisosGPS();
  if (!perm.success) {
    return { success: false, latitude: null, longitude: null, error: 'Permiso de ubicacion denegado' };
  }
  const prov = await asegurarProveedorUbicacion();
  if (!prov.success) {
    return { success: false, latitude: null, longitude: null, error: prov.error };
  }

  try {
    const last = await Location.getLastKnownPositionAsync({
      maxAge: 600000,
      requiredAccuracy: 2000,
    });
    if (last?.coords) {
      const { latitude, longitude } = last.coords;
      if (coordsGpsValidas(latitude, longitude)) {
        setGpsCacheCobrador(latitude, longitude);
        return {
          success: true,
          latitude: Number(latitude.toFixed(8)),
          longitude: Number(longitude.toFixed(8)),
          cached: true,
        };
      }
    }
  } catch (_) {
    /* continuar con lectura activa */
  }

  try {
    const location = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.Balanced,
      mayShowUserSettingsDialog: true,
      timeInterval: 5000,
    });
    const { latitude, longitude } = location.coords;
    if (!coordsGpsValidas(latitude, longitude)) {
      return { success: false, latitude: null, longitude: null, error: 'GPS invalido' };
    }
    setGpsCacheCobrador(latitude, longitude);
    return {
      success: true,
      latitude: Number(latitude.toFixed(8)),
      longitude: Number(longitude.toFixed(8)),
      cached: false,
    };
  } catch (error) {
    return { success: false, latitude: null, longitude: null, error: error.message };
  }
};

/** GPS para cobro: cache reciente → última posición → lectura rápida. */
export const resolverGpsParaCobro = async (cache = null) => {
  const rapido = await obtenerGpsCampo(cache);
  if (rapido.success) return rapido;
  try {
    const location = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.Low,
      mayShowUserSettingsDialog: false,
    });
    const { latitude, longitude } = location.coords;
    if (coordsGpsValidas(latitude, longitude)) {
      setGpsCacheCobrador(latitude, longitude);
      return {
        success: true,
        latitude: Number(latitude.toFixed(8)),
        longitude: Number(longitude.toFixed(8)),
        cached: false,
      };
    }
  } catch {
    /* omitir */
  }
  return {
    success: false,
    latitude: null,
    longitude: null,
    error: rapido.error || 'No se pudo obtener GPS. Active ubicación e intente de nuevo.',
  };
};

/**
 * Obtiene la ubicación actual del dispositivo
 */
export const obtenerUbicacionActual = async (precision = Location.Accuracy.Balanced) => {
  try {
    const location = await Location.getCurrentPositionAsync({ accuracy: precision });
    const { latitude, longitude } = location.coords;

    return {
      success: true,
      latitude: Number(latitude.toFixed(8)),
      longitude: Number(longitude.toFixed(8)),
      timestamp: new Date().toISOString(),
    };
  } catch (error) {
    console.error('❌ Error obteniendo ubicación:', error.message);
    return {
      success: false,
      latitude: null,
      longitude: null,
      error: error.message,
    };
  }
};

/**
 * Calcula la distancia en metros entre dos coordenadas (Haversine)
 */
export const calcularDistancia = (lat1, lon1, lat2, lon2) => {
    const R = 6371000; // Radio de la Tierra en metros
    const dLat = (lat2 - lat1) * (Math.PI / 180);
    const dLon = (lon2 - lon1) * (Math.PI / 180);
    const a =
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(lat1 * (Math.PI / 180)) * Math.cos(lat2 * (Math.PI / 180)) *
        Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c; // Distancia en metros
};

/**
 * Verifica si una ubicación está dentro de un radio permitido (ej: 200m del cliente)
 */
export const estaEnRango = (latActual, lonActual, latCliente, lonCliente, radioMetros = 200) => {
    const distancia = calcularDistancia(latActual, lonActual, latCliente, lonCliente);
    return distancia <= radioMetros;
};

/**
 * Obtiene la dirección legible desde coordenadas (reverse geocoding)
 * Nota: Requiere servicio externo o biblioteca de geocoding
 */
export const obtenerDireccionDesdeCoords = async (latitude, longitude) => {
    try {
        // Usando expo-location (requiere configuración)
        const results = await Location.reverseGeocodeAsync({ latitude, longitude });
        if (results.length > 0) {
            const { city, region, country } = results[0];
            return { success: true, ubicacion: `${city}, ${region}, ${country}` };
        }
        return { success: false, ubicacion: null };
    } catch (error) {
        console.error('❌ Error en reverse geocoding:', error.message);
        return { success: false, error };
    }
};

/**
 * Inicia un seguimiento de ubicación en tiempo real
 */
export const iniciarSegumiento = async (callback, intervaloMs = 5000) => {
    try {
        const unsubscribe = await Location.watchPositionAsync(
            {
                accuracy: Location.Accuracy.Balanced,
                timeInterval: intervaloMs,
                distanceInterval: 10 // Actualizar cada 10 metros
            },
            callback
        );
        return unsubscribe;
    } catch (error) {
        console.error('❌ Error iniciando seguimiento:', error.message);
        return null;
    }
};
