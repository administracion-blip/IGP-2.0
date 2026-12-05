import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { colors, fontSizes, radius, statusColors, SPACING } from '../../../constants/theme';
import { BarraProgreso } from '../../ui/BarraProgreso';
import { formatSyncSeconds } from './modelo';

type Props = {
  progreso: number;
  diaActual: number;
  diasTotales: number;
  segundosTranscurridos: number;
  segundosRestantes: number | null;
};

/** Aviso con el avance de la sincronización día a día. */
export function AvisoSincronizacion(p: Props) {
  const tiempo = p.segundosRestantes != null && p.segundosRestantes > 0
    ? `~${formatSyncSeconds(p.segundosRestantes)} restantes`
    : `${formatSyncSeconds(p.segundosTranscurridos)} transcurridos`;
  return (
    <View style={styles.aviso} accessibilityLiveRegion="polite">
      <ActivityIndicator size="small" color={statusColors.info.text} />
      <View style={styles.textos}>
        <Text style={styles.titulo}>Sincronizando con Ágora…</Text>
        <BarraProgreso valor={p.progreso / 100} accessibilityLabel="Progreso de la sincronización" />
        <Text style={styles.detalle}>
          {p.diaActual} / {p.diasTotales} días ({p.progreso}%) · {tiempo}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  aviso: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    padding: SPACING.md,
    borderRadius: radius.md,
    backgroundColor: statusColors.info.bg,
  },
  textos: { flex: 1, minWidth: 0, gap: SPACING.xs },
  titulo: { fontSize: fontSizes[14], fontWeight: '700', color: statusColors.info.text },
  detalle: { fontSize: fontSizes[13], color: colors.textPrimary, fontVariant: ['tabular-nums'] },
});
