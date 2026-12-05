import { StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useBreakpoint } from '../../../hooks/useBreakpoint';
import { useDocumentoFactura } from '../../../hooks/useDocumentoFactura';
import { PreviewDocumentoArchivo } from '../../PreviewDocumentoArchivo';
import { Boton } from '../../ui/Boton';
import { EstadoVacio } from '../../ui/EstadoVacio';
import { HojaPantallaCompleta } from '../../ui/HojaPantallaCompleta';
import { Skeleton } from '../../ui/Skeleton';
import { Tarjeta } from '../../ui/Tarjeta';
import { colors, fontSizes, radius, SPACING } from '../../../constants/theme';
import { useFacturaDetalleModel } from './FacturaDetalleContext';

/**
 * Documento del proveedor para cotejarlo mientras se teclea. Se monta solo cuando está a la
 * vista (columna izquierda o hoja), así no descarga nada si nadie lo mira.
 */
export function FacturaDetalleVisor({ enHoja = false }: { enHoja?: boolean }) {
  const { facturaId, visor } = useFacturaDetalleModel();
  const documento = visor.documento;
  const { previewUrl, cargando, error, reintentar } = useDocumentoFactura(facturaId, documento, true);

  if (!documento) return null;

  const cuerpo = cargando ? (
    <View style={styles.cargando} accessibilityLabel="Cargando el documento">
      <Skeleton alto={24} ancho="60%" />
      <Skeleton alto={320} />
    </View>
  ) : error ? (
    <EstadoVacio
      icon="error-outline"
      mensaje={error}
      accion={<Boton titulo="Reintentar" variante="secundario" onPress={reintentar} />}
    />
  ) : (
    <PreviewDocumentoArchivo
      archivo={{ nombre: documento.nombre, tipo: documento.tipo, previewUrl }}
      tituloIframe="Documento del proveedor"
    />
  );

  const marco = <View style={styles.marco}>{cuerpo}</View>;

  if (enHoja) return marco;

  return (
    <Tarjeta style={styles.tarjeta}>
      <View style={styles.cabecera}>
        <MaterialIcons name="description" size={18} color={colors.textSecondary} />
        <Text style={styles.titulo} numberOfLines={1}>
          {documento.nombre}
        </Text>
      </View>
      {marco}
    </Tarjeta>
  );
}

/** Hoja a pantalla completa con el documento: cuando no caben las dos columnas. */
export function FacturaDetalleVisorHoja() {
  const { visor } = useFacturaDetalleModel();
  const { height } = useBreakpoint();
  if (!visor.soportaVisor || !visor.documento) return null;
  return (
    <HojaPantallaCompleta visible={visor.hojaAbierta} titulo="Documento del proveedor" onCerrar={visor.cerrarHoja}>
      {visor.hojaAbierta ? (
        <View style={{ height: Math.max(360, height - 160) }}>
          <FacturaDetalleVisor enHoja />
        </View>
      ) : null}
    </HojaPantallaCompleta>
  );
}

const styles = StyleSheet.create({
  tarjeta: { flex: 1, gap: SPACING.md, padding: SPACING.md },
  cabecera: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  titulo: { flex: 1, fontSize: fontSizes[14], fontWeight: '600', color: colors.textStrong },
  marco: {
    flex: 1,
    minHeight: 240,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bg,
    overflow: 'hidden',
  },
  cargando: { padding: SPACING.lg, gap: SPACING.md },
});
