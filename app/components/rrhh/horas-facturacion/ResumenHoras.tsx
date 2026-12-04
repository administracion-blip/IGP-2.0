import { StyleSheet, Text, View } from 'react-native';
import { useBreakpoint } from '../../../hooks/useBreakpoint';
import { colors, fontSizes, statusColors, SPACING } from '../../../constants/theme';
import { Tarjeta } from '../../ui/Tarjeta';
import { coloresMargen } from './EtiquetaMargen';
import { fmtEur, fmtHoras, fmtMargen, textoMargen, tonoMargen, type ResumenMargen } from './modelo';

type Props = {
  resumen: ResumenMargen;
};

/**
 * Escritorio y tablet: tres tarjetas (horas posibles, horas en el cuadrante y margen).
 * Móvil: una sola tarjeta con el margen arriba. Los tres números cuentan los mismos locales.
 */
export function ResumenHoras({ resumen }: Props) {
  const { isPhone } = useBreakpoint();
  const tono = tonoMargen(resumen.margen);
  const colorMargen = coloresMargen(tono).text;
  const hayDatos = resumen.nLocalesEnMargen > 0;
  const textoFuera = resumen.horasFueraDelMargen > 0
    ? `+ ${fmtHoras(resumen.horasFueraDelMargen)} de locales sin configurar (no entran en el margen)`
    : null;

  if (isPhone) {
    return (
      <Tarjeta elevada style={styles.tarjetaUna}>
        <Text style={styles.etiqueta}>Margen</Text>
        <Text style={[styles.valor, { color: colorMargen }]}>{fmtMargen(resumen.margen)}</Text>
        <Text style={[styles.nota, tono !== 'sin_dato' && { color: colorMargen, fontWeight: '600' }]}>
          {textoMargen(resumen.margen)}
        </Text>
        <View style={styles.separador} />
        <View style={styles.linea}>
          <Text style={styles.lineaEtiqueta}>Horas posibles</Text>
          <Text style={styles.lineaValor}>{fmtHoras(resumen.horasPosibles)}</Text>
        </View>
        <View style={styles.linea}>
          <Text style={styles.lineaEtiqueta}>Horas en el cuadrante</Text>
          <Text style={styles.lineaValor}>{fmtHoras(resumen.horasCuadrante)}</Text>
        </View>
        <Text style={styles.nota}>
          {hayDatos ? `Con ${fmtEur(resumen.facturadoComparativa)} de facturación del año pasado` : 'Aún sin locales con datos'}
        </Text>
        {textoFuera ? <Text style={styles.notaAviso}>{textoFuera}</Text> : null}
      </Tarjeta>
    );
  }

  return (
    <View style={styles.fila}>
      <Tarjeta elevada style={styles.tarjeta}>
        <Text style={styles.etiqueta}>Horas posibles</Text>
        <Text style={styles.valor}>{fmtHoras(resumen.horasPosibles)}</Text>
        <Text style={styles.nota}>
          {hayDatos ? `Con ${fmtEur(resumen.facturadoComparativa)} de facturación del año pasado` : 'Aún sin locales con datos'}
        </Text>
      </Tarjeta>

      <Tarjeta elevada style={styles.tarjeta}>
        <Text style={styles.etiqueta}>Horas en el cuadrante</Text>
        <Text style={styles.valor}>{fmtHoras(resumen.horasCuadrante)}</Text>
        <Text style={styles.nota}>Turnos planificados en Factorial</Text>
        {textoFuera ? <Text style={styles.notaAviso}>{textoFuera}</Text> : null}
      </Tarjeta>

      <Tarjeta elevada style={styles.tarjeta}>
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
  tarjetaUna: { gap: SPACING.xs },
  etiqueta: { fontSize: fontSizes[13], fontWeight: '600', color: colors.textSecondary },
  valor: { fontSize: fontSizes[30], fontWeight: '700', color: colors.textStrong, fontVariant: ['tabular-nums'] },
  nota: { fontSize: fontSizes[13], color: colors.textSecondary },
  notaAviso: { fontSize: fontSizes[13], color: statusColors.warning.text, fontWeight: '600' },
  separador: { height: 1, backgroundColor: colors.border, marginVertical: SPACING.xs },
  linea: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: SPACING.md, minHeight: 28 },
  lineaEtiqueta: { flex: 1, fontSize: fontSizes[14], color: colors.textSecondary },
  lineaValor: { fontSize: fontSizes[16], fontWeight: '700', color: colors.textStrong, fontVariant: ['tabular-nums'] },
});
