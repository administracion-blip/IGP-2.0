/**
 * Aviso de Banca: bloque con fondo tintado y texto del mismo tono (`statusColors`),
 * con el estilo plano de los avisos de otras pantallas (ver AvisoSincronizacion).
 * Sirve para errores, resultados, descuadres, cuentas pendientes y avisos del lector.
 */

import type { ComponentProps, ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { colors, fontFamily, fontSizes, radius, statusColors, SPACING } from '../../constants/theme';

type Tono = 'info' | 'success' | 'warning' | 'danger';

type Props = {
  tono: Tono;
  icono: ComponentProps<typeof MaterialIcons>['name'];
  /** Línea destacada (opcional). */
  titulo?: string;
  /** Texto del aviso. Para contenido más rico, usar `children`. */
  texto?: string;
  children?: ReactNode;
  accessibilityLiveRegion?: 'none' | 'polite' | 'assertive';
};

export function AvisoBanca({ tono, icono, titulo, texto, children, accessibilityLiveRegion }: Props) {
  const paleta = statusColors[tono];
  return (
    <View
      style={[styles.aviso, { backgroundColor: paleta.bg }]}
      accessibilityLiveRegion={accessibilityLiveRegion}
    >
      <MaterialIcons name={icono} size={18} color={paleta.text} style={styles.icono} />
      <View style={styles.cuerpo}>
        {titulo ? <Text style={[styles.titulo, { color: paleta.text }]}>{titulo}</Text> : null}
        {texto ? <Text style={[styles.texto, { color: colors.textPrimary }]}>{texto}</Text> : null}
        {children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  aviso: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING.md,
    padding: SPACING.md,
    borderRadius: radius.md,
  },
  icono: { marginTop: 1 },
  cuerpo: { flex: 1, minWidth: 0, gap: SPACING.sm },
  titulo: { fontFamily: fontFamily.semibold, fontSize: fontSizes[14], fontWeight: '700' },
  texto: { fontSize: fontSizes[13], lineHeight: 19 },
});
