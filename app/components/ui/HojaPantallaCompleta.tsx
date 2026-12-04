import type { ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, fontSizes, MIN_TOUCH, SPACING } from '../../constants/theme';
import { BarraFijaInferior } from './BarraFijaInferior';

type Props = {
  visible: boolean;
  titulo: string;
  onCerrar: () => void;
  children: ReactNode;
  /** Acción principal fija al pie (p. ej. el botón Calcular). */
  pie?: ReactNode;
};

/** Hoja a pantalla completa para móvil: cabecera con cerrar, cuerpo con scroll y pie fijo opcional. */
export function HojaPantallaCompleta({ visible, titulo, onCerrar, children, pie }: Props) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onCerrar}>
      <View style={[styles.hoja, { paddingTop: insets.top + SPACING.sm }]} accessibilityViewIsModal>
        <View style={styles.cabecera}>
          <Text style={styles.titulo} accessibilityRole="header">{titulo}</Text>
          <Pressable
            onPress={onCerrar}
            accessibilityRole="button"
            accessibilityLabel={`Cerrar ${titulo.toLowerCase()}`}
            style={styles.cerrar}
          >
            <MaterialIcons name="close" size={22} color={colors.textStrong} />
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={styles.cuerpo} keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
        {pie ? <BarraFijaInferior conAreaSegura>{pie}</BarraFijaInferior> : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  hoja: { flex: 1, backgroundColor: colors.bg },
  cabecera: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.lg,
    minHeight: MIN_TOUCH,
  },
  titulo: { fontSize: fontSizes[18], fontWeight: '700', color: colors.textStrong },
  cerrar: { width: MIN_TOUCH, height: MIN_TOUCH, alignItems: 'center', justifyContent: 'center' },
  cuerpo: { padding: SPACING.lg, gap: SPACING.lg, paddingBottom: SPACING.xl },
});
