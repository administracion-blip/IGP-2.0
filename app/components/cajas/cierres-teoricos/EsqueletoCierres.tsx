import { StyleSheet, View } from 'react-native';
import { useBreakpoint } from '../../../hooks/useBreakpoint';
import { SPACING } from '../../../constants/theme';
import { Skeleton } from '../../ui/Skeleton';
import { Tarjeta } from '../../ui/Tarjeta';

type Props = {
  /** Etiqueta para lectores de pantalla. */
  etiqueta?: string;
};

/**
 * Esqueleto con la forma de la pantalla mientras llegan los datos: tarjetas de resumen y la
 * tabla (escritorio y tablet) o la lista de tarjetas (móvil). No aparece en el refresco
 * silencioso de cada minuto.
 */
export function EsqueletoCierres({ etiqueta = 'Cargando cierres…' }: Props) {
  const { isPhone } = useBreakpoint();
  return (
    <View style={styles.bloque} accessible accessibilityLabel={etiqueta} accessibilityLiveRegion="polite">
      <View style={styles.fila}>
        {Array.from({ length: 4 }).map((_, i) => (
          <Tarjeta
            key={i}
            elevada
            style={[styles.tarjeta, isPhone ? (i === 0 || i === 3 ? styles.ancha : styles.media) : styles.resumen]}
          >
            <Skeleton ancho="45%" alto={14} />
            <Skeleton ancho="60%" alto={isPhone ? 22 : 32} />
            <Skeleton ancho="80%" alto={14} />
          </Tarjeta>
        ))}
      </View>

      {isPhone ? (
        Array.from({ length: 4 }).map((_, i) => (
          <Tarjeta key={i} elevada style={styles.tarjeta}>
            <Skeleton ancho="55%" alto={18} />
            <Skeleton ancho="75%" alto={14} />
          </Tarjeta>
        ))
      ) : (
        <Tarjeta elevada style={styles.tarjeta}>
          <Skeleton ancho="20%" alto={16} />
          <Skeleton alto={40} />
          {Array.from({ length: 6 }).map((_, i) => (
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
  media: { flexGrow: 1, flexBasis: 140, minWidth: 140 },
  ancha: { flexGrow: 1, flexBasis: '100%' },
});
