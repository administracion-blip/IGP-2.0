import { View, Text, TextInput, Pressable, ScrollView, ActivityIndicator } from 'react-native';
import { formatMoneda } from '../../../utils/facturacion';
import { colors, MIN_TOUCH, SPACING } from '../../../constants/theme';
import { useBreakpoint } from '../../../hooks/useBreakpoint';
import { useFacturaDetalleModel } from './FacturaDetalleContext';
import { FacturaDetalleModal } from './FacturaDetalleModal';
import { styles, tactil } from './facturaDetalleStyles';

export function FacturaDetalleModalProducto() {
  const {
    layout,
    showProductModal,
    setShowProductModal,
    productoSearch,
    setProductoSearch,
    loadingProductos,
    productosFiltrados,
    selectProducto,
  } = useFacturaDetalleModel();
  const { isPhone } = useBreakpoint();

  const filas =
    productosFiltrados.length === 0 ? (
      <Text style={styles.emptyText}>Sin resultados</Text>
    ) : (
      productosFiltrados.slice(0, 50).map((p) => (
        <Pressable
          key={p.id_producto}
          onPress={() => selectProducto(p)}
          accessibilityRole="button"
          accessibilityLabel={`${p.nombre}, ${formatMoneda(p.precio_venta)}`}
          style={({ pressed }) => [
            styles.productoRow,
            layout.compacto && { minHeight: MIN_TOUCH },
            pressed && { backgroundColor: colors.accentMuted },
          ]}
        >
          <View style={{ flex: 1 }}>
            <Text style={styles.productoNombre}>{p.nombre}</Text>
            <Text style={styles.productoRef}>{p.referencia}</Text>
          </View>
          <Text style={styles.productoPrecio}>{formatMoneda(p.precio_venta)}</Text>
        </Pressable>
      ))
    );

  return (
    <FacturaDetalleModal
      visible={showProductModal}
      titulo="Seleccionar producto"
      onCerrar={() => setShowProductModal(false)}
    >
      <TextInput
        style={[styles.input, layout.compacto && tactil.input]}
        placeholder="Buscar por nombre o referencia…"
        placeholderTextColor={colors.textMuted}
        accessibilityLabel="Buscar producto por nombre o referencia"
        value={productoSearch}
        onChangeText={setProductoSearch}
        autoFocus={!isPhone}
      />
      {loadingProductos ? (
        <ActivityIndicator size="small" color={colors.accent} style={{ marginVertical: SPACING.lg }} />
      ) : isPhone ? (
        // En la hoja a pantalla completa ya hay scroll: la lista no necesita el suyo.
        <View>{filas}</View>
      ) : (
        <ScrollView style={styles.modalScroll} keyboardShouldPersistTaps="handled">{filas}</ScrollView>
      )}
    </FacturaDetalleModal>
  );
}
