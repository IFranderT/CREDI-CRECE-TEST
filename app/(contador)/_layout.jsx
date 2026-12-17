import { useEffect } from 'react';
import { Tabs, router } from 'expo-router';
import TabBarIcon from '../../src/components/TabBarIcon';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuthStore } from '../../src/store/useAuthStore';
import { COLORS } from '../../src/constants/theme';

export default function ContadorLayout() {
  const { rol } = useAuthStore();
  const insets = useSafeAreaInsets();
  const tabPad = Math.max(insets.bottom, 10);

  useEffect(() => {
    if (!rol) router.replace('/(auth)');
    else if (rol !== 'CONTADOR') router.replace('/(auth)');
  }, [rol]);

  if (rol !== 'CONTADOR') return null;

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: COLORS.primary,
        tabBarInactiveTintColor: '#94a3b8',
        tabBarStyle: {
          borderTopColor: '#e2e8f0',
          paddingTop: 4,
          paddingBottom: tabPad,
          height: 50 + tabPad,
        },
        tabBarIconStyle: { marginTop: -10 },
        tabBarLabelStyle: { fontSize: 11, fontWeight: '700', marginBottom: 2, marginTop: -2 },
      }}
    >
      <Tabs.Screen
        name="reportes"
        options={{
          title: 'Reportes',
          tabBarIcon: ({ color }) => <TabBarIcon name="chart-bar" color={color} />,
        }}
      />
      <Tabs.Screen
        name="cuenta"
        options={{
          title: 'Mi cuenta',
          tabBarIcon: ({ color }) => <TabBarIcon name="user-cog" color={color} />,
        }}
      />
    </Tabs>
  );
}
