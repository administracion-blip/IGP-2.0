import { Fragment } from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import type { ControlExcepcionesModel } from '../../../hooks/useControlExcepciones';
import { colors, fontSizes } from '../../../constants/theme';
import { Etiqueta } from '../../ui/Etiqueta';
import { styles } from './estilos';
import { renderReasonCell, renderCustomerCell, renderSumRowTable } from './celdasExcepciones';
import {
  COLUMNAS,
  COL_DEFAULT_WIDTH,
  COL_LABELS,
  DEFAULT_COL_WIDTH,
  GROUP_COLS,
  GROUP_COL_WIDTH,
  TYPE_COLOR,
  TYPE_LABEL,
  formatMoneda,
  isMonedaCol,
  type ExceptionRow,
} from './modelo';

function iniciales(nombre: string): string {
  const partes = nombre.trim().split(/\s+/).filter(Boolean);
  if (partes.length === 0) return '?';
  if (partes.length === 1) return partes[0].slice(0, 2).toUpperCase();
  return `${partes[0][0]}${partes[partes.length - 1][0]}`.toUpperCase();
}

function localDelGrupo(filas: ExceptionRow[], valor: (fila: ExceptionRow, col: string) => string): string {
  const nombres = new Set(filas.map((fila) => valor(fila, 'Local')).filter((nombre) => nombre && nombre !== '—'));
  if (nombres.size === 0) return '—';
  if (nombres.size === 1) return [...nombres][0];
  return `${nombres.size} locales`;
}

export function CabeceraTablaUsuarios() {
  return (
              <View style={styles.headerRowTable}>
                {GROUP_COLS.map((col) => (
                  <View
                    key={col}
                    style={[
                      styles.cellHeader,
                      col === 'Total' && styles.cellRight,
                      { width: GROUP_COL_WIDTH[col] },
                    ]}
                  >
                    <Text style={styles.cellHeaderText} numberOfLines={1}>{col}</Text>
                  </View>
                ))}
              </View>
  );
}

export function FilasTablaUsuarios({ model }: { model: ControlExcepcionesModel }) {
  const {
    paginatedGrupos, rows, consultedFrom, expandidos, toggleGrupo, getValorCelda,
  } = model;
  return (
    <>
      {paginatedGrupos.length === 0 ? (
                    <View style={styles.emptyRow}>
                      <Text style={styles.emptyText}>
                        {rows.length === 0
                          ? (consultedFrom ? 'Sin excepciones en el rango consultado' : 'Consulta un rango para ver las excepciones')
                          : 'Ningún resultado con el filtro actual'}
                      </Text>
                    </View>
                  ) : (
                    paginatedGrupos.map((g) => {
                      const isOpen = expandidos.has(g.userKey);
                      return (
                        <Fragment key={g.userKey}>
                          <TouchableOpacity
                            style={styles.groupRow}
                            onPress={() => toggleGrupo(g.userKey)}
                            activeOpacity={0.6}
                            accessibilityRole="button"
                            accessibilityState={{ expanded: isOpen }}
                            accessibilityLabel={g.userName}
                          >
                            <View style={[styles.cell, { width: GROUP_COL_WIDTH.Usuario, flexDirection: 'row', alignItems: 'center', gap: 8 }]}>
                              <View style={styles.expandBtn}>
                                <MaterialIcons
                                  name={isOpen ? 'remove' : 'add'}
                                  size={16}
                                  color={colors.accent}
                                />
                              </View>
                              <View style={avatar}>
                                <Text style={avatarTexto}>{iniciales(g.userName)}</Text>
                              </View>
                              <View style={{ flex: 1, minWidth: 0 }}>
                                <Text style={styles.groupUserText} numberOfLines={1}>{g.userName}</Text>
                                <Text style={localTexto} numberOfLines={1}>{localDelGrupo(g.rows, getValorCelda)}</Text>
                              </View>
                              <Text style={styles.groupCountChip}>{g.totalCount}</Text>
                            </View>
                            <View style={[styles.cell, { width: GROUP_COL_WIDTH.Invitaciones }]}>
                              <Text style={[styles.groupBadgeText, { color: TYPE_COLOR.invitacion.text }]} numberOfLines={1}>
                                {g.invitacion.count > 0
                                  ? `${g.invitacion.count} reg · ${g.invitacion.quantity} ud · ${formatMoneda(g.invitacion.amount)}`
                                  : '—'}
                              </Text>
                            </View>
                            <View style={[styles.cell, { width: GROUP_COL_WIDTH.Promociones }]}>
                              <Text style={[styles.groupBadgeText, { color: TYPE_COLOR.promocion.text }]} numberOfLines={1}>
                                {g.promocion.count > 0
                                  ? `${g.promocion.count} reg · ${formatMoneda(g.promocion.amount)}`
                                  : '—'}
                              </Text>
                            </View>
                            <View style={[styles.cell, { width: GROUP_COL_WIDTH.Descuentos }]}>
                              <Text style={[styles.groupBadgeText, { color: TYPE_COLOR.descuento.text }]} numberOfLines={1}>
                                {g.descuento.count > 0
                                  ? `${g.descuento.count} reg · ${formatMoneda(g.descuento.amount)}`
                                  : '—'}
                              </Text>
                            </View>
                            <View style={[styles.cell, { width: GROUP_COL_WIDTH.Anulaciones }]}>
                              <Text style={[styles.groupBadgeText, { color: TYPE_COLOR.anulacion.text }]} numberOfLines={1}>
                                {g.anulacion.count > 0
                                  ? `${g.anulacion.count} reg · ${formatMoneda(g.anulacion.amount)}`
                                  : '—'}
                              </Text>
                            </View>
                            <View style={[styles.cell, { width: GROUP_COL_WIDTH.Consumo }]}>
                              <Text style={[styles.groupBadgeText, { color: TYPE_COLOR.consumo.text }]} numberOfLines={1}>
                                {g.consumo.count > 0
                                  ? `${g.consumo.count} reg · ${formatMoneda(g.consumo.amount)}`
                                  : '—'}
                              </Text>
                            </View>
                            <View style={[styles.cell, styles.cellRight, { width: GROUP_COL_WIDTH.Total }]}>
                              <Text
                                style={[
                                  styles.groupTotalText,
                                  g.totalAmount < 0 && styles.cellNegative,
                                ]}
                                numberOfLines={1}
                              >
                                {formatMoneda(g.totalAmount)}
                              </Text>
                            </View>
                          </TouchableOpacity>

                          {isOpen && (
                            <>
                              {renderSumRowTable(
                                g.rows.reduce(
                                  (acc, r) => ({
                                    quantity: acc.quantity + (Number(r.Quantity) || 0),
                                    amount: acc.amount + (Number(r.Amount) || 0),
                                  }),
                                  { quantity: 0, amount: 0 },
                                ),
                                'child',
                              )}
                              <View style={styles.childHeaderRow}>
                                {COLUMNAS.map((col) => (
                                  <View
                                    key={col}
                                    style={[
                                      styles.childHeaderCell,
                                      isMonedaCol(col) && styles.cellRight,
                                      { width: COL_DEFAULT_WIDTH[col] ?? DEFAULT_COL_WIDTH },
                                    ]}
                                  >
                                    <Text style={styles.childHeaderText} numberOfLines={1}>
                                      {COL_LABELS[col] ?? col}
                                    </Text>
                                  </View>
                                ))}
                              </View>
                              {g.rows.map((r, idx) => (
                                <View
                                  key={`${g.userKey}-${r.WorkplaceId}-${r.PosId ?? ''}-${r.InvoiceNumber}-${r.TicketNumber}-${r.Type}-${idx}`}
                                  style={[styles.dataRow, styles.childRow]}
                                >
                                  {COLUMNAS.map((col) => {
                                    const w = COL_DEFAULT_WIDTH[col] ?? DEFAULT_COL_WIDTH;
                                    if (col === 'Type') {
                                      const c = TYPE_COLOR[r.Type] ?? TYPE_COLOR.descuento;
                                      return (
                                        <View key={col} style={[styles.cell, { width: w }]}>
                                          <Etiqueta texto={TYPE_LABEL[r.Type] ?? r.Type} fondo={c.bg} colorTexto={c.text} />
                                        </View>
                                      );
                                    }
                                    if (col === 'Reason') {
                                      return <View key={col}>{renderReasonCell(r, w)}</View>;
                                    }
                                    if (col === 'Customer') {
                                      return <View key={col}>{renderCustomerCell(r, w)}</View>;
                                    }
                                    const valor = getValorCelda(r, col);
                                    return (
                                      <View key={col} style={[styles.cell, isMonedaCol(col) && styles.cellRight, { width: w }]}>
                                        <Text
                                          style={[
                                            styles.cellText,
                                            col === 'Amount' && styles.cellBold,
                                            r.Type === 'anulacion' && col === 'Amount' && styles.cellNegative,
                                          ]}
                                          numberOfLines={1}
                                        >
                                          {valor}
                                        </Text>
                                      </View>
                                    );
                                  })}
                                </View>
                              ))}
                            </>
                          )}
                        </Fragment>
                      );
                    })
                  )}
    </>
  );
}

const avatar = {
  width: 36,
  height: 36,
  borderRadius: 18,
  backgroundColor: colors.accentMuted,
  alignItems: 'center' as const,
  justifyContent: 'center' as const,
};
const avatarTexto = { color: colors.accentPressed, fontWeight: '700' as const, fontSize: fontSizes[13] };
const localTexto = { fontSize: fontSizes[12], color: colors.textSecondary };
