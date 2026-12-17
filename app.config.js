const EAS_PROJECT_ID = '283fc6a4-6105-4336-9f0d-906e08c4e8f6';
const fs = require('fs');
const path = require('path');
const tieneGoogleServices = fs.existsSync(path.join(__dirname, 'google-services.json'));

export default {
  expo: {
    name: 'Credi Crece',
    slug: 'app-financiera',
    owner: 'delveraz',
    scheme: 'mifinanciera',
    version: '1.0.0',
    orientation: 'portrait',
    icon: './assets/icon.png',
    userInterfaceStyle: 'light',
    splash: {
      image: './assets/splash-icon.png',
      resizeMode: 'contain',
      backgroundColor: '#ffffff',
    },
    /** EAS Update: mismo runtimeVersion que reciben updates OTA (cambiar version al hacer build nativo nuevo). */
    runtimeVersion: {
      policy: 'appVersion',
    },
    updates: {
      url: `https://u.expo.dev/${EAS_PROJECT_ID}`,
      requestHeaders: {
        'expo-channel-name': 'production',
      },
      fallbackToCacheTimeout: 0,
      checkAutomatically: 'ON_LOAD',
    },
    ios: {
      supportsTablet: true,
      infoPlist: {
        NSLocationWhenInUseUsageDescription: 'Microfina Nica necesita su ubicacion GPS para auditar cobros y visitas.',
      },
    },
    android: {
      package: 'com.credicrece.app',
      versionCode: 21,
      userInterfaceStyle: 'light',
      edgeToEdgeEnabled: false,
      /** Redimensiona la pantalla cuando aparece el teclado (inputs visibles). */
      softwareKeyboardLayoutMode: 'resize',
      adaptiveIcon: {
        foregroundImage: './assets/adaptive-icon.png',
        backgroundColor: '#ffffff',
      },
      permissions: [
        'ACCESS_COARSE_LOCATION',
        'ACCESS_FINE_LOCATION',
        'POST_NOTIFICATIONS',
        'VIBRATE',
        'RECEIVE_BOOT_COMPLETED',
      ],
      ...(tieneGoogleServices ? { googleServicesFile: './google-services.json' } : {}),
    },
    web: { favicon: './assets/favicon.png' },
    plugins: [
      'expo-font',
      'expo-sqlite',
      'expo-router',
      [
        'react-native-share',
        {
          android: ['com.whatsapp', 'com.whatsapp.w4b'],
          ios: ['whatsapp', 'wa-business'],
          enableBase64ShareAndroid: true,
        },
      ],
      [
        'expo-location',
        {
          locationWhenInUsePermission: 'Permitir ubicacion para registrar pagos y gestiones en campo.',
        },
      ],
      [
        'expo-notifications',
        {
          icon: './assets/notification-icon.png',
          color: '#1e40af',
          defaultChannel: 'cobros-admin',
          sounds: [],
        },
      ],
      'expo-updates',
    ],
    extra: {
      eas: {
        projectId: EAS_PROJECT_ID,
      },
      /** Producción (Vercel). Para LAN local: EXPO_PUBLIC_API_URL=http://TU_IP:3000/api */
      apiBaseUrl:
        process.env.EXPO_PUBLIC_API_URL || 'https://credi-crece-api-2026.vercel.app/api',
      apiHost: process.env.EXPO_PUBLIC_API_HOST || 'credi-crece-api-2026.vercel.app',
      apiPort: process.env.EXPO_PUBLIC_API_PORT || '',
      ruc: '1612710930000T',
      telefono: '86501317',
      /** Incrementar en cada publicación OTA (la app nativa puede seguir en 1.0.0). */
      otaRevision: '1.0.279',
    },
  },
};
