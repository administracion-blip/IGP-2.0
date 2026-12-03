import { useState } from 'react';
import { Platform, StyleSheet, Text, TextInput, TouchableOpacity, View, type TextStyle } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { AyudaDesplegable } from '../ui/AyudaDesplegable';
import { colors, fontFamily, fontSizes, inputCursorProps, inputCursorStyle, radius, statusColors } from '../../constants/theme';
import { MIN_TOUCH, SPACING } from '../../constants/layout';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { formatMoneda } from '../../utils/formatMoneda';
import {
  MAX_LINEAS_ALBARAN,
  etiquetaDiferencia,
  textoNumero,
  type AvisoPrecio,
  type BorradorLinea,
  type DecisionFalta,
} from '../../lib/albaranesProveedor';
import { EquivalenciaLinea } from './EquivalenciaLinea';
import { SelectorProductoFormato, type ProductoCatalogo, type SeleccionProducto } from './SelectorProductoFormato';

type Props = {
  lineas: BorradorLinea[];
  avisosPrecio: AvisoPrecio[];
  catalogo: ProductoCatalogo[];
  productosPedido?: string[];
  cargandoCatalogo?: boolean;
  editable: boolean;
  recordadas: ReadonlySet<string>;
  guardandoEquivalencia: string | null;
  onCambio: (clave: string, patch: Partial<BorradorLinea>) => void;
  onProducto: (clave: string, sel: SeleccionProducto) => void;
  onQuitar: (clave: string) => void;
  onAnadir: () => void;
  onDecision: (clave: string, decision: DecisionFalta) => void;
  onRecordar: (clave: string) => void;
};

function avisoDe(avisos: AvisoPrecio[], productId: string | null): AvisoPrecio | null {
  if (!productId) return null;
  return avisos.find((a) => a.productId === productId && a.texto) ?? null;
}

export function LineasRevision({
  lineas,
  avisosPrecio,
  catalogo,
  productosPedido,
  cargandoCatalogo,
  editable,
  recordadas,
  guardandoEquivalencia,
  onCambio,
  onProducto,
  onQuitar,
  onAnadir,
  onDecision,
  onRecordar,
}: Props) {
  const { isPhone, shouldStackPanels } = useBreakpoint();
  const [abiertas, setAbiertas] = useState<Set<string>>(new Set());
  const apilar = shouldStackPanels || isPhone;

  const toggle = (clave: string) => {
    setAbiertas((prev) => {
      const next = new Set(prev);
      if (next.has(clave)) next.delete(clave);
      else next.add(clave);
      return next;
    });
  };

  if (lineas.length === 0) {
    return (
      <View style={styles.vacioWrap}>
        <Text style={styles.vacio}>Sin líneas.</Text>
        {editable ? (
          <TouchableOpacity style={[styles.btnAnadir, isPhone && styles.tactil]} onPress={onAnadir}>
            <MaterialIcons name="add" size={16} color={colors.accent} />
            <Text style={styles.btnAnadirText}>Añadir línea</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    );
  }

  return (
    <View style={styles.lista}>
      {lineas.map((l, i) => {
        const aviso = avisoDe(avisosPrecio, l.productId);
        const dif = etiquetaDiferencia(l.diferencia);
        const abierta = abiertas.has(l.clave);
        const texto = l.comparacion?.texto?.trim() || '';
        const delta = l.comparacion?.deltaCantidadBase;
        const sobra = delta != null && delta > 0;
        const muestraDecision =
          l.pedidoLineIndex != null && !sobra && (l.decisionFalta != null || (delta != null && delta < 0));
        const decision = l.decisionFalta ?? 'pendiente';
        return (
          <View
            key={l.clave}
            style={[
              styles.fila,
              l.bloqueada && styles.filaBloqueada,
              l.precargada && !l.bloqueada && styles.filaPedido,
              abierta && styles.filaAbierta,
            ]}
          >
            <View style={styles.cab}>
              <Text style={styles.indice}>{i + 1}</Text>
              <View style={styles.cabTexto}>
                <View style={styles.cabFila}>
                  {l.bloqueada ? (
                    <View style={styles.chipBloqueo}>
                      <MaterialIcons name="lock" size={12} color={statusColors.danger.text} />
                      <Text style={styles.chipBloqueoText}>Bloqueada</Text>
                    </View>
                  ) : null}
                  {l.precargada ? (
                    <View style={styles.chipPedido}>
                      <Text style={styles.chipPedidoText}>Del pedido</Text>
                    </View>
                  ) : null}
                  {l.precargada && l.revisada ? (
                    <View style={styles.chipRevisada}>
                      <Text style={styles.chipRevisadaText}>Revisada</Text>
                    </View>
                  ) : null}
                  {l.lecturaErronea ? (
                    <View style={styles.chipDif}>
                      <Text style={styles.chipDifText}>Posible lectura errónea</Text>
                    </View>
                  ) : null}
                  {dif ? (
                    <View style={styles.chipDif}>
                      <Text style={styles.chipDifText}>{dif}</Text>
                    </View>
                  ) : null}
                  {aviso ? (
                    <AyudaDesplegable
                      tipo={aviso.nivel === 'info' ? 'info' : 'aviso'}
                      titulo={aviso.nivel === 'info' ? 'Precio' : 'Subida de precio'}
                      textos={aviso.texto ?? ''}
                    />
                  ) : null}
                </View>
                <Text style={styles.desc} numberOfLines={2}>
                  {l.descripcionLeida || l.productName || 'Línea nueva'}
                </Text>
              </View>
              {texto ? (
                <TouchableOpacity
                  onPress={() => toggle(l.clave)}
                  style={[styles.iconBtn, isPhone && styles.tactil]}
                  accessibilityLabel={abierta ? 'Ocultar detalle' : 'Ver detalle'}
                >
                  <MaterialIcons name={abierta ? 'expand-less' : 'expand-more'} size={20} color={colors.textMuted} />
                </TouchableOpacity>
              ) : null}
              {editable ? (
                <TouchableOpacity
                  onPress={() => onQuitar(l.clave)}
                  style={[styles.iconBtn, isPhone && styles.tactil]}
                  accessibilityLabel="Quitar línea"
                >
                  <MaterialIcons name="close" size={18} color={colors.danger} />
                </TouchableOpacity>
              ) : null}
            </View>

            {l.precargada && !l.revisada ? (
              <View style={styles.decision}>
                <Text style={styles.decisionLabel}>Indica la cantidad recibida o márcala para contarla.</Text>
                {editable ? (
                  <TouchableOpacity
                    style={[styles.btnDec, isPhone && styles.tactil]}
                    onPress={() => onCambio(l.clave, { revisada: true })}
                  >
                    <Text style={styles.btnDecText}>Marcar revisada</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            ) : null}

            <View style={[styles.numeros, apilar && styles.numerosCol]}>
              <CampoNumero
                label="Cant."
                value={l.cantidad}
                editable={editable}
                onChangeText={(cantidad) => onCambio(l.clave, l.precargada ? { cantidad, revisada: true } : { cantidad })}
              />
              <CampoNumero
                label="Precio"
                value={l.precio}
                editable={editable}
                onChangeText={(precio) => onCambio(l.clave, { precio })}
              />
              <CampoNumero
                label="Dto %"
                value={l.descuentoPct}
                editable={editable}
                onChangeText={(descuentoPct) => onCambio(l.clave, { descuentoPct })}
              />
            </View>

            <View style={styles.selectores}>
              {l.motivoPropuesta ? <Text style={styles.motivo}>{l.motivoPropuesta}</Text> : null}
              <SelectorProductoFormato
                productId={l.productId}
                productName={l.productName}
                purchaseUnitId={l.purchaseUnitId}
                purchaseUnitName={l.purchaseUnitName}
                catalogo={catalogo}
                primero={productosPedido}
                cargando={cargandoCatalogo}
                disabled={!editable}
                apilar={apilar}
                onCambio={(sel) => onProducto(l.clave, sel)}
              />
            </View>

            {muestraDecision ? (
              <View style={styles.decision}>
                <Text style={styles.decisionLabel}>Cantidad corta</Text>
                <TouchableOpacity
                  style={[styles.btnDec, decision === 'pendiente' && styles.btnDecOn, isPhone && styles.tactil]}
                  disabled={!editable}
                  onPress={() => onDecision(l.clave, 'pendiente')}
                >
                  <Text style={[styles.btnDecText, decision === 'pendiente' && styles.btnDecTextOn]}>Dejar pendiente</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.btnDec, decision === 'servida' && styles.btnDecOn, isPhone && styles.tactil]}
                  disabled={!editable}
                  onPress={() => onDecision(l.clave, 'servida')}
                >
                  <Text style={[styles.btnDecText, decision === 'servida' && styles.btnDecTextOn]}>Dar por servida</Text>
                </TouchableOpacity>
              </View>
            ) : null}

            {l.pedirEquivalencia ? (
              <EquivalenciaLinea
                descripcion={l.descripcionLeida}
                productId={l.productId}
                productName={l.productName}
                purchaseUnitId={l.purchaseUnitId}
                purchaseUnitName={l.purchaseUnitName}
                catalogo={catalogo}
                cargandoCatalogo={cargandoCatalogo}
                recordada={l.equivalenciaAplicada || recordadas.has(l.clave)}
                guardando={guardandoEquivalencia === l.clave}
                editable={editable}
                onCambio={(sel) => onProducto(l.clave, sel)}
                onRecordar={() => onRecordar(l.clave)}
              />
            ) : null}

            {abierta && texto ? (
              <View style={styles.detalle}>
                <Text style={styles.detalleTexto}>{texto}</Text>
                {l.cantidadBase != null || l.precioBase != null ? (
                  <Text style={styles.detalleMeta}>
                    {[
                      l.cantidadBase != null ? `Base ${textoNumero(l.cantidadBase)}` : null,
                      l.precioBase != null ? `${formatMoneda(l.precioBase)} / base` : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </Text>
                ) : null}
              </View>
            ) : null}
          </View>
        );
      })}

      {editable ? (
        <TouchableOpacity
          style={[styles.btnAnadir, lineas.length >= MAX_LINEAS_ALBARAN && styles.btnOff, isPhone && styles.tactil]}
          onPress={onAnadir}
          disabled={lineas.length >= MAX_LINEAS_ALBARAN}
        >
          <MaterialIcons name="add" size={16} color={colors.accent} />
          <Text style={styles.btnAnadirText}>Añadir línea</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

function CampoNumero({
  label,
  value,
  editable,
  onChangeText,
}: {
  label: string;
  value: string;
  editable: boolean;
  onChangeText: (v: string) => void;
}) {
  return (
    <View style={styles.campoNum}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        style={[styles.input, Platform.OS === 'web' ? (inputCursorStyle as TextStyle) : null, !editable && styles.inputOff]}
        value={value}
        onChangeText={onChangeText}
        editable={editable}
        keyboardType="decimal-pad"
        placeholder="0"
        placeholderTextColor={colors.textMuted}
        {...inputCursorProps}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  lista: { gap: SPACING.sm, position: 'relative', zIndex: 1 },
  vacioWrap: { gap: SPACING.sm },
  vacio: { fontSize: fontSizes[13], color: colors.textMuted },
  fila: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    padding: SPACING.sm,
    gap: SPACING.sm,
    backgroundColor: colors.surface,
    position: 'relative',
    zIndex: 1,
  },
  filaAbierta: { zIndex: 4 },
  filaBloqueada: {
    backgroundColor: statusColors.danger.bg,
    borderColor: '#fecaca',
    borderLeftWidth: 4,
    borderLeftColor: colors.danger,
  },
  filaPedido: { backgroundColor: colors.accentMuted },
  cab: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  indice: { width: 18, fontSize: fontSizes[12], color: colors.textMuted, paddingTop: 2 },
  cabTexto: { flex: 1, minWidth: 0, gap: 2 },
  cabFila: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 4 },
  desc: { fontFamily: fontFamily.medium, fontSize: fontSizes[13], color: colors.textStrong },
  motivo: { fontSize: fontSizes[12], color: colors.textMuted },
  chipBloqueo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    backgroundColor: colors.surface,
    borderRadius: radius.sm,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  chipBloqueoText: { fontFamily: fontFamily.semibold, fontSize: fontSizes[12], color: statusColors.danger.text },
  chipPedido: { backgroundColor: statusColors.info.bg, borderRadius: radius.sm, paddingHorizontal: 6, paddingVertical: 2 },
  chipPedidoText: { fontFamily: fontFamily.semibold, fontSize: fontSizes[12], color: statusColors.info.text },
  chipRevisada: { backgroundColor: statusColors.success.bg, borderRadius: radius.sm, paddingHorizontal: 6, paddingVertical: 2 },
  chipRevisadaText: { fontFamily: fontFamily.semibold, fontSize: fontSizes[12], color: statusColors.success.text },
  chipDif: { backgroundColor: statusColors.warning.bg, borderRadius: radius.sm, paddingHorizontal: 6, paddingVertical: 2 },
  chipDifText: { fontFamily: fontFamily.semibold, fontSize: fontSizes[12], color: statusColors.warning.text },
  iconBtn: { minWidth: 28, minHeight: 28, alignItems: 'center', justifyContent: 'center' },
  tactil: { minHeight: MIN_TOUCH, minWidth: MIN_TOUCH },
  numeros: { flexDirection: 'row', gap: SPACING.sm },
  numerosCol: { flexDirection: 'column' },
  campoNum: { flex: 1, minWidth: 72, gap: 2 },
  label: { fontFamily: fontFamily.semibold, fontSize: 11, color: colors.textSecondary, letterSpacing: 0.3 },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    backgroundColor: colors.surface,
    paddingHorizontal: 8,
    paddingVertical: 6,
    minHeight: 34,
    fontFamily: fontFamily.regular,
    fontSize: fontSizes[13],
    color: colors.textPrimary,
  },
  inputOff: { backgroundColor: colors.bg, color: colors.textMuted },
  selectores: { position: 'relative', zIndex: 2 },
  decision: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: SPACING.xs },
  decisionLabel: { fontSize: fontSizes[12], color: colors.textMuted, marginRight: 4 },
  btnDec: {
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
  },
  btnDecOn: { borderColor: colors.accent, backgroundColor: colors.accentMuted },
  btnDecText: { fontSize: fontSizes[12], color: colors.textPrimary, fontFamily: fontFamily.medium },
  btnDecTextOn: { color: colors.accentPressed, fontFamily: fontFamily.semibold },
  detalle: {
    paddingTop: SPACING.xs,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    gap: 2,
  },
  detalleTexto: { fontSize: fontSizes[12], lineHeight: 17, color: colors.textPrimary },
  detalleMeta: { fontSize: fontSizes[12], color: colors.textMuted },
  btnAnadir: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.accent,
    backgroundColor: colors.surface,
  },
  btnAnadirText: { color: colors.accent, fontFamily: fontFamily.semibold, fontSize: fontSizes[13] },
  btnOff: { opacity: 0.4 },
});
