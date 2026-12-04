import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { SelectorDesplegable } from '../SelectorDesplegable';
import { SPACING } from '../../constants/layout';

export type FormatoCatalogo = { id: string; nombre: string; ratio: number | null };

export type ProductoCatalogo = { id: string; nombre: string; formatos: FormatoCatalogo[] };

/** El catálogo ya viene de `GET /api/agora/products` (caché de la app). No llama a la red. */
export function catalogoProductos(productos: ReadonlyArray<Record<string, unknown>>): ProductoCatalogo[] {
  const out: ProductoCatalogo[] = [];
  for (const p of productos) {
    const id = String(p.Id ?? p.id ?? '').trim();
    if (!id) continue;
    const nombre = String(p.Name ?? p.name ?? p.Nombre ?? '').trim() || id;
    const formatos: FormatoCatalogo[] = [];
    const raw = p.Formatos;
    if (Array.isArray(raw)) {
      for (const f of raw) {
        if (!f || typeof f !== 'object') continue;
        const rec = f as Record<string, unknown>;
        const fid = String(rec.id ?? rec.Id ?? '').trim();
        if (!fid) continue;
        const fnombre = String(rec.nombre ?? rec.Name ?? rec.name ?? '').trim() || fid;
        const ratioRaw = rec.ratio ?? rec.Ratio;
        const ratioNum = ratioRaw == null || ratioRaw === '' ? null : Number(ratioRaw);
        formatos.push({ id: fid, nombre: fnombre, ratio: Number.isFinite(ratioNum) ? ratioNum : null });
      }
    }
    out.push({ id, nombre, formatos });
  }
  return out;
}

export type SeleccionProducto = {
  productId: string | null;
  productName: string | null;
  purchaseUnitId: string | null;
  purchaseUnitName: string | null;
};

type Props = {
  productId: string | null;
  productName: string | null;
  purchaseUnitId: string | null;
  purchaseUnitName: string | null;
  catalogo: ProductoCatalogo[];
  /** Productos del pedido: salen los primeros en el selector. */
  primero?: string[];
  cargando?: boolean;
  disabled?: boolean;
  /** En vertical los dos selectores van uno bajo el otro. */
  apilar?: boolean;
  onCambio: (sel: SeleccionProducto) => void;
};

function textoRatio(ratio: number | null): string | undefined {
  if (ratio == null || !Number.isFinite(ratio)) return undefined;
  return `× ${String(ratio).replace('.', ',')}`;
}

export function SelectorProductoFormato({
  productId,
  productName,
  purchaseUnitId,
  purchaseUnitName,
  catalogo,
  primero,
  cargando,
  disabled,
  apilar,
  onCambio,
}: Props) {
  const producto = useMemo(
    () => (productId ? catalogo.find((p) => p.id === productId) ?? null : null),
    [catalogo, productId],
  );

  const opcionesProducto = useMemo(() => {
    const ids = new Set((primero ?? []).filter(Boolean));
    const delPedido = catalogo.filter((p) => ids.has(p.id));
    const resto = catalogo.filter((p) => !ids.has(p.id));
    const base = [...delPedido, ...resto].map((p) => ({ id: p.id, titulo: p.nombre }));
    if (productId && !base.some((o) => o.id === productId)) {
      base.unshift({ id: productId, titulo: productName || productId });
    }
    return base;
  }, [catalogo, primero, productId, productName]);

  const opcionesFormato = useMemo(() => {
    const formatos = producto?.formatos ?? [];
    const base = formatos.map((f) => ({
      id: f.id,
      titulo: f.nombre,
      subtitulo: textoRatio(f.ratio),
    }));
    if (purchaseUnitId && !base.some((o) => o.id === purchaseUnitId)) {
      base.unshift({ id: purchaseUnitId, titulo: purchaseUnitName || purchaseUnitId, subtitulo: undefined });
    }
    return base;
  }, [producto, purchaseUnitId, purchaseUnitName]);

  const elegirProducto = (id: string) => {
    const prod = catalogo.find((p) => p.id === id);
    const formatos = prod?.formatos ?? [];
    const actual = formatos.find((f) => f.id === purchaseUnitId);
    const unico = formatos.length === 1 ? formatos[0] : null;
    const formato = actual ?? unico;
    onCambio({
      productId: id,
      productName: prod?.nombre ?? productName ?? id,
      purchaseUnitId: formato?.id ?? (prod ? null : purchaseUnitId),
      purchaseUnitName: formato?.nombre ?? (prod ? null : purchaseUnitName),
    });
  };

  const elegirFormato = (id: string) => {
    const formato = (producto?.formatos ?? []).find((f) => f.id === id);
    onCambio({
      productId,
      productName,
      purchaseUnitId: id,
      purchaseUnitName: formato?.nombre ?? purchaseUnitName ?? id,
    });
  };

  return (
    <View style={[styles.fila, apilar && styles.columna]}>
      <View style={styles.campo}>
        <SelectorDesplegable
          label="Producto"
          compact
          sinIconoTrigger
          buscador
          buscadorPlaceholder="Buscar producto…"
          minCharsBusqueda={2}
          limiteResultados={40}
          placeholder="Elige producto"
          tituloLista="Productos"
          opciones={opcionesProducto}
          valorId={productId}
          onSeleccionar={elegirProducto}
          loading={cargando}
          disabled={disabled}
          vacioTexto="No hay productos en el catálogo."
        />
      </View>
      <View style={styles.campo}>
        <SelectorDesplegable
          label="Formato"
          compact
          sinIconoTrigger
          buscador={opcionesFormato.length > 8}
          placeholder={productId ? 'Elige formato' : 'Elige un producto'}
          tituloLista="Formatos"
          opciones={opcionesFormato}
          valorId={purchaseUnitId}
          onSeleccionar={elegirFormato}
          disabled={disabled || !productId}
          vacioTexto="Este producto no tiene formatos."
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fila: { flexDirection: 'row', gap: SPACING.sm, alignItems: 'flex-start' },
  columna: { flexDirection: 'column' },
  campo: { flex: 1, minWidth: 140, position: 'relative', zIndex: 2 },
});
