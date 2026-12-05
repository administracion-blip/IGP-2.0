import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { BadgeEstado } from '../../../components/BadgeEstado';
import { BadgeEnRemesa } from '../../../components/BadgeEnRemesa';
import { BadgeAbono } from '../../../components/BadgeAbono';
import { BadgeExceso } from '../../../components/BadgeExceso';
import { formatMoneda, tieneExcesoPendiente } from '../../../utils/facturacion';
import { formatFecha } from '../../../utils/formatFecha';
import { textoEstadoVencimiento } from '../../../utils/plazoVencimiento';
import {
  colors,
  fontFamily,
  fontSizes,
  MIN_TOUCH,
  radius,
  SPACING,
  statusColors,
  typography,
} from '../../../constants/theme';
import { Tarjeta } from '../../ui/Tarjeta';
import { useFacturaDetalleModel } from './FacturaDetalleContext';

/** Cabecera resumen: identidad de la factura y, siempre a la vista, Total · Pendiente · Vence. */
export function FacturaDetalleCabecera() {
  const {
    router,
    backPath,
    titulo,
    modo,
    estado,
    excesoPendiente,
    tipo,
    remesaActiva,
    esVenta,
    esAbono,
    empresaNombre,
    totales,
    saldoPendiente,
    fechaVencimiento,
    estadoVencimientoIn,
    layout,
    visor,
  } = useFacturaDetalleModel();

  const volver = () => {
    if (router.canGoBack()) router.back();
    else router.push(backPath as never);
  };

  const contraparte = String(empresaNombre ?? '').trim();
  const pendiente = Number(saldoPendiente) || 0;
  const hayPendiente = pendiente > 0.001;
  const textoVence = estadoVencimientoIn ? textoEstadoVencimiento(estadoVencimientoIn) : '';

  const botonDocumento = visor.documento ? (
    <Pressable
      onPress={visor.alternar}
      accessibilityRole="button"
      accessibilityLabel={
        layout.visorEnColumna ? 'Ocultar el documento del proveedor' : 'Ver el documento del proveedor'
      }
      style={({ pressed }) => [styles.btnDocumento, pressed && styles.btnDocumentoPulsado]}
    >
      <MaterialIcons name="description" size={18} color={colors.accentPressed} />
      <Text style={styles.btnDocumentoTexto}>
        {layout.visorEnColumna ? 'Ocultar documento' : 'Ver documento'}
      </Text>
    </Pressable>
  ) : null;

  return (
    <Tarjeta style={styles.tarjeta}>
      <View style={[styles.fila, layout.apilado && styles.filaApilada]}>
        <View style={styles.identidad}>
          <Pressable
            onPress={volver}
            accessibilityRole="button"
            accessibilityLabel="Volver al listado"
            style={({ pressed }) => [styles.volver, pressed && styles.volverPulsado]}
          >
            <MaterialIcons name="arrow-back" size={22} color={colors.textStrong} />
          </Pressable>
          <View style={styles.textos}>
            <Text style={styles.titulo} numberOfLines={2} accessibilityRole="header">
              {titulo}
            </Text>
            {contraparte ? (
              <Text style={styles.contraparte} numberOfLines={1}>
                {esVenta ? 'Receptor' : 'Proveedor'}: <Text style={styles.contraparteNombre}>{contraparte}</Text>
              </Text>
            ) : null}
            <View style={styles.badges}>
              {modo === 'editar' && <BadgeEstado estado={estado} />}
              {modo === 'editar' && tieneExcesoPendiente({ exceso_pendiente: excesoPendiente }) ? (
                <BadgeExceso importe={excesoPendiente} />
              ) : null}
              {tipo === 'IN' && remesaActiva ? <BadgeEnRemesa /> : null}
              {esVenta && esAbono ? <BadgeAbono /> : null}
            </View>
          </View>
        </View>

        <View style={[styles.cifras, layout.apilado && styles.cifrasApiladas]}>
          <Cifra etiqueta="Total" valor={formatMoneda(totales.total_factura)} destacada />
          {modo === 'editar' ? (
            <Cifra
              etiqueta="Pendiente"
              valor={formatMoneda(pendiente)}
              color={hayPendiente ? statusColors.warning.text : statusColors.success.text}
            />
          ) : null}
          {fechaVencimiento ? (
            <Cifra
              etiqueta="Vence"
              valor={formatFecha(fechaVencimiento)}
              pista={textoVence}
              color={estadoVencimientoIn?.color}
            />
          ) : null}
        </View>
      </View>
      {botonDocumento ? <View style={styles.accionDocumento}>{botonDocumento}</View> : null}
    </Tarjeta>
  );
}

function Cifra({
  etiqueta,
  valor,
  pista,
  color,
  destacada,
}: {
  etiqueta: string;
  valor: string;
  pista?: string;
  color?: string;
  destacada?: boolean;
}) {
  return (
    <View style={styles.cifra}>
      <Text style={styles.cifraEtiqueta}>{etiqueta}</Text>
      <Text
        style={[styles.cifraValor, destacada && styles.cifraValorGrande, color ? { color } : null]}
        numberOfLines={1}
      >
        {valor}
      </Text>
      {pista ? (
        <Text style={[styles.cifraPista, color ? { color } : null]} numberOfLines={1}>
          {pista}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  tarjeta: { gap: SPACING.md, marginBottom: SPACING.md },
  fila: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: SPACING.lg },
  filaApilada: { flexDirection: 'column', alignItems: 'stretch' },
  identidad: { flexDirection: 'row', alignItems: 'flex-start', gap: SPACING.md, flexShrink: 1, minWidth: 0, flex: 1 },
  volver: {
    width: MIN_TOUCH,
    height: MIN_TOUCH,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  volverPulsado: { backgroundColor: colors.navPressed },
  textos: { flex: 1, minWidth: 0, gap: SPACING.xs },
  titulo: {
    fontFamily: fontFamily.semibold,
    fontSize: fontSizes[20],
    fontWeight: typography.boton.fontWeight,
    color: colors.textStrong,
  },
  contraparte: { fontSize: fontSizes[14], color: colors.textSecondary },
  contraparteNombre: { color: colors.textStrong, fontWeight: '600' },
  badges: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: SPACING.sm },
  cifras: { flexDirection: 'row', alignItems: 'flex-start', gap: SPACING.xl },
  cifrasApiladas: { gap: SPACING.lg, flexWrap: 'wrap', justifyContent: 'space-between' },
  cifra: { gap: 2, minWidth: 0 },
  cifraEtiqueta: { fontSize: fontSizes[12], color: colors.textSecondary },
  cifraValor: {
    fontSize: fontSizes[16],
    fontWeight: '600',
    color: colors.textStrong,
    fontVariant: ['tabular-nums'],
  },
  cifraValorGrande: { fontSize: fontSizes[20], fontWeight: '700' },
  cifraPista: { fontSize: fontSizes[12], color: colors.textSecondary },
  accionDocumento: { flexDirection: 'row' },
  btnDocumento: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    minHeight: MIN_TOUCH,
    paddingHorizontal: SPACING.lg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.accent,
    backgroundColor: colors.surface,
  },
  btnDocumentoPulsado: { backgroundColor: colors.accentMuted },
  btnDocumentoTexto: { fontSize: fontSizes[14], fontWeight: '600', color: colors.accentPressed },
});
