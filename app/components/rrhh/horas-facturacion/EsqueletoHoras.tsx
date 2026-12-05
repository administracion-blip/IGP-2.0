import { StyleSheet, View } from 'react-native';
import { useBreakpoint } from '../../../hooks/useBreakpoint';
import { SPACING } from '../../../constants/theme';
import { Skeleton } from '../../ui/Skeleton';
import { Tarjeta } from '../../ui/Tarjeta';

type Props = {
  /** Etiqueta para lectores de pantalla. */
  etiqueta: string;
  /** Incluye también el bloque de filtros (carga inicial de locales). */
  conFiltros?: boolean;
};

/**
 * Esqueleto con la forma de la pantalla: rango, resumen (tres tarjetas o una en móvil),
 * agrupaciones en dos columnas y la tabla por local.
 */
export function EsqueletoHoras({ etiqueta, conFiltros }: Props) {
  const { isPhone } = useBreakpoint();
  return (
    <View
      style={styles.bloque}
      accessible
      accessibilityLabel={etiqueta}
      accessibilityLiveRegion="polite"
    >
      {conFiltros ? (
        <Tarjeta elevada style={styles.tarjeta}>
          <Skeleton ancho="30%" alto={14} />
          <Skeleton alto={44} />
        </Tarjeta>
      ) : null}

      <Skeleton ancho={isPhone ? '70%' : '28%'} alto={16} />

      <View style={styles.fila}>
        {Array.from({ length: isPhone ? 1 : 3 }).map((_, i) => (
          <Tarjeta key={i} elevada style={[styles.tarjeta, styles.resumen]}>
            <Skeleton ancho="45%" alto={14} />
            <Skeleton ancho="60%" alto={32} />
            <Skeleton ancho="80%" alto={14} />
          </Tarjeta>
        ))}
      </View>

      <View style={styles.fila}>
        {Array.from({ length: isPhone ? 2 : 4 }).map((_, i) => (
          <Tarjeta key={i} elevada style={[styles.tarjeta, isPhone ? styles.una : styles.dos]}>
            <Skeleton ancho="50%" alto={16} />
            <Skeleton ancho="70%" alto={14} />
            <Skeleton alto={8} radio={4} />
          </Tarjeta>
        ))}
      </View>

      {isPhone ? null : (
        <Tarjeta elevada style={styles.tarjeta}>
          <Skeleton ancho="15%" alto={16} />
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} alto={36} />
          ))}
        </Tarjeta>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  bloque: { gap: SPACING.md },
  fila: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.md },
  tarjeta: { gap: SPACING.sm },
  resumen: { flexGrow: 1, flexBasis: 220, minWidth: 200 },
  dos: { flexGrow: 1, flexBasis: '48%', minWidth: 260 },
  una: { flexGrow: 1, flexBasis: '100%' },
});
