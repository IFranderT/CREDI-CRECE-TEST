export const COLORS = {
  bg: '#0f172a',
  bgCard: '#1e293b',
  bgScreen: '#f1f5f9',
  primary: '#1E6DB7',
  primaryDark: '#155A9A',
  brandRed: '#E52329',
  success: '#16a34a',
  successBg: '#dcfce7',
  warning: '#ea580c',
  warningBg: '#ffedd5',
  danger: '#dc2626',
  dangerBg: '#fef2f2',
  text: '#0f172a',
  textMuted: '#64748b',
  textLight: '#94a3b8',
  border: '#e2e8f0',
  white: '#ffffff',
  accent: '#8b5cf6',
};

export const SHADOW = {
  shadowColor: '#0f172a',
  shadowOffset: { width: 0, height: 4 },
  shadowOpacity: 0.08,
  shadowRadius: 12,
  elevation: 3,
};

/** Moneda oficial Nicaragua (córdoba). Usar en toda la app. */
export const MONEDA = {
  simbolo: 'C$',
  codigo: 'NIO',
  locale: 'es-NI',
  nombre: 'córdoba',
};

export const fmt = (n) =>
  `${MONEDA.simbolo} ${Number(n || 0).toLocaleString(MONEDA.locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
