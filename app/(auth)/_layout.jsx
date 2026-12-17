import { useEffect } from 'react';
import { Stack, router } from 'expo-router';
import { useAuthStore } from '../../src/store/useAuthStore';
import { esAdminPanel } from '../../src/utils/rolOperativo';

export default function AuthLayout() {
  const { rol } = useAuthStore();

  useEffect(() => {
    if (esAdminPanel(rol)) router.replace('/(admin)/dashboard');
    if (rol === 'COBRADOR') router.replace('/(cobrador)/ruta-diaria');
  }, [rol]);

  return <Stack screenOptions={{ headerShown: false }} />;
}
