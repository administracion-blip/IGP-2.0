import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { AgrupacionObjetivo } from '../../../hooks/useAgrupacionesObjetivos';
import { colors, fontSizes, radius, MIN_TOUCH, SPACING } from '../../../constants/theme';
import type { LocalItem } from './modelo';

type Props = {
  agrupaciones: AgrupacionObjetivo[];
  localById: Map<string, LocalItem>;
  selectedSet: Set<string>;
  onAlternar: (localIds: string[]) => void;
  /** Etiquetas de tamaño táctil (tablet y móvil). */
  tactil: boolean;
};

/**
 * Etiquetas de agrupación: activan o quitan de golpe todos sus locales.
 * Una etiqueta está activa solo si TODOS sus locales permitidos están elegidos.
 */
export function ChipsAgrupaciones({ agrupaciones, localById, selectedSet, onAlternar, tactil }: Props) {
  if (agrupaciones.length === 0) return null;
  return (
    <View style={styles.fila}>
      <Text style={styles.titulo}>Agrupaciones</Text>
      {agrupaciones.map((ag) => {
        const ids = ag.localIds.filter((id) => localById.has(id));
        const activa = ids.length > 0 && ids.every((id) => selectedSet.has(id));
        return (
          <Pressable
            key={ag.id}
            onPress={() => onAlternar(ag.localIds)}
            accessibilityRole="button"
            accessibilityState={{ selected: activa }}
            accessibilityLabel={`Agrupación ${ag.nombre}`}
            style={[
              styles.chip,
              tactil && styles.chipTactil,
              activa && { backgroundColor: ag.color, borderColor: ag.color },
            ]}
          >
            {!activa ? <View style={[styles.punto, { backgroundColor: ag.color }]} /> : null}
            <Text style={[styles.texto, activa && styles.textoActivo]} numberOfLines={1}>{ag.nombre}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  fila: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: SPACING.sm },
  titulo: { fontSize: fontSizes[13], fontWeight: '600', color: colors.textSecondary, marginRight: SPACING.xs },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    minHeight: 32,
    paddingHorizontal: SPACING.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  chipTactil: { minHeight: MIN_TOUCH },
  punto: { width: 8, height: 8, borderRadius: 4 },
  texto: { fontSize: fontSizes[13], fontWeight: '600', color: colors.textPrimary, maxWidth: 200 },
  textoActivo: { color: colors.surface },
});
