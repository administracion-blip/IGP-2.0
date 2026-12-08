import { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, TextInput, TouchableOpacity, View, type TextStyle } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { colors, fontFamily, fontSizes, inputCursorProps, inputCursorStyle, radius, statusColors } from '../../constants/theme';
import { MIN_TOUCH, SPACING } from '../../constants/layout';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { formatMoneda } from '../../utils/formatMoneda';
import {
  MAX_LINEAS_ALBARAN,
  etiquetaDiferencia,
  parseImporte,
  textoNumero,
  type AvisoPrecio,
  type BorradorLinea,
  type DecisionFalta,
  type FaltaVisible,
  type LineaPedidoVista,
  type TotalesLeidos,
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
  /** Aceptar desde el círculo. Si no llega, usa onAceptar. */
  onAceptarIcono?: (clave: string, recordar: boolean) => void;
  onQuitarAceptacion: (clave: string) => void;
  onAceptarCuadran: (lineas: { clave: string; recordar: boolean }[]) => void;
  onTerminarCampo: () => void;
  /** Pie impreso del albarán, para contrastarlo con las líneas y con el pedido. */
  totalesLeidos?: TotalesLeidos | null;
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
  onAceptarIcono,
  onQuitarAceptacion,
  onAceptarCuadran,
  onTerminarCampo,
  totalesLeidos,
}: Props) {
  const { isPhone, isDesktop, isTablet, isLandscape } = useBreakpoint();
  const enColumnas = isDesktop || (isTablet && isLandscape);
  const [abiertas, setAbiertas] = useState<Set<string>>(new Set());
  const [productoAbierto, setProductoAbierto] = useState<string | null>(null);
  const [soloDif, setSoloDif] = useState(false);
  const [recordar, setRecordar] = useState<Record<string, boolean>>({});
  const [avisoCandado, setAvisoCandado] = useState<{ clave: string; texto: string } | null>(null);
  const pedidoPorIndice = new Map(pedidoLineas.map((pl) => [pl.lineIndex, pl]));

  const quiereRecordar = (clave: string) => recordar[clave] !== false;
  const aceptarIcono = onAceptarIcono ?? onAceptar;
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

      {enColumnas ? (
        <CotejoColumnas
          lineas={lineas}
          visibles={visibles}
          faltas={faltas}
          pedidoLineas={pedidoLineas}
          totalesLeidos={totalesLeidos ?? null}
          editable={editable}
          abiertas={abiertas}
          toggle={toggle}
          recordar={quiereRecordar}
          recordadas={recordadas}
          guardandoEquivalencia={guardandoEquivalencia}
          avisosPrecio={avisosPrecio}
          catalogo={catalogo}
          productosPedido={productosPedido}
          cargandoCatalogo={cargandoCatalogo}
          onCambio={onCambio}
          onProducto={onProducto}
          onQuitar={onQuitar}
          onDecision={onDecision}
          onDecisionFalta={onDecisionFalta}
          onAceptar={onAceptar}
          onAceptarIcono={aceptarIcono}
          onQuitarAceptacion={onQuitarAceptacion}
          avisoCandado={avisoCandado}
          onAvisarCandado={(clave, texto) => setAvisoCandado({ clave, texto })}
          onRecordar={(clave, v) => setRecordar((prev) => ({ ...prev, [clave]: v }))}
          onTerminarCampo={onTerminarCampo}
        />
      ) : (
        <>
      {isPhone ? null : (
        <View style={styles.cabTabla}>
          <Text style={[styles.th, styles.colProducto]}>Producto</Text>
          <View style={[styles.colNum, styles.bloquePedido]}>
            <Text style={styles.th}>Pedido</Text>
          </View>
          <View style={[styles.colAlb, styles.bloqueAlbaran]}>
            <Text style={styles.th}>Albarán</Text>
          </View>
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
                onAceptarIcono={() => aceptarIcono(l.clave, quiereRecordar(l.clave))}
                onQuitarAceptacion={() => onQuitarAceptacion(l.clave)}
                avisoCandado={avisoCandado?.clave === l.clave ? avisoCandado.texto : null}
                onAvisarCandado={(texto) => setAvisoCandado({ clave: l.clave, texto })}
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
                onAceptarIcono={() => aceptarIcono(l.clave, quiereRecordar(l.clave))}
                onQuitarAceptacion={() => onQuitarAceptacion(l.clave)}
                avisoCandado={avisoCandado?.clave === l.clave ? avisoCandado.texto : null}
                onAvisarCandado={(texto) => setAvisoCandado({ clave: l.clave, texto })}
                onTerminarCampo={onTerminarCampo}
              />
            )}
          </View>
        );
      })}

      {faltasVis.map((f) => (
        <View key={`falta-${f.pedidoLineIndex}`} style={styles.fila}>
          {isPhone ? (
            <View style={styles.tarjeta}>
              <View style={styles.tarjetaCab}>
                <View style={styles.flex1}>
                  <NombreConId nombre={f.productName || 'Producto del pedido'} id={f.productId} lines={2} />
                  <Text style={styles.desc}>Sin línea de albarán</Text>
                </View>
                <TouchableOpacity onPress={() => toggle(`falta-${f.pedidoLineIndex}`)} style={styles.flecha} accessibilityLabel="Detalle de la falta">
                  <MaterialIcons
                    name={abiertas.has(`falta-${f.pedidoLineIndex}`) ? 'expand-less' : 'chevron-right'}
                    size={20}
                    color={colors.textMuted}
                  />
                </TouchableOpacity>
              </View>
              <View style={[styles.bloquePedido, styles.bloqueApilado]}>
                <Text style={styles.bloqueEtiqueta}>Pedido</Text>
                <Text style={styles.pedidoTexto}>{textoPedidoLinea(f.pendienteQuantity, null, f.purchaseUnitName)}</Text>
              </View>
              <View style={[styles.bloqueAlbaran, styles.bloqueApilado]}>
                <Text style={styles.bloqueEtiqueta}>Albarán</Text>
                <Text style={styles.pedidoTexto}>—</Text>
              </View>
              <Text style={styles.dif}>
                {f.sustituye ? 'Sustituye' : 'No servida'} · {f.decisionFalta === 'servida' ? 'Servida' : 'Pendiente'}
              </Text>
            </View>
          ) : (
            <View style={styles.filaLinea}>
              <View style={styles.colProducto}>
                <NombreConId nombre={f.productName || 'Producto del pedido'} id={f.productId} lines={2} />
                <Text style={styles.desc}>Sin línea de albarán</Text>
              </View>
              <View style={[styles.colNum, styles.bloquePedido]}>
                <PedidoEnColumna cant={f.pendienteQuantity} precio={null} unidad={f.purchaseUnitName} />
              </View>
              <View style={[styles.colAlb, styles.bloqueAlbaran]}>
                <Text style={styles.pedidoTexto}>—</Text>
              </View>
              <Text style={styles.colDif}>{f.sustituye ? 'Sustituye' : 'No servida'}</Text>
              <Text style={styles.colEstado}>{f.decisionFalta === 'servida' ? 'Servida' : 'Pendiente'}</Text>
              <TouchableOpacity onPress={() => toggle(`falta-${f.pedidoLineIndex}`)} style={styles.flecha} accessibilityLabel="Detalle de la falta">
                <MaterialIcons
                  name={abiertas.has(`falta-${f.pedidoLineIndex}`) ? 'expand-less' : 'chevron-right'}
                  size={20}
                  color={colors.textMuted}
                />
              </TouchableOpacity>
            </View>
          )}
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
        </>
      )}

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

/** En la tabla estrecha, cantidad e importe van en dos líneas. */
function PedidoEnColumna({
  cant,
  precio,
  unidad,
}: {
  cant: number | null | undefined;
  precio: number | null | undefined;
  unidad: string | null;
}) {
  if (cant == null && precio == null) return <Text style={styles.pedidoTexto}>—</Text>;
  const c = cant == null ? '—' : textoNumero(cant);
  const u = unidad ? ` ${unidad}` : '';
  return (
    <View>
      <Text style={styles.pedidoTexto}>{`${c}${u}`}</Text>
      {precio != null ? <Text style={styles.pedidoImporte}>{formatMoneda(precio)}</Text> : null}
    </View>
  );
}

/** Total de la línea, solo lectura. Misma fórmula que `sumaLineas`: cantidad × precio × (1 − dto/100). */
function totalLinea(l: BorradorLinea): number | null {
  const cantidad = parseImporte(l.cantidad);
  const precio = parseImporte(l.precio);
  const dto = l.descuentoPct.trim() === '' ? 0 : parseImporte(l.descuentoPct);
  if (cantidad == null || precio == null || dto == null) return null;
  return cantidad * precio * (1 - dto / 100);
}

function totalDifiereDeLeido(l: BorradorLinea, total: number | null): boolean {
  if (total == null || typeof l.importeLeido !== 'number' || !Number.isFinite(l.importeLeido)) return false;
  return Math.abs(l.importeLeido - total) > 0.02;
}

function textoDiferencia(l: BorradorLinea): string {
  if (l.diferencia === 'exceso') return l.comparacion?.texto || etiquetaDiferencia(l.diferencia) || 'Llega de más';
  if (!l.revisada && l.motivoPropuesta) return l.motivoPropuesta;
  return etiquetaDiferencia(l.diferencia) || (l.revisada ? 'Cuadra' : '—');
}

/** Una cantidad por encima de lo pendiente, en la misma unidad, no se acepta sola. */
function patchCantidad(l: BorradorLinea, cantidad: string, pedido: LineaPedidoVista | null): Partial<BorradorLinea> {
  const n = parseImporte(cantidad);
  const mismaUnidad = Boolean(pedido && l.purchaseUnitId && l.purchaseUnitId === pedido.purchaseUnitId);
  const deMas = mismaUnidad && n != null && n > pedido!.pendienteQuantity + 0.001;
  if (deMas) return { cantidad, revisada: false, diferencia: 'exceso' };
  if (l.precargada) {
    return { cantidad, revisada: true, ...(l.diferencia === 'exceso' ? { diferencia: 'cantidad' as const } : {}) };
  }
  return { cantidad, ...(l.diferencia === 'exceso' ? { diferencia: 'cantidad' as const } : {}) };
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
  onAceptarIcono?: () => void;
  onQuitarAceptacion?: () => void;
  avisoCandado?: string | null;
  onAvisarCandado?: (texto: string) => void;
  onTerminarCampo: () => void;
};

function nombreLinea(l: BorradorLinea): string {
  return (l.productName || l.descripcionLeida || 'línea').trim() || 'línea';
}

function motivoCandado(l: BorradorLinea): string {
  return l.comparacion?.texto || (l.productId ? 'El formato no existe en Ágora' : 'Falta el producto');
}

const DIFERENCIAS_AVISO = new Set(['exceso', 'precio', 'cantidad', 'formato']);

function IconoAceptar({
  linea,
  editable,
  onAceptar,
  onQuitar,
  onAvisar,
}: {
  linea: BorradorLinea;
  editable: boolean;
  onAceptar: () => void;
  onQuitar: () => void;
  onAvisar: (texto: string) => void;
}) {
  const { isDesktop } = useBreakpoint();
  const [foco, setFoco] = useState(false);
  const nombre = nombreLinea(linea);
  const candado = linea.bloqueada;
  const aviso = !linea.revisada && DIFERENCIAS_AVISO.has(linea.diferencia);
  const icono = candado ? 'lock' : linea.revisada ? 'check-circle' : 'radio-button-unchecked';
  const color = candado
    ? colors.textDisabled
    : linea.revisada
      ? colors.success
      : aviso
        ? colors.warning
        : colors.textSecondary;
  const motivo = candado ? motivoCandado(linea) : '';
  const etiqueta = candado
    ? `No se puede aceptar: ${motivo}`
    : linea.revisada
      ? `Quitar aceptación: ${nombre}`
      : `Aceptar línea: ${nombre}`;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={etiqueta}
      accessibilityState={{ disabled: !editable }}
      disabled={!editable}
      hitSlop={isDesktop ? 6 : 0}
      onPress={() => {
        if (candado) {
          onAvisar(motivo);
          return;
        }
        if (linea.revisada) onQuitar();
        else onAceptar();
      }}
      onLongPress={() => {
        if (candado) onAvisar(motivo);
      }}
      onFocus={() => setFoco(true)}
      onBlur={() => setFoco(false)}
      style={({ pressed }) => [
        styles.iconoAceptar,
        !isDesktop && styles.iconoAceptarTactil,
        pressed && editable && styles.iconoAceptarPressed,
        foco && styles.iconoAceptarFoco,
      ]}
      {...(Platform.OS === 'web' && motivo ? { title: motivo } : {})}
    >
      <MaterialIcons name={icono} size={isDesktop ? 22 : 26} color={color} />
    </Pressable>
  );
}

function NombreConId({ nombre, id, lines = 1 }: { nombre: string; id?: string | null; lines?: number }) {
  return (
    <View style={styles.nombreFila}>
      <Text style={[styles.producto, styles.nombreTexto]} numberOfLines={lines}>{nombre}</Text>
      {id ? (
        <View style={styles.idBadge}>
          <Text style={styles.idBadgeText}>{id}</Text>
        </View>
      ) : null}
    </View>
  );
}

function FilaTabla(p: FilaProps) {
  const l = p.linea;
  const amberCant = l.diferencia === 'cantidad' || l.diferencia === 'exceso';
  const amberPrecio = l.diferencia === 'precio';
  return (
    <View>
      <View style={styles.filaLinea}>
        <View style={styles.colProducto}>
          <View style={styles.productoCab}>
            <IconoAceptar
              linea={l}
              editable={p.editable}
              onAceptar={p.onAceptarIcono ?? p.onAceptar}
              onQuitar={p.onQuitarAceptacion ?? (() => {})}
              onAvisar={p.onAvisarCandado ?? (() => {})}
            />
            <TouchableOpacity style={styles.flex1} onPress={p.onAbrirProducto} disabled={!p.editable} accessibilityLabel="Editar producto">
              <NombreConId nombre={l.productName || 'Elegir producto'} id={l.productId} />
              <Text style={styles.desc} numberOfLines={1}>
                {l.descripcionLeida || 'Línea nueva'}
              </Text>
            </TouchableOpacity>
          </View>
          {p.avisoCandado ? <Text style={styles.avisoCandado}>{p.avisoCandado}</Text> : null}
        </View>
        <View style={[styles.colNum, styles.bloquePedido]}>
          {p.pedido ? (
            <PedidoEnColumna
              cant={p.pedido.pendienteQuantity}
              precio={p.pedido.price}
              unidad={p.pedido.purchaseUnitName}
            />
          ) : (
            <Text style={styles.pedidoTexto}>—</Text>
          )}
        </View>
        <View style={[styles.colAlb, styles.bloqueAlbaran]}>
          <Cifra
            valor={l.cantidad}
            etiqueta="Cant."
            editable={p.editable}
            amber={amberCant}
            punto={distintoDeLeido(l.cantidad, l.cantidadLeida)}
            onCommit={(cantidad) => {
              p.onCambio(l.clave, patchCantidad(l, cantidad, p.pedido));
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
          <TotalLinea linea={l} />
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
        <IconoAceptar
          linea={l}
          editable={p.editable}
          onAceptar={p.onAceptarIcono ?? p.onAceptar}
          onQuitar={p.onQuitarAceptacion ?? (() => {})}
          onAvisar={p.onAvisarCandado ?? (() => {})}
        />
        <View style={styles.flex1}>
          <NombreConId nombre={l.productName || l.descripcionLeida || 'Línea nueva'} id={l.productId} />
          {l.descripcionLeida ? <Text style={styles.desc}>{l.descripcionLeida}</Text> : null}
          {p.avisoCandado ? <Text style={styles.avisoCandado}>{p.avisoCandado}</Text> : null}
        </View>
        <TouchableOpacity onPress={p.onToggle} style={styles.flecha} accessibilityLabel="Abrir detalle">
          <MaterialIcons name={p.abierta ? 'expand-less' : 'chevron-right'} size={22} color={colors.textMuted} />
        </TouchableOpacity>
      </View>
      <View style={[styles.bloquePedido, styles.bloqueApilado]}>
        <Text style={styles.bloqueEtiqueta}>Pedido</Text>
        <Text style={styles.pedidoTexto}>
          {p.pedido ? textoPedidoLinea(p.pedido.pendienteQuantity, p.pedido.price, p.pedido.purchaseUnitName) : '—'}
        </Text>
      </View>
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
      <View style={[styles.bloqueAlbaran, styles.bloqueApilado]}>
        <Text style={styles.bloqueEtiqueta}>Albarán</Text>
        <View style={styles.numeros}>
          <Cifra valor={l.cantidad} etiqueta="Cant." editable={p.editable} siempre amber={l.diferencia === 'cantidad'} punto={distintoDeLeido(l.cantidad, l.cantidadLeida)} onCommit={(cantidad) => { p.onCambio(l.clave, { cantidad }); p.onTerminarCampo(); }} />
          <Cifra valor={l.precio} etiqueta="Precio" editable={p.editable} siempre amber={l.diferencia === 'precio'} punto={distintoDeLeido(l.precio, l.precioLeido)} onCommit={(precio) => { p.onCambio(l.clave, { precio }); p.onTerminarCampo(); }} />
          <Cifra valor={l.descuentoPct} etiqueta="Dto %" editable={p.editable} siempre amber={false} punto={distintoDeLeido(l.descuentoPct, l.descuentoPctLeido)} onCommit={(descuentoPct) => { p.onCambio(l.clave, { descuentoPct }); p.onTerminarCampo(); }} />
          <TotalLinea linea={l} />
        </View>
      </View>
      <Text style={styles.dif}>{textoDiferencia(l)} · {l.revisada ? 'Aceptada' : 'Propuesta'}</Text>
      {p.abierta ? <Detalle {...p} /> : null}
    </View>
  );
}

function Detalle(p: FilaProps) {
  const { isPhone } = useBreakpoint();
  const l = p.linea;
  const decision = l.decisionFalta ?? 'pendiente';
  return (
    <View style={styles.detalle}>
      <View style={[styles.detalleFila, isPhone && styles.detalleFilaApilada]}>
        <View style={styles.detalleSelector}>
          <SelectorProductoFormato
            productId={l.productId}
            productName={l.productName}
            purchaseUnitId={l.purchaseUnitId}
            purchaseUnitName={l.purchaseUnitName}
            catalogo={p.catalogo}
            primero={p.productosPedido}
            cargando={p.cargandoCatalogo}
            disabled={!p.editable}
            apilar={isPhone}
            onCambio={p.onProducto}
          />
        </View>
        <TouchableOpacity
          style={styles.check}
          onPress={() => p.onRecordar(!p.recordar)}
          disabled={!p.editable}
          accessibilityLabel="Recordar equivalencia"
        >
          <MaterialIcons name={p.recordar ? 'check-box' : 'check-box-outline-blank'} size={20} color={colors.accent} />
          <Text style={styles.checkText}>{p.recordada ? 'Equivalencia recordada' : 'Recordar'}</Text>
        </TouchableOpacity>
        {p.editable && !l.revisada ? (
          <TouchableOpacity style={styles.btnAceptar} onPress={p.onAceptar} disabled={p.guardando}>
            <Text style={styles.btnAceptarText}>Aceptar</Text>
          </TouchableOpacity>
        ) : null}
        {p.editable ? (
          <TouchableOpacity onPress={p.onQuitar} accessibilityLabel="Quitar línea" style={styles.papelera}>
            <MaterialIcons name="delete-outline" size={22} color={colors.danger} />
          </TouchableOpacity>
        ) : null}
      </View>
      {p.corta ? (
        <View style={styles.decision}>
          <BotonDecision texto="Dejar pendiente" activo={decision === 'pendiente'} disabled={!p.editable} onPress={() => p.onDecision('pendiente')} />
          <BotonDecision texto="Dar por servida" activo={decision === 'servida'} disabled={!p.editable} onPress={() => p.onDecision('servida')} />
        </View>
      ) : null}
      {p.aviso ? <Text style={styles.aviso}>{p.aviso}</Text> : null}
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

function TotalLinea({ linea, amber = false }: { linea: BorradorLinea; amber?: boolean }) {
  const total = totalLinea(linea);
  const aviso = amber || totalDifiereDeLeido(linea, total);
  return (
    <View style={[styles.total, aviso && styles.totalAmbar]}>
      <Text style={styles.cifraEtiqueta}>Total</Text>
      <Text style={[styles.totalValor, aviso && styles.totalValorAmbar]}>{total == null ? '—' : formatMoneda(total)}</Text>
    </View>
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

function agruparCotejo(
  lineas: BorradorLinea[],
  pedidoLineas: LineaPedidoVista[],
  faltas: FaltaVisible[],
): { id: string; lineas: BorradorLinea[]; pedido: LineaPedidoVista | null; repetida: boolean; falta: FaltaVisible | null }[] {
  const porIndice = new Map(pedidoLineas.map((p) => [p.lineIndex, p]));
  const vistos = new Set<number>();
  const grupos: { id: string; lineas: BorradorLinea[]; pedido: LineaPedidoVista | null; repetida: boolean; falta: FaltaVisible | null }[] = [];
  for (const l of lineas) {
    const idx = l.pedidoLineIndex;
    const ultimo = grupos[grupos.length - 1];
    if (ultimo && idx != null && !ultimo.repetida && ultimo.pedido?.lineIndex === idx && ultimo.lineas.length > 0) {
      ultimo.lineas.push(l);
      continue;
    }
    const pedido = idx == null ? null : porIndice.get(idx) ?? null;
    const repetida = idx != null && vistos.has(idx);
    if (idx != null) vistos.add(idx);
    grupos.push({ id: l.clave, lineas: [l], pedido, repetida, falta: null });
  }
  for (const f of faltas) {
    if (vistos.has(f.pedidoLineIndex)) continue;
    grupos.push({
      id: `falta-${f.pedidoLineIndex}`,
      lineas: [],
      pedido: porIndice.get(f.pedidoLineIndex) ?? null,
      repetida: false,
      falta: f,
    });
  }
  return grupos;
}

type Desglose = { base: number | null; iva: number | null; total: number | null };

/** Ágora guarda el IVA como fracción (0,21). Un valor mayor que 1 se toma como porcentaje. */
function tasaIva(v: number | null | undefined): number | null {
  if (v == null || !Number.isFinite(v) || v < 0) return null;
  return v > 1 ? v / 100 : v;
}

function desgloseAlbaran(lineas: BorradorLinea[]): Desglose {
  if (!lineas.length) return { base: 0, iva: 0, total: 0 };
  let base = 0;
  let iva = 0;
  let ivaOk = true;
  for (const l of lineas) {
    const n = totalLinea(l);
    if (n == null) return { base: null, iva: null, total: null };
    base += n;
    if (l.ivaPctLeido == null) ivaOk = false;
    else iva += n * (l.ivaPctLeido / 100);
  }
  return { base, iva: ivaOk ? iva : null, total: ivaOk ? base + iva : null };
}

function desglosePedido(lineas: LineaPedidoVista[]): Desglose {
  let base = 0;
  let iva = 0;
  let ivaOk = true;
  for (const l of lineas) {
    if (!(l.pendienteQuantity > 0) || l.price == null) continue;
    const b = l.pendienteQuantity * l.price;
    base += b;
    const tasa = tasaIva(l.vatRate);
    if (tasa == null) ivaOk = false;
    else iva += b * tasa;
  }
  return { base, iva: ivaOk ? iva : null, total: ivaOk ? base + iva : null };
}

function cifrasDifieren(a: number | null, b: number | null): boolean {
  if (a == null || b == null) return false;
  return Math.abs(a - b) > 0.02;
}

function sumaCantidades(lineas: BorradorLinea[]): number | null {
  let s = 0;
  for (const l of lineas) {
    const n = parseImporte(l.cantidad);
    if (n == null) return null;
    s += n;
  }
  return s;
}

type CotejoGrupo = {
  cantidad: boolean;
  precio: boolean;
  total: boolean;
  /** Factor entero si cantidad y precio se desvían en sentidos opuestos y el total cuadra. */
  factorFormato: number | null;
  totalPedido: number | null;
};

/** Compara lo servido con la línea del pedido: suma de cantidades y de totales, y precio si es una sola línea. */
function cotejarGrupo(lineas: BorradorLinea[], pedido: LineaPedidoVista | null): CotejoGrupo {
  const vacio: CotejoGrupo = { cantidad: false, precio: false, total: false, factorFormato: null, totalPedido: null };
  if (!pedido || lineas.length === 0) return vacio;
  const qP = pedido.pendienteQuantity;
  const pP = pedido.price;
  const totalPedido = pP != null ? qP * pP : null;
  const qA = sumaCantidades(lineas);
  let tA: number | null = 0;
  for (const l of lineas) {
    const t = totalLinea(l);
    if (t == null || tA == null) {
      tA = null;
      break;
    }
    tA += t;
  }
  const pA = lineas.length === 1 ? parseImporte(lineas[0].precio) : null;
  const cantidad = qA != null && Math.abs(qA - qP) > 0.001;
  const precio = pA != null && pP != null && Math.abs(pA - pP) > 0.005;
  const total = tA != null && totalPedido != null && Math.abs(tA - totalPedido) > 0.02;
  let factorFormato: number | null = null;
  if (lineas.length === 1 && qA != null && qA > 0 && qP > 0 && pA != null && pA > 0 && pP != null && pP > 0 && cantidad) {
    const mayor = Math.max(qA, qP) / Math.min(qA, qP);
    const k = Math.round(mayor);
    const precioInverso = qA > qP ? pP / pA : pA / pP;
    const brutoA = qA * pA;
    const brutoP = qP * pP;
    if (k >= 2 && Math.abs(mayor - k) < 0.01 && Math.abs(precioInverso - k) / k < 0.03 && Math.abs(brutoA - brutoP) / brutoP < 0.03) {
      factorFormato = k;
    }
  }
  return { cantidad, precio, total, factorFormato, totalPedido };
}

function CeldaPedido({ etiqueta, valor, amber }: { etiqueta: string; valor: string; amber: boolean }) {
  return (
    <View style={[styles.cifra, amber && styles.cifraAmbar]}>
      <Text style={styles.cifraEtiqueta}>{etiqueta}</Text>
      <Text style={[styles.cifraValor, amber && styles.totalValorAmbar]} numberOfLines={1}>{valor}</Text>
    </View>
  );
}

function LineaTotales({
  base,
  iva,
  total,
  avisoBase,
  avisoIva,
  avisoTotal,
}: {
  base: number | null;
  iva: number | null;
  total: number | null;
  avisoBase: boolean;
  avisoIva: boolean;
  avisoTotal: boolean;
}) {
  const trozo = (etiqueta: string, valor: number | null, aviso: boolean) => (
    <Text style={aviso ? styles.resumenAviso : undefined}>{`${etiqueta} ${formatMoneda(valor)}`}</Text>
  );
  return (
    <Text style={styles.resumenLinea} numberOfLines={2}>
      {trozo('Base', base, avisoBase)}
      {' · '}
      {trozo('IVA', iva, avisoIva)}
      {' · '}
      {trozo('Total', total, avisoTotal)}
    </Text>
  );
}

function CotejoColumnas({
  lineas,
  visibles,
  faltas,
  pedidoLineas,
  totalesLeidos,
  editable,
  abiertas,
  toggle,
  recordar,
  recordadas,
  guardandoEquivalencia,
  avisosPrecio,
  catalogo,
  productosPedido,
  cargandoCatalogo,
  onCambio,
  onProducto,
  onQuitar,
  onDecision,
  onDecisionFalta,
  onAceptar,
  onAceptarIcono,
  onQuitarAceptacion,
  avisoCandado,
  onAvisarCandado,
  onRecordar,
  onTerminarCampo,
}: {
  lineas: BorradorLinea[];
  visibles: BorradorLinea[];
  faltas: FaltaVisible[];
  pedidoLineas: LineaPedidoVista[];
  totalesLeidos: TotalesLeidos | null;
  editable: boolean;
  abiertas: Set<string>;
  toggle: (clave: string) => void;
  recordar: (clave: string) => boolean;
  recordadas: ReadonlySet<string>;
  guardandoEquivalencia: string | null;
  avisosPrecio: AvisoPrecio[];
  catalogo: ProductoCatalogo[];
  productosPedido?: string[];
  cargandoCatalogo?: boolean;
  onCambio: (clave: string, patch: Partial<BorradorLinea>) => void;
  onProducto: (clave: string, sel: SeleccionProducto) => void;
  onQuitar: (clave: string) => void;
  onDecision: (clave: string, decision: DecisionFalta) => void;
  onDecisionFalta: (pedidoLineIndex: number, decision: DecisionFalta) => void;
  onAceptar: (clave: string, recordar: boolean) => void;
  onAceptarIcono: (clave: string, recordar: boolean) => void;
  onQuitarAceptacion: (clave: string) => void;
  avisoCandado: { clave: string; texto: string } | null;
  onAvisarCandado: (clave: string, texto: string) => void;
  onRecordar: (clave: string, v: boolean) => void;
  onTerminarCampo: () => void;
}) {
  const grupos = agruparCotejo(visibles, pedidoLineas, faltas);
  const alb = desgloseAlbaran(lineas);
  const ped = desglosePedido(pedidoLineas);
  const impreso = totalesLeidos;
  return (
    <View style={styles.cotejo}>
      <View style={styles.cotejoFila}>
        <View style={[styles.cotejoCol, styles.bloqueAlbaran]}>
          <Text style={styles.th}>Albarán</Text>
          <LineaTotales
            base={impreso?.base ?? null}
            iva={impreso?.iva ?? null}
            total={impreso?.total ?? null}
            avisoBase={cifrasDifieren(alb.base, impreso?.base ?? null)}
            avisoIva={cifrasDifieren(alb.iva, impreso?.iva ?? null)}
            avisoTotal={cifrasDifieren(alb.total, impreso?.total ?? null)}
          />
        </View>
        <View style={styles.cotejoMarca} />
        <View style={[styles.cotejoCol, styles.bloquePedido]}>
          <Text style={styles.th}>Pedido</Text>
          <LineaTotales
            base={ped.base}
            iva={ped.iva}
            total={ped.total}
            avisoBase={cifrasDifieren(ped.base, impreso?.base ?? null)}
            avisoIva={cifrasDifieren(ped.iva, impreso?.iva ?? null)}
            avisoTotal={cifrasDifieren(ped.total, impreso?.total ?? null)}
          />
        </View>
      </View>
      {grupos.map((g) => {
        const bloqueada = g.lineas.some((l) => l.bloqueada);
        const aceptada = g.lineas.length > 0 && g.lineas.every((l) => l.revisada);
        const marca = bloqueada ? colors.danger : aceptada ? colors.success : colors.borderStrong;
        const recibidas = g.lineas.length > 1 ? sumaCantidades(g.lineas) : null;
        const abierta = g.lineas.some((l) => abiertas.has(l.clave)) || abiertas.has(g.id);
        const cot = g.repetida ? cotejarGrupo([], null) : cotejarGrupo(g.lineas, g.pedido);
        const notaPedido = g.repetida
          ? 'Misma línea del pedido'
          : cot.factorFormato != null
            ? `¿Formato distinto? ×${cot.factorFormato}`
            : recibidas != null && g.pedido
              ? `Recibidas ${textoNumero(recibidas)} de ${textoNumero(g.pedido.pendienteQuantity)}`
              : '';
        return (
          <View key={g.id} style={[styles.fila, bloqueada && styles.filaBloqueada, abierta && styles.filaAbierta]}>
            <View style={styles.cotejoFila}>
              <View style={[styles.cotejoCol, styles.bloqueAlbaran]}>
                {g.lineas.length === 0 ? (
                  <View style={styles.cotejoLinea}>
                    <View style={styles.cotejoProd}>
                      <Text style={styles.producto}>No servida</Text>
                      <Text style={styles.desc}>{g.falta?.productName || g.pedido?.productName || 'Línea del pedido'}</Text>
                    </View>
                    <TouchableOpacity onPress={() => toggle(g.id)} style={styles.flecha} accessibilityLabel="Detalle de la falta">
                      <MaterialIcons name={abiertas.has(g.id) ? 'expand-less' : 'chevron-right'} size={22} color={colors.textMuted} />
                    </TouchableOpacity>
                  </View>
                ) : (
                  g.lineas.map((l) => (
                    <View key={l.clave} style={styles.cotejoLinea}>
                      <View style={styles.cotejoCabLinea}>
                        <IconoAceptar
                          linea={l}
                          editable={editable}
                          onAceptar={() => onAceptarIcono(l.clave, recordar(l.clave))}
                          onQuitar={() => onQuitarAceptacion(l.clave)}
                          onAvisar={(texto) => onAvisarCandado(l.clave, texto)}
                        />
                        <TouchableOpacity style={styles.cotejoProd} onPress={() => toggle(l.clave)} disabled={!editable} accessibilityLabel="Editar producto">
                          <NombreConId nombre={l.productName || 'Elegir producto'} id={l.productId} />
                          <Text style={styles.desc} numberOfLines={1}>{l.descripcionLeida || 'Línea nueva'}</Text>
                          {avisoCandado?.clave === l.clave ? <Text style={styles.avisoCandado}>{avisoCandado.texto}</Text> : null}
                        </TouchableOpacity>
                        <TouchableOpacity onPress={() => toggle(l.clave)} style={styles.flecha} accessibilityLabel={abiertas.has(l.clave) ? 'Cerrar detalle' : 'Abrir detalle'}>
                          <MaterialIcons name={abiertas.has(l.clave) ? 'expand-less' : 'chevron-right'} size={22} color={colors.textMuted} />
                        </TouchableOpacity>
                      </View>
                      <View style={styles.cotejoCifras}>
                        <Cifra
                          valor={l.cantidad}
                          etiqueta="Cant."
                          editable={editable}
                          amber={l.diferencia === 'cantidad' || l.diferencia === 'exceso' || cot.cantidad}
                          punto={distintoDeLeido(l.cantidad, l.cantidadLeida)}
                          onCommit={(cantidad) => {
                            onCambio(l.clave, patchCantidad(l, cantidad, g.pedido));
                            onTerminarCampo();
                          }}
                        />
                        <Cifra
                          valor={l.precio}
                          etiqueta="Precio"
                          editable={editable}
                          amber={l.diferencia === 'precio' || cot.precio}
                          punto={distintoDeLeido(l.precio, l.precioLeido)}
                          onCommit={(precio) => {
                            onCambio(l.clave, { precio });
                            onTerminarCampo();
                          }}
                        />
                        <Cifra
                          valor={l.descuentoPct}
                          etiqueta="Dto"
                          editable={editable}
                          amber={false}
                          punto={distintoDeLeido(l.descuentoPct, l.descuentoPctLeido)}
                          onCommit={(descuentoPct) => {
                            onCambio(l.clave, { descuentoPct });
                            onTerminarCampo();
                          }}
                        />
                        <TotalLinea linea={l} amber={cot.total} />
                      </View>
                    </View>
                  ))
                )}
              </View>
              <View style={[styles.cotejoMarca, { backgroundColor: marca }]} />
              <View style={[styles.cotejoCol, styles.bloquePedido, g.repetida && styles.cotejoRepetida]}>
                {g.pedido == null ? (
                  <View style={styles.cotejoLinea}>
                    <Text style={styles.producto}>{g.lineas.length ? 'No pedida' : '—'}</Text>
                    <Text style={styles.desc}>{g.lineas.length ? 'Esta línea no está en el pedido' : ''}</Text>
                  </View>
                ) : (
                  <View style={styles.cotejoLinea}>
                    <View style={styles.cotejoProd}>
                      <NombreConId nombre={g.pedido.productName || 'Línea del pedido'} id={g.pedido.productId} />
                      <Text
                        style={[styles.desc, cot.factorFormato != null && styles.resumenAviso]}
                        numberOfLines={1}
                      >
                        {notaPedido || (g.pedido.purchaseUnitName ?? ' ')}
                      </Text>
                    </View>
                    {g.repetida ? null : (
                      <View style={styles.cotejoCifras}>
                        <CeldaPedido
                          etiqueta="Cant."
                          valor={textoNumero(g.pedido.pendienteQuantity) || '—'}
                          amber={cot.cantidad}
                        />
                        <CeldaPedido etiqueta="Precio" valor={g.pedido.price != null ? textoNumero(g.pedido.price) : '—'} amber={cot.precio} />
                        <CeldaPedido etiqueta="Dto" valor="—" amber={false} />
                        <CeldaPedido etiqueta="Total" valor={formatMoneda(cot.totalPedido ?? (g.pedido.price != null ? g.pedido.pendienteQuantity * g.pedido.price : null))} amber={cot.total} />
                      </View>
                    )}
                  </View>
                )}
              </View>
            </View>
            {g.lineas.filter((l) => abiertas.has(l.clave)).map((l) => {
              const delta = l.comparacion?.deltaCantidadBase;
              const sobra = delta != null && delta > 0;
              const corta = l.pedidoLineIndex != null && !sobra && (l.decisionFalta != null || (delta != null && delta < 0));
              return (
                <Detalle
                  key={l.clave}
                  linea={l}
                  pedido={g.pedido}
                  editable={editable}
                  abierta
                  corta={corta}
                  productoAbierto={false}
                  recordar={recordar(l.clave)}
                  recordada={l.equivalenciaAplicada || recordadas.has(l.clave)}
                  guardando={guardandoEquivalencia === l.clave}
                  aviso={avisoDe(avisosPrecio, l.productId)?.texto ?? null}
                  catalogo={catalogo}
                  productosPedido={productosPedido}
                  cargandoCatalogo={cargandoCatalogo}
                  onToggle={() => toggle(l.clave)}
                  onAbrirProducto={() => toggle(l.clave)}
                  onCambio={onCambio}
                  onProducto={(sel) => {
                    onProducto(l.clave, sel);
                    onTerminarCampo();
                  }}
                  onQuitar={() => onQuitar(l.clave)}
                  onDecision={(d) => onDecision(l.clave, d)}
                  onRecordar={(v) => onRecordar(l.clave, v)}
                  onAceptar={() => onAceptar(l.clave, recordar(l.clave))}
                  onTerminarCampo={onTerminarCampo}
                />
              );
            })}
            {g.falta && abiertas.has(g.id) ? (
              <View style={styles.detalle}>
                <Text style={styles.detalleLabel}>Cantidad corta</Text>
                <View style={styles.decision}>
                  <BotonDecision texto="Dejar pendiente" activo={g.falta.decisionFalta !== 'servida'} disabled={!editable} onPress={() => onDecisionFalta(g.falta!.pedidoLineIndex, 'pendiente')} />
                  <BotonDecision texto="Dar por servida" activo={g.falta.decisionFalta === 'servida'} disabled={!editable} onPress={() => onDecisionFalta(g.falta!.pedidoLineIndex, 'servida')} />
                </View>
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  lista: { gap: SPACING.xs, position: 'relative', zIndex: 1 },
  cotejo: { gap: SPACING.xs },
  cotejoFila: { flexDirection: 'row', alignItems: 'stretch', gap: 6 },
  cotejoCol: { flex: 1, minWidth: 0, justifyContent: 'center', overflow: 'hidden' },
  cotejoLinea: { gap: 2, paddingVertical: 2 },
  cotejoCabLinea: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  productoCab: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  iconoAceptar: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.sm,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  iconoAceptarTactil: { width: MIN_TOUCH, height: MIN_TOUCH },
  iconoAceptarPressed: { backgroundColor: colors.navPressed },
  iconoAceptarFoco: { borderColor: colors.accent },
  avisoCandado: { fontSize: fontSizes[12], color: colors.textSecondary, marginTop: 2 },
  cotejoProd: { flex: 1, minWidth: 0 },
  cotejoCifras: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  cotejoMarca: { width: 3, borderRadius: 2, backgroundColor: colors.border },
  cotejoRepetida: { opacity: 0.55 },
  pedidoBloque: { gap: 2 },
  resumenLinea: { fontSize: fontSizes[12], color: colors.textSecondary, marginTop: 2 },
  resumenAviso: { color: statusColors.warning.text, fontFamily: fontFamily.semibold },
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
  colNum: { flex: 0.55, minWidth: 72, maxWidth: 108, justifyContent: 'center' },
  colAlb: { flex: 2.3, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 4 },
  colDif: { flex: 0.9, fontSize: fontSizes[12], color: colors.textMuted },
  colEstado: { width: 72, fontSize: fontSizes[12], color: colors.textPrimary },
  colFlecha: { width: 28 },
  producto: { fontFamily: fontFamily.medium, fontSize: fontSizes[13], color: colors.textStrong },
  nombreFila: { flexDirection: 'row', alignItems: 'center', gap: 6, minWidth: 0 },
  nombreTexto: { flexShrink: 1 },
  idBadge: {
    flexShrink: 0,
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: radius.sm,
    backgroundColor: colors.accentMuted,
  },
  idBadgeText: { fontSize: 10, fontFamily: fontFamily.semibold, color: colors.accent },
  desc: { fontSize: fontSizes[12], color: colors.textMuted },
  bloquePedido: {
    backgroundColor: colors.accentMuted,
    borderRadius: radius.sm,
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
  bloqueAlbaran: {
    backgroundColor: '#fffdf8',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingHorizontal: 4,
    paddingVertical: 4,
  },
  bloqueApilado: { alignSelf: 'stretch', gap: 2 },
  bloqueEtiqueta: { fontSize: 10, color: colors.textSecondary, fontFamily: fontFamily.semibold },
  pedidoTexto: { fontSize: fontSizes[12], color: colors.textPrimary },
  pedidoImporte: { fontSize: fontSizes[12], color: colors.textSecondary },
  dif: { flex: 1, fontSize: fontSizes[12], color: colors.textMuted },
  difAmbar: { color: statusColors.warning.text },
  flecha: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  selectorCelda: { paddingHorizontal: SPACING.xs, paddingBottom: SPACING.xs, zIndex: 5 },
  detalle: { padding: SPACING.sm, gap: SPACING.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  detalleFila: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  detalleFilaApilada: { flexDirection: 'column', alignItems: 'stretch' },
  detalleSelector: { flex: 1, minWidth: 0, zIndex: 2 },
  detalleLabel: { fontSize: fontSizes[12], color: colors.textMuted },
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
  papelera: { width: MIN_TOUCH, height: MIN_TOUCH, alignItems: 'center', justifyContent: 'center' },
  cifra: { flex: 1, minWidth: 52, position: 'relative' },
  total: { flex: 1, minWidth: 64, justifyContent: 'center' },
  totalAmbar: { backgroundColor: statusColors.warning.bg, borderRadius: radius.sm },
  totalValor: {
    minHeight: 28,
    paddingVertical: 2,
    paddingHorizontal: 2,
    fontSize: fontSizes[13],
    color: colors.textPrimary,
    fontFamily: fontFamily.medium,
  },
  totalValorAmbar: { color: statusColors.warning.text },
  cifraSiempre: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, paddingHorizontal: 4 },
  cifraAmbar: { backgroundColor: statusColors.warning.bg, borderRadius: radius.sm },
  cifraEtiqueta: { fontSize: 10, color: colors.textMuted },
  cifraValor: {
    minHeight: 28,
    paddingVertical: 2,
    paddingHorizontal: 2,
    fontSize: fontSizes[13],
    color: colors.textPrimary,
    fontFamily: fontFamily.regular,
  },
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
