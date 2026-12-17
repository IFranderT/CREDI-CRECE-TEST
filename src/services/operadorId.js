import AsyncStorage from '@react-native-async-storage/async-storage';

const STORAGE_OPERADOR = 'credi-operador-id';

let cacheOperadorId = null;

export function setOperadorIdCache(id) {
  cacheOperadorId = id != null && id !== '' ? String(id) : null;
  if (cacheOperadorId) {
    void AsyncStorage.setItem(STORAGE_OPERADOR, cacheOperadorId);
  } else {
    void AsyncStorage.removeItem(STORAGE_OPERADOR);
  }
}

export function getOperadorIdCache() {
  return cacheOperadorId;
}

export async function leerOperadorIdAlmacenado() {
  if (cacheOperadorId) return cacheOperadorId;
  try {
    const id = await AsyncStorage.getItem(STORAGE_OPERADOR);
    if (id) {
      cacheOperadorId = id;
      return id;
    }
  } catch {
    /* ignorar */
  }
  return null;
}
