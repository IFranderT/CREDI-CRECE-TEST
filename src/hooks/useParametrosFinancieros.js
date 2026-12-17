import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import {
  cargarParametrosFinancieros,
  parametrosFinancierosFallback,
} from '../services/parametrosFinancieros';

export function useParametrosFinancieros() {
  const [params, setParams] = useState(null);

  const cargar = useCallback(async () => {
    try {
      const p = await cargarParametrosFinancieros();
      setParams(p);
      return p;
    } catch {
      const fb = parametrosFinancierosFallback();
      setParams(fb);
      return fb;
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      cargar();
    }, [cargar])
  );

  return { params: params || parametrosFinancierosFallback(), cargar, listo: params != null };
}
