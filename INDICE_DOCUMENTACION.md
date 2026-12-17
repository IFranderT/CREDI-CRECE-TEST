# Índice de Documentación y Archivos

## 📖 Documentación Principal

| Documento | Ubicación | Propósito |
|-----------|-----------|----------|
| **Resumen Ejecutivo** | [RESUMEN_EJECUTIVO.md](./RESUMEN_EJECUTIVO.md) | Visión general, tecnologías, características |
| **Caso de Estudio** | [CASO_ESTUDIO_RENOVACION.md](./CASO_ESTUDIO_RENOVACION.md) | Ejemplo práctico: Norma Rostrán (renovación) |
| **Manual de Implementación** | [MANUAL_IMPLEMENTACION.md](./MANUAL_IMPLEMENTACION.md) | Guía paso a paso para desarrolladores |
| **Arquitectura Microfinanzas** | [docs/arquitectura-microfinanzas.md](./docs/arquitectura-microfinanzas.md) | Diseño técnico y estructura de carpetas |

## 🗄️ Archivos de Código

### Base de Datos
| Archivo | Ruta | Descripción |
|---------|------|------------|
| **Schema.js** | `src/database/schema.js` | DDL SQLite (14 tablas, 4 KB) |
| **Queries** | `src/database/queries.js` | Operaciones básicas offline |
| **Queries Extended** | `src/database/queries_extended.js` | Operaciones avanzadas (renovación, prórroga) |
| **Sync** | `src/database/sync.js` | Motor de sincronización offline-first |
| **DDL TiDB** | `src/database/ddl_tidb_cloud.sql` | Script SQL para crear base de datos en TiDB Cloud |

### Servicios
| Archivo | Ruta | Descripción |
|---------|------|------------|
| **Reportería** | `src/services/reporteria.js` | Generación de reportes (colocación, recuperación, riesgo, arqueo) |
| **API** | `src/services/api.js` | Conectividad con backend remoto |
| **Impresora** | `src/services/impresora.js` | Impresión térmica por Bluetooth (ESC/POS) |
| **WhatsApp** | `src/services/whatsapp.js` | Integración de compartición |

### Lógica de Negocio
| Archivo | Ruta | Descripción |
|---------|------|------------|
| **Finanzas** | `src/utils/finanzas.js` | Cálculos: tasa, cuota, distribución, prórroga, renovación |
| **Geolocalización** | `src/utils/geolocalizacion.js` | GPS, cálculo de distancias, geofencing |

### Configuración y Constantes
| Archivo | Ruta | Descripción |
|---------|------|------------|
| **Roles** | `src/constants/roles.js` | Definición de roles y permisos (ADMIN, COBRADOR) |
| **Estados Préstamo** | `src/constants/estadosPrestamo.js` | Estados válidos y transiciones |

### Tipos de Datos
| Archivo | Ruta | Descripción |
|---------|------|------------|
| **Models** | `src/types/models.js` | Definiciones JSDoc de todas las entidades |

---

## 🎯 Guía Rápida por Caso de Uso

### 1. **Crear un Préstamo**
```
Leer: 
  → MANUAL_IMPLEMENTACION.md (sección 5)
  → src/utils/finanzas.js (función calcularCuotaYDistribucion)
  → src/database/queries_extended.js (función crearPrestamoConAgenda)
```

### 2. **Registrar un Pago**
```
Leer:
  → MANUAL_IMPLEMENTACION.md (sección 6)
  → src/database/queries.js (función registrarPagoOffline)
  → src/utils/geolocalizacion.js (función obtenerUbicacionActual)
```

### 3. **Renovación con Refinanciamiento**
```
Leer:
  → CASO_ESTUDIO_RENOVACION.md (completo)
  → MANUAL_IMPLEMENTACION.md (sección 9)
  → src/utils/finanzas.js (función procesarRenovacion)
  → src/database/queries_extended.js (función registrarRenovacionConRefinanciamiento)
```

### 4. **Prórroga Congelada**
```
Leer:
  → src/utils/finanzas.js (función calcularProrrogaCongelada)
  → src/database/queries_extended.js (función aplicarProrrogaCongelada)
```

### 5. **Generar Reportes**
```
Leer:
  → MANUAL_IMPLEMENTACION.md (sección 8)
  → src/services/reporteria.js (todas las funciones)
```

### 6. **Sincronizar Offline-First**
```
Leer:
  → docs/arquitectura-microfinanzas.md (sección "Sincronización Offline-First")
  → RESUMEN_EJECUTIVO.md (sección 4)
  → src/database/sync.js
```

---

## 📋 Funciones Disponibles por Módulo

### finanzas.js
```javascript
✓ calcularTasaInteresVariableLineal(plazoSemanas)
✓ calcularCuotaYDistribucion(montoDesembolso, plazoSemanas, diasDeCobro)
✓ generarAgendaDeCobro(fechaInicioISO, plazoSemanas, diasDeCobro)
✓ calcularProrrogaCongelada(saldoPendiente, semanasRestantesOriginales, semanasExtra)
✓ procesarRenovacion(saldoPendienteAnterior, nuevoMontoSolicitado, nuevoPlazoSemanas)
✓ ejemploCasoRenovacion()
```

### queries.js
```javascript
✓ initDB()
✓ registrarPagoOffline(prestamoId, cobradorId, montoPagado, lat, lng)
✓ guardarUsuarioLocal(id, rolNombre, nombreCompleto, email)
✓ validarLoginOfflineLocal(email, password)
```

### queries_extended.js
```javascript
✓ crearPrestamoConAgenda(prestamoData, garantiasIds, agendaCuotas)
✓ aplicarProrrogaCongelada(prestamoId, semanasExtra, nuevaCuotaSemanal, comentario)
✓ registrarRenovacionConRefinanciamiento(prestamoAnteriorId, nuevoPrestamoData, resumenRenovacion)
✓ obtenerEstadoPrestamoDetallado(prestamoId)
✓ obtenerCarteraCobradorActiva(cobradorId)
```

### reporteria.js
```javascript
✓ reporteColocacion(fechaInicio, fechaFin)
✓ reporteRecuperacion(fechaInicio, fechaFin)
✓ reporteSaldosEnRiesgo()
✓ arqueoDeCaja(cobradorId)
✓ exportarReporteCSV(reporteData, nombreArchivo)
✓ generarResumenDiario()
```

### geolocalizacion.js
```javascript
✓ solicitarPermisosGPS()
✓ obtenerUbicacionActual(precision)
✓ calcularDistancia(lat1, lon1, lat2, lon2)
✓ estaEnRango(latActual, lonActual, latCliente, lonCliente, radioMetros)
✓ obtenerDireccionDesdeCoords(latitude, longitude)
✓ iniciarSegumiento(callback, intervaloMs)
```

---

## 🔑 Constantes Clave

### Roles
```javascript
ROLES.ADMIN           // 'ADMIN'
ROLES.COBRADOR        // 'COBRADOR'
ROL_IDS.ADMIN         // 'ROL-ADMIN-UUID'
ROL_IDS.COBRADOR      // 'ROL-COB-UUID'
PERMISOS_POR_ROL      // Matriz de permisos
```

### Estados de Préstamo
```javascript
ESTADOS_PRESTAMO.ACTIVO                    // 'Activo'
ESTADOS_PRESTAMO.PAGADO                    // 'Pagado'
ESTADOS_PRESTAMO.CERRADO_POR_RENOVACION    // 'Cerrado por Renovación'
ESTADOS_PRESTAMO.CERRADO_POR_INCUMPLIMIENTO
ESTADOS_PRESTAMO.EN_PRORROGA
ESTADOS_PRESTAMO.SUSPENDIDO
```

---

## 📊 Modelo de Datos (14 Tablas)

```
┌─────────────────────────────────────────────────────────┐
│  TABLAS SQLITE LOCAL (microfinanzas_v4.db)              │
├─────────────────────────────────────────────────────────┤
│ 1. Roles (catálogo)                                     │
│ 2. Usuarios (autenticación + rol)                       │
│ 3. Clientes (datos principales)                         │
│ 4. Fiadores (opcional, 1:n)                             │
│ 5. Garantias (expediente heredable)                     │
│ 6. Prestamos (núcleo financiero)                        │
│ 7. Prestamo_Garantias (m:m pivote)                      │
│ 8. Cuotas_Calendario (agenda del cobro)                 │
│ 9. Pagos (transacciones con GPS)                        │
│ 10. Gestiones_No_Pago (auditoría de visitas)            │
│ 11. Historial_Prorrogas (extensiones congeladas)        │
│ 12. Renovaciones_Log (refinanciamiento)                 │
│ 13. Parametros_Globales (tasas y reglas)                │
│ 14. (cada tabla con: is_synced, updated_at, deleted_at) │
└─────────────────────────────────────────────────────────┘
```

---

## 🧮 Fórmulas Financieras Implementadas

### 1. Interés Variable Lineal
```
Tasa = 10% × (plazo_semanas / 4)
Ejemplo: 12 semanas = 3 meses = 30%
```

### 2. Cuota Semanal Base
```
Monto Total = Desembolso × (1 + Tasa)
Cuota Semanal = Monto Total / plazo_semanas
```

### 3. Distribución Diaria
```
Cuota Diaria = Cuota Semanal / días_de_cobro
Ejemplo: Lunes a Viernes = 5 días
```

### 4. Prórroga (Interés Congelado)
```
Nueva Cuota = Saldo Pendiente / (semanas_restantes + semanas_extra)
```

### 5. Renovación (Refinanciamiento)
```
Nueva Base = Saldo Anterior + Nuevo Desembolso
Tasa Nueva = 10% × (nuevo_plazo / 4)
Monto Total = Nueva Base × (1 + Tasa Nueva)
Cuota Nueva = Monto Total / nuevo_plazo
Efectivo = Nuevo Desembolso (solo)
```

---

## ✅ Checklist de Implementación

### Fase 1: Base de Datos ✓
- [x] SQLite schema (14 tablas)
- [x] TiDB Cloud DDL
- [x] Migraciones offline-first

### Fase 2: Lógica de Negocio ✓
- [x] Cálculos financieros
- [x] Prórroga congelada
- [x] Renovación con refinanciamiento
- [x] Validaciones de estado

### Fase 3: Servicios ✓
- [x] Sincronización bidireccional
- [x] Reportería (4 tipos)
- [x] Geolocalización
- [x] Impresión térmica (estructura)
- [x] Compartición WhatsApp (estructura)

### Fase 4: Interfaz (UI/UX) ⏳
- [ ] Pantallas de Expo Router
- [ ] Componentes React Native
- [ ] Validaciones en UI

### Fase 5: Backend ⏳
- [ ] API Node.js
- [ ] Autenticación JWT
- [ ] Endpoints de sincronización
- [ ] TiDB Cloud configurado

### Fase 6: Deployment ⏳
- [ ] Build EAS
- [ ] Testing completo
- [ ] Play Store / App Store

---

## 🚀 Próximos Pasos

1. **Leer**:
   - RESUMEN_EJECUTIVO.md
   - MANUAL_IMPLEMENTACION.md
   - CASO_ESTUDIO_RENOVACION.md

2. **Implementar Backend**:
   - Node.js + Express
   - PostgreSQL o TiDB Cloud
   - Endpoints de CRUD + sincronización

3. **Desarrollar UI**:
   - Pantallas en Expo Router
   - Componentes React Native
   - Integración con servicios

4. **Testear**:
   - Tests unitarios
   - Tests de integración
   - Testing offline

5. **Publicar**:
   - Build de producción
   - Configurar Expo Update
   - Play Store / App Store

---

## 📞 Soporte

Para dudas sobre:
- **Arquitectura**: Consultar `docs/arquitectura-microfinanzas.md`
- **Cálculos**: Consultar `src/utils/finanzas.js` + CASO_ESTUDIO_RENOVACION.md
- **Implementación**: Consultar `MANUAL_IMPLEMENTACION.md`
- **Base de Datos**: Consultar `src/database/schema.js` + `src/database/ddl_tidb_cloud.sql`

---

**Versión**: 1.0.0  
**Fecha**: 26 de mayo de 2026  
**Equipo**: Arquitecto Senior + Experto Mobile (Expo/React Native)  
**Stack**: Expo 53.0.0 + SQLite + TiDB Cloud + JavaScript ES6+
