import { generarId } from '../utils/id';
import { getDb } from './db';
import { calcularCuotaYDistribucion } from '../utils/finanzas';

const DIAS_LV = ['LUNES', 'MARTES', 'MIERCOLES', 'JUEVES', 'VIERNES'];

export const seedDatosDemo = async (cobradorId) => {
  const db = await getDb();
  const existente = await db.getFirstAsync('SELECT COUNT(*) as n FROM Clientes');
  if (existente?.n > 0) return { seeded: false };

  const inicio = new Date();
  inicio.setDate(inicio.getDate() - 28);
  const fechaInicio = inicio.toISOString().split('T')[0];

  const clientes = [
    { id: 'CLI-001', cedula: '161-120590-0001F', nombre: 'Norma Rostrán', tel: '8788-1234', dir: 'Barrio San Juan, Estelí' },
    { id: 'CLI-002', cedula: '001-050690-1004B', nombre: 'Juan Pérez', tel: '8654-5678', dir: 'Mercado Oriental, Managua' },
    { id: 'CLI-003', cedula: '401-220788-0002M', nombre: 'María González', tel: '8899-4321', dir: 'Centro, León' },
  ];

  for (const c of clientes) {
    await db.runAsync(
      `INSERT INTO Clientes (id, cedula, nombre_completo, telefono, direccion, clasificacion_credito, is_synced)
       VALUES (?, ?, ?, ?, ?, 'C', 0)`,
      [c.id, c.cedula, c.nombre, c.tel, c.dir]
    );
  }

  await db.runAsync(
    `INSERT INTO Garantias (id, cliente_id, tipo_articulo, marca, valor_estimado, estado, is_synced)
     VALUES (?, ?, ?, ?, ?, 'Disponible', 0)`,
    ['GAR-001', 'CLI-001', 'Televisor', 'Samsung 42"', 3500]
  );
  await db.runAsync(
    `INSERT INTO Garantias (id, cliente_id, tipo_articulo, marca, valor_estimado, estado, is_synced)
     VALUES (?, ?, ?, ?, ?, 'Disponible', 0)`,
    ['GAR-002', 'CLI-001', 'Licuadora', 'Oster', 800]
  );

  const prestamos = [
    { id: 'PREST-001', clienteId: 'CLI-001', monto: 10000, plazo: 12, dias: DIAS_LV },
    { id: 'PREST-002', clienteId: 'CLI-002', monto: 5000, plazo: 8, dias: ['MARTES', 'VIERNES'] },
    { id: 'PREST-003', clienteId: 'CLI-003', monto: 8000, plazo: 16, dias: ['LUNES', 'MIERCOLES', 'VIERNES'] },
  ];

  for (const p of prestamos) {
    const calc = calcularCuotaYDistribucion(p.monto, p.plazo, p.dias);
    await db.runAsync(
      `INSERT INTO Prestamos (
        id, cliente_id, monto_desembolsado, plazo_semanas, tasa_interes_aplicada,
        cuota_semanal_base, monto_total_pagar, saldo_pendiente, frecuencia_semana,
        dias_de_cobro, periodicidad, estado, fecha_desembolso, is_synced
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'SEMANAL', 'Activo', ?, 0)`,
      [
        p.id, p.clienteId, p.monto, p.plazo, calc.tasaInteresAplicada,
        calc.cuotaSemanalBase, calc.montoTotalPagar, calc.montoTotalPagar,
        p.dias.length, JSON.stringify(p.dias), fechaInicio,
      ]
    );
  }

  await db.runAsync(
    `INSERT INTO Prestamo_Garantias (prestamo_id, garantia_id, is_synced) VALUES (?, ?, 0)`,
    ['PREST-001', 'GAR-001']
  );
  await db.runAsync(
    `INSERT INTO Prestamo_Garantias (prestamo_id, garantia_id, is_synced) VALUES (?, ?, 0)`,
    ['PREST-001', 'GAR-002']
  );

  const rutaId = 'RUTA-001';
  await db.runAsync(
    `INSERT INTO Rutas (id, nombre, descripcion, cobrador_id, activa, is_synced) VALUES (?, ?, ?, ?, 1, 0)`,
    [rutaId, 'Ruta Estelí-Managua', 'Zona norte y capital', cobradorId || 'USR-COB-001']
  );

  let orden = 1;
  for (const c of clientes) {
    await db.runAsync(
      `INSERT INTO Ruta_Clientes (ruta_id, cliente_id, orden_visita) VALUES (?, ?, ?)`,
      [rutaId, c.id, orden++]
    );
  }

  await db.runAsync(
    `INSERT INTO Parametros_Globales (id, clave, valor, descripcion, is_synced)
     VALUES (?, 'TASA_INTERES_POR_MES', '0.10', '10% por cada 4 semanas', 0)`,
    [generarId()]
  );

  return { seeded: true };
};
