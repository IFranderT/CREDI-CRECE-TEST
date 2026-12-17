import { useSafeAreaInsets } from 'react-native-safe-area-context';

const TAB_BAR_BASE = 50;

/** Espacio inferior para pantallas dentro de Tabs (barra app + botones del sistema). */
export function useTabScreenInsets(extra = 20) {
  const insets = useSafeAreaInsets();
  const tabBarPad = Math.max(insets.bottom, 10);
  const tabBarHeight = TAB_BAR_BASE + tabBarPad;
  return {
    insets,
    tabBarHeight,
    scrollPaddingBottom: tabBarHeight + extra,
  };
}
