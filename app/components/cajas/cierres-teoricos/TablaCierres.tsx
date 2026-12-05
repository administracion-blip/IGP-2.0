import { useCallback, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, PanResponder, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useBreakpoint } from '../../../hooks/useBreakpoint';
import { PAGE_SIZE, type EstadoCierresTeoricos } from '../../../hooks/useCierresTeoricos';
import { colors, fontSizes, radius, typography, MIN_TOUCH, SPACING } from '../../../constants/theme';
import { Boton } from '../../ui/Boton';
import { Tarjeta } from '../../ui/Tarjeta';
import { BarraSeleccionCierres } from './BarraSeleccionCierres';
import { CeldaConTooltip } from './CeldaConTooltip';
import { PaginacionCierres } from './PaginacionCierres';
import { EstadoVacio } from '../../ui/EstadoVacio';
import {
  enteroEs,
  esColumnaMoneda,
  etiquetaColumna,
  formatBusinessDayLabel,
  getBusinessDay,
  stableRowId,
} from './modelo';

const ANCHO_POR_DEFECTO = 104;
const ANCHO_MIN = 56;
const ANCHO_MAX = 260;
/** Alto máximo de las filas: el encabezado se queda fijo y las filas se desplazan dentro. */
const ALTO_MAX_FILAS = 560;

const ANCHOS_INICIALES: Record<string, number> = {
  __sel: 44,
  BusinessDay: 112,
  DiaSemana: 64,
  Local: 150,
  PosName: 160,
  OpenDate: 176,
  CloseDate: 176,
  updatedAt: 176,
  createdAt: 176,
  SK: 150,
  PK: 120,
  Documents: 72,
  Number: 64,
};

type Props = Pick<
  EstadoCierresTeoricos,
  | 'columnas'
  | 'paymentCols'
  | 'paginatedList'
  | 'getValorCelda'
  | 'selectedRowKey'
  | 'selectedRowIds'
  | 'hayFilasMarcadas'
  | 'itemAEditar'
  | 'handleRowPress'
  | 'toggleRowSelected'
  | 'toggleSelectAllOnPage'
  | 'openAddModal'
  | 'openEditModal'
  | 'openDeleteModal'
  | 'handleBulkShiftDayBack'
  | 'shiftSaving'
  | 'puedeCrear'
  | 'puedeEditar'
  | 'puedeBorrar'
  | 'totalCount'
  | 'totalPages'
  | 'effectivePage'
  | 'setCurrentPage'
  | 'loading'
> & {
  /** Hay cierres cargados pero los filtros los ocultan todos. */
  hayCargados: boolean;
  /** «Restablecer filtros» cuando los filtros ocultan todos los cierres. */
  onRestablecer?: () => void;
};

/**
 * Tarjeta de la tabla: resumen y paginación, «Añadir», barra de selección (solo con filas
 * marcadas) y las columnas de siempre con desplazamiento horizontal dentro de la tarjeta.
 */
export function TablaCierres(p: Props) {
  const { isPhone, shouldUseComfortableTable } = useBreakpoint();
  const comoda = shouldUseComfortableTable;

  // ─── Ancho de columnas (arrastrable) ───
  const [anchos, setAnchos] = useState<Record<string, number>>(ANCHOS_INICIALES);
  const anchosRef = useRef(anchos);
  anchosRef.current = anchos;
  const resizeRef = useRef<{ col: string; startW: number; startX: number } | null>(null);

  const anchoDe = useCallback(
    (col: string) => Math.min(ANCHO_MAX, Math.max(ANCHO_MIN, anchos[col] ?? ANCHO_POR_DEFECTO)),
    [anchos],
  );

  const empezarResize = useCallback((col: string, clientX: number) => {
    resizeRef.current = { col, startW: anchosRef.current[col] ?? ANCHO_POR_DEFECTO, startX: clientX };
  }, []);

  const moverResize = useCallback((clientX: number) => {
    const r = resizeRef.current;
    if (!r) return;
    const nuevo = Math.min(ANCHO_MAX, Math.max(ANCHO_MIN, r.startW + (clientX - r.startX)));
    setAnchos((prev) => ({ ...prev, [r.col]: nuevo }));
    r.startW = nuevo;
    r.startX = clientX;
  }, []);

  const pararResize = useCallback(() => { resizeRef.current = null; }, []);

  /** Teclado: flechas izquierda y derecha cambian el ancho (Mayús = salto grande). */
  const cambiarAncho = useCallback((col: string, delta: number) => {
    setAnchos((prev) => ({
      ...prev,
      [col]: Math.min(ANCHO_MAX, Math.max(ANCHO_MIN, (prev[col] ?? ANCHO_POR_DEFECTO) + delta)),
    }));
  }, []);

  const resizeWeb = useCallback((col: string) => (e: { nativeEvent: { clientX: number } }) => {
    empezarResize(col, e.nativeEvent.clientX);
    const onMove = (ev: MouseEvent) => moverResize(ev.clientX);
    const onUp = () => {
      pararResize();
      (globalThis as typeof window).removeEventListener('mousemove', onMove);
      (globalThis as typeof window).removeEventListener('mouseup', onUp);
    };
    (globalThis as typeof window).addEventListener('mousemove', onMove);
    (globalThis as typeof window).addEventListener('mouseup', onUp);
  }, [empezarResize, moverResize, pararResize]);

  const resizeNativo = useMemo(() => {
    const mapa: Record<string, ReturnType<typeof PanResponder.create>> = {};
    for (const col of p.columnas) {
      mapa[col] = PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (_, g) => empezarResize(col, g.moveX),
        onPanResponderMove: (_, g) => moverResize(g.moveX),
        onPanResponderRelease: pararResize,
      });
    }
    return mapa;
  }, [p.columnas, empezarResize, moverResize, pararResize]);

  // ─── Selección ───
  const todasMarcadas =
    p.paginatedList.length > 0 && p.paginatedList.every((it) => p.selectedRowIds.includes(stableRowId(it)));
  const nMarcados = p.selectedRowIds.length > 0 ? p.selectedRowIds.length : p.hayFilasMarcadas ? 1 : 0;

  const textoResumen = p.totalCount === 0
    ? 'Sin cierres con estos filtros'
    : `${enteroEs(p.totalCount)} cierre${p.totalCount !== 1 ? 's' : ''} · más recientes primero${p.puedeEditar && !isPhone ? ' · doble clic en una fila para editar' : ''}`;

  return (
    <Tarjeta elevada style={styles.tarjeta}>
      <View style={styles.cabecera}>
        <View style={styles.resumen}>
          {p.loading ? <ActivityIndicator size="small" color={colors.accent} /> : null}
          <Text style={styles.textoResumen}>{p.loading ? 'Cargando cierres…' : textoResumen}</Text>
        </View>
        <View style={styles.acciones}>
          {p.totalCount > PAGE_SIZE ? (
            <PaginacionCierres pagina={p.effectivePage} totalPaginas={p.totalPages} onCambiar={p.setCurrentPage} />
          ) : null}
          {p.puedeCrear ? (
            <Boton
              titulo="Añadir"
              onPress={p.openAddModal}
              accessibilityLabel="Añadir un cierre"
              icono={<MaterialIcons name="add" size={18} color={colors.surface} />}
            />
          ) : null}
        </View>
      </View>

      {nMarcados > 0 ? (
        <BarraSeleccionCierres
          seleccionados={nMarcados}
          puedeEditar={p.puedeEditar}
          puedeBorrar={p.puedeBorrar}
          puedeAbrirEdicion={!!p.itemAEditar}
          ocupado={p.shiftSaving}
          onEditar={p.openEditModal}
          onRetroceder={p.handleBulkShiftDayBack}
          onBorrar={p.openDeleteModal}
        />
      ) : null}

      {p.paginatedList.length === 0 ? (
        <EstadoVacio
          icon={p.hayCargados ? 'search-off' : 'inbox'}
          mensaje={p.hayCargados ? 'Ningún cierre coincide con los filtros.' : 'No hay cierres en el rango elegido.'}
          accion={p.hayCargados && p.onRestablecer ? (
            <Boton titulo="Restablecer filtros" variante="secundario" onPress={p.onRestablecer} />
          ) : undefined}
        />
      ) : (
      <ScrollView horizontal style={styles.scrollH} showsHorizontalScrollIndicator>
        <View>
          <View style={styles.filaCabecera}>
            {p.columnas.map((col) => (
              <View
                key={col}
                style={[styles.celdaCabecera, esColumnaMoneda(col, p.paymentCols) && styles.derecha, { width: anchoDe(col) }]}
              >
                {col === '__sel' ? (
                  <Pressable
                    onPress={p.toggleSelectAllOnPage}
                    hitSlop={12}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: todasMarcadas }}
                    accessibilityLabel="Marcar todos los cierres de esta página"
                  >
                    <MaterialIcons
                      name={todasMarcadas ? 'check-box' : 'check-box-outline-blank'}
                      size={comoda ? 24 : 20}
                      color={todasMarcadas ? colors.accent : colors.textSecondary}
                    />
                  </Pressable>
                ) : (
                  <Text style={styles.textoCabecera} numberOfLines={1}>{etiquetaColumna(col)}</Text>
                )}
                <View
                  style={[styles.asa, Platform.OS === 'web' && (styles.asaWeb as object)]}
                  {...(Platform.OS === 'web'
                    ? ({
                        onMouseDown: resizeWeb(col),
                        // Teclado: Tab llega al borde de la columna y las flechas cambian su ancho.
                        tabIndex: 0,
                        role: 'separator',
                        'aria-orientation': 'vertical',
                        'aria-label': `Cambiar el ancho de la columna ${etiquetaColumna(col) || 'casilla'}`,
                        'aria-valuenow': anchoDe(col),
                        'aria-valuemin': ANCHO_MIN,
                        'aria-valuemax': ANCHO_MAX,
                        onKeyDown: (e: { key: string; shiftKey: boolean; preventDefault: () => void }) => {
                          if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
                          e.preventDefault();
                          cambiarAncho(col, (e.key === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 48 : 16));
                        },
                      } as object)
                    : (resizeNativo[col]?.panHandlers || {}))}
                >
                  <View style={styles.asaLinea} />
                </View>
              </View>
            ))}
          </View>

          <ScrollView
            style={!isPhone ? styles.scrollV : undefined}
            nestedScrollEnabled
            showsVerticalScrollIndicator
          >
            {(
              p.paginatedList.map((item, idx) => {
                const rowKey = stableRowId(item);
                const resaltada = p.selectedRowKey === rowKey;
                const marcada = p.selectedRowIds.includes(rowKey);
                return (
                  <Pressable
                    key={`${rowKey}-${idx}`}
                    onPress={() => p.handleRowPress(rowKey, item)}
                    accessibilityLabel={`Cierre de ${p.getValorCelda(item, 'Local')} del ${formatBusinessDayLabel(getBusinessDay(item))}, total ${p.getValorCelda(item, 'InvoicePayments')}`}
                    accessibilityState={{ selected: resaltada || marcada }}
                    style={[styles.fila, comoda && styles.filaComoda, (resaltada || marcada) && styles.filaResaltada]}
                  >
                    {p.columnas.map((col) => {
                      if (col === '__sel') {
                        return (
                          <Pressable
                            key={col}
                            style={[styles.celdaSel, { width: anchoDe(col) }]}
                            onPress={(e) => {
                              if (Platform.OS === 'web') (e as { stopPropagation?: () => void }).stopPropagation?.();
                              p.toggleRowSelected(rowKey);
                            }}
                            hitSlop={comoda ? 8 : 6}
                            accessibilityRole="checkbox"
                            accessibilityState={{ checked: marcada }}
                            accessibilityLabel={marcada ? 'Desmarcar cierre' : 'Marcar cierre'}
                          >
                            <MaterialIcons
                              name={marcada ? 'check-box' : 'check-box-outline-blank'}
                              size={comoda ? 24 : 20}
                              color={marcada ? colors.accent : colors.textSecondary}
                            />
                          </Pressable>
                        );
                      }
                      const moneda = esColumnaMoneda(col, p.paymentCols);
                      return (
                        <CeldaConTooltip
                          key={col}
                          texto={String(p.getValorCelda(item, col) ?? '')}
                          estiloCelda={[moneda && styles.derecha, { width: anchoDe(col) }]}
                          estiloTexto={[styles.textoCelda, moneda && styles.numero, col === 'InvoicePayments' && styles.negrita]}
                        />
                      );
                    })}
                  </Pressable>
                );
              })
            )}
          </ScrollView>
        </View>
      </ScrollView>
      )}
    </Tarjeta>
  );
}

const styles = StyleSheet.create({
  tarjeta: { gap: SPACING.md, padding: SPACING.md },
  cabecera: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: SPACING.md },
  resumen: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, flexShrink: 1 },
  textoResumen: { fontSize: fontSizes[13], color: colors.textSecondary, flexShrink: 1 },
  acciones: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: SPACING.sm },
  scrollH: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.surface },
  scrollV: { maxHeight: ALTO_MAX_FILAS },
  filaCabecera: {
    flexDirection: 'row',
    backgroundColor: colors.bg,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderStrong,
  },
  celdaCabecera: {
    minHeight: 40,
    paddingHorizontal: SPACING.sm,
    justifyContent: 'center',
    position: 'relative',
  },
  textoCabecera: { fontSize: fontSizes[12], fontWeight: '600', color: colors.textSecondary },
  derecha: { alignItems: 'flex-end' },
  asa: { position: 'absolute', right: 0, top: 0, bottom: 0, width: 12, alignItems: 'center', justifyContent: 'center' },
  asaWeb: { cursor: 'col-resize' as never },
  asaLinea: { width: 1, height: '60%', backgroundColor: colors.borderStrong },
  fila: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 38,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    backgroundColor: colors.surface,
  },
  filaComoda: { minHeight: MIN_TOUCH },
  filaResaltada: { backgroundColor: colors.accentMuted },
  celdaSel: { paddingHorizontal: SPACING.sm, justifyContent: 'center', alignItems: 'center', minHeight: 38 },
  textoCelda: { ...typography.tabla, color: colors.textPrimary },
  numero: { fontVariant: ['tabular-nums'], textAlign: 'right' },
  negrita: { fontWeight: '700', color: colors.textStrong },
});
