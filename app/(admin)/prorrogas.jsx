import React, { useCallback } from 'react';
import { RUTAS } from '../../src/utils/navigation';
import { PantallaProrrogas } from '../../src/components/PantallaProrrogas';
import { adminGetPrestamos, adminNegociarCredito, adminCorregirPlazoProrroga } from '../../src/services/adminCloud';
import { enriquecerPrestamoParaProrroga } from '../../src/utils/enriquecerProrroga';

export default function ProrrogasScreen() {
  const cargar = useCallback(async () => {
    const res = await adminGetPrestamos();
    if (!res.success) {
      throw new Error(
        res.offline
          ? 'Sin conexión a la nube. Conéctese a internet para ver prórrogas y vencidos.'
          : res.message || 'No se pudieron cargar préstamos de la nube'
      );
    }
    const data = (res.data || [])
      .filter((p) => p.estado === 'Activo')
      .map(enriquecerPrestamoParaProrroga);

    const resumen = {
      cantidad: res.resumen?.cantidad ?? data.length,
      vencidos:
        res.resumen?.vencidos != null
          ? res.resumen.vencidos
          : data.filter((p) => p.vencido).length,
      con_prorroga:
        res.resumen?.con_prorroga != null
          ? res.resumen.con_prorroga
          : data.filter((p) => p.prorrogas_count > 0).length,
      sin_prorroga:
        res.resumen?.sin_prorroga != null
          ? res.resumen.sin_prorroga
          : data.filter((p) => !p.prorrogas_count).length,
      saldo_total:
        res.resumen?.saldo_total != null
          ? res.resumen.saldo_total
          : Number(data.reduce((s, p) => s + Number(p.saldo_pendiente || 0), 0).toFixed(2)),
    };

    return { data, resumen };
  }, []);

  const corregir = useCallback(async (body) => {
    const id = body.prestamo_id;
    return adminCorregirPlazoProrroga(id, body);
  }, []);

  return (
    <PantallaProrrogas
      titulo="Prórrogas y negociación"
      subtitulo="Más tiempo · mora · perdonar saldo · corregir plazo"
      backTo={RUTAS.adminHome}
      mostrarFiltros
      negociacionCompleta
      infoTexto="Toque un crédito para negociar (prórroga, mora, perdón) o corregir semanas base / prórroga mal marcadas."
      vacioTexto="No hay préstamos en este filtro (nube)."
      cargarPrestamos={cargar}
      aplicarProrroga={adminNegociarCredito}
      corregirPlazoProrroga={corregir}
    />
  );
}
