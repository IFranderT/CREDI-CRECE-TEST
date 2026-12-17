import { Appearance, Platform, TextInput } from 'react-native';
import { COLORS } from '../constants/theme';

/** Fuerza tema claro y color de texto visible en todos los TextInput (APK / modo oscuro Android). */
export function configureTextInputs() {
  try {
    Appearance.setColorScheme('light');
  } catch {
    /* omitir */
  }

  const prev = TextInput.defaultProps ?? {};
  TextInput.defaultProps = {
    ...prev,
    placeholderTextColor: prev.placeholderTextColor ?? COLORS.textLight,
    selectionColor: prev.selectionColor ?? COLORS.primary,
    keyboardAppearance: prev.keyboardAppearance ?? 'light',
    ...(Platform.OS === 'android' ? { underlineColorAndroid: 'transparent' } : {}),
  };
}
