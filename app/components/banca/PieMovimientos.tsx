/**
 * Pie de la vista «Movimientos»: cuántos movimientos hay en pantalla, totales de
 * cargos, abonos y neto, y el botón «Cargar más movimientos» (paginación por cursor).
 * Mismo aspecto y comportamiento que tenía en la pantalla (checkpoint B: solo trocear).
 */

import { ActivityIndicator, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { MIN_TOUCH } from '../../constants/layout';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { formatMoneda } from '../../utils/facturacion';

type Props = {
  cantidad: number;
  totales: { cargos: number; abonos: number; neto: number };
  /** Cursor de la siguiente página; vacío si no hay más. */
  cursor: string;
  masCargando: boolean;
  hayFiltro: boolean;
  onCargarMas: () => void;
};

export function PieMovimientos({ cantidad, totales, cursor, masCargando, hayFiltro, onCargarMas }: Props) {
  const { isCompact, shouldStackToolbar } = useBreakpoint();
  return (
    <View style={[styles.pie, shouldStackToolbar && styles.pieApilado]}>
      <View style={styles.pieTotales}>
        <Text style={styles.pieTexto}>{cantidad} movimiento(s) en pantalla</Text>
        <Text style={styles.pieSeparador}>·</Text>
        <Text style={styles.pieEtiqueta}>Cargos</Text>
        <Text style={[styles.pieImporte, styles.importeCargo]}>{formatMoneda(-totales.cargos)}</Text>
        <Text style={styles.pieSeparador}>·</Text>
        <Text style={styles.pieEtiqueta}>Abonos</Text>
        <Text style={[styles.pieImporte, styles.importeAbono]}>{formatMoneda(totales.abonos)}</Text>
        <Text style={styles.pieSeparador}>·</Text>
        <Text style={styles.pieEtiqueta}>Neto</Text>
        <Text
          style={[styles.pieImporte, totales.neto < 0 ? styles.importeCargo : styles.importeAbono]}
        >
          {formatMoneda(totales.neto)}
        </Text>
      </View>
      {cursor ? (
        <TouchableOpacity
          style={[styles.btnMas, isCompact && styles.btnMasComodo]}
          onPress={onCargarMas}
          disabled={masCargando}
        >
          {masCargando ? (
            <ActivityIndicator size="small" color="#0ea5e9" />
          ) : (
            <MaterialIcons name="expand-more" size={16} color="#0ea5e9" />
          )}
          <Text style={styles.btnMasTexto}>
            {masCargando ? 'Cargando…' : 'Cargar más movimientos'}
          </Text>
        </TouchableOpacity>
      ) : (
        <Text style={styles.pieNota}>
          {hayFiltro && cantidad > 0 ? 'No hay más movimientos con estos filtros.' : ''}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  pie: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginHorizontal: 10,
    marginBottom: 10,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    flexWrap: 'wrap',
  },
  pieApilado: { flexDirection: 'column', alignItems: 'stretch' },
  pieTotales: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  pieTexto: { fontSize: 11, color: '#64748b', fontWeight: '600' },
  pieEtiqueta: {
    fontSize: 10,
    color: '#94a3b8',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    fontWeight: '600',
  },
  pieImporte: { fontSize: 12, fontWeight: '700' },
  importeCargo: { color: '#dc2626' },
  importeAbono: { color: '#16a34a' },
  pieSeparador: { fontSize: 11, color: '#cbd5e1' },
  pieNota: { fontSize: 10, color: '#94a3b8' },
  btnMas: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: '#f0f9ff',
    borderWidth: 1,
    borderColor: '#bae6fd',
    ...(Platform.OS === 'web' ? ({ cursor: 'pointer' } as object) : null),
  },
  btnMasComodo: { minHeight: MIN_TOUCH },
  btnMasTexto: { fontSize: 11, fontWeight: '700', color: '#0369a1' },
});
