# Arquitectura Expo Mobile para Microfinanzas offline-first

## Estructura de carpetas recomendada

- app/
  - (auth)/
    - index.jsx
  - (cobrador)/
    - ruta-diaria.jsx
    - cierre-caja.jsx
    - cliente-[id].jsx
  - (admin)/
    - dashboard.jsx
    - aprobaciones.jsx
    - reportes.jsx
  - _layout.jsx

- src/
  - components/
    - BotonWhatsApp.jsx
    - ModalGarantias.jsx
    - ReciboPago.jsx
  - database/
    - schema.js
    - queries.js
    - sync.js
    - ddl_tidb_cloud.sql
  - services/
    - api.js
    - impresora.js
    - whatsapp.js
  - store/
    - useAuthStore.js
    - useSyncStore.js
  - utils/
    - finanzas.js
    - fecha.js
    - geolocalizacion.js
  - types/
    - models.js
    - dto.js
  - constants/
    - roles.js
    - estadosPrestamo.js

## Modelo de datos optimizado

- `Roles`: catálogo de roles con `ADMIN` y `COBRADOR`.
- `Usuarios`: inicio de sesión por email y rol, con `password_hash`, `activo`, `is_synced`, `updated_at`, `deleted_at`.
- `Clientes`: cliente principal con datos básicos y geolocalización.
- `Fiadores`: opcional, relación 1:n con `Clientes`.
- `Garantias`: expediente heredable por cliente, reutilizable en múltiples préstamos.
- `Prestamos`: préstamo activo o cerrado, con cuota semanal base, frecuencia de días y referencia a prórroga/renovación.
- `Prestamo_Garantias`: tabla pivote many-to-many para reutilizar garantías.
- `Cuotas_Calendario`: agenda del cobro móvil con fecha y estado.
- `Pagos`: pagos offline con GPS y marca de sincronización.
- `Gestiones_No_Pago`: auditoría de visitas fallidas.
- `Historial_Prorrogas`: registro de prórrogas congeladas.
- `Renovaciones_Log`: registro de renovación/refinanciamiento.
- `Parametros_Globales`: control de tasas y reglas de negocio remotas.

## Sincronización Offline-First

- Cada tabla tiene `is_synced` + `updated_at` + `deleted_at`.
- Todas las operaciones offline se realizan en SQLite.
- Se usa un motor de sincronización bidireccional: SQL local -> API -> TiDB, y desde TiDB -> SQLite al iniciar sesión.
- Identificadores UUID v4 garantizan ausencia de colisiones entre dispositivo y nube.
- Los pagos y gestiones se envían en lote cuando hay conectividad.
- El servidor debe exponer endpoints de 'pull' y 'push' con token de última sincronización.

## Impresión térmica y compartición

- Impresión: usar ESC/POS sobre Bluetooth en la impresora portátil.
- Comprobante digital: renderizar un componente `ReciboPago`, capturarlo con `react-native-view-shot`, guardarlo en `expo-file-system`, compartirlo con `expo-sharing` a WhatsApp y borrar el archivo temporal.

## Reglas de negocio prioritarias

1. 1 mes financiero = 4 semanas.
2. 10% por cada 4 semanas.
3. Prórroga congela interés y redistribuye el saldo.
4. Renovación suma saldo pendiente + nuevo desembolso y aplica nueva tasa.
5. Fiador opcional, garantías reutilizables y vinculables a préstamos.
