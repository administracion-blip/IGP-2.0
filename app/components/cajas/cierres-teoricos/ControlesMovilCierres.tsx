import type { ComponentProps } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { colors, fontSizes, radius, shadow, MIN_TOUCH, SPACING } from '../../../constants/theme';
import { BarraFijaInferior } from '../../ui/BarraFijaInferior';
import { Boton } from '../../ui/Boton';
import { HojaPantallaCompleta } from '../../ui/HojaPantallaCompleta';
import { enteroEs } from './modelo';
import { FiltrosCierres } from './FiltrosCierres';

// ─── Hoja de filtros ───

type PropsFiltros = Omit<ComponentProps<typeof FiltrosCierres>, 'enHoja'> & {
  visible: boolean;
  onCerrar: () => void;
  /** Cierres que quedan con los filtros actuales (texto del botón principal). */
  totalCount: number;
};

/** Filtros en móvil: hoja a pantalla completa con «Restablecer» y «Ver N cierres» al pie. */
export function FiltrosCierresMovil({ visible, onCerrar, totalCount, ...filtros }: PropsFiltros) {
  return (
    <HojaPantallaCompleta
      visible={visible}
      titulo="Filtros"
      onCerrar={onCerrar}
      pie={(
        <View style={styles.pieHoja}>
          <View style={styles.mitad}>
            <Boton titulo="Restablecer" variante="secundario" anchoCompleto onPress={filtros.limpiarFiltrosPanel} />
          </View>
          <View style={styles.mitad}>
            <Boton
              titulo={`Ver ${enteroEs(totalCount)} ${totalCount === 1 ? 'cierre' : 'cierres'}`}
              anchoCompleto
              onPress={onCerrar}
            />
          </View>
        </View>
      )}
    >
      <FiltrosCierres {...filtros} enHoja />
    </HojaPantallaCompleta>
  );
}

// ─── Barra inferior con filas marcadas ───

type PropsBarra = {
  seleccionados: number;
  puedeEditar: boolean;
  puedeBorrar: boolean;
  /** Editar solo con exactamente un cierre marcado. */
  puedeAbrirEdicion: boolean;
  ocupado: boolean;
  onEditar: () => void;
  onRetroceder: () => void;
  onBorrar: () => void;
  onAltura: (alto: number) => void;
};

/** Barra fija al pie, solo con cierres marcados: Editar, −1 día y Borrar. */
export function BarraSeleccionMovil(p: PropsBarra) {
  return (
    <View onLayout={(e) => p.onAltura(e.nativeEvent.layout.height)} accessibilityLiveRegion="polite">
      <BarraFijaInferior>
        <Text style={styles.cuenta}>
          {p.seleccionados === 1 ? '1 cierre marcado' : `${p.seleccionados} cierres marcados`}
        </Text>
        <View style={styles.acciones}>
          {p.puedeEditar ? (
            <View style={styles.accion}>
              <Boton
                titulo="Editar"
                variante="secundario"
                anchoCompleto
                onPress={p.onEditar}
                disabled={!p.puedeAbrirEdicion || p.ocupado}
                icono={<MaterialIcons name="edit" size={18} color={colors.textStrong} />}
              />
            </View>
          ) : null}
          {p.puedeEditar ? (
            <View style={styles.accion}>
              <Boton
                titulo="−1 día"
                variante="secundario"
                anchoCompleto
                onPress={p.onRetroceder}
                disabled={p.ocupado}
                cargando={p.ocupado}
                accessibilityLabel="Mover los cierres marcados un día atrás"
                icono={<MaterialIcons name="event" size={18} color={colors.textStrong} />}
              />
            </View>
          ) : null}
          {p.puedeBorrar ? (
            <View style={styles.accion}>
              <Boton
                titulo="Borrar"
                variante="peligro"
                anchoCompleto
                onPress={p.onBorrar}
                disabled={p.ocupado}
                icono={<MaterialIcons name="delete" size={18} color={colors.surface} />}
              />
            </View>
          ) : null}
        </View>
      </BarraFijaInferior>
    </View>
  );
}

// ─── Botón flotante «+» ───

type PropsFab = {
  onPress: () => void;
  /** Alto de la barra inferior (0 si no hay): el botón queda justo encima. */
  alturaBarra: number;
};

/** Botón redondo «+» para añadir un cierre, siempre a mano en móvil. */
export function BotonAnadirMovil({ onPress, alturaBarra }: PropsFab) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="Añadir un cierre"
      style={({ pressed }) => [styles.fab, { bottom: SPACING.lg + alturaBarra }, pressed && styles.fabPulsado]}
    >
      <MaterialIcons name="add" size={28} color={colors.surface} />
    </Pressable>
  );
}

const FAB = MIN_TOUCH + SPACING.md;

const styles = StyleSheet.create({
  pieHoja: { flexDirection: 'row', gap: SPACING.md },
  mitad: { flex: 1 },
  cuenta: { fontSize: fontSizes[14], fontWeight: '600', color: colors.textStrong, marginBottom: SPACING.sm },
  acciones: { flexDirection: 'row', gap: SPACING.sm },
  accion: { flex: 1, minWidth: 0 },
  fab: {
    position: 'absolute',
    right: SPACING.lg,
    width: FAB,
    height: FAB,
    borderRadius: radius.pill,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 20,
    ...shadow.card,
  },
  fabPulsado: { backgroundColor: colors.accentPressed },
});
