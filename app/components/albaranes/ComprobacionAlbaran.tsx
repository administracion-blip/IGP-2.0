import { useState, type ReactNode } from 'react';
import { Platform, StyleSheet, Text, TextInput, TouchableOpacity, View, type TextStyle } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { colors, fontFamily, fontSizes, inputCursorProps, inputCursorStyle, radius, SPACING, statusColors } from '../../constants/theme';
import { MIN_TOUCH } from '../../constants/layout';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { formatFecha } from '../../utils/formatFecha';
import { formatMoneda } from '../../utils/formatMoneda';
import { InputFecha } from '../InputFecha';
import { estiloCampoFechaCompacto } from '../RangoFechas';
import {
  textoDuplicado,
  type AlbaranDetalle,
  type ClaveComprobacion,
  type Comprobacion,
  type Duplicado,
  type EstadoComprobacion,
} from '../../lib/albaranesProveedor';

type Props = {
  albaran: AlbaranDetalle;
  comprobacion: Comprobacion[];
  /** Sustituye el nombre del proveedor por el selector cuando se puede cambiar. */
  editorProveedor?: ReactNode;
  numero?: string;
  fechaAlbaran?: string;
  editable?: boolean;
  onNumero?: (valor: string) => void;
  onFecha?: (iso: string) => void;
  onTerminarCampo?: () => void;
  onAbrirDuplicado?: (albaranId: string) => void;
};

/** Cabecera en una fila de chips. Nº y fecha se editan en el propio chip. */
export function ComprobacionAlbaran({
  albaran,
  comprobacion,
  editorProveedor,
  numero,
  fechaAlbaran,
  editable,
  onNumero,
  onFecha,
  onTerminarCampo,
  onAbrirDuplicado,
}: Props) {
  const porClave = new Map<ClaveComprobacion, Comprobacion>(comprobacion.map((c) => [c.clave, c]));
  const t = albaran.totalesLeidos;
  const [proveedorAbierto, setProveedorAbierto] = useState(false);
  const [duplicadoAbierto, setDuplicadoAbierto] = useState(false);
  const dup = porClave.get('duplicado');
  const puedeEditar = editable === true;

  return (
    <View style={styles.wrap}>
      <View style={styles.chips}>
        <TouchableOpacity
          style={styles.chip}
          onPress={() => editorProveedor && setProveedorAbierto((v) => !v)}
          disabled={!editorProveedor}
        >
          <Text style={styles.chipLabel}>Proveedor</Text>
          <Text style={styles.chipValor} numberOfLines={1}>{albaran.proveedorNombre || 'Sin proveedor'}</Text>
        </TouchableOpacity>

        <View style={styles.chip}>
          <Text style={styles.chipLabel}>Nº</Text>
          <TextInput
            style={[styles.chipInput, Platform.OS === 'web' ? (inputCursorStyle as TextStyle) : null]}
            value={numero ?? albaran.numeroProveedor ?? ''}
            editable={puedeEditar && !!onNumero}
            onChangeText={onNumero}
            onBlur={onTerminarCampo}
            placeholder="Sin número"
            placeholderTextColor={colors.textMuted}
            autoCorrect={false}
            {...inputCursorProps}
          />
        </View>

        <View style={styles.chip}>
          <Text style={styles.chipLabel}>Fecha</Text>
          <InputFecha
            compact
            editable={puedeEditar && !!onFecha}
            valueIso={fechaAlbaran ?? albaran.fechaAlbaran ?? ''}
            onChangeIso={(iso) => {
              onFecha?.(iso);
              onTerminarCampo?.();
            }}
            style={estiloCampoFechaCompacto}
          />
          <Text style={styles.chipExtra}>Impresa {formatFecha(albaran.fechaProveedor)}</Text>
        </View>

        <View style={styles.chip}>
          <Text style={styles.chipLabel}>Totales</Text>
          <Text style={styles.chipValor}>
            {`Base ${formatMoneda(t?.base)} · IVA ${formatMoneda(t?.iva)} · ${formatMoneda(t?.total)}`}
          </Text>
        </View>

        {dup ? (
          <TouchableOpacity style={styles.chip} onPress={() => setDuplicadoAbierto((v) => !v)}>
            <Text style={styles.chipLabel}>Duplicado</Text>
            <Text style={[styles.chipValor, textoColor(dup.estado)]}>{dup.texto || '—'}</Text>
          </TouchableOpacity>
        ) : null}
      </View>
      {proveedorAbierto && editorProveedor ? <View style={styles.editor}>{editorProveedor}</View> : null}
      {duplicadoAbierto && albaran.duplicado ? (
        <BannerDuplicado duplicado={albaran.duplicado} onAbrir={onAbrirDuplicado} />
      ) : null}
    </View>
  );
}

function textoColor(estado: EstadoComprobacion) {
  if (estado === 'error') return { color: statusColors.danger.text };
  if (estado === 'aviso') return { color: statusColors.warning.text };
  return null;
}

/** Banner rojo cuando el albarán ya existe en Ágora o en IGP. */
export function BannerDuplicado({ duplicado, onAbrir }: { duplicado: Duplicado; onAbrir?: (albaranId: string) => void }) {
  const { isPhone } = useBreakpoint();
  const destino = duplicado.en === 'igp' ? duplicado.albaranId : null;
  return (
    <View style={styles.banner}>
      <MaterialIcons name="content-copy" size={18} color={colors.danger} />
      <View style={styles.cuerpo}>
        <Text style={styles.bannerTitulo}>Albarán duplicado</Text>
        <Text style={styles.bannerTexto}>{textoDuplicado(duplicado)}</Text>
      </View>
      {destino && onAbrir ? (
        <TouchableOpacity
          onPress={() => onAbrir(destino)}
          style={[styles.bannerBtn, isPhone && styles.btnTactil]}
          accessibilityLabel="Abrir el otro albarán"
        >
          <Text style={styles.bannerBtnText}>Abrir</Text>
          <MaterialIcons name="open-in-new" size={14} color={statusColors.danger.text} />
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: SPACING.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.xs },
  chip: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    backgroundColor: colors.bg,
    paddingHorizontal: 8,
    paddingVertical: 4,
    minWidth: 88,
    maxWidth: 280,
    gap: 2,
  },
  chipLabel: { fontSize: 10, color: colors.textMuted, fontFamily: fontFamily.semibold, letterSpacing: 0.3 },
  chipValor: { fontSize: fontSizes[13], color: colors.textStrong, fontFamily: fontFamily.medium },
  chipExtra: { fontSize: 11, color: colors.textMuted },
  chipInput: {
    minHeight: 28,
    paddingVertical: 0,
    fontSize: fontSizes[13],
    color: colors.textStrong,
    fontFamily: fontFamily.medium,
  },
  editor: { position: 'relative', zIndex: 3 },
  fila: { flexDirection: 'row', alignItems: 'flex-start', gap: SPACING.sm },
  icono: { width: 22, paddingTop: 1, alignItems: 'center' },
  cuerpo: { flex: 1, minWidth: 0, gap: 2 },
  label: {
    fontFamily: fontFamily.semibold,
    fontSize: 11,
    color: colors.textSecondary,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  valor: { fontSize: fontSizes[13], fontFamily: fontFamily.regular, color: colors.textStrong },
  extra: { fontSize: fontSizes[12], fontFamily: fontFamily.regular, color: colors.textMuted },
  texto: { fontSize: fontSizes[12], fontFamily: fontFamily.regular, color: colors.textPrimary },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    padding: SPACING.sm,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: '#fecaca',
    backgroundColor: statusColors.danger.bg,
  },
  bannerTitulo: { fontSize: fontSizes[13], fontFamily: fontFamily.semibold, color: statusColors.danger.text },
  bannerTexto: { fontSize: fontSizes[13], fontFamily: fontFamily.regular, color: statusColors.danger.text },
  bannerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: statusColors.danger.text,
    backgroundColor: colors.surface,
  },
  bannerBtnText: { fontSize: fontSizes[13], fontFamily: fontFamily.semibold, color: statusColors.danger.text },
  btnTactil: { minHeight: MIN_TOUCH, minWidth: MIN_TOUCH },
});
