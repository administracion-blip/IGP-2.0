import { useState } from 'react';
import { Platform, StyleSheet, Text, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { fontSizes, radius, shadow, statusColors, SPACING } from '../../../constants/theme';

type Props = {
  texto: string;
  estiloCelda: StyleProp<ViewStyle>;
  estiloTexto: StyleProp<TextStyle>;
};

/** Celda de la tabla con el texto completo al pasar el ratón (solo web). */
export function CeldaConTooltip({ texto, estiloCelda, estiloTexto }: Props) {
  const [visible, setVisible] = useState(false);
  const web = Platform.OS === 'web';
  return (
    <View
      style={[styles.celda, estiloCelda]}
      {...(web && {
        onMouseEnter: () => setVisible(true),
        onMouseLeave: () => setVisible(false),
      } as object)}
    >
      <Text style={estiloTexto} numberOfLines={1}>{texto}</Text>
      {web && visible && texto.trim() !== '' ? (
        <View style={styles.tooltip} pointerEvents="none">
          <Text style={styles.tooltipTexto} numberOfLines={10}>{texto}</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  celda: { paddingHorizontal: SPACING.sm, justifyContent: 'center', position: 'relative' },
  tooltip: {
    position: 'absolute',
    left: 0,
    bottom: '100%',
    marginBottom: 2,
    backgroundColor: statusColors.warning.bg,
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xs,
    borderRadius: radius.sm,
    maxWidth: 280,
    zIndex: 1000,
    ...shadow.card,
  },
  tooltipTexto: { fontSize: fontSizes[12], color: statusColors.warning.text, lineHeight: 16 },
});
