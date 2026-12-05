import { View, Text, TextInput, TouchableOpacity } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { ImporteMonedaInput } from '../../../components/ImporteMonedaInput';
import { calcularLinea, formatMoneda } from '../../../utils/facturacion';
import { colors } from '../../../constants/theme';
import { useFacturaDetalleModel } from './FacturaDetalleContext';
import { styles } from './facturaDetalleStyles';
import { FacturaDetalleTotales } from './FacturaDetalleTotales';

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

  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>Líneas de factura</Text>

      {esEditable && (
        <View style={styles.lineasActions}>
          <TouchableOpacity style={styles.btnSmall} onPress={addLinea}>
            <MaterialIcons name="add" size={16} color={colors.accent} />
            <Text style={styles.btnSmallText}>Añadir línea</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.btnSmall} onPress={openProductModal}>
            <MaterialIcons name="inventory" size={16} color={colors.accent} />
            <Text style={styles.btnSmallText}>Desde producto</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Column headers */}
      {layout.lineasEnTabla && (
        <View style={styles.lineaHeaderRow}>
          <Text style={[styles.lineaHeaderCell, { flex: 3, textAlign: 'left', paddingLeft: 6 }]}>Descripción</Text>
          <Text style={[styles.lineaHeaderCell, { flex: 1 }]}>Cant.</Text>
          <Text style={[styles.lineaHeaderCell, { flex: 1 }]}>Precio</Text>
          <Text style={[styles.lineaHeaderCell, { flex: 1 }]}>Dto%</Text>
          <Text style={[styles.lineaHeaderCell, { flex: 1 }]}>IVA%</Text>
          <Text style={[styles.lineaHeaderCell, { flex: 1 }]}>Ret%</Text>
          <Text style={[styles.lineaHeaderCell, { flex: 1.2 }]}>Base</Text>
          <Text style={[styles.lineaHeaderCell, { flex: 1.2 }]}>Total</Text>
          {esEditable && <View style={{ width: 32 }} />}
        </View>
      )}

      {lineas.map((linea, idx) => {
        const calc = calcularLinea(linea);
        return layout.lineasEnTabla ? (
          <View key={idx} style={styles.lineaRow}>
            <TextInput
              style={[styles.lineaInput, { flex: 3, textAlign: 'left' }]}
              value={linea.descripcion}
              onChangeText={(v) => updateLinea(idx, 'descripcion', v)}
              placeholder="Descripción"
              placeholderTextColor={colors.textMuted}
              editable={esEditable}
            />
            <ImporteMonedaInput
              style={[styles.lineaInput, { flex: 1 }]}
              valor={linea.cantidad}
              onChangeValor={(n) => updateLinea(idx, 'cantidad', String(n))}
              maxDecimales={3}
              editable={esEditable}
            />
            <ImporteMonedaInput
              style={[styles.lineaInput, { flex: 1.2 }]}
              valor={linea.precio_unitario}
              onChangeValor={(n) => updateLinea(idx, 'precio_unitario', String(n))}
              editable={esEditable}
            />
            <TextInput
              style={[styles.lineaInput, { flex: 1 }]}
              value={String(linea.descuento_pct)}
              onChangeText={(v) => updateLinea(idx, 'descuento_pct', v)}
              keyboardType="decimal-pad"
              editable={esEditable}
            />
            <TextInput
              style={[styles.lineaInput, { flex: 1 }]}
              value={String(linea.tipo_iva)}
              onChangeText={(v) => updateLinea(idx, 'tipo_iva', v)}
              keyboardType="decimal-pad"
              editable={esEditable}
            />
            <TextInput
              style={[styles.lineaInput, { flex: 1 }]}
              value={String(linea.retencion_pct)}
              onChangeText={(v) => updateLinea(idx, 'retencion_pct', v)}
              keyboardType="decimal-pad"
              editable={esEditable}
            />
            <Text style={[styles.lineaCalc, { flex: 1.2 }]}>{formatMoneda(calc.base_linea)}</Text>
            <Text style={[styles.lineaCalc, { flex: 1.2 }]}>{formatMoneda(calc.total_linea)}</Text>
            {esEditable && (
              <TouchableOpacity style={styles.lineaDeleteBtn} onPress={() => removeLinea(idx)}>
                <MaterialIcons name="delete-outline" size={18} color={colors.danger} />
              </TouchableOpacity>
            )}
          </View>
        ) : (
          <View key={idx} style={styles.lineaCard}>
            <View style={styles.lineaCardHeader}>
              <Text style={styles.lineaCardNum}>Línea {idx + 1}</Text>
              {esEditable && (
                <TouchableOpacity onPress={() => removeLinea(idx)}>
                  <MaterialIcons name="delete-outline" size={18} color={colors.danger} />
                </TouchableOpacity>
              )}
            </View>
            <TextInput
              style={styles.input}
              value={linea.descripcion}
              onChangeText={(v) => updateLinea(idx, 'descripcion', v)}
              placeholder="Descripción"
              placeholderTextColor={colors.textMuted}
              editable={esEditable}
            />
            <View style={styles.lineaCardRow}>
              <View style={styles.lineaCardField}>
                <Text style={styles.labelSmall}>Cant.</Text>
                <ImporteMonedaInput style={styles.inputSmall} valor={linea.cantidad} onChangeValor={(n) => updateLinea(idx, 'cantidad', String(n))} maxDecimales={3} editable={esEditable} />
              </View>
              <View style={styles.lineaCardField}>
                <Text style={styles.labelSmall}>Precio</Text>
                <ImporteMonedaInput style={styles.inputSmall} valor={linea.precio_unitario} onChangeValor={(n) => updateLinea(idx, 'precio_unitario', String(n))} editable={esEditable} />
              </View>
              <View style={styles.lineaCardField}>
                <Text style={styles.labelSmall}>Dto%</Text>
                <TextInput style={styles.inputSmall} value={String(linea.descuento_pct)} onChangeText={(v) => updateLinea(idx, 'descuento_pct', v)} keyboardType="decimal-pad" editable={esEditable} />
              </View>
            </View>
            <View style={styles.lineaCardRow}>
              <View style={styles.lineaCardField}>
                <Text style={styles.labelSmall}>IVA%</Text>
                <TextInput style={styles.inputSmall} value={String(linea.tipo_iva)} onChangeText={(v) => updateLinea(idx, 'tipo_iva', v)} keyboardType="decimal-pad" editable={esEditable} />
              </View>
              <View style={styles.lineaCardField}>
                <Text style={styles.labelSmall}>Ret%</Text>
                <TextInput style={styles.inputSmall} value={String(linea.retencion_pct)} onChangeText={(v) => updateLinea(idx, 'retencion_pct', v)} keyboardType="decimal-pad" editable={esEditable} />
              </View>
              <View style={styles.lineaCardField}>
                <Text style={styles.labelSmall}>Base</Text>
                <Text style={styles.lineaCalcSmall}>{formatMoneda(calc.base_linea)}</Text>
              </View>
            </View>
            <Text style={styles.lineaCardTotal}>Total: {formatMoneda(calc.total_linea)}</Text>
          </View>
        );
      })}

      {/* Resumen totales */}
      <FacturaDetalleTotales />
    </View>
  );
}
