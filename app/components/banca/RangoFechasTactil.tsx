/**
 * Rango de fechas Desde / Hasta para móvil y tablet: dos `InputFecha` de formulario
 * con etiqueta, de 44 px de alto y letra de 16 px (por debajo, Safari en iPhone amplía la
 * página al enfocar el campo). Es el mismo patrón que los filtros de Cierres en hoja.
 * En escritorio se sigue usando `RangoFechas`.
 */

import { StyleSheet, Text, View } from 'react-native';
import { colors, fontSizes, MIN_TOUCH, SPACING } from '../../constants/theme';
import { InputFecha } from '../InputFecha';

type Props = {
  desdeIso: string;
  hastaIso: string;
  onChangeDesde: (iso: string) => void;
  onChangeHasta: (iso: string) => void;
  etiquetaDesde?: string;
  etiquetaHasta?: string;
};

export function RangoFechasTactil({
  desdeIso,
  hastaIso,
  onChangeDesde,
  onChangeHasta,
  etiquetaDesde = 'Desde',
  etiquetaHasta = 'Hasta',
}: Props) {
  return (
    <View style={styles.fila}>
      <View style={styles.campo}>
        <Text style={styles.etiqueta}>{etiquetaDesde}</Text>
        <InputFecha valueIso={desdeIso} onChangeIso={onChangeDesde} placeholder="dd/mm/aaaa" style={styles.fecha} />
      </View>
      <View style={styles.campo}>
        <Text style={styles.etiqueta}>{etiquetaHasta}</Text>
        <InputFecha valueIso={hastaIso} onChangeIso={onChangeHasta} placeholder="dd/mm/aaaa" style={styles.fecha} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fila: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm, width: '100%' },
  campo: { flexGrow: 1, flexBasis: 150, minWidth: 140, gap: SPACING.xs },
  etiqueta: { fontSize: fontSizes[13], fontWeight: '600', color: colors.textSecondary },
  fecha: { fontSize: fontSizes[16], minHeight: MIN_TOUCH, paddingHorizontal: SPACING.sm },
});
