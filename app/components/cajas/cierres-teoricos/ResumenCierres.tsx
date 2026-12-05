import { StyleSheet, Text, View } from 'react-native';
import { colors, fontSizes, SPACING } from '../../../constants/theme';
import { Tarjeta } from '../../ui/Tarjeta';
import { enteroEs, fechaHoraEs, importeEs } from './modelo';

type Props = {
  totalFacturado: number;
  registros: number;
  /** `updatedAt` más reciente de lo cargado (ISO), o null. */
  ultimaActualizacionIso: string | null;
  /** Rango pedido, ya en formato español (p. ej. «01/10/2026 – 31/12/2026»). */
  rangoTexto: string;
};

/** Tres tarjetas: lo facturado, cuántos cierres se ven y cuándo se actualizó el dato más reciente. */
export function ResumenCierres({ totalFacturado, registros, ultimaActualizacionIso, rangoTexto }: Props) {
  return (
    <View style={styles.fila}>
      <Tarjeta elevada style={styles.tarjeta}>
        <Text style={styles.etiqueta}>Total facturado</Text>
        <Text style={styles.valor} accessibilityLabel={`Total facturado ${importeEs(totalFacturado)}`}>
          {importeEs(totalFacturado)}
        </Text>
        <Text style={styles.nota}>Suma de los cierres que se ven con los filtros</Text>
      </Tarjeta>

      <Tarjeta elevada style={styles.tarjeta}>
        <Text style={styles.etiqueta}>Registros</Text>
        <Text style={styles.valor}>{enteroEs(registros)}</Text>
        <Text style={styles.nota}>Del {rangoTexto}</Text>
      </Tarjeta>

      <Tarjeta elevada style={styles.tarjeta}>
        <Text style={styles.etiqueta}>Última actualización</Text>
        <Text style={styles.valor}>{ultimaActualizacionIso ? fechaHoraEs(ultimaActualizacionIso) : '—'}</Text>
        <Text style={styles.nota}>Dato más reciente cargado desde Ágora</Text>
      </Tarjeta>
    </View>
  );
}

const styles = StyleSheet.create({
  fila: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.md },
  tarjeta: { flexGrow: 1, flexBasis: 220, minWidth: 200, gap: SPACING.xs },
  etiqueta: { fontSize: fontSizes[13], fontWeight: '600', color: colors.textSecondary },
  valor: { fontSize: fontSizes[24], fontWeight: '700', color: colors.textStrong, fontVariant: ['tabular-nums'] },
  nota: { fontSize: fontSizes[13], color: colors.textSecondary },
});
