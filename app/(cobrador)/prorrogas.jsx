import React, { useCallback } from 'react';
import { useAuthStore } from '../../src/store/useAuthStore';
import { PantallaProrrogas } from '../../src/components/PantallaProrrogas';
import { cobradorAplicarProrroga, cobradorGetPrestamosActivos } from '../../src/services/cobradorCloud';
import { enriquecerPrestamoParaProrroga } from '../../src/utils/enriquecerProrroga';

export default function ProrrogasCobradorScreen() {
  const { usuario } = useAuthStore();

  const cargar = useCallback(async () => {
    const res = await cobradorGetPrestamosActivos(usuario?.id);
    if (!res.success) throw new Error(res.message || 'No se pudieron cargar préstamos');
    const data = (res.data || []).map(enriquecerPrestamoParaProrroga);
    return {
      data,
      resumen: {
        cantidad: data.length,
        vencidos: data.filter((p) => p.vencido).length,
        con_prorroga: data.filter((p) => p.prorrogas_count > 0).length,
        sin_prorroga: data.filter((p) => !p.prorrogas_count).length,
      },
    };
  }, [usuario?.id]);

  return (
    <PantallaProrrogas
      titulo="Prórrogas"
      subtitulo="Misma cuota · filtrar · agregar o sumar semanas"
      backTo="/(cobrador)/creditos"
      mostrarFiltros
      cargarPrestamos={cargar}
      aplicarProrroga={(body) => cobradorAplicarProrroga(usuario?.id, body)}
    />
  );
}
