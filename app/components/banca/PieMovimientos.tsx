/**
 * Pie de la vista «Movimientos»: cuántos movimientos hay en pantalla, totales de
 * cargos, abonos y neto, y el botón «Cargar más movimientos» (paginación por cursor).
 * Va dentro de la misma tarjeta que la tabla, bajo una línea separadora.
 */

import { StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { colors, fontFamily, fontSizes, statusColors, SPACING } from '../../constants/theme';
import { Boton } from '../ui/Boton';
import { formatMoneda } from '../../utils/facturacion';

type Props = {
  cantidad: number;
  totales: { cargos: number; abonos: number; neto: number };
  /** Cursor de la siguiente página; vacío si no hay más. */
  cursor: string;
  masCargando: boolean;
  hayFiltro: boolean;
  onCargarMas: () => void;
  /** Sin línea superior: cuando el pie va en su propia tarjeta (móvil). */
  sinBorde?: boolean;
};

export function PieMovimientos({ cantidad, totales, cursor, masCargando, hayFiltro, onCargarMas, sinBorde }: Props) {
  const { shouldStackToolbar } = useBreakpoint();
  return (
    <View style={[styles.pie, sinBorde && styles.pieSinBorde, shouldStackToolbar && styles.pieApilado]}>
      <View style={styles.pieTotales}>
        <Text style={styles.pieTexto}>{cantidad} movimiento(s) en pantalla</Text>
        <Dato etiqueta="Cargos" valor={formatMoneda(-totales.cargos)} cargo />
        <Dato etiqueta="Abonos" valor={formatMoneda(totales.abonos)} cargo={false} />
        <Dato etiqueta="Neto" valor={formatMoneda(totales.neto)} cargo={totales.neto < 0} />
      </View>
      {cursor ? (
        <Boton
          titulo={masCargando ? 'Cargando…' : 'Cargar más movimientos'}
          variante="secundario"
          onPress={onCargarMas}
          cargando={masCargando}
          disabled={masCargando}
          icono={<MaterialIcons name="expand-more" size={18} color={colors.textStrong} />}
        />
      ) : hayFiltro && cantidad > 0 ? (
        <Text style={styles.pieNota}>No hay más movimientos con estos filtros.</Text>
      ) : null}
    </View>
  );
}

function Dato({ etiqueta, valor, cargo }: { etiqueta: string; valor: string; cargo: boolean }) {
  return (
    <View style={styles.dato}>
      <Text style={styles.datoEtiqueta}>{etiqueta}</Text>
      <Text style={[styles.datoValor, { color: cargo ? statusColors.danger.text : statusColors.success.text }]}>
        {valor}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pie: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.md,
    flexWrap: 'wrap',
    paddingTop: SPACING.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  pieSinBorde: { paddingTop: 0, borderTopWidth: 0 },
  pieApilado: { flexDirection: 'column', alignItems: 'stretch' },
  pieTotales: { flexDirection: 'row', alignItems: 'center', gap: SPACING.lg, flexWrap: 'wrap' },
  pieTexto: { fontFamily: fontFamily.semibold, fontSize: fontSizes[12], color: colors.textSecondary },
  dato: { flexDirection: 'row', alignItems: 'baseline', gap: SPACING.sm },
  datoEtiqueta: {
    fontFamily: fontFamily.semibold,
    fontSize: fontSizes[12],
    color: colors.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  datoValor: {
    fontFamily: fontFamily.semibold,
    fontSize: fontSizes[14],
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  pieNota: { fontSize: fontSizes[12], color: colors.textSecondary },
});
