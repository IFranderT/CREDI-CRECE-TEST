// src/types/models.js
// Definición de tipos de datos (TypeScript-like JSDoc)

/**
 * @typedef {Object} Usuario
 * @property {string} id - UUID v4 del usuario
 * @property {string} rol_id - FK a Roles(id)
 * @property {string} nombre_completo - Nombre completo
 * @property {string} email - Email único
 * @property {string} password_hash - Hash seguro de contraseña
 * @property {number} activo - 1 o 0
 * @property {number} is_synced - Bandera de sincronización
 * @property {string} updated_at - ISO timestamp de última actualización
 * @property {string} deleted_at - ISO timestamp de soft delete (nullable)
 */

/**
 * @typedef {Object} Cliente
 * @property {string} id - UUID v4
 * @property {string} cedula - Cédula única
 * @property {string} nombre_completo
 * @property {string} telefono - (nullable)
 * @property {string} direccion - (nullable)
 * @property {number} latitud - Coordenada GPS (nullable)
 * @property {number} longitud - Coordenada GPS (nullable)
 * @property {number} is_synced
 * @property {string} updated_at
 * @property {string} deleted_at
 */

/**
 * @typedef {Object} Fiador
 * @property {string} id - UUID v4
 * @property {string} cliente_id - FK a Clientes(id)
 * @property {string} cedula - Cédula única
 * @property {string} nombre_completo
 * @property {string} telefono
 * @property {string} direccion
 * @property {number} is_synced
 * @property {string} updated_at
 * @property {string} deleted_at
 */

/**
 * @typedef {Object} Garantia
 * @property {string} id - UUID v4
 * @property {string} cliente_id - FK a Clientes(id)
 * @property {string} tipo_articulo - Ej: "Televisor"
 * @property {string} marca - (nullable)
 * @property {string} numero_serie - (nullable)
 * @property {number} valor_estimado - Valuación en C$
 * @property {string} estado - 'Disponible' | 'Comprometida' | 'Perdida'
 * @property {number} is_synced
 * @property {string} updated_at
 * @property {string} deleted_at
 */

/**
 * @typedef {Object} Prestamo
 * @property {string} id - UUID v4
 * @property {string} cliente_id - FK a Clientes(id)
 * @property {string} fiador_id - FK a Fiadores(id) (nullable)
 * @property {number} monto_desembolsado - Capital base
 * @property {number} plazo_semanas - 4, 8, 12, 16, etc.
 * @property {number} tasa_interes_aplicada - 0.1 (10%), 0.2 (20%), etc.
 * @property {number} cuota_semanal_base - Dividido en `diasDeCobro`
 * @property {number} monto_total_pagar - Capital + Interés
 * @property {number} saldo_pendiente - Actualizado con cada pago
 * @property {number} frecuencia_semana - 1 para semanal
 * @property {string} dias_de_cobro - JSON array: ['LUNES', 'MARTES', ...]
 * @property {string} periodicidad - 'SEMANAL' | 'DIARIA' | 'MENSUAL'
 * @property {string} estado - 'Activo' | 'Pagado' | 'Cerrado por Renovación'...
 * @property {string} fecha_desembolso - ISO date YYYY-MM-DD
 * @property {string} renovacion_previa_id - FK a Prestamo anterior (nullable)
 * @property {number} is_synced
 * @property {string} updated_at
 * @property {string} deleted_at
 */

/**
 * @typedef {Object} Pago
 * @property {string} id - UUID v4
 * @property {string} prestamo_id - FK a Prestamos(id)
 * @property {string} cobrador_id - FK a Usuarios(id)
 * @property {number} monto_pagado - Monto recibido
 * @property {string} fecha_pago - ISO datetime con zona horaria
 * @property {number} latitud - GPS capturado al pago
 * @property {number} longitud - GPS capturado al pago
 * @property {number} is_synced - Bandera de sincronización
 * @property {string} updated_at
 * @property {string} deleted_at
 */

/**
 * @typedef {Object} GestionNoPago
 * @property {string} id - UUID v4
 * @property {string} prestamo_id - FK a Prestamos(id)
 * @property {string} cobrador_id - FK a Usuarios(id)
 * @property {string} motivo - Razón del no pago
 * @property {string} fecha_gestion - ISO datetime
 * @property {number} latitud - GPS de la visita
 * @property {number} longitud
 * @property {number} is_synced
 * @property {string} updated_at
 * @property {string} deleted_at
 */

/**
 * @typedef {Object} CuotasCalendario
 * @property {string} id - UUID v4
 * @property {string} prestamo_id - FK a Prestamos(id)
 * @property {string} fecha_programada - ISO date
 * @property {number} monto_programado - Cuota esperada
 * @property {number} monto_pagado - Cuota recibida (default 0)
 * @property {string} estado - 'Programada' | 'Pagada' | 'Vencida'
 * @property {string} cobrador_id - FK a Usuarios(id) (nullable)
 * @property {number} is_synced
 * @property {string} updated_at
 * @property {string} deleted_at
 */

/**
 * @typedef {Object} Prorroga
 * @property {string} id - UUID v4
 * @property {string} prestamo_id - FK a Prestamos(id)
 * @property {number} semanas_extra - Semanas adicionales
 * @property {number} saldo_anterior - Saldo pendiente al momento de prórroga
 * @property {number} nueva_cuota_semanal - Nueva cuota resultante
 * @property {string} fecha_prorroga - ISO datetime
 * @property {string} comentario - Justificación (nullable)
 * @property {number} is_synced
 * @property {string} updated_at
 */

/**
 * @typedef {Object} Renovacion
 * @property {string} id - UUID v4
 * @property {string} prestamo_anterior_id - FK a Prestamo anterior
 * @property {string} prestamo_nuevo_id - FK a Prestamo nuevo
 * @property {number} saldo_pendiente_anterior
 * @property {number} nuevo_desembolso - Efectivo entregado
 * @property {number} base_nominal - Saldo anterior + nuevo desembolso
 * @property {number} tasa_aplicada - Nueva tasa (10% por 4 semanas, 20% por 8, etc.)
 * @property {number} monto_total_a_pagar
 * @property {number} cuota_semanal
 * @property {string} fecha_renovacion
 * @property {number} is_synced
 * @property {string} updated_at
 */

export {};
