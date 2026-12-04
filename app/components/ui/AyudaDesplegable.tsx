import { useRef, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View, Platform, useWindowDimensions } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { colors, fontFamily, fontSizes, radius, SPACING, statusColors } from '../../constants/theme';
import { MIN_TOUCH } from '../../constants/layout';
import { useBreakpoint } from '../../hooks/useBreakpoint';

type Props = {
  /** `aviso`: triángulo ámbar. `info`: «i» para explicaciones. */
  tipo?: 'aviso' | 'info';
  textos: string | string[];
  titulo?: string;
  size?: number;
  accessibilityLabel?: string;
};

const ANCHO_MAX = 300;
const MARGEN = 8;

/**
 * Icono pequeño que despliega un texto al pulsarlo. La burbuja va en un `Modal`
 * transparente para quedar siempre por encima de tablas y paneles.
 */
export function AyudaDesplegable({ tipo = 'info', textos, titulo, size = 16, accessibilityLabel }: Props) {
  const ref = useRef<View>(null);
  const { width, height } = useWindowDimensions();
  const { isPhone } = useBreakpoint();
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number; ancho: number } | null>(null);
  const lista = (Array.isArray(textos) ? textos : [textos]).filter((t) => t && t.trim());
  if (lista.length === 0) return null;

  const esAviso = tipo === 'aviso';
  const colorIcono = esAviso ? statusColors.warning.text : colors.textMuted;

  const abrir = () => {
    const ancho = Math.min(ANCHO_MAX, width - MARGEN * 2);
    const node = ref.current;
    if (!node) return;
    node.measureInWindow((x, y, w, h) => {
      const left = Math.max(MARGEN, Math.min(x + w / 2 - ancho / 2, width - ancho - MARGEN));
      const abajo = y + h + 6;
      if (abajo > height - 140) setPos({ left, bottom: height - y + 6, ancho });
      else setPos({ left, top: abajo, ancho });
    });
  };

  return (
    <>
      <Pressable
        ref={ref}
        onPress={abrir}
        hitSlop={10}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? (esAviso ? 'Ver avisos' : 'Más información')}
        style={[styles.trigger, isPhone && styles.triggerPhone]}
      >
        <MaterialIcons name={esAviso ? 'warning-amber' : 'info-outline'} size={size} color={colorIcono} />
      </Pressable>
      {pos ? (
        <Modal visible transparent animationType="fade" onRequestClose={() => setPos(null)}>
          <Pressable style={styles.overlay} onPress={() => setPos(null)}>
            <View
              style={[
                styles.burbuja,
                esAviso ? styles.burbujaAviso : styles.burbujaInfo,
                { left: pos.left, width: pos.ancho, top: pos.top, bottom: pos.bottom },
              ]}
            >
              {titulo ? <Text style={[styles.titulo, esAviso && styles.tituloAviso]}>{titulo}</Text> : null}
              {lista.map((t, i) => (
                <Text key={i} style={[styles.texto, esAviso && styles.textoAviso]}>
                  {lista.length > 1 ? `• ${t}` : t}
                </Text>
              ))}
            </View>
          </Pressable>
        </Modal>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  trigger: { minWidth: 24, minHeight: 24, alignItems: 'center', justifyContent: 'center' },
  triggerPhone: { minWidth: MIN_TOUCH, minHeight: MIN_TOUCH },
  overlay: { flex: 1 },
  burbuja: {
    position: 'absolute',
    borderWidth: 1,
    borderRadius: radius.sm,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    gap: SPACING.xs,
    ...(Platform.OS === 'web'
      ? ({ boxShadow: '0 8px 24px rgba(15,23,42,0.14)' } as object)
      : { elevation: 12 }),
  },
  burbujaAviso: { backgroundColor: '#fffbeb', borderColor: '#fcd34d' },
  burbujaInfo: { backgroundColor: colors.surface, borderColor: colors.border },
  titulo: { fontFamily: fontFamily.semibold, fontSize: fontSizes[12], color: colors.textStrong },
  tituloAviso: { color: '#92400e' },
  texto: { fontFamily: fontFamily.regular, fontSize: fontSizes[12], lineHeight: 17, color: colors.textPrimary },
  textoAviso: { color: '#78350f' },
});
