# Manual de Implementación - Microfinanzas Offline-First Expo

## 1. Instalación de Dependencias

```bash
cd app-financiera
npm install
# O con yarn
yarn install

# Las dependencias clave ya están en package.json:
# - expo-sqlite (base de datos local)
# - expo-sharing (compartir por WhatsApp)
# - expo-file-system (gestión de archivos)
# - react-native-view-shot (captura de pantalla)
# - zustand (estado global)
# - axios (HTTP para sincronización)
```

## 2. Estructura de Carpetas Recomendada

```
app-financiera/
├── app/                           # Rutas de Expo Router
│   ├── (auth)/                   # Grupo de autenticación
│   │   └── index.jsx
│   ├── (cobrador)/               # Grupo cobrador
│   │   ├── ruta-diaria.jsx
│   │   ├── cierre-caja.jsx
│   │   └── cliente-[id].jsx
│   ├── (admin)/                  # Grupo administrador
│   │   ├── dashboard.jsx
│   │   ├── aprobaciones.jsx
│   │   └── reportes.jsx
│   └── _layout.jsx
├── src/
│   ├── components/               # Componentes reutilizables
│   │   ├── BotonWhatsApp.jsx
│   │   ├── ModalGarantias.jsx
│   │   └── ReciboPago.jsx
│   ├── database/                 # Capa de datos
│   │   ├── schema.js             # DDL SQL
│   │   ├── queries.js            # Operaciones básicas
│   │   ├── queries_extended.js   # Operaciones avanzadas
│   │   ├── sync.js               # Motor de sincronización
│   │   └── ddl_tidb_cloud.sql    # Script de TiDB Cloud
│   ├── services/                 # Servicios empresariales
│   │   ├── api.js                # Conectividad con backend
│   │   ├── impresora.js          # ESC/POS para Bluetooth
│   │   ├── whatsapp.js           # Integración WhatsApp
│   │   └── reporteria.js         # Generación de reportes
│   ├── store/                    # Estado global (Zustand)
│   │   ├── useAuthStore.js
│   │   └── useSyncStore.js
│   ├── utils/                    # Utilidades
│   │   ├── finanzas.js           # Lógica de cálculos
│   │   ├── geolocalizacion.js    # GPS y mapas
│   │   └── fecha.js              # Manipulación de fechas
│   ├── constants/                # Constantes
│   │   ├── roles.js
│   │   └── estadosPrestamo.js
│   └── types/                    # Definiciones de tipos
│       └── models.js
├── docs/
│   └── arquitectura-microfinanzas.md
├── CASO_ESTUDIO_RENOVACION.md
└── package.json
```

## 3. Inicialización de la Base de Datos Local

En `app/_layout.jsx` o en el primer render de la aplicación:

```javascript
import { initDB } from '../src/database/queries';

export default function RootLayout() {
  useEffect(() => {
    // Inicializar SQLite al arrancar la app
    initDB();
  }, []);
  
  // ... resto del componente
}
```

## 4. Flujo de Autenticación

### Login Online (con Internet)

1. Usuario ingresa email y contraseña
2. Se valida contra TiDB Cloud vía API
3. Si es exitoso:
   - Se descarga perfil del usuario desde API
   - Se respaldan datos en SQLite local
   - Se guarda token de sesión
4. Redirigir a dashboard según rol

### Login Offline (sin Internet)

1. Usuario intenta login
2. Se detecta falta de red
3. Se consulta SQLite local para validar credenciales
4. Si existe y credenciales son correctas:
   - Usar credenciales de desarrollo (admin124, cobro124)
   - Cargar datos del caché local
5. Si no existe: "Usuario no registrado en este teléfono"

Ver implementación en `app/(auth)/index.jsx`.

## 5. Crear un Préstamo

### Opción A: Desde la UI (Admin)

1. Admin va a "Aprobaciones"
2. Ingresa datos del cliente (o selecciona existente)
3. Selecciona monto, plazo (múltiplo de 4)
4. Sistema calcula automáticamente:
   - Tasa de interés
   - Cuota semanal
   - Distribución de días de cobro
5. Selecciona garantías (opcional)
6. Botón "Aprobar y Crear"

### Opción B: Desde código

```javascript
import { calcularCuotaYDistribucion, generarAgendaDeCobro } from '../src/utils/finanzas';
import { crearPrestamoConAgenda } from '../src/database/queries_extended';

const prestamo = calcularCuotaYDistribucion(10000, 12, ['LUNES', 'MARTES', 'MIÉRCOLES', 'JUEVES', 'VIERNES']);

const agenda = generarAgendaDeCobro(
    new Date().toISOString(),
    prestamo.plazoSemanas,
    prestamo.diasDeCobro
);

const resultado = await crearPrestamoConAgenda({
    cliente_id: 'CLIENTE-001',
    monto_desembolsado: prestamo.montoDesembolso,
    plazo_semanas: prestamo.plazoSemanas,
    tasa_interes_aplicada: prestamo.tasaInteresAplicada,
    cuota_semanal_base: prestamo.cuotaSemanalBase,
    monto_total_pagar: prestamo.montoTotalPagar,
    saldo_pendiente: prestamo.montoTotalPagar,
    dias_de_cobro: prestamo.diasDeCobro,
    fecha_desembolso: new Date().toISOString().split('T')[0]
}, ['GARANTIA-001'], agenda.map(c => ({
    fecha: c.fecha_programada,
    monto: prestamo.cuotaSemanalBase
})));

console.log(resultado);
```

## 6. Registrar un Pago

### UI (Ruta Diaria - Cobrador)

1. Cobrador ve lista de clientes agendados
2. Selecciona cliente
3. Ingresa monto (o acepta sugerido)
4. Botón "Confirmar Pago Recibido"
5. Sistema captura GPS automáticamente
6. Se guarda en SQLite localmente
7. Se marca como `is_synced = 0` (pendiente de sincronización)

### Código

```javascript
import { registrarPagoOffline } from '../src/database/queries';

const res = await registrarPagoOffline(
    prestamoId,
    cobradorId,
    montoPagado,
    latitud,
    longitud
);

if (res.success) {
    console.log(`Pago ${res.pagoId} registrado localmente`);
}
```

## 7. Sincronizar con la Nube

### Automático

El sistema sincroniza automáticamente cuando detecta conectividad disponible.

### Manual

Botón en la UI de "Sincronizar" que ejecuta:

```javascript
import { sincronizarTransaccionesLocales } from '../src/database/sync';

const resultado = await sincronizarTransaccionesLocales();
if (resultado.status === 'Éxito') {
    console.log(`${resultado.procesados} transacciones sincronizadas`);
}
```

## 8. Generar Reportes

### Reporte de Colocación

```javascript
import { reporteColocacion } from '../src/services/reporteria';

const reporte = await reporteColocacion(
    '2026-05-01',
    '2026-05-31'
);
console.log(reporte);
// { tipo: 'COLOCACIÓN', datos: { prestamos_totales, monto_colocado, ... } }
```

### Reporte de Recuperación

```javascript
import { reporteRecuperacion } from '../src/services/reporteria';

const reporte = await reporteRecuperacion(
    '2026-05-01',
    '2026-05-31'
);
// Incluye: resumen general + detalles por cobrador
```

### Reporte de Saldos en Riesgo

```javascript
import { reporteSaldosEnRiesgo } from '../src/services/reporteria';

const reporte = await reporteSaldosEnRiesgo();
// Clasifica por: riesgo alto (>2 cuotas vencidas), riesgo medio (1-2), sin riesgo
```

### Exportar a CSV

```javascript
import { exportarReporteCSV } from '../src/services/reporteria';

const archivo = await exportarReporteCSV(reporte, 'reporte_colocacion.csv');
if (archivo.success) {
    console.log(`Archivo guardado en: ${archivo.fileUri}`);
}
```

### Enviar Resumen por WhatsApp

```javascript
import { generarResumenDiario } from '../src/services/reporteria';
import * as Sharing from 'expo-sharing';

const resumen = await generarResumenDiario();
await Sharing.shareAsync(resumen.mensaje); // Abre WhatsApp o correo
```

## 9. Renovación con Refinanciamiento

Ver [CASO_ESTUDIO_RENOVACION.md](./CASO_ESTUDIO_RENOVACION.md) para el flujo completo.

### Código resumido

```javascript
import { procesarRenovacion } from '../src/utils/finanzas';
import { registrarRenovacionConRefinanciamiento } from '../src/database/queries_extended';

// Calcular nueva estructura
const renovacion = procesarRenovacion(
    saldoPendiente,
    nuevoDesembolsoSolicitado,
    nuevasSemanasPlazo
);

// Registrar en BD
const resultado = await registrarRenovacionConRefinanciamiento(
    prestamoAnteriorId,
    {
        cliente_id: clienteId,
        monto_desembolsado: nuevoDesembolsoSolicitado,
        plazo_semanas: nuevasSemanasPlazo,
        tasa_interes_aplicada: renovacion.tasaAplicada,
        fecha_desembolso: new Date().toISOString().split('T')[0]
    },
    renovacion
);

console.log(`Préstamo nuevo: ${resultado.nuevoPrestamoId}`);
```

## 10. Prórroga Congelada

```javascript
import { calcularProrrogaCongelada } from '../src/utils/finanzas';
import { aplicarProrrogaCongelada } from '../src/database/queries_extended';

// Calcular
const prorroga = calcularProrrogaCongelada(
    saldoPendiente,
    semanasRestantesOriginales,
    semanasExtra
);

// Aplicar
const resultado = await aplicarProrrogaCongelada(
    prestamoId,
    semanasExtra,
    prorroga.nuevaCuotaSemanal,
    'Cliente requiere tiempo adicional'
);

if (resultado.success) {
    console.log(`Prórroga registrada: ${resultado.prorrogaId}`);
}
```

## 11. Impresión Térmica

En `src/services/impresora.js`:

```javascript
// Conexión Bluetooth a impresora térmica
const conectarImpresora = async () => {
    // Usar RN-serialport o similar
};

// Enviar comandos ESC/POS
const imprimirRecibo = async (reciboData) => {
    const comandos = generarComandosESCPOS(reciboData);
    await enviarAImpresora(comandos);
};
```

## 12. Compartición por WhatsApp

Usar el componente `BotonWhatsApp`:

```javascript
import BotonWhatsApp from '../src/components/BotonWhatsApp';

<BotonWhatsApp reciboData={pagoInfo} />
```

## 13. Validaciones de Negocio

Revisar `src/constants/estadosPrestamo.js` para transiciones válidas y reglas.

## 14. Desarrollo y Pruebas

### Ejecutar la app en Android

```bash
npm run android
# o
expo start --android
```

### Ejecutar en iOS

```bash
npm run ios
# o
expo start --ios
```

### Ejecutar en web (útil para debug)

```bash
npm run web
```

## 15. Deployment a Producción

1. Configurar variables de entorno:
   - `EXPO_PUBLIC_API_URL`: URL del backend (producción: `https://api-credi-crece.vercel.app/api`)
   - `TIDB_URL`: Conexión a TiDB Cloud
   - `ENV`: 'production'

2. Build de app:
   ```bash
   eas build --platform android
   eas build --platform ios
   ```

3. Publicación en tiendas
4. Configurar Expo Update para OTA updates

## 16. Carga masiva inicial (admin, ~200 créditos en curso)

Use este flujo **una sola vez** al poner en marcha la app con cartera ya desembolsada.

### Limpiar solo cartera (conservar usuarios/cobradores)

Solicite la limpieza de cartera en TiDB cuando sea necesario (no hay comando automático en el proyecto).

```bash
cd backend
npm run plantilla-carga   # regenera Excel/CSV en app-financiera/assets/
```

Plantilla en assets (opcional):
- `app-financiera/assets/plantilla_carga_masiva.xlsx`
- `app-financiera/assets/plantilla_carga_masiva.csv`

**Cédula:** 14 caracteres sin guiones — 13 dígitos + 1 letra mayúscula (ej. `0011208760015A`).

### Requisitos previos

1. Backend en marcha (`cd backend && npm start`) y TiDB accesible.
2. Cobradores creados en **Admin → Usuarios** (anote el **email** de cada uno).
3. Tasas configuradas en **Admin → Tasas** (ej. 10%/mes).

### Pasos

1. **Admin → Carga masiva → Descargar plantilla** — hoja `Cartera` vacía con encabezados; `Cobradores` lista emails válidos.
2. En PC (Excel/LibreOffice), una **fila por crédito activo** (~200 filas):
   - `cedula` (14 caracteres, sin guiones), nombre, teléfono, dirección.
   - `cobrador_email`: email del cobrador asignado.
   - `monto_desembolsado`, `plazo_semanas`, `tasa_mensual` (ej. `10` o `10%`).
   - `dias_cobro`: `LUNES,MIERCOLES,VIERNES` (o `L,M,V`).
   - `fecha_desembolso`: `YYYY-MM-DD` (puede ser fecha pasada).
   - `saldo_pendiente`: saldo actual del cliente (obligatorio para cartera en curso).
   - `semanas_pagadas`: semanas ya cobradas (marca cuotas anteriores como Pagada).
   - Opcional: `latitud`, `longitud`, `orden_visita`.
3. En el celular: **Subir plantilla** (`.xlsx` editado) o pegar CSV opcional.
4. Pulsar **Validar** — revise filas con error (cédula inválida, duplicada con crédito activo, cobrador inexistente).
5. Pulsar **Importar** — crea clientes, préstamos activos, calendario de cuotas y los agrega a la ruta del cobrador.
6. **Admin → Rutas** — por cada cobrador, optimizar orden si hace falta.

Los reportes Excel incluyen **ID cliente** y **cédula** en colocación, liquidaciones, morosidad y clientes nuevos.

## Admin en modo campo (cobros y desembolsos)

El administrador trabaja **siempre en la nube** (TiDB + backend con internet). No usa cola offline ni SQLite para cobros; cada lectura y cada cobro va directo a la API.

1. En el **Panel admin**, use el botón **Modo campo** (barra superior).
2. Accede a las mismas pestañas que el cobrador: **Ruta**, **Créditos**, **Mi cuenta** (cobros, no pago, nuevo cliente, préstamo, renovación).
3. Para volver al panel, pulse **Panel admin**.
4. En **Ruta** ve **todos** los clientes con cobro hoy (no solo una ruta asignada). Al cobrar, el pago queda en TiDB a nombre del **cobrador asignado** al cliente; ese cobrador verá la visita como **Cobrado por administrador** y no le sugerirá cobrar de nuevo.
5. Sin internet el modo campo no registra cobros (mensaje de conexión requerida).

**API modo campo (backend):**

- `GET /api/admin/campo/agenda` — agenda del día (toda la cartera activa con cobro hoy).
- `GET /api/admin/campo/resumen-cobro/:prestamoId` — montos sugeridos en el modal de cobro.
- `POST /api/admin/campo/pago` — registrar cobro (`prestamo_id`, `operador_id`, `monto_pagado`, `tipo`, GPS…).
- `POST /api/admin/campo/gestion-no-pago` — gestión sin pago del día.

Reinicie el backend tras actualizar (`cd backend && npm start`).

### API (opcional, scripts)

- `POST /api/admin/carga-masiva/validar` — body `{ "filas": [ { "cedula": "...", ... } ] }`
- `POST /api/admin/carga-masiva/importar` — mismo body; máximo 500 filas por solicitud.

### Notas

- Si la cédula ya existe **sin** crédito activo, se actualiza el cliente y se crea el préstamo.
- Si ya tiene crédito **Activo**, la fila falla (liquide o renueve antes).
- La importación no reemplaza abonos históricos en `Pagos`; use `saldo_pendiente` y `semanas_pagadas` para alinear saldo y cuotas pagadas.

## 17. Respaldo SQL de la nube (desde la app)

**Admin → Respaldo SQL** genera un archivo `.sql` con estructura (`CREATE TABLE`) y datos (`INSERT`) de toda la base TiDB Cloud.

### Requisitos

1. Backend actualizado y en marcha (`cd backend && npm start` — debe listar `GET /api/admin/respaldo-sql`).
2. Celular con internet en la misma red que el API.

### Pasos

1. **Admin → Respaldo SQL → Generar y compartir .sql**
2. Espere la generación (puede tardar con muchos créditos/cuotas).
3. Guarde el archivo (Drive, correo, PC) — incluye usuarios y contraseñas hasheadas.

### Restaurar (en PC, no desde la app)

```bash
mysql -h <TIDB_HOST> -P 4000 -u <USER> -p <BASE> < CrediCrece_respaldo_YYYY-MM-DD.sql
```

Revise el archivo antes de importar en producción. TiDB Cloud también ofrece respaldos automáticos en su consola.

## 18. Checklist Antes de Lanzamiento

- [ ] Base de datos SQLite optimizada y testada
- [ ] Sincronización bidireccional funcionando
- [ ] Reportes generados correctamente
- [ ] Impresión térmica testeada
- [ ] Compartición por WhatsApp funcionando
- [ ] Geolocalización capturando correctamente
- [ ] Validaciones de negocio en lugar
- [ ] Permisos (GPS, almacenamiento, Bluetooth) solicitados
- [ ] Modo offline funcionando sin conexión
- [ ] Tests de renovación y prórrogas
- [ ] Documentación de usuario preparada

---

## Contacto y Soporte

Para dudas sobre la arquitectura o la implementación, revisar:
- `CASO_ESTUDIO_RENOVACION.md` - Ejemplo práctico
- `docs/arquitectura-microfinanzas.md` - Arquitectura general
- Archivos JSDoc en `src/types/models.js`
