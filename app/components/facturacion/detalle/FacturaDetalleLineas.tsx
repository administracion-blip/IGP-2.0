import { View, Text, TextInput, TouchableOpacity, Pressable, StyleSheet } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { ImporteMonedaInput } from '../../../components/ImporteMonedaInput';
import { calcularLinea, formatMoneda } from '../../../utils/facturacion';
import { colors, fontSizes, MIN_TOUCH, radius, SPACING } from '../../../constants/theme';
import { useFacturaDetalleModel } from './FacturaDetalleContext';
import { styles, tactil } from './facturaDetalleStyles';
import { FacturaDetalleTotales } from './FacturaDetalleTotales';

/** Tipos de IVA más usados: un toque en lugar de teclear. */
const ATAJOS_IVA = [21, 10, 4, 0] as const;

export function FacturaDetalleLineas() {
  const {
    esEditable,
    addLinea,
    openProductModal,
    layout,
    lineas,
    updateLinea,
    removeLinea,
  } = useFacturaDetalleModel();

  const t = layout.compacto;
  const boton = [styles.btnSmall, t && tactil.boton];
  const textoBoton = [styles.btnSmallText, t && tactil.botonTexto];
  const entradaLinea = [styles.inputSmall, t && tactil.inputLinea];

  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>Líneas de factura</Text>

      {esEditable && (
        <View style={styles.lineasActions}>
          <TouchableOpacity style={boton} onPress={addLinea} accessibilityRole="button">
            <MaterialIcons name="add" size={t ? 20 : 16} color={colors.accent} />
            <Text style={textoBoton}>Añadir línea</Text>
          </TouchableOpacity>
          <TouchableOpacity style={boton} onPress={openProductModal} accessibilityRole="button">
            <MaterialIcons name="inventory" size={t ? 20 : 16} color={colors.accent} />
            <Text style={textoBoton}>Desde producto</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Column headers */}
      {layout.lineasEnTabla && (
        <View style={styles.lineaHeaderRow}>
          <Text style={[styles.lineaHeaderCell, { flex: 3, textAlign: 'left', paddingLeft: 6 }]}>Descripción</Text>
          <Text style={[styles.lineaHeaderCell, { flex: 1 }]}>Cant.</Text>
          <Text style={[styles.lineaHeaderCell, { flex: 1.2 }]}>Precio</Text>
          <Text style={[styles.lineaHeaderCell, { flex: 1 }]}>Dto%</Text>
          <Text style={[styles.lineaHeaderCell, { flex: 1 }]}>IVA%</Text>
          <Text style={[styles.lineaHeaderCell, { flex: 1 }]}>Ret%</Text>
          <Text style={[styles.lineaHeaderCell, { flex: 1.2 }]}>Base</Text>
          <Text style={[styles.lineaHeaderCell, { flex: 1.2 }]}>Total</Text>
          {esEditable && <View style={{ width: t ? MIN_TOUCH : 32 }} />}
        </View>
      )}

      {lineas.map((linea, idx) => {
        const calc = calcularLinea(linea);
        const botonBorrar = esEditable ? (
          <Pressable
            onPress={() => removeLinea(idx)}
            accessibilityRole="button"
            accessibilityLabel={`Eliminar la línea ${idx + 1}`}
            style={t ? tactil.iconoBoton : styles.lineaDeleteBtn}
          >
            <MaterialIcons name="delete-outline" size={t ? 22 : 18} color={colors.danger} />
          </Pressable>
        ) : null;

        // Solo lectura (factura emitida, anulada…): texto en lugar de campos desactivados.
        if (!esEditable) {
          const cantidad = numeroEs(linea.cantidad, 3);
          const descuento = `${numeroEs(linea.descuento_pct, 2)}%`;
          const iva = `${numeroEs(linea.tipo_iva, 2)}%`;
          const retencion = `${numeroEs(linea.retencion_pct, 2)}%`;
          return layout.lineasEnTabla ? (
            <View key={idx} style={styles.lineaRow}>
              <Text style={[styles.lineaCalc, local.celdaLectura, { flex: 3, textAlign: 'left', paddingLeft: 6 }]}>
                {linea.descripcion || '—'}
              </Text>
              <Text style={[styles.lineaCalc, local.celdaLectura, { flex: 1 }]}>{cantidad}</Text>
              <Text style={[styles.lineaCalc, local.celdaLectura, { flex: 1.2 }]}>{formatMoneda(linea.precio_unitario)}</Text>
              <Text style={[styles.lineaCalc, local.celdaLectura, { flex: 1 }]}>{descuento}</Text>
              <Text style={[styles.lineaCalc, local.celdaLectura, { flex: 1 }]}>{iva}</Text>
              <Text style={[styles.lineaCalc, local.celdaLectura, { flex: 1 }]}>{retencion}</Text>
              <Text style={[styles.lineaCalc, local.celdaLectura, { flex: 1.2 }]}>{formatMoneda(calc.base_linea)}</Text>
              <Text style={[styles.lineaCalc, local.celdaLectura, { flex: 1.2, fontWeight: '600' }]}>{formatMoneda(calc.total_linea)}</Text>
            </View>
          ) : (
            <View key={idx} style={styles.lineaCard}>
              <Text style={[styles.lineaCardNum, t && tactil.label]}>Línea {idx + 1}</Text>
              <Text style={styles.readOnlyInline}>{linea.descripcion || '—'}</Text>
              <View style={styles.lineaCardRow}>
                <Dato etiqueta="Cant." valor={cantidad} t={t} />
                <Dato etiqueta="Precio" valor={formatMoneda(linea.precio_unitario)} t={t} />
                <Dato etiqueta="Dto%" valor={descuento} t={t} />
              </View>
              <View style={styles.lineaCardRow}>
                <Dato etiqueta="IVA%" valor={iva} t={t} />
                <Dato etiqueta="Ret%" valor={retencion} t={t} />
                <Dato etiqueta="Base" valor={formatMoneda(calc.base_linea)} t={t} />
              </View>
              <Text style={styles.lineaCardTotal}>Total: {formatMoneda(calc.total_linea)}</Text>
            </View>
          );
        }

        return layout.lineasEnTabla ? (
          <View key={idx} style={styles.lineaRow}>
            <TextInput
              style={[styles.lineaInput, t && tactil.inputLinea, { flex: 3, textAlign: 'left' }]}
              value={linea.descripcion}
              onChangeText={(v) => updateLinea(idx, 'descripcion', v)}
              placeholder="Descripción"
              placeholderTextColor={colors.textMuted}
              accessibilityLabel={`Descripción de la línea ${idx + 1}`}
              editable={esEditable}
            />
            <ImporteMonedaInput
              style={[styles.lineaInput, t && tactil.inputLinea, { flex: 1 }]}
              valor={linea.cantidad}
              onChangeValor={(n) => updateLinea(idx, 'cantidad', String(n))}
              maxDecimales={3}
              editable={esEditable}
            />
            <ImporteMonedaInput
              style={[styles.lineaInput, t && tactil.inputLinea, { flex: 1.2 }]}
              valor={linea.precio_unitario}
              onChangeValor={(n) => updateLinea(idx, 'precio_unitario', String(n))}
              editable={esEditable}
            />
            <TextInput
              style={[styles.lineaInput, t && tactil.inputLinea, { flex: 1 }]}
              value={String(linea.descuento_pct)}
              onChangeText={(v) => updateLinea(idx, 'descuento_pct', v)}
              keyboardType="decimal-pad"
              editable={esEditable}
            />
            <TextInput
              style={[styles.lineaInput, t && tactil.inputLinea, { flex: 1 }]}
              value={String(linea.tipo_iva)}
              onChangeText={(v) => updateLinea(idx, 'tipo_iva', v)}
              keyboardType="decimal-pad"
              editable={esEditable}
            />
            <TextInput
              style={[styles.lineaInput, t && tactil.inputLinea, { flex: 1 }]}
              value={String(linea.retencion_pct)}
              onChangeText={(v) => updateLinea(idx, 'retencion_pct', v)}
              keyboardType="decimal-pad"
              editable={esEditable}
            />
            <Text style={[styles.lineaCalc, { flex: 1.2 }]}>{formatMoneda(calc.base_linea)}</Text>
            <Text style={[styles.lineaCalc, { flex: 1.2 }]}>{formatMoneda(calc.total_linea)}</Text>
            {botonBorrar}
          </View>
        ) : (
          <View key={idx} style={styles.lineaCard}>
            <View style={styles.lineaCardHeader}>
              <Text style={[styles.lineaCardNum, t && tactil.label]}>Línea {idx + 1}</Text>
              {botonBorrar}
            </View>
            <TextInput
              style={[styles.input, t && tactil.input]}
              value={linea.descripcion}
              onChangeText={(v) => updateLinea(idx, 'descripcion', v)}
              placeholder="Descripción"
              placeholderTextColor={colors.textMuted}
              accessibilityLabel={`Descripción de la línea ${idx + 1}`}
              editable={esEditable}
            />
            <View style={styles.lineaCardRow}>
              <View style={styles.lineaCardField}>
                <Text style={[styles.labelSmall, t && tactil.label]}>Cant.</Text>
                <ImporteMonedaInput style={entradaLinea} valor={linea.cantidad} onChangeValor={(n) => updateLinea(idx, 'cantidad', String(n))} maxDecimales={3} editable={esEditable} />
              </View>
              <View style={styles.lineaCardField}>
                <Text style={[styles.labelSmall, t && tactil.label]}>Precio</Text>
                <ImporteMonedaInput style={entradaLinea} valor={linea.precio_unitario} onChangeValor={(n) => updateLinea(idx, 'precio_unitario', String(n))} editable={esEditable} />
              </View>
              <View style={styles.lineaCardField}>
                <Text style={[styles.labelSmall, t && tactil.label]}>Dto%</Text>
                <TextInput style={entradaLinea} value={String(linea.descuento_pct)} onChangeText={(v) => updateLinea(idx, 'descuento_pct', v)} keyboardType="decimal-pad" editable={esEditable} />
              </View>
            </View>
            <View style={styles.lineaCardRow}>
              <View style={styles.lineaCardField}>
                <Text style={[styles.labelSmall, t && tactil.label]}>IVA%</Text>
                <TextInput style={entradaLinea} value={String(linea.tipo_iva)} onChangeText={(v) => updateLinea(idx, 'tipo_iva', v)} keyboardType="decimal-pad" editable={esEditable} />
              </View>
              <View style={styles.lineaCardField}>
                <Text style={[styles.labelSmall, t && tactil.label]}>Ret%</Text>
                <TextInput style={entradaLinea} value={String(linea.retencion_pct)} onChangeText={(v) => updateLinea(idx, 'retencion_pct', v)} keyboardType="decimal-pad" editable={esEditable} />
              </View>
              <View style={styles.lineaCardField}>
                <Text style={[styles.labelSmall, t && tactil.label]}>Base</Text>
                <Text style={styles.lineaCalcSmall}>{formatMoneda(calc.base_linea)}</Text>
              </View>
            </View>
            {esEditable ? (
              <View style={local.atajos} accessibilityLabel={`IVA rápido de la línea ${idx + 1}`}>
                <Text style={[styles.labelSmall, t && tactil.label]}>IVA rápido</Text>
                {ATAJOS_IVA.map((iva) => {
                  const activo = Number(linea.tipo_iva) === iva;
                  return (
                    <Pressable
                      key={iva}
                      onPress={() => updateLinea(idx, 'tipo_iva', String(iva))}
                      accessibilityRole="button"
                      accessibilityLabel={`IVA ${iva}%`}
                      accessibilityState={{ selected: activo }}
                      style={[local.atajo, t && local.atajoTactil, activo && local.atajoActivo]}
                    >
                      <Text style={[local.atajoTexto, activo && local.atajoTextoActivo]}>{iva}%</Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : null}
            <Text style={styles.lineaCardTotal}>Total: {formatMoneda(calc.total_linea)}</Text>
          </View>
        );
      })}

      {/* Resumen totales */}
      <FacturaDetalleTotales />
    </View>
  );
}

/** Número en formato español para el modo lectura (sin decimales de relleno). */
function numeroEs(valor: unknown, decimales: number): string {
  const n = Number(valor);
  if (!Number.isFinite(n)) return '0';
  return n.toLocaleString('es-ES', { maximumFractionDigits: decimales });
}

function Dato({ etiqueta, valor, t }: { etiqueta: string; valor: string; t: boolean }) {
  return (
    <View style={styles.lineaCardField}>
      <Text style={[styles.labelSmall, t && tactil.label]}>{etiqueta}</Text>
      <Text style={styles.lineaCalcSmall}>{valor}</Text>
    </View>
  );
}

const local = StyleSheet.create({
  celdaLectura: { paddingVertical: SPACING.sm },
  atajos: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: SPACING.sm },
  atajo: {
    minHeight: 32,
    minWidth: 52,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACING.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  atajoTactil: { minHeight: MIN_TOUCH },
  atajoActivo: { borderColor: colors.accent, backgroundColor: colors.accentMuted },
  atajoTexto: { fontSize: fontSizes[14], color: colors.textPrimary },
  atajoTextoActivo: { color: colors.accentPressed, fontWeight: '600' },
});
