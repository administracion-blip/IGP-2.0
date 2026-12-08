import { useRef, useState, type ComponentProps } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { AyudaDesplegable } from '../ui/AyudaDesplegable';
import { colors, fontFamily, fontSizes, radius, SPACING, statusColors } from '../../constants/theme';
import { MIN_TOUCH } from '../../constants/layout';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { formatCreadoEn, formatFecha } from '../../utils/formatFecha';
import { formatMoneda } from '../../utils/formatMoneda';
import {
  etiquetaOrigenPedido,
  etiquetaStatusPedido,
  mismoPedido,
  porcentaje,
  textoPedido,
  type AlbaranDetalle,
  type Candidato,
  type DesgloseCandidato,
  type PedidoVista,
} from '../../lib/albaranesProveedor';
import { BotonVerPedido, VistaPedidoModal } from './VistaPedidoModal';

/** Acción en curso: `elegir:MIA#57`, `sin_pedido`, `recalcular` o `auto`. */
export type AccionVinculo = string;

type Props = {
  albaran: AlbaranDetalle;
  pedidoVinculado: PedidoVista | null;
  puedeVincular: boolean;
  /** Texto cuando el usuario tiene permiso pero el estado no deja cambiar el vínculo. */
  motivoBloqueo: string | null;
  ocupado: AccionVinculo | null;
  onElegir: (c: Candidato) => Promise<boolean>;
  onSinPedido: () => void;
  onRecalcular: () => void;
  onAuto: () => void;
  onBuscar: () => void;
};

export function claveAccionPedido(serie: string, numero: number | string): AccionVinculo {
  return `elegir:${serie}#${numero}`;
}

function formatCantidad(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(Number(n))) return '—';
  return Number(n).toLocaleString('es-ES', { maximumFractionDigits: 3 });
}

function colorPorcentaje(pct: number) {
  if (pct >= 60) return statusColors.success;
  if (pct >= 40) return statusColors.warning;
  return statusColors.neutral;
}

function textosDesglose(d: DesgloseCandidato | null | undefined): string | null {
  if (!d) return null;
  const partes = (
    [
      ['Fecha', d.fecha],
      ['Productos', d.productos],
      ['Importe', d.importe],
    ] as const
  )
    .map(([label, v]) => (v == null ? null : `${label} ${porcentaje(v)} %`))
    .filter(Boolean);
  return partes.length ? partes.join(' · ') : null;
}

export function VinculoPedido({
  albaran,
  pedidoVinculado,
  puedeVincular,
  motivoBloqueo,
  ocupado,
  onElegir,
  onSinPedido,
  onRecalcular,
  onAuto,
  onBuscar,
}: Props) {
  const { isPhone } = useBreakpoint();
  const [cambiando, setCambiando] = useState(false);
  const [vista, setVista] = useState<number | null>(null);
  const ojos = useRef(new Map<string, { focus?: () => void } | null>());
  const ref = albaran.pedido;
  const candidatos = albaran.candidatos;
  const bloqueado = !puedeVincular || ocupado != null;
  const eleccionManual = !!ref?.manual || albaran.sinPedido;

  const boton = (opts: {
    etiqueta: string;
    icono: ComponentProps<typeof MaterialIcons>['name'];
    accion: AccionVinculo;
    onPress: () => void;
    peligro?: boolean;
  }) => {
    const enCurso = ocupado === opts.accion;
    const color = opts.peligro ? colors.danger : colors.accent;
    return (
      <TouchableOpacity
        key={opts.accion}
        style={[
          styles.btnSecundario,
          opts.peligro && { borderColor: colors.danger },
          isPhone && styles.btnTactil,
          bloqueado && styles.deshabilitado,
        ]}
        onPress={opts.onPress}
        disabled={bloqueado}
      >
        {enCurso ? <ActivityIndicator size="small" color={color} /> : <MaterialIcons name={opts.icono} size={16} color={color} />}
        <Text style={[styles.btnSecundarioText, { color }]}>{opts.etiqueta}</Text>
      </TouchableOpacity>
    );
  };

  const actual = () => {
    if (ref) {
      const pv = pedidoVinculado && mismoPedido(pedidoVinculado, ref) ? pedidoVinculado : null;
      const pct = ref.manual ? null : porcentaje(ref.puntuacion);
      const fechaPedido = pv?.fecha ?? ref.fecha;
      const origen = etiquetaOrigenPedido(pv?.origen ?? ref.origen);
      const noVisto = albaran.avisos.some((a) => a.tipo === 'pedido_no_visto');
      return (
        <View style={styles.tarjetaPedido}>
          <View style={styles.filaCab}>
            <MaterialIcons name="link" size={18} color={colors.accent} />
            <Text style={styles.pedidoRef}>{textoPedido(ref.serie, ref.numero)}</Text>
            {fechaPedido ? <Text style={styles.muted}>del {formatFecha(fechaPedido)}</Text> : null}
            {pv?.status ? (
              <Chip texto={etiquetaStatusPedido(pv.status)} color={pv.status === 'Draft' ? statusColors.warning : statusColors.neutral} />
            ) : null}
            {origen ? <Chip texto={origen} color={statusColors.neutral} /> : null}
            <View style={styles.flex1} />
            <Chip
              texto={ref.manual ? 'Elegido a mano' : pct != null ? `Propuesto · ${pct} %` : 'Propuesto'}
              color={ref.manual ? statusColors.info : statusColors.success}
            />
          </View>
          {pv ? (
            <>
              <Text style={styles.muted}>
                {[
                  pv.supplierName,
                  pv.warehouseName,
                  `${pv.numLineas} ${pv.numLineas === 1 ? 'línea' : 'líneas'}`,
                  formatMoneda(pv.importe),
                  pv.pendiente ? 'Pendiente de servir' : 'Servido',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </Text>
              {!pv.vigente ? (
                <View style={styles.aviso}>
                  <MaterialIcons name="warning-amber" size={14} color={statusColors.warning.text} />
                  <Text style={styles.avisoText}>La última sincronización no ha visto este pedido en Ágora.</Text>
                </View>
              ) : null}
              <LineasPedido pedido={pv} />
              {pv.sincronizadoEn ? <Text style={styles.nota}>Copia del {formatCreadoEn(pv.sincronizadoEn)}</Text> : null}
            </>
          ) : noVisto ? (
            <View style={styles.aviso}>
              <MaterialIcons name="warning-amber" size={14} color={statusColors.warning.text} />
              <Text style={styles.avisoText}>
                El pedido no aparece en la última sincronización: comprueba que sigue en Ágora o elige otro.
              </Text>
            </View>
          ) : (
            <Text style={styles.muted}>No se han podido cargar las líneas del pedido. Recarga en unos minutos.</Text>
          )}
        </View>
      );
    }
    let texto: string;
    if (albaran.sinPedido) texto = 'Sin pedido: elegido a mano.';
    else if (!albaran.supplierId) texto = 'Elige el proveedor para buscar sus pedidos.';
    else if (albaran.estado === 'sin_pedido' || candidatos.length === 0) texto = 'No hay pedidos abiertos de este proveedor en las fechas del albarán.';
    else texto = 'Ningún pedido destaca lo bastante: elige uno de la lista.';
    return (
      <View style={styles.sinPedido}>
        <MaterialIcons name={albaran.sinPedido ? 'link-off' : 'search'} size={18} color={colors.textMuted} />
        <Text style={styles.sinPedidoText}>{texto}</Text>
      </View>
    );
  };

  if (!cambiando) {
    const refTxt = ref
      ? textoPedido(ref.serie, ref.numero)
      : albaran.sinPedido
        ? 'Sin pedido'
        : 'Sin pedido vinculado';
    const pv = ref && pedidoVinculado && mismoPedido(pedidoVinculado, ref) ? pedidoVinculado : null;
    return (
      <View style={styles.filaCab}>
        <MaterialIcons name={ref ? 'link' : 'link-off'} size={18} color={colors.accent} />
        <Text style={styles.pedidoRef}>{refTxt}</Text>
        {pv?.fecha ? <Text style={styles.muted}>del {formatFecha(pv.fecha)}</Text> : null}
        {pv?.importe != null ? <Text style={styles.muted}>{formatMoneda(pv.importe)}</Text> : null}
        <View style={styles.flex1} />
        {puedeVincular ? (
          <TouchableOpacity onPress={() => setCambiando(true)} style={[styles.btnSecundario, isPhone && styles.btnTactil]}>
            <Text style={styles.btnSecundarioText}>Cambiar</Text>
          </TouchableOpacity>
        ) : motivoBloqueo ? (
          <Text style={styles.nota}>{motivoBloqueo}</Text>
        ) : null}
      </View>
    );
  }

  return (
    <View style={styles.wrap}>
      <TouchableOpacity onPress={() => setCambiando(false)} style={styles.btnTexto}>
        <Text style={styles.link}>Cerrar</Text>
      </TouchableOpacity>
      {actual()}

      {candidatos.length ? (
        <View style={styles.candidatos}>
          <Text style={styles.subtitulo}>Candidatos</Text>
          {candidatos.map((c, i) => {
            const esActual = mismoPedido(c, ref);
            const pct = Number.isFinite(Number(c.porcentaje)) ? Math.round(Number(c.porcentaje)) : porcentaje(c.puntuacion) ?? 0;
            const accion = claveAccionPedido(c.serie, c.numero);
            const desglose = textosDesglose(c.desglose);
            return (
              <View key={`${c.serie}#${c.numero}`} style={[styles.candidato, esActual && styles.candidatoActual]}>
                <View style={[styles.pct, { backgroundColor: colorPorcentaje(pct).bg }]}>
                  <Text style={[styles.pctText, { color: colorPorcentaje(pct).text }]}>{pct} %</Text>
                </View>
                <View style={styles.candidatoCuerpo}>
                  <View style={styles.filaCab}>
                    <Text style={styles.candidatoRef}>{textoPedido(c.serie, c.numero)}</Text>
                    <AyudaDesplegable
                      tipo="info"
                      titulo="Por qué se propone"
                      textos={[...(c.motivos ?? []), ...(desglose ? [desglose] : [])]}
                    />
                    {c.status === 'Draft' ? <Chip texto="Borrador" color={statusColors.warning} /> : null}
                  </View>
                  <Text style={styles.muted} numberOfLines={2}>
                    {[
                      c.fecha ? formatFecha(c.fecha) : 'Sin fecha',
                      formatMoneda(c.importe),
                      `${c.numLineas} ${c.numLineas === 1 ? 'línea' : 'líneas'}`,
                    ].join(' · ')}
                  </Text>
                </View>
                <BotonVerPedido
                  serie={c.serie}
                  numero={c.numero}
                  onPress={() => setVista(i)}
                  onRef={(nodo) => ojos.current.set(`${c.serie}#${c.numero}`, nodo)}
                />
                {esActual ? (
                  <Chip texto="Vinculado" color={statusColors.info} />
                ) : puedeVincular ? (
                  <TouchableOpacity
                    style={[styles.btnPrimario, isPhone && styles.btnTactil, bloqueado && styles.deshabilitado]}
                    onPress={() => void onElegir(c)}
                    disabled={bloqueado}
                  >
                    {ocupado === accion ? <ActivityIndicator size="small" color={colors.surface} /> : null}
                    <Text style={styles.btnPrimarioText}>Elegir</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            );
          })}
        </View>
      ) : null}

      {puedeVincular ? (
        <View style={styles.acciones}>
          {boton({ etiqueta: 'Calcular de nuevo', icono: 'refresh', accion: 'recalcular', onPress: onRecalcular })}
          {boton({ etiqueta: 'Buscar otro pedido', icono: 'manage-search', accion: 'buscar', onPress: onBuscar })}
          {!albaran.sinPedido
            ? boton({ etiqueta: 'Sin pedido', icono: 'link-off', accion: 'sin_pedido', onPress: onSinPedido, peligro: true })
            : null}
          {eleccionManual ? (
            <TouchableOpacity
              onPress={onAuto}
              disabled={bloqueado}
              style={[styles.btnTexto, isPhone && styles.btnTactil, bloqueado && styles.deshabilitado]}
            >
              {ocupado === 'auto' ? <ActivityIndicator size="small" color={colors.accent} /> : null}
              <Text style={styles.link}>Volver a la propuesta automática</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : motivoBloqueo ? (
        <View style={styles.bloqueo}>
          <MaterialIcons name="lock-outline" size={14} color={colors.textMuted} />
          <Text style={styles.nota}>{motivoBloqueo}</Text>
        </View>
      ) : null}

      {albaran.vinculoCalculadoEn ? (
        <Text style={styles.nota}>Calculado el {formatCreadoEn(albaran.vinculoCalculadoEn)}</Text>
      ) : null}
      {vista != null && candidatos[vista] ? (
        <VistaPedidoModal
          albaranId={albaran.albaranId}
          entradas={candidatos}
          indice={vista}
          onIndice={setVista}
          onCerrar={() => {
            const c = candidatos[vista];
            setVista(null);
            const nodo = c ? ojos.current.get(`${c.serie}#${c.numero}`) : null;
            requestAnimationFrame(() => nodo?.focus?.());
          }}
          esActual={mismoPedido(candidatos[vista], ref)}
          puedeElegir={puedeVincular && !bloqueado && !mismoPedido(candidatos[vista], ref)}
          motivoNoElegir={null}
          eligiendo={ocupado === claveAccionPedido(candidatos[vista].serie, candidatos[vista].numero)}
          onElegir={() => onElegir(candidatos[vista])}
        />
      ) : null}
    </View>
  );
}

function Chip({ texto, color }: { texto: string; color: { bg: string; text: string } }) {
  return (
    <View style={[styles.chip, { backgroundColor: color.bg }]}>
      <Text style={[styles.chipText, { color: color.text }]} numberOfLines={1}>
        {texto}
      </Text>
    </View>
  );
}

function LineasPedido({ pedido }: { pedido: PedidoVista }) {
  if (pedido.lineas.length === 0) return <Text style={styles.muted}>El pedido no tiene líneas en la copia.</Text>;
  return (
    <View style={styles.tabla}>
      <View style={styles.tablaCab}>
        <Text style={[styles.th, styles.colDesc]}>Producto</Text>
        <Text style={[styles.th, styles.colNum]}>Pedido</Text>
        <Text style={[styles.th, styles.colNum]}>Pend.</Text>
        <Text style={[styles.th, styles.colNum]}>Precio</Text>
      </View>
      {pedido.lineas.map((l) => (
        <View key={l.lineIndex} style={styles.tablaFila}>
          <View style={styles.colDesc}>
            <Text style={styles.td} numberOfLines={2}>
              {l.productName || '—'}
            </Text>
            {l.purchaseUnitName ? <Text style={styles.tdSub}>{l.purchaseUnitName}</Text> : null}
          </View>
          <Text style={[styles.td, styles.colNum]}>{formatCantidad(l.orderedQuantity)}</Text>
          <Text style={[styles.td, styles.colNum]}>{formatCantidad(l.pendienteQuantity)}</Text>
          <Text style={[styles.td, styles.colNum]}>{formatMoneda(l.price)}</Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: SPACING.md },
  flex1: { flex: 1 },
  filaCab: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: SPACING.xs },
  tarjetaPedido: {
    gap: SPACING.sm,
    padding: SPACING.sm,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.accent,
    backgroundColor: colors.surface,
  },
  pedidoRef: { fontSize: fontSizes[16], fontFamily: fontFamily.semibold, color: colors.textStrong },
  muted: { fontSize: fontSizes[12], fontFamily: fontFamily.regular, color: colors.textMuted },
  nota: { flexShrink: 1, fontSize: fontSizes[12], fontFamily: fontFamily.regular, color: colors.textMuted },
  aviso: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: radius.sm,
    backgroundColor: statusColors.warning.bg,
  },
  avisoText: { flex: 1, fontSize: fontSizes[12], color: statusColors.warning.text },
  sinPedido: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    padding: SPACING.sm,
    borderRadius: radius.sm,
    backgroundColor: colors.navActive,
  },
  sinPedidoText: { flex: 1, fontSize: fontSizes[13], fontFamily: fontFamily.regular, color: colors.textPrimary },
  subtitulo: {
    fontFamily: fontFamily.semibold,
    fontSize: 11,
    color: colors.textSecondary,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  candidatos: { gap: SPACING.xs },
  candidato: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    padding: SPACING.sm,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  candidatoActual: { borderColor: colors.accent, backgroundColor: colors.accentMuted },
  candidatoCuerpo: { flex: 1, minWidth: 0, gap: 2 },
  candidatoRef: { fontSize: fontSizes[14], fontFamily: fontFamily.semibold, color: colors.textStrong },
  pct: { minWidth: 52, paddingHorizontal: 6, paddingVertical: 4, borderRadius: radius.sm, alignItems: 'center' },
  pctText: { fontSize: fontSizes[13], fontFamily: fontFamily.semibold, fontVariant: ['tabular-nums'] },
  chip: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.sm },
  chipText: { fontSize: fontSizes[12], fontFamily: fontFamily.semibold },
  acciones: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: SPACING.sm },
  bloqueo: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  btnPrimario: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.accent,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  btnPrimarioText: { color: colors.surface, fontFamily: fontFamily.semibold, fontSize: fontSizes[13] },
  btnSecundario: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.accent,
    backgroundColor: colors.surface,
  },
  btnSecundarioText: { fontFamily: fontFamily.semibold, fontSize: fontSizes[13] },
  btnTexto: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 6, justifyContent: 'center' },
  link: { fontSize: fontSizes[13], fontFamily: fontFamily.semibold, color: colors.accent },
  btnTactil: { minHeight: MIN_TOUCH, minWidth: MIN_TOUCH },
  deshabilitado: { opacity: 0.5 },
  tabla: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, overflow: 'hidden' },
  tablaCab: { flexDirection: 'row', backgroundColor: colors.bg, paddingVertical: 6, paddingHorizontal: SPACING.sm },
  tablaFila: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
    paddingHorizontal: SPACING.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  th: { fontSize: fontSizes[12], color: colors.textMuted },
  td: { fontSize: fontSizes[12], color: colors.textPrimary },
  tdSub: { fontSize: fontSizes[12], color: colors.textMuted },
  colDesc: { flex: 1, paddingRight: SPACING.xs },
  colNum: { width: 64, textAlign: 'right', fontVariant: ['tabular-nums'] },
});
