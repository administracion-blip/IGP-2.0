import { StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { colors, fontSizes, radius, SPACING } from '../../../constants/theme';
import { Boton } from '../../ui/Boton';

type Props = {
  seleccionados: number;
  puedeEditar: boolean;
  puedeBorrar: boolean;
  /** Editar solo con exactamente un cierre marcado. */
  puedeAbrirEdicion: boolean;
  ocupado: boolean;
  onEditar: () => void;
  onRetroceder: () => void;
  onBorrar: () => void;
};

/** Barra que aparece solo cuando hay cierres marcados: Editar, −1 día y Borrar. */
export function BarraSeleccionCierres(p: Props) {
  const sinAcciones = !p.puedeEditar && !p.puedeBorrar;
  return (
    <View style={styles.barra} accessibilityLiveRegion="polite">
      <Text style={styles.texto}>
        {p.seleccionados === 1 ? '1 cierre marcado' : `${p.seleccionados} cierres marcados`}
      </Text>
      {sinAcciones ? null : (
        <View style={styles.acciones}>
          {p.puedeEditar ? (
            <Boton
              titulo="Editar"
              variante="secundario"
              onPress={p.onEditar}
              disabled={!p.puedeAbrirEdicion || p.ocupado}
              icono={<MaterialIcons name="edit" size={18} color={colors.textStrong} />}
            />
          ) : null}
          {p.puedeEditar ? (
            <Boton
              titulo="−1 día"
              variante="secundario"
              onPress={p.onRetroceder}
              disabled={p.ocupado}
              cargando={p.ocupado}
              accessibilityLabel="Mover los cierres marcados un día atrás"
              icono={<MaterialIcons name="event" size={18} color={colors.textStrong} />}
            />
          ) : null}
          {p.puedeBorrar ? (
            <Boton
              titulo="Borrar"
              variante="peligro"
              onPress={p.onBorrar}
              disabled={p.ocupado}
              icono={<MaterialIcons name="delete" size={18} color={colors.surface} />}
            />
          ) : null}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  barra: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.md,
    padding: SPACING.md,
    borderRadius: radius.md,
    backgroundColor: colors.accentMuted,
  },
  texto: { fontSize: fontSizes[14], fontWeight: '600', color: colors.textStrong },
  acciones: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
});
