import { View, Text, Pressable, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import type { ControlExcepcionesModel } from '../../../hooks/useControlExcepciones';
import { useBreakpoint } from '../../../hooks/useBreakpoint';
import { colors, fontSizes, radius, typography, SPACING, MIN_TOUCH } from '../../../constants/theme';
import { Boton } from '../../ui/Boton';

export function CabeceraExcepciones({ model }: { model: ControlExcepcionesModel }) {
  const router = useRouter();
  const { isPhone } = useBreakpoint();
  const { puedeExportar, rowsVisibles, loading, setDownloadMenuOpen } = model;
  const sinDatos = rowsVisibles.length === 0 || loading;
  return (
    <View style={styles.fila}>
      <View style={styles.textos}>
        <Pressable
          onPress={() => router.replace('/cajas')}
          accessibilityRole="link"
          accessibilityLabel="Volver a Cajas"
          style={[styles.miga, isPhone && styles.migaTactil]}
        >
          <Text style={styles.migaTexto}>Cajas</Text>
        </Pressable>
        <Text style={typography.titulo}>Control de excepciones</Text>
        {isPhone ? null : (
          <Text style={styles.descripcion}>
            Invitaciones, promociones, descuentos, anulaciones y consumo registrados en Ágora.
          </Text>
        )}
      </View>
      {puedeExportar && isPhone ? (
        <Pressable
          onPress={() => setDownloadMenuOpen(true)}
          disabled={sinDatos}
          accessibilityLabel="Descargar"
          style={[styles.icono, sinDatos && styles.iconoOff]}
        >
          <MaterialIcons name="file-download" size={22} color={colors.textStrong} />
        </Pressable>
      ) : puedeExportar ? (
        <Boton
          titulo="Descargar"
          variante="secundario"
          disabled={sinDatos}
          onPress={() => setDownloadMenuOpen(true)}
          icono={<MaterialIcons name="file-download" size={18} color={colors.textStrong} />}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fila: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: SPACING.md,
  },
  textos: { flex: 1, minWidth: 0, gap: 2 },
  miga: { alignSelf: 'flex-start', minHeight: 24, justifyContent: 'center' },
  migaTactil: { minHeight: MIN_TOUCH },
  migaTexto: { fontSize: fontSizes[12], color: colors.textSecondary, fontWeight: '600' },
  descripcion: { fontSize: fontSizes[14], color: colors.textSecondary, marginTop: 2 },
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
  iconoOff: { opacity: 0.5 },
});
