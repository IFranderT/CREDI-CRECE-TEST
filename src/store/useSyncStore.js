import { create } from 'zustand';

export const useSyncStore = create((set) => ({
  pendientes: 0,
  ultimoSync: null,
  sincronizando: false,
  descargandoRuta: false,
  descargaRutaEtapa: '',
  /** Hay cambios de cartera en nube; bajar con “Actualizar” / pull. */
  rutaDesactualizada: false,
  requiereReinicioSesion: false,
  correccionesAdmin: 0,
  datosVersion: 0,
  /** >0 mientras el cobrador tiene abierto el modal de cobro. */
  cobroActivo: false,
  setPendientes: (n) => set({ pendientes: n }),
  setUltimoSync: (fecha) => set({ ultimoSync: fecha }),
  setSincronizando: (v) => set({ sincronizando: v }),
  setDescargaRuta: (v, etapa = '') => set({ descargandoRuta: v, descargaRutaEtapa: etapa }),
  setRutaDesactualizada: (v) => set({ rutaDesactualizada: !!v }),
  setRequiereReinicioSesion: (v, count = 0) =>
    set({ requiereReinicioSesion: v, correccionesAdmin: count }),
  bumpDatosVersion: () => set((s) => ({ datosVersion: s.datosVersion + 1 })),
  setCobroActivo: (activo) => set({ cobroActivo: !!activo }),
}));
