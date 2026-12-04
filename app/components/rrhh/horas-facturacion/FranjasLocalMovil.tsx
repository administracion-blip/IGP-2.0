import { StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { colors, escalaFranjas, fontSizes, radius, statusColors, SPACING } from '../../../constants/theme';
import {
  etiquetaDiaSemanaFecha,
  fmtEur,
  fmtHoras,
  formatFecha,
  maximoHorasFranjas,
  tonoCalor,
  type ResultadoFranjasLocal,
} from './modelo';

type Props = {
  loc: ResultadoFranjasLocal;
  etiquetas: string[];
  rango: { from: string; to: string } | null;
};

/** Móvil: una tarjeta por día con sus franjas en dos columnas y el total del día en negrita. */
export function FranjasLocalMovil({ loc, etiquetas, rango }: Props) {
  const maximo = maximoHorasFranjas(loc);
  return (
    <View style={styles.local}>
      <View style={styles.localCabecera}>
        <Text style={styles.localNombre}>{loc.nombre}</Text>
        {loc.tieneAgora ? (
          <Text style={styles.localMeta}>
            {rango ? `${formatFecha(rango.from)} – ${formatFecha(rango.to)}` : ''}
            {loc.ratioPersonal != null ? ` · ${loc.ratioPersonal} % personal` : ''}
          </Text>
        ) : null}
      </View>

      {!loc.tieneAgora ? (
        <Text style={styles.aviso}>{loc.aviso ?? 'Sin datos'}</Text>
      ) : loc.dias.length === 0 ? (
        <Text style={styles.pista}>Sin datos para este local en el rango.</Text>
      ) : (
        <>
          {loc.dias.map((d) => (
            <View key={d.fecha} style={styles.dia}>
              <View style={styles.diaCabecera}>
                <Text style={styles.diaNombre}>{etiquetaDiaSemanaFecha(d.fecha)}</Text>
                <Text style={styles.diaTotal}>
                  <Text style={styles.diaTotalEtiqueta}>Total día  </Text>
                  {fmtHoras(d.totalHorasPosibles)}
                </Text>
              </View>
              <View style={styles.celdas}>
                {d.celdas.map((c, i) => {
                  const tono = tonoCalor(c.horasPosibles, maximo);
                  return (
                    <View
                      key={i}
                      style={[styles.celda, tono !== 'ninguno' && { backgroundColor: escalaFranjas[tono] }]}
                    >
                      <Text style={styles.franja} numberOfLines={2}>{etiquetas[i] ?? ''}</Text>
                      <Text style={styles.horas}>{fmtHoras(c.horasPosibles)}</Text>
                      <Text style={styles.venta}>{fmtEur(c.comparativa)}</Text>
                    </View>
                  );
                })}
              </View>
            </View>
          ))}
          {loc.aviso ? (
            <View style={styles.avisoFila}>
              <MaterialIcons name="warning-amber" size={16} color={statusColors.warning.text} />
              <Text style={styles.aviso}>{loc.aviso}</Text>
            </View>
          ) : null}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  local: { gap: SPACING.sm },
  localCabecera: { gap: 2 },
  localNombre: { fontSize: fontSizes[16], fontWeight: '700', color: colors.textStrong },
  localMeta: { fontSize: fontSizes[12], color: colors.textSecondary, fontVariant: ['tabular-nums'] },
  pista: { fontSize: fontSizes[13], color: colors.textSecondary },
  avisoFila: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs },
  aviso: { flex: 1, fontSize: fontSizes[13], color: statusColors.warning.text },
  dia: {
    gap: SPACING.sm,
    padding: SPACING.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
  },
  diaCabecera: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: SPACING.sm },
  diaNombre: { flex: 1, fontSize: fontSizes[14], fontWeight: '700', color: colors.textStrong },
  diaTotal: { fontSize: fontSizes[16], fontWeight: '700', color: colors.textStrong, fontVariant: ['tabular-nums'] },
  diaTotalEtiqueta: { fontSize: fontSizes[12], fontWeight: '600', color: colors.textSecondary },
  celdas: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
  celda: {
    flexGrow: 1,
    flexBasis: '45%',
    minWidth: 120,
    gap: 2,
    padding: SPACING.sm,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  franja: { fontSize: fontSizes[12], fontWeight: '600', color: colors.textSecondary },
  horas: { fontSize: fontSizes[16], fontWeight: '600', color: colors.textStrong, fontVariant: ['tabular-nums'] },
  venta: { fontSize: fontSizes[12], color: colors.textSecondary, fontVariant: ['tabular-nums'] },
});
