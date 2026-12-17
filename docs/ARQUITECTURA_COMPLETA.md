# Arquitectura Completa — Microfinanzas Nicaragua (Expo + SQLite + TiDB Cloud)

Documento maestro de diseño para la app **Financiera Nica**: créditos semanales/diarios, roles Cobrador/Administrador, offline-first.

---

## 1. Estructura de carpetas (Expo Router multirrol)

```
FI-PRO/
├── backend/                          # API Node.js → TiDB Cloud
│   ├── src/
│   │   ├── config/db.js
│   │   ├── routes/ (auth, pagos, sync)
│   │   └── scripts/ (migrate, seed)
│   └── .env.example
│
└── app-financiera/                   # Expo React Native (JS)
    ├── app/
    │   ├── _layout.jsx               # init SQLite al arranque
    │   ├── (auth)/index.jsx          # Login híbrido online/offline
    │   ├── (cobrador)/
    │   │   ├── ruta-diaria.jsx       # Agenda + pagos + sync
    │   │   ├── cierre-caja.jsx
    │   │   └── cliente-[id].jsx
    │   └── (admin)/
    │       ├── dashboard.jsx
    │       ├── aprobaciones.jsx      # Créditos, prórrogas, renovaciones
    │       └── reportes.jsx          # CSV → WhatsApp contador
    ├── src/
    │   ├── components/  ReciboPago, BotonWhatsApp, ModalGarantias
    │   ├── constants/   roles, estadosPrestamo
    │   ├── database/    schema, queries, sync, ddl_tidb_cloud.sql
    │   ├── services/    api, impresora, whatsapp, reporteria
    │   ├── store/       useAuthStore, useSyncStore
    │   ├── types/       models, dto
    │   └── utils/       finanzas, geolocalizacion, fecha
    └── app.config.js                 # apiHost para TiDB bridge
```

**Flujo de navegación por rol**

```
Login → [ADMIN]  → dashboard → aprobaciones / reportes
      → [COBRADOR] → ruta-diaria → cliente / cierre-caja
```

---

## 2. Modelo entidad-relación (UUID v4, VARCHAR(36))

```mermaid
erDiagram
    Roles ||--o{ Usuarios : tiene
    Clientes ||--o{ Fiadores : opcional
    Clientes ||--o{ Garantias : expediente
    Clientes ||--o{ Prestamos : solicita
    Fiadores ||--o{ Prestamos : avala_opcional
    Prestamos ||--o{ Cuotas_Calendario : agenda
    Prestamos ||--o{ Pagos : recibe
    Prestamos ||--o{ Gestiones_No_Pago : visita
    Prestamos ||--o{ Historial_Prorrogas : extiende
    Prestamos ||--o{ Renovaciones_Log : refinancia
    Garantias }o--o{ Prestamos : Prestamo_Garantias
    Usuarios ||--o{ Rutas : asigna_admin
    Rutas }o--o{ Clientes : Ruta_Clientes
    Usuarios ||--o{ Cierre_Caja : cierra
```

### Campos de sincronización (todas las tablas transaccionales)

| Campo | SQLite | TiDB/MySQL | Propósito |
|-------|--------|------------|-----------|
| `id` | TEXT PK | VARCHAR(36) PK | UUID v4 generado en dispositivo |
| `is_synced` | INTEGER 0/1 | TINYINT | 0 = pendiente push |
| `updated_at` | TEXT ISO | DATETIME | Resolución de conflictos LWW |
| `deleted_at` | TEXT NULL | DATETIME NULL | Soft delete |

### Relaciones opcionales clave

- **Fiador**: `Prestamos.fiador_id` nullable.
- **Garantías**: pertenecen al **Cliente**; se reutilizan vía `Prestamo_Garantias` (M:N).
- **Renovación**: `Prestamos.renovacion_previa_id` apunta al crédito cerrado.

DDL completo: `app-financiera/src/database/ddl_tidb_cloud.sql`

---

## 3. Reglas de negocio financieras (implementadas en `finanzas.js`)

### 3.1 Periodo y tasa

```
meses_financieros = plazo_semanas / 4
tasa = 10% × meses_financieros   →  8 sem = 20%, 12 sem = 30%, 16 sem = 40%
monto_total = capital + (capital × tasa)
cuota_semanal_base = monto_total / plazo_semanas
```

### 3.2 Distribución por frecuencia

La cuota semanal se divide entre los días de cobro elegidos:

```
cuota_por_dia = cuota_semanal_base / dias_de_cobro.length
```

Ejemplo: C$1,083.33 semanal ÷ 5 días (L-V) = **C$216.67/día**.

La agenda (`generarAgendaDeCobro`) solo programa fechas en esos días.

### 3.3 Prórroga congelada

```
nueva_cuota_semanal = saldo_pendiente / (semanas_restantes + semanas_extra)
```

No se recalcula interés. Solo redistribución equitativa del saldo.

### 3.4 Renovación con refinanciamiento

```
nueva_base_nominal = saldo_pendiente_anterior + nuevo_desembolso
nueva_tasa = calcularTasa(plazo_nuevo)
monto_total_nuevo = base × (1 + tasa)
efectivo_cliente = solo nuevo_desembolso
estado_anterior = "Cerrado por Renovación", saldo = 0
```

### Caso de estudio verificado (C$10,000 → renovación)

| Concepto | Valor |
|----------|-------|
| Préstamo inicial | C$10,000 × 12 sem (30%) = **C$13,000 total** |
| Cuota semanal | **C$1,083.33** |
| Tras 8 semanas pagadas | C$8,666.64 pagado → **C$4,333.36 pendiente** |
| Nuevo desembolso | C$5,000 |
| Base nominal | C$9,333.36 |
| Nuevo plazo | 16 sem (40%) → total **C$13,066.70** |
| Nueva cuota semanal | **C$816.67** |
| Efectivo entregado | **C$5,000** (no el saldo refinanciado) |

---

## 4. Módulos operativos

### 4.1 Impresión térmica Bluetooth (ESC/POS)

Archivo: `src/services/impresora.js`

- Comandos ESC/POS: inicializar (`ESC @`), centrado, negrita, corte (`GS V`).
- Ancho 58mm ≈ 32 caracteres por línea.
- `formatearReciboImpresion()` genera string binario.
- `enviarImpresionBluetooth(mac, buffer)` → socket serial BT (requiere módulo nativo en producción: `react-native-bluetooth-escpos-printer`).

### 4.2 Comprobante WhatsApp (imagen temporal)

Archivo: `src/services/whatsapp.js` + `components/ReciboPago.jsx`

```
UI ReciboPago → react-native-view-shot (PNG)
             → expo-sharing (selector WhatsApp)
             → expo-file-system deleteAsync (limpieza inmediata)
```

### 4.3 Reportería contable → WhatsApp

Archivo: `src/services/reporteria.js`

| Reporte | Uso contable |
|---------|--------------|
| `reporteColocacion` | Desembolsos del período |
| `reporteRecuperacion` | Cobros diarios/mensuales |
| `reporteSaldosEnRiesgo` | Mora y cuotas vencidas |
| `arqueoDeCaja` | Efectivo pendiente de sync |

`exportarReporteCSV()` + `compartirReporteWhatsApp()` envían al contador.

### 4.4 Geolocalización obligatoria

Cada `Pagos` y `Gestiones_No_Pago` exige `latitud` + `longitud` + timestamp (`queries.js`, `geolocalizacion.js`).

---

## 5. Estrategia Offline-First

```
┌─────────────┐     PUSH (is_synced=0)      ┌──────────────┐     SQL      ┌─────────────┐
│   SQLite    │ ──────────────────────────► │  Backend API │ ───────────► │ TiDB Cloud  │
│  (dispositivo)│ ◄────────────────────────── │  Node.js     │ ◄─────────── │  (MySQL)    │
└─────────────┘     PULL (since=last_sync)   └──────────────┘              └─────────────┘
```

### Fases de sync (`sync.js`)

1. **Login online**: `sincronizarAlLogin()` descarga catálogo completo.
2. **Campo offline**: escrituras locales con `is_synced = 0`.
3. **Reconexión**: `sincronizarTransaccionesLocales()`:
   - PUSH pagos → `/api/pagos/sync-masivo`
   - PUSH gestiones → `/api/sync/push-gestiones`
   - PULL incremental → `/api/sync/pull?since=`
   - Actualiza `Sync_Metadata.last_sync_at`

### Resolución de conflictos

- **Last-Write-Wins** por `updated_at`.
- IDs UUID generados en dispositivo evitan colisiones.
- Pagos idempotentes: el servidor ignora `id` duplicado.

### Autenticación híbrida

1. Intenta `POST /api/auth/login` (TiDB vía backend).
2. Si red cae (`isOffline: true`) → valida usuario cacheado en SQLite.
3. Requiere al menos un login online previo por dispositivo.

---

## 6. Conexión a TiDB Cloud — pasos

### Backend

```powershell
cd backend
copy .env.example .env
# Completar TIDB_HOST, TIDB_PORT, TIDB_USER, TIDB_PASSWORD, TIDB_DATABASE
npm install
npm run migrate
npm run seed
npm start
```

### Expo

```powershell
cd app-financiera
# Editar app.config.js → extra.apiHost = su IP LAN
npx expo start
```

Credenciales seed: `admin@nica.com/admin123` | `cobrador@nica.com/cobro123`

---

## 7. Tablas DDL principales

Ver script completo en:

- **TiDB Cloud**: `app-financiera/src/database/ddl_tidb_cloud.sql`
- **SQLite local**: `app-financiera/src/database/schema.js`

Incluye: Roles, Usuarios, Clientes, Fiadores, Garantias, Prestamos, Prestamo_Garantias, Cuotas_Calendario, Pagos, Gestiones_No_Pago, Historial_Prorrogas, Renovaciones_Log, Parametros_Globales, Rutas, Ruta_Clientes, Cierre_Caja.

---

## 8. Próximos pasos recomendados

1. Configurar `.env` del backend con credenciales reales de TiDB Cloud.
2. Probar health: `GET http://<IP>:3000/api/health`.
3. Login desde Expo Go en la misma red Wi-Fi.
4. Registrar pago offline → botón sync en ruta diaria.
5. Integrar módulo BT nativo para impresión en producción (EAS Build).
