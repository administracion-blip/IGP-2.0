import { useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, Text, TextInput, TouchableOpacity, View, type TextStyle } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { colors, fontFamily, fontSizes, inputCursorProps, inputCursorStyle, radius, statusColors } from '../../constants/theme';
import { MIN_TOUCH, SPACING } from '../../constants/layout';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { formatMoneda } from '../../utils/formatMoneda';
import {
  MAX_LINEAS_ALBARAN,
  etiquetaDiferencia,
  textoNumero,
  type AvisoPrecio,
  type BorradorLinea,
  type DecisionFalta,
  type FaltaVisible,
  type LineaPedidoVista,
} from '../../lib/albaranesProveedor';
import { SelectorProductoFormato, type ProductoCatalogo, type SeleccionProducto } from './SelectorProductoFormato';

type Props = {
  lineas: BorradorLinea[];
  pedidoLineas: LineaPedidoVista[];
  faltas: FaltaVisible[];
  avisosPrecio: AvisoPrecio[];
  catalogo: ProductoCatalogo[];
  productosPedido?: string[];
  cargandoCatalogo?: boolean;
  editable: boolean;
  recordadas: ReadonlySet<string>;
  guardandoEquivalencia: string | null;
  onCambio: (clave: string, patch: Partial<BorradorLinea>) => void;
  onProducto: (clave: string, sel: SeleccionProducto) => void;
  onQuitar: (clave: string) => void;
  onAnadir: () => void;
  onDecision: (clave: string, decision: DecisionFalta) => void;
  onDecisionFalta: (pedidoLineIndex: number, decision: DecisionFalta) => void;
  onAceptar: (clave: string, recordar: boolean) => void;
  onAceptarCuadran: (lineas: { clave: string; recordar: boolean }[]) => void;
  onTerminarCampo: () => void;
};

function avisoDe(avisos: AvisoPrecio[], productId: string | null): AvisoPrecio | null {
  if (!productId) return null;
  return avisos.find((a) => a.productId === productId && a.texto) ?? null;
}

function distintoDeLeido(valor: string, leido: number | null): boolean {
  if (leido == null) return false;
  return valor.trim() !== textoNumero(leido);
}

function cuadra(l: BorradorLinea): boolean {
  return l.diferencia === 'ninguna' && !l.bloqueada;
}

export function LineasRevision({
  lineas,
  pedidoLineas,
  faltas,
  avisosPrecio,
  catalogo,
  productosPedido,
  cargandoCatalogo,
  editable,
  recordadas,
  guardandoEquivalencia,
  onCambio,
  onProducto,
  onQuitar,
  onAnadir,
  onDecision,
  onDecisionFalta,
  onAceptar,
  onAceptarCuadran,
  onTerminarCampo,
}: Props) {
  const { isPhone } = useBreakpoint();
  const [abiertas, setAbiertas] = useState<Set<string>>(new Set());
  const [productoAbierto, setProductoAbierto] = useState<string | null>(null);
  const [soloDif, setSoloDif] = useState(false);
  const [recordar, setRecordar] = useState<Record<string, boolean>>({});
  const pedidoPorIndice = new Map(pedidoLineas.map((pl) => [pl.lineIndex, pl]));

  const quiereRecordar = (clave: string) => recordar[clave] !== false;
  const toggle = (clave: string) => {
    setAbiertas((prev) => {
      const next = new Set(prev);
      if (next.has(clave)) next.delete(clave);
      else next.add(clave);
      return next;
    });
  };

  const visibles = soloDif ? lineas.filter((l) => !cuadra(l)) : lineas;
  const faltasVis = soloDif ? faltas : faltas;
  const revisadas = lineas.filter((l) => l.revisada).length;
  const porAceptar = lineas.filter((l) => cuadra(l) && !l.revisada).map((l) => l.clave);

  if (lineas.length === 0 && faltas.length === 0) {
    return (
      <View style={styles.vacioWrap}>
        <Text style={styles.vacio}>Sin líneas.</Text>
        {editable ? (
          <TouchableOpacity style={[styles.btnAnadir, isPhone && styles.tactil]} onPress={onAnadir}>
            <MaterialIcons name="add" size={16} color={colors.accent} />
            <Text style={styles.btnAnadirText}>Añadir línea</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    );
  }

  return (
    <View style={styles.lista}>
      <View style={styles.barra}>
        <Text style={styles.contador}>
          {revisadas} de {lineas.length} revisadas
        </Text>
        <TouchableOpacity
          onPress={() => setSoloDif((v) => !v)}
          style={[styles.filtro, soloDif && styles.filtroOn]}
          accessibilityLabel="Solo diferencias"
        >
          <Text style={[styles.filtroText, soloDif && styles.filtroTextOn]}>Solo diferencias</Text>
        </TouchableOpacity>
        {editable && porAceptar.length > 0 ? (
          <TouchableOpacity
            onPress={() => onAceptarCuadran(porAceptar.map((clave) => ({ clave, recordar: quiereRecordar(clave) })))}
            style={styles.btnTexto}
          >
            <Text style={styles.btnTextoLabel}>Aceptar las que cuadran</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      {isPhone ? null : (
        <View style={styles.cabTabla}>
          <Text style={[styles.th, styles.colProducto]}>Producto</Text>
          <Text style={[styles.th, styles.colNum]}>Pedido</Text>
          <Text style={[styles.th, styles.colAlb]}>Albarán</Text>
          <Text style={[styles.th, styles.colDif]}>Diferencia</Text>
          <Text style={[styles.th, styles.colEstado]}>Estado</Text>
          <View style={styles.colFlecha} />
        </View>
      )}

      {visibles.map((l) => {
        const pl = l.pedidoLineIndex == null ? null : pedidoPorIndice.get(l.pedidoLineIndex) ?? null;
        const abierta = abiertas.has(l.clave);
        const delta = l.comparacion?.deltaCantidadBase;
        const sobra = delta != null && delta > 0;
        const corta = l.pedidoLineIndex != null && !sobra && (l.decisionFalta != null || (delta != null && delta < 0));
        return (
          <View key={l.clave} style={[styles.fila, l.bloqueada && styles.filaBloqueada, abierta && styles.filaAbierta]}>
            {isPhone ? (
              <Tarjeta
                linea={l}
                pedido={pl}
                editable={editable}
                abierta={abierta}
                corta={corta}
                productoAbierto={productoAbierto === l.clave}
                recordar={quiereRecordar(l.clave)}
                recordada={l.equivalenciaAplicada || recordadas.has(l.clave)}
                guardando={guardandoEquivalencia === l.clave}
                aviso={avisoDe(avisosPrecio, l.productId)?.texto ?? null}
                catalogo={catalogo}
                productosPedido={productosPedido}
                cargandoCatalogo={cargandoCatalogo}
                onToggle={() => toggle(l.clave)}
                onAbrirProducto={() => setProductoAbierto(l.clave)}
                onCerrarProducto={() => setProductoAbierto(null)}
                onCambio={onCambio}
                onProducto={(sel) => {
                  onProducto(l.clave, sel);
                  onTerminarCampo();
                }}
                onQuitar={() => onQuitar(l.clave)}
                onDecision={(d) => onDecision(l.clave, d)}
                onRecordar={(v) => setRecordar((prev) => ({ ...prev, [l.clave]: v }))}
                onAceptar={() => onAceptar(l.clave, quiereRecordar(l.clave))}
                onTerminarCampo={onTerminarCampo}
              />
            ) : (
              <FilaTabla
                linea={l}
                pedido={pl}
                editable={editable}
                abierta={abierta}
                corta={corta}
                productoAbierto={productoAbierto === l.clave}
                recordar={quiereRecordar(l.clave)}
                recordada={l.equivalenciaAplicada || recordadas.has(l.clave)}
                guardando={guardandoEquivalencia === l.clave}
                aviso={avisoDe(avisosPrecio, l.productId)?.texto ?? null}
                catalogo={catalogo}
                productosPedido={productosPedido}
                cargandoCatalogo={cargandoCatalogo}
                onToggle={() => toggle(l.clave)}
                onAbrirProducto={() => setProductoAbierto((id) => (id === l.clave ? null : l.clave))}
                onCambio={onCambio}
                onProducto={(sel) => {
                  onProducto(l.clave, sel);
                  setProductoAbierto(null);
                  onTerminarCampo();
                }}
                onQuitar={() => onQuitar(l.clave)}
                onDecision={(d) => onDecision(l.clave, d)}
                onRecordar={(v) => setRecordar((prev) => ({ ...prev, [l.clave]: v }))}
                onAceptar={() => onAceptar(l.clave, quiereRecordar(l.clave))}
                onTerminarCampo={onTerminarCampo}
              />
            )}
          </View>
        );
      })}

      {faltasVis.map((f) => (
        <View key={`falta-${f.pedidoLineIndex}`} style={styles.fila}>
          <View style={styles.filaLinea}>
            <View style={styles.colProducto}>
              <Text style={styles.producto} numberOfLines={2}>
                {f.productName || 'Producto del pedido'}
              </Text>
              <Text style={styles.desc}>Sin línea de albarán</Text>
            </View>
            <Text style={styles.pedidoTexto}>{textoPedidoLinea(f.pendienteQuantity, null, f.purchaseUnitName)}</Text>
            <Text style={styles.guion}>—</Text>
            <Text style={styles.dif}>{f.sustituye ? 'Sustituye' : 'No servida'}</Text>
            <Text style={styles.estado}>{f.decisionFalta === 'servida' ? 'Servida' : 'Pendiente'}</Text>
            <TouchableOpacity onPress={() => toggle(`falta-${f.pedidoLineIndex}`)} style={styles.flecha} accessibilityLabel="Detalle de la falta">
              <MaterialIcons
                name={abiertas.has(`falta-${f.pedidoLineIndex}`) ? 'expand-less' : 'chevron-right'}
                size={20}
                color={colors.textMuted}
              />
            </TouchableOpacity>
          </View>
          {abiertas.has(`falta-${f.pedidoLineIndex}`) ? (
            <View style={styles.detalle}>
              <Text style={styles.detalleLabel}>Cantidad corta</Text>
              <View style={styles.decision}>
                <BotonDecision
                  texto="Dejar pendiente"
                  activo={f.decisionFalta !== 'servida'}
                  disabled={!editable}
                  onPress={() => onDecisionFalta(f.pedidoLineIndex, 'pendiente')}
                />
                <BotonDecision
                  texto="Dar por servida"
                  activo={f.decisionFalta === 'servida'}
                  disabled={!editable}
                  onPress={() => onDecisionFalta(f.pedidoLineIndex, 'servida')}
                />
              </View>
            </View>
          ) : null}
        </View>
      ))}

      {editable ? (
        <TouchableOpacity
          style={[styles.btnAnadir, lineas.length >= MAX_LINEAS_ALBARAN && styles.btnOff, isPhone && styles.tactil]}
          onPress={onAnadir}
          disabled={lineas.length >= MAX_LINEAS_ALBARAN}
        >
          <MaterialIcons name="add" size={16} color={colors.accent} />
          <Text style={styles.btnAnadirText}>Añadir línea</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

function textoPedidoLinea(cant: number | null | undefined, precio: number | null | undefined, unidad: string | null): string {
  if (cant == null && precio == null) return '—';
  const c = cant == null ? '—' : textoNumero(cant);
  const p = precio == null ? '' : ` · ${formatMoneda(precio)}`;
  const u = unidad ? ` ${unidad}` : '';
  return `${c}${u}${p}`;
}

function textoDiferencia(l: BorradorLinea): string {
  if (!l.revisada && l.motivoPropuesta) return l.motivoPropuesta;
  return etiquetaDiferencia(l.diferencia) || (l.revisada ? 'Cuadra' : '—');
}

type FilaProps = {
  linea: BorradorLinea;
  pedido: LineaPedidoVista | null;
  editable: boolean;
  abierta: boolean;
  corta: boolean;
  productoAbierto: boolean;
  recordar: boolean;
  recordada: boolean;
  guardando: boolean;
  aviso: string | null;
  catalogo: ProductoCatalogo[];
  productosPedido?: string[];
  cargandoCatalogo?: boolean;
  onToggle: () => void;
  onAbrirProducto: () => void;
  onCambio: (clave: string, patch: Partial<BorradorLinea>) => void;
  onProducto: (sel: SeleccionProducto) => void;
  onQuitar: () => void;
  onDecision: (d: DecisionFalta) => void;
  onRecordar: (v: boolean) => void;
  onAceptar: () => void;
  onTerminarCampo: () => void;
};

function FilaTabla(p: FilaProps) {
  const l = p.linea;
  const amberCant = l.diferencia === 'cantidad';
  const amberPrecio = l.diferencia === 'precio';
  const amberProd = l.diferencia === 'formato' || l.diferencia === 'formato_inexistente';
  return (
    <View>
      <View style={styles.filaLinea}>
        <TouchableOpacity style={styles.colProducto} onPress={p.onAbrirProducto} disabled={!p.editable} accessibilityLabel="Editar producto">
          <Text style={styles.producto} numberOfLines={1}>
            {l.productName || 'Elegir producto'}
          </Text>
          <Text style={styles.desc} numberOfLines={1}>
            {l.descripcionLeida || 'Línea nueva'}
          </Text>
          {amberProd ? <View style={styles.ambar} /> : null}
        </TouchableOpacity>
        <Text style={styles.colNum}>
          {p.pedido
            ? textoPedidoLinea(p.pedido.pendienteQuantity, p.pedido.price, p.pedido.purchaseUnitName)
            : '—'}
        </Text>
        <View style={styles.colAlb}>
          <Cifra
            valor={l.cantidad}
            etiqueta="Cant."
            editable={p.editable}
            amber={amberCant}
            punto={distintoDeLeido(l.cantidad, l.cantidadLeida)}
            onCommit={(cantidad) => {
              p.onCambio(l.clave, l.precargada ? { cantidad, revisada: true } : { cantidad });
              p.onTerminarCampo();
            }}
          />
          <Cifra
            valor={l.precio}
            etiqueta="Precio"
            editable={p.editable}
            amber={amberPrecio}
            punto={distintoDeLeido(l.precio, l.precioLeido)}
            onCommit={(precio) => {
              p.onCambio(l.clave, { precio });
              p.onTerminarCampo();
            }}
          />
          <Cifra
            valor={l.descuentoPct}
            etiqueta="Dto"
            editable={p.editable}
            amber={false}
            punto={distintoDeLeido(l.descuentoPct, l.descuentoPctLeido)}
            onCommit={(descuentoPct) => {
              p.onCambio(l.clave, { descuentoPct });
              p.onTerminarCampo();
            }}
          />
        </View>
        <Text style={[styles.colDif, (amberCant || amberPrecio) && styles.difAmbar]} numberOfLines={2}>
          {textoDiferencia(l)}
        </Text>
        <Text style={styles.colEstado}>{l.revisada ? 'Aceptada' : l.bloqueada ? 'Bloqueada' : 'Propuesta'}</Text>
        <TouchableOpacity onPress={p.onToggle} style={styles.flecha} accessibilityLabel={p.abierta ? 'Cerrar detalle' : 'Abrir detalle'}>
          <MaterialIcons name={p.abierta ? 'expand-less' : 'chevron-right'} size={22} color={colors.textMuted} />
        </TouchableOpacity>
      </View>
      {p.productoAbierto ? (
        <View style={styles.selectorCelda}>
          <SelectorProductoFormato
            productId={l.productId}
            productName={l.productName}
            purchaseUnitId={l.purchaseUnitId}
            purchaseUnitName={l.purchaseUnitName}
            catalogo={p.catalogo}
            primero={p.productosPedido}
            cargando={p.cargandoCatalogo}
            disabled={!p.editable}
            onCambio={p.onProducto}
          />
        </View>
      ) : null}
      {p.abierta ? <Detalle {...p} aviso={p.aviso} /> : null}
      {p.aviso && !p.abierta ? <Text style={styles.aviso}>{p.aviso}</Text> : null}
    </View>
  );
}

function Tarjeta(p: FilaProps & { onCerrarProducto: () => void }) {
  const l = p.linea;
  return (
    <View style={styles.tarjeta}>
      <View style={styles.tarjetaCab}>
        <View style={styles.flex1}>
          <Text style={styles.producto}>{l.productName || l.descripcionLeida || 'Línea nueva'}</Text>
          {l.descripcionLeida ? <Text style={styles.desc}>{l.descripcionLeida}</Text> : null}
        </View>
        <TouchableOpacity onPress={p.onToggle} style={styles.flecha} accessibilityLabel="Abrir detalle">
          <MaterialIcons name={p.abierta ? 'expand-less' : 'chevron-right'} size={22} color={colors.textMuted} />
        </TouchableOpacity>
      </View>
      <Text style={styles.pedidoTexto}>
        Pedido:{' '}
        {p.pedido ? textoPedidoLinea(p.pedido.pendienteQuantity, p.pedido.price, p.pedido.purchaseUnitName) : '—'}
      </Text>
      <SelectorProductoFormato
        productId={l.productId}
        productName={l.productName}
        purchaseUnitId={l.purchaseUnitId}
        purchaseUnitName={l.purchaseUnitName}
        catalogo={p.catalogo}
        primero={p.productosPedido}
        cargando={p.cargandoCatalogo}
        disabled={!p.editable}
        apilar
        onCambio={p.onProducto}
      />
      <View style={styles.numeros}>
        <Cifra valor={l.cantidad} etiqueta="Cant." editable={p.editable} siempre amber={l.diferencia === 'cantidad'} punto={distintoDeLeido(l.cantidad, l.cantidadLeida)} onCommit={(cantidad) => { p.onCambio(l.clave, { cantidad }); p.onTerminarCampo(); }} />
        <Cifra valor={l.precio} etiqueta="Precio" editable={p.editable} siempre amber={l.diferencia === 'precio'} punto={distintoDeLeido(l.precio, l.precioLeido)} onCommit={(precio) => { p.onCambio(l.clave, { precio }); p.onTerminarCampo(); }} />
        <Cifra valor={l.descuentoPct} etiqueta="Dto %" editable={p.editable} siempre amber={false} punto={distintoDeLeido(l.descuentoPct, l.descuentoPctLeido)} onCommit={(descuentoPct) => { p.onCambio(l.clave, { descuentoPct }); p.onTerminarCampo(); }} />
      </View>
      <Text style={styles.dif}>{textoDiferencia(l)} · {l.revisada ? 'Aceptada' : 'Propuesta'}</Text>
      {p.abierta ? <Detalle {...p} /> : null}
    </View>
  );
}

function Detalle(p: FilaProps) {
  const l = p.linea;
  const decision = l.decisionFalta ?? 'pendiente';
  return (
    <View style={styles.detalle}>
      <SelectorProductoFormato
        productId={l.productId}
        productName={l.productName}
        purchaseUnitId={l.purchaseUnitId}
        purchaseUnitName={l.purchaseUnitName}
        catalogo={p.catalogo}
        primero={p.productosPedido}
        cargando={p.cargandoCatalogo}
        disabled={!p.editable}
        apilar
        onCambio={p.onProducto}
      />
      <TouchableOpacity
        style={styles.check}
        onPress={() => p.onRecordar(!p.recordar)}
        disabled={!p.editable}
        accessibilityLabel="Recordar equivalencia"
      >
        <MaterialIcons name={p.recordar ? 'check-box' : 'check-box-outline-blank'} size={20} color={colors.accent} />
        <Text style={styles.checkText}>{p.recordada ? 'Equivalencia recordada' : 'Recordar'}</Text>
      </TouchableOpacity>
      {p.corta ? (
        <View style={styles.decision}>
          <BotonDecision texto="Dejar pendiente" activo={decision === 'pendiente'} disabled={!p.editable} onPress={() => p.onDecision('pendiente')} />
          <BotonDecision texto="Dar por servida" activo={decision === 'servida'} disabled={!p.editable} onPress={() => p.onDecision('servida')} />
        </View>
      ) : null}
      {p.aviso ? <Text style={styles.aviso}>{p.aviso}</Text> : null}
      <View style={styles.detalleAcciones}>
        {p.editable && !l.revisada ? (
          <TouchableOpacity style={styles.btnAceptar} onPress={p.onAceptar} disabled={p.guardando}>
            <Text style={styles.btnAceptarText}>Aceptar</Text>
          </TouchableOpacity>
        ) : null}
        {p.editable ? (
          <TouchableOpacity onPress={p.onQuitar} accessibilityLabel="Quitar línea">
            <Text style={styles.quitar}>Quitar línea</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    </View>
  );
}

function BotonDecision({
  texto,
  activo,
  disabled,
  onPress,
}: {
  texto: string;
  activo: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <TouchableOpacity style={[styles.btnDec, activo && styles.btnDecOn]} disabled={disabled} onPress={onPress}>
      <Text style={[styles.btnDecText, activo && styles.btnDecTextOn]}>{texto}</Text>
    </TouchableOpacity>
  );
}

function Cifra({
  valor,
  etiqueta,
  editable,
  amber,
  punto,
  siempre,
  onCommit,
}: {
  valor: string;
  etiqueta: string;
  editable: boolean;
  amber: boolean;
  punto: boolean;
  siempre?: boolean;
  onCommit: (v: string) => void;
}) {
  const [draft, setDraft] = useState(valor);
  const original = useRef(valor);
  const saltar = useRef(false);
  useEffect(() => setDraft(valor), [valor]);

  const commit = (v: string) => {
    if (saltar.current) {
      saltar.current = false;
      return;
    }
    if (v !== valor) onCommit(v);
  };

  return (
    <View style={[styles.cifra, amber && styles.cifraAmbar, siempre && styles.cifraSiempre]}>
      <Text style={styles.cifraEtiqueta}>{etiqueta}</Text>
      <TextInput
        style={[styles.cifraInput, Platform.OS === 'web' ? (inputCursorStyle as TextStyle) : null, !editable && styles.inputOff]}
        value={draft}
        editable={editable}
        keyboardType="decimal-pad"
        placeholder="0"
        placeholderTextColor={colors.textMuted}
        onFocus={() => {
          original.current = valor;
        }}
        onChangeText={setDraft}
        onBlur={() => commit(draft)}
        onSubmitEditing={() => commit(draft)}
        onKeyPress={(e) => {
          if (e.nativeEvent.key === 'Escape') {
            saltar.current = true;
            setDraft(original.current);
          }
        }}
        {...inputCursorProps}
      />
      {punto ? <View style={styles.punto} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  lista: { gap: SPACING.xs, position: 'relative', zIndex: 1 },
  vacioWrap: { gap: SPACING.sm },
  vacio: { fontSize: fontSizes[13], color: colors.textMuted },
  barra: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: SPACING.sm },
  contador: { fontSize: fontSizes[12], color: colors.textMuted, fontFamily: fontFamily.medium },
  filtro: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, paddingHorizontal: 8, paddingVertical: 4 },
  filtroOn: { borderColor: colors.accent, backgroundColor: colors.accentMuted },
  filtroText: { fontSize: fontSizes[12], color: colors.textPrimary },
  filtroTextOn: { color: colors.accentPressed, fontFamily: fontFamily.semibold },
  btnTexto: { paddingVertical: 4 },
  btnTextoLabel: { fontSize: fontSizes[12], color: colors.accent, fontFamily: fontFamily.semibold },
  cabTabla: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 4 },
  th: { fontSize: 11, color: colors.textSecondary, fontFamily: fontFamily.semibold },
  fila: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    backgroundColor: colors.surface,
    position: 'relative',
    zIndex: 1,
  },
  filaAbierta: { zIndex: 4 },
  filaBloqueada: { borderLeftWidth: 4, borderLeftColor: colors.danger },
  filaLinea: { flexDirection: 'row', alignItems: 'center', gap: 6, padding: SPACING.xs },
  colProducto: { flex: 1.4, minWidth: 0 },
  colNum: { flex: 1, fontSize: fontSizes[12], color: colors.textPrimary },
  colAlb: { flex: 1.3, flexDirection: 'row', gap: 4 },
  colDif: { flex: 0.9, fontSize: fontSizes[12], color: colors.textMuted },
  colEstado: { width: 72, fontSize: fontSizes[12], color: colors.textPrimary },
  colFlecha: { width: 28 },
  producto: { fontFamily: fontFamily.medium, fontSize: fontSizes[13], color: colors.textStrong },
  desc: { fontSize: fontSizes[12], color: colors.textMuted },
  pedidoTexto: { fontSize: fontSizes[12], color: colors.textPrimary },
  guion: { width: 24, color: colors.textMuted },
  dif: { flex: 1, fontSize: fontSizes[12], color: colors.textMuted },
  difAmbar: { color: statusColors.warning.text },
  estado: { width: 72, fontSize: fontSizes[12] },
  flecha: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  ambar: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 3, backgroundColor: colors.warning, borderRadius: 2 },
  selectorCelda: { paddingHorizontal: SPACING.xs, paddingBottom: SPACING.xs, zIndex: 5 },
  detalle: { padding: SPACING.sm, gap: SPACING.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  detalleLabel: { fontSize: fontSizes[12], color: colors.textMuted },
  detalleAcciones: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md },
  aviso: { fontSize: fontSizes[12], color: statusColors.warning.text, paddingHorizontal: SPACING.xs },
  check: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  checkText: { fontSize: fontSizes[13], color: colors.textPrimary },
  decision: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.xs },
  btnDec: { paddingHorizontal: 8, paddingVertical: 5, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.borderStrong },
  btnDecOn: { borderColor: colors.accent, backgroundColor: colors.accentMuted },
  btnDecText: { fontSize: fontSizes[12], color: colors.textPrimary },
  btnDecTextOn: { color: colors.accentPressed, fontFamily: fontFamily.semibold },
  btnAceptar: { backgroundColor: colors.accent, borderRadius: radius.sm, paddingHorizontal: 12, paddingVertical: 6 },
  btnAceptarText: { color: colors.surface, fontFamily: fontFamily.semibold, fontSize: fontSizes[13] },
  quitar: { color: colors.danger, fontSize: fontSizes[12] },
  cifra: { flex: 1, minWidth: 52, position: 'relative' },
  cifraSiempre: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, paddingHorizontal: 4 },
  cifraAmbar: { backgroundColor: statusColors.warning.bg, borderRadius: radius.sm },
  cifraEtiqueta: { fontSize: 10, color: colors.textMuted },
  cifraInput: {
    minHeight: 28,
    paddingVertical: 2,
    paddingHorizontal: 2,
    fontSize: fontSizes[13],
    color: colors.textPrimary,
    fontFamily: fontFamily.regular,
  },
  inputOff: { color: colors.textMuted },
  punto: {
    position: 'absolute',
    top: 2,
    right: 2,
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.accent,
  },
  tarjeta: { padding: SPACING.sm, gap: SPACING.xs },
  tarjetaCab: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  numeros: { flexDirection: 'row', gap: SPACING.xs },
  flex1: { flex: 1, minWidth: 0 },
  btnAnadir: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', paddingVertical: 6 },
  btnAnadirText: { color: colors.accent, fontFamily: fontFamily.semibold, fontSize: fontSizes[13] },
  btnOff: { opacity: 0.4 },
  tactil: { minHeight: MIN_TOUCH, minWidth: MIN_TOUCH },
});
