/** Cache compartido de GPS para cobros en ruta (layout + pantalla de cobro). */
let cache = null;
let watchSub = null;

export function getGpsCacheCobrador() {
  return cache;
}

export function setGpsCacheCobrador(latitude, longitude) {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return;
  if (Math.abs(latitude) < 0.0001 && Math.abs(longitude) < 0.0001) return;
  cache = { latitude, longitude, ts: Date.now() };
}

export function coordsGpsValidas(lat, lng) {
  const la = Number(lat);
  const lo = Number(lng);
  if (!Number.isFinite(la) || !Number.isFinite(lo)) return false;
  return !(Math.abs(la) < 0.0001 && Math.abs(lo) < 0.0001);
}

/** Mantiene GPS caliente mientras el cobrador usa la app (sin consultas al servidor). */
export async function iniciarSeguimientoGpsCobrador() {
  const { solicitarPermisosGPS } = await import('./geolocalizacion');
  const perm = await solicitarPermisosGPS();
  if (!perm.success || watchSub) return;

  try {
    const Location = await import('expo-location');
    const enabled = await Location.hasServicesEnabledAsync();
    if (!enabled) return;

    if (Location.enableNetworkProviderAsync) {
      try {
        await Location.enableNetworkProviderAsync();
      } catch {
        /* omitir */
      }
    }

    const last = await Location.getLastKnownPositionAsync({ maxAge: 300000, requiredAccuracy: 500 });
    if (last?.coords) {
      setGpsCacheCobrador(last.coords.latitude, last.coords.longitude);
    }

    watchSub = await Location.watchPositionAsync(
      {
        accuracy: Location.Accuracy.Balanced,
        timeInterval: 15000,
        distanceInterval: 25,
      },
      (loc) => {
        if (loc?.coords) setGpsCacheCobrador(loc.coords.latitude, loc.coords.longitude);
      }
    );
  } catch (e) {
    console.warn('[gps seguimiento]', e?.message || e);
  }
}

export function detenerSeguimientoGpsCobrador() {
  try {
    watchSub?.remove?.();
  } catch {
    /* omitir */
  }
  watchSub = null;
}
