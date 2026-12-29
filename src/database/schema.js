// src/database/schema.js

export const DDL_QUERIES = [
  `CREATE TABLE IF NOT EXISTS Roles (
      id TEXT PRIMARY KEY,
      nombre TEXT NOT NULL
  )`,

  `CREATE TABLE IF NOT EXISTS Usuarios (
      id TEXT PRIMARY KEY,
      rol_id TEXT NOT NULL,
      nombre_completo TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT,
      activo INTEGER DEFAULT 1,
      is_synced INTEGER DEFAULT 0,
      updated_at TEXT DEFAULT (datetime('now')),
      deleted_at TEXT,
      FOREIGN KEY (rol_id) REFERENCES Roles(id)
  )`,

  `CREATE TABLE IF NOT EXISTS Clientes (
      id TEXT PRIMARY KEY,
      cedula TEXT UNIQUE NOT NULL,
      documento_tipo TEXT DEFAULT 'nacional',
      clasificacion_credito TEXT,
      primer_nombre TEXT,
      segundo_nombre TEXT,
      primer_apellido TEXT,
      segundo_apellido TEXT,
      nombre_completo TEXT NOT NULL,
      telefono TEXT,
      direccion TEXT,
      actividad_economica TEXT,
      latitud REAL,
      longitud REAL,
      latitud_cobro REAL,
      longitud_cobro REAL,
      cobrador_id TEXT,
      is_synced INTEGER DEFAULT 0,
      cloud_coords_synced INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      deleted_at TEXT,
      FOREIGN KEY (cobrador_id) REFERENCES Usuarios(id) ON DELETE SET NULL
  )`,

  `CREATE TABLE IF NOT EXISTS Fiadores (
      id TEXT PRIMARY KEY,
      cliente_id TEXT NOT NULL,
      cedula TEXT UNIQUE NOT NULL,
      nombre_completo TEXT NOT NULL,
      telefono TEXT,
      direccion TEXT,
      is_synced INTEGER DEFAULT 0,
      updated_at TEXT DEFAULT (datetime('now')),
      deleted_at TEXT,
      FOREIGN KEY (cliente_id) REFERENCES Clientes(id) ON DELETE CASCADE
  )`,

  `CREATE TABLE IF NOT EXISTS Garantias (
      id TEXT PRIMARY KEY,
      cliente_id TEXT NOT NULL,
      tipo_articulo TEXT NOT NULL,
      marca TEXT,
      numero_serie TEXT,
      valor_estimado REAL NOT NULL,
      estado TEXT DEFAULT 'Disponible',
      is_synced INTEGER DEFAULT 0,
      updated_at TEXT DEFAULT (datetime('now')),
      deleted_at TEXT,
      FOREIGN KEY (cliente_id) REFERENCES Clientes(id) ON DELETE CASCADE
  )`,

  `CREATE TABLE IF NOT EXISTS Prestamos (
      id TEXT PRIMARY KEY,
      cliente_id TEXT NOT NULL,
      fiador_id TEXT,
      monto_desembolsado REAL NOT NULL,
      plazo_semanas INTEGER NOT NULL,
      tasa_interes_aplicada REAL NOT NULL,
      cuota_semanal_base REAL NOT NULL,
      monto_total_pagar REAL NOT NULL,
      saldo_pendiente REAL NOT NULL,
      frecuencia_semana INTEGER NOT NULL DEFAULT 1,
      dias_de_cobro TEXT,
      periodicidad TEXT NOT NULL DEFAULT 'SEMANAL',
      estado TEXT DEFAULT 'Activo',
      fecha_desembolso TEXT NOT NULL,
      renovacion_previa_id TEXT,
      numero_recibo_fisico TEXT,
      cobrador_registro_id TEXT,
      cobrador_entrega_id TEXT,
      is_synced INTEGER DEFAULT 0,
      updated_at TEXT DEFAULT (datetime('now')),
      deleted_at TEXT,
      FOREIGN KEY (cliente_id) REFERENCES Clientes(id) ON DELETE CASCADE,
      FOREIGN KEY (fiador_id) REFERENCES Fiadores(id) ON DELETE SET NULL
  )`,

  `CREATE TABLE IF NOT EXISTS Prestamo_Garantias (
      prestamo_id TEXT NOT NULL,
      garantia_id TEXT NOT NULL,
      is_synced INTEGER DEFAULT 0,
      updated_at TEXT DEFAULT (datetime('now')),
      deleted_at TEXT,
      PRIMARY KEY (prestamo_id, garantia_id),
      FOREIGN KEY (prestamo_id) REFERENCES Prestamos(id) ON DELETE CASCADE,
      FOREIGN KEY (garantia_id) REFERENCES Garantias(id) ON DELETE CASCADE
  )`,

  `CREATE TABLE IF NOT EXISTS Cuotas_Calendario (
      id TEXT PRIMARY KEY,
      prestamo_id TEXT NOT NULL,
      fecha_programada TEXT NOT NULL,
      monto_programado REAL NOT NULL,
      monto_pagado REAL DEFAULT 0,
      estado TEXT NOT NULL DEFAULT 'Programada',
      cobrador_id TEXT,
      is_synced INTEGER DEFAULT 0,
      updated_at TEXT DEFAULT (datetime('now')),
      deleted_at TEXT,
      FOREIGN KEY (prestamo_id) REFERENCES Prestamos(id) ON DELETE CASCADE,
      FOREIGN KEY (cobrador_id) REFERENCES Usuarios(id) ON DELETE SET NULL
  )`,

  `CREATE TABLE IF NOT EXISTS Pagos (
      id TEXT PRIMARY KEY,
      prestamo_id TEXT NOT NULL,
      cobrador_id TEXT NOT NULL,
      monto_pagado REAL NOT NULL,
      fecha_pago TEXT NOT NULL,
      latitud REAL NOT NULL,
      longitud REAL NOT NULL,
      is_synced INTEGER DEFAULT 0,
      updated_at TEXT DEFAULT (datetime('now')),
      deleted_at TEXT,
      FOREIGN KEY (prestamo_id) REFERENCES Prestamos(id) ON DELETE CASCADE,
      FOREIGN KEY (cobrador_id) REFERENCES Usuarios(id) ON DELETE CASCADE
  )`,

  `CREATE TABLE IF NOT EXISTS Gestiones_No_Pago (
      id TEXT PRIMARY KEY,
      prestamo_id TEXT NOT NULL,
      cobrador_id TEXT NOT NULL,
      motivo TEXT NOT NULL,
      fecha_gestion TEXT NOT NULL,
      latitud REAL NOT NULL,
      longitud REAL NOT NULL,
      is_synced INTEGER DEFAULT 0,
      updated_at TEXT DEFAULT (datetime('now')),
      deleted_at TEXT,
      FOREIGN KEY (prestamo_id) REFERENCES Prestamos(id) ON DELETE CASCADE,
      FOREIGN KEY (cobrador_id) REFERENCES Usuarios(id) ON DELETE CASCADE
  )`,

  `CREATE TABLE IF NOT EXISTS Castigos_Perdida (
      id TEXT PRIMARY KEY,
      prestamo_id TEXT NOT NULL,
      cliente_id TEXT NOT NULL,
      admin_id TEXT,
      motivo TEXT NOT NULL,
      monto_perdida REAL NOT NULL,
      monto_desembolsado REAL NOT NULL,
      monto_pagado_acumulado REAL NOT NULL DEFAULT 0,
      saldo_anterior REAL NOT NULL,
      dias_vencido INTEGER DEFAULT 0,
      fecha_vencimiento TEXT,
      fecha_castigo TEXT NOT NULL,
      is_synced INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      deleted_at TEXT,
      FOREIGN KEY (prestamo_id) REFERENCES Prestamos(id) ON DELETE CASCADE,
      FOREIGN KEY (cliente_id) REFERENCES Clientes(id) ON DELETE CASCADE
  )`,

  `CREATE TABLE IF NOT EXISTS Historial_Prorrogas (
      id TEXT PRIMARY KEY,
      prestamo_id TEXT NOT NULL,
      semanas_extra INTEGER NOT NULL,
      saldo_anterior REAL NOT NULL,
      nueva_cuota_semanal REAL NOT NULL,
      comentario TEXT,
      fecha_prorroga TEXT NOT NULL,
      is_synced INTEGER DEFAULT 0,
      updated_at TEXT DEFAULT (datetime('now')),
      deleted_at TEXT,
      FOREIGN KEY (prestamo_id) REFERENCES Prestamos(id) ON DELETE CASCADE
  )`,

  `CREATE TABLE IF NOT EXISTS Renovaciones_Log (
      id TEXT PRIMARY KEY,
      prestamo_anterior_id TEXT NOT NULL,
      prestamo_nuevo_id TEXT NOT NULL,
      saldo_pendiente_anterior REAL NOT NULL,
      nuevo_desembolso REAL NOT NULL,
      base_nominal REAL NOT NULL,
      tasa_aplicada REAL NOT NULL,
      monto_total_a_pagar REAL NOT NULL,
      cuota_semanal REAL NOT NULL,
      fecha_renovacion TEXT NOT NULL,
      cobrador_opero_id TEXT,
      cobrador_entrega_id TEXT,
      plazo_semanas INTEGER,
      efectivo_entregar REAL,
      is_synced INTEGER DEFAULT 0,
      updated_at TEXT DEFAULT (datetime('now')),
      deleted_at TEXT,
      FOREIGN KEY (prestamo_anterior_id) REFERENCES Prestamos(id) ON DELETE CASCADE,
      FOREIGN KEY (prestamo_nuevo_id) REFERENCES Prestamos(id) ON DELETE CASCADE
  )`,

  `CREATE TABLE IF NOT EXISTS Parametros_Globales (
      id TEXT PRIMARY KEY,
      clave TEXT UNIQUE NOT NULL,
      valor TEXT NOT NULL,
      descripcion TEXT,
      is_synced INTEGER DEFAULT 0,
      updated_at TEXT DEFAULT (datetime('now')),
      deleted_at TEXT
  )`,

  `CREATE TABLE IF NOT EXISTS Rutas (
      id TEXT PRIMARY KEY,
      nombre TEXT NOT NULL,
      descripcion TEXT,
      cobrador_id TEXT,
      activa INTEGER DEFAULT 1,
      is_synced INTEGER DEFAULT 0,
      updated_at TEXT DEFAULT (datetime('now')),
      deleted_at TEXT,
      FOREIGN KEY (cobrador_id) REFERENCES Usuarios(id) ON DELETE SET NULL
  )`,

  `CREATE TABLE IF NOT EXISTS Ruta_Clientes (
      ruta_id TEXT NOT NULL,
      cliente_id TEXT NOT NULL,
      orden_visita INTEGER DEFAULT 0,
      dias_cobro TEXT,
      PRIMARY KEY (ruta_id, cliente_id),
      FOREIGN KEY (ruta_id) REFERENCES Rutas(id) ON DELETE CASCADE,
      FOREIGN KEY (cliente_id) REFERENCES Clientes(id) ON DELETE CASCADE
  )`,

  `CREATE TABLE IF NOT EXISTS Cierre_Caja (
      id TEXT PRIMARY KEY,
      cobrador_id TEXT NOT NULL,
      fecha_cierre TEXT NOT NULL,
      monto_efectivo REAL NOT NULL DEFAULT 0,
      transacciones INTEGER NOT NULL DEFAULT 0,
      observaciones TEXT,
      latitud REAL,
      longitud REAL,
      is_synced INTEGER DEFAULT 0,
      updated_at TEXT DEFAULT (datetime('now')),
      deleted_at TEXT,
      FOREIGN KEY (cobrador_id) REFERENCES Usuarios(id) ON DELETE CASCADE
  )`,

  `CREATE TABLE IF NOT EXISTS Solicitudes_Correccion (
      id TEXT PRIMARY KEY,
      pago_id TEXT NOT NULL,
      cobrador_id TEXT NOT NULL,
      prestamo_id TEXT,
      cliente_nombre TEXT,
      monto_registrado REAL,
      motivo TEXT NOT NULL,
      is_synced INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (pago_id) REFERENCES Pagos(id) ON DELETE CASCADE,
      FOREIGN KEY (cobrador_id) REFERENCES Usuarios(id) ON DELETE CASCADE
  )`,

  `CREATE TABLE IF NOT EXISTS Sync_Metadata (
      clave TEXT PRIMARY KEY,
      valor TEXT NOT NULL
  )`,

  `CREATE TABLE IF NOT EXISTS Visitas_Adicionales_Dia (
      id TEXT PRIMARY KEY,
      cobrador_id TEXT NOT NULL,
      prestamo_id TEXT NOT NULL,
      cliente_id TEXT,
      fecha TEXT NOT NULL,
      is_synced INTEGER DEFAULT 0,
      updated_at TEXT DEFAULT (datetime('now')),
      deleted_at TEXT,
      UNIQUE (cobrador_id, prestamo_id, fecha)
  )`
];
