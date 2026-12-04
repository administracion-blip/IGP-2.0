import { View, Text, TextInput, TouchableOpacity, ScrollView, ActivityIndicator, Modal, Pressable } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { formatMoneda } from '../../../utils/facturacion';
import { colors, SPACING } from '../../../constants/theme';
import { useFacturaDetalleModel } from './FacturaDetalleContext';
import { styles } from './facturaDetalleStyles';

export function FacturaDetalleModalProducto() {
  const {
    showProductModal,
    setShowProductModal,
    productoSearch,
    setProductoSearch,
    loadingProductos,
    productosFiltrados,
    selectProducto,
  } = useFacturaDetalleModel();

  return (
    <Modal visible={showProductModal} transparent animationType="fade">
      <Pressable style={styles.modalOverlay} onPress={() => setShowProductModal(false)}>
        <Pressable style={styles.modalContent} onPress={(e) => e.stopPropagation()}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>Seleccionar producto</Text>
            <TouchableOpacity onPress={() => setShowProductModal(false)}>
              <MaterialIcons name="close" size={22} color={colors.textPrimary} />
            </TouchableOpacity>
          </View>
          <TextInput
            style={styles.input}
            placeholder="Buscar por nombre o referencia…"
            placeholderTextColor={colors.textMuted}
            value={productoSearch}
            onChangeText={setProductoSearch}
            autoFocus
          />
          {loadingProductos ? (
            <ActivityIndicator size="small" color={colors.accent} style={{ marginVertical: SPACING.lg }} />
          ) : (
            <ScrollView style={styles.modalScroll}>
              {productosFiltrados.length === 0 ? (
                <Text style={styles.emptyText}>Sin resultados</Text>
              ) : (
                productosFiltrados.slice(0, 50).map((p) => (
                  <TouchableOpacity key={p.id_producto} style={styles.productoRow} onPress={() => selectProducto(p)}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.productoNombre}>{p.nombre}</Text>
                      <Text style={styles.productoRef}>{p.referencia}</Text>
                    </View>
                    <Text style={styles.productoPrecio}>{formatMoneda(p.precio_venta)}</Text>
                  </TouchableOpacity>
                ))
              )}
            </ScrollView>
          )}
        </Pressable>
      </Pressable>
    </Modal>
  );
}
