import { Linking, Alert } from 'react-native';
import { refCoordsVisita } from './gpsMapUtils';

export const clienteTieneUbicacion = (cliente) => {
  const ref = refCoordsVisita(cliente || {});
  if (ref) return true;
  return Boolean(String(cliente?.direccion || '').trim());
};

/** Abre Google Maps con ruta al cliente (GPS punto de cobro o direccion). */
export const abrirNavegacionCliente = async (cliente) => {
  const {
    latitud,
    longitud,
    direccion,
    nombre_completo,
    nombre,
    latitud_cobro,
    longitud_cobro,
  } = cliente || {};
  const label = nombre_completo || nombre || 'Cliente';
  const ref = refCoordsVisita({ latitud, longitud, latitud_cobro, longitud_cobro });
  const lat = ref?.lat ?? (latitud != null && latitud !== '' ? Number(latitud) : null);
  const lng = ref?.lng ?? (longitud != null && longitud !== '' ? Number(longitud) : null);
  const tieneCoords = lat != null && lng != null && Number.isFinite(lat) && Number.isFinite(lng);

  let url;
  if (tieneCoords) {
    url = `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=driving`;
  } else if (String(direccion || '').trim()) {
    const dest = encodeURIComponent(`${direccion.trim()} (${label})`);
    url = `https://www.google.com/maps/dir/?api=1&destination=${dest}&travelmode=driving`;
  } else {
    Alert.alert('Sin ubicacion', 'Este cliente no tiene GPS ni direccion. Registre la ubicacion al crear el cliente.');
    return false;
  }

  try {
    await Linking.openURL(url);
    return true;
  } catch {
    Alert.alert('Error', 'No se pudo abrir Google Maps en este dispositivo.');
    return false;
  }
};
