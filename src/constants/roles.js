// src/constants/roles.js
// Definición centralizada de roles y permisos

export const ROLES = {
    ADMIN: 'ADMIN',
    COBRADOR: 'COBRADOR'
};

export const ROL_IDS = {
    ADMIN: 'ROL-ADMIN-UUID',
    COBRADOR: 'ROL-COB-UUID'
};

export const PERMISOS_POR_ROL = {
    [ROLES.ADMIN]: {
        verDashboard: true,
        aprobarCreditos: true,
        modificarParametros: true,
        generarReportes: true,
        asignarRutas: true,
        verTodos: true
    },
    [ROLES.COBRADOR]: {
        registrarPagos: true,
        registrarGestiones: true,
        registrarClientes: true,
        registrarGarantias: true,
        cierreCaja: true,
        imprimirRecibos: true,
        compartirWhatsApp: true,
        verSoloCartera: true
    }
};

export const puedeAcceder = (rol, permiso) => {
    return PERMISOS_POR_ROL[rol]?.[permiso] ?? false;
};
