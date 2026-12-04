import { Platform, StyleSheet, Text, View } from 'react-native';
import { useBreakpoint } from '../../../hooks/useBreakpoint';
import type { EstadoHorasFacturacion } from '../../../hooks/useHorasFacturacion';
import { colors, fontSizes, MIN_TOUCH, SPACING } from '../../../constants/theme';
import { InputFecha } from '../../InputFecha';
import { SelectorRangoSemana } from '../../SelectorRangoSemana';
import { Boton } from '../../ui/Boton';
import { DesplegableMultiple } from '../../ui/DesplegableMultiple';
import { Tarjeta } from '../../ui/Tarjeta';
import { ChipsAgrupaciones } from './ChipsAgrupaciones';

type Props = Pick<
  EstadoHorasFacturacion,
  | 'selectedLocalIds'
  | 'selectedSet'
  | 'localById'
  | 'localesOrdenados'
  | 'localDropdownOpen'
  | 'setLocalDropdownOpen'
  | 'resumenLocales'
  | 'toggleLocal'
  | 'seleccionarLocales'
  | 'quitarLocales'
  | 'toggleAgrupacion'
  | 'agrupaciones'
  | 'from'
  | 'setFrom'
  | 'to'
  | 'setTo'
  | 'loading'
  | 'consultar'
>;

/** Filtro único: locales, fechas, semanas rápidas, agrupaciones y Calcular. */
export function FiltrosHoras(p: Props) {
  const { isDesktop } = useBreakpoint();
  const abierto = p.localDropdownOpen;
  const opciones = p.localesOrdenados
    .filter((l) => !!l.id_Locales)
    .map((l) => ({ id: l.id_Locales as string, titulo: l.nombre || (l.id_Locales as string) }));

  return (
    <Tarjeta elevada style={[styles.tarjeta, abierto && styles.tarjetaAbierta]}>
      <View style={styles.fila}>
        <View style={styles.campoLocales}>
          <Text style={styles.etiqueta}>Locales</Text>
          <DesplegableMultiple
            etiqueta="Locales"
            resumen={p.resumenLocales}
            sinSeleccion={p.selectedLocalIds.length === 0}
            opciones={opciones}
            seleccionados={p.selectedSet}
            onAlternar={p.toggleLocal}
            onSeleccionarTodos={p.seleccionarLocales}
            onLimpiarTodos={p.quitarLocales}
            abierto={abierto}
            onAbiertoChange={p.setLocalDropdownOpen}
            buscadorPlaceholder="Buscar local…"
            textoVacio="Ningún local coincide"
          />
        </View>

        <View style={styles.campoFecha}>
          <Text style={styles.etiqueta}>Desde</Text>
          <InputFecha valueIso={p.from} onChangeIso={p.setFrom} placeholder="dd/mm/aaaa" editable={!p.loading} style={styles.fecha} />
        </View>

        <View style={styles.campoFecha}>
          <Text style={styles.etiqueta}>Hasta</Text>
          <InputFecha valueIso={p.to} onChangeIso={p.setTo} placeholder="dd/mm/aaaa" editable={!p.loading} style={styles.fecha} />
        </View>

        <Boton
          titulo="Calcular"
          onPress={p.consultar}
          disabled={p.loading || p.selectedLocalIds.length === 0}
          cargando={p.loading}
        />
      </View>

      <SelectorRangoSemana
        from={p.from}
        to={p.to}
        onChange={(f, t) => { p.setFrom(f); p.setTo(t); }}
        tactil={!isDesktop}
      />

      <ChipsAgrupaciones
        agrupaciones={p.agrupaciones}
        localById={p.localById}
        selectedSet={p.selectedSet}
        onAlternar={p.toggleAgrupacion}
        tactil={!isDesktop}
      />

      {p.selectedLocalIds.length === 0 ? (
        <Text style={styles.ayuda}>Elige al menos un local para poder calcular.</Text>
      ) : null}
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
  // La fila que ancla el desplegable sube por encima de los hermanos siguientes (semanas y
  // agrupaciones). Subir solo el panel no basta: ver `.cursor/rules/desplegables-zindex.mdc`.
  fila: { position: 'relative', zIndex: 20, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', gap: SPACING.md },
  campoLocales: { position: 'relative', zIndex: 20, flexGrow: 1, flexBasis: 260, minWidth: 220, maxWidth: 420, gap: SPACING.xs },
  campoFecha: { width: 168, minWidth: 150, gap: SPACING.xs },
  ayuda: { fontSize: fontSizes[13], color: colors.textSecondary },
  etiqueta: { fontSize: fontSizes[13], fontWeight: '600', color: colors.textSecondary },
  // 16 px: por debajo, Safari en iPhone amplía la página al enfocar el campo.
  fecha: { fontSize: fontSizes[16], minHeight: MIN_TOUCH, paddingHorizontal: SPACING.sm },
});
