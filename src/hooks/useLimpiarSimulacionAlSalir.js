import { useCallback, useEffect } from 'react';
import { useFocusEffect } from 'expo-router';

/**
 * Limpia el resultado de una simulación al cambiar cliente/préstamo o al salir de la pantalla.
 * Necesario porque Expo Router mantiene pantallas ocultas montadas en memoria.
 */
export function useLimpiarSimulacionAlSalir(limpiar, deps = []) {
  const onLimpiar = useCallback(() => {
    limpiar();
  }, [limpiar]);

  useEffect(() => {
    onLimpiar();
    // deps intencional: clienteId, prestamoId, etc.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  useFocusEffect(
    useCallback(() => () => onLimpiar(), [onLimpiar])
  );
}
