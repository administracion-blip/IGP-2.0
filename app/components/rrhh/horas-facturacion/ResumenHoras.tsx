import { StyleSheet, Text, View } from 'react-native';
import { colors, fontSizes, statusColors, SPACING } from '../../../constants/theme';
import { Tarjeta } from '../../ui/Tarjeta';
import { coloresMargen } from './EtiquetaMargen';
import { fmtEur, fmtHoras, fmtMargen, textoMargen, tonoMargen, type ResumenMargen } from './modelo';

type Props = {
  resumen: ResumenMargen;
};

/** Tres tarjetas: horas posibles, horas en el cuadrante y margen. Los tres cuentan los mismos locales. */
export function ResumenHoras({ resumen }: Props) {
  const tono = tonoMargen(resumen.margen);
  const colorMargen = coloresMargen(tono).text;
  const hayDatos = resumen.nLocalesEnMargen > 0;

  return (
    <View style={styles.fila}>
      <Tarjeta style={styles.tarjeta}>
        <Text style={styles.etiqueta}>Horas posibles</Text>
        <Text style={styles.valor}>{fmtHoras(resumen.horasPosibles)}</Text>
        <Text style={styles.nota}>
          {hayDatos ? `Con ${fmtEur(resumen.facturadoComparativa)} de facturación del año pasado` : 'Aún sin locales con datos'}
        </Text>
      </Tarjeta>

      <Tarjeta style={styles.tarjeta}>
        <Text style={styles.etiqueta}>Horas en el cuadrante</Text>
        <Text style={styles.valor}>{fmtHoras(resumen.horasCuadrante)}</Text>
        <Text style={styles.nota}>Turnos planificados en Factorial</Text>
        {resumen.horasFueraDelMargen > 0 ? (
          <Text style={styles.notaAviso}>
            {`+ ${fmtHoras(resumen.horasFueraDelMargen)} de locales sin configurar (no entran en el margen)`}
          </Text>
        ) : null}
      </Tarjeta>

      <Tarjeta style={styles.tarjeta}>
        <Text style={styles.etiqueta}>Margen</Text>
        <Text style={[styles.valor, { color: colorMargen }]}>{fmtMargen(resumen.margen)}</Text>
        <Text style={[styles.nota, tono !== 'sin_dato' && { color: colorMargen, fontWeight: '600' }]}>
          {textoMargen(resumen.margen)}
        </Text>
      </Tarjeta>
    </View>
  );
}

const styles = StyleSheet.create({
  fila: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.md },
  tarjeta: { flexGrow: 1, flexBasis: 220, minWidth: 200, gap: SPACING.xs },
  etiqueta: { fontSize: fontSizes[13], fontWeight: '600', color: colors.textSecondary },
  valor: { fontSize: fontSizes[30], fontWeight: '700', color: colors.textStrong, fontVariant: ['tabular-nums'] },
  nota: { fontSize: fontSizes[13], color: colors.textSecondary },
  notaAviso: { fontSize: fontSizes[13], color: statusColors.warning.text, fontWeight: '600' },
});
