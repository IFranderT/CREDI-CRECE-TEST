import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Stack } from 'expo-router';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AppState } from 'react-native';
import { initDB } from '../src/database/queries';
import { rolUsaSqliteLocal } from '../src/database/db';
import { initNotificaciones, registrarPushTokenAdmin } from '../src/services/notificaciones';
import { precargarOperadorId } from '../src/services/httpOperador';
import { programarBusquedaOta } from '../src/utils/otaUpdates';
import { useAuthStore } from '../src/store/useAuthStore';
import { configureTextInputs } from '../src/utils/configureTextInputs';
import { esAdminPanel } from '../src/utils/rolOperativo';
import { licenciaExpirada, LICENCIA_EXPIRA_MS } from '../src/utils/licenciaVigencia';
import PantallaLicenciaExpirada from '../src/components/PantallaLicenciaExpirada';
import ErrorBoundarySimple from '../src/components/ErrorBoundarySimple';

configureTextInputs();

function iniciarSqliteSiAplica() {
  const rol = useAuthStore.getState().rol;
  if (!rolUsaSqliteLocal(rol)) return;
  void initDB().catch((e) => {
    console.warn('[initDB]', e?.message || e);
  });
}

function leerExpiradaSeguro() {
  try {
    return licenciaExpirada();
  } catch {
    return false;
  }
}

export default function RootLayout() {
  const pushRegistradoRef = useRef(false);
  const [expirada, setExpirada] = useState(leerExpiradaSeguro);

  useEffect(() => {
    if (expirada) return undefined;
    let restante = 0;
    try {
      restante = LICENCIA_EXPIRA_MS - Date.now();
    } catch {
      return undefined;
    }
    if (restante <= 0) {
      setExpirada(true);
      return undefined;
    }
    const id = setTimeout(() => setExpirada(true), Math.min(restante + 50, 2147483647));
    return () => clearTimeout(id);
  }, [expirada]);

  useEffect(() => {
    const registrarPushSiAdmin = () => {
      const { rol, usuario, operadorId } = useAuthStore.getState();
      if (!esAdminPanel(rol) || !(operadorId || usuario?.id)) return;
      void registrarPushTokenAdmin().then((res) => {
        if (res.ok) pushRegistradoRef.current = true;
        else console.warn('[push root]', res.error);
      });
    };

    const t = setTimeout(() => {
      void initNotificaciones().then(() => registrarPushSiAdmin());
    }, 2000);

    const cancelOta = programarBusquedaOta();
    void precargarOperadorId().then(() => registrarPushSiAdmin());
    iniciarSqliteSiAplica();

    const unsubHydrate = useAuthStore.persist?.onFinishHydration?.(() => {
      iniciarSqliteSiAplica();
      registrarPushSiAdmin();
    });

    if (useAuthStore.persist?.hasHydrated?.()) {
      iniciarSqliteSiAplica();
      registrarPushSiAdmin();
    }

    const subApp = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        if (leerExpiradaSeguro()) setExpirada(true);
        registrarPushSiAdmin();
      }
    });

    return () => {
      clearTimeout(t);
      cancelOta?.();
      unsubHydrate?.();
      subApp.remove();
    };
  }, []);

  return (
    <SafeAreaProvider>
      <ErrorBoundarySimple>
        {/* Siempre montar Stack: quitarlo provoca pantallazo negro en Expo Router. */}
        <Stack screenOptions={{ headerShown: false }} />
        {expirada ? (
          <View style={styles.bloqueo} pointerEvents="auto">
            <PantallaLicenciaExpirada />
          </View>
        ) : null}
      </ErrorBoundarySimple>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  bloqueo: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 9999,
    elevation: 9999,
    backgroundColor: '#f1f5f9',
  },
});
