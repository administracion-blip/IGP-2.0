import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { EstadoHorasFacturacion } from '../../../hooks/useHorasFacturacion';
import { colors, fontSizes, MIN_TOUCH, SPACING } from '../../../constants/theme';
import { InputFecha } from '../../InputFecha';
import { SelectorRangoSemana } from '../../SelectorRangoSemana';
import { Boton } from '../../ui/Boton';
import { DesplegableMultiple } from '../../ui/DesplegableMultiple';
import { HojaPantallaCompleta } from '../../ui/HojaPantallaCompleta';
import { ResumenFiltrosMovil } from '../../ui/ResumenFiltrosMovil';
import { ChipsAgrupaciones } from './ChipsAgrupaciones';
import { contarAgrupacionesActivas, resumenFiltrosMovil } from './modelo';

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

/**
 * Filtros en móvil: una fila resumen («01/12 – 31/12/2026 · 5 locales · 2 agrupaciones»)
 * que abre una hoja a pantalla completa con los campos y su propio botón Calcular.
 */
export function FiltrosHorasMovil(p: Props) {
  const [hoja, setHoja] = useState(false);
  const opciones = p.localesOrdenados
    .filter((l) => !!l.id_Locales)
    .map((l) => ({ id: l.id_Locales as string, titulo: l.nombre || (l.id_Locales as string) }));
  const nAgrupaciones = contarAgrupacionesActivas(
    p.agrupaciones,
    (id) => p.localById.has(id),
    (id) => p.selectedSet.has(id),
  );

  const cerrar = () => {
    p.setLocalDropdownOpen(false);
    setHoja(false);
  };

  return (
    <>
      <ResumenFiltrosMovil
        texto={resumenFiltrosMovil(p.from, p.to, p.selectedLocalIds.length, nAgrupaciones)}
        onPress={() => setHoja(true)}
      />
      <HojaPantallaCompleta
        visible={hoja}
        titulo="Filtros"
        onCerrar={cerrar}
        pie={(
          <Boton
            titulo="Calcular"
            anchoCompleto
            disabled={p.loading || p.selectedLocalIds.length === 0}
            cargando={p.loading}
            onPress={() => { cerrar(); p.consultar(); }}
          />
        )}
      >
        <View style={styles.campo}>
          <Text style={styles.etiqueta}>Locales</Text>
          <DesplegableMultiple
            enLinea
            etiqueta="Locales"
            resumen={p.resumenLocales}
            sinSeleccion={p.selectedLocalIds.length === 0}
            opciones={opciones}
            seleccionados={p.selectedSet}
            onAlternar={p.toggleLocal}
            onSeleccionarTodos={p.seleccionarLocales}
            onLimpiarTodos={p.quitarLocales}
            abierto={p.localDropdownOpen}
            onAbiertoChange={p.setLocalDropdownOpen}
            buscadorPlaceholder="Buscar local…"
            textoVacio="Ningún local coincide"
          />
        </View>

        <View style={styles.campo}>
          <Text style={styles.etiqueta}>Desde</Text>
          <InputFecha valueIso={p.from} onChangeIso={p.setFrom} placeholder="dd/mm/aaaa" editable={!p.loading} style={styles.fecha} />
        </View>

        <View style={styles.campo}>
          <Text style={styles.etiqueta}>Hasta</Text>
          <InputFecha valueIso={p.to} onChangeIso={p.setTo} placeholder="dd/mm/aaaa" editable={!p.loading} style={styles.fecha} />
        </View>

        <SelectorRangoSemana
          from={p.from}
          to={p.to}
          onChange={(f, t) => { p.setFrom(f); p.setTo(t); }}
          tactil
        />

        <ChipsAgrupaciones
          agrupaciones={p.agrupaciones}
          localById={p.localById}
          selectedSet={p.selectedSet}
          onAlternar={p.toggleAgrupacion}
          tactil
        />
      </HojaPantallaCompleta>
    </>
  );
}

const styles = StyleSheet.create({
  campo: { gap: SPACING.xs },
  etiqueta: { fontSize: fontSizes[13], fontWeight: '600', color: colors.textSecondary },
  // 16 px: por debajo, Safari en iPhone amplía la página al enfocar el campo.
  fecha: { fontSize: fontSizes[16], minHeight: MIN_TOUCH, paddingHorizontal: SPACING.sm },
});
