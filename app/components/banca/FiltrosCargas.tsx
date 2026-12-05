/**
 * Filtros de la vista «Cargas»: estado de la carga, rango de importación y
 * «Quitar filtros».
 */

import { StyleSheet, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { colors, SPACING } from '../../constants/theme';
import { RangoFechas } from '../RangoFechas';
import { RangoFechasTactil } from './RangoFechasTactil';
import { SelectorDesplegable, type OpcionDesplegable } from '../SelectorDesplegable';
import { Boton } from '../ui/Boton';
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
  const { isDesktop, isCompact, shouldStackToolbar } = useBreakpoint();
  const apilado = shouldStackToolbar;
  return (
    <View style={[styles.filtros, apilado && styles.filtrosApilados]}>
      <SelectorDesplegable
        icono="inbox"
        tituloLista="Estado de la carga"
        accessibilityLabel="Estado de la carga"
        iconoLista="inbox"
        placeholder="Todas las cargas"
        opciones={OPCIONES_ESTADO_CARGA}
        valorId={filtros.estado}
        onSeleccionar={(estado) => onCambiarFiltros({ estado })}
        compact={isDesktop}
        style={apilado ? styles.selectorApilado : styles.selector}
      />
      {isCompact ? (
        <RangoFechasTactil
          desdeIso={filtros.desde}
          hastaIso={filtros.hasta}
          onChangeDesde={(iso) => onCambiarFiltros({ desde: iso })}
          onChangeHasta={(iso) => onCambiarFiltros({ hasta: iso })}
          etiquetaDesde="Importado desde"
          etiquetaHasta="Importado hasta"
        />
      ) : (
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
      )}
      {filtros.estado || filtros.desde || filtros.hasta ? (
        <Boton
          titulo="Quitar filtros"
          variante="texto"
          onPress={onLimpiar}
          icono={<MaterialIcons name="filter-alt-off" size={18} color={colors.accentPressed} />}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  filtros: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, flexWrap: 'wrap', minWidth: 0 },
  filtrosApilados: { flexDirection: 'column', alignItems: 'stretch' },
  selector: { minWidth: 200, maxWidth: 260 },
  selectorApilado: { minWidth: 0, maxWidth: '100%', width: '100%' },
});
