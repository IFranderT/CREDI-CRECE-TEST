/** Licencia de uso de la app: bloquea al llegar al día de expiración (00:00 América/Managua). */
export const LICENCIA_EXPIRA_DIA = '2026-12-31';

/** Instante de bloqueo: 31-dic-2026 00:00:00 Nicaragua (UTC−6). */
export const LICENCIA_EXPIRA_MS = Date.parse(`${LICENCIA_EXPIRA_DIA}T06:00:00.000Z`);

export function msRestantesLicencia(ahora = Date.now()) {
  return Math.max(0, LICENCIA_EXPIRA_MS - ahora);
}

export function licenciaExpirada(ahora = Date.now()) {
  return ahora >= LICENCIA_EXPIRA_MS;
}

/** Texto corto para el header: "37d 14h 05m" / "02h 15m 03s" / "Expirada". */
export function formatearCountdownLicencia(ms) {
  if (ms <= 0) return 'Expirada';
  const totalSeg = Math.floor(ms / 1000);
  const d = Math.floor(totalSeg / 86400);
  const h = Math.floor((totalSeg % 86400) / 3600);
  const m = Math.floor((totalSeg % 3600) / 60);
  const s = totalSeg % 60;
  const pad = (n) => String(n).padStart(2, '0');
  if (d > 0) return `${d}d ${pad(h)}h ${pad(m)}m`;
  if (h > 0) return `${pad(h)}h ${pad(m)}m ${pad(s)}s`;
  return `${pad(m)}m ${pad(s)}s`;
}

export function etiquetaLicenciaCountdown(ahora = Date.now()) {
  const ms = msRestantesLicencia(ahora);
  if (ms <= 0) return 'Licencia expirada · 31/12/2026';
  return `Licencia · ${formatearCountdownLicencia(ms)} · vence 31/12/2026`;
}
