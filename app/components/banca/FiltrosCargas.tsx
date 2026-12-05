/**
 * Filtros de la vista «Cargas»: estado de la carga, rango de importación y
 * «Quitar filtros».
 * Mismo aspecto y comportamiento que tenían en la pantalla (checkpoint B: solo trocear).
 */

import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { MIN_TOUCH } from '../../constants/layout';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { RangoFechas } from '../RangoFechas';
import { SelectorDesplegable, type OpcionDesplegable } from '../SelectorDesplegable';
import type { FiltrosCargas as FiltrosCargasValor } from '../../types/banca';

const OPCIONES_ESTADO_CARGA: OpcionDesplegable[] = [
  { id: '', titulo: 'Todas las cargas', icono: 'inbox' },
  { id: 'cargado', titulo: 'Cargadas', subtitulo: 'Cuenta identificada', icono: 'check-circle' },
  {
    id: 'pendiente_cuenta',
    titulo: 'Cuenta sin asignar',
    subtitulo: 'El IBAN no está de alta en ninguna empresa',
    icono: 'link-off',
  },
];

type Props = {
  filtros: FiltrosCargasValor;
  onCambiarFiltros: (parcial: Partial<FiltrosCargasValor>) => void;
  onLimpiar: () => void;
};

export function FiltrosCargas({ filtros, onCambiarFiltros, onLimpiar }: Props) {
  const { isCompact, shouldStackToolbar } = useBreakpoint();
  return (
    <View style={[styles.filtros, shouldStackToolbar && styles.filtrosApilados]}>
      <SelectorDesplegable
        icono="inbox"
        tituloLista="Estado de la carga"
        iconoLista="inbox"
        placeholder="Todas las cargas"
        opciones={OPCIONES_ESTADO_CARGA}
        valorId={filtros.estado}
        onSeleccionar={(estado) => onCambiarFiltros({ estado })}
        compact
        style={styles.filtroSelector}
      />
      <RangoFechas
        desdeIso={filtros.desde}
        hastaIso={filtros.hasta}
        onChangeDesde={(iso) => onCambiarFiltros({ desde: iso })}
        onChangeHasta={(iso) => onCambiarFiltros({ hasta: iso })}
        placeholderDesde="Importado desde"
        placeholderHasta="Importado hasta"
        cellWidth={136}
        modoToolbar
      />
      {filtros.estado || filtros.desde || filtros.hasta ? (
        <TouchableOpacity
          style={[styles.chip, isCompact && styles.chipComodo]}
          onPress={onLimpiar}
          accessibilityLabel="Quitar filtros"
        >
          <MaterialIcons name="filter-alt-off" size={15} color="#94a3b8" />
          <Text style={styles.chipTexto}>Quitar filtros</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  filtros: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap', flex: 1, minWidth: 0 },
  filtrosApilados: { flexDirection: 'column', alignItems: 'stretch' },
  filtroSelector: { minWidth: 170, maxWidth: 240 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 7,
    paddingHorizontal: 10,
    borderRadius: 8,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  chipComodo: { minHeight: MIN_TOUCH },
  chipTexto: { fontSize: 11, fontWeight: '600', color: '#64748b' },
});
