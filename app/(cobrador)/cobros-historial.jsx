import React from 'react';
import { useAuthStore } from '../../src/store/useAuthStore';
import PantallaCobrosHistorial from '../../src/components/PantallaCobrosHistorial';
import { cobradorGetPagosPorFecha } from '../../src/services/cobradorCloud';

export default function CobrosHistorialCobradorScreen() {
  const { usuario } = useAuthStore();

  return (
    <PantallaCobrosHistorial
      titulo="Mis cobros"
      subtitulo="Días anteriores — consulta y cierre olvidado"
      backTo="/(cobrador)/ruta-diaria"
      cargarPagos={(fecha) => cobradorGetPagosPorFecha(usuario?.id, fecha)}
      cobradorId={usuario?.id}
      permitirCierreOlvidado
    />
  );
}
