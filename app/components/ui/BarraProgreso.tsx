import { StyleSheet, View } from 'react-native';
import { colors, radius, statusColors } from '../../constants/theme';

type Props = {
  /** De 0 a 1. Se limita a 100 %. */
  valor: number;
  /** Pinta la barra en rojo (por ejemplo, cuando se supera el máximo). */
  excedido?: boolean;
  accessibilityLabel?: string;
};

/** Barra fina de progreso. Pista gris, relleno en el color de acento o en rojo. */
export function BarraProgreso({ valor, excedido, accessibilityLabel }: Props) {
  const v = Number.isFinite(valor) ? Math.min(Math.max(valor, 0), 1) : 0;
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(v * 100) }}
      style={styles.pista}
    >
      <View
        style={[
          styles.relleno,
          { width: `${v * 100}%`, backgroundColor: excedido ? statusColors.danger.text : colors.accent },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  pista: { height: 8, borderRadius: radius.pill, backgroundColor: colors.border, overflow: 'hidden' },
  relleno: { height: '100%', borderRadius: radius.pill },
});
