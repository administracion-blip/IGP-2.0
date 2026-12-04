import { StyleSheet, Text, View } from 'react-native';
import { fontSizes, radius, statusColors, SPACING } from '../../../constants/theme';
import { fmtMargen, tonoMargen, type TonoMargen } from './modelo';

/** Color de texto y de fondo de cada tono del margen (verde, rojo, gris). */
export function coloresMargen(tono: TonoMargen) {
  if (tono === 'positivo') return statusColors.success;
  if (tono === 'negativo') return statusColors.danger;
  return statusColors.neutral;
}

type Props = {
  margen: number | null;
  /** Texto cuando no hay dato (por defecto «—»). */
  sinDato?: string;
};

/** Margen de un local o grupo como etiqueta de color: +12,3 h verde, −4 h rojo, 0 h gris. */
export function EtiquetaMargen({ margen, sinDato = '—' }: Props) {
  const tono = tonoMargen(margen);
  const c = coloresMargen(tono);
  return (
    <View style={[styles.base, { backgroundColor: c.bg }]}>
      <Text style={[styles.texto, { color: c.text }]} numberOfLines={1}>
        {margen == null ? sinDato : fmtMargen(margen)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  base: {
    alignSelf: 'flex-end',
    borderRadius: radius.pill,
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xs,
  },
  texto: { fontSize: fontSizes[13], fontWeight: '700', fontVariant: ['tabular-nums'] },
});
