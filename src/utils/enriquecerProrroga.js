import { fechaVencimientoCredito, prestamoEstaVencido } from './prestamoFechas';
import { hoyISO } from './zonaHoraria';
import { resolverFrecuenciaCobro } from './frecuenciaCobro';

/** YYYY-MM-DD desde Date, ISO o texto (evita "Wed Mar 04"). */
export function fechaPrestamoISO(valor) {
  if (valor == null || valor === '') return null;
  if (valor instanceof Date && !Number.isNaN(valor.getTime())) {
    const y = valor.getUTCFullYear();
    const m = String(valor.getUTCMonth() + 1).padStart(2, '0');
    const d = String(valor.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  const s = String(valor).trim();
  const iso = s.match(/^(\d{4}-\d{2}-\d{2})/);
  if (iso) return iso[1];
  if (!/^\d{4}/.test(s)) return null;
  const d = new Date(s);
  if (!Number.isNaN(d.getTime())) {
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, '0');
    const day = String(d.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }
  return null;
}

function diasEntre(desdeISO, hastaISO) {
  const a = new Date(`${desdeISO}T12:00:00`);
  const b = new Date(`${hastaISO}T12:00:00`);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return 0;
  return Math.max(0, Math.floor((b - a) / 86400000));
}

/**
 * Usa primero lo que viene de la nube (vencido, vencimiento, historial).
 */
export function enriquecerPrestamoParaProrroga(p) {
  if (!p) return p;

  const desembolsoNube = fechaPrestamoISO(p.fecha_desembolso);
  const vencNube = fechaPrestamoISO(p.fecha_vencimiento);
  const historial = Array.isArray(p.historial_prorrogas) ? p.historial_prorrogas : [];
  const tieneVencidoNube = typeof p.vencido === 'boolean';
  const tieneVencNube = !!vencNube;

  let venc = vencNube;
  let vencido = tieneVencidoNube ? p.vencido : null;
  let desembolso = desembolsoNube || null;

  if (!tieneVencidoNube || !tieneVencNube) {
    const freq = resolverFrecuenciaCobro({
      tipo_frecuencia: p.tipo_frecuencia || p.periodicidad,
      dias_de_cobro: p.dias_de_cobro,
      dias_mes: p.dias_mes,
    });
    const opts = {
      tipo_frecuencia: freq.tipo,
      periodicidad: freq.periodicidad,
      dias_mes: freq.diasMes,
    };
    if (!desembolso) desembolso = fechaPrestamoISO(p.fecha_desembolso);
    if (desembolso) {
      if (!venc) {
        venc = fechaVencimientoCredito(desembolso, p.plazo_semanas, freq.diasParaAgenda, opts);
      }
      if (!tieneVencidoNube) {
        vencido = prestamoEstaVencido({
          ...p,
          fecha_desembolso: desembolso,
          dias_de_cobro: freq.diasParaAgenda,
          periodicidad: freq.periodicidad,
        });
      }
    } else if (!tieneVencidoNube) {
      vencido = false;
    }
  }

  if (vencido == null) vencido = false;

  const hoy = hoyISO();
  const dias_vencido =
    vencido && venc
      ? Number(p.dias_vencido) > 0
        ? Number(p.dias_vencido)
        : diasEntre(venc, hoy)
      : 0;

  const semanas_prorroga_total =
    p.semanas_prorroga_total != null
      ? Number(p.semanas_prorroga_total)
      : historial.reduce((s, h) => s + (Number(h.semanas_extra) || 0), 0);

  return {
    ...p,
    fecha_desembolso: desembolso || p.fecha_desembolso,
    fecha_vencimiento: venc || p.fecha_vencimiento,
    vencido,
    dias_vencido,
    historial_prorrogas: historial,
    prorrogas_count: p.prorrogas_count != null ? Number(p.prorrogas_count) : historial.length,
    semanas_prorroga_total,
    ultima_prorroga: p.ultima_prorroga || historial[0] || null,
  };
}
