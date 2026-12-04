import { Pressable, StyleSheet, Text } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { colors, fontSizes, radius, MIN_TOUCH, SPACING } from '../../constants/theme';

type Props = {
  /** Resumen de los filtros activos, p. ej. «01/12 – 31/12/2026 · 5 locales». */
  texto: string;
  onPress: () => void;
  accessibilityLabel?: string;
};

/** Fila de móvil que resume los filtros y los abre en una hoja a pantalla completa. */
export function ResumenFiltrosMovil({ texto, onPress, accessibilityLabel = 'Abrir filtros' }: Props) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${accessibilityLabel}: ${texto}`}
      style={({ pressed }) => [styles.fila, pressed && styles.pulsada]}
    >
      <Text style={styles.texto} numberOfLines={2}>{texto}</Text>
      <MaterialIcons name="tune" size={20} color={colors.textSecondary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fila: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    minHeight: MIN_TOUCH,
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
  },
  pulsada: { backgroundColor: colors.navPressed },
  texto: { flex: 1, minWidth: 0, fontSize: fontSizes[14], color: colors.textPrimary, fontVariant: ['tabular-nums'] },
});
