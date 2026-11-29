import React, { useEffect, useState, useCallback, useMemo, useRef, memo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  TouchableOpacity,
  TextInput,
  Platform,
  Modal,
  Pressable,
  KeyboardAvoidingView,
  Switch,
  type TextStyle,
} from 'react-native';
import { useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { formatId6 } from '../utils/idFormat';
import { SelectorDesplegable } from '../components/SelectorDesplegable';
import { EtiquetaZona, OPCIONES_ZONA, letraZona } from '../components/compras/EtiquetaZona';
import { useProductosCache } from '../contexts/ProductosCache';
import { useAuth } from '../contexts/AuthContext';
import { useLocalToast } from '../components/Toast';
import { apiFetch } from '../utils/api';
import { erpTableStyles } from '../constants/erpTableStyles';
import {
  colors,
  fontFamily,
  fontSizes,
  iconSize,
  radius,
  SPACING,
  statusColors,
  typography,
} from '../constants/theme';
import { EstadoVacio } from '../components/ui/EstadoVacio';

const PAGE_SIZE = 50;
const MIN_COL_WIDTH = 48;

/** Columnas preferidas para Productos Ágora (solo campos permitidos por API) */
const PREFERRED_COLS_AGORA = ['Id', 'IGP', 'Name', 'Zona', 'FamilyId', 'FamilyName', 'VatId', 'VatName', 'VatPercent', 'ultimo_iva_compra', 'CostPrice', 'CostPrices', 'BaseSaleFormatId', 'Active', 'IsSoldByWeight'];

const DEFAULT_COL_WIDTH = 90;

type Producto = Record<string, unknown>;

type FiltroOperador = 'contiene' | 'igual' | 'empieza' | 'no_contiene' | '>' | '<' | '>=' | '<=' | '!=' | 'true' | 'false';
type FiltroAvanzado = { id: string; columna: string; operador: FiltroOperador; valor: string };

const OPERADORES_TEXTO: { key: FiltroOperador; label: string }[] = [
  { key: 'contiene', label: 'contiene' },
  { key: 'igual', label: 'es igual a' },
  { key: 'empieza', label: 'empieza por' },
  { key: 'no_contiene', label: 'no contiene' },
];
const OPERADORES_NUMERICO: { key: FiltroOperador; label: string }[] = [
  { key: 'igual', label: '=' },
  { key: '>', label: '>' },
  { key: '<', label: '<' },
  { key: '>=', label: '>=' },
  { key: '<=', label: '<=' },
  { key: '!=', label: '≠' },
];
const OPERADORES_BOOL: { key: FiltroOperador; label: string }[] = [
  { key: 'true', label: 'es verdadero' },
  { key: 'false', label: 'es falso' },
];

const COLUMNAS_NUMERICAS = ['CostPrice', 'Price', 'VatPercent', 'ultimo_iva_compra'];
const COLUMNAS_BOOLEANAS = ['IGP', 'Active', 'IsSoldByWeight'];

function operadoresPorColumna(col: string) {
  if (COLUMNAS_BOOLEANAS.includes(col)) return OPERADORES_BOOL;
  if (COLUMNAS_NUMERICAS.includes(col)) return OPERADORES_NUMERICO;
  return OPERADORES_TEXTO;
}

function aplicarFiltro(item: Producto, filtro: FiltroAvanzado, valorFn: (item: Producto, col: string) => unknown): boolean {
  const raw = valorFn(item, filtro.columna);

  if (COLUMNAS_BOOLEANAS.includes(filtro.columna)) {
    const boolVal = raw === true || raw === 'true';
    return filtro.operador === 'true' ? boolVal : !boolVal;
  }

  if (COLUMNAS_NUMERICAS.includes(filtro.columna)) {
    const num = parseFloat(String(raw ?? ''));
    const target = parseFloat(filtro.valor.replace(',', '.'));
    if (Number.isNaN(num) || Number.isNaN(target)) return false;
    switch (filtro.operador) {
      case 'igual': return num === target;
      case '>': return num > target;
      case '<': return num < target;
      case '>=': return num >= target;
      case '<=': return num <= target;
      case '!=': return num !== target;
      default: return true;
    }
  }

  const str = String(raw ?? '').toLowerCase();
  const q = filtro.valor.toLowerCase();
  switch (filtro.operador) {
    case 'contiene': return str.includes(q);
    case 'igual': return str === q;
    case 'empieza': return str.startsWith(q);
    case 'no_contiene': return !str.includes(q);
    default: return true;
  }
}

/** Obtiene las columnas a partir de los datos devueltos por la API (muestreo limitado) */
function columnasFromProductos(
  productos: Producto[],
  preferred = PREFERRED_COLS_AGORA,
  fallback = ['Id', 'IGP', 'Name', 'CostPrice']
): string[] {
  const keySet = new Set<string>();
  const sample = productos.length > 20 ? productos.slice(0, 20) : productos;
  for (const p of sample) {
    if (p && typeof p === 'object') {
      for (const k of Object.keys(p)) keySet.add(k);
    }
  }
  const keys = Array.from(keySet);
  const ordered: string[] = [];
  for (const preferredCol of preferred) {
    const found = keys.find((k) => k.toLowerCase() === preferredCol.toLowerCase());
    ordered.push(found ?? preferredCol);
  }
  for (const k of keys.sort()) {
    if (!ordered.some((o) => o.toLowerCase() === k.toLowerCase())) ordered.push(k);
  }
  return ordered.length ? ordered : [...fallback];
}

function getAnchoColumna(col: string): number {
  if (col === 'IGP' || col === 'Zona') return 56;
  if (col === 'Name') return 180;
  return DEFAULT_COL_WIDTH;
}

function labelColumna(col: string): string {
  return col.toUpperCase();
}

function valorPorColumna(item: Producto, col: string): unknown {
  if (item[col] !== undefined && item[col] !== null) return item[col];
  const key = Object.keys(item).find((k) => k.toLowerCase() === col.toLowerCase());
  return key != null ? item[key] : undefined;
}

function portalEtiqueta(children: React.ReactNode): React.ReactNode {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return null;
  const { createPortal } = require('react-dom') as typeof import('react-dom');
  return createPortal(children, document.body);
}

function textoNoCabe(nodo: HTMLElement): boolean {
  if (nodo.scrollWidth > nodo.clientWidth + 1) return true;
  const rango = document.createRange();
  rango.selectNodeContents(nodo);
  return rango.getBoundingClientRect().width > nodo.clientWidth + 1;
}

/** Etiqueta con el valor entero cuando la celda lo recorta. */
function EtiquetaCampo({ texto, estiloTexto }: { texto: string; estiloTexto?: TextStyle | TextStyle[] }) {
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  const alEntrar = (nodo: HTMLElement) => {
    if (!texto || texto === '—' || !textoNoCabe(nodo)) {
      setPos(null);
      return;
    }
    const rect = nodo.getBoundingClientRect();
    const ancho = 320;
    const margen = 8;
    const left = Math.max(margen, Math.min(rect.left, window.innerWidth - ancho - margen));
    const debajo = rect.bottom + 6;
    const top = debajo + 48 > window.innerHeight ? Math.max(margen, rect.top - 40) : debajo;
    setPos({ left, top });
  };

  const eventos =
    Platform.OS === 'web'
      ? ({
          onMouseEnter: (e: { currentTarget: HTMLElement }) => alEntrar(e.currentTarget),
          onMouseLeave: () => setPos(null),
        } as object)
      : {};

  return (
    <>
      <Text style={[styles.textoCelda, estiloTexto]} numberOfLines={1} ellipsizeMode="tail" {...eventos}>
        {texto}
      </Text>
      {pos
        ? portalEtiqueta(
            <View
              pointerEvents="none"
              style={[styles.etiquetaCampo, { position: 'fixed' as 'absolute', left: pos.left, top: pos.top }]}
            >
              <Text style={styles.etiquetaCampoTexto}>{texto}</Text>
            </View>,
          )
        : null}
    </>
  );
}

/* ─── Componente de fila memoizado ─── */
type ProductRowProps = {
  producto: Producto;
  rowId: string;
  isSelected: boolean;
  isLastRow: boolean;
  columnas: string[];
  anchoDe: (col: string) => number;
  onToggleSelect: (rowId: string, shiftKey: boolean) => void;
  onToggleIGP: (producto: Producto) => void;
  onEditar: (producto: Producto) => void;
  valorCelda: (item: Producto, col: string) => string;
  puedeEditar: boolean;
  igpMarcado: boolean;
};

const ProductRow = memo(function ProductRow({
  producto, rowId, isSelected, isLastRow, columnas, anchoDe, onToggleSelect, onToggleIGP, onEditar, valorCelda, puedeEditar, igpMarcado,
}: ProductRowProps) {
  const handlePress = useCallback((e: any) => {
    if (!rowId) return;
    const shiftKey = Platform.OS === 'web' && e.nativeEvent?.shiftKey;
    onToggleSelect(rowId, shiftKey);
  }, [rowId, onToggleSelect]);

  const handleIGP = useCallback((ev: any) => {
    ev.stopPropagation();
    onToggleIGP(producto);
  }, [producto, onToggleIGP]);

  const handleEditar = useCallback((ev: any) => {
    ev.stopPropagation();
    onEditar(producto);
  }, [producto, onEditar]);

  return (
    <Pressable
      style={[
        erpTableStyles.row,
        isLastRow && erpTableStyles.rowLast,
        isSelected && erpTableStyles.rowSelected,
      ]}
      onPress={handlePress}
    >
      <View style={erpTableStyles.cellCheckbox}>
        <MaterialIcons
          name={isSelected ? 'check-box' : 'check-box-outline-blank'}
          size={16}
          color={isSelected ? colors.accent : colors.border}
        />
      </View>
      {puedeEditar ? (
        <TouchableOpacity
          style={styles.editCell}
          onPress={handleEditar}
          accessibilityLabel="Editar producto"
          activeOpacity={0.7}
        >
          <MaterialIcons name="edit" size={16} color={colors.textSecondary} />
        </TouchableOpacity>
      ) : (
        <View style={styles.editCell} />
      )}
      {columnas.map((col, colIdx) => {
        const isLastCol = colIdx === columnas.length - 1;
        const colWidth = anchoDe(col);
        const isMoneda = col === 'CostPrice';
        const isIGP = col === 'IGP';
        if (col === 'Zona') {
          const zona = letraZona(producto.Zona);
          return (
            <View
              key={col}
              style={[
                erpTableStyles.cell,
                isLastCol && erpTableStyles.cellLast,
                { width: colWidth, alignItems: 'center', justifyContent: 'center' },
              ]}
            >
              {zona ? <EtiquetaZona zona={zona} size={26} /> : <Text style={erpTableStyles.cellText}>—</Text>}
            </View>
          );
        }
        if (isIGP) {
          return (
            <TouchableOpacity
              key={col}
              style={[
                erpTableStyles.cell,
                isLastCol && erpTableStyles.cellLast,
                { width: colWidth, alignItems: 'center' },
              ]}
              onPress={handleIGP}
              disabled={!puedeEditar}
              activeOpacity={0.7}
            >
              <MaterialIcons
                name={igpMarcado ? 'check-box' : 'check-box-outline-blank'}
                size={18}
                color={igpMarcado ? colors.accent : colors.textMuted}
              />
            </TouchableOpacity>
          );
        }
        return (
          <View
            key={col}
            style={[
              erpTableStyles.cell,
              isLastCol && erpTableStyles.cellLast,
              styles.celdaRecortada,
              { width: colWidth },
              isMoneda && { alignItems: 'flex-end' },
            ]}
          >
            <EtiquetaCampo
              texto={valorCelda(producto, col)}
              estiloTexto={isMoneda ? [erpTableStyles.cellText, erpTableStyles.cellTextRight] : erpTableStyles.cellText}
            />
          </View>
        );
      })}
    </Pressable>
  );
});

export default function ProductosScreen() {
  const router = useRouter();
  const {
    productos: productosAgora,
    loading: loadingAgora,
    syncing: syncingAgora,
    error: errorAgora,
    lastFetch,
    recargar: refetchProductosAgora,
    sincronizar: syncProductosAgoraGlobal,
    updateProductoLocal,
  } = useProductosCache();
  const { hasPermiso } = useAuth();
  const puedeSincronizar = hasPermiso('productos.sincronizar');
  const puedeEditar = hasPermiso('productos.editar');
  const [anchosColumna, setAnchosColumna] = useState<Record<string, number>>({});
  const [columnaEnCurso, setColumnaEnCurso] = useState<string | null>(null);
  const resizeRef = useRef<{ col: string; startX: number; startWidth: number } | null>(null);
  const [filtroAgoraInput, setFiltroAgoraInput] = useState('');
  const [filtroAgora, setFiltroAgora] = useState('');
  const [pageIndexAgora, setPageIndexAgora] = useState(0);

  const aplicarBusqueda = useCallback(() => {
    setFiltroAgora(filtroAgoraInput);
  }, [filtroAgoraInput]);

  const limpiarBusqueda = useCallback(() => {
    setFiltroAgoraInput('');
    setFiltroAgora('');
  }, []);

  const [mostrarTodos, setMostrarTodos] = useState(false);
  const [modalFamiliasVisible, setModalFamiliasVisible] = useState(false);
  const [filtroBusquedaFamilias, setFiltroBusquedaFamilias] = useState('');
  const [filtrosAvanzados, setFiltrosAvanzados] = useState<FiltroAvanzado[]>([]);
  const [filtrosPanelOpen, setFiltrosPanelOpen] = useState(false);
  const [modalEditarVisible, setModalEditarVisible] = useState(false);
  const [productoEditando, setProductoEditando] = useState<Producto | null>(null);
  const [formName, setFormName] = useState('');
  const [formCostPrice, setFormCostPrice] = useState('');
  const [formBaseSaleFormatId, setFormBaseSaleFormatId] = useState('');
  const [formFamilyId, setFormFamilyId] = useState('');
  const [formVatId, setFormVatId] = useState('');
  const [formIGP, setFormIGP] = useState(false);
  const [formZona, setFormZona] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [errorEditar, setErrorEditar] = useState<string | null>(null);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const lastClickedRef = useRef<string | null>(null);
  const [batchUpdating, setBatchUpdating] = useState(false);

  const getProductId = useCallback((p: Producto): string => {
    const id = p.Id ?? p.id ?? p.Code ?? p.code;
    return id != null ? String(id) : '';
  }, []);

  // El catálogo no se copia al marcar IGP: solo se apunta el valor de esa fila.
  const igpLocalRef = useRef<Record<string, boolean>>({});
  const [igpLocal, setIgpLocal] = useState<Record<string, boolean>>({});

  const ponerIgpLocal = useCallback((cambios: Record<string, boolean | undefined>) => {
    setIgpLocal((prev) => {
      const next = { ...prev };
      for (const [id, valor] of Object.entries(cambios)) {
        if (valor === undefined) delete next[id];
        else next[id] = valor;
      }
      igpLocalRef.current = next;
      return next;
    });
  }, []);

  const marcaCatalogoRef = useRef({ lastFetch, productos: productosAgora });
  useEffect(() => {
    const prev = marcaCatalogoRef.current;
    const listaNueva = prev.productos !== productosAgora;
    const marcaNueva = prev.lastFetch !== lastFetch;
    marcaCatalogoRef.current = { lastFetch, productos: productosAgora };
    if (!listaNueva || !marcaNueva) return;
    if (Object.keys(igpLocalRef.current).length === 0) return;
    igpLocalRef.current = {};
    setIgpLocal({});
  }, [lastFetch, productosAgora]);

  const igpMarcadoDe = useCallback((p: Producto): boolean => {
    const id = getProductId(p);
    if (id && Object.prototype.hasOwnProperty.call(igpLocal, id)) return igpLocal[id];
    return p.IGP === true || p.IGP === 'true';
  }, [getProductId, igpLocal]);

  const toggleAgoraProductIGP = useCallback(
    async (producto: Producto) => {
      const idStr = getProductId(producto);
      if (!idStr) return;
      const estaba = Object.prototype.hasOwnProperty.call(igpLocalRef.current, idStr);
      const anterior = estaba ? igpLocalRef.current[idStr] : undefined;
      const actual = estaba ? anterior! : producto.IGP === true || producto.IGP === 'true';
      const nuevoVal = !actual;
      ponerIgpLocal({ [idStr]: nuevoVal });
      try {
        const res = await apiFetch(`/api/agora/products/${encodeURIComponent(idStr)}`, {
          method: 'PATCH',
          body: JSON.stringify({ IGP: nuevoVal }),
        });
        if (!res.ok) throw new Error('no');
      } catch {
        if (igpLocalRef.current[idStr] === nuevoVal) ponerIgpLocal({ [idStr]: anterior });
      }
    },
    [getProductId, ponerIgpLocal]
  );

  const { show: showToast, ToastView } = useLocalToast();

  const batchToggleIGP = useCallback(
    async (nuevoVal: boolean) => {
      if (selectedIds.size === 0) return;
      setBatchUpdating(true);
      const ids = [...selectedIds];
      const anteriores: Record<string, boolean | undefined> = {};
      const cambios: Record<string, boolean | undefined> = {};
      for (const id of ids) {
        anteriores[id] = Object.prototype.hasOwnProperty.call(igpLocalRef.current, id)
          ? igpLocalRef.current[id]
          : undefined;
        cambios[id] = nuevoVal;
      }
      ponerIgpLocal(cambios);
      const revertir = (fallidos: string[]) => {
        const vuelta: Record<string, boolean | undefined> = {};
        for (const id of fallidos) {
          if (igpLocalRef.current[id] === nuevoVal) vuelta[id] = anteriores[id];
        }
        if (Object.keys(vuelta).length > 0) ponerIgpLocal(vuelta);
      };
      try {
        const res = await apiFetch('/api/agora/products/igp/batch', {
          method: 'PATCH',
          body: JSON.stringify({
            updates: ids.map((id) => ({ id, IGP: nuevoVal })),
          }),
        });
        const data = await res.json();
        if (data.ok) {
          if (data.totalFallidos > 0) {
            revertir(Array.isArray(data.idsFallidos) ? data.idsFallidos.map(String) : ids);
            showToast(
              'Actualización parcial',
              `${data.totalActualizados} actualizados. ${data.totalFallidos} fallaron.`,
              'warning'
            );
          } else {
            showToast('IGP actualizado', `${data.totalActualizados} registro(s) actualizado(s)`, 'success');
          }
        } else {
          revertir(ids);
          showToast('Error', data.error || 'Error al actualizar IGP', 'error');
        }
      } catch (e) {
        revertir(ids);
        showToast('Error', e instanceof Error ? e.message : 'Error de conexión', 'error');
      }
      setSelectedIds(new Set());
      setBatchUpdating(false);
    },
    [selectedIds, ponerIgpLocal, showToast]
  );

  const abrirModalEditar = useCallback((producto: Producto) => {
    setProductoEditando(producto);
    setFormName(String(producto.Name ?? ''));
    setFormCostPrice(String(producto.CostPrice ?? ''));
    setFormBaseSaleFormatId(String(producto.BaseSaleFormatId ?? ''));
    setFormFamilyId(String(producto.FamilyId ?? ''));
    setFormVatId(String(producto.VatId ?? ''));
    const idEdit = getProductId(producto);
    const igpEdit = idEdit && Object.prototype.hasOwnProperty.call(igpLocalRef.current, idEdit)
      ? igpLocalRef.current[idEdit]
      : producto.IGP === true || producto.IGP === 'true';
    setFormIGP(igpEdit);
    setFormZona(letraZona(producto.Zona));
    setErrorEditar(null);
    setModalEditarVisible(true);
  }, [getProductId]);

  const cerrarModalEditar = useCallback(() => {
    if (!guardando) {
      setModalEditarVisible(false);
      setProductoEditando(null);
      setErrorEditar(null);
    }
  }, [guardando]);

  const guardarEdicion = useCallback(async () => {
    if (!productoEditando) return;
    const id = productoEditando.Id ?? productoEditando.id;
    if (id == null) return;
    setGuardando(true);
    setErrorEditar(null);
    try {
      const costPriceNum = parseFloat(String(formCostPrice).replace(',', '.'));
      const body: Record<string, unknown> = {
        Name: formName.trim(),
        CostPrice: Number.isNaN(costPriceNum) ? 0 : costPriceNum,
        BaseSaleFormatId: formBaseSaleFormatId.trim() || null,
        FamilyId: formFamilyId.trim() || null,
        VatId: formVatId.trim() || null,
        IGP: formIGP,
        Zona: formZona,
      };
      const res = await apiFetch(`/api/agora/products/${encodeURIComponent(String(id))}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        await refetchProductosAgora();
        cerrarModalEditar();
      } else {
        setErrorEditar(data.error || 'Error al guardar');
      }
    } catch (e) {
      setErrorEditar(e instanceof Error ? e.message : 'Error de conexión');
    } finally {
      setGuardando(false);
    }
  }, [productoEditando, formName, formCostPrice, formBaseSaleFormatId, formFamilyId, formVatId, formIGP, formZona, cerrarModalEditar, refetchProductosAgora]);

  /** Columnas para Productos Ágora */
  const columnasAgora = useMemo(
    () =>
      productosAgora.length > 0
        ? columnasFromProductos(productosAgora, PREFERRED_COLS_AGORA, ['Id', 'IGP', 'Name', 'CostPrice'])
        : ['Id', 'IGP', 'Name', 'CostPrice'],
    [productosAgora]
  );

  const familias = useMemo(() => {
    const map = new Map<string, { FamilyId: string; FamilyName: string; count: number }>();
    for (const p of productosAgora) {
      const id = String(p.FamilyId ?? '').trim();
      const name = String(p.FamilyName ?? '').trim();
      if (!id && !name) continue;
      const key = id || name;
      const existing = map.get(key);
      if (existing) {
        existing.count++;
      } else {
        map.set(key, { FamilyId: id, FamilyName: name || id, count: 1 });
      }
    }
    return [...map.values()].sort((a, b) => a.FamilyName.localeCompare(b.FamilyName, 'es'));
  }, [productosAgora]);

  const familiasFiltradas = useMemo(() => {
    const q = filtroBusquedaFamilias.trim().toLowerCase();
    if (!q) return familias;
    return familias.filter((f) => f.FamilyName.toLowerCase().includes(q) || f.FamilyId.toLowerCase().includes(q));
  }, [familias, filtroBusquedaFamilias]);

  const anchoColumna = useCallback(
    (col: string) => anchosColumna[col] ?? getAnchoColumna(col),
    [anchosColumna],
  );

  useEffect(() => {
    if (Platform.OS !== 'web' || !columnaEnCurso) return;
    const alMover = (e: MouseEvent) => {
      const r = resizeRef.current;
      if (!r) return;
      const next = Math.max(MIN_COL_WIDTH, r.startWidth + (e.clientX - r.startX));
      setAnchosColumna((prev) => ({ ...prev, [r.col]: next }));
    };
    const alSoltar = () => {
      resizeRef.current = null;
      setColumnaEnCurso(null);
    };
    document.addEventListener('mousemove', alMover);
    document.addEventListener('mouseup', alSoltar);
    return () => {
      document.removeEventListener('mousemove', alMover);
      document.removeEventListener('mouseup', alSoltar);
    };
  }, [columnaEnCurso]);

  const empezarResize = (col: string, clientX: number) => {
    resizeRef.current = { col, startX: clientX, startWidth: anchoColumna(col) };
    setColumnaEnCurso(col);
  };

  const valorCeldaAgora = useCallback((item: Producto, col: string) => {
    const raw = item[col] ?? valorPorColumna(item, col);
    if (raw === undefined || raw === null) return '—';
    if (col === 'CostPrices' && Array.isArray(raw)) {
      if (!raw.length) return '—';
      return raw.map((cp: any) => {
        const wh = cp.WarehouseId ?? cp.warehouseId ?? '?';
        const price = Number(cp.CostPrice ?? cp.costPrice ?? 0);
        return `Alm.${wh}: ${price.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}€`;
      }).join(', ');
    }
    if (Array.isArray(raw)) return raw.length ? String(raw.join(', ')) : '—';
    if (typeof raw === 'object') return JSON.stringify(raw);
    if (col === 'ultimo_iva_compra' || col === 'VatPercent') {
      const n = parseFloat(String(raw));
      if (!Number.isNaN(n)) return n + ' %';
    }
    if (col === 'Price' || col === 'CostPrice') {
      const n = parseFloat(String(raw));
      if (!Number.isNaN(n)) return n.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
    }
    const str = String(raw);
    if (col === 'Id' || col === 'id') return formatId6(str);
    if (col === 'Zona') return letraZona(raw) || '—';
    return str;
  }, []);

  const productosAgoraFiltrados = useMemo(() => {
    const igpDe = (p: Producto) => igpMarcadoDe(p);
    const valorFiltro = (item: Producto, col: string) => (col === 'IGP' ? igpDe(item) : valorPorColumna(item, col));
    let resultado = productosAgora;
    if (!mostrarTodos) {
      resultado = resultado.filter(igpDe);
    }
    const q = filtroAgora.trim().toLowerCase();
    if (q) {
      resultado = resultado.filter((p) =>
        columnasAgora.some((col) => {
          const val = valorCeldaAgora(p, col);
          return val !== '—' && val.toLowerCase().includes(q);
        })
      );
    }
    const activos = filtrosAvanzados.filter((f) => f.columna && (COLUMNAS_BOOLEANAS.includes(f.columna) || f.valor.trim()));
    if (activos.length > 0) {
      resultado = resultado.filter((p) =>
        activos.every((f) => aplicarFiltro(p, f, valorFiltro))
      );
    }
    return resultado;
  }, [productosAgora, mostrarTodos, filtroAgora, columnasAgora, valorCeldaAgora, filtrosAvanzados, igpMarcadoDe]);

  const totalFiltradosAgora = productosAgoraFiltrados.length;
  const totalPagesAgora = Math.max(1, Math.ceil(totalFiltradosAgora / PAGE_SIZE));
  const pageIndexClampedAgora = Math.min(Math.max(0, pageIndexAgora), totalPagesAgora - 1);

  const productosAgoraPagina = useMemo(() => {
    const start = pageIndexClampedAgora * PAGE_SIZE;
    return productosAgoraFiltrados.slice(start, start + PAGE_SIZE);
  }, [productosAgoraFiltrados, pageIndexClampedAgora]);

  useEffect(() => {
    setPageIndexAgora((prev) => (prev >= totalPagesAgora ? Math.max(0, totalPagesAgora - 1) : prev));
  }, [totalPagesAgora]);

  useEffect(() => {
    setPageIndexAgora(0);
  }, [filtroAgora, filtrosAvanzados]);

  const addFiltro = () => {
    const defaultCol = columnasAgora[0] || 'Id';
    const ops = operadoresPorColumna(defaultCol);
    setFiltrosAvanzados((prev) => [
      ...prev,
      { id: crypto.randomUUID(), columna: defaultCol, operador: ops[0].key, valor: '' },
    ]);
    setFiltrosPanelOpen(true);
  };

  const removeFiltro = (id: string) => {
    setFiltrosAvanzados((prev) => prev.filter((f) => f.id !== id));
  };

  const updateFiltro = (id: string, patch: Partial<FiltroAvanzado>) => {
    setFiltrosAvanzados((prev) =>
      prev.map((f) => {
        if (f.id !== id) return f;
        const updated = { ...f, ...patch };
        if (patch.columna && patch.columna !== f.columna) {
          const ops = operadoresPorColumna(patch.columna);
          updated.operador = ops[0].key;
          if (COLUMNAS_BOOLEANAS.includes(patch.columna)) updated.valor = '';
        }
        return updated;
      })
    );
  };

  const limpiarFiltros = () => {
    setFiltrosAvanzados([]);
    setFiltrosPanelOpen(false);
  };

  const filtrosActivos = filtrosAvanzados.filter((f) => f.columna && (COLUMNAS_BOOLEANAS.includes(f.columna) || f.valor.trim()));

  const goPrevPageAgora = () => setPageIndexAgora((p) => Math.max(0, p - 1));
  const goNextPageAgora = () => setPageIndexAgora((p) => Math.min(totalPagesAgora - 1, p + 1));

  const lastFetchLabel = useMemo(() => {
    if (!lastFetch) return null;
    const d = new Date(lastFetch);
    return `${d.toLocaleDateString('es-ES')} ${d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}`;
  }, [lastFetch]);

  // Memoizar estado del checkbox de cabecera
  const headerCheckState = useMemo(() => {
    if (productosAgoraPagina.length === 0) return 'none';
    const pageIds = productosAgoraPagina.map((p) => getProductId(p)).filter(Boolean);
    const allSelected = pageIds.every((id) => selectedIds.has(id));
    if (allSelected) return 'all';
    const someSelected = pageIds.some((id) => selectedIds.has(id));
    return someSelected ? 'some' : 'none';
  }, [productosAgoraPagina, selectedIds, getProductId]);

  const handleHeaderCheck = useCallback(() => {
    const pageIds = productosAgoraPagina.map((p) => getProductId(p)).filter(Boolean);
    const allSelected = headerCheckState === 'all';
    setSelectedIds((prev) => {
      const next = new Set(prev);
      pageIds.forEach((id) => allSelected ? next.delete(id) : next.add(id));
      return next;
    });
  }, [productosAgoraPagina, headerCheckState, getProductId]);

  // Memoizar IDs de filtrados para Shift+click
  const filteredIdsRef = useRef<string[]>([]);
  filteredIdsRef.current = useMemo(
    () => productosAgoraFiltrados.map((p) => getProductId(p)),
    [productosAgoraFiltrados, getProductId]
  );

  const handleToggleSelect = useCallback((rowId: string, shiftKey: boolean) => {
    if (shiftKey && lastClickedRef.current) {
      const allIds = filteredIdsRef.current;
      const fromIdx = allIds.indexOf(lastClickedRef.current);
      const toIdx = allIds.indexOf(rowId);
      if (fromIdx >= 0 && toIdx >= 0) {
        const start = Math.min(fromIdx, toIdx);
        const end = Math.max(fromIdx, toIdx);
        const rangeIds = allIds.slice(start, end + 1).filter(Boolean);
        setSelectedIds((prev) => {
          const next = new Set(prev);
          rangeIds.forEach((id) => next.add(id));
          return next;
        });
      }
    } else {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.has(rowId) ? next.delete(rowId) : next.add(rowId);
        return next;
      });
    }
    lastClickedRef.current = rowId;
  }, []);


  const anchoTabla = 32 + 36 + columnasAgora.reduce((w, c) => w + anchoColumna(c), 0);

  const opcionesZonaLote = useMemo(
    () => [{ id: '', titulo: 'Quitar zona' }, ...OPCIONES_ZONA.filter((o) => o.id)],
    [],
  );

  const batchAsignarZona = useCallback(
    async (zonaId: string) => {
      if (selectedIds.size === 0 || batchUpdating) return;
      const letra = letraZona(zonaId);
      setBatchUpdating(true);
      const ids = [...selectedIds];
      ids.forEach((id) => updateProductoLocal(id, { Zona: letra || null }));
      try {
        const res = await apiFetch('/api/agora/products/zona/batch', {
          method: 'PATCH',
          body: JSON.stringify({ ids, Zona: letra }),
        });
        const data = await res.json();
        if (res.ok && data.ok && !data.totalFallidos) {
          showToast(
            letra ? 'Zona asignada' : 'Zona quitada',
            `${data.totalActualizados} producto(s)`,
            'success',
          );
          setSelectedIds(new Set());
        } else if (res.ok && data.ok) {
          showToast(
            'Actualización parcial',
            `${data.totalActualizados} actualizados. ${data.totalFallidos} fallaron.`,
            'warning',
          );
          await refetchProductosAgora();
        } else {
          showToast('Error', data.error || 'Error al asignar la zona', 'error');
          await refetchProductosAgora();
        }
      } catch (e) {
        showToast('Error', e instanceof Error ? e.message : 'Error de conexión', 'error');
        await refetchProductosAgora();
      }
      setBatchUpdating(false);
    },
    [selectedIds, batchUpdating, updateProductoLocal, showToast, refetchProductosAgora],
  );

  return (
    <View style={erpTableStyles.screen}>
      <View style={erpTableStyles.headerRow}>
        <Pressable onPress={() => router.back()} style={erpTableStyles.backBtn} accessibilityLabel="Volver">
          <MaterialIcons name="arrow-back" size={iconSize.tab} color={colors.textPrimary} />
        </Pressable>
        <Text style={erpTableStyles.title}>Productos Ágora</Text>
      </View>

      <View style={styles.agoraContent}>
        <View style={erpTableStyles.toolbarRow}>
          <TouchableOpacity
            style={erpTableStyles.toolbarBtnLabeled}
            onPress={refetchProductosAgora}
            disabled={loadingAgora}
            accessibilityLabel="Recargar"
          >
            {loadingAgora ? (
              <ActivityIndicator size="small" color={colors.textSecondary} />
            ) : (
              <MaterialIcons name="refresh" size={iconSize.chip} color={colors.textSecondary} />
            )}
            <Text style={erpTableStyles.toolbarBtnLabeledText}>Recargar</Text>
          </TouchableOpacity>
          {puedeSincronizar && (
            <TouchableOpacity
              style={erpTableStyles.toolbarBtnLabeled}
              onPress={syncProductosAgoraGlobal}
              disabled={syncingAgora}
              accessibilityLabel="Sincronizar desde Ágora"
            >
              {syncingAgora ? (
                <ActivityIndicator size="small" color={colors.textSecondary} />
              ) : (
                <MaterialIcons name="sync" size={iconSize.chip} color={colors.textSecondary} />
              )}
              <Text style={erpTableStyles.toolbarBtnLabeledText}>Sincronizar</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity
            style={erpTableStyles.toolbarBtnLabeled}
            onPress={() => { setFiltroBusquedaFamilias(''); setModalFamiliasVisible(true); }}
            accessibilityLabel="Familias"
          >
            <MaterialIcons name="category" size={iconSize.chip} color={colors.textSecondary} />
            <Text style={erpTableStyles.toolbarBtnLabeledText}>Familias</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[
              erpTableStyles.toolbarBtnLabeled,
              filtrosActivos.length > 0 && erpTableStyles.toolbarBtnLabeledActive,
            ]}
            onPress={() => setFiltrosPanelOpen((o) => !o)}
            accessibilityLabel="Filtros"
          >
            <MaterialIcons
              name="filter-list"
              size={iconSize.chip}
              color={filtrosActivos.length > 0 ? colors.surface : colors.textSecondary}
            />
            <Text
              style={[
                erpTableStyles.toolbarBtnLabeledText,
                filtrosActivos.length > 0 && erpTableStyles.toolbarBtnLabeledTextActive,
              ]}
            >
              Filtros{filtrosActivos.length > 0 ? ` (${filtrosActivos.length})` : ''}
            </Text>
          </TouchableOpacity>
          <View style={styles.switchRow}>
            <Switch
              value={mostrarTodos}
              onValueChange={setMostrarTodos}
              trackColor={{ false: colors.border, true: statusColors.success.bg }}
              thumbColor={mostrarTodos ? colors.success : colors.surface}
            />
            <Text style={styles.switchLabel}>Mostrar todos</Text>
          </View>
          {selectedIds.size > 0 && (
            <>
              <View style={styles.selectionInfo}>
                <Text style={styles.selectionInfoText}>
                  {selectedIds.size} seleccionado{selectedIds.size !== 1 ? 's' : ''}
                </Text>
              </View>
              {puedeEditar ? (
                <>
                  <TouchableOpacity
                    style={[erpTableStyles.toolbarBtnLabeled, styles.batchBtnSuccess]}
                    onPress={() => batchToggleIGP(true)}
                    disabled={batchUpdating}
                  >
                    {batchUpdating ? (
                      <ActivityIndicator size="small" color={colors.surface} />
                    ) : (
                      <MaterialIcons name="check-box" size={18} color={colors.surface} />
                    )}
                    <Text style={[erpTableStyles.toolbarBtnLabeledText, styles.batchBtnText]}>Marcar IGP</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[erpTableStyles.toolbarBtnLabeled, styles.batchBtnDanger]}
                    onPress={() => batchToggleIGP(false)}
                    disabled={batchUpdating}
                  >
                    {batchUpdating ? (
                      <ActivityIndicator size="small" color={colors.surface} />
                    ) : (
                      <MaterialIcons name="check-box-outline-blank" size={18} color={colors.surface} />
                    )}
                    <Text style={[erpTableStyles.toolbarBtnLabeledText, styles.batchBtnText]}>Desmarcar IGP</Text>
                  </TouchableOpacity>
                  <SelectorDesplegable
                    compact
                    sinIconoTrigger
                    placeholder="Asignar zona"
                    tituloLista="Asignar zona"
                    opciones={opcionesZonaLote}
                    onSeleccionar={batchAsignarZona}
                    disabled={batchUpdating}
                    style={styles.zonaLote}
                  />
                </>
              ) : null}
              <TouchableOpacity
                style={erpTableStyles.toolbarBtnLabeled}
                onPress={() => setSelectedIds(new Set())}
              >
                <MaterialIcons name="deselect" size={18} color={colors.textSecondary} />
                <Text style={erpTableStyles.toolbarBtnLabeledText}>Deseleccionar</Text>
              </TouchableOpacity>
            </>
          )}
          <View style={styles.searchWrapFlex}>
            <MaterialIcons name="search" size={iconSize.chip} color={colors.textMuted} />
            <TextInput
              style={styles.searchInputFlex}
              value={filtroAgoraInput}
              onChangeText={setFiltroAgoraInput}
              placeholder="Buscar en la tabla…"
              placeholderTextColor={colors.textMuted}
              onSubmitEditing={aplicarBusqueda}
              returnKeyType="search"
              {...(Platform.OS === 'web' ? {
                onKeyDown: (e: any) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    aplicarBusqueda();
                  }
                },
              } : {})}
            />
            <TouchableOpacity style={erpTableStyles.searchBuscarBtn} onPress={aplicarBusqueda}>
              <MaterialIcons name="search" size={iconSize.chip} color={colors.surface} />
              <Text style={erpTableStyles.searchBuscarBtnText}>Buscar</Text>
            </TouchableOpacity>
            {(filtroAgoraInput || filtroAgora) ? (
              <TouchableOpacity style={styles.limpiarBusquedaBtn} onPress={limpiarBusqueda}>
                <MaterialIcons name="close" size={16} color={colors.textMuted} />
              </TouchableOpacity>
            ) : null}
          </View>
          {lastFetchLabel ? (
            <Text style={styles.lastFetchText}>Última carga: {lastFetchLabel}</Text>
          ) : null}
        </View>
          {filtrosPanelOpen && (
            <View style={styles.filterPanel}>
              {filtrosAvanzados.map((f) => {
                const ops = operadoresPorColumna(f.columna);
                const isBool = COLUMNAS_BOOLEANAS.includes(f.columna);
                return (
                  <View key={f.id} style={styles.filterRow}>
                    <SelectorDesplegable
                      style={styles.filterSelect}
                      placeholder="Columna"
                      tituloLista="Seleccionar columna"
                      valorId={f.columna}
                      opciones={columnasAgora.map((col) => ({ id: col, titulo: col }))}
                      onSeleccionar={(col) => updateFiltro(f.id, { columna: col })}
                    />
                    <SelectorDesplegable
                      style={styles.filterSelect}
                      placeholder="Operador"
                      tituloLista="Seleccionar operador"
                      valorId={f.operador}
                      opciones={ops.map((op) => ({ id: op.key, titulo: op.label }))}
                      onSeleccionar={(opKey) => updateFiltro(f.id, { operador: opKey as FiltroOperador })}
                    />
                    {!isBool && (
                      <TextInput
                        style={styles.filterValueInput}
                        value={f.valor}
                        onChangeText={(v) => updateFiltro(f.id, { valor: v })}
                        placeholder="Valor…"
                        placeholderTextColor={colors.textMuted}
                        keyboardType={COLUMNAS_NUMERICAS.includes(f.columna) ? 'numeric' : 'default'}
                      />
                    )}
                    <TouchableOpacity onPress={() => removeFiltro(f.id)} style={styles.filterRemoveBtn}>
                      <MaterialIcons name="close" size={16} color={colors.danger} />
                    </TouchableOpacity>
                  </View>
                );
              })}
              <View style={styles.filterActions}>
                <TouchableOpacity style={styles.filterAddBtn} onPress={addFiltro}>
                  <MaterialIcons name="add" size={16} color={colors.accent} />
                  <Text style={styles.filterAddBtnText}>Añadir filtro</Text>
                </TouchableOpacity>
                {filtrosAvanzados.length > 0 && (
                  <TouchableOpacity style={styles.filterClearBtn} onPress={limpiarFiltros}>
                    <MaterialIcons name="delete-sweep" size={16} color={colors.textMuted} />
                    <Text style={styles.filterClearBtnText}>Limpiar filtros</Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
          )}

          {!lastFetch && !loadingAgora && !errorAgora ? (
            <EstadoVacio
              icon="cloud-download"
              mensaje="Pulsa Recargar para cargar los productos desde la base de datos, o Sincronizar para descargar desde Ágora."
            />
          ) : loadingAgora && productosAgora.length === 0 ? (
            <View style={erpTableStyles.center}>
              <ActivityIndicator size="large" color={colors.accent} />
              <Text style={erpTableStyles.loadingText}>Cargando productos Ágora…</Text>
            </View>
          ) : errorAgora && productosAgora.length === 0 ? (
            <View style={erpTableStyles.center}>
              <MaterialIcons name="error-outline" size={48} color={colors.danger} />
              <Text style={erpTableStyles.errorText}>{errorAgora}</Text>
              <TouchableOpacity style={erpTableStyles.btnPrimary} onPress={refetchProductosAgora}>
                <MaterialIcons name="refresh" size={iconSize.chip} color={colors.surface} />
                <Text style={erpTableStyles.btnPrimaryText}>Reintentar</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <>
              <Text style={erpTableStyles.subtitle}>
                {productosAgoraFiltrados.length} registro{productosAgoraFiltrados.length !== 1 ? 's' : ''}
                {totalPagesAgora > 1 && ` · Página ${pageIndexClampedAgora + 1} de ${totalPagesAgora}`}
              </Text>
              <ScrollView horizontal style={styles.scroll} contentContainerStyle={erpTableStyles.scrollTableContent}>
                <View style={[erpTableStyles.table, styles.tableFlex, { minWidth: anchoTabla }]}>
                  <View style={erpTableStyles.rowHeader}>
                    <TouchableOpacity style={erpTableStyles.cellCheckbox} onPress={handleHeaderCheck}>
                      <MaterialIcons
                        name={headerCheckState === 'all' ? 'check-box' : headerCheckState === 'some' ? 'indeterminate-check-box' : 'check-box-outline-blank'}
                        size={16}
                        color={colors.textSecondary}
                      />
                    </TouchableOpacity>
                    <View style={styles.editCell} />
                    {columnasAgora.map((col, colIdx) => {
                      const isLastCol = colIdx === columnasAgora.length - 1;
                      return (
                        <View
                          key={col}
                          style={[
                            erpTableStyles.cellHeader,
                            isLastCol && erpTableStyles.cellHeaderLast,
                            styles.celdaRecortada,
                            { width: anchoColumna(col) },
                          ]}
                        >
                          <EtiquetaCampo texto={labelColumna(col)} estiloTexto={erpTableStyles.cellHeaderText} />
                          {Platform.OS === 'web' ? (
                            <View
                              style={erpTableStyles.resizeHandle}
                              {...({
                                onMouseDown: (e: { preventDefault?: () => void; nativeEvent?: { clientX: number }; clientX?: number }) => {
                                  e.preventDefault?.();
                                  const x = e.nativeEvent?.clientX ?? e.clientX ?? 0;
                                  empezarResize(col, x);
                                },
                              } as object)}
                            />
                          ) : null}
                        </View>
                      );
                    })}
                  </View>
                  <ScrollView style={styles.agoraBodyScroll} nestedScrollEnabled>
                  {productosAgoraPagina.map((p, idx) => {
                    const rowId = getProductId(p);
                    return (
                      <ProductRow
                        key={rowId || `page-${pageIndexClampedAgora}-${idx}`}
                        producto={p}
                        rowId={rowId}
                        isSelected={rowId ? selectedIds.has(rowId) : false}
                        isLastRow={idx === productosAgoraPagina.length - 1}
                        columnas={columnasAgora}
                        anchoDe={anchoColumna}
                        onToggleSelect={handleToggleSelect}
                        onToggleIGP={toggleAgoraProductIGP}
                        igpMarcado={igpMarcadoDe(p)}
                        onEditar={abrirModalEditar}
                        valorCelda={valorCeldaAgora}
                        puedeEditar={puedeEditar}
                      />
                    );
                  })}
                  </ScrollView>
                </View>
              </ScrollView>
              {totalPagesAgora > 1 && (
                <View style={styles.paginacionAgora}>
                  <TouchableOpacity
                    style={[styles.pagBtn, pageIndexClampedAgora === 0 && styles.pagBtnDisabled]}
                    onPress={goPrevPageAgora}
                    disabled={pageIndexClampedAgora === 0}
                  >
                    <MaterialIcons name="chevron-left" size={20} color={pageIndexClampedAgora === 0 ? colors.textMuted : colors.accent} />
                    <Text style={[styles.pagBtnText, pageIndexClampedAgora === 0 && styles.pagBtnTextDisabled]}>Anterior</Text>
                  </TouchableOpacity>
                  <Text style={styles.pagInfo}>
                    {pageIndexClampedAgora * PAGE_SIZE + 1}-{Math.min((pageIndexClampedAgora + 1) * PAGE_SIZE, totalFiltradosAgora)} de {totalFiltradosAgora}
                  </Text>
                  <TouchableOpacity
                    style={[styles.pagBtn, pageIndexClampedAgora >= totalPagesAgora - 1 && styles.pagBtnDisabled]}
                    onPress={goNextPageAgora}
                    disabled={pageIndexClampedAgora >= totalPagesAgora - 1}
                  >
                    <Text style={[styles.pagBtnText, pageIndexClampedAgora >= totalPagesAgora - 1 && styles.pagBtnTextDisabled]}>Siguiente</Text>
                    <MaterialIcons name="chevron-right" size={20} color={pageIndexClampedAgora >= totalPagesAgora - 1 ? colors.textMuted : colors.accent} />
                  </TouchableOpacity>
                </View>
              )}
              {productosAgoraFiltrados.length === 0 && (
                <Text style={erpTableStyles.emptyText}>
                  {filtroAgora.trim()
                    ? 'Ningún resultado con el filtro'
                    : 'No hay productos. Pulsa Sincronizar para cargar desde Ágora a DynamoDB.'}
                </Text>
              )}
            </>
          )}
        </View>

      {modalFamiliasVisible && (
        <Modal visible transparent animationType="fade">
          <Pressable style={styles.modalOverlay} onPress={() => setModalFamiliasVisible(false)}>
            <Pressable style={styles.familiasModalCard} onPress={(e) => e.stopPropagation()}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>Familias</Text>
                <TouchableOpacity onPress={() => setModalFamiliasVisible(false)} style={styles.modalClose}>
                  <MaterialIcons name="close" size={22} color={colors.textSecondary} />
                </TouchableOpacity>
              </View>
              <View style={styles.familiasSearchWrap}>
                <MaterialIcons name="search" size={18} color={colors.textMuted} />
                <TextInput
                  style={styles.familiasSearchInput}
                  value={filtroBusquedaFamilias}
                  onChangeText={setFiltroBusquedaFamilias}
                  placeholder="Buscar familia…"
                  placeholderTextColor={colors.textMuted}
                />
                {filtroBusquedaFamilias.length > 0 && (
                  <TouchableOpacity onPress={() => setFiltroBusquedaFamilias('')} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                    <MaterialIcons name="close" size={16} color={colors.textMuted} />
                  </TouchableOpacity>
                )}
              </View>
              <Text style={styles.familiasCount}>{familiasFiltradas.length} familia{familiasFiltradas.length !== 1 ? 's' : ''}</Text>
              <View style={styles.familiasTableHeader}>
                <View style={{ width: 60 }}><Text style={styles.familiasHeaderCell}>ID</Text></View>
                <View style={{ flex: 1 }}><Text style={styles.familiasHeaderCell}>Nombre</Text></View>
                <View style={{ width: 70 }}><Text style={[styles.familiasHeaderCell, { textAlign: 'right' }]}>Productos</Text></View>
              </View>
              <ScrollView style={styles.familiasBody}>
                {familiasFiltradas.length === 0 ? (
                  <Text style={styles.emptyText}>Sin resultados</Text>
                ) : (
                  familiasFiltradas.map((f) => (
                    <View key={f.FamilyId || f.FamilyName} style={styles.familiasRow}>
                      <View style={{ width: 60 }}><Text style={styles.familiasCellId}>{f.FamilyId || '—'}</Text></View>
                      <View style={{ flex: 1 }}><Text style={styles.familiasCell} numberOfLines={1}>{f.FamilyName}</Text></View>
                      <View style={{ width: 70 }}><Text style={[styles.familiasCell, { textAlign: 'right', fontFamily: fontFamily.semibold, fontWeight: typography.boton.fontWeight }]}>{f.count}</Text></View>
                    </View>
                  ))
                )}
              </ScrollView>
            </Pressable>
          </Pressable>
        </Modal>
      )}

      {modalEditarVisible && <Modal visible transparent animationType="fade">
        {/* El fondo no cierra el formulario (evita perder datos); usar la X o Cancelar. */}
        <Pressable style={styles.modalOverlay}>
          <KeyboardAvoidingView style={styles.modalCenter} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <Pressable style={styles.modalCardTouch} onPress={(e) => e.stopPropagation()}>
              <View style={styles.modalCard}>
                <View style={styles.modalHeader}>
                  <Text style={styles.modalTitle}>Editar producto</Text>
                  <TouchableOpacity onPress={cerrarModalEditar} style={styles.modalClose} disabled={guardando}>
                    <MaterialIcons name="close" size={22} color={colors.textSecondary} />
                  </TouchableOpacity>
                </View>
                <ScrollView style={styles.modalBody} keyboardShouldPersistTaps="handled">
                  <View style={styles.modalBodyRow}>
                    {productoEditando && (
                      <View style={styles.modalIdSide}>
                        <Text style={styles.modalIdLabel}>Id</Text>
                        <Text style={styles.modalIdValue}>{formatId6(String(productoEditando.Id ?? productoEditando.id ?? ''))}</Text>
                      </View>
                    )}
                    <View style={styles.modalBody}>
                      <View style={styles.formGroup}>
                        <Text style={styles.formLabel}>Name</Text>
                        <TextInput
                          style={styles.formInput}
                          value={formName}
                          onChangeText={setFormName}
                          placeholder="Nombre del producto"
                          placeholderTextColor={colors.textMuted}
                          editable={!guardando}
                        />
                      </View>
                      <View style={styles.formGroup}>
                        <Text style={styles.formLabel}>Zona</Text>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                          <EtiquetaZona zona={formZona} />
                          <View style={{ flex: 1 }}>
                            <SelectorDesplegable
                              placeholder="Sin zona"
                              opciones={OPCIONES_ZONA}
                              valorId={formZona}
                              onSeleccionar={setFormZona}
                              tituloLista="Zona del almacén"
                              sinIconoTrigger
                              disabled={guardando}
                            />
                          </View>
                        </View>
                      </View>
                      <View style={styles.formGroup}>
                        <Text style={styles.formLabel}>CostPrice (€)</Text>
                        <TextInput
                          style={styles.formInput}
                          value={formCostPrice}
                          onChangeText={setFormCostPrice}
                          placeholder="0.00"
                          placeholderTextColor={colors.textMuted}
                          keyboardType="decimal-pad"
                          editable={!guardando}
                        />
                      </View>
                      <View style={styles.formGroup}>
                        <Text style={styles.formLabel}>BaseSaleFormatId</Text>
                        <TextInput
                          style={styles.formInput}
                          value={formBaseSaleFormatId}
                          onChangeText={setFormBaseSaleFormatId}
                          placeholder="Opcional"
                          placeholderTextColor={colors.textMuted}
                          editable={!guardando}
                        />
                      </View>
                      <View style={styles.formGroup}>
                        <Text style={styles.formLabel}>FamilyId</Text>
                        <TextInput
                          style={styles.formInput}
                          value={formFamilyId}
                          onChangeText={setFormFamilyId}
                          placeholder="Opcional"
                          placeholderTextColor={colors.textMuted}
                          editable={!guardando}
                        />
                      </View>
                      <View style={styles.formGroup}>
                        <Text style={styles.formLabel}>VatId</Text>
                        <TextInput
                          style={styles.formInput}
                          value={formVatId}
                          onChangeText={setFormVatId}
                          placeholder="Opcional"
                          placeholderTextColor={colors.textMuted}
                          editable={!guardando}
                        />
                      </View>
                      <View style={[styles.formGroup, { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }]}>
                        <Text style={styles.formLabel}>IGP</Text>
                        <Switch
                          value={formIGP}
                          onValueChange={setFormIGP}
                          disabled={guardando}
                          trackColor={{ false: colors.border, true: colors.accent }}
                          thumbColor={colors.surface}
                        />
                      </View>
                    </View>
                  </View>
                </ScrollView>
                {errorEditar ? <Text style={styles.modalError}>{errorEditar}</Text> : null}
                <View style={styles.modalFooter}>
                  <TouchableOpacity style={styles.modalFooterBtn} onPress={cerrarModalEditar} disabled={guardando}>
                    <Text style={styles.modalFooterBtnText}>Cancelar</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.modalFooterBtn, styles.modalFooterBtnPrimary]}
                    onPress={guardarEdicion}
                    disabled={guardando}
                  >
                    {guardando ? (
                      <ActivityIndicator size="small" color={colors.surface} />
                    ) : (
                      <Text style={styles.modalFooterBtnPrimaryText}>Guardar</Text>
                    )}
                  </TouchableOpacity>
                </View>
              </View>
            </Pressable>
          </KeyboardAvoidingView>
        </Pressable>
      </Modal>}
      {ToastView}
    </View>
  );
}

const styles = StyleSheet.create({
  agoraContent: { flex: 1 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs + 2 },
  switchLabel: { fontSize: fontSizes[12], color: colors.textSecondary, fontFamily: fontFamily.medium, fontWeight: typography.nav.fontWeight },
  searchWrapFlex: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    minWidth: 140,
    height: 32,
    backgroundColor: colors.bgSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingHorizontal: SPACING.sm,
    gap: SPACING.xs,
  },
  searchInputFlex: { flex: 1, minWidth: 80, fontFamily: fontFamily.regular, fontSize: fontSizes[12], color: colors.textPrimary, paddingVertical: 0 },
  limpiarBusquedaBtn: { padding: SPACING.xs + 2 },
  textoCelda: { width: '100%', minWidth: 0 },
  celdaRecortada: { overflow: 'hidden' },
  etiquetaCampo: {
    zIndex: 3000,
    maxWidth: 320,
    backgroundColor: '#0f172a',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  etiquetaCampoTexto: { color: '#f8fafc', fontSize: 12, lineHeight: 16 },
  editCell: {
    width: 36,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'stretch',
    borderRightWidth: 1,
    borderRightColor: colors.borderStrong,
  },
  zonaLote: { width: 168, maxWidth: 200 },
  batchBtnSuccess: { backgroundColor: colors.success, borderColor: colors.success },
  batchBtnDanger: { backgroundColor: colors.danger, borderColor: colors.danger },
  batchBtnText: { color: colors.surface },
  scroll: { flex: 1 },
  tableFlex: { flex: 1 },
  agoraBodyScroll: { flex: 1, minHeight: 200 },
  selectionInfo: { backgroundColor: colors.accentMuted, borderRadius: radius.sm, paddingHorizontal: SPACING.sm + 2, paddingVertical: SPACING.xs + 2 },
  selectionInfoText: { fontSize: fontSizes[12], fontFamily: fontFamily.semibold, fontWeight: typography.boton.fontWeight, color: statusColors.info.text },
  lastFetchText: { fontFamily: fontFamily.regular, fontSize: fontSizes.badge, color: colors.textMuted, fontStyle: 'italic' },
  paginacionAgora: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: SPACING.lg, marginTop: SPACING.md, paddingVertical: SPACING.sm },
  pagBtn: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs, paddingVertical: SPACING.sm, paddingHorizontal: SPACING.md, backgroundColor: colors.bgSubtle, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border },
  pagBtnDisabled: { opacity: 0.6 },
  pagBtnText: { fontSize: fontSizes[13], color: colors.accent, fontFamily: fontFamily.medium, fontWeight: typography.nav.fontWeight },
  pagBtnTextDisabled: { color: colors.textMuted },
  pagInfo: { fontFamily: fontFamily.regular, fontSize: fontSizes[12], color: colors.textSecondary },
  modalOverlay: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: colors.overlay },
  modalCenter: { flex: 1, justifyContent: 'center', alignItems: 'center', width: '100%', padding: SPACING.lg - 4 },
  modalCardTouch: { width: '100%' },
  modalCard: { width: '100%', backgroundColor: colors.surface, borderRadius: radius.md, overflow: 'hidden' },
  modalHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: SPACING.lg - 4, paddingVertical: SPACING.lg, borderBottomWidth: 1, borderBottomColor: colors.border },
  modalTitle: { fontSize: fontSizes[18], fontFamily: fontFamily.semibold, fontWeight: typography.boton.fontWeight, color: colors.textPrimary },
  modalClose: { padding: SPACING.xs },
  modalBodyRow: { flexDirection: 'row' },
  modalIdSide: { width: 56, paddingVertical: SPACING.md, paddingHorizontal: SPACING.sm, borderRightWidth: 1, borderRightColor: colors.border, alignItems: 'center', justifyContent: 'flex-start' },
  modalIdLabel: { fontSize: fontSizes.badge, fontFamily: fontFamily.semibold, fontWeight: typography.boton.fontWeight, color: colors.textMuted, marginBottom: 2 },
  modalIdValue: { fontSize: fontSizes[14], fontFamily: fontFamily.semibold, fontWeight: typography.boton.fontWeight, color: colors.textPrimary },
  modalBody: { flex: 1, maxHeight: 400, paddingHorizontal: SPACING.lg, paddingVertical: SPACING.md },
  formGroup: { marginBottom: SPACING.sm },
  formLabel: { fontSize: fontSizes.badge, fontFamily: fontFamily.medium, fontWeight: typography.nav.fontWeight, color: colors.textSecondary, marginBottom: 2 },
  formInput: { backgroundColor: colors.bgSubtle, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: SPACING.sm + 2, paddingVertical: SPACING.xs, fontFamily: fontFamily.regular, fontSize: fontSizes[13], color: colors.textPrimary },
  modalError: { fontFamily: fontFamily.regular, fontSize: typography.etiqueta.fontSize, color: colors.danger, paddingHorizontal: SPACING.lg - 4, paddingVertical: SPACING.xs },
  modalFooter: { flexDirection: 'row', justifyContent: 'flex-end', gap: SPACING.xs + 2, paddingHorizontal: SPACING.lg - 4, paddingVertical: SPACING.md, borderTopWidth: 1, borderTopColor: colors.border },
  modalFooterBtn: { padding: SPACING.xs + 2, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.bgSubtle },
  modalFooterBtnPrimary: { backgroundColor: colors.accent, borderColor: colors.accent },
  modalFooterBtnPrimaryText: { fontSize: fontSizes[13], color: colors.surface, fontFamily: fontFamily.semibold, fontWeight: typography.boton.fontWeight },
  modalFooterBtnText: { fontSize: fontSizes[13], color: colors.textSecondary, fontFamily: fontFamily.medium, fontWeight: typography.nav.fontWeight },
  emptyText: { fontFamily: fontFamily.regular, fontSize: fontSizes[12], color: colors.textMuted, textAlign: 'center', marginTop: SPACING.md },
  filterPanel: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, padding: SPACING.md, marginBottom: SPACING.sm + 2, gap: SPACING.sm },
  filterRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  filterSelect: { width: 150, flexShrink: 1 },
  filterValueInput: { flex: 1, backgroundColor: colors.bgSubtle, borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, paddingHorizontal: SPACING.sm + 2, paddingVertical: SPACING.xs + 2, fontFamily: fontFamily.regular, fontSize: fontSizes[12], color: colors.textPrimary, minWidth: 80 },
  filterRemoveBtn: { padding: SPACING.xs },
  filterActions: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, marginTop: SPACING.xs },
  filterAddBtn: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs, paddingVertical: SPACING.xs + 1, paddingHorizontal: SPACING.sm + 2, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.accent, borderStyle: 'dashed' },
  filterAddBtnText: { fontSize: fontSizes[12], color: colors.accent, fontFamily: fontFamily.semibold, fontWeight: typography.boton.fontWeight },
  filterClearBtn: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs, paddingVertical: SPACING.xs + 1, paddingHorizontal: SPACING.sm + 2 },
  filterClearBtnText: { fontFamily: fontFamily.regular, fontSize: fontSizes[12], color: colors.textMuted },
  familiasModalCard: { width: '90%', maxWidth: 520, maxHeight: '80%', backgroundColor: colors.surface, borderRadius: radius.md, overflow: 'hidden' },
  familiasSearchWrap: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, paddingHorizontal: SPACING.lg, paddingVertical: SPACING.sm + 2, borderBottomWidth: 1, borderBottomColor: colors.border, backgroundColor: colors.bgSubtle },
  familiasSearchInput: { flex: 1, fontFamily: fontFamily.regular, fontSize: fontSizes[13], color: colors.textPrimary, paddingVertical: SPACING.xs },
  familiasCount: { fontFamily: fontFamily.regular, fontSize: typography.etiqueta.fontSize, color: colors.textMuted, paddingHorizontal: SPACING.lg, paddingTop: SPACING.sm, paddingBottom: SPACING.xs },
  familiasTableHeader: { flexDirection: 'row', paddingHorizontal: SPACING.lg, paddingVertical: SPACING.xs + 2, borderBottomWidth: 1, borderBottomColor: colors.borderStrong, backgroundColor: colors.bgSubtle },
  familiasHeaderCell: { fontSize: fontSizes.badge, fontFamily: fontFamily.semibold, fontWeight: typography.boton.fontWeight, color: colors.textSecondary, letterSpacing: 0.3, textTransform: 'uppercase' },
  familiasBody: { maxHeight: 400, paddingHorizontal: 0 },
  familiasRow: { flexDirection: 'row', paddingHorizontal: SPACING.lg, paddingVertical: SPACING.xs + 2, borderBottomWidth: 1, borderBottomColor: colors.borderStrong },
  familiasCell: { fontFamily: fontFamily.regular, fontSize: fontSizes[12], color: colors.textPrimary },
  familiasCellId: { fontSize: typography.etiqueta.fontSize, color: colors.textSecondary, fontFamily: Platform.OS === 'web' ? 'monospace' : undefined },
});
