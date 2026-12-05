import { View } from 'react-native';
import { ResumenTotales } from '../../../components/ResumenTotales';
import { useFacturaDetalleModel } from './FacturaDetalleContext';
import { styles } from './facturaDetalleStyles';

export function FacturaDetalleTotales() {
  const {
    layout,
    totales,
    modo,
    totalCobrado,
    saldoPendiente,
    excesoPendiente,
  } = useFacturaDetalleModel();

  return (
    // Escritorio: bloque a la derecha, bajo la columna de importes. Tablet y móvil: a todo el ancho.
    <View style={[styles.totalesWrap, layout.compacto && { alignItems: 'stretch' }]}>
      <ResumenTotales
        comodo={layout.compacto}
        base_imponible={totales.base_imponible}
        total_iva={totales.total_iva}
        total_retencion={totales.total_retencion}
        total_factura={totales.total_factura}
        desglose_iva={totales.desglose_iva}
        desglose_retencion={totales.desglose_retencion}
        total_cobrado={modo === 'editar' ? totalCobrado : undefined}
        saldo_pendiente={modo === 'editar' && saldoPendiente > 0 ? saldoPendiente : undefined}
        exceso_pendiente={modo === 'editar' ? excesoPendiente : undefined}
      />
    </View>
  );
}
