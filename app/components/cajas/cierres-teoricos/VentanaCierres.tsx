import type { ReactNode } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, fontSizes, radius, shadow, typography, SPACING } from '../../../constants/theme';

type Props = {
  visible: boolean;
  /** Pulsar fuera o Escape. Pásalo vacío mientras se guarda para que no se cierre a medias. */
  onCerrar: () => void;
  titulo: string;
  subtitulo?: string;
  children: ReactNode;
  /** Botones al pie, ya alineados a la derecha. */
  pie: ReactNode;
};

/** Ventana centrada con velo oscuro, común a Sincronizar, Añadir/Editar y Borrar. */
export function VentanaCierres({ visible, onCerrar, titulo, subtitulo, children, pie }: Props) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCerrar}>
      {/* El velo cierra al pulsar fuera, pero no es una parada del teclado: se cierra con Escape. */}
      <Pressable style={styles.velo} onPress={onCerrar} focusable={false} accessible={false}>
        <Pressable
          style={styles.ventana}
          onPress={(e) => e.stopPropagation()}
          accessibilityViewIsModal
          accessibilityLabel={titulo}
        >
          <Text style={styles.titulo} accessibilityRole="header">{titulo}</Text>
          {subtitulo ? <Text style={styles.subtitulo}>{subtitulo}</Text> : null}
          <View style={styles.cuerpo}>{children}</View>
          <View style={styles.pie}>{pie}</View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  velo: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'center', alignItems: 'center', padding: SPACING.lg },
  ventana: {
    width: '100%',
    maxWidth: 420,
    maxHeight: '92%',
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    padding: SPACING.xl,
    gap: SPACING.sm,
    ...shadow.card,
  },
  titulo: { ...typography.titulo, color: colors.textStrong },
  subtitulo: { fontSize: fontSizes[13], color: colors.textSecondary },
  cuerpo: { gap: SPACING.sm, flexShrink: 1 },
  pie: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.md, justifyContent: 'flex-end', marginTop: SPACING.sm },
});
