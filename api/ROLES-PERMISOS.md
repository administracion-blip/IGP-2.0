# Roles y permisos

La tabla DynamoDB `Igp_RolesPermisos` (o el valor de `DDB_ROLES_PERMISOS_TABLE`) almacena la relación rol → permisos. Cada ítem es un par (rol, permiso).

## Variables de entorno (api/.env o api/.env.local)

- `DDB_ROLES_PERMISOS_TABLE` – Tabla DynamoDB (por defecto `Igp_RolesPermisos`)
- `AWS_REGION` – Región AWS (ej. `eu-west-3`)

## Estructura de la tabla

Crear en AWS DynamoDB:

- **Nombre:** `Igp_RolesPermisos` (o el valor de `DDB_ROLES_PERMISOS_TABLE`)
- **Clave de partición (PK):** String
- **Clave de ordenación (SK):** String

## Patrones de clave

| PK            | SK              | Descripción        |
|---------------|------------------|--------------------|
| `ROL#<nombreRol>` | `META` | Catálogo del rol (nombre, descripción, orden, sistema) |
| `ROL#<nombreRol>` | `PERMISO#<codigo>` | Un permiso asignado al rol |

El `<nombreRol>` debe coincidir exactamente con el campo `Rol` de la tabla de usuarios (ej. `Administrador`, `SuperUser`, `Local`).

## Catálogo de roles (API)

**GET** `/api/roles` — Lista roles registrados (requiere sesión). Devuelve `{ roles: [{ nombre, descripcion, sistema, orden, permisosCount }] }`.

**POST** `/api/roles` — Crea rol (solo Administrador). Body: `{ nombre, descripcion?, clonarDe? }`. Si `clonarDe` indica otro rol, copia sus permisos.

**PUT** `/api/roles/:nombre` — Actualiza descripción u orden (solo Administrador).

**DELETE** `/api/roles/:nombre` — Elimina rol y sus permisos si ningún usuario lo tiene asignado. No se puede borrar `Administrador`.

Migración inicial de roles existentes:

```bash
node api/scripts/seed-roles-catalog.js
```

Inserta ítems `META` para: Administrador, SuperUser, Administracion, Local, Socio, Marketing.

## Endpoints de permisos

**GET** `/api/permisos?rol=<nombreRol>`

- Devuelve `{ permisos: ['base_datos.ver', 'mantenimiento.ver', ...] }`
- Los códigos se obtienen quitando el prefijo `PERMISO#` del atributo SK de cada ítem.

## Códigos de permiso

### Módulos (menú lateral)

La lista canónica de permisos de menú lateral está en `app/constants/modulos.ts` (`PERMISOS_MENU_LATERAL`).
La pantalla **Permisos** agrupa cada módulo con su permiso **Ver módulo (menú)** y las acciones granulares debajo (misma fila = un código; desmarcado = bloqueado para ese rol).

### Módulos (menú lateral)

La lista canónica de permisos «Ver módulo» está en `app/constants/modulos.ts` (`PERMISOS_MENU_LATERAL`).
En la matriz aparecen dentro de su familia (Acuerdos, Facturación, Compras, etc.), no en un grupo suelto.

| Código | Descripción |
|--------|-------------|
| `base_datos.ver` | Ver menú Base de Datos |
| `mantenimiento.ver` | Ver menú Mantenimiento |
| `activos.ver` | Activos · Ver inventario, ficha y escáner (submódulo de Mantenimiento) |
| `activos.crear` | Activos · Dar de alta activos y catálogo |
| `activos.editar` | Activos · Editar, trasladar, etiquetar y cambiar estado |
| `activos.borrar` | Activos · Dar de baja (el código no se recicla) |
| `compras.ver` | Ver menú Compras |
| `cajas.ver` | Ver menú Cajas |
| `cashflow.ver` | Ver menú Cashflow |
| `actuaciones.ver` | Ver menú Actuaciones y consulta del día |
| `rrpp.ver` | Ver menú Rrpp |
| `recursos_humanos.ver` | Ver menú Recursos Humanos (hub de empleados y cuadrante) |
| `marketing.proponer` | Ver menú Marketing (propuestas y RRSS) |
| `mystery_guest.ver` | Ver menú Mystery Guest |
| `reservas.ver` | Ver menú Reservas |
| `acuerdos.ver` | Ver menú Acuerdos |
| `facturacion.ver` | Ver menú Facturación |
| `refacturacion.ver` | Ver hub Facturación → REFACTURACIONES y listado de líneas |
| `planning_dia.ver` | Ver menú Planning del Día |
| `ia.informes` | Ver menú Informes IA (y operar con la IA) |

### Configuración (engranaje de cabecera)

| Código | Descripción |
|--------|-------------|
| `permisos.ver` | Ver pantalla Permisos |
| `ajustes.ver` | Ver pantalla Ajustes |

### Legacy

| Código | Descripción |
|--------|-------------|
| `rrss.ver` | **Obsoleto** — equivalente legacy de `marketing.proponer` (sigue funcionando vía alias) |

### Acciones granulares por pantalla

| Código | Descripción |
|--------|-------------|
| `usuarios.ver` | Usuarios · Ver |
| `usuarios.crear` | Usuarios · Crear |
| `usuarios.editar` | Usuarios · Editar |
| `usuarios.borrar` | Usuarios · Borrar |

> Desde 2026-11-01 crear, editar, borrar usuarios y cerrar sus sesiones es **solo Administrador** (backend con `requireRole()`). `usuarios.crear`, `usuarios.editar` y `usuarios.borrar` se conservan en el catálogo **sin efecto**, para poder volver atrás. `usuarios.ver` sigue controlando el listado.

| Código | Descripción |
|--------|-------------|
| `locales.ver` | Locales · Ver |
| `locales.crear` | Locales · Crear |
| `locales.editar` | Locales · Editar |
| `locales.borrar` | Locales · Borrar |
| `empresas.ver` | Empresas · Ver |
| `empresas.crear` | Empresas · Crear |
| `empresas.editar` | Empresas · Editar |
| `empresas.importar` | Empresas · Importar |
| `productos.ver` | Productos · Ver |
| `productos.editar` | Productos · Editar |
| `productos.sincronizar` | Productos · Sincronizar |
| `almacenes.ver` | Almacenes · Ver |
| `almacenes.crear` | Almacenes · Crear |
| `almacenes.editar` | Almacenes · Editar |
| `almacenes.borrar` | Almacenes · Borrar |
| `almacenes.sincronizar` | Almacenes · Sincronizar |
| `usuarios_agora.ver` | Usuarios Ágora (maestro) · Ver |
| `usuarios_agora.sincronizar` | Usuarios Ágora (maestro) · Sincronizar |
| `puntos_venta.ver` | Puntos de venta · Ver |
| `puntos_venta.editar` | Puntos de venta · Editar |
| `permisos.ver` | Permisos · Ver |
| `permisos.crear` | Permisos · Crear |
| `permisos.editar` | Permisos · Editar |
| `permisos.borrar` | Permisos · Borrar |
| `cierres.ver` | Cierres teóricos · Ver |
| `cierres.crear` | Cierres teóricos · Crear |
| `cierres.editar` | Cierres teóricos · Editar |
| `cierres.borrar` | Cierres teóricos · Borrar |
| `cierres.sincronizar` | Cierres teóricos · Sincronizar |
| `cierres.exportar` | Cierres teóricos · Exportar |
| `cashflow.registrar` | Cashflow · Registrar y firmar movimientos |
| `cashflow.validar` | Cashflow · Validar importes altos, reparto socios y anular |
| `ia.informe_objetivos` | Informes IA · Fuente Objetivos (expone importes por local) |
| `ia.informe_compras` | Informes IA · Fuente Compras (variaciones de gasto por proveedor/familia/producto) |
| `ia.informe_ventas_hora` | Informes IA · Fuente Ventas por hora (distribución horaria y por franjas) |
| `ia.informe_dia_a_dia` | Informes IA · Fuente Día a día (briefing matutino; incluye nombres de ejecutores Factorial en fichajes sospechosos) |
| `ia.informe_ventas_articulo` | Informes IA · Fuente Ventas por artículo (ranking unidades/importe; filtro familias/grupos IA) |
| `ia.prompts_gestionar` | Informes IA · Crear/editar/borrar plantillas de prompt |
| `ia.ajustes` | Informes IA · Modificar ajustes de la IA (modelo, temperatura, límites) |
| `formas_pago.editar` | Formas de pago · Editar maestro (Base de datos) |
| `comparativa.ver` | Comparativa fechas · Ver |
| `comparativa.crear` | Comparativa fechas · Crear |
| `comparativa.editar` | Comparativa fechas · Editar |
| `comparativa.borrar` | Comparativa fechas · Borrar |
| `comparativa.importar` | Comparativa fechas · Importar |
| `comparativa.exportar` | Comparativa fechas · Exportar |
| `festivos.editar` | Festivos · Crear, editar y borrar (`api/routes/festivos.js`; la lectura no lo exige) |
| `objetivos.ver` | Objetivos · Ver |
| `objetivos.compartir` | Objetivos · Compartir |
| `franjas.editar` | Plantillas de franjas horarias · Crear, editar y borrar (son globales del grupo) |
| `prevision.ver` | Previsión de ventas por franjas · Calcular (`POST /api/prevision-franjas/calcular`, solo locales del alcance) y gestionar escenarios propios |
| `prevision.escenarios_globales` | Previsión de ventas por franjas · Crear, editar y borrar escenarios globales (además de `prevision.ver`) |
| `ajustes.sincronizaciones.ventas_hora` | Ajustes · Sincronizar venta por hora (Igp_VentasHora) desde Ágora; exige además alcance a todos los locales |
| `excepciones.ver` | Control de excepciones · Ver |
| `excepciones.exportar` | Control de excepciones · Exportar |
| `top.ver` | Top · Ver |
| `top.exportar` | Top · Exportar |
| `mantenimiento.crear` | Mantenimiento · Crear incidencias |
| `mantenimiento.editar` | Mantenimiento · Editar / marcar reparado |
| `mantenimiento.borrar` | Mantenimiento · Borrar incidencias |
| `pedidos.ver` | Pedidos · Ver |
| `pedidos.crear` | Pedidos · Crear |
| `pedidos.editar` | Pedidos · Editar |
| `pedidos.borrar` | Pedidos · Borrar |
| `compras_proveedor.ver` | Compras proveedor · Ver |
| `compras_proveedor.sincronizar` | Compras proveedor · Sincronizar |
| `mia.ver` | MIA · Ver config, sync status, mapa locales-almacenes, calendario, agrupaciones de familias e informes |
| `mia.configurar` | MIA · Configurar productos, calendario de pedidos y agrupaciones de familias |
| `mia.sincronizar` | MIA · Sincronizar stocks desde Ágora |
| `mia.calcular` | MIA · Calcular pedido recomendado (`POST /api/mia/calcular`) |
| `mia.aprobar` | MIA · Aprobar y enviar a Ágora / PDF (reservado Fase 3+). El pedido se crea en Ágora como borrador (`Draft`) |
| `mia.confirmar_agora` | MIA · Aprobar enviando el pedido a Ágora ya confirmado (`statusAgora: 'Confirmed'`); sin él → 403 |
| `albaranes.ver` | Albaranes de proveedor · Ver la bandeja, los albaranes y sus incidencias |
| `albaranes.subir` | Albaranes de proveedor · Subir escaneos, revisar y corregir; deja el albarán «listo para confirmar» |
| `albaranes.confirmar` | Albaranes de proveedor · Confirmar y crear el albarán en Ágora (**escribe en Ágora**); incluye la confirmación rápida en lote |
| `albaranes.configurar` | Albaranes de proveedor · Configuración (`Igp_Ajustes` `albaranes_config`/`GLOBAL`) y lanzar la sincronización de pedidos |
| `ajustes.sincronizaciones.pedidos_proveedor` | Ajustes · Sincronizar «Pedidos a proveedor» (`POST /api/albaranes-proveedor/pedidos/sync`, solo lee de Ágora) y configurar su tarjeta |
| `escandallos.ver` | Escandallos IGP · Ver recetas (cabecera y líneas) |
| `escandallos.editar` | Escandallos IGP · Crear, editar y borrar recetas |
| `acuerdos.ver` | Acuerdos · Ver |
| `acuerdos.crear` | Acuerdos · Crear |
| `acuerdos.editar` | Acuerdos · Editar |
| `acuerdos.borrar` | Acuerdos · Borrar |
| `acuerdos.exportar` | Acuerdos · Exportar PDF |
| `marketing.proponer` | Marketing · Crear y editar propuestas propias |
| `marketing.gestionar` | Marketing · Visión global, aprobar/rechazar, prompts IA, carteles, estilos |
| `personal.ver` | Personal · Ver empleados (Factorial HR) |
| `rrhh.bonus.ver` | Bonus RRHH · Ver informe mensual (desviación, incentivos, fondo). Roles sugeridos: RRHH, Dirección, Administrador |
| `rrhh.bonus.editar` | Bonus RRHH · Guardar % de fondo y cerrar snapshot del mes. Roles sugeridos: RRHH, Dirección, Administrador |
| `entradas.ver` | Entradas (Coupons Ágora) · Ver tipos, listado y eventos |
| `entradas.crear` | Entradas · Emitir entrada y sincronizar con Ágora |
| `entradas.enviar_whatsapp` | Entradas · Generar enlace stub WhatsApp (wa.me) |
| `entradas.reintentar_agora` | Entradas · Reintentar sincronización con Ágora |
| `entradas.configurar` | Entradas · Config Ágora del local y CRUD de tipos |
| `entradas.anular` | Entradas · Anular entrada (soft) |
| `activaciones.ver` | Activaciones de marca · Ver las del día en Planning Diario y lista en solo lectura; marcar realizada/cancelada y añadir incidencias (personal de barra) |
| `activaciones.gestionar` | Activaciones de marca · Crear, editar y archivar campañas; programar, cancelar y eliminar sesiones (administración) |
| `incentivos_producto.ver` | Incentivos por producto · Ver campañas y resultados |
| `incentivos_producto.gestionar` | Incentivos por producto · Crear campañas, cerrar RRHH y archivar |
| `incentivos_producto.editar` | Incentivos por producto · Editar campaña |
| `incentivos_producto.borrar` | Incentivos por producto · Borrar campaña |
| `incentivos_producto.exportar` | Incentivos por producto · Exportar informe Excel/PDF |
| `remesas.ver` | Remesas de pago · Ver |
| `remesas.gestionar` | Remesas de pago · Crear, generar fichero BBVA, ejecutar y anular |
| `planning_dia.ver` | Planning del Día · Ver menú y acciones del hub |
| `planning_dia.objetivo_card` | Planning del Día · Card de consecución del objetivo mensual (solo %) |
| `planning_dia.actuaciones` | Planning del Día · Tarjeta y pantalla actuaciones del día |
| `planning_dia.activaciones` | Planning del Día · Tarjeta y pantalla activaciones del día |
| `planning_dia.arqueo` | Planning del Día · Tarjeta arqueo de caja (alternativa a `cierres.ver`) |
| `actuaciones.programacion` | Actuaciones · Programación y fichas de artistas |
| `actuaciones.crear` | Actuaciones · Crear actuaciones / huecos |
| `actuaciones.editar` | Actuaciones · Editar actuaciones |
| `actuaciones.borrar` | Actuaciones · Borrar actuaciones |
| `actuaciones.firma` | Actuaciones · Firmar actuación |
| `actuaciones.facturacion` | Actuaciones · Asociar facturas de gasto |
| `refacturacion.ver` | Refacturación · Ver hub Facturación → REFACTURACIONES, pendientes y detalle de líneas |
| `refacturacion.gestionar` | Refacturación · Crear/editar/descartar líneas y emitir borrador OUT |
| `banca.ver` | Banca · Ver movimientos bancarios importados y el historial de cargas de extractos |
| `banca.importar` | Banca · Subir extractos bancarios (Norma 43) e importar sus movimientos |
| `departamentos.editar` | Departamentos · Crear, editar y dar de baja el maestro. La lectura solo pide sesión |
| `proyectos.crear` | Proyectos · Crear |
| `proyectos.editar` | Proyectos · Editar y gestionar miembros |
| `proyectos.borrar` | Proyectos · Borrar proyectos y sus tareas |
| `tareas.ver_todas` | Proyectos · Ver todas las tareas, sin ser responsable ni miembro |
| `tareas.editar_todas` | Proyectos · Editar cualquier tarea. **No** alcanza a editar proyectos (D-13) |
| `proyectos.presupuesto_ver` | Proyectos · Ver presupuesto asignado, comprometido y real |
| `proyectos.compras_aprobar` | Proyectos · Aprobar o rechazar líneas de compra. Habilita a participar; el escalón sale de la posición, no del permiso (D-14) |
| `proyectos.plantillas` | Proyectos · Crear y editar plantillas de proyecto |
| `proyectos.cuadro_mando` | Proyectos · Cuadro de mando de dirección |
| `reuniones.gestionar` | Reuniones · Convocar, editar el acta y validar propuestas |
| `reuniones.ver_direccion` | Reuniones · Ver las de `visibilidad = direccion` |
| `reuniones.borrar_audio` | Reuniones · Borrar el audio conservando transcripción y acta |

Los permisos de Previsión (`prevision.ver`, `prevision.escenarios_globales`,
`ajustes.sincronizaciones.ventas_hora`) se asignan a SuperUser y Administracion con
`node api/scripts/seed-permisos-prevision.js --aplicar` (sin `--aplicar` solo simula).

Reparto recomendado de los permisos de albaranes de proveedor (solo catálogo; **no se asignan
a roles desde el código**): Administrador, todos (ya los tiene); SuperUser y Administracion,
los cinco (`albaranes.ver`, `albaranes.subir`, `albaranes.confirmar`, `albaranes.configurar`,
`ajustes.sincronizaciones.pedidos_proveedor`); Local, `albaranes.ver` y `albaranes.subir`
(revisa y corrige; la central confirma); Socio y Marketing, ninguno. Ver
`docs/tasks/albaranes-proveedor-investigacion.md` § 9.

Propuesta `escandallos.ver` / `escandallos.editar` (solo catálogo; **no asignar a roles en Dynamo** desde este cambio): SuperUser y Administracion. Administrador ya tiene todos los permisos. Local, Socio y Marketing: no.

Los permisos del módulo de dirección (`proyectos.*`, `tareas.*`, `reuniones.*`) están
**solo en el catálogo**: no se asignan a ningún rol hasta que la Fase 1A tenga
pantallas que proteger. Además de ver el módulo, `proyectos.ver` y `reuniones.ver`
son la puerta de sus rutas. Ver `docs/tasks/04-permisos-y-acceso.md`, que explica
cómo se combinan con las ACL de fila (un permiso no basta para ver una reunión
concreta).

## Comportamiento

- Si el usuario no tiene rol o la tabla no devuelve permisos para ese rol, se considera "sin restricción" y se muestran todas las entradas de menú (compatibilidad con instalaciones sin tabla de permisos).
- Si el rol tiene al menos un permiso en la tabla, solo se muestran las entradas cuyo código esté en la lista.
- Los permisos de menú (`*.ver` de los módulos principales) controlan la visibilidad del menú lateral.
- Los permisos granulares controlan botones/acciones dentro de cada pantalla.
- El backend cachea los permisos de cada rol 60 s en memoria, por instancia (`api/lib/permisos/cachePermisos.js`).
  Los cambios hechos desde la pantalla de permisos o roles se ven al instante en la instancia que los atiende;
  en otras instancias, o tras ejecutar los scripts `api/scripts/seed-permisos-*`, tardan hasta 60 s.

## Ejemplo de ítems (DynamoDB)

Para el rol `Administrador` con acceso completo a cajas:

| PK                 | SK                          |
|--------------------|-----------------------------|
| ROL#Administrador  | PERMISO#cajas.ver           |
| ROL#Administrador  | PERMISO#cierres.ver         |
| ROL#Administrador  | PERMISO#cierres.crear       |
| ROL#Administrador  | PERMISO#cierres.editar      |
| ROL#Administrador  | PERMISO#cierres.borrar      |
| ROL#Administrador  | PERMISO#cierres.sincronizar |
| ROL#Administrador  | PERMISO#cierres.exportar    |

Para el rol `Socio` solo ver:

| PK            | SK                    |
|---------------|-----------------------|
| ROL#Socio     | PERMISO#cajas.ver     |
| ROL#Socio     | PERMISO#cierres.ver   |
| ROL#Socio     | PERMISO#objetivos.ver |
