/**
 * Tarjeta de filtros de Banca: los filtros de la vista activa y, a la derecha, el botón de
 * refrescar. (Borrar carga vive en la barra de la tabla de «Cargas».)
 * Va por encima de la tabla: los menús de fecha de los filtros se abren sobre ella.
 */

import type { ReactNode } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { colors, radius, MIN_TOUCH, SPACING } from '../../constants/theme';
import { Tarjeta } from '../ui/Tarjeta';

type Props = {
  /** Los filtros de la vista activa. */
  children: ReactNode;
  /** Refresco en curso de la vista activa. */
  cargando: boolean;
  onRefrescar: () => void;
};

export function BarraFiltrosBanca({ children, cargando, onRefrescar }: Props) {
  const { shouldStackToolbar } = useBreakpoint();

  return (
    <Tarjeta style={styles.tarjeta}>
      <View style={[styles.fila, shouldStackToolbar && styles.filaApilada]}>
        <View style={styles.filtros}>{children}</View>
        <View style={[styles.acciones, shouldStackToolbar && styles.accionesApiladas]}>
          <Pressable
            onPress={onRefrescar}
            disabled={cargando}
            accessibilityRole="button"
            accessibilityLabel="Refrescar"
            accessibilityState={{ disabled: cargando, busy: cargando }}
            style={styles.btnIcono}
          >
            {cargando ? (
              <ActivityIndicator size="small" color={colors.accent} />
            ) : (
              <MaterialIcons name="refresh" size={22} color={colors.textSecondary} />
            )}
          </Pressable>
        </View>
      </View>
    </Tarjeta>
  );
}

const styles = StyleSheet.create({
  // Por encima de la tarjeta de la tabla (hermana posterior): los menús de los filtros no quedan detrás.
  tarjeta: { zIndex: 200, ...(Platform.OS === 'web' ? { overflow: 'visible' as const } : {}) },
  fila: { flexDirection: 'row', alignItems: 'flex-start', gap: SPACING.md },
  filaApilada: { flexDirection: 'column', alignItems: 'stretch' },
  filtros: { flex: 1, minWidth: 0 },
  acciones: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs, alignSelf: 'flex-start' },
  accionesApiladas: { alignSelf: 'flex-end' },
  btnIcono: {
    width: MIN_TOUCH,
    height: MIN_TOUCH,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.md,
  },
});
