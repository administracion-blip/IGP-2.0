import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { colors, fontFamily, fontSizes, radius } from '../../constants/theme';
import { MIN_TOUCH, SPACING } from '../../constants/layout';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { SelectorProductoFormato, type ProductoCatalogo, type SeleccionProducto } from './SelectorProductoFormato';

type Props = {
  descripcion: string | null;
  productId: string | null;
  productName: string | null;
  purchaseUnitId: string | null;
  purchaseUnitName: string | null;
  catalogo: ProductoCatalogo[];
  cargandoCatalogo?: boolean;
  recordada: boolean;
  guardando?: boolean;
  editable: boolean;
  onCambio: (sel: SeleccionProducto) => void;
  onRecordar: () => void;
};

/** Fila extra cuando el servidor pide guardar la equivalencia descripción → producto. */
export function EquivalenciaLinea({
  descripcion,
  productId,
  productName,
  purchaseUnitId,
  purchaseUnitName,
  catalogo,
  cargandoCatalogo,
  recordada,
  guardando,
  editable,
  onCambio,
  onRecordar,
}: Props) {
  const { isPhone, shouldStackPanels } = useBreakpoint();
  const hayDescripcion = !!descripcion?.trim();
  const puedeMarcar = editable && hayDescripcion && !!productId && !!purchaseUnitId && !guardando;

  return (
    <View style={styles.caja}>
      <Text style={styles.titulo}>Equivalencia</Text>
      <Text style={styles.ayuda} numberOfLines={2}>
        {hayDescripcion
          ? `Texto leído: ${descripcion}`
          : 'Sin texto leído: no se puede recordar.'}
      </Text>
      <SelectorProductoFormato
        productId={productId}
        productName={productName}
        purchaseUnitId={purchaseUnitId}
        purchaseUnitName={purchaseUnitName}
        catalogo={catalogo}
        cargando={cargandoCatalogo}
        disabled={!editable || guardando}
        apilar={shouldStackPanels}
        onCambio={onCambio}
      />
      <TouchableOpacity
        style={[styles.check, isPhone && styles.tactil]}
        onPress={onRecordar}
        disabled={!puedeMarcar}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: recordada, disabled: !puedeMarcar }}
        accessibilityLabel="Recordar equivalencia"
      >
        <MaterialIcons
          name={recordada ? 'check-box' : 'check-box-outline-blank'}
          size={20}
          color={recordada ? colors.success : puedeMarcar ? colors.accent : colors.borderStrong}
        />
        <Text style={styles.checkText}>{recordada ? 'Recordada para este proveedor' : 'Recordar'}</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  caja: {
    marginTop: SPACING.xs,
    padding: SPACING.sm,
    borderRadius: radius.sm,
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
    gap: SPACING.xs,
    position: 'relative',
    zIndex: 3,
  },
  titulo: { fontFamily: fontFamily.semibold, fontSize: fontSizes[12], color: colors.textStrong },
  ayuda: { fontFamily: fontFamily.regular, fontSize: fontSizes[12], color: colors.textMuted },
  check: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingVertical: 4 },
  tactil: { minHeight: MIN_TOUCH },
  checkText: { fontFamily: fontFamily.medium, fontSize: fontSizes[13], color: colors.textPrimary },
});
