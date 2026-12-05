import { useMemo, useState } from 'react';
import { Platform, Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { useBreakpoint } from '../../../hooks/useBreakpoint';
import type { EstadoCierresTeoricos } from '../../../hooks/useCierresTeoricos';
import {
  colors,
  fontFamily,
  fontSizes,
  inputCursorProps,
  inputCursorStyle,
  radius,
  MIN_TOUCH,
  SPACING,
} from '../../../constants/theme';
import { InputFecha } from '../../InputFecha';
import { Boton } from '../../ui/Boton';
import { DesplegableMultiple } from '../../ui/DesplegableMultiple';
import { Tarjeta } from '../../ui/Tarjeta';
import { ChipFiltro } from './ChipFiltro';
import { DIAS_FILTRO, resumenLocalesCierres } from './modelo';

type Props = Pick<
  EstadoCierresTeoricos,
  | 'localesPermitidos'
  | 'agoraCodeToNombre'
  | 'filtroLocales'
  | 'setFiltroLocales'
  | 'filtroLocal'
  | 'filtroFechaDesde'
  | 'setFiltroFechaDesde'
  | 'filtroFechaHasta'
  | 'setFiltroFechaHasta'
  | 'rangoError'
  | 'filtroTpvIds'
  | 'toggleFiltroTpv'
  | 'saleCentersPorFiltroLocal'
  | 'filtroDiasSemana'
  | 'toggleFiltroDiaSemana'
  | 'filtroBusquedaInput'
  | 'setFiltroBusquedaInput'
  | 'soloConFacturacion'
  | 'setSoloConFacturacion'
  | 'limpiarFiltrosPanel'
>  & {
  /** Móvil: los campos van apilados dentro de la hoja de filtros, sin tarjeta propia. */
  enHoja?: boolean;
};

/** Panel de filtros: locales, fechas (piden datos al servidor), búsqueda, TPV y día de la semana. */
export function FiltrosCierres(p: Props) {
  const hoja = !!p.enHoja;
  const { isDesktop } = useBreakpoint();
  const tactil = !isDesktop;
  const [localesAbierto, setLocalesAbierto] = useState(false);

  const opciones = useMemo(
    () => p.localesPermitidos.map((l) => ({ id: l.code, titulo: l.nombre || l.code })),
    [p.localesPermitidos],
  );
  const seleccionados = useMemo(() => new Set(p.filtroLocales), [p.filtroLocales]);
  const resumen = resumenLocalesCierres(p.filtroLocales, p.localesPermitidos.length, p.agoraCodeToNombre);

  const alternarLocal = (id: string) =>
    p.setFiltroLocales((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  const marcarLocales = (ids: string[]) =>
    p.setFiltroLocales((prev) => [...prev, ...ids.filter((id) => !prev.includes(id))]);
  const quitarLocales = (ids: string[]) => p.setFiltroLocales((prev) => prev.filter((id) => !ids.includes(id)));

  const contenido = (
    <>
      <View style={hoja ? styles.filaHoja : styles.fila}>
        <View style={[styles.campoLocales, hoja && styles.campoHoja]}>
          <Text style={styles.etiqueta}>Locales</Text>
          <DesplegableMultiple
            etiqueta="Locales"
            resumen={resumen}
            opciones={opciones}
            seleccionados={seleccionados}
            onAlternar={alternarLocal}
            onSeleccionarTodos={marcarLocales}
            onLimpiarTodos={quitarLocales}
            enLinea={hoja}
            abierto={localesAbierto}
            onAbiertoChange={setLocalesAbierto}
            buscadorPlaceholder="Buscar local…"
            textoVacio="Ningún local coincide"
          />
        </View>

        <View style={[styles.campoFecha, hoja && styles.campoHoja]}>
          <Text style={styles.etiqueta}>Desde</Text>
          <InputFecha valueIso={p.filtroFechaDesde} onChangeIso={p.setFiltroFechaDesde} placeholder="dd/mm/aaaa" style={styles.fecha} />
        </View>

        <View style={[styles.campoFecha, hoja && styles.campoHoja]}>
          <Text style={styles.etiqueta}>Hasta</Text>
          <InputFecha valueIso={p.filtroFechaHasta} onChangeIso={p.setFiltroFechaHasta} placeholder="dd/mm/aaaa" style={styles.fecha} />
        </View>

        <View style={[styles.campoBusqueda, hoja && styles.campoHoja]}>
          <Text style={styles.etiqueta}>Buscar</Text>
          <TextInput
            value={p.filtroBusquedaInput}
            onChangeText={p.setFiltroBusquedaInput}
            placeholder="Local, TPV, fecha…"
            placeholderTextColor={colors.textMuted}
            accessibilityLabel="Buscar en los cierres"
            {...inputCursorProps}
            style={[styles.busqueda, Platform.OS === 'web' ? (inputCursorStyle as object) : null]}
          />
        </View>
      </View>

      {p.rangoError ? <Text style={styles.error} accessibilityRole="alert">{p.rangoError}</Text> : null}

      <Pressable
        onPress={() => p.setSoloConFacturacion(!p.soloConFacturacion)}
        accessibilityRole="switch"
        accessibilityLabel="Solo con facturación"
        accessibilityState={{ checked: p.soloConFacturacion }}
        style={styles.filaSwitch}
      >
        <Switch
          value={p.soloConFacturacion}
          onValueChange={p.setSoloConFacturacion}
          trackColor={{ false: colors.borderStrong, true: colors.success }}
          thumbColor={colors.surface}
          accessibilityLabel="Solo con facturación"
        />
        <Text style={styles.textoSwitch}>Solo con facturación</Text>
      </Pressable>

      {p.filtroLocal ? (
        <View style={styles.grupo}>
          <Text style={styles.etiqueta}>TPV</Text>
          <View style={styles.chips}>
            {p.saleCentersPorFiltroLocal.length === 0 ? (
              <Text style={styles.ayuda}>Este local no tiene TPV configurados.</Text>
            ) : (
              p.saleCentersPorFiltroLocal.map((sc) => {
                const id = String(sc.Id ?? '');
                return (
                  <ChipFiltro
                    key={id}
                    titulo={String(sc.Nombre ?? id)}
                    activo={p.filtroTpvIds.has(id)}
                    onPress={() => p.toggleFiltroTpv(id)}
                    tactil={tactil}
                  />
                );
              })
            )}
          </View>
        </View>
      ) : null}

      <View style={styles.grupo}>
        <Text style={styles.etiqueta}>Día de la semana</Text>
        <View style={styles.chips}>
          {DIAS_FILTRO.map((d) => (
            <ChipFiltro
              key={d.id}
              titulo={d.label}
              activo={p.filtroDiasSemana.has(d.id)}
              onPress={() => p.toggleFiltroDiaSemana(d.id)}
              tactil={tactil}
            />
          ))}
        </View>
      </View>

      <View style={styles.pie}>
        <Text style={[styles.ayuda, styles.nota]}>
          Al cambiar las fechas o los locales se vuelven a pedir los datos al servidor.
        </Text>
        {hoja ? null : <Boton titulo="Restablecer filtros" variante="texto" onPress={p.limpiarFiltrosPanel} />}
      </View>
    </>
  );

  if (hoja) return <View style={styles.cuerpoHoja}>{contenido}</View>;
  return (
    <Tarjeta elevada style={[styles.tarjeta, localesAbierto && styles.tarjetaAbierta]}>
      {contenido}
    </Tarjeta>
  );
}

const styles = StyleSheet.create({
  tarjeta: {
    gap: SPACING.md,
    zIndex: 200,
    ...(Platform.OS === 'web' ? { overflow: 'visible' as const } : {}),
  },
  tarjetaAbierta: { zIndex: 1000, ...(Platform.OS === 'web' ? { isolation: 'isolate' as const } : {}) },
  // La fila que ancla el desplegable sube por encima de los hermanos siguientes.
  // Ver `.cursor/rules/desplegables-zindex.mdc`.
  fila: { position: 'relative', zIndex: 20, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', gap: SPACING.md },
  filaHoja: { gap: SPACING.lg },
  cuerpoHoja: { gap: SPACING.lg },
  campoHoja: { width: '100%', maxWidth: 9999, minWidth: 0, flexBasis: 'auto', flexGrow: 0 },
  campoLocales: { position: 'relative', zIndex: 20, flexGrow: 1, flexBasis: 260, minWidth: 220, maxWidth: 420, gap: SPACING.xs },
  campoFecha: { width: 168, minWidth: 150, gap: SPACING.xs },
  campoBusqueda: { flexGrow: 1, flexBasis: 200, minWidth: 180, maxWidth: 360, gap: SPACING.xs },
  etiqueta: { fontSize: fontSizes[13], fontWeight: '600', color: colors.textSecondary },
  // 16 px: por debajo, Safari en iPhone amplía la página al enfocar el campo.
  fecha: { fontSize: fontSizes[16], minHeight: MIN_TOUCH, paddingHorizontal: SPACING.sm },
  busqueda: {
    minHeight: MIN_TOUCH,
    paddingHorizontal: SPACING.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    color: colors.textStrong,
    fontFamily: fontFamily.regular,
    fontSize: fontSizes[16],
  },
  filaSwitch: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, minHeight: MIN_TOUCH, alignSelf: 'flex-start' },
  textoSwitch: { fontSize: fontSizes[14], color: colors.textPrimary },
  grupo: { gap: SPACING.xs },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
  pie: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: SPACING.sm },
  nota: { flexShrink: 1 },
  ayuda: { fontSize: fontSizes[13], color: colors.textSecondary },
  error: { fontSize: fontSizes[13], color: colors.danger },
});
