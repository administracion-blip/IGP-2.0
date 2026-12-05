import { StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { colors, fontSizes, SPACING } from '../../../constants/theme';
import { Boton } from '../../ui/Boton';

type Props = {
  pagina: number;
  totalPaginas: number;
  onCambiar: (pagina: number) => void;
};

/** Anterior / Siguiente con «Página X de Y». */
export function PaginacionCierres({ pagina, totalPaginas, onCambiar }: Props) {
  return (
    <View style={styles.fila}>
      <Boton
        titulo="Anterior"
        variante="secundario"
        disabled={pagina <= 1}
        onPress={() => onCambiar(Math.max(1, pagina - 1))}
        icono={<MaterialIcons name="chevron-left" size={18} color={colors.textStrong} />}
      />
      <Text style={styles.pagina}>Página {pagina} de {totalPaginas}</Text>
      <Boton
        titulo="Siguiente"
        variante="secundario"
        disabled={pagina >= totalPaginas}
        onPress={() => onCambiar(Math.min(totalPaginas, pagina + 1))}
        icono={<MaterialIcons name="chevron-right" size={18} color={colors.textStrong} />}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  fila: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap', gap: SPACING.sm },
  pagina: { fontSize: fontSizes[13], color: colors.textPrimary, fontVariant: ['tabular-nums'] },
});
