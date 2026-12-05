import { useEffect, useMemo, useState } from 'react';
import { View, Text, ScrollView, ActivityIndicator, Platform, StyleSheet } from 'react-native';
import { RegistrarPagoModal } from '../../components/RegistrarPagoModal';
import { PanelMovimientosFactura } from '../../components/conciliacion/PanelMovimientosFactura';
import { saldoParaPago } from '../../utils/facturacion';
import { colors, SPACING } from '../../constants/theme';
import { ANCHO_FORMULARIO_FACTURA, PROPORCION_VISOR_FACTURA } from '../../constants/layout';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { useFacturaDetalle } from '../../hooks/useFacturaDetalle';
import { useTecladoAbierto } from '../../hooks/useTecladoAbierto';
import { calcularLayoutFactura } from '../../lib/layoutFactura';
import {
  FacturaDetalleProvider,
  type FacturaDetalleContextValue,
} from '../../components/facturacion/detalle/FacturaDetalleContext';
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
import {
  FacturaDetalleVisor,
  FacturaDetalleVisorHoja,
} from '../../components/facturacion/detalle/FacturaDetalleVisor';
import type { DocumentoFactura } from '../../hooks/useDocumentoFactura';

export default function FacturaDetalleScreen() {
  const model = useFacturaDetalle();
  const bp = useBreakpoint();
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
    adjuntos,
    descargarAdjunto,
  } = model;

  // ── Layout según el área de contenido (la sidebar ocupa 220 px): se mide, no se supone ──
  const [anchoContenido, setAnchoContenido] = useState(bp.width);
  const [visorOculto, setVisorOculto] = useState(false);
  const [hojaAbierta, setHojaAbierta] = useState(false);

  const [adjuntoElegido, setAdjuntoElegido] = useState<string | null>(null);

  /**
   * Adjunto que se pinta en el visor (PDF o imagen) en una factura recibida ya guardada: el que el
   * usuario ha pulsado en la lista de adjuntos o, si no, el primero que se pueda ver.
   */
  const documento = useMemo<DocumentoFactura | null>(() => {
    if (tipo !== 'IN' || modo !== 'editar') return null;
    const sePuedeVer = (a: { tipo?: string }) => !!(a.tipo?.includes('pdf') || a.tipo?.startsWith('image'));
    const adj = adjuntos.find((a) => a.id === adjuntoElegido && sePuedeVer(a)) ?? adjuntos.find(sePuedeVer);
    if (!adj) return null;
    return {
      id: adj.id,
      nombre: adj.nombre,
      tipo: adj.tipo,
      version: `${adj.fileKey}|${adj.subido_en}|${adj.size}`,
    };
  }, [tipo, modo, adjuntos, adjuntoElegido]);

  const layout = calcularLayoutFactura({
    anchoContenido,
    isPhone: bp.isPhone,
    isDesktop: bp.isDesktop,
    shouldStackPanels: bp.shouldStackPanels,
    hayDocumento: documento != null,
    visorOculto,
  });

  // Si al girar o redimensionar ya caben las dos columnas, la hoja sobra.
  useEffect(() => {
    if (layout.cabeVisorEnColumna && hojaAbierta) setHojaAbierta(false);
  }, [layout.cabeVisorEnColumna, hojaAbierta]);

  const teclado = useTecladoAbierto(layout.compacto);
  const soportaVisor = Platform.OS === 'web';

  const valor: FacturaDetalleContextValue = {
    ...model,
    layout,
    tecladoAbierto: teclado.abierto,
    visor: {
      documento,
      soportaVisor,
      oculto: visorOculto,
      hojaAbierta,
      alternar: () => {
        if (!documento) return;
        // App nativa: no hay visor; se usa la descarga/compartir de siempre.
        if (!soportaVisor) {
          void descargarAdjunto(documento.id);
          return;
        }
        if (layout.cabeVisorEnColumna) setVisorOculto((v) => !v);
        else setHojaAbierta(true);
      },
      abrirAdjunto: (id: string) => {
        // App nativa: sin visor, se descarga/comparte el adjunto pulsado.
        if (!soportaVisor) {
          void descargarAdjunto(id);
          return;
        }
        setAdjuntoElegido(id);
        if (layout.cabeVisorEnColumna) setVisorOculto(false);
        else setHojaAbierta(true);
      },
      cerrarHoja: () => setHojaAbierta(false),
    },
  };

  if (loading) {
    return (
      <FacturaDetalleProvider value={valor}>
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.accent} />
          <Text style={styles.loadingText}>Cargando factura…</Text>
        </View>
      </FacturaDetalleProvider>
    );
  }

  const cuerpo = (
    <ScrollView
      style={styles.container}
      contentContainerStyle={[styles.contentContainer, !layout.visorEnColumna && local.contenidoCentrado]}
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets
    >
      {!layout.visorEnColumna ? <FacturaDetalleCabecera /> : null}
      <FacturaDetalleBannerRemesa />
      {error ? <Text style={styles.errorText}>{error}</Text> : null}
      <FacturaDetallePartes />
      <FacturaDetalleDatos />
      <FacturaDetalleLineas />
      <FacturaDetallePagos />
      <FacturaDetalleAdjuntos />
      <FacturaDetalleAuditoria />
      {/* Hueco final: el último campo no queda tapado por el teclado. */}
      <View style={{ height: SPACING.xl + teclado.alto }} />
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
  );

  return (
    <FacturaDetalleProvider value={valor}>
      <View
        style={local.raiz}
        onLayout={(e) => {
          const ancho = Math.round(e.nativeEvent.layout.width);
          if (ancho > 0 && ancho !== anchoContenido) setAnchoContenido(ancho);
        }}
      >
        {layout.visorEnColumna ? (
          <View style={local.cabeceraFija}>
            <FacturaDetalleCabecera />
          </View>
        ) : null}
        {layout.visorEnColumna ? (
          <View style={local.dosColumnas}>
            <View style={local.columnaVisor}>
              <FacturaDetalleVisor />
            </View>
            {cuerpo}
          </View>
        ) : (
          cuerpo
        )}
        <FacturaDetalleBarraAcciones />
        <FacturaDetalleVisorHoja />
        {ToastView}
        {ConfirmarView}
      </View>
    </FacturaDetalleProvider>
  );
}

const local = StyleSheet.create({
  raiz: { flex: 1, backgroundColor: colors.bg },
  /** Sin visor: el formulario se queda en un ancho cómodo y centrado. */
  contenidoCentrado: { width: '100%', maxWidth: ANCHO_FORMULARIO_FACTURA, alignSelf: 'center' },
  cabeceraFija: { paddingHorizontal: SPACING.lg, paddingTop: SPACING.lg },
  dosColumnas: { flex: 1, flexDirection: 'row' },
  columnaVisor: {
    width: `${Math.round(PROPORCION_VISOR_FACTURA * 100)}%`,
    paddingLeft: SPACING.lg,
    paddingBottom: SPACING.lg,
  },
});
