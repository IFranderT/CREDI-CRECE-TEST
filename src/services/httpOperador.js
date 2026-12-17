import AsyncStorage from '@react-native-async-storage/async-storage';

import { useAuthStore } from '../store/useAuthStore';

import { getOperadorIdCache, leerOperadorIdAlmacenado, setOperadorIdCache } from './operadorId';



export { setOperadorIdCache } from './operadorId';



const AUTH_STORAGE_KEY = 'microfina-auth';



function idDesdeUsuario(u) {

  if (!u) return null;

  const id = u.id ?? u.usuario_id ?? u.user_id;

  return id != null && id !== '' ? String(id) : null;

}



export function resolverOperadorIdSync() {

  const st = useAuthStore.getState();

  const fromStore = st.operadorId ?? idDesdeUsuario(st.usuario);

  if (fromStore) return fromStore;

  return getOperadorIdCache();

}



async function cargarOperadorDesdeStorage() {

  const directo = await leerOperadorIdAlmacenado();

  if (directo) return directo;



  try {

    const raw = await AsyncStorage.getItem(AUTH_STORAGE_KEY);

    if (!raw) return null;

    const parsed = JSON.parse(raw);

    const id = parsed?.state?.operadorId ?? idDesdeUsuario(parsed?.state?.usuario);

    if (id) {

      setOperadorIdCache(id);

      return id;

    }

  } catch {

    /* ignorar */

  }

  return null;

}



/** Precarga el id del operador al abrir la app (antes de escrituras en nube). */

export async function precargarOperadorId() {

  const sync = resolverOperadorIdSync();

  if (sync) return sync;

  return cargarOperadorDesdeStorage();

}



export function inyectarOperadorEnPayload(data, uid) {

  if (!uid) return data;

  if (data == null) return { operador_id: uid };

  if (typeof data !== 'object' || Array.isArray(data)) return data;

  return { ...data, operador_id: uid };

}



export function urlConOperador(url, uid) {

  if (!uid) return url;

  const sep = url.includes('?') ? '&' : '?';

  return `${url}${sep}operador_id=${encodeURIComponent(uid)}`;

}



export function headersConOperador(uid, extra = {}) {

  const headers = {

    'Content-Type': 'application/json',

    ...(extra.headers || {}),

  };

  if (uid) headers['X-Operador-Id'] = String(uid);

  return { ...extra, headers };

}



function asignarHeaderOperador(config, uid) {

  if (!config.headers) config.headers = {};

  if (typeof config.headers.set === 'function') {

    config.headers.set('X-Operador-Id', uid);

    config.headers.set('Content-Type', 'application/json');

  } else {

    config.headers['X-Operador-Id'] = uid;

    config.headers['Content-Type'] = 'application/json';

  }

}



function asignarOperadorEnBody(config, uid) {

  const method = String(config.method || 'get').toUpperCase();

  if (['GET', 'HEAD', 'OPTIONS'].includes(method)) return;

  config.data = inyectarOperadorEnPayload(config.data, uid);

}



function asignarOperadorEnQuery(config, uid) {

  if (!uid) return;

  const method = String(config.method || 'get').toUpperCase();

  if (method === 'GET' || method === 'HEAD') return;

  config.url = urlConOperador(config.url || '', uid);

}



/** Adjunta X-Operador-Id en cada petición autenticada (validación en API). */

export function adjuntarOperadorAxios(api) {

  api.interceptors.request.use((config) => {

    const uid = resolverOperadorIdSync();

    if (uid) {

      asignarHeaderOperador(config, uid);

      asignarOperadorEnBody(config, uid);

      asignarOperadorEnQuery(config, uid);

    }

    return config;

  });

}



export function esCuentaInactivaResponse(error) {

  return error?.response?.status === 403 && error?.response?.data?.code === 'cuenta_inactiva';

}



export function mensajeCuentaInactiva(error) {

  return (

    error?.response?.data?.message ||

    'Su cuenta fue desactivada. Ya no tiene acceso. Puede desinstalar la aplicación.'

  );

}


