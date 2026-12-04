import { View, Text, TouchableOpacity, ActivityIndicator, Platform, Pressable } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { InputFecha } from '../../InputFecha';
import { SelectorRangoSemana } from '../../SelectorRangoSemana';
import type { EstadoHorasFacturacion } from '../../../hooks/useHorasFacturacion';
import { DesplegableLocales } from './DesplegableLocales';
import { ChipsAgrupaciones } from './ChipsAgrupaciones';
import { styles } from './estilos';

type Props = Pick<
  EstadoHorasFacturacion,
  | 'selectedLocalIds'
  | 'selectedSet'
  | 'localById'
  | 'localesFiltrados'
  | 'localDropdownOpen'
  | 'setLocalDropdownOpen'
  | 'localSearch'
  | 'setLocalSearch'
  | 'etiquetaLocales'
  | 'toggleLocal'
  | 'seleccionarTodosFiltrados'
  | 'quitarSeleccionFiltrados'
  | 'toggleAgrupacion'
  | 'agrupaciones'
  | 'from'
  | 'setFrom'
  | 'to'
  | 'setTo'
  | 'loading'
  | 'consultar'
>;

/** Filtros: locales, fechas, Calcular, semanas rápidas y agrupaciones. */
export function FiltrosHoras(p: Props) {
  const abierto = p.localDropdownOpen;
  return (
    <>
      {abierto && Platform.OS === 'web' && (
        <Pressable style={styles.dropdownBackdrop} onPress={() => p.setLocalDropdownOpen(false)} />
      )}

      <View style={[styles.filtersBlock, abierto && styles.filtersBlockOnTop]}>
        <View style={[styles.filtersRow, abierto && styles.filtersRowOnTop]}>
          <View style={[styles.filterField, styles.filterFieldLocals]}>
            <Text style={styles.filterLabel}>Locales</Text>
            <DesplegableLocales
              etiqueta={p.etiquetaLocales}
              sinSeleccion={p.selectedLocalIds.length === 0}
              abierto={abierto}
              onAlternar={() => p.setLocalDropdownOpen(!abierto)}
              busqueda={p.localSearch}
              onBusqueda={p.setLocalSearch}
              localesFiltrados={p.localesFiltrados}
              seleccionados={p.selectedSet}
              onToggleLocal={p.toggleLocal}
              onSeleccionarTodos={p.seleccionarTodosFiltrados}
              onQuitarTodos={p.quitarSeleccionFiltrados}
            />
          </View>

          <View style={[styles.filterField, { minWidth: 132 }]}>
            <Text style={styles.filterLabel}>Desde</Text>
            <InputFecha style={styles.inputDmy} valueIso={p.from} onChangeIso={p.setFrom} />
          </View>

          <View style={[styles.filterField, { minWidth: 132 }]}>
            <Text style={styles.filterLabel}>Hasta</Text>
            <InputFecha style={styles.inputDmy} valueIso={p.to} onChangeIso={p.setTo} />
          </View>

          <TouchableOpacity
            style={[styles.consultarBtn, (p.loading || p.selectedLocalIds.length === 0) && styles.consultarBtnDisabled]}
            onPress={p.consultar}
            disabled={p.loading || p.selectedLocalIds.length === 0}
            activeOpacity={0.7}
          >
            {p.loading ? <ActivityIndicator size="small" color="#fff" /> : <MaterialIcons name="calculate" size={16} color="#fff" />}
            <Text style={styles.consultarBtnText}>{p.loading ? 'Calculando…' : 'Calcular'}</Text>
          </TouchableOpacity>
        </View>

        <View style={[styles.presetRow, abierto && styles.agrupChipsRowBehind]}>
          <SelectorRangoSemana from={p.from} to={p.to} onChange={(f, t) => { p.setFrom(f); p.setTo(t); }} />
        </View>

        <ChipsAgrupaciones
          agrupaciones={p.agrupaciones}
          localById={p.localById}
          selectedSet={p.selectedSet}
          onAlternar={p.toggleAgrupacion}
          detras={abierto}
        />
      </View>
    </>
  );
}
