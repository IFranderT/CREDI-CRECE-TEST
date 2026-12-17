# Caso de Estudio: Renovación con Refinanciamiento - Nicaragua

## Escenario

**Cliente**: Norma Rostrán, cédula 161-120590-0001F, Estelí.

### Préstamo Inicial

- **Monto desembolsado**: C$10,000
- **Plazo**: 12 semanas (3 meses)
- **Tasa de interés**: 10% × 3 = 30% (lineal)
- **Interés total**: C$10,000 × 0.30 = C$3,000
- **Monto total a pagar**: C$13,000
- **Cuota semanal base**: C$13,000 ÷ 12 = C$1,083.33
- **Frecuencia**: Diaria (lunes a viernes)
- **Cuota diaria**: C$1,083.33 ÷ 5 = C$216.67

**Distribución semanal**:
```
Semana 1: Lun 216.67 + Mar 216.67 + Mié 216.67 + Jue 216.67 + Vie 216.67 = C$1,083.33
Semana 2: Ídem...
... hasta Semana 12
```

---

## Después de 8 semanas de pagos

**Pagado acumulado**: C$1,083.33 × 8 = C$8,666.64
**Saldo pendiente**: C$13,000 - C$8,666.64 = **C$4,333.36**

En esta situación, el cliente solicita una renovación porque desea capital adicional pero aún debe.

---

## Renovación Solicitada

- **Saldo pendiente anterior**: C$4,333.36 (refinanciado)
- **Nuevo desembolso solicitado**: C$5,000 (efectivo a recibir)
- **Nuevo plazo**: 16 semanas (4 meses)
- **Nueva tasa de interés**: 10% × 4 = 40%

### Cálculo de la Nueva Base Nominal

```
Nueva Base Nominal = Saldo Pendiente Anterior + Nuevo Desembolso
Nueva Base Nominal = C$4,333.36 + C$5,000 = C$9,333.36
```

### Cálculo del Nuevo Monto Total a Pagar

```
Interés sobre Nueva Base = C$9,333.36 × 0.40 = C$3,733.34
Monto Total a Pagar = C$9,333.36 + C$3,733.34 = C$13,066.70
```

### Nueva Cuota Semanal

```
Nueva Cuota Semanal = C$13,066.70 ÷ 16 = C$816.67 (redondeado)
```

### Nueva Distribución Diaria (si mantiene frecuencia)

```
Nueva Cuota Diaria = C$816.67 ÷ 5 = C$163.33
```

---

## Operaciones en SQLite / TiDB

### 1. Cerrar Préstamo Anterior

```sql
UPDATE Prestamos 
SET estado = 'Cerrado por Renovación',
    saldo_pendiente = 0,
    updated_at = NOW()
WHERE id = 'PRESTAMO-001-INICIAL';
```

### 2. Crear Nuevo Préstamo

```sql
INSERT INTO Prestamos (
  id, cliente_id, monto_desembolsado, plazo_semanas,
  tasa_interes_aplicada, cuota_semanal_base, monto_total_pagar,
  saldo_pendiente, renovacion_previa_id, estado, fecha_desembolso
) VALUES (
  'PRESTAMO-001-RENOVACION',
  'CLIENTE-001',
  5000,
  16,
  0.4000,
  816.67,
  13066.70,
  13066.70,
  'PRESTAMO-001-INICIAL',
  'Activo',
  DATE('now')
);
```

### 3. Registrar en Renovaciones_Log

```sql
INSERT INTO Renovaciones_Log (
  id,
  prestamo_anterior_id,
  prestamo_nuevo_id,
  saldo_pendiente_anterior,
  nuevo_desembolso,
  base_nominal,
  tasa_aplicada,
  monto_total_a_pagar,
  cuota_semanal,
  fecha_renovacion
) VALUES (
  'RENOV-001',
  'PRESTAMO-001-INICIAL',
  'PRESTAMO-001-RENOVACION',
  4333.36,
  5000,
  9333.36,
  0.4000,
  13066.70,
  816.67,
  NOW()
);
```

---

## Código JavaScript para el Cálculo (en finanzas.js)

```javascript
import { calcularTasaInteresVariableLineal, procesarRenovacion } from './finanzas.js';

// Simulación del caso
const saldoPendiente = 4333.36;
const nuevoDesembolso = 5000;
const nuevoPlazoSemanas = 16;

const resultado = procesarRenovacion(
    saldoPendiente,
    nuevoDesembolso,
    nuevoPlazoSemanas
);

console.log(resultado);
// Salida esperada:
// {
//   saldoPendienteAnterior: 4333.36,
//   nuevoMontoSolicitado: 5000,
//   nuevoPlazoSemanas: 16,
//   nuevaBaseNominal: 9333.36,
//   tasaAplicada: 0.4,
//   interesTotal: 3733.34,
//   nuevoMontoTotalAPagar: 13066.70,
//   nuevaCuotaSemanal: 816.67,
//   efectivoAEntregarAlCliente: 5000,
//   mensaje: '...'
// }
```

---

## Puntos Clave para la Implementación

### 1. **Efectivo Entregado al Cliente**
El cliente recibe **C$5,000** en efectivo (solo el nuevo desembolso). El saldo anterior refinanciado **NO** se entrega nuevamente.

### 2. **Interés Congelado en Anterior**
El interés del préstamo anterior quedó congelado al momento de la renovación:
- Pagó C$8,666.64
- Faltaba C$4,333.36 de SALDO (capital + interés restante del préstamo original)

### 3. **Nueva Tasa Aplicada**
Solo al nuevo desembolso y saldo anterior se aplica la tasa del 40% (4 meses).

### 4. **Auditoría Completa**
Todas las transacciones deben registrarse:
- Cierre del préstamo anterior
- Creación del nuevo préstamo
- Registro en Renovaciones_Log
- Movimiento en Cuotas_Calendario

### 5. **Sincronización**
- Todas las operaciones se registran localmente (is_synced = 0) en SQLite.
- Al sincronizar con TiDB Cloud, se envían todos los cambios.
- El servidor debe validar la lógica financiera antes de aceptar la renovación.

---

## Estados Posibles de un Préstamo

- `Activo`: En proceso de cobro
- `Pagado`: Completamente cancelado
- `Cerrado por Renovación`: Refinanciado con uno nuevo
- `Cerrado por Incumplimiento`: Vencido o en litigio
- `En Prórroga`: Extendido sin nueva tasa (interés congelado)

---

## Integraciones Clave en la UI

### Pantalla: Aprobaciones (Admin)

1. Ver préstamo anterior con saldo pendiente
2. Ingresar monto nuevo solicitado
3. Seleccionar plazo (múltiplo de 4 semanas)
4. Sistema calcula automáticamente base nominal, tasa, cuota
5. Botón "Aprobar y Crear Préstamo Nuevo"
6. Se registra la renovación

### Pantalla: Ruta Diaria (Cobrador)

1. Ver agenda con nueva cuota semanal / diaria
2. Registrar pago como de costumbre
3. Sistema resta del saldo pendiente del nuevo préstamo

---

## Validaciones a Implementar

```javascript
// 1. No permitir renovación si está en litigio
if (prestamoAnterior.estado !== 'Activo') throw new Error('Préstamo no elegible');

// 2. No permitir múltiples renovaciones simultáneas
if (prestamoAnterior.renovacion_previa_id) throw new Error('Ya renovado');

// 3. Validar que el plazo sea múltiplo de 4
if (nuevoPlazo % 4 !== 0) throw new Error('Plazo debe ser múltiplo de 4 semanas');

// 4. Validar que nuevo desembolso > 0
if (nuevoDesembolso <= 0) throw new Error('Desembolso debe ser positivo');
```

---

## Reportería para Contador (WhatsApp)

Ejemplo de resumen diario que se puede enviar automáticamente:

```
📊 RESUMEN DIARIO
📅 26-05-2026
Pagos Recibidos: 12 transacciones = C$13,457.89
Gestiones No-Pago: 2
Renovaciones Aprobadas: 1
Cartera Activa: C$487,654.23
```
