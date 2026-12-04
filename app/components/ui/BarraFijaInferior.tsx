import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, SPACING } from '../../constants/theme';

type Props = {
  children: ReactNode;
  /**
   * Suma el área segura inferior (hojas a pantalla completa). Dentro del layout global
   * no hace falta: el pie de la app ya la respeta y la barra queda justo encima.
   */
  conAreaSegura?: boolean;
};

/**
 * Barra de acción fija al pie. El padre la coloca FUERA del scroll para que no se vaya con el
 * contenido (móvil: botón principal siempre a mano).
 */
export function BarraFijaInferior({ children, conAreaSegura }: Props) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.barra, { paddingBottom: conAreaSegura ? Math.max(insets.bottom, SPACING.md) : SPACING.md }]}>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  barra: {
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.md,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
});
