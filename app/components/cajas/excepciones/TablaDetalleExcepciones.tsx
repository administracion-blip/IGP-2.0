import { View, Text, TouchableOpacity } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { colors } from '../../../constants/theme';
import type { ControlExcepcionesModel } from '../../../hooks/useControlExcepciones';
import { Etiqueta } from '../../ui/Etiqueta';
import { styles } from './estilos';
import { renderReasonCell, renderCustomerCell, renderSumRowTable } from './celdasExcepciones';
import {
  COLUMNAS,
  COL_DEFAULT_WIDTH,
  COL_LABELS,
  DEFAULT_COL_WIDTH,
  isMonedaCol,
  TYPE_COLOR,
  TYPE_LABEL,
} from './modelo';

export function CabeceraTablaDetalle({ model }: { model: ControlExcepcionesModel }) {
  const { sortedRows, totalesTabla, sortBy, onSort } = model;
  return (
              <>
                {sortedRows.length > 0 && renderSumRowTable(totalesTabla)}
                <View style={styles.headerRowTable}>
                {COLUMNAS.map((col) => {
                  const active = sortBy?.col === col;
                  return (
                    <TouchableOpacity
                      key={col}
                      style={[
                        styles.cellHeader,
                        isMonedaCol(col) && styles.cellRight,
                        active && styles.cellHeaderActive,
                        { width: COL_DEFAULT_WIDTH[col] ?? DEFAULT_COL_WIDTH },
                      ]}
                      onPress={() => onSort(col)}
                      activeOpacity={0.6}
                      accessibilityRole="button"
                      accessibilityLabel={`Ordenar por ${COL_LABELS[col] ?? col}`}
                    >
                      <Text
                        style={[styles.cellHeaderText, active && styles.cellHeaderTextActive]}
                        numberOfLines={1}
                      >
                        {COL_LABELS[col] ?? col}
                      </Text>
                      {active && (
                        <MaterialIcons
                          name={sortBy?.dir === 'asc' ? 'arrow-upward' : 'arrow-downward'}
                          size={12}
                          color={colors.accent}
                        />
                      )}
                    </TouchableOpacity>
                  );
                })}
              </View>
              </>
  );
}

export function FilasTablaDetalle({ model }: { model: ControlExcepcionesModel }) {
  const { paginatedList, rows, consultedFrom, getValorCelda } = model;
  return (
    <>
      {paginatedList.length === 0 ? (
                    <View style={styles.emptyRow}>
                      <Text style={styles.emptyText}>
                        {rows.length === 0
                          ? (consultedFrom ? 'Sin excepciones en el rango consultado' : 'Consulta un rango para ver las excepciones')
                          : 'Ningún resultado con el filtro actual'}
                      </Text>
                    </View>
                  ) : (
                    paginatedList.map((r, idx) => (
                      <View
                        key={`${r.WorkplaceId}-${r.PosId ?? ''}-${r.InvoiceNumber}-${r.TicketNumber}-${r.Type}-${idx}`}
                        style={styles.dataRow}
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
                    ))
                  )}
    </>
  );
}
