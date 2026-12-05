import type { ReactNode } from 'react';
import { Modal, Pressable, Text, TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { colors } from '../../../constants/theme';
import { useBreakpoint } from '../../../hooks/useBreakpoint';
import { HojaPantallaCompleta } from '../../ui/HojaPantallaCompleta';
import { styles } from './facturaDetalleStyles';

type Props = {
  visible: boolean;
  titulo: string;
  onCerrar: () => void;
  /** Acción principal: fija al pie en móvil, bajo el contenido en la ventana de escritorio y tablet. */
  pie?: ReactNode;
  children: ReactNode;
};

/**
 * Ventana de la ficha de factura: hoja a pantalla completa en móvil (con el botón principal fijo
 * abajo) y ventana centrada en tablet y escritorio.
 */
export function FacturaDetalleModal({ visible, titulo, onCerrar, pie, children }: Props) {
  const { isPhone } = useBreakpoint();

  if (isPhone) {
    return (
      <HojaPantallaCompleta visible={visible} titulo={titulo} onCerrar={onCerrar} pie={pie}>
        {children}
      </HojaPantallaCompleta>
    );
  }

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCerrar}>
      <Pressable style={styles.modalOverlay} onPress={onCerrar}>
        <Pressable style={styles.modalContent} onPress={(e) => e.stopPropagation()}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle} accessibilityRole="header">{titulo}</Text>
            <TouchableOpacity
              onPress={onCerrar}
              accessibilityRole="button"
              accessibilityLabel={`Cerrar ${titulo.toLowerCase()}`}
              hitSlop={8}
            >
              <MaterialIcons name="close" size={22} color={colors.textPrimary} />
            </TouchableOpacity>
          </View>
          {children}
          {pie ? <View style={{ marginTop: 12, alignItems: 'flex-start' }}>{pie}</View> : null}
        </Pressable>
      </Pressable>
    </Modal>
  );
}
