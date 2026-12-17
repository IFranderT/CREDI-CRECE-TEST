# 🚀 INICIO RÁPIDO - Microfinanzas Offline-First v1.0.0

**Últimas actualizaciones**: 26 de mayo de 2026  
**Proyect Path**: `c:\Users\INFORMATICA\Documents\FI-PRO\app-financiera\`

---

## ⚡ En 5 minutos

### 1. Ver qué se hizo
```bash
# Leer este archivo primero
cat README_COMPLETO.md

# Ver estadísticas completas
cat ESTADISTICAS_PROYECTO.md
```

### 2. Entender la arquitectura
```bash
# Visión ejecutiva
cat RESUMEN_EJECUTIVO.md

# Caso real de negocio
cat CASO_ESTUDIO_RENOVACION.md
```

### 3. Verificar archivos
```bash
# Base de datos (14 tablas)
ls -la src/database/

# Servicios y utilidades
ls -la src/services/
ls -la src/utils/
ls -la src/constants/
```

### 4. Próximo paso
```bash
# Leer guía de implementación completa
cat MANUAL_IMPLEMENTACION.md

# Buscar función específica
cat INDICE_DOCUMENTACION.md
```

---

## 📋 Archivos Principales

| Ruta | Propósito | Lectores |
|------|----------|---------|
| **README_COMPLETO.md** | Quick start principal | 👤 PM, Dev |
| **RESUMEN_EJECUTIVO.md** | Visión general | 👤 PM, Stakeholders |
| **MANUAL_IMPLEMENTACION.md** | Paso a paso (16 pasos) | 👤 Dev Senior |
| **CASO_ESTUDIO_RENOVACION.md** | Ejemplo real: Norma Rostrán | 👤 Dev, QA, Negocio |
| **INDICE_DOCUMENTACION.md** | Índice de contenidos | 👤 Todos |
| **ESTADISTICAS_PROYECTO.md** | Métricas y cobertura | 👤 PM, Arquitecto |
| **docs/arquitectura-microfinanzas.md** | Diseño técnico | 👤 Dev Senior, Arquitecto |

---

## 🗂️ Estructura de Código

```
src/
├── database/
│   ├── schema.js              ← 14 tablas SQLite
│   ├── queries.js             ← CRUD básico
│   ├── queries_extended.js    ← Renovación, prórroga
│   ├── sync.js                ← Sincronización offline
│   └── ddl_tidb_cloud.sql     ← MySQL para nube
├── services/
│   ├── api.js                 ← Conectividad
│   ├── reporteria.js          ← 6 tipos de reportes
│   ├── impresora.js           ← Bluetooth ESC/POS (stub)
│   └── whatsapp.js            ← Compartición (stub)
├── utils/
│   ├── finanzas.js            ← 6 funciones de cálculo
│   └── geolocalizacion.js     ← GPS y distancias
├── constants/
│   ├── roles.js               ← ADMIN + COBRADOR
│   └── estadosPrestamo.js     ← Estados y transiciones
└── types/
    └── models.js              ← 12 tipos JSDoc
```

---

## 💡 Casos de Uso Rápidos

### Crear un Préstamo de C$10,000 a 12 semanas
```javascript
import { calcularCuotaYDistribucion } from './src/utils/finanzas.js';

const prestamo = calcularCuotaYDistribucion(
  10000,                                   // monto
  12,                                      // semanas
  ['LUNES', 'MARTES', 'MIÉRCOLES', 'JUEVES', 'VIERNES']  // días
);

// Resultado:
// Tasa: 30% (12 semanas = 3 meses)
// Monto total: C$13,000
// Cuota semanal: C$1,083.33
// Cuota diaria: C$216.67
```

### Registrar un Pago Offline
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

// Guardado en SQLite localmente, listo para sincronizar
```

### Procesar una Renovación
```javascript
import { procesarRenovacion } from './src/utils/finanzas.js';
import { registrarRenovacionConRefinanciamiento } from './src/database/queries_extended.js';

const renovacion = procesarRenovacion(
  4333.36,    // Saldo anterior (después de 8 semanas pagadas)
  5000,       // Nuevo desembolso solicitado
  16          // Nuevo plazo en semanas
);

// Resultado:
// Base nominal: C$9,333.36
// Nueva tasa: 40% (16 semanas)
// Monto total: C$13,066.70
// Nueva cuota: C$816.67
// Efectivo entregado: C$5,000 (solo)
```

---

## 🔧 Stack Tecnológico

```
Frontend:        Expo 53.0.0 + React Native 0.79.6
Base Datos:      SQLite local (expo-sqlite 15.2.14)
Base Datos:      MySQL 8.0 (TiDB Cloud, próximo)
Estado:          Zustand 5.0.13
HTTP:            Axios 1.16.1
Extras:          expo-crypto, expo-location, expo-sharing
```

---

## 📊 Estadísticas del Proyecto

- 📄 7 archivos de documentación (~40 KB, 16,000 palabras)
- 💻 ~40 KB de código (~4,600 líneas)
- 🧮 45+ funciones exportadas
- 🗄️ 14 tablas de base de datos
- 👥 2 roles (ADMIN, COBRADOR) con matriz de permisos
- 📱 Offline-first con sincronización bidireccional

---

## ⏳ Fases de Desarrollo

| Fase | Estado | Entregables |
|------|--------|-------------|
| **1. Arquitectura** | ✅ COMPLETA | Diseño, BD, lógica, docs |
| **2. Backend** | ⏳ PRÓXIMA | Node.js + API + TiDB |
| **3. Frontend** | ⏳ PRÓXIMA | UI Expo Router completa |
| **4. Testing** | ⏳ PRÓXIMA | Suite de tests |
| **5. Deploy** | ⏳ PRÓXIMA | Play Store / App Store |

---

## 🎯 Checklist de Implementación

### Antes de comenzar backend
- [ ] Leer RESUMEN_EJECUTIVO.md
- [ ] Estudiar CASO_ESTUDIO_RENOVACION.md
- [ ] Comprender modelo de datos (schema.js)
- [ ] Revisar fórmulas (finanzas.js)
- [ ] Entender sincronización (sync.js)

### Backend (Próximo sprint)
- [ ] Crear Express server
- [ ] Implementar JWT auth
- [ ] POST /api/auth/login
- [ ] GET /api/sync/pull
- [ ] POST /api/sync/push
- [ ] Conectar a TiDB Cloud

### Frontend (Sprint siguiente)
- [ ] Pantalla de login
- [ ] Registro de pagos
- [ ] Crear nuevos préstamos
- [ ] Renovación y prórroga
- [ ] Reportes
- [ ] Impresión y WhatsApp

---

## 📞 Referencias Rápidas

### Fórmula Principal (10% por 4 semanas)
```
Tasa = 10% × (semanas / 4)

Ejemplos:
• 4 semanas  = 10%
• 8 semanas  = 20%
• 12 semanas = 30% ← Más común
• 16 semanas = 40%
• 20 semanas = 50%
```

### Tablas Críticas
```
Prestamos            ← Crédito activo o cerrado
Cuotas_Calendario    ← Fechas de pago programadas
Pagos                ← Transacciones + GPS
Renovaciones_Log     ← Historial de refinanciamientos
Historial_Prorrogas  ← Extensiones con interés congelado
```

### Funciones Críticas
```
calcularCuotaYDistribucion()         ← Crear préstamo
registrarPagoOffline()               ← Cobro en campo
sincronizarTransaccionesLocales()    ← Enviar a nube
procesarRenovacion()                 ← Refinanciamiento
reporteColocacion()                  ← Análisis
```

---

## 🚀 Comando de Inicio Rápido

```bash
# 1. Ir a proyecto
cd c:\Users\INFORMATICA\Documents\FI-PRO\app-financiera

# 2. Instalar dependencias (primera vez)
npm install

# 3. Iniciar en Android
npm run android

# 4. Iniciar en Web (debugging)
npm run web

# 5. Tests (cuando esté listo)
npm test
```

---

## 📱 URLs de Referencia

- **TiDB Cloud**: gateway01.us-east-1.prod.aws.tidbcloud.com
- **Base de datos**: db_microfina_nica
- **Archivo local**: microfinanzas_v4.db (SQLite)

---

## 🎓 Flujo de Aprendizaje Recomendado

1. **Día 1**: Leer README_COMPLETO.md + RESUMEN_EJECUTIVO.md
2. **Día 2**: Estudiar CASO_ESTUDIO_RENOVACION.md con calculadora
3. **Día 3**: Revisar src/database/schema.js (14 tablas)
4. **Día 4**: Leer src/utils/finanzas.js (6 funciones)
5. **Día 5**: MANUAL_IMPLEMENTACION.md (16 pasos)
6. **Semana 2**: Iniciar backend Node.js

---

## ⚠️ Notas Importantes

- ✅ **Offline-first**: Funciona completamente sin internet
- ✅ **UUID v4**: Evita colisiones en múltiples dispositivos
- ✅ **Soft deletes**: deleted_at preserva auditoría
- ✅ **is_synced**: Controla qué enviar a la nube
- 🔐 **Dev passwords**: admin124, cobro124 (reemplazar en prod)
- 📍 **GPS**: Se captura automáticamente en cada pago

---

## 🔗 Enlaces Rápidos

```
📄 README_COMPLETO.md
📄 RESUMEN_EJECUTIVO.md
📄 CASO_ESTUDIO_RENOVACION.md
📄 MANUAL_IMPLEMENTACION.md
📄 INDICE_DOCUMENTACION.md
📄 ESTADISTICAS_PROYECTO.md
📂 src/database/schema.js
📂 src/utils/finanzas.js
📂 docs/arquitectura-microfinanzas.md
```

---

**Última actualización**: 26 de mayo de 2026  
**Versión**: 1.0.0 (Fase 1 Completa)  
**Siguiente Fase**: Backend Node.js

---

¿Listo para comenzar? → Lee **RESUMEN_EJECUTIVO.md** primero 🚀
