import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { PAGE_SIZE, type EstadoCierresTeoricos } from '../../../hooks/useCierresTeoricos';
import { colors, fontSizes, radius, MIN_TOUCH, SPACING } from '../../../constants/theme';
import { Boton } from '../../ui/Boton';
import { EstadoVacio } from '../../ui/EstadoVacio';
import { Tarjeta } from '../../ui/Tarjeta';
import { PaginacionCierres } from './PaginacionCierres';
import { enteroEs, etiquetaColumna, formatBusinessDayLabel, getBusinessDay, stableRowId } from './modelo';

type Props = Pick<
  EstadoCierresTeoricos,
  | 'columnas'
  | 'paginatedList'
  | 'getValorCelda'
  | 'selectedRowIds'
  | 'toggleRowSelected'
  | 'toggleSelectAllOnPage'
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
 * Móvil: una tarjeta por cierre con lo esencial (local, TPV, fecha y total facturado) y una
 * casilla para marcarla. «Ver todos los datos» abre las mismas columnas de la tabla, en el
 * mismo orden.
 */
export function ListaCierresMovil(p: Props) {
  const [abiertos, setAbiertos] = useState<Set<string>>(() => new Set());
  const alternar = (id: string) =>
    setAbiertos((prev) => {
      const sig = new Set(prev);
      if (sig.has(id)) sig.delete(id);
      else sig.add(id);
      return sig;
    });

  const todasMarcadas =
    p.paginatedList.length > 0 && p.paginatedList.every((it) => p.selectedRowIds.includes(stableRowId(it)));

  return (
    <View style={styles.lista}>
      <View style={styles.encabezado}>
        <View style={styles.cuenta}>
          {p.loading ? <ActivityIndicator size="small" color={colors.accent} /> : null}
          <Text style={styles.textoCuenta}>
            {p.loading
              ? 'Cargando cierres…'
              : p.totalCount === 0
                ? 'Sin cierres con estos filtros'
                : `${enteroEs(p.totalCount)} cierre${p.totalCount !== 1 ? 's' : ''} · más recientes primero`}
          </Text>
        </View>
        {p.paginatedList.length > 0 ? (
          <Pressable
            onPress={p.toggleSelectAllOnPage}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: todasMarcadas }}
            accessibilityLabel="Marcar todos los cierres de esta página"
            style={styles.marcarTodos}
          >
            <MaterialIcons
              name={todasMarcadas ? 'check-box' : 'check-box-outline-blank'}
              size={24}
              color={todasMarcadas ? colors.accent : colors.textSecondary}
            />
            <Text style={styles.textoMarcarTodos}>Marcar todos</Text>
          </Pressable>
        ) : null}
      </View>

      {p.paginatedList.length === 0 ? (
        <Tarjeta elevada>
          <EstadoVacio
            icon="search-off"
            mensaje={
              p.loading
                ? 'Cargando…'
                : p.hayCargados
                  ? 'Ningún cierre coincide con los filtros.'
                  : 'No hay cierres en el rango elegido.'
            }
            accion={!p.loading && p.hayCargados && p.onRestablecer ? (
              <Boton titulo="Restablecer filtros" variante="secundario" onPress={p.onRestablecer} />
            ) : undefined}
          />
        </Tarjeta>
      ) : (
        p.paginatedList.map((item, idx) => {
          const id = stableRowId(item);
          const marcada = p.selectedRowIds.includes(id);
          const abierta = abiertos.has(id);
          const local = p.getValorCelda(item, 'Local');
          const tpv = p.getValorCelda(item, 'PosName');
          const dia = p.getValorCelda(item, 'DiaSemana');
          const fecha = formatBusinessDayLabel(getBusinessDay(item));
          const total = p.getValorCelda(item, 'InvoicePayments');
          return (
            <Tarjeta key={`${id}-${idx}`} elevada style={[styles.tarjeta, marcada && styles.tarjetaMarcada]}>
              <View style={styles.fila}>
                <Pressable
                  onPress={() => p.toggleRowSelected(id)}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: marcada }}
                  accessibilityLabel={`${marcada ? 'Desmarcar' : 'Marcar'} cierre de ${local} del ${fecha}`}
                  style={styles.casilla}
                >
                  <MaterialIcons
                    name={marcada ? 'check-box' : 'check-box-outline-blank'}
                    size={24}
                    color={marcada ? colors.accent : colors.textSecondary}
                  />
                </Pressable>
                <View style={styles.textos}>
                  <Text style={styles.local} numberOfLines={2}>{local}</Text>
                  <Text style={styles.detalle} numberOfLines={2}>{tpv} · {dia} {fecha}</Text>
                </View>
                <View style={styles.importe}>
                  <Text style={styles.total}>{total}</Text>
                  <Text style={styles.detalle}>Total</Text>
                </View>
              </View>

              <Pressable
                onPress={() => alternar(id)}
                accessibilityRole="button"
                accessibilityState={{ expanded: abierta }}
                accessibilityLabel={abierta ? 'Ocultar los datos del cierre' : 'Ver todos los datos del cierre'}
                style={styles.verTodo}
              >
                <Text style={styles.textoVerTodo}>{abierta ? 'Ocultar datos' : 'Ver todos los datos'}</Text>
                <MaterialIcons name={abierta ? 'expand-less' : 'expand-more'} size={22} color={colors.accentPressed} />
              </Pressable>

              {abierta ? (
                <View style={styles.datos}>
                  {p.columnas.filter((c) => c !== '__sel').map((col) => (
                    <View key={col} style={styles.linea}>
                      <Text style={styles.lineaEtiqueta}>{etiquetaColumna(col)}</Text>
                      <Text style={styles.lineaValor} selectable>{String(p.getValorCelda(item, col) ?? '')}</Text>
                    </View>
                  ))}
                </View>
              ) : null}
            </Tarjeta>
          );
        })
      )}

      {p.totalCount > PAGE_SIZE ? (
        <PaginacionCierres pagina={p.effectivePage} totalPaginas={p.totalPages} onCambiar={p.setCurrentPage} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  lista: { gap: SPACING.md },
  encabezado: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: SPACING.sm },
  cuenta: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, flexShrink: 1 },
  textoCuenta: { fontSize: fontSizes[13], color: colors.textSecondary, flexShrink: 1 },
  marcarTodos: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs, minHeight: MIN_TOUCH, paddingRight: SPACING.sm },
  textoMarcarTodos: { fontSize: fontSizes[14], color: colors.textPrimary },
  tarjeta: { padding: 0, overflow: 'hidden' },
  tarjetaMarcada: { borderColor: colors.accent, backgroundColor: colors.accentMuted },
  fila: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, paddingRight: SPACING.md, paddingVertical: SPACING.xs },
  casilla: { width: MIN_TOUCH, minHeight: MIN_TOUCH, alignItems: 'center', justifyContent: 'center' },
  textos: { flex: 1, minWidth: 0, gap: 2 },
  local: { fontSize: fontSizes[16], fontWeight: '700', color: colors.textStrong },
  detalle: { fontSize: fontSizes[13], color: colors.textSecondary, fontVariant: ['tabular-nums'] },
  importe: { alignItems: 'flex-end', gap: 2 },
  total: { fontSize: fontSizes[16], fontWeight: '700', color: colors.textStrong, fontVariant: ['tabular-nums'] },
  verTodo: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.xs,
    minHeight: MIN_TOUCH,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  textoVerTodo: { fontSize: fontSizes[14], fontWeight: '600', color: colors.accentPressed },
  datos: { gap: SPACING.xs, paddingHorizontal: SPACING.lg, paddingBottom: SPACING.md, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: SPACING.sm },
  linea: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: SPACING.md, minHeight: 28, borderRadius: radius.sm },
  lineaEtiqueta: { flexShrink: 0, maxWidth: '45%', fontSize: fontSizes[13], color: colors.textSecondary },
  lineaValor: { flex: 1, fontSize: fontSizes[13], color: colors.textPrimary, fontVariant: ['tabular-nums'], textAlign: 'right' },
});
