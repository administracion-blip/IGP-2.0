/**
 * Fila de filtros de Banca: los filtros de la vista activa más, a la derecha, el
 * botón de borrar carga (solo en «Cargas» y con permiso de importar) y el de refrescar.
 * Mismo aspecto y comportamiento que tenía en la pantalla (checkpoint B: solo trocear).
 */

import type { ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { MIN_TOUCH } from '../../constants/layout';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import type { VistaBanca } from '../../hooks/useBanca';

type Props = {
  vista: VistaBanca;
  /** Los filtros de la vista activa. */
  children: ReactNode;
  /** Refresco en curso de la vista activa. */
  cargando: boolean;
  onRefrescar: () => void;
  puedeImportar: boolean;
  hayCargaSeleccionada: boolean;
  borrandoCarga: boolean;
  onBorrarCarga: () => void;
};

export function BarraFiltrosBanca({
  vista,
  children,
  cargando,
  onRefrescar,
  puedeImportar,
  hayCargaSeleccionada,
  borrandoCarga,
  onBorrarCarga,
}: Props) {
  const { isCompact } = useBreakpoint();

  const botonBorrarCarga = puedeImportar ? (
    <TouchableOpacity
      style={[
        styles.btnIcono,
        isCompact && styles.btnIconoComodo,
        (!hayCargaSeleccionada || borrandoCarga) && styles.btnIconoDisabled,
      ]}
      onPress={onBorrarCarga}
      disabled={!hayCargaSeleccionada || borrandoCarga}
      accessibilityLabel="Borrar carga seleccionada"
    >
      {borrandoCarga ? (
        <ActivityIndicator size="small" color="#dc2626" />
      ) : (
        <MaterialIcons
          name="delete-outline"
          size={18}
          color={!hayCargaSeleccionada ? '#cbd5e1' : '#dc2626'}
        />
      )}
    </TouchableOpacity>
  ) : null;

  return (
    <View style={styles.barraFiltros}>
      {children}
      {vista === 'cargas' ? botonBorrarCarga : null}
      <TouchableOpacity
        style={[styles.btnIcono, isCompact && styles.btnIconoComodo]}
        onPress={onRefrescar}
        disabled={cargando}
        accessibilityLabel="Refrescar"
      >
        {cargando ? (
          <ActivityIndicator size="small" color="#0ea5e9" />
        ) : (
          <MaterialIcons name="refresh" size={18} color="#0ea5e9" />
        )}
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  barraFiltros: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    paddingHorizontal: 12,
    paddingTop: 8,
    zIndex: 3,
  },
  btnIcono: {
    padding: 7,
    borderRadius: 8,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnIconoComodo: { minHeight: MIN_TOUCH, minWidth: MIN_TOUCH },
  btnIconoDisabled: { opacity: 0.55 },
});
