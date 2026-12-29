-- TiDB / MySQL DDL para microfinanzas offline-first

CREATE TABLE IF NOT EXISTS Roles (
  id VARCHAR(36) NOT NULL,
  nombre VARCHAR(50) NOT NULL,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS Usuarios (
  id VARCHAR(36) NOT NULL,
  rol_id VARCHAR(36) NOT NULL,
  nombre_completo VARCHAR(150) NOT NULL,
  email VARCHAR(100) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  activo TINYINT(1) DEFAULT 1,
  is_synced TINYINT(1) DEFAULT 0,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at DATETIME DEFAULT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_usuarios_email (email),
  KEY fk_usuario_rol (rol_id),
  CONSTRAINT fk_usuario_rol FOREIGN KEY (rol_id) REFERENCES Roles(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS Clientes (
  id VARCHAR(36) NOT NULL,
  cedula VARCHAR(40) NOT NULL,
  documento_tipo VARCHAR(20) DEFAULT 'nacional',
  clasificacion_credito VARCHAR(1) DEFAULT NULL,
  nombre_completo VARCHAR(150) NOT NULL,
  telefono VARCHAR(20) DEFAULT NULL,
  direccion TEXT DEFAULT NULL,
  latitud DECIMAL(10,8) DEFAULT NULL,
  longitud DECIMAL(11,8) DEFAULT NULL,
  is_synced TINYINT(1) DEFAULT 0,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at DATETIME DEFAULT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_clientes_cedula (cedula)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS Fiadores (
  id VARCHAR(36) NOT NULL,
  cliente_id VARCHAR(36) NOT NULL,
  cedula VARCHAR(40) NOT NULL,
  nombre_completo VARCHAR(150) NOT NULL,
  telefono VARCHAR(20) DEFAULT NULL,
  direccion TEXT DEFAULT NULL,
  is_synced TINYINT(1) DEFAULT 0,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at DATETIME DEFAULT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_fiadores_cedula (cedula),
  KEY fk_fiador_cliente (cliente_id),
  CONSTRAINT fk_fiador_cliente FOREIGN KEY (cliente_id) REFERENCES Clientes(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS Garantias (
  id VARCHAR(36) NOT NULL,
  cliente_id VARCHAR(36) NOT NULL,
  tipo_articulo VARCHAR(100) NOT NULL,
  marca VARCHAR(100) DEFAULT NULL,
  numero_serie VARCHAR(100) DEFAULT NULL,
  valor_estimado DECIMAL(10,2) NOT NULL,
  estado VARCHAR(50) DEFAULT 'Disponible',
  is_synced TINYINT(1) DEFAULT 0,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at DATETIME DEFAULT NULL,
  PRIMARY KEY (id),
  KEY fk_garantia_cliente (cliente_id),
  CONSTRAINT fk_garantia_cliente FOREIGN KEY (cliente_id) REFERENCES Clientes(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS Prestamos (
  id VARCHAR(36) NOT NULL,
  cliente_id VARCHAR(36) NOT NULL,
  fiador_id VARCHAR(36) DEFAULT NULL,
  monto_desembolsado DECIMAL(12,2) NOT NULL,
  plazo_semanas INT NOT NULL,
  tasa_interes_aplicada DECIMAL(5,4) NOT NULL,
  cuota_semanal_base DECIMAL(12,2) NOT NULL,
  monto_total_pagar DECIMAL(12,2) NOT NULL,
  saldo_pendiente DECIMAL(12,2) NOT NULL,
  frecuencia_semana INT NOT NULL DEFAULT 1,
  dias_de_cobro JSON DEFAULT NULL,
  periodicidad VARCHAR(20) NOT NULL DEFAULT 'SEMANAL',
  estado VARCHAR(50) DEFAULT 'Activo',
  fecha_desembolso DATE NOT NULL,
  renovacion_previa_id VARCHAR(36) DEFAULT NULL,
  numero_recibo_fisico VARCHAR(40) DEFAULT NULL,
  cobrador_registro_id VARCHAR(36) DEFAULT NULL,
  cobrador_entrega_id VARCHAR(36) DEFAULT NULL,
  is_synced TINYINT(1) DEFAULT 0,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at DATETIME DEFAULT NULL,
  PRIMARY KEY (id),
  KEY fk_prestamo_cliente (cliente_id),
  KEY fk_prestamo_fiador (fiador_id),
  CONSTRAINT fk_prestamo_cliente FOREIGN KEY (cliente_id) REFERENCES Clientes(id),
  CONSTRAINT fk_prestamo_fiador FOREIGN KEY (fiador_id) REFERENCES Fiadores(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS Prestamo_Garantias (
  prestamo_id VARCHAR(36) NOT NULL,
  garantia_id VARCHAR(36) NOT NULL,
  PRIMARY KEY (prestamo_id, garantia_id),
  KEY fk_prestamo_garantia_prestamo (prestamo_id),
  KEY fk_prestamo_garantia_garantia (garantia_id),
  CONSTRAINT fk_prestamo_garantia_prestamo FOREIGN KEY (prestamo_id) REFERENCES Prestamos(id),
  CONSTRAINT fk_prestamo_garantia_garantia FOREIGN KEY (garantia_id) REFERENCES Garantias(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS Cuotas_Calendario (
  id VARCHAR(36) NOT NULL,
  prestamo_id VARCHAR(36) NOT NULL,
  fecha_programada DATE NOT NULL,
  monto_programado DECIMAL(12,2) NOT NULL,
  monto_pagado DECIMAL(12,2) DEFAULT 0,
  estado VARCHAR(30) NOT NULL DEFAULT 'Programada',
  cobrador_id VARCHAR(36) DEFAULT NULL,
  is_synced TINYINT(1) DEFAULT 0,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at DATETIME DEFAULT NULL,
  PRIMARY KEY (id),
  KEY fk_cuota_prestamo (prestamo_id),
  KEY fk_cuota_cobrador (cobrador_id),
  CONSTRAINT fk_cuota_prestamo FOREIGN KEY (prestamo_id) REFERENCES Prestamos(id),
  CONSTRAINT fk_cuota_cobrador FOREIGN KEY (cobrador_id) REFERENCES Usuarios(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS Pagos (
  id VARCHAR(36) NOT NULL,
  prestamo_id VARCHAR(36) NOT NULL,
  cobrador_id VARCHAR(36) NOT NULL,
  monto_pagado DECIMAL(12,2) NOT NULL,
  fecha_pago DATETIME NOT NULL,
  latitud DECIMAL(10,8) NOT NULL,
  longitud DECIMAL(11,8) NOT NULL,
  is_synced TINYINT(1) DEFAULT 0,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at DATETIME DEFAULT NULL,
  PRIMARY KEY (id),
  KEY fk_pago_prestamo (prestamo_id),
  KEY fk_pago_cobrador (cobrador_id),
  CONSTRAINT fk_pago_prestamo FOREIGN KEY (prestamo_id) REFERENCES Prestamos(id),
  CONSTRAINT fk_pago_cobrador FOREIGN KEY (cobrador_id) REFERENCES Usuarios(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS Gestiones_No_Pago (
  id VARCHAR(36) NOT NULL,
  prestamo_id VARCHAR(36) NOT NULL,
  cobrador_id VARCHAR(36) NOT NULL,
  motivo VARCHAR(100) NOT NULL,
  fecha_gestion DATETIME NOT NULL,
  latitud DECIMAL(10,8) NOT NULL,
  longitud DECIMAL(11,8) NOT NULL,
  is_synced TINYINT(1) DEFAULT 0,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at DATETIME DEFAULT NULL,
  PRIMARY KEY (id),
  KEY fk_gestion_prestamo (prestamo_id),
  KEY fk_gestion_cobrador (cobrador_id),
  CONSTRAINT fk_gestion_prestamo FOREIGN KEY (prestamo_id) REFERENCES Prestamos(id),
  CONSTRAINT fk_gestion_cobrador FOREIGN KEY (cobrador_id) REFERENCES Usuarios(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS Historial_Prorrogas (
  id VARCHAR(36) NOT NULL,
  prestamo_id VARCHAR(36) NOT NULL,
  semanas_extra INT NOT NULL,
  saldo_anterior DECIMAL(12,2) NOT NULL,
  nueva_cuota_semanal DECIMAL(12,2) NOT NULL,
  fecha_prorroga DATETIME NOT NULL,
  comentario TEXT DEFAULT NULL,
  is_synced TINYINT(1) DEFAULT 0,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at DATETIME DEFAULT NULL,
  PRIMARY KEY (id),
  KEY fk_prorroga_prestamo (prestamo_id),
  CONSTRAINT fk_prorroga_prestamo FOREIGN KEY (prestamo_id) REFERENCES Prestamos(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS Feriados (
  id VARCHAR(36) NOT NULL,
  fecha DATE NOT NULL,
  nombre VARCHAR(120) DEFAULT NULL,
  activo TINYINT(1) NOT NULL DEFAULT 1,
  is_synced TINYINT(1) DEFAULT 1,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at DATETIME DEFAULT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_feriado_fecha (fecha)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS Renovaciones_Log (
  id VARCHAR(36) NOT NULL,
  prestamo_anterior_id VARCHAR(36) NOT NULL,
  prestamo_nuevo_id VARCHAR(36) NOT NULL,
  saldo_pendiente_anterior DECIMAL(12,2) NOT NULL,
  nuevo_desembolso DECIMAL(12,2) NOT NULL,
  base_nominal DECIMAL(12,2) NOT NULL,
  tasa_aplicada DECIMAL(5,4) NOT NULL,
  monto_total_a_pagar DECIMAL(12,2) NOT NULL,
  cuota_semanal DECIMAL(12,2) NOT NULL,
  fecha_renovacion DATETIME NOT NULL,
  cobrador_opero_id VARCHAR(36) DEFAULT NULL,
  cobrador_entrega_id VARCHAR(36) DEFAULT NULL,
  plazo_semanas INT DEFAULT NULL,
  efectivo_entregar DECIMAL(12,2) DEFAULT NULL,
  is_synced TINYINT(1) DEFAULT 0,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at DATETIME DEFAULT NULL,
  PRIMARY KEY (id),
  KEY fk_renovacion_anterior (prestamo_anterior_id),
  KEY fk_renovacion_nuevo (prestamo_nuevo_id),
  CONSTRAINT fk_renovacion_anterior FOREIGN KEY (prestamo_anterior_id) REFERENCES Prestamos(id),
  CONSTRAINT fk_renovacion_nuevo FOREIGN KEY (prestamo_nuevo_id) REFERENCES Prestamos(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS Parametros_Globales (
  id VARCHAR(36) NOT NULL,
  clave VARCHAR(100) NOT NULL,
  valor TEXT NOT NULL,
  descripcion TEXT DEFAULT NULL,
  is_synced TINYINT(1) DEFAULT 0,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at DATETIME DEFAULT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_parametros_clave (clave)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS Rutas (
  id VARCHAR(36) NOT NULL,
  nombre VARCHAR(100) NOT NULL,
  descripcion TEXT DEFAULT NULL,
  cobrador_id VARCHAR(36) DEFAULT NULL,
  activa TINYINT(1) DEFAULT 1,
  is_synced TINYINT(1) DEFAULT 0,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at DATETIME DEFAULT NULL,
  PRIMARY KEY (id),
  KEY fk_ruta_cobrador (cobrador_id),
  CONSTRAINT fk_ruta_cobrador FOREIGN KEY (cobrador_id) REFERENCES Usuarios(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS Ruta_Clientes (
  ruta_id VARCHAR(36) NOT NULL,
  cliente_id VARCHAR(36) NOT NULL,
  orden_visita INT DEFAULT 0,
  dias_cobro JSON DEFAULT NULL,
  PRIMARY KEY (ruta_id, cliente_id),
  KEY fk_ruta_cliente_ruta (ruta_id),
  KEY fk_ruta_cliente_cliente (cliente_id),
  CONSTRAINT fk_ruta_cliente_ruta FOREIGN KEY (ruta_id) REFERENCES Rutas(id),
  CONSTRAINT fk_ruta_cliente_cliente FOREIGN KEY (cliente_id) REFERENCES Clientes(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS Cierre_Caja (
  id VARCHAR(36) NOT NULL,
  cobrador_id VARCHAR(36) NOT NULL,
  fecha_cierre DATE NOT NULL,
  monto_efectivo DECIMAL(12,2) NOT NULL DEFAULT 0,
  transacciones INT NOT NULL DEFAULT 0,
  observaciones TEXT DEFAULT NULL,
  latitud DECIMAL(10,8) DEFAULT NULL,
  longitud DECIMAL(11,8) DEFAULT NULL,
  is_synced TINYINT(1) DEFAULT 0,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at DATETIME DEFAULT NULL,
  PRIMARY KEY (id),
  KEY fk_cierre_cobrador (cobrador_id),
  CONSTRAINT fk_cierre_cobrador FOREIGN KEY (cobrador_id) REFERENCES Usuarios(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

INSERT INTO Roles (id, nombre) VALUES
  ('ROL-ADMIN-UUID', 'ADMIN'),
  ('ROL-COB-UUID', 'COBRADOR')
ON DUPLICATE KEY UPDATE nombre = VALUES(nombre);
