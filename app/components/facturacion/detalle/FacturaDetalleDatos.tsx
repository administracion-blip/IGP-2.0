import { View, Text, TextInput, TouchableOpacity, StyleSheet } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { InputFecha } from '../../../components/InputFecha';
import { CampoIdDocumentoFacturaRecibida } from '../../../components/CampoIdDocumentoFacturaRecibida';
import { CampoIdFactura } from '../../../components/CampoIdFactura';
import { CampoConceptoRemesaFacturaRecibida } from '../../../components/CampoConceptoRemesaFacturaRecibida';
import { SelectorDesplegable } from '../../../components/SelectorDesplegable';
import { FORMAS_PAGO, labelFormaPago, opcionesCondicionesPago } from '../../../utils/facturacion';
import { formatFecha, textoFechaContabilizacionGasto } from '../../../utils/formatFecha';
import { etiquetaPlazo, textoEstadoVencimiento } from '../../../utils/plazoVencimiento';
import { fechaEmisionMaximaPermitidaIso } from '../../../lib/fechaEmisionLimite';
import { colors, statusColors } from '../../../constants/theme';
import { useFacturaDetalleModel } from './FacturaDetalleContext';
import { styles, tactil } from './facturaDetalleStyles';

export function FacturaDetalleDatos() {
  const {
    layout,
    esVenta,
    seriesFiltradas,
    serie,
    setSerie,
    esEditable,
    numeroProvisionalVenta,
    modo,
    numeroFactura,
    previewNumFactura,
    emisorId,
    mostrarIdFactura,
    facturaId,
    fechaEmision,
    setFechaEmision,
    fechaOperacion,
    setFechaOperacion,
    fechaVencimiento,
    onChangeFechaVencimiento,
    tipo,
    plazoProveedorDias,
    vencimientoSegunProveedor,
    vencimientoManual,
    aplicarPlazoProveedor,
    estadoVencimientoIn,
    condicionesPago,
    onSeleccionarCondicionesPago,
    formaPago,
    setFormaPago,
    numFacturaProveedor,
    setNumFacturaProveedor,
    fechaContabilizacionIso,
    contabilizadoPor,
    creadoEn,
    emisorNombre,
    empresaNombre,
    observaciones,
    setObservaciones,
    localId,
    setLocalId,
    locales,
    setEsAbono,
    esAbono,
    avisoAbono,
  } = useFacturaDetalleModel();

  // Columnas según el ancho del formulario (no de la ventana): 3 en escritorio, 2 en tablet, 1 en móvil.
  /** Fecha ISO para mostrar como texto (solo lectura). */
  const textoFecha = (iso: string) => (iso ? formatFecha(iso) : '—');
  const etiqueta = [styles.label, layout.compacto && tactil.label];
  const entrada = [styles.input, layout.compacto && tactil.input];
  // Fechas: en tablet y móvil, mismo alto y texto de 16 px que el resto de campos.
  const estiloFecha = layout.compacto ? StyleSheet.flatten([styles.input, tactil.input]) : undefined;
  const campo = {
    flexBasis: layout.columnasDatos === 3 ? '31.5%' : layout.columnasDatos === 2 ? '48%' : '100%',
  } as const;

  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>Datos de la factura</Text>
      <View style={[styles.formGrid, layout.columnasDatos > 1 && styles.formGridWide]}>
        {/* Serie */}
        <View style={[styles.field, campo]}>
          <Text style={etiqueta}>Serie {esVenta ? '*' : ''}</Text>
          {seriesFiltradas.length === 0 ? (
            <Text style={styles.pickerPlaceholder}>Sin series disponibles</Text>
          ) : esEditable ? (
            <SelectorDesplegable
              icono="tag"
              tituloLista="Serie"
              iconoLista="tag"
              accessibilityLabel="Serie"
              valorId={serie}
              placeholder="Selecciona una serie"
              opciones={seriesFiltradas.map((s) => ({ id: s.serie, titulo: `${s.serie} – ${s.descripcion}` }))}
              onSeleccionar={setSerie}
            />
          ) : (
            <Text style={styles.readOnlyInline}>
              {serie
                ? (() => {
                    const s = seriesFiltradas.find((x) => x.serie === serie);
                    return s ? `${s.serie} – ${s.descripcion}` : serie;
                  })()
                : '—'}
            </Text>
          )}
        </View>

        {/* Nº Factura */}
        <View style={[styles.field, campo]}>
          <Text style={etiqueta}>Nº de factura</Text>
          {numeroProvisionalVenta ? (
            <>
              <Text style={styles.numeroFacturaProvisional}>Provisional</Text>
              <Text style={styles.numeroFacturaHint}>El número se asignará al emitir la factura</Text>
            </>
          ) : modo === 'editar' && numeroFactura ? (
            <Text style={styles.numeroFacturaText}>{numeroFactura}</Text>
          ) : previewNumFactura ? (
            <Text style={styles.numeroFacturaPreview}>{previewNumFactura}</Text>
          ) : (
            <Text style={styles.numeroFacturaAuto}>
              {esVenta
                ? (!emisorId ? 'Seleccione emisor y serie' : !serie ? 'Seleccione una serie' : 'Calculando...')
                : 'Se genera automáticamente al guardar'}
            </Text>
          )}
        </View>

        {mostrarIdFactura ? (
          <View style={[styles.field, campo]}>
            <CampoIdFactura idFactura={facturaId} />
          </View>
        ) : null}

        {/* Fecha emisión */}
        <View style={[styles.field, campo]}>
          <Text style={etiqueta}>Fecha emisión *</Text>
          {esEditable ? (
            <InputFecha
              valueIso={fechaEmision}
              onChangeIso={setFechaEmision}
              style={estiloFecha}
              placeholder="dd/mm/aaaa"
              maxIso={modo === 'crear' ? fechaEmisionMaximaPermitidaIso() : undefined}
            />
          ) : (
            <Text style={styles.readOnlyInline}>{textoFecha(fechaEmision)}</Text>
          )}
        </View>

        {/* Fecha operación */}
        <View style={[styles.field, campo]}>
          <Text style={etiqueta}>Fecha operación</Text>
          {esEditable ? (
            <InputFecha valueIso={fechaOperacion} onChangeIso={setFechaOperacion} placeholder="dd/mm/aaaa" style={estiloFecha} />
          ) : (
            <Text style={styles.readOnlyInline}>{textoFecha(fechaOperacion)}</Text>
          )}
        </View>

        {/* Fecha vencimiento */}
        <View style={[styles.field, campo]}>
          <Text style={etiqueta}>Fecha vencimiento</Text>
          {esEditable ? (
            <InputFecha valueIso={fechaVencimiento} onChangeIso={onChangeFechaVencimiento} placeholder="dd/mm/aaaa" style={estiloFecha} />
          ) : (
            <Text style={styles.readOnlyInline}>{textoFecha(fechaVencimiento)}</Text>
          )}
          {tipo === 'IN' && plazoProveedorDias != null ? (
            vencimientoSegunProveedor && fechaVencimiento === vencimientoSegunProveedor ? (
              <Text style={styles.vencHint}>Según plazo del proveedor: {etiquetaPlazo(plazoProveedorDias)}</Text>
            ) : vencimientoManual && esEditable ? (
              <TouchableOpacity
                onPress={() => aplicarPlazoProveedor(plazoProveedorDias)}
                accessibilityRole="button"
                hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                style={layout.compacto ? styles.vencLinkTouch : undefined}
              >
                <Text style={styles.vencLink}>
                  Restablecer según proveedor ({etiquetaPlazo(plazoProveedorDias)})
                </Text>
              </TouchableOpacity>
            ) : null
          ) : null}
          {estadoVencimientoIn ? (
            <Text style={[styles.vencEstado, { color: estadoVencimientoIn.color }]}>
              {textoEstadoVencimiento(estadoVencimientoIn)}
            </Text>
          ) : null}
        </View>

        {/* Condiciones + forma de pago: una fila, ambos desplegables */}
        <View style={[styles.field, styles.fieldCondFormaRow]}>
          <View style={styles.condFormaCol}>
            <Text style={etiqueta}>Condiciones de pago</Text>
            {esEditable ? (
              <SelectorDesplegable
                icono="event"
                tituloLista="Condiciones de pago"
                iconoLista="event"
                valorId={condicionesPago}
                opciones={opcionesCondicionesPago(condicionesPago).map((c) => ({ id: c, titulo: c }))}
                onSeleccionar={onSeleccionarCondicionesPago}
              />
            ) : (
              <Text style={styles.readOnlyInline}>{condicionesPago}</Text>
            )}
          </View>
          <View style={styles.condFormaCol}>
            <Text style={etiqueta}>Forma de pago</Text>
            {esEditable ? (
              <SelectorDesplegable
                icono="payments"
                tituloLista="Forma de pago"
                iconoLista="payments"
                valorId={formaPago}
                opciones={FORMAS_PAGO.map((fp) => ({ id: fp, titulo: labelFormaPago(fp), icono: 'payments' as const }))}
                onSeleccionar={(id) => setFormaPago(id)}
              />
            ) : (
              <Text style={styles.readOnlyInline}>{labelFormaPago(formaPago)}</Text>
            )}
          </View>
        </View>

        {/* IN-only fields */}
        {tipo === 'IN' && (
          <>
            <View style={[styles.field, campo]}>
              <Text style={etiqueta}>Nº factura proveedor</Text>
              {esEditable ? (
                <TextInput
                  style={entrada}
                  value={numFacturaProveedor}
                  onChangeText={setNumFacturaProveedor}
                  placeholder="Referencia del proveedor"
                  placeholderTextColor={colors.textMuted}
                />
              ) : (
                <Text style={styles.readOnlyInline}>{numFacturaProveedor.trim() || '—'}</Text>
              )}
            </View>
            <View style={[styles.field, campo]}>
              <Text style={etiqueta}>Fecha contabilización</Text>
              {/* Siempre es dato de solo lectura: lo fija el servidor al crear la factura. */}
              <Text style={styles.readOnlyInline}>
                {textoFechaContabilizacionGasto({
                  fechaContabilizacion: fechaContabilizacionIso,
                  contabilizadoPor,
                  creadoEn,
                }) || '—'}
              </Text>
            </View>
            <CampoIdDocumentoFacturaRecibida
              empresaNombre={emisorNombre}
              fechaEmision={fechaEmision}
              proveedorNombre={empresaNombre}
              numeroFacturaProveedor={numFacturaProveedor}
            />
            <CampoConceptoRemesaFacturaRecibida
              numeroFacturaProveedor={numFacturaProveedor}
              numeroFactura={numeroFactura || previewNumFactura}
              proveedorNombre={empresaNombre}
              observaciones={observaciones}
            />
          </>
        )}

        {/* Local */}
        <View style={[styles.field, campo]}>
          <Text style={etiqueta}>Local</Text>
          {esEditable ? (
            <SelectorDesplegable
              icono="storefront"
              tituloLista="Local"
              iconoLista="storefront"
              accessibilityLabel="Local"
              valorId={localId}
              opciones={[
                { id: '', titulo: 'Sin local' },
                ...locales.map((l) => ({ id: l.id_local, titulo: l.nombre })),
              ]}
              onSeleccionar={setLocalId}
            />
          ) : (
            <Text style={styles.readOnlyInline}>
              {locales.find((l) => l.id_local === localId)?.nombre ?? 'Sin local'}
            </Text>
          )}
        </View>

        {/* Es abono: en ventas el total solo puede ser negativo si el documento es un abono */}
        {esVenta && esEditable && (
          <View style={[styles.field, styles.fieldFull]}>
            <TouchableOpacity
              style={styles.checkRow}
              onPress={() => setEsAbono((v) => !v)}
              activeOpacity={0.7}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: esAbono }}
              accessibilityLabel="Es abono (importes en negativo)"
            >
              <MaterialIcons
                name={esAbono ? 'check-box' : 'check-box-outline-blank'}
                size={20}
                color={esAbono ? statusColors.danger.text : colors.textMuted}
              />
              <Text style={styles.checkLabel}>Es abono (importes en negativo)</Text>
            </TouchableOpacity>
            <Text style={styles.checkHint}>
              Márcalo para devolver importe (por ejemplo, abonos de rappel). Solo puede cambiarse mientras es un borrador.
            </Text>
          </View>
        )}

        {avisoAbono ? (
          <View style={[styles.field, styles.fieldFull, styles.avisoAbonoBox]}>
            <MaterialIcons name="warning" size={16} color={statusColors.warning.text} />
            <Text style={styles.avisoAbonoText}>{avisoAbono}</Text>
          </View>
        ) : null}

        {/* Observaciones */}
        <View style={[styles.field, styles.fieldFull]}>
          <Text style={etiqueta}>Observaciones</Text>
          {esEditable ? (
            <TextInput
              style={[entrada, styles.inputMultiline, layout.compacto && tactil.inputMultiline]}
              value={observaciones}
              onChangeText={setObservaciones}
              placeholder="Notas internas o para el cliente…"
              placeholderTextColor={colors.textMuted}
              multiline
              numberOfLines={3}
            />
          ) : (
            <Text style={styles.readOnlyInline}>{observaciones.trim() || '—'}</Text>
          )}
        </View>
      </View>
    </View>
  );
}
