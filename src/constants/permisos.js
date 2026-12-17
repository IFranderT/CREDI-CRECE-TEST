/** Acciones de modo campo (mismas pantallas que usa el admin al cobrar/desembolsar). */
export const PERMISOS_MODO_CAMPO = [
  'ruta',
  'clientes.ver',
  'clientes.crear',
  'prestamos.crear',
  'prestamos.renovar',
  'cobros',
  'no_pago',
];

export const PERMISOS_DEFAULT = {
  ADMIN: ['*'],
  SUPERVISOR: [
    'cuenta',
    'clientes',
    'rutas',
    'cumplimiento',
    'tasas',
    'prestamos',
    'abonos',
    'renovaciones',
    'reportes',
    'prorrogas',
    'campo',
    ...PERMISOS_MODO_CAMPO,
  ],
  COBRADOR: [
    'ruta',
    'clientes.ver',
    'clientes.crear',
    'prestamos.crear',
    'prestamos.renovar',
    'cobros',
    'no_pago',
    'cierre_caja',
  ],
  CONTADOR: ['reportes'],
};

export const LABELS_PERMISO = {
  ruta: 'Ruta diaria',
  'clientes.ver': 'Ver clientes asignados',
  'clientes.crear': 'Crear clientes',
  'prestamos.crear': 'Crear prestamos',
  'prestamos.renovar': 'Renovar prestamos',
  cobros: 'Registrar cobros',
  no_pago: 'Gestion no pago',
  cierre_caja: 'Cierre de caja',
  reportes: 'Reportes financieros',
  clientes: 'Gestion clientes',
  cobradores: 'Gestion usuarios',
  rutas: 'Rutas',
  permisos: 'Configurar permisos',
  renovaciones: 'Renovaciones',
  prorrogas: 'Prorrogas',
  cumplimiento: 'Cumplimiento',
  tasas: 'Tasas',
  prestamos: 'Prestamos',
  abonos: 'Abonos',
  cuenta: 'Mi cuenta',
  campo: 'Modo campo',
  respaldo: 'Respaldo SQL',
  carga_masiva: 'Carga masiva',
  integridad: 'Integridad de saldos',
};

export const tienePermiso = (rol, permisos, clave) => {
  if (rol === 'ADMIN') return true;
  const lista = permisos?.[rol] || PERMISOS_DEFAULT[rol] || [];
  if (lista.includes('*') || lista.includes(clave)) return true;

  // Supervisora con «campo»: mismas acciones operativas que el admin en ruta/créditos.
  if (rol === 'SUPERVISOR' && lista.includes('campo') && PERMISOS_MODO_CAMPO.includes(clave)) {
    return true;
  }
  // Permisos padre del panel → hijos de modo campo.
  if (clave.startsWith('clientes.') && lista.includes('clientes')) return true;
  if (
    clave.startsWith('prestamos.') &&
    (lista.includes('prestamos') || lista.includes('renovaciones'))
  ) {
    return true;
  }
  return false;
};
