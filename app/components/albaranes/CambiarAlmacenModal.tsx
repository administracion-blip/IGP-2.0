import { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { listarAlmacenesAlbaranes, type AlmacenAlbaranes } from '../../lib/albaranesProveedor';
import { colors, fontFamily, fontSizes, radius } from '../../constants/theme';
import { MIN_TOUCH, SPACING } from '../../constants/layout';
import { useBreakpoint } from '../../hooks/useBreakpoint';

type Props = {
  visible: boolean;
  /** Almacén actual: no se ofrece como destino. */
  excluirId: string | null;
  onCerrar: () => void;
  onElegir: (almacen: AlmacenAlbaranes) => void;
};

/** Elige el almacén de destino. La confirmación la hace quien lo abre. */
export function CambiarAlmacenModal({ visible, excluirId, onCerrar, onElegir }: Props) {
  const { isPhone } = useBreakpoint();
  const [almacenes, setAlmacenes] = useState<AlmacenAlbaranes[]>([]);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    let vivo = true;
    setCargando(true);
    setError(null);
    listarAlmacenesAlbaranes()
      .then((lista) => {
        if (vivo) setAlmacenes(lista);
      })
      .catch(() => {
        if (vivo) setError('No se pudieron cargar los almacenes.');
      })
      .finally(() => {
        if (vivo) setCargando(false);
      });
    return () => {
      vivo = false;
    };
  }, [visible]);

  const destinos = almacenes.filter((a) => a.warehouseId !== excluirId);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCerrar}>
      <Pressable style={styles.overlay} onPress={onCerrar}>
        <Pressable style={[styles.tarjeta, isPhone && styles.tarjetaMovil]} onPress={() => {}}>
          <Text style={styles.titulo}>Cambiar almacén</Text>
          <Text style={styles.detalle}>El albarán pasa a la bandeja del almacén que elijas. El lote no cambia.</Text>
          {cargando ? <ActivityIndicator color={colors.accent} /> : null}
          {error ? <Text style={styles.error}>{error}</Text> : null}
          {!cargando && !error && destinos.length === 0 ? (
            <Text style={styles.detalle}>No hay otro almacén al que puedas moverlo.</Text>
          ) : null}
          <ScrollView style={styles.lista}>
            {destinos.map((a) => (
              <TouchableOpacity
                key={a.warehouseId}
                style={[styles.opcion, isPhone && styles.opcionTactil]}
                onPress={() => onElegir(a)}
                accessibilityRole="button"
                accessibilityLabel={`Mover a ${a.nombre}`}
              >
                <MaterialIcons name="warehouse" size={18} color={colors.accent} />
                <Text style={styles.opcionTexto}>{a.nombre}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
          <TouchableOpacity style={styles.cerrar} onPress={onCerrar} accessibilityRole="button" accessibilityLabel="Cerrar">
            <Text style={styles.cerrarTexto}>Cerrar</Text>
          </TouchableOpacity>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: colors.overlay,
    justifyContent: 'center',
    padding: SPACING.md,
  },
  tarjeta: {
    alignSelf: 'center',
    width: '100%',
    maxWidth: 420,
    backgroundColor: colors.surface,
    borderRadius: radius.sm,
    padding: SPACING.md,
    gap: SPACING.sm,
    maxHeight: '80%',
  },
  tarjetaMovil: { maxWidth: '100%', maxHeight: '100%' },
  titulo: { fontFamily: fontFamily.semibold, fontSize: fontSizes[16], color: colors.textStrong },
  detalle: { fontFamily: fontFamily.regular, fontSize: fontSizes[13], color: colors.textSecondary },
  error: { fontFamily: fontFamily.regular, fontSize: fontSizes[13], color: colors.danger },
  lista: { flexGrow: 0 },
  opcion: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    minHeight: MIN_TOUCH,
    paddingHorizontal: SPACING.sm,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    marginBottom: SPACING.xs,
  },
  opcionTactil: { minHeight: MIN_TOUCH },
  opcionTexto: { fontFamily: fontFamily.medium, fontSize: fontSizes[14], color: colors.textPrimary, flex: 1 },
  cerrar: { alignSelf: 'flex-end', minHeight: MIN_TOUCH, justifyContent: 'center', paddingHorizontal: SPACING.sm },
  cerrarTexto: { fontFamily: fontFamily.semibold, fontSize: fontSizes[14], color: colors.textSecondary },
});
