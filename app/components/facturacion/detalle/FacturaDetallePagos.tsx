import { View, Text, TouchableOpacity } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { lineasDetalleCompensacion, notaAparteDeCompensacion } from '../../../lib/compensacionFactura';
import { formatMoneda, labelFormaPago } from '../../../utils/facturacion';
import { formatFechaPagoRow } from '../../../utils/formatFecha';
import { colors } from '../../../constants/theme';
import { useFacturaDetalleModel } from './FacturaDetalleContext';
import { styles, tactil } from './facturaDetalleStyles';

export function FacturaDetallePagos() {
  const {
    layout,
    puedeRegistrarPago,
    modo,
    pagos,
    esVenta,
    abrirModalPago,
  } = useFacturaDetalleModel();

  return (
    (puedeRegistrarPago || (modo === 'editar' && pagos.length > 0)) && (
      <View style={styles.section}>
        <View style={styles.sectionHeaderRow}>
          <Text style={styles.sectionTitle}>
            {esVenta ? 'Cobros' : 'Pagos'}
          </Text>
          {puedeRegistrarPago ? (
            <TouchableOpacity
              style={[styles.btnSmall, layout.compacto && tactil.boton]}
              onPress={abrirModalPago}
              accessibilityRole="button"
            >
              <MaterialIcons name="add" size={layout.compacto ? 20 : 16} color={colors.accent} />
              <Text style={[styles.btnSmallText, layout.compacto && tactil.botonTexto]}>Registrar {esVenta ? 'cobro' : 'pago'}</Text>
            </TouchableOpacity>
          ) : null}
        </View>

        {pagos.length === 0 ? (
          <Text style={styles.emptyText}>No hay {esVenta ? 'cobros' : 'pagos'} registrados</Text>
        ) : (
          pagos.map((p) => {
            const compensaciones = lineasDetalleCompensacion(p.compensacion_detalle);
            const nota = compensaciones.length > 0 ? notaAparteDeCompensacion(p.observaciones) : p.observaciones;
            return (
            <View key={p.id_pago} style={styles.pagoRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.pagoFecha}>{formatFechaPagoRow(p.fecha)}</Text>
                <Text style={styles.pagoMeta}>
                  {labelFormaPago(p.metodo_pago)}
                  {compensaciones.length === 0 && p.referencia ? ` · ${p.referencia}` : ''}
                </Text>
                {compensaciones.map((c) => (
                  <View key={c.id || c.principal}>
                    <Text style={styles.pagoObs}>Compensación con: {c.principal}</Text>
                    {c.id ? <Text style={styles.pagoObs}>Id: {c.id}</Text> : null}
                  </View>
                ))}
                {nota ? <Text style={styles.pagoObs}>{nota}</Text> : null}
                <Text style={styles.pagoAutor}>{p.creado_por_nombre} – {p.creado_en}</Text>
              </View>
              <Text style={styles.pagoImporte}>{formatMoneda(p.importe)}</Text>
            </View>
            );
          })
        )}
      </View>
    )
  );
}
