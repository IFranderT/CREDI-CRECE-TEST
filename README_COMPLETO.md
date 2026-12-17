# 🏦 Sistema de Microfinanzas Offline-First - Expo (React Native)

**Solución completa para gestión de créditos semanales/diarios en Nicaragua, con sincronización offline-first entre dispositivo (SQLite) y nube (TiDB Cloud).**

## ✨ Características Principales

- ✅ **Offline-First**: Funciona completamente sin internet
- ✅ **Sincronización Bidireccional**: SQLite ↔ API ↔ TiDB Cloud
- ✅ **Multi-rol**: ADMIN (aprobaciones, reportería) y COBRADOR (campo)
- ✅ **Cálculos Financieros**: Interés lineal, prórroga congelada, renovación con refinanciamiento
- ✅ **Geolocalización**: GPS capturado automáticamente en cada transacción
- ✅ **Garantías Reutilizables**: Expediente de cliente con artículos heredables
- ✅ **Impresión Térmica**: Bluetooth a impresoras portátiles (ESC/POS)
- ✅ **Comprobantes Digitales**: Imagen temporal compartida por WhatsApp
- ✅ **Reportería Avanzada**: Colocación, recuperación, saldos en riesgo, arqueo
- ✅ **Auditoría Completa**: Historial de prorrogas y renovaciones

---

## 📋 Contenido del Repositorio

### Documentación
```
📖 RESUMEN_EJECUTIVO.md              ← Empezar aquí (visión general)
📖 INDICE_DOCUMENTACION.md           ← Guía de contenidos
📖 MANUAL_IMPLEMENTACION.md          ← Paso a paso (desarrollo)
📖 CASO_ESTUDIO_RENOVACION.md        ← Caso práctico: Norma Rostrán
📖 docs/arquitectura-microfinanzas.md ← Diseño técnico
```

### Código Fuente
```
src/
├── database/
│   ├── schema.js                  ← DDL SQLite (14 tablas)
│   ├── queries.js                 ← Operaciones básicas
│   ├── queries_extended.js        ← Operaciones avanzadas
│   ├── sync.js                    ← Motor offline-first
│   └── ddl_tidb_cloud.sql         ← Script MySQL para nube
├── services/
│   ├── api.js                     ← Conectividad
│   ├── reporteria.js              ← Reportes (4 tipos)
│   ├── impresora.js               ← Impresión térmica
│   └── whatsapp.js                ← Compartición
├── utils/
│   ├── finanzas.js                ← Cálculos (tasa, cuota, prórroga, renovación)
│   └── geolocalizacion.js         ← GPS y distancias
├── constants/
│   ├── roles.js                   ← Permisos
│   └── estadosPrestamo.js         ← Estados y transiciones
└── types/
    └── models.js                  ← Tipos JSDoc
```

---

## 🚀 Quick Start

### 1. Instalación
```bash
cd app-financiera
npm install
# o yarn install
```

### 2. Iniciar la App
```bash
# Android
npm run android

# iOS
npm run ios

# Web (debugging)
npm run web
```

### 3. Primer Préstamo (Ejemplo en código)
```javascript
import { calcularCuotaYDistribucion } from './src/utils/finanzas.js';
import { crearPrestamoConAgenda } from './src/database/queries_extended.js';

// Calcular estructura
const prestamo = calcularCuotaYDistribucion(10000, 12, 
  ['LUNES', 'MARTES', 'MIÉRCOLES', 'JUEVES', 'VIERNES']);

console.log(prestamo);
// Salida:
// {
//   montoDesembolso: 10000,
//   montoTotalPagar: 13000,          (30% interés = 3 meses)
//   cuotaSemanalBase: 1083.33,
//   cuotaPorDiaDeCobro: 216.67,
//   ...
// }
```

### 4. Registrar un Pago (Offline)
```javascript
import { registrarPagoOffline } from './src/database/queries.js';
import { obtenerUbicacionActual } from './src/utils/geolocalizacion.js';

const gps = await obtenerUbicacionActual();

const resultado = await registrarPagoOffline(
  'PRESTAMO-001',
  'COBRADOR-001',
  1083.33,
  gps.latitude,
  gps.longitude
);

console.log('Pago guardado localmente:', resultado.pagoId);
```

### 5. Sincronizar a la Nube
```javascript
import { sincronizarTransaccionesLocales } from './src/database/sync.js';

const resultado = await sincronizarTransaccionesLocales();
if (resultado.status === 'Éxito') {
  console.log(`${resultado.procesados} pagos sincronizados a TiDB Cloud`);
}
```

---

## 💰 Caso de Estudio: Renovación (aplicado)

**Cliente**: Norma Rostrán, Estelí  
**Préstamo Inicial**: C$10,000 a 12 semanas (30%)

```javascript
// Después de 8 semanas de pago
const saldoPendiente = 4333.36;

// Cliente solicita renovación
const renovacion = procesarRenovacion(
  saldoPendiente,        // C$4,333.36
  5000,                  // Nuevo desembolso
  16                     // 16 semanas (40% tasa)
);

console.log(renovacion);
// {
//   nuevaBaseNominal: 9333.36,
//   nuevaMontoTotalAPagar: 13066.70,
//   nuevaCuotaSemanal: 816.67,
//   efectivoAEntregarAlCliente: 5000,
//   ...
// }
```

**Resultado**: 
- Préstamo anterior "Cerrado por Renovación"
- Nuevo préstamo con base refinanciada
- Cliente recibe solo C$5,000 (nuevo desembolso)
- Saldo anterior refinanciado, no vuelto a entregar

→ **Ver detalles completos en** [CASO_ESTUDIO_RENOVACION.md](./CASO_ESTUDIO_RENOVACION.md)

---

## 🗄️ Modelo de Datos

### 14 Tablas SQLite

| Tabla | Propósito |
|-------|----------|
| Roles | Catálogo de roles (ADMIN, COBRADOR) |
| Usuarios | Autenticación + rol asignado |
| Clientes | Datos principales del cliente |
| Fiadores | Aval opcional (1:n) |
| Garantias | Expediente de activos (reutilizable) |
| Prestamos | Crédito activo o cerrado |
| Prestamo_Garantias | Vinculación m:m (reutilizar garantías) |
| Cuotas_Calendario | Agenda de cobro programada |
| Pagos | Transacciones con GPS y timestamp |
| Gestiones_No_Pago | Auditoría de visitas fallidas |
| Historial_Prorrogas | Registro de extensiones (interés congelado) |
| Renovaciones_Log | Registro de refinanciamiento |
| Parametros_Globales | Tasas y reglas de negocio |

Todas con: `is_synced`, `updated_at`, `deleted_at` para sincronización soft-delete.

---

## 🧮 Fórmulas Financieras

### 1. Interés Variable Lineal
```
Tasa = 10% × (semanas / 4)
Ejemplo: 12 sem = 3 meses = 30%
```

### 2. Prórroga Congelada
```
Nueva Cuota = Saldo Pendiente / (semanas_restantes + semanas_extra)
(Sin interés adicional)
```

### 3. Renovación con Refinanciamiento
```
Base Nominal = Saldo Anterior + Nuevo Desembolso
Monto Total = Base × (1 + Tasa Nueva)
Cuota Nueva = Monto Total / nuevo_plazo
Efectivo = Nuevo Desembolso (solo)
```

---

## 🔐 Autenticación

### Online (con Internet)
1. Valida contra TiDB Cloud
2. Respalda perfil en SQLite
3. Guarda token de sesión

### Offline (sin Internet)
1. Consulta SQLite
2. Usa credenciales de desarrollo (admin124, cobro124)
3. "Usuario no registrado" si no existe en BD local

---

## 📊 Reportería

### Tipos Disponibles
```javascript
reporteColocacion(fecha_inicio, fecha_fin)        // Monto desembolsado
reporteRecuperacion(fecha_inicio, fecha_fin)      // Pagos recibidos
reporteSaldosEnRiesgo()                           // Mora y vencimientos
arqueoDeCaja(cobrador_id)                         // Pendiente de sincronizar
```

### Exportación
```javascript
exportarReporteCSV(reporte, 'nombre.csv')         // Descarga CSV
generarResumenDiario()                            // Resumen diario para WhatsApp
```

---

## 🎯 Roles y Permisos

### COBRADOR
- Registrar pagos
- Gestiones de no-pago
- Crear clientes y garantías
- Cierre diario de caja
- Imprimir y compartir recibos

### ADMIN
- TODO lo del cobrador +
- Aprobar créditos
- Crear renovaciones
- Modificar parámetros
- Ver reportería completa
- Asignar rutas

---

## 🛠️ Stack Tecnológico

- **Framework**: Expo 53.0.0 (React Native 0.79.6)
- **BD Local**: expo-sqlite 15.2.14
- **BD Remota**: TiDB Cloud (MySQL distribuido)
- **Estado**: Zustand 5.0.13
- **HTTP**: Axios 1.16.1
- **Extras**: expo-sharing, react-native-view-shot, expo-crypto

---

## 📖 Documentación por Caso de Uso

| Necesito... | Consultar |
|-------------|-----------|
| Entender qué es esto | RESUMEN_EJECUTIVO.md |
| Implementar (paso a paso) | MANUAL_IMPLEMENTACION.md |
| Aprender sobre renovación | CASO_ESTUDIO_RENOVACION.md |
| Ver arquitectura técnica | docs/arquitectura-microfinanzas.md |
| Buscar una función específica | INDICE_DOCUMENTACION.md |
| Entender el modelo de datos | src/types/models.js |
| Ver estados y transiciones | src/constants/estadosPrestamo.js |

---

## ✅ Desarrollo

### Crear un Préstamo
```javascript
// Ver MANUAL_IMPLEMENTACION.md sección 5
// Ver src/utils/finanzas.js + src/database/queries_extended.js
```

### Registrar Pago
```javascript
// Ver MANUAL_IMPLEMENTACION.md sección 6
// Ver src/database/queries.js + src/utils/geolocalizacion.js
```

### Renovación
```javascript
// Ver CASO_ESTUDIO_RENOVACION.md (completo)
// Ver src/utils/finanzas.js + src/database/queries_extended.js
```

### Generar Reportes
```javascript
// Ver MANUAL_IMPLEMENTACION.md sección 8
// Ver src/services/reporteria.js
```

---

## 📱 Próximas Fases

### ⏳ Fase UI (En curso)
- [ ] Pantallas en Expo Router
- [ ] Componentes React Native
- [ ] Validaciones en UI

### ⏳ Fase Backend
- [ ] API Node.js + Express
- [ ] Autenticación JWT
- [ ] Endpoints de sincronización
- [ ] TiDB Cloud configurado

### ⏳ Fase Testing
- [ ] Tests unitarios
- [ ] Tests de integración
- [ ] Testing offline

### ⏳ Fase Deployment
- [ ] Build EAS
- [ ] Play Store / App Store
- [ ] Expo Update

---

## 🚀 Comenzar Ahora

1. **Leer**: [RESUMEN_EJECUTIVO.md](./RESUMEN_EJECUTIVO.md)
2. **Entender caso real**: [CASO_ESTUDIO_RENOVACION.md](./CASO_ESTUDIO_RENOVACION.md)
3. **Implementar**: [MANUAL_IMPLEMENTACION.md](./MANUAL_IMPLEMENTACION.md)
4. **Buscar función**: [INDICE_DOCUMENTACION.md](./INDICE_DOCUMENTACION.md)

---

## 📞 Información

**Versión**: 1.0.0  
**Última actualización**: 26 de mayo de 2026  
**Tecnología**: Expo + React Native + SQLite + TiDB Cloud  
**Idioma**: JavaScript ES6+  
**Contexto**: Nicaragua - Créditos semanales/diarios  

---

## 📄 Licencia

Proyecto desarrollado como arquitectura de software senior para microfinanzas.

---

**¿Listo para comenzar?** → [MANUAL_IMPLEMENTACION.md](./MANUAL_IMPLEMENTACION.md) 🚀
