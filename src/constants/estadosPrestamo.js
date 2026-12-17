// src/constants/estadosPrestamo.js
// Estados posibles de un préstamo y transiciones válidas

export const ESTADOS_PRESTAMO = {
    ACTIVO: 'Activo',
    PAGADO: 'Pagado',
    PERDIDA: 'Perdida',
    CERRADO_POR_RENOVACION: 'Cerrado por Renovación',
    CERRADO_POR_INCUMPLIMIENTO: 'Cerrado por Incumplimiento',
    EN_PRORROGA: 'En Prórroga',
    SUSPENDIDO: 'Suspendido'
};

export const TRANSICIONES_VALIDAS = {
    [ESTADOS_PRESTAMO.ACTIVO]: [
        ESTADOS_PRESTAMO.PAGADO,
        ESTADOS_PRESTAMO.PERDIDA,
        ESTADOS_PRESTAMO.CERRADO_POR_RENOVACION,
        ESTADOS_PRESTAMO.CERRADO_POR_INCUMPLIMIENTO,
        ESTADOS_PRESTAMO.EN_PRORROGA,
        ESTADOS_PRESTAMO.SUSPENDIDO
    ],
    [ESTADOS_PRESTAMO.EN_PRORROGA]: [
        ESTADOS_PRESTAMO.PAGADO,
        ESTADOS_PRESTAMO.CERRADO_POR_RENOVACION,
        ESTADOS_PRESTAMO.CERRADO_POR_INCUMPLIMIENTO,
        ESTADOS_PRESTAMO.SUSPENDIDO
    ],
    [ESTADOS_PRESTAMO.SUSPENDIDO]: [
        ESTADOS_PRESTAMO.ACTIVO,
        ESTADOS_PRESTAMO.CERRADO_POR_INCUMPLIMIENTO
    ]
};

export const esTransicionValida = (estadoActual, estadoNuevo) => {
    const transiciones = TRANSICIONES_VALIDAS[estadoActual];
    return transiciones ? transiciones.includes(estadoNuevo) : false;
};

export const ESTADOS_CUOTA = {
    PROGRAMADA: 'Programada',
    PAGADA: 'Pagada',
    VENCIDA: 'Vencida',
    CONDONADA: 'Condonada'
};

export const MOTIVOS_CASTIGO_PERDIDA = [
  'Cliente no localizable',
  'Negativa de pago',
  'Incumplimiento prolongado',
  'Cliente fallecido',
  'Pérdida total de capacidad de pago',
  'Decisión administrativa',
  'Otro',
];

export const MOTIVOS_NO_PAGO = [
    'No estaba',
    'Promesa de pago posterior',
    'Razones económicas',
    'Enfermedad / Emergencia',
    'Cliente se rehusa',
    'Asegurado en litigio',
    'Otro'
];

export const TIPOS_ARTICULOS_GARANTIA = [
    'Televisor',
    'Refrigerador',
    'Lavadora',
    'Motocicleta',
    'Bicicleta',
    'Joyería',
    'Electrónica',
    'Herramientas',
    'Otro'
];
