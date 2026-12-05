import type { ComponentProps } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { fontSizes, radius, statusColors, MIN_TOUCH, SPACING } from '../../../constants/theme';

type IconName = ComponentProps<typeof MaterialIcons>['name'];
type Tono = 'danger' | 'warning' | 'info' | 'success';

const ICONO: Record<Tono, IconName> = {
  danger: 'error-outline',
  warning: 'warning-amber',
  info: 'info-outline',
  success: 'check-circle-outline',
};

type Props = {
  tono: Tono;
  children: string;
  accion?: { titulo: string; onPress: () => void; accessibilityLabel?: string };
  /** Una sola línea con puntos suspensivos (móvil). Un lector de pantalla lee el texto completo. */
  unaLinea?: boolean;
};

/** Aviso en una franja de color (errores, avisos, confirmaciones breves). */
export function MensajeHoras({ tono, children, accion, unaLinea }: Props) {
  const c = statusColors[tono];
  return (
    <View
      accessibilityRole={tono === 'danger' ? 'alert' : undefined}
      accessibilityLiveRegion={tono === 'danger' ? 'assertive' : 'polite'}
      style={[styles.base, unaLinea && styles.baseUnaLinea, { backgroundColor: c.bg }]}
    >
      <MaterialIcons name={ICONO[tono]} size={18} color={c.text} />
      <Text
        style={[styles.texto, unaLinea && styles.textoUnaLinea, { color: c.text }]}
        numberOfLines={unaLinea ? 1 : undefined}
      >
        {children}
      </Text>
      {accion ? (
        <Pressable onPress={accion.onPress} accessibilityRole="link" accessibilityLabel={accion.accessibilityLabel ?? accion.titulo} style={styles.accion}>
          <Text style={[styles.accionTexto, { color: c.text }]}>{accion.titulo}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  base: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: SPACING.sm,
    borderRadius: radius.md,
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.md,
  },
  baseUnaLinea: { flexWrap: 'nowrap' },
  texto: { flex: 1, minWidth: 180, fontSize: fontSizes[13], lineHeight: 18 },
  textoUnaLinea: { minWidth: 0 },
  accion: { minHeight: MIN_TOUCH, justifyContent: 'center', paddingHorizontal: SPACING.xs },
  accionTexto: { fontSize: fontSizes[13], fontWeight: '700', textDecorationLine: 'underline' },
});
