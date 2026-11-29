import type { ComponentProps, ReactNode } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { colors, fontFamily, fontSizes, radius, SPACING, statusColors } from '../../constants/theme';
import { MIN_TOUCH } from '../../constants/layout';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { formatFecha } from '../../utils/formatFecha';
import { formatMoneda } from '../../utils/formatMoneda';
import {
  textoDuplicado,
  type AlbaranDetalle,
  type ClaveComprobacion,
  type Comprobacion,
  type Duplicado,
  type EstadoComprobacion,
} from '../../lib/albaranesProveedor';

type IconoMaterial = ComponentProps<typeof MaterialIcons>['name'];

const ICONO: Record<EstadoComprobacion, { name: IconoMaterial; color: string }> = {
  ok: { name: 'check-circle', color: colors.success },
  aviso: { name: 'warning-amber', color: colors.warning },
  error: { name: 'error', color: colors.danger },
};

type Props = {
  albaran: AlbaranDetalle;
  comprobacion: Comprobacion[];
  /** Sustituye el nombre del proveedor por el selector cuando se puede cambiar. */
  editorProveedor?: ReactNode;
};

/** Datos leídos del albarán con el resultado de la comprobación de cada uno. */
export function ComprobacionAlbaran({ albaran, comprobacion, editorProveedor }: Props) {
  const porClave = new Map<ClaveComprobacion, Comprobacion>(comprobacion.map((c) => [c.clave, c]));
  const t = albaran.totalesLeidos;

  const leidoProveedor = [albaran.proveedorNombreLeido, albaran.cifLeido ? `CIF ${albaran.cifLeido}` : null]
    .filter(Boolean)
    .join(' · ');

  const filas: { clave: ClaveComprobacion; label: string; valor: string; extra?: string | null }[] = [
    {
      clave: 'proveedor',
      label: 'Proveedor',
      valor: albaran.proveedorNombre || 'Sin proveedor',
      extra: leidoProveedor ? `Leído: ${leidoProveedor}` : null,
    },
    { clave: 'numero', label: 'Nº albarán', valor: albaran.numeroProveedor || '—' },
    {
      clave: 'fecha',
      label: 'Fecha',
      valor: formatFecha(albaran.fechaProveedor),
      extra: albaran.fechaProveedor ? null : `Fecha del albarán en IGP: ${formatFecha(albaran.fechaAlbaran)}`,
    },
    {
      clave: 'totales',
      label: 'Totales',
      valor: `Base ${formatMoneda(t?.base)} · IVA ${formatMoneda(t?.iva)} · Total ${formatMoneda(t?.total)}`,
    },
  ];

  const dup = porClave.get('duplicado');

  return (
    <View style={styles.wrap}>
      {filas.map((f) => {
        const c = porClave.get(f.clave);
        const editor = f.clave === 'proveedor' ? editorProveedor : null;
        return (
          <View key={f.clave} style={styles.fila}>
            <IconoComprobacion estado={c?.estado} />
            <View style={styles.cuerpo}>
              {editor ?? (
                <>
                  <Text style={styles.label}>{f.label}</Text>
                  <Text style={styles.valor}>{f.valor}</Text>
                </>
              )}
              {f.extra ? <Text style={styles.extra}>{f.extra}</Text> : null}
              {c?.texto ? <Text style={[styles.texto, textoColor(c.estado)]}>{c.texto}</Text> : null}
            </View>
          </View>
        );
      })}
      {dup ? (
        <View style={styles.fila}>
          <IconoComprobacion estado={dup.estado} />
          <View style={styles.cuerpo}>
            <Text style={styles.label}>Duplicado</Text>
            <Text style={[styles.texto, textoColor(dup.estado)]}>{dup.texto}</Text>
          </View>
        </View>
      ) : null}
    </View>
  );
}

function IconoComprobacion({ estado }: { estado?: EstadoComprobacion }) {
  const i = estado ? ICONO[estado] : null;
  return (
    <View style={styles.icono}>
      <MaterialIcons name={i?.name ?? 'radio-button-unchecked'} size={18} color={i?.color ?? colors.borderStrong} />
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
