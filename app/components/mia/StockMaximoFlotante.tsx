/**
 * Stock máximo del almacén del conteo, encima de la pantalla.
 * Busca una referencia, guarda máximo, formato y unidad, y avisa si hubo cambios.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useAuth } from '../../contexts/AuthContext';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { useConfirmar } from '../../hooks/useConfirmar';
import { apiFetch } from '../../utils/api';
import { MIN_TOUCH, SPACING } from '../../constants/layout';
import {
  StockMaximoEditor,
  type BorradorStock,
  type FilaStockMaximo,
  type UnidadAgora,
} from './StockMaximoEditor';

type ItemApi = {
  productId: string;
  nombre: string;
  familiaNombre: string;
  stock: number | null;
  maximo: number | null;
  formatoCompra: number | null;
  purchaseUnitId: string;
  purchaseUnitName?: string;
  unidades: UnidadAgora[];
  unidadUltima?: string;
  unidadPorDefecto?: boolean;
};

type Props = {
  visible: boolean;
  warehouseId: string;
  onCerrar: (huboCambios: boolean) => void;
};

const LIMITE = 20;

function canon(texto: string) {
  return texto.trim().replace(',', '.');
}

function textoNumero(n: number | null) {
  return n == null ? '' : String(n);
}

function errorMaximo(texto: string) {
  const t = canon(texto);
  if (!t) return '';
  if (t.startsWith('-')) return 'El máximo no puede ser negativo';
  if (!/^\d+(\.\d+)?$/.test(t)) return 'El máximo tiene que ser un número ≥ 0';
  return '';
}

function errorFormato(texto: string) {
  const t = canon(texto);
  if (!t) return '';
  if (!/^\d+(\.\d+)?$/.test(t) || Number(t) <= 0) {
    return 'El formato de compra tiene que ser un número mayor que 0';
  }
  return '';
}

function baseDe(it: ItemApi): BorradorStock {
  return {
    maximo: textoNumero(it.maximo),
    formato: textoNumero(it.formatoCompra),
    unidadId: it.purchaseUnitId || '',
  };
}

export function StockMaximoFlotante({ visible, warehouseId, onCerrar }: Props) {
  const { hasPermiso } = useAuth();
  const { isPhone } = useBreakpoint();
  const { confirmar, ConfirmarView } = useConfirmar();
  const puedeEditar = hasPermiso('mia.configurar');
  const alto = isPhone ? MIN_TOUCH : 36;

  const [busqueda, setBusqueda] = useState('');
  const [items, setItems] = useState<ItemApi[]>([]);
  const [total, setTotal] = useState(0);
  const [cargando, setCargando] = useState(false);
  const [cargandoMas, setCargandoMas] = useState(false);
  const [borradores, setBorradores] = useState<Record<string, BorradorStock>>({});
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [guardo, setGuardo] = useState(false);
  const peticion = useRef(0);

  useEffect(() => {
    if (!visible) return;
    setBusqueda('');
    setItems([]);
    setTotal(0);
    setBorradores({});
    setError('');
    setAviso('');
    setGuardo(false);
  }, [visible, warehouseId]);

  const cargar = useCallback(async (q: string, offset: number, reemplazar: boolean) => {
    const consulta = q.trim();
    if (!warehouseId || consulta.length < 1) {
      if (reemplazar) {
        setItems([]);
        setTotal(0);
      }
      return;
    }
    const id = ++peticion.current;
    if (reemplazar) setCargando(true);
    else setCargandoMas(true);
    setError('');
    try {
      const params = new URLSearchParams({
        warehouseId,
        q: consulta,
        limit: String(LIMITE),
        offset: String(offset),
      });
      const r = await apiFetch(`/api/mia/stock-maximo?${params.toString()}`);
      const data = await r.json();
      if (id !== peticion.current) return;
      if (!r.ok) {
        setError(data.error || 'No se pudo cargar el stock máximo');
        if (reemplazar) setItems([]);
        return;
      }
      const pagina: ItemApi[] = data.items || [];
      setTotal(Number(data.total) || 0);
      setItems((prev) => (reemplazar ? pagina : [...prev, ...pagina]));
    } catch {
      if (id !== peticion.current) return;
      setError('No se pudo cargar el stock máximo');
    } finally {
      if (id === peticion.current) {
        setCargando(false);
        setCargandoMas(false);
      }
    }
  }, [warehouseId]);

  useEffect(() => {
    if (!visible) return undefined;
    const q = busqueda.trim();
    if (q.length < 1) return undefined;
    const timer = setTimeout(() => { void cargar(q, 0, true); }, 350);
    return () => clearTimeout(timer);
  }, [busqueda, visible, cargar]);

  const onCambio = useCallback((productId: string, campo: keyof BorradorStock, valor: string) => {
    setAviso('');
    setBorradores((prev) => {
      const item = items.find((it) => it.productId === productId);
      if (!item) return prev;
      const actual = prev[productId] ?? baseDe(item);
      const siguiente = { ...actual, [campo]: valor };
      const original = baseDe(item);
      const igual = canon(siguiente.maximo) === canon(original.maximo)
        && canon(siguiente.formato) === canon(original.formato)
        && siguiente.unidadId === original.unidadId;
      const copia = { ...prev };
      if (igual) delete copia[productId];
      else copia[productId] = siguiente;
      return copia;
    });
  }, [items]);

  const errores = useMemo(() => {
    const out: Record<string, string> = {};
    for (const [id, b] of Object.entries(borradores)) {
      const msg = errorMaximo(b.maximo) || errorFormato(b.formato);
      if (msg) out[id] = msg;
    }
    return out;
  }, [borradores]);

  const filas: FilaStockMaximo[] = items.map((it) => {
    const b = borradores[it.productId] ?? baseDe(it);
    return {
      productId: it.productId,
      nombre: it.nombre,
      familiaNombre: it.familiaNombre,
      stock: it.stock,
      unidades: it.unidades || [],
      unidadUltima: it.unidadUltima || '',
      unidadPorDefecto: !!it.unidadPorDefecto && b.unidadId === it.purchaseUnitId,
      maximo: b.maximo,
      formato: b.formato,
      unidadId: b.unidadId,
      sucia: !!borradores[it.productId],
    };
  });

  const guardar = useCallback(async () => {
    if (!puedeEditar || Object.keys(borradores).length === 0 || Object.keys(errores).length > 0) return;
    setGuardando(true);
    setError('');
    setAviso('');
    try {
      const lineas = Object.entries(borradores).map(([productId, b]) => ({
        productId,
        maximo: b.maximo.trim(),
        formatoCompra: b.formato.trim(),
        purchaseUnitId: b.unidadId,
      }));
      const r = await apiFetch('/api/mia/stock-maximo', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ warehouseId, lineas }),
      });
      const data = await r.json();
      if (!r.ok) {
        setError(data.error || 'No se pudo guardar');
        return;
      }
      setItems((prev) => prev.map((it) => {
        const b = borradores[it.productId];
        if (!b) return it;
        const maximo = canon(b.maximo);
        const formato = canon(b.formato);
        const unidad = (it.unidades || []).find((u) => u.id === b.unidadId);
        return {
          ...it,
          maximo: maximo === '' ? null : Number(maximo),
          formatoCompra: formato === '' ? null : Number(formato),
          purchaseUnitId: b.unidadId,
          purchaseUnitName: unidad?.nombre || it.purchaseUnitName || '',
          unidadPorDefecto: false,
        };
      }));
      setBorradores({});
      setGuardo(true);
      setAviso(`Guardados ${data.guardados ?? lineas.length} cambios`);
    } catch {
      setError('No se pudo guardar');
    } finally {
      setGuardando(false);
    }
  }, [puedeEditar, borradores, errores, warehouseId]);

  const cerrar = useCallback(async () => {
    if (Object.keys(borradores).length > 0) {
      const ok = await confirmar(
        'Cambios sin guardar',
        'Hay cambios de stock máximo sin guardar. ¿Cerrar sin guardarlos?',
        { confirmarLabel: 'Cerrar sin guardar', variant: 'danger' },
      );
      if (!ok) return;
    }
    onCerrar(guardo);
  }, [borradores, confirmar, guardo, onCerrar]);

  const sucios = Object.keys(borradores).length;

  return (
    <>
    <Modal visible={visible} transparent animationType="fade" onRequestClose={() => { void cerrar(); }}>
      <View style={styles.fondo}>
        <Pressable style={styles.fondoToque} onPress={() => { void cerrar(); }} accessibilityLabel="Cerrar" />
        <View style={[styles.caja, isPhone && styles.cajaMovil]}>
          <Text style={styles.titulo}>Stock máximo</Text>
          <Text style={styles.nota}>
            Mismo almacén del conteo. Al cerrar, si guardaste, el conteo se recarga para poder calcular con el máximo nuevo.
          </Text>
          <TextInput
            value={busqueda}
            onChangeText={(v) => {
              setBusqueda(v);
              if (!v.trim()) {
                setItems([]);
                setTotal(0);
              }
            }}
            placeholder="Buscar por nombre o id"
            placeholderTextColor="#94a3b8"
            style={[styles.input, { minHeight: alto }]}
            autoFocus
          />
          {error ? <Text style={styles.error}>{error}</Text> : null}
          {aviso ? <Text style={styles.aviso}>{aviso}</Text> : null}
          <View style={styles.lista}>
            {cargando ? <ActivityIndicator color="#ec4899" style={{ marginTop: SPACING.md }} /> : null}
            {!cargando && busqueda.trim().length < 1 ? (
              <Text style={styles.nota}>Escribe un nombre o un id para buscar la referencia.</Text>
            ) : null}
            {!cargando && busqueda.trim().length >= 1 ? (
              <StockMaximoEditor
                filas={filas}
                errores={errores}
                puedeEditar={puedeEditar}
                hayMas={items.length < total}
                cargandoMas={cargandoMas}
                onCambio={onCambio}
                onMas={() => { void cargar(busqueda, items.length, false); }}
                enTarjetas={isPhone}
              />
            ) : null}
          </View>
          <View style={styles.acciones}>
            <Pressable
              style={[styles.boton, styles.botonContorno, { minHeight: alto }]}
              onPress={() => { void cerrar(); }}
              disabled={guardando}
            >
              <Text style={styles.botonContornoTexto}>Cerrar</Text>
            </Pressable>
            {puedeEditar ? (
              <Pressable
                style={[styles.boton, styles.botonRelleno, { minHeight: alto }, (sucios === 0 || guardando) && styles.botonOff]}
                onPress={() => { void guardar(); }}
                disabled={sucios === 0 || Object.keys(errores).length > 0 || guardando}
              >
                {guardando ? <ActivityIndicator color="#fff" /> : (
                  <Text style={styles.botonRellenoTexto}>{sucios > 0 ? `Guardar (${sucios})` : 'Guardar'}</Text>
                )}
              </Pressable>
            ) : (
              <Text style={styles.nota}>Solo lectura</Text>
            )}
          </View>
        </View>
      </View>
    </Modal>
    {ConfirmarView}
    </>
  );
}

const styles = StyleSheet.create({
  fondo: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: SPACING.md,
  },
  fondoToque: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  caja: {
    width: '100%',
    maxWidth: 960,
    height: '88%',
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: SPACING.md,
    gap: SPACING.sm,
    zIndex: 1,
  },
  cajaMovil: { maxWidth: 560, height: '94%' },
  titulo: { color: '#0f172a', fontSize: 18, fontWeight: '700' },
  nota: { color: '#64748b', fontSize: 13 },
  input: {
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 8,
    paddingHorizontal: 10,
    fontSize: 14,
    color: '#0f172a',
    backgroundColor: '#fff',
  },
  error: { color: '#b91c1c', fontSize: 13 },
  aviso: { color: '#166534', fontSize: 13, fontWeight: '600' },
  lista: { flex: 1, minHeight: 0 },
  acciones: { flexDirection: 'row', justifyContent: 'flex-end', flexWrap: 'wrap', gap: SPACING.sm },
  boton: {
    borderRadius: 8,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  botonRelleno: { backgroundColor: '#ec4899', borderColor: '#ec4899' },
  botonContorno: { backgroundColor: '#fff', borderColor: '#ec4899' },
  botonRellenoTexto: { color: '#fff', fontSize: 13, fontWeight: '700' },
  botonContornoTexto: { color: '#ec4899', fontSize: 13, fontWeight: '700' },
  botonOff: { opacity: 0.45 },
});
