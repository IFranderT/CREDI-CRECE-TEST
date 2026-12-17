import { create } from 'zustand';
import {
  consultarEstadoLicencia,
  leerLicenciaCache,
  obtenerTokenLocal,
  cachearLicenciaActiva,
} from '../services/licencia';

const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export const useLicenciaStore = create((set) => ({
  revisado: false,
  activo: false,
  cargando: true,
  revisar: async () => {
    const token = await obtenerTokenLocal();
    if (!token) {
      set({ revisado: true, activo: false, cargando: false });
      return false;
    }

    const cache = await leerLicenciaCache();
    if (cache?.activo && Date.now() - (cache.at || 0) < CACHE_TTL_MS) {
      set({ revisado: true, activo: true, cargando: false });
      void consultarEstadoLicencia().then((r) => {
        set({ activo: r.activo });
      });
      return true;
    }

    set({ cargando: true });
    const r = await consultarEstadoLicencia();
    set({ revisado: true, activo: r.activo, cargando: false });
    return r.activo;
  },
  marcarActivo: () => {
    void cachearLicenciaActiva();
    set({ revisado: true, activo: true, cargando: false });
  },
}));
