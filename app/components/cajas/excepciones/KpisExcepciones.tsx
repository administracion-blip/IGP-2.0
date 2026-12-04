import { View, Text, Pressable, StyleSheet } from 'react-native';
import { useBreakpoint } from '../../../hooks/useBreakpoint';
import type { ControlExcepcionesModel } from '../../../hooks/useControlExcepciones';
import { colors, fontSizes, radius, SPACING } from '../../../constants/theme';
import { Boton } from '../../ui/Boton';
import { TYPE_COLOR, TYPE_LABEL, formatMoneda, type ExceptionType } from './modelo';

const TIPOS: ExceptionType[] = ['invitacion', 'promocion', 'descuento', 'anulacion', 'consumo'];

export function KpisExcepciones({ model, denso = false }: { model: ControlExcepcionesModel; denso?: boolean }) {
  const { isDesktop, isTablet } = useBreakpoint();
  const { kpis, filtroTipo, toggleTipo, setFiltroTipo, setCurrentPage } = model;
  const base = isDesktop ? '18%' : isTablet ? '31%' : '47%';

  return (
    <View style={[styles.bloque, denso && styles.bloqueDenso]}>
      <View style={styles.fila}>
        {TIPOS.map((t) => {
          const k = kpis[t];
          const color = TYPE_COLOR[t];
          const activa = filtroTipo.has(t);
          return (
            <Pressable
              key={t}
              onPress={() => toggleTipo(t)}
              accessibilityRole="button"
              accessibilityState={{ selected: activa }}
              accessibilityLabel={`${TYPE_LABEL[t]}, ${formatMoneda(k.total)}, ${k.count} registros`}
              style={[styles.tarjeta, denso ? styles.tarjetaDensa : { flexBasis: base }, activa && styles.tarjetaActiva]}
            >
              <View style={styles.cabecera}>
                <View style={[styles.punto, { backgroundColor: color.text }]} />
                <Text style={styles.etiqueta}>{TYPE_LABEL[t]}</Text>
              </View>
              <Text style={[styles.importe, denso && styles.importeDenso, { color: color.text }]}>{formatMoneda(k.total)}</Text>
              <Text style={styles.cuenta}>
                {k.count} {k.count === 1 ? 'registro' : 'registros'}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {filtroTipo.size > 0 ? (
        <Boton
          titulo="Quitar filtro"
          variante="texto"
          onPress={() => { setFiltroTipo(new Set()); setCurrentPage(1); }}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  bloque: { gap: SPACING.sm },
  bloqueDenso: { flex: 1, minWidth: 280 },
  fila: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
  tarjeta: {
    flexGrow: 1,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    paddingVertical: SPACING.md,
    paddingHorizontal: SPACING.md,
    gap: 2,
    minWidth: 140,
  },
  tarjetaActiva: { borderColor: colors.accent, borderWidth: 2 },
  tarjetaDensa: {
    flexGrow: 1,
    flexBasis: 132,
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.sm,
    minWidth: 132,
    backgroundColor: colors.bg,
  },
  importeDenso: { fontSize: fontSizes[16] },
  cabecera: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  punto: { width: 8, height: 8, borderRadius: 4 },
  etiqueta: { fontSize: fontSizes[12], color: colors.textSecondary, fontWeight: '600' },
  importe: { fontSize: fontSizes[20], fontWeight: '700', fontVariant: ['tabular-nums'] },
  cuenta: { fontSize: fontSizes[12], color: colors.textSecondary },
});
