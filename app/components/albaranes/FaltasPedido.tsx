import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { colors, fontFamily, fontSizes, radius, statusColors } from '../../constants/theme';
import { MIN_TOUCH, SPACING } from '../../constants/layout';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { textoNumero, type DecisionFalta, type FaltaVisible } from '../../lib/albaranesProveedor';

type Props = {
  faltas: FaltaVisible[];
  editable: boolean;
  onDecision: (pedidoLineIndex: number, decision: DecisionFalta) => void;
  onSustituye: (pedidoLineIndex: number, sustituye: boolean) => void;
};

function textoCantidad(f: FaltaVisible): string {
  if (f.cantidadBasePedida != null) {
    const servida = f.cantidadBaseServida != null ? ` · servida ${textoNumero(f.cantidadBaseServida)}` : '';
    return `Pendiente ${textoNumero(f.cantidadBasePedida)} u. base${servida}`;
  }
  if (f.pendienteQuantity != null) {
    const ud = f.purchaseUnitName ? ` ${f.purchaseUnitName}` : '';
    return `Pendiente ${textoNumero(f.pendienteQuantity)}${ud}`;
  }
  return 'Sin línea de albarán';
}

/** Cada línea de pedido con pendiente que ninguna línea del albarán cubre. */
export function FaltasPedido({ faltas, editable, onDecision, onSustituye }: Props) {
  const { isPhone, shouldStackPanels } = useBreakpoint();
  if (faltas.length === 0) return null;

  return (
    <View style={styles.wrap}>
      <Text style={styles.titulo}>Faltas del pedido</Text>
      {faltas.map((f) => (
        <View key={f.pedidoLineIndex} style={styles.fila}>
          <View style={styles.cuerpo}>
            <Text style={styles.nombre} numberOfLines={2}>
              {f.productName || f.productId || 'Producto del pedido'}
            </Text>
            <Text style={styles.meta}>{textoCantidad(f)}</Text>
            {f.sustituye ? <Text style={styles.nota}>Añade la línea que lo sustituye.</Text> : null}
          </View>
          <View style={[styles.acciones, shouldStackPanels && styles.accionesCol]}>
            <TouchableOpacity
              style={[
                styles.btn,
                f.decisionFalta === 'pendiente' && styles.btnActivo,
                isPhone && styles.tactil,
              ]}
              disabled={!editable}
              onPress={() => onDecision(f.pedidoLineIndex, 'pendiente')}
              accessibilityRole="button"
              accessibilityState={{ selected: f.decisionFalta === 'pendiente' }}
            >
              <Text style={[styles.btnText, f.decisionFalta === 'pendiente' && styles.btnTextActivo]}>Dejar pendiente</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[
                styles.btn,
                f.decisionFalta === 'servida' && styles.btnActivo,
                isPhone && styles.tactil,
              ]}
              disabled={!editable}
              onPress={() => onDecision(f.pedidoLineIndex, 'servida')}
              accessibilityRole="button"
              accessibilityState={{ selected: f.decisionFalta === 'servida' }}
            >
              <Text style={[styles.btnText, f.decisionFalta === 'servida' && styles.btnTextActivo]}>Dar por servida</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.check, isPhone && styles.tactil]}
              disabled={!editable}
              onPress={() => onSustituye(f.pedidoLineIndex, !f.sustituye)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: f.sustituye, disabled: !editable }}
            >
              <MaterialIcons
                name={f.sustituye ? 'check-box' : 'check-box-outline-blank'}
                size={18}
                color={f.sustituye ? colors.accent : colors.textMuted}
              />
              <Text style={styles.checkText}>Sustituye</Text>
            </TouchableOpacity>
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: SPACING.sm },
  titulo: { fontFamily: fontFamily.semibold, fontSize: fontSizes[13], color: colors.textStrong },
  fila: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    padding: SPACING.sm,
    gap: SPACING.sm,
    backgroundColor: statusColors.warning.bg,
  },
  cuerpo: { gap: 2, minWidth: 0 },
  nombre: { fontFamily: fontFamily.semibold, fontSize: fontSizes[13], color: colors.textStrong },
  meta: { fontFamily: fontFamily.regular, fontSize: fontSizes[12], color: colors.textPrimary },
  nota: { fontFamily: fontFamily.regular, fontSize: fontSizes[12], color: statusColors.warning.text },
  acciones: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.xs, alignItems: 'center' },
  accionesCol: { flexDirection: 'column', alignItems: 'stretch' },
  btn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
  },
  btnActivo: { borderColor: colors.accent, backgroundColor: colors.accentMuted },
  btnText: { fontFamily: fontFamily.medium, fontSize: fontSizes[12], color: colors.textPrimary },
  btnTextActivo: { color: colors.accentPressed, fontFamily: fontFamily.semibold },
  tactil: { minHeight: MIN_TOUCH, justifyContent: 'center' },
  check: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 4 },
  checkText: { fontFamily: fontFamily.medium, fontSize: fontSizes[12], color: colors.textPrimary },
});
