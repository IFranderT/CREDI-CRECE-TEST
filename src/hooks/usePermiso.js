import { useAuthStore } from '../store/useAuthStore';
import { tienePermiso } from '../constants/permisos';

export function usePermiso(clave) {
  const { rol, permisos } = useAuthStore();
  return tienePermiso(rol, permisos, clave);
}
