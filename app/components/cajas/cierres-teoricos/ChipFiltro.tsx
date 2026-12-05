import { Pressable, StyleSheet, Text } from 'react-native';
import { colors, fontSizes, radius, MIN_TOUCH, SPACING } from '../../../constants/theme';

type Props = {
  titulo: string;
  activo: boolean;
  onPress: () => void;
  /** Tamaño táctil (tablet y móvil). */
  tactil: boolean;
  accessibilityLabel?: string;
};

/** Etiqueta pulsable de filtro: activa en color de acento, inactiva con borde. */
export function ChipFiltro({ titulo, activo, onPress, tactil, accessibilityLabel }: Props) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: activo }}
      accessibilityLabel={accessibilityLabel ?? titulo}
      style={[styles.chip, tactil && styles.chipTactil, activo && styles.chipActivo]}
    >
      <Text style={[styles.texto, activo && styles.textoActivo]} numberOfLines={1}>{titulo}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: {
    justifyContent: 'center',
    minHeight: 32,
    paddingHorizontal: SPACING.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  chipTactil: { minHeight: MIN_TOUCH },
  chipActivo: { backgroundColor: colors.accent, borderColor: colors.accent },
  texto: { fontSize: fontSizes[13], fontWeight: '600', color: colors.textPrimary, maxWidth: 200 },
  textoActivo: { color: colors.surface },
});
