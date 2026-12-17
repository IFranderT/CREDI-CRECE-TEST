/** Marca Credi Crece — colores extraídos del logo oficial */
export const BRAND = {
  nombre: 'Credi Crece',
  slogan: 'Creciendo Juntos',
  pais: 'Nicaragua',
  ciudad: 'Estelí',
  ruc: '1612710930000T',
  /** Etiqueta de proyecto (pie de app / Acerca de; no va en comprobantes ni reportes). */
  titularApp: 'Proyecto Demo · Prueba Proyecto Estudiantil',
  telefono: '86501317',
  whatsappFooter: 'Credi Crece · Estelí, Nicaragua',
  colors: {
    blue: '#1E6DB7',
    blueDark: '#155A9A',
    red: '#E52329',
    redDark: '#C41E24',
  },
};

export const LOGO = require('../../assets/logo-credi-crece.png');

/** Línea legal para comprobantes, reportes e impresión (financiera). */
export const lineaLegalRecibo = () =>
  `${BRAND.nombre} · RUC ${BRAND.ruc} · ${BRAND.ciudad}, ${BRAND.pais}`;

/** Línea de empresa para pie de la app (una sola vez, sin repetir RUC). */
export const lineaEmpresaApp = () => `${BRAND.nombre} · RUC ${BRAND.ruc}`;

/** Pie de app: aviso de proyecto demo (reemplaza copyright / titular). */
export const lineasDerechosApp = () => [
  'Proyecto Demo',
  'Prueba Proyecto Estudiantil',
];

/** @deprecated Use lineaEmpresaApp */
export const lineaRucFinanciera = lineaEmpresaApp;

/** Aviso de proyecto en una sola línea (p. ej. textos cortos). */
export const lineaCopyright = () => lineasDerechosApp().join(' · ');

/** Bloque legal completo (array de líneas) */
export const lineasLegales = () => [lineaLegalRecibo(), lineaCopyright()];
