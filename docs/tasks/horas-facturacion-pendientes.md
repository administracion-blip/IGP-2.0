# Horas por facturación — decisiones y pendientes del rediseño

Rama: `feature/horas-facturacion-rediseno` (sale de `main` tras fusionar Control de excepciones).

## Decisiones aprobadas tras el checkpoint A

1. **Margen**: Horas posibles, Horas en el cuadrante y Margen cuentan solo locales con ratio. Debajo de «Horas en el cuadrante»: «+ X h de locales sin configurar (no entran en el margen)». La tabla por local sigue mostrando el cuadrante de todos.
2. **Franjas**: selector de local con «Todos los locales» primero y por defecto. Las descargas incluyen todos.
3. **Desplegable de locales**: componente nuevo y reutilizable en `ui/` (`DesplegableMultiple`). No se toca `SelectorDesplegableMulti`.
4. **Datos**: guardar el rango calculado (cabecera, Excel y PDF) con aviso «Las fechas han cambiado: pulsa Calcular»; mostrar «Sin dato» (no 0 h) si falla el cuadrante de un local, que no entra en el margen y sale en el aviso amarillo.
5. **Permiso**: controlar `rrhh.horas` en la pantalla (en E), con el mismo mensaje que excepciones.
6. **€ / hora editable**: mensaje «Guardado» / «No se ha podido guardar»; si hay franjas calculadas: «Vuelve a calcular las franjas para aplicar el cambio».
7. **Token**: `escalaFranjas = { bajo, medio, alto }` en `theme.ts`.
8. Se mantienen las semanas rápidas (con tokens, debajo de las fechas) y las reglas de agrupaciones.
9. Piezas compartidas nuevas en `ui/`: `HojaPantallaCompleta`, `ResumenFiltrosMovil`, `BarraFijaInferior`, `BarraProgreso`, `CabeceraPagina`.

## Pendientes (fuera de esta rama)

- **PDF**: el total de «Horas cuadradas» del PDF suma el cuadrante de todos los locales con Factorial (también los que no tienen ratio), mientras que en pantalla el margen solo cuenta locales con ratio. Conviene alinearlo después (no se toca el Excel ni el PDF en este rediseño, salvo el rango calculado).
- **Control de excepciones**: migrarlo a las piezas compartidas de `ui/` (`HojaPantallaCompleta`, `ResumenFiltrosMovil`, `BarraFijaInferior`, `CabeceraPagina`) en otra rama.
- **Formatos de exportación**: Excel y PDF siguen con ormatEur/ormatHoras; podrían adoptar mtEur/mtHoras (miles con punto) en otra rama. En pantalla ya se usan los nuevos.
