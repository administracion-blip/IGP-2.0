import { View, Text } from 'react-native';
import { formatMotivoLabel, getMotivoBadgeStyle } from '../../../(app)/cajas/motivoBadges';
import { isConsumoCustomer } from '../../../(app)/cajas/excepcionesConsumo';
import { styles } from './estilos';
import {
  COLUMNAS,
  COL_DEFAULT_WIDTH,
  DEFAULT_COL_WIDTH,
  formatMoneda,
  isMonedaCol,
  type ExceptionRow,
} from './modelo';

  export const renderSumRowTable = (
    totales: { quantity: number; amount: number },
    variant: 'main' | 'child' = 'main',
  ) => (
    <View style={[styles.sumRowTable, variant === 'child' && styles.sumRowTableChild]}>
      {COLUMNAS.map((col) => {
        const w = COL_DEFAULT_WIDTH[col] ?? DEFAULT_COL_WIDTH;
        if (col === 'ProductName') {
          return (
            <View key={col} style={[styles.cell, styles.sumCell, { width: w }]}>
              <Text style={styles.sumLabelText} numberOfLines={1}>Total</Text>
            </View>
          );
        }
        if (col === 'Quantity') {
          return (
            <View key={col} style={[styles.cell, styles.cellRight, styles.sumCell, { width: w }]}>
              <Text style={styles.sumCellText} numberOfLines={1}>
                {totales.quantity !== 0 ? String(totales.quantity) : '—'}
              </Text>
            </View>
          );
        }
        if (col === 'Amount') {
          const amt = totales.amount;
          const amtLabel = !Number.isFinite(amt) || amt === 0
            ? '0,00 €'
            : formatMoneda(amt);
          return (
            <View key={col} style={[styles.cell, styles.cellRight, styles.sumCell, { width: w }]}>
              <Text style={styles.sumCellText} numberOfLines={1}>
                {amtLabel}
              </Text>
            </View>
          );
        }
        return <View key={col} style={{ width: w }} />;
      })}
    </View>
  );

  export const renderReasonCell = (r: ExceptionRow, w: number) => {
    const colors = getMotivoBadgeStyle(r.Reason);
    const base = formatMotivoLabel(r.Reason, r.DiscountRate);
    const esConsumo = isConsumoCustomer(r.CustomerId, r.CustomerName);
    const label = esConsumo ? `${base} · CONSUMO` : base;
    return (
      <View style={[styles.cell, { width: w }]}>
        <View style={[styles.motivoBadge, { backgroundColor: colors.bg, borderColor: colors.border }]}>
          <Text style={[styles.motivoBadgeText, { color: colors.text }]} numberOfLines={1}>
            {label}
          </Text>
        </View>
      </View>
    );
  };

  export const renderCustomerCell = (r: ExceptionRow, w: number) => {
    const esConsumo = isConsumoCustomer(r.CustomerId, r.CustomerName);
    if (esConsumo) {
      return (
        <View style={[styles.cell, { width: w }]}>
          <View style={styles.consumoBadge}>
            <Text style={styles.consumoBadgeText} numberOfLines={1}>CONSUMO</Text>
          </View>
        </View>
      );
    }
    const nombre = r.CustomerName ?? (r.CustomerId != null ? `#${r.CustomerId}` : null);
    return (
      <View style={[styles.cell, { width: w }]}>
        <Text style={styles.cellText} numberOfLines={1}>
          {nombre ?? '—'}
        </Text>
      </View>
    );
  };
