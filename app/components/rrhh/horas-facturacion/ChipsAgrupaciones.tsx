import { View, Text, TouchableOpacity } from 'react-native';
import type { AgrupacionObjetivo } from '../../../hooks/useAgrupacionesObjetivos';
import type { LocalItem } from './modelo';
import { styles } from './estilos';

type Props = {
  agrupaciones: AgrupacionObjetivo[];
  localById: Map<string, LocalItem>;
  selectedSet: Set<string>;
  onAlternar: (localIds: string[]) => void;
  /** Con el desplegable de locales abierto, esta fila queda por detrás. */
  detras: boolean;
};

/** Etiquetas de agrupación: activan o quitan de golpe todos sus locales. */
export function ChipsAgrupaciones({ agrupaciones, localById, selectedSet, onAlternar, detras }: Props) {
  if (agrupaciones.length === 0) return null;
  return (
    <View style={[styles.agrupChipsRow, detras && styles.agrupChipsRowBehind]}>
      <Text style={styles.agrupChipsLabel}>Agrupaciones:</Text>
      {agrupaciones.map((ag) => {
        const ids = ag.localIds.filter((id) => localById.has(id));
        const activa = ids.length > 0 && ids.every((id) => selectedSet.has(id));
        return (
          <TouchableOpacity
            key={ag.id}
            style={[styles.agrupChip, activa && { backgroundColor: ag.color, borderColor: ag.color }]}
            onPress={() => onAlternar(ag.localIds)}
            activeOpacity={0.7}
          >
            {!activa && <View style={[styles.agrupChipDot, { backgroundColor: ag.color }]} />}
            <Text style={[styles.agrupChipText, activa && { color: '#fff' }]}>{ag.nombre}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}
