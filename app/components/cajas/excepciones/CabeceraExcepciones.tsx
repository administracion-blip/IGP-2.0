import { View, Text, Pressable, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import type { ControlExcepcionesModel } from '../../../hooks/useControlExcepciones';
import { colors, fontSizes, typography, SPACING } from '../../../constants/theme';
import { Boton } from '../../ui/Boton';

export function CabeceraExcepciones({ model }: { model: ControlExcepcionesModel }) {
  const router = useRouter();
  const { puedeExportar, rowsVisibles, loading, setDownloadMenuOpen } = model;
  const sinDatos = rowsVisibles.length === 0 || loading;
  return (
    <View style={styles.fila}>
      <View style={styles.textos}>
        <Pressable
          onPress={() => router.replace('/cajas')}
          accessibilityRole="link"
          accessibilityLabel="Volver a Cajas"
          style={styles.miga}
        >
          <Text style={styles.migaTexto}>Cajas</Text>
        </Pressable>
        <Text style={typography.titulo}>Control de excepciones</Text>
        <Text style={styles.descripcion}>
          Invitaciones, promociones, descuentos, anulaciones y consumo registrados en Ágora.
        </Text>
      </View>
      {puedeExportar ? (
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
  migaTexto: { fontSize: fontSizes[12], color: colors.textSecondary, fontWeight: '600' },
  descripcion: { fontSize: fontSizes[14], color: colors.textSecondary, marginTop: 2 },
});
