import { StyleSheet, Text, View } from 'react-native';
import { fontFamily, fontSizes, radius, statusColors, typography, SPACING } from '../../constants/theme';

type Tono = keyof typeof statusColors;

type Props = {
  texto: string;
  tono?: Tono;
  /** Si se indican, sustituyen el tono. Sirve para paletas propias, como el motivo de una excepción. */
  fondo?: string;
  colorTexto?: string;
  /** Color del borde (1 px). Sin él, la etiqueta no lleva borde. */
  borde?: string;
  /** Letra de 12 px en lugar de la de 10 px de las etiquetas pequeñas. */
  legible?: boolean;
};

export function Etiqueta({ texto, tono = 'neutral', fondo, colorTexto, borde, legible }: Props) {
  const paleta = statusColors[tono];
  return (
    <View style={[styles.base, { backgroundColor: fondo ?? paleta.bg }, borde ? { borderWidth: 1, borderColor: borde } : null]}>
      <Text style={[styles.texto, legible && styles.textoLegible, { color: colorTexto ?? paleta.text }]} numberOfLines={1}>
        {texto}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  base: {
    alignSelf: 'flex-start',
    borderRadius: radius.pill,
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xs,
  },
  texto: {
    fontFamily: fontFamily.semibold,
    fontSize: fontSizes.badge,
    fontWeight: typography.boton.fontWeight,
  },
  textoLegible: { fontSize: fontSizes[12] },
});
