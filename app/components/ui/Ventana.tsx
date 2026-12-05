import type { ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { colors, fontSizes, radius, shadow, typography, SPACING } from '../../constants/theme';

type Props = {
  visible: boolean;
  /** Pulsar fuera o Escape. Pásalo vacío mientras se guarda para que no se cierre a medias. */
  onCerrar: () => void;
  titulo: string;
  subtitulo?: string;
  children: ReactNode;
  /** Botones al pie, ya alineados a la derecha. */
  pie: ReactNode;
  /** Ancho máximo de la ventana. 420 por defecto; los formularios largos usan más. */
  ancho?: number;
  /** El cuerpo hace scroll si no cabe. Sin esto, el cuerpo se queda como está. */
  desplazable?: boolean;
  /**
   * Si pulsar fuera del cuadro cierra la ventana (por defecto sí). Ponlo a `false`
   * en formularios donde un toque perdido haría perder lo escrito: seguirá
   * cerrándose con Escape y con los botones del pie.
   */
  cierraAlTocarFuera?: boolean;
};

/** Ventana centrada con velo oscuro: diálogos de Cierres teóricos, Banca y los que vengan. */
export function Ventana({
  visible,
  onCerrar,
  titulo,
  subtitulo,
  children,
  pie,
  ancho = 420,
  desplazable = false,
  cierraAlTocarFuera = true,
}: Props) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCerrar}>
      {/* El velo cierra al pulsar fuera, pero no es una parada del teclado: se cierra con Escape. */}
      <Pressable
        style={styles.velo}
        onPress={cierraAlTocarFuera ? onCerrar : undefined}
        focusable={false}
        accessible={false}
      >
        <Pressable
          style={[styles.ventana, { maxWidth: ancho }]}
          onPress={(e) => e.stopPropagation()}
          accessibilityViewIsModal
          accessibilityLabel={titulo}
        >
          <Text style={styles.titulo} accessibilityRole="header">{titulo}</Text>
          {subtitulo ? <Text style={styles.subtitulo}>{subtitulo}</Text> : null}
          {desplazable ? (
            <ScrollView
              style={styles.scroll}
              contentContainerStyle={styles.cuerpo}
              keyboardShouldPersistTaps="handled"
            >
              {children}
            </ScrollView>
          ) : (
            <View style={styles.cuerpo}>{children}</View>
          )}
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
    maxHeight: '92%',
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    padding: SPACING.xl,
    gap: SPACING.sm,
    ...shadow.card,
  },
  titulo: { ...typography.titulo, color: colors.textStrong },
  subtitulo: { fontSize: fontSizes[13], color: colors.textSecondary },
  scroll: { flexShrink: 1, minHeight: 0 },
  cuerpo: { gap: SPACING.sm, flexShrink: 1 },
  pie: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.md, justifyContent: 'flex-end', marginTop: SPACING.sm },
});
