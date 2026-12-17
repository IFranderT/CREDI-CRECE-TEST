import { create } from 'zustand';

import { persist, createJSONStorage } from 'zustand/middleware';

import AsyncStorage from '@react-native-async-storage/async-storage';

import { PERMISOS_DEFAULT } from '../constants/permisos';

import { setOperadorIdCache } from '../services/operadorId';



function extraerOperadorId(userData) {

  if (!userData) return null;

  const id = userData.id ?? userData.usuario_id ?? userData.user_id;

  return id != null && id !== '' ? String(id) : null;

}



export const useAuthStore = create(

  persist(

    (set) => ({

      usuario: null,

      operadorId: null,

      rol: null,

      permisos: PERMISOS_DEFAULT,

      iniciarSesion: (userData, rol, permisos) => {

        const operadorId = extraerOperadorId(userData);

        setOperadorIdCache(operadorId);

        set({

          usuario: userData,

          operadorId,

          rol,

          permisos: permisos || PERMISOS_DEFAULT,

        });

      },

      cerrarSesion: () => {

        setOperadorIdCache(null);

        set({ usuario: null, operadorId: null, rol: null, permisos: PERMISOS_DEFAULT });

        void import('../services/cobradorEngine').then((m) => m.resetEstadoSyncCobrador?.());

      },

    }),

    {

      name: 'microfina-auth',

      storage: createJSONStorage(() => AsyncStorage),

      onRehydrateStorage: () => (state) => {
        const id = state?.operadorId || extraerOperadorId(state?.usuario);
        if (id) {
          setOperadorIdCache(id);
          if (!state?.operadorId) {
            setTimeout(() => useAuthStore.setState({ operadorId: id }), 0);
          }
          return;
        }
        if (state?.rol) {
          setOperadorIdCache(null);
          setTimeout(
            () =>
              useAuthStore.setState({
                usuario: null,
                operadorId: null,
                rol: null,
                permisos: PERMISOS_DEFAULT,
              }),
            0
          );
        }
      },

    }

  )

);


