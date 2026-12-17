/** Roles con panel admin / modo campo operativo. */

export function esAdminPanel(rol) {
  return rol === 'ADMIN' || rol === 'SUPERVISOR';
}

/** Cobros y cartera en pantallas de cobrador (admin o supervisora). */
export function esAdminCampo(rol) {
  return rol === 'ADMIN' || rol === 'SUPERVISOR';
}

export function operaComoCobrador(rol) {
  return rol === 'COBRADOR' || esAdminCampo(rol);
}

/** Solo el dueño: permisos globales y respaldo SQL. */
export function puedeConfigurarSistema(rol) {
  return rol === 'ADMIN';
}

export function etiquetaRol(rol) {
  if (rol === 'ADMIN') return 'ADMIN';
  if (rol === 'SUPERVISOR') return 'SUPERVISORA';
  if (rol === 'CONTADOR') return 'CONTADOR';
  return 'COBRADOR';
}
