import React from 'react';
import { RUTAS } from '../../src/utils/navigation';
import PantallaCobrosHistorial from '../../src/components/PantallaCobrosHistorial';
import { adminGetPagosDelDia } from '../../src/services/adminCloud';

export default function CobrosHistorialAdminScreen() {
  return (
    <PantallaCobrosHistorial
      titulo="Cobros del día"
      subtitulo="Consulta y reenvío de comprobantes"
      backTo={RUTAS.adminHome}
      cargarPagos={(fecha) => adminGetPagosDelDia({ fecha })}
    />
  );
}
