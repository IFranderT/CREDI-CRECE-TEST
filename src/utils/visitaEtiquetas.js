export function etiquetaVisitaDesdePago(pg, esLiquidacion = false) {
  const porAdmin = pg && Number(pg.registrado_por_admin) === 1;
  if (esLiquidacion && porAdmin) return 'Liquidación por administrador';
  if (esLiquidacion) return 'Liquidación anticipada';
  if (porAdmin) return 'Cobrado por administrador';
  const tipo = String(pg?.tipo_cobro || pg?.tipo || '').toLowerCase();
  if (tipo === 'fuera_dia' || tipo === 'espontaneo') return 'Cobro fuera de día';
  return null;
}

/** Liquidación explícita (no confundir con última cuota / saldo 0 tras cobro normal). */
export function esLiquidacionVisita(pg, prestamo = null) {
  const visita = prestamo && prestamo !== pg ? prestamo : null;
  const ctx = visita || pg || {};

  if (ctx.tipo_visita === 'liquidado') return true;
  if (ctx.tipo_cobro === 'liquidacion' || ctx.tipo === 'liquidacion') return true;
  if (Number(ctx.es_liquidacion) === 1) return true;
  if (ctx.liquidacion === true) return true;

  const etiq = String(ctx.etiqueta_visita || '').toLowerCase();
  if (etiq.includes('liquidaci')) return true;

  if (pg && pg !== ctx) {
    if (pg.tipo_cobro === 'liquidacion' || pg.tipo === 'liquidacion') return true;
    if (Number(pg.es_liquidacion) === 1) return true;
    if (pg.liquidacion === true) return true;
  }

  return false;
}

/** Badge y filtros de la cuadrícula: solo liquidación explícita. */
export function esLiquidadoEnCuadricula(item, recibo = null) {
  if (esLiquidacionVisita(item, item)) return true;
  if (recibo?.liquidacion) return true;
  return false;
}

/** Asegura tipo_visita liquidado solo con señales explícitas; no degrada liquidado. */
export function normalizarVisitaLiquidacion(item) {
  if (!item) return item;
  const cobrado =
    item.estado_visita === 'cobrado' ||
    item.estado_visita === 'cobrado_admin' ||
    item.tipo_visita === 'cobrado' ||
    item.tipo_visita === 'liquidado';
  if (!cobrado) return item;

  if (item.tipo_visita === 'liquidado') return item;

  if (esLiquidacionVisita(item, item)) {
    return {
      ...item,
      tipo_visita: 'liquidado',
      etiqueta_visita:
        item.etiqueta_visita && item.etiqueta_visita !== 'Cobro registrado'
          ? item.etiqueta_visita
          : item.etiqueta_visita || 'Liquidación',
    };
  }

  return item;
}
