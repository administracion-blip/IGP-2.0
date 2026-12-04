import { View, Text, ScrollView, ActivityIndicator } from 'react-native';
import { RegistrarPagoModal } from '../../components/RegistrarPagoModal';
import { PanelMovimientosFactura } from '../../components/conciliacion/PanelMovimientosFactura';
import { saldoParaPago } from '../../utils/facturacion';
import { colors } from '../../constants/theme';
import { useFacturaDetalle } from '../../hooks/useFacturaDetalle';
import { FacturaDetalleProvider } from '../../components/facturacion/detalle/FacturaDetalleContext';
import { styles } from '../../components/facturacion/detalle/facturaDetalleStyles';
import { FacturaDetalleCabecera } from '../../components/facturacion/detalle/FacturaDetalleCabecera';
import { FacturaDetalleBannerRemesa } from '../../components/facturacion/detalle/FacturaDetalleBannerRemesa';
import { FacturaDetalleBarraAcciones } from '../../components/facturacion/detalle/FacturaDetalleBarraAcciones';
import { FacturaDetallePartes } from '../../components/facturacion/detalle/FacturaDetallePartes';
import { FacturaDetalleDatos } from '../../components/facturacion/detalle/FacturaDetalleDatos';
import { FacturaDetalleLineas } from '../../components/facturacion/detalle/FacturaDetalleLineas';
import { FacturaDetallePagos } from '../../components/facturacion/detalle/FacturaDetallePagos';
import { FacturaDetalleAdjuntos } from '../../components/facturacion/detalle/FacturaDetalleAdjuntos';
import { FacturaDetalleAuditoria } from '../../components/facturacion/detalle/FacturaDetalleAuditoria';
import { FacturaDetalleModalProducto } from '../../components/facturacion/detalle/FacturaDetalleModalProducto';
import { FacturaDetalleModalEmail } from '../../components/facturacion/detalle/FacturaDetalleModalEmail';

export default function FacturaDetalleScreen() {
  const model = useFacturaDetalle();
  const {
    loading,
    error,
    ToastView,
    ConfirmarView,
    showPagoModal,
    setConciliandoEnPanel,
    setShowPagoModal,
    esVenta,
    pagoInitial,
    emisorNombre,
    fechaEmision,
    fechaReferenciaTarjetaPago,
    datosPagoModal,
    facturaId,
    totales,
    totalCobrado,
    saldoPendiente,
    tipo,
    estado,
    modo,
    emisorId,
    puedeVerConciliacion,
    numFacturaProveedor,
    numeroFactura,
    fechaVencimiento,
    empresaNombre,
    hasPermiso,
    onPagoConciliadoDesdePanel,
    conciliandoEnPanel,
    savingPago,
    alertMsg,
    fetchFactura,
    registrarPago,
  } = model;

  if (loading) {
    return (
      <FacturaDetalleProvider value={model}>
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.accent} />
          <Text style={styles.loadingText}>Cargando factura…</Text>
        </View>
      </FacturaDetalleProvider>
    );
  }

  return (
    <FacturaDetalleProvider value={model}>
      <View style={{ flex: 1 }}>
        <ScrollView style={styles.container} contentContainerStyle={styles.contentContainer}>
          <FacturaDetalleCabecera />
          <FacturaDetalleBannerRemesa />
          <FacturaDetalleBarraAcciones />
          {error ? <Text style={styles.errorText}>{error}</Text> : null}
          <FacturaDetallePartes />
          <FacturaDetalleDatos />
          <FacturaDetalleLineas />
          <FacturaDetallePagos />
          <FacturaDetalleAdjuntos />
          <FacturaDetalleAuditoria />
          <View style={{ height: 40 }} />
          <FacturaDetalleModalProducto />
          <RegistrarPagoModal
            visible={showPagoModal}
            onClose={() => {
              setConciliandoEnPanel(false);
              setShowPagoModal(false);
            }}
            modo="factura"
            variant={esVenta ? 'cobro' : 'pago'}
            initial={pagoInitial}
            empresaPagadoraNombre={emisorNombre}
            fechaFactura={fechaEmision}
            fechaReferenciaTarjeta={fechaReferenciaTarjetaPago}
            datosPago={datosPagoModal}
            habilitarCompensacion={!esVenta}
            facturaId={facturaId}
            saldoOrigen={saldoParaPago({
              total_factura: totales.total_factura,
              total_cobrado: totalCobrado,
              saldo_pendiente: saldoPendiente,
            })}
            avisoSobrepago={tipo === 'IN' && estado === 'pagada'}
            habilitarAplicacionExceso={
              tipo === 'IN'
              && estado !== 'pagada'
              && Math.abs(Number(saldoPendiente) || 0) > 0.001
            }
            onAplicacionExcesoSuccess={() => {
              setShowPagoModal(false);
              alertMsg('Registrado', 'Exceso aplicado correctamente');
              fetchFactura();
            }}
            panelLateral={
              modo === 'editar' && facturaId && String(emisorId ?? '').trim() && puedeVerConciliacion
                ? (
                  <PanelMovimientosFactura
                    idFactura={facturaId}
                    numeroFactura={
                      numFacturaProveedor?.trim() || numeroFactura?.trim() || facturaId
                    }
                    empresaId={String(emisorId ?? '').trim()}
                    tipo={esVenta ? 'OUT' : 'IN'}
                    fechaEmision={fechaEmision}
                    fechaVencimiento={fechaVencimiento}
                    contraparteNombre={empresaNombre}
                    saldoPendiente={Math.abs(Number(saldoPendiente ?? 0))}
                    puedeConciliar={hasPermiso('facturacion.cobrar_pagar')}
                    onConciliado={onPagoConciliadoDesdePanel}
                    onOcupadoChange={setConciliandoEnPanel}
                  />
                )
                : undefined
            }
            bloqueadoPorPanel={conciliandoEnPanel}
            submitting={savingPago}
            onValidationError={alertMsg}
            onSubmit={registrarPago}
          />
          <FacturaDetalleModalEmail />
        </ScrollView>
        {ToastView}
        {ConfirmarView}
      </View>
    </FacturaDetalleProvider>
  );
}
