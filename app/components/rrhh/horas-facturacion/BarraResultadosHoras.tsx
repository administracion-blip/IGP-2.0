import { StyleSheet, Text, View } from 'react-native';
import { colors, fontSizes, SPACING } from '../../../constants/theme';
import { MensajeHoras } from './MensajeHoras';
import { formatFecha } from './modelo';

type Props = {
  /** Rango con el que se calculó (no el del filtro, que puede haber cambiado después). */
  from: string;
  to: string;
  nLocales: number;
  fechasCambiadas: boolean;
};

/** Rango y nº de locales del último cálculo, con aviso si las fechas del filtro ya son otras. */
export function BarraResultadosHoras({ from, to, nLocales, fechasCambiadas }: Props) {
  return (
    <View style={styles.bloque}>
      <Text style={styles.rango}>
        {formatFecha(from)} – {formatFecha(to)} · {nLocales} {nLocales === 1 ? 'local' : 'locales'}
      </Text>
      {fechasCambiadas ? <MensajeHoras tono="info">Las fechas han cambiado: pulsa Calcular.</MensajeHoras> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  bloque: { gap: SPACING.sm },
  rango: { fontSize: fontSizes[14], fontWeight: '600', color: colors.textSecondary, fontVariant: ['tabular-nums'] },
});
