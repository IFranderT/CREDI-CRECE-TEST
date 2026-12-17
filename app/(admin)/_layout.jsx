import { useEffect } from 'react';
import { Stack, router } from 'expo-router';
import { useAuthStore } from '../../src/store/useAuthStore';
import { usePushMensajeriaAdmin } from '../../src/hooks/usePushMensajeriaAdmin';
import { esAdminPanel } from '../../src/utils/rolOperativo';

export default function AdminLayout() {
  const { rol, operadorId, usuario, cerrarSesion } = useAuthStore();
  const idSesion = operadorId || usuario?.id;

  usePushMensajeriaAdmin(esAdminPanel(rol) && !!idSesion);

  useEffect(() => {
    if (!rol) {
      router.replace('/(auth)');
      return;
    }
    if (!esAdminPanel(rol)) {
      router.replace('/(auth)');
      return;
    }
    if (!idSesion) {
      cerrarSesion();
      router.replace('/(auth)');
    }
  }, [rol, idSesion, cerrarSesion]);

  if (!rol || !idSesion || !esAdminPanel(rol)) return null;

  return <Stack screenOptions={{ headerShown: false }} />;
}
