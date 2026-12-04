import { useState, type ReactNode } from 'react';
import { Platform, StyleSheet, Text, TextInput, TouchableOpacity, View, type TextStyle } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { colors, fontFamily, fontSizes, inputCursorProps, inputCursorStyle, radius, SPACING, statusColors } from '../../constants/theme';
import { MIN_TOUCH } from '../../constants/layout';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { formatFecha } from '../../utils/formatFecha';
import { formatMoneda } from '../../utils/formatMoneda';
import { InputFecha } from '../InputFecha';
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

/** El campo compacto lee `style.height` del objeto, no de una entrada de StyleSheet. */
const fechaPlana = {
  width: '100%' as const,
  height: 26,
  minHeight: 26,
  fontSize: fontSizes[13],
  borderWidth: 0,
  borderRadius: 0,
  backgroundColor: 'transparent',
  paddingHorizontal: 0,
};

/** «02/12» a partir de una fecha ya formateada dd/mm/aaaa. */
function fechaCorta(iso: string | null | undefined): string | null {
  const impresa = formatFecha(iso);
  if (!iso || impresa === '—') return null;
  return /^\d{2}\/\d{2}\//.test(impresa) ? impresa.slice(0, 5) : impresa;
}

function textoDuplicadoCorto(estado: EstadoComprobacion): string {
  if (estado === 'ok') return 'Sin duplicado';
  if (estado === 'error') return 'Repetido';
  return '';
}

function CeldaCifra({ etiqueta, valor, fuerte }: { etiqueta: string; valor: string; fuerte?: boolean }) {
  return (
    <View style={[styles.chip, styles.chipIgual]}>
      <Text style={styles.chipLabel}>{etiqueta}</Text>
      <Text style={[styles.totalValor, fuerte && styles.totalFuerte]} numberOfLines={1}>{valor}</Text>
    </View>
  );
}

/** Cabecera en dos filas: documento arriba, cifras y duplicado abajo. */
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
  const impresa = fechaCorta(albaran.fechaProveedor);
  const dupCorto = dup ? textoDuplicadoCorto(dup.estado) : '';

  return (
    <View style={styles.wrap}>
      <View style={styles.fila}>
        <TouchableOpacity
          style={[styles.chip, styles.chipAncho]}
          onPress={() => editorProveedor && setProveedorAbierto((v) => !v)}
          disabled={!editorProveedor}
        >
          <Text style={styles.chipLabel}>Proveedor</Text>
          <Text style={styles.chipValor} numberOfLines={1}>{albaran.proveedorNombre || 'Sin proveedor'}</Text>
        </TouchableOpacity>
        <View style={[styles.chip, styles.chipIgual]}>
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
        <View style={[styles.chip, styles.chipFecha]}>
          <Text style={styles.chipLabel} numberOfLines={1}>{impresa ? `Fecha · impresa ${impresa}` : 'Fecha'}</Text>
          <InputFecha
            compact
            editable={puedeEditar && !!onFecha}
            valueIso={fechaAlbaran ?? albaran.fechaAlbaran ?? ''}
            onChangeIso={(iso) => {
              onFecha?.(iso);
              onTerminarCampo?.();
            }}
            style={fechaPlana}
          />
        </View>
      </View>
      <View style={styles.fila}>
        <CeldaCifra etiqueta="Base" valor={formatMoneda(t?.base, { sinSimbolo: true })} />
        <CeldaCifra etiqueta="IVA" valor={formatMoneda(t?.iva, { sinSimbolo: true })} />
        <CeldaCifra etiqueta="Total" valor={formatMoneda(t?.total, { sinSimbolo: true })} fuerte />
        {dup ? (
          <TouchableOpacity
            style={[styles.chip, styles.chipIgual]}
            onPress={() => albaran.duplicado && setDuplicadoAbierto((v) => !v)}
            disabled={!albaran.duplicado}
            accessibilityLabel={dup.texto || 'Duplicado'}
          >
            <Text style={styles.chipLabel}>Duplicado</Text>
            <View style={styles.dupValor}>
              {dup.estado === 'ok' ? <MaterialIcons name="check-circle" size={14} color={colors.success} /> : null}
              {dup.estado === 'error' ? <MaterialIcons name="content-copy" size={14} color={colors.danger} /> : null}
              <Text style={[styles.chipValor, styles.dupTexto, textoColor(dup.estado)]} numberOfLines={1}>
                {dupCorto || dup.texto || '—'}
              </Text>
            </View>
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
  wrap: { gap: 6 },
  fila: { flexDirection: 'row', alignItems: 'stretch', gap: 6 },
  chip: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    backgroundColor: colors.bg,
    paddingHorizontal: 8,
    paddingVertical: 3,
    minWidth: 0,
    gap: 1,
    justifyContent: 'center',
  },
  chipAncho: { flex: 2 },
  chipFecha: { flex: 1.3 },
  chipIgual: { flex: 1 },
  chipLabel: { fontSize: 10, color: colors.textMuted, fontFamily: fontFamily.semibold, letterSpacing: 0.3 },
  chipValor: {
    minHeight: 26,
    fontSize: fontSizes[13],
    lineHeight: 26,
    color: colors.textStrong,
    fontFamily: fontFamily.medium,
  },
  chipInput: {
    minHeight: 26,
    height: 26,
    paddingVertical: 0,
    paddingHorizontal: 0,
    fontSize: fontSizes[13],
    color: colors.textStrong,
    fontFamily: fontFamily.medium,
  },
  totalValor: {
    minHeight: 26,
    fontSize: fontSizes[13],
    lineHeight: 26,
    color: colors.textStrong,
    fontFamily: fontFamily.medium,
  },
  totalFuerte: { fontFamily: fontFamily.semibold },
  dupValor: { flexDirection: 'row', alignItems: 'center', gap: 4, minWidth: 0 },
  dupTexto: { flex: 1, minWidth: 0 },
  editor: { position: 'relative', zIndex: 3 },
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
