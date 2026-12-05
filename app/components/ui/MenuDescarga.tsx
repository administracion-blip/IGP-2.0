import type { ComponentProps } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { colors, fontSizes, radius, shadow, typography, MIN_TOUCH, SPACING } from '../../constants/theme';
import { Boton } from './Boton';

type IconName = ComponentProps<typeof MaterialIcons>['name'];

export type ItemDescarga = {
  id: string;
  titulo: string;
  icono: IconName;
  colorIcono: string;
  onPress: () => void;
};

type Props = {
  abierto: boolean;
  onAlternar: () => void;
  items: ItemDescarga[];
  titulo?: string;
  disabled?: boolean;
  /** Solo icono (cabeceras de móvil). Debe llevar etiqueta accesible. */
  soloIcono?: boolean;
};

/**
 * Botón «Descargar» con menú anclado debajo. El contenedor sube de capa mientras está
 * abierto y una capa transparente cierra el menú al pulsar fuera (ver desplegables-zindex).
 */
export function MenuDescarga({ abierto, onAlternar, items, titulo = 'Descargar', disabled, soloIcono }: Props) {
  return (
    <View style={[styles.ancla, abierto && styles.anclaAbierta]}>
      {soloIcono ? (
        <Pressable
          onPress={onAlternar}
          disabled={disabled}
          accessibilityRole="button"
          accessibilityLabel={titulo}
          accessibilityState={{ expanded: abierto, disabled: !!disabled }}
          style={[styles.icono, disabled && styles.off]}
        >
          <MaterialIcons name="file-download" size={22} color={colors.textStrong} />
        </Pressable>
      ) : (
        <Boton
          titulo={titulo}
          variante="secundario"
          disabled={disabled}
          onPress={onAlternar}
          icono={<MaterialIcons name="file-download" size={18} color={colors.textStrong} />}
        />
      )}
      {abierto ? (
        <>
          <Pressable style={styles.overlay} onPress={onAlternar} focusable={false} accessibilityLabel="Cerrar menú" />
          <View
            style={styles.menu}
            accessibilityRole="menu"
            // Escape cierra el menú desde cualquier opción.
            {...(Platform.OS === 'web'
              ? ({ onKeyDown: (e: { key: string }) => { if (e.key === 'Escape') onAlternar(); } } as object)
              : {})}
          >
            {items.map((it, i) => (
              <Pressable
                key={it.id}
                onPress={it.onPress}
                accessibilityRole="menuitem"
                style={({ pressed }) => [styles.item, i > 0 && styles.itemSep, pressed && styles.itemPulsado]}
              >
                <MaterialIcons name={it.icono} size={18} color={it.colorIcono} />
                <Text style={styles.itemTexto}>{it.titulo}</Text>
              </Pressable>
            ))}
          </View>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  ancla: { position: 'relative', zIndex: 210 },
  anclaAbierta: { zIndex: 1010 },
  overlay: { position: 'fixed' as 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 1005 },
  menu: {
    position: 'absolute',
    top: '100%',
    right: 0,
    marginTop: SPACING.xs,
    minWidth: 190,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
    zIndex: 1010,
    ...shadow.card,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    minHeight: MIN_TOUCH,
    paddingHorizontal: SPACING.md,
  },
  itemSep: { borderTopWidth: 1, borderTopColor: colors.border },
  itemPulsado: { backgroundColor: colors.navActive },
  itemTexto: { ...typography.cuerpo, fontSize: fontSizes[14], fontWeight: '600', color: colors.textPrimary },
  icono: {
    width: MIN_TOUCH,
    height: MIN_TOUCH,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  off: { opacity: 0.5 },
});