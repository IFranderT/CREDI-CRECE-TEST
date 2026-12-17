import { mensajeDocumentoDesembolso, enriquecerDocumentoDesembolso } from './documentoDesembolso';
import { calcularFechasPrestamo } from './prestamoFechas';
import { resolverFrecuenciaCobro, TIPO_DIAS_MES } from './frecuenciaCobro';
import { codigoCliente } from './cliente';
import { totalesContratoDesembolso } from './finanzas';
import { resolverCuotaPorVisitaDiasMes } from './diasMesCuota';

const parseDiasRaw = (raw) => {
  if (raw == null || raw === '') return [];
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string') {
    try {
      const p = JSON.parse(raw);
      if (Array.isArray(p)) return p;
    } catch {
      /* ignore */
    }
  }
  return [];
};

/** Cuota por visita correcta según SEMANAL o DIAS_MES. */
const cuotaVisitaDesdeRow = (row, freq) => {
  if (row.cuota_por_dia != null && Number(row.cuota_por_dia) > 0) {
    return Number(row.cuota_por_dia);
  }
  const total = Number(row.monto_total_pagar) || 0;
  const cuotaSem = Number(row.cuota_semanal_base) || 0;
  const n = freq.diasParaAgenda.length || 1;
  const plazo = Number(row.plazo_semanas) || 0;

  if (freq.tipo === TIPO_DIAS_MES) {
    const r = resolverCuotaPorVisitaDiasMes(total, plazo, freq.diasMes, {
      fecha_desembolso: row.fecha_desembolso,
    });
    if (r.visitas > 0 && r.cuotaPorDiaDeCobro > 0) return r.cuotaPorDiaDeCobro;
    if (cuotaSem > 0) return Number(((cuotaSem * 4) / n).toFixed(2));
    return null;
  }

  if (cuotaSem > 0) return Number((cuotaSem / n).toFixed(2));
  return null;
};

export const datosMensajeDesdeEntrega = (row, cobradorEntregaNombre) => {
  const esRenovacion = !!row.renovacion_previa_id;
  const diasRaw = row.dias_de_cobro;
  const freq = resolverFrecuenciaCobro({
    tipo_frecuencia: row.tipo_frecuencia || row.periodicidad,
    dias_de_cobro: diasRaw,
    dias_mes: row.dias_mes,
  });
  const fechas = calcularFechasPrestamo({
    fecha_desembolso: row.fecha_desembolso,
    plazo_semanas: row.plazo_semanas,
    dias_de_cobro: diasRaw,
    tipo_frecuencia: freq.tipo,
    dias_mes: freq.diasMes,
  });
  const baseNom = row.base_nominal ?? row.monto_desembolsado;
  const contrato = totalesContratoDesembolso(row, diasRaw);
  const totalPagar = contrato.montoTotalPagar;
  const interes =
    row.base_nominal != null
      ? Number((totalPagar - Number(row.base_nominal)).toFixed(2))
      : contrato.interesTotal;
  const tasaGlobalPct = Number((Number(row.tasa_interes_aplicada || 0) * 100).toFixed(2));
  // DIAS_MES: siempre total÷visitas estimadas (no dividir cuota semanal entre Lun/Mie/Vie).
  const cuotaPorDia =
    freq.tipo === TIPO_DIAS_MES
      ? cuotaVisitaDesdeRow(
          { ...row, monto_total_pagar: totalPagar, cuota_semanal_base: contrato.cuotaSemanalBase },
          freq
        ) ?? contrato.cuotaPorDiaDeCobro
      : contrato.cuotaPorDiaDeCobro != null
        ? contrato.cuotaPorDiaDeCobro
        : cuotaVisitaDesdeRow(
            { ...row, monto_total_pagar: totalPagar, cuota_semanal_base: contrato.cuotaSemanalBase },
            freq
          );

  const baseNum = Number(baseNom) || 0;
  const saldoAnt =
    row.saldo_pendiente_anterior != null ? Number(row.saldo_pendiente_anterior) : null;
  let efectivoEntregar =
    row.efectivo_entregar != null
      ? Number(row.efectivo_entregar)
      : esRenovacion && saldoAnt != null
        ? Number((baseNum - saldoAnt).toFixed(2))
        : Number(row.monto_desembolsado) || 0;
  // Defensa: no mostrar el recibo íntegro si hay saldo anterior
  if (
    esRenovacion &&
    saldoAnt != null &&
    Math.abs(efectivoEntregar - baseNum) < 0.02 &&
    Math.abs(baseNum - saldoAnt) > 0.02
  ) {
    efectivoEntregar = Number((baseNum - saldoAnt).toFixed(2));
  }

  const base = {
    tipo: esRenovacion ? 'renovacion' : 'nuevo',
    clienteNombre: row.nombre_completo,
    codigo_cliente: codigoCliente(row.codigo_cliente ?? row.cliente_id),
    cliente_id: row.cliente_id ?? codigoCliente(row),
    cedula: row.cedula,
    fechaDesembolso: row.fecha_desembolso,
    saldoAnterior: saldoAnt,
    nuevoDesembolso: row.nuevo_desembolso || row.monto_desembolsado,
    baseNominal: baseNom,
    montoDesembolso: row.monto_desembolsado,
    plazoSemanas: row.plazo_semanas,
    tasaAplicada: row.tasa_interes_aplicada,
    tasaGlobalPct,
    interesTotal: interes,
    montoTotalPagar: totalPagar,
    cuotaSemanal: contrato.cuotaSemanalBase,
    montoTotalVigente: contrato.huboNegociacion ? contrato.montoTotalVigente : undefined,
    cuotaPorDia,
    cuotaPorDiaDeCobro: cuotaPorDia,
    efectivoEntregar,
    fechaVencimiento: fechas.fechaVencimiento,
    ultimoDiaCobroSemana: fechas.ultimoDiaCobroSemana,
    cobradorOpero:
      row.cobrador_registro_nombre ||
      row.cobrador_opero_nombre ||
      row.operador_nombre ||
      null,
    cobradorEntrega: cobradorEntregaNombre,
    prestamoNuevoId: row.prestamo_id,
    numeroReciboFisico: row.numero_recibo_fisico,
    diasCobro: freq.diasParaAgenda.length ? freq.diasParaAgenda : parseDiasRaw(diasRaw),
    dias_de_cobro: diasRaw,
    dias_mes: freq.tipo === TIPO_DIAS_MES ? freq.diasMes : undefined,
    tipo_frecuencia: freq.tipo,
    periodicidad: freq.periodicidad,
  };
  const adminEntrega =
    row.desembolsado_por_admin ||
    (row.cobrador_registro_id &&
      row.cobrador_entrega_id &&
      row.cobrador_registro_id === row.cobrador_entrega_id);
  return enriquecerDocumentoDesembolso(base, { desembolsadoPorAdmin: adminEntrega });
};

export const mensajeEntregaPendiente = (row, cobradorEntregaNombre) =>
  mensajeDocumentoDesembolso(datosMensajeDesdeEntrega(row, cobradorEntregaNombre));

/** Fila préstamo (SQLite o TiDB) → objeto para BotonDocumentoCredito. */
export const documentoDesdePrestamoRow = (row, cobradorEntregaNombre = null, opts = {}) =>
  datosMensajeDesdeEntrega(
    {
      ...row,
      prestamo_id: row.id || row.prestamo_id,
      nombre_completo: row.nombre_completo || row.clienteNombre,
      cedula: row.cedula,
      desembolsado_por_admin: opts.desembolsadoPorAdmin || row.desembolsado_por_admin,
    },
    opts.desembolsadoPorAdmin ? null : cobradorEntregaNombre ?? row.cobrador_entrega_nombre ?? null
  );

/** Documento para BotonDocumentoCredito desde préstamo activo + cliente (perfil, etc.). */
export const documentoDesdePrestamoYCliente = (prestamo, cliente, opts = {}) => {
  const freq = resolverFrecuenciaCobro({
    tipo_frecuencia: prestamo.tipo_frecuencia || prestamo.periodicidad || opts.tipo_frecuencia,
    dias_de_cobro: prestamo.dias_de_cobro || opts.diasCobro,
    dias_mes: prestamo.dias_mes || opts.dias_mes,
  });
  const fechas = calcularFechasPrestamo({
    fecha_desembolso: prestamo.fecha_desembolso,
    plazo_semanas: prestamo.plazo_semanas,
    dias_de_cobro: prestamo.dias_de_cobro,
    tipo_frecuencia: freq.tipo,
    dias_mes: freq.diasMes,
  });
  const contrato = totalesContratoDesembolso(prestamo, prestamo.dias_de_cobro || opts.diasCobro);
  const totalPagar = contrato.montoTotalPagar;
  const montoDes = Number(prestamo.monto_desembolsado) || 0;
  const interes = contrato.interesTotal;
  const esRenovacion = !!prestamo.renovacion_previa_id || opts.tipo === 'renovacion';
  const saldoAnt =
    opts.saldoAnterior != null
      ? Number(opts.saldoAnterior)
      : prestamo.saldo_pendiente_anterior != null
        ? Number(prestamo.saldo_pendiente_anterior)
        : null;
  const baseNom =
    opts.baseNominal != null
      ? Number(opts.baseNominal)
      : prestamo.base_nominal != null
        ? Number(prestamo.base_nominal)
        : opts.nuevoDesembolso != null
          ? Number(opts.nuevoDesembolso)
          : montoDes;
  const efectivoOpts = opts.efectivoEntregar ?? prestamo.efectivo_entregar;
  let efectivoEntregar =
    efectivoOpts != null
      ? Number(efectivoOpts)
      : esRenovacion && saldoAnt != null
        ? Number((baseNom - saldoAnt).toFixed(2))
        : montoDes;
  if (
    esRenovacion &&
    saldoAnt != null &&
    Math.abs(efectivoEntregar - baseNom) < 0.02 &&
    Math.abs(baseNom - saldoAnt) > 0.02
  ) {
    efectivoEntregar = Number((baseNom - saldoAnt).toFixed(2));
  }
  const cuotaPorDia =
    opts.cuotaPorDia != null
      ? opts.cuotaPorDia
      : freq.tipo === TIPO_DIAS_MES
        ? cuotaVisitaDesdeRow(
            {
              ...prestamo,
              monto_total_pagar: totalPagar,
              cuota_semanal_base: contrato.cuotaSemanalBase,
            },
            freq
          ) ?? contrato.cuotaPorDiaDeCobro
        : contrato.cuotaPorDiaDeCobro != null
          ? contrato.cuotaPorDiaDeCobro
          : cuotaVisitaDesdeRow(
              {
                ...prestamo,
                monto_total_pagar: totalPagar,
                cuota_semanal_base: contrato.cuotaSemanalBase,
              },
              freq
            );

  const doc = {
    tipo: esRenovacion ? 'renovacion' : 'nuevo',
    clienteNombre: cliente.nombre_completo,
    codigo_cliente: codigoCliente(cliente.codigo_cliente ?? cliente.id),
    cliente_id: cliente.id ?? codigoCliente(cliente),
    cedula: cliente.cedula,
    fechaDesembolso: prestamo.fecha_desembolso,
    saldoAnterior: saldoAnt,
    nuevoDesembolso: opts.nuevoDesembolso ?? prestamo.nuevo_desembolso ?? montoDes,
    baseNominal: baseNom,
    montoDesembolso: montoDes,
    plazoSemanas: prestamo.plazo_semanas,
    tasaAplicada: prestamo.tasa_interes_aplicada,
    tasaGlobalPct: Number((Number(prestamo.tasa_interes_aplicada || 0) * 100).toFixed(2)),
    interesTotal: interes,
    montoTotalPagar: totalPagar,
    cuotaSemanal: contrato.cuotaSemanalBase,
    montoTotalVigente: contrato.huboNegociacion ? contrato.montoTotalVigente : undefined,
    cuotaPorDia,
    cuotaPorDiaDeCobro: cuotaPorDia,
    efectivoEntregar,
    fechaVencimiento: fechas.fechaVencimiento,
    ultimoDiaCobroSemana: fechas.ultimoDiaCobroSemana,
    cobradorOpero:
      opts.cobradorOpero ||
      prestamo.cobrador_registro_nombre ||
      prestamo.cobrador_opero_nombre ||
      null,
    cobradorEntrega: opts.cobradorEntrega || prestamo.cobrador_entrega_nombre || null,
    prestamoNuevoId: prestamo.id,
    numeroReciboFisico: prestamo.numero_recibo_fisico,
    diasCobro: freq.diasParaAgenda.length ? freq.diasParaAgenda : prestamo.dias_de_cobro || opts.diasCobro,
    dias_mes: freq.tipo === TIPO_DIAS_MES ? freq.diasMes : undefined,
    tipo_frecuencia: freq.tipo,
    periodicidad: freq.periodicidad,
  };
  return enriquecerDocumentoDesembolso(doc, { desembolsadoPorAdmin: opts.desembolsadoPorAdmin });
};
