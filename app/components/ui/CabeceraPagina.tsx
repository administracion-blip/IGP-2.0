import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { colors, fontSizes, radius, typography, MIN_TOUCH, SPACING } from '../../constants/theme';

type Props = {
  /** Texto pequeño sobre el título: el módulo al que se vuelve. */
  miga: string;
  /** Texto accesible del botón de volver, p. ej. «Volver a Recursos humanos». */
  volverLabel: string;
  onVolver: () => void;
  titulo: string;
  /** Una línea en lenguaje llano. En teléfono se oculta. */
  descripcion?: string;
  /** Acción principal de la cabecera (p. ej. el menú Descargar). */
  accion?: ReactNode;
};

/** Cabecera de pantalla: botón de volver, miga, título, descripción y una acción a la derecha. */
export function CabeceraPagina({ miga, volverLabel, onVolver, titulo, descripcion, accion }: Props) {
  const { isPhone } = useBreakpoint();
  return (
    <View style={styles.fila}>
      <Pressable
        onPress={onVolver}
        accessibilityRole="button"
        accessibilityLabel={volverLabel}
        style={({ pressed }) => [styles.volver, pressed && styles.volverPulsado]}
      >
        <MaterialIcons name="arrow-back" size={22} color={colors.textStrong} />
      </Pressable>
      <View style={styles.textos}>
        <Text style={styles.miga}>{miga}</Text>
        <Text style={typography.titulo} accessibilityRole="header">{titulo}</Text>
        {descripcion && !isPhone ? <Text style={styles.descripcion}>{descripcion}</Text> : null}
      </View>
      {accion ? <View style={styles.accion}>{accion}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fila: { flexDirection: 'row', alignItems: 'flex-start', gap: SPACING.md },
  volver: {
    width: MIN_TOUCH,
    height: MIN_TOUCH,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  volverPulsado: { backgroundColor: colors.navPressed },
  textos: { flex: 1, minWidth: 0, gap: 2 },
  miga: { fontSize: fontSizes[12], color: colors.textSecondary, fontWeight: '600' },
  descripcion: { fontSize: fontSizes[14], color: colors.textSecondary, marginTop: 2 },
  accion: { alignSelf: 'flex-start' },
});
