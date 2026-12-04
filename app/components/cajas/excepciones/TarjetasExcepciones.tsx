import { View, Text, Pressable, StyleSheet } from 'react-native';
import type { ControlExcepcionesModel } from '../../../hooks/useControlExcepciones';
import { colors, fontSizes, radius, SPACING } from '../../../constants/theme';
import { getMotivoBadgeStyle } from '../../../(app)/cajas/motivoBadges';
import { formatMoneda, type ExceptionRow } from './modelo';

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

function TarjetaTicket({ fila, valor }: { fila: ExceptionRow; valor: (fila: ExceptionRow, col: string) => string }) {
  const motivo = getMotivoBadgeStyle(fila.Reason);
  return (
    <View style={styles.ticket}>
      <View style={styles.ticketCabecera}>
        <Text style={styles.ticketMeta}>
          {valor(fila, 'Hora')} · {valor(fila, 'TicketNumber')}
        </Text>
        <Text style={styles.ticketImporte}>{valor(fila, 'Amount')}</Text>
      </View>
      <Text style={styles.ticketProducto}>{valor(fila, 'ProductName')}</Text>
      <Text style={[styles.motivo, { backgroundColor: motivo.bg, color: motivo.text }]}>{valor(fila, 'Reason')}</Text>
    </View>
  );
}

export function TarjetasExcepciones({ model }: { model: ControlExcepcionesModel }) {
  const {
    agrupar, paginatedGrupos, paginatedList, rows, consultedFrom, expandidos, toggleGrupo, getValorCelda,
  } = model;

  if (agrupar) {
    if (paginatedGrupos.length === 0) {
      return <TextoVacio rows={rows.length} consultedFrom={consultedFrom} />;
    }
    return (
      <View style={styles.lista}>
        {paginatedGrupos.map((g) => {
          const abierto = expandidos.has(g.userKey);
          return (
            <View key={g.userKey} style={styles.bloque}>
              <Pressable
                onPress={() => toggleGrupo(g.userKey)}
                accessibilityRole="button"
                accessibilityState={{ expanded: abierto }}
                accessibilityLabel={`${g.userName}, ${formatMoneda(g.totalAmount)}`}
                style={styles.usuario}
              >
                <View style={styles.usuarioFila}>
                  <View style={styles.avatar}>
                    <Text style={styles.avatarTexto}>{iniciales(g.userName)}</Text>
                  </View>
                  <View style={styles.usuarioTextos}>
                    <Text style={styles.nombre}>{g.userName}</Text>
                    <Text style={styles.local}>{localDelGrupo(g.rows, getValorCelda)}</Text>
                  </View>
                  <Text style={styles.total}>{formatMoneda(g.totalAmount)}</Text>
                </View>
                <Text style={styles.desglose}>
                  Inv. {formatMoneda(g.invitacion.amount)} · Desc. {formatMoneda(g.descuento.amount)} · Anul. {formatMoneda(g.anulacion.amount)}
                </Text>
              </Pressable>
              {abierto
                ? g.rows.map((fila, idx) => (
                  <TarjetaTicket
                    key={`${g.userKey}-${fila.InvoiceNumber}-${fila.TicketNumber}-${fila.Type}-${idx}`}
                    fila={fila}
                    valor={getValorCelda}
                  />
                ))
                : null}
            </View>
          );
        })}
      </View>
    );
  }

  if (paginatedList.length === 0) {
    return <TextoVacio rows={rows.length} consultedFrom={consultedFrom} />;
  }
  return (
    <View style={styles.lista}>
      {paginatedList.map((fila, idx) => (
        <TarjetaTicket
          key={`${fila.InvoiceNumber}-${fila.TicketNumber}-${fila.Type}-${idx}`}
          fila={fila}
          valor={getValorCelda}
        />
      ))}
    </View>
  );
}

function TextoVacio({ rows, consultedFrom }: { rows: number; consultedFrom: string }) {
  const texto = rows === 0
    ? (consultedFrom ? 'Sin excepciones en el rango consultado' : 'Consulta un rango para ver las excepciones')
    : 'Ningún resultado con el filtro actual';
  return <Text style={styles.vacio}>{texto}</Text>;
}

const styles = StyleSheet.create({
  lista: { gap: SPACING.sm },
  bloque: { gap: SPACING.xs },
  usuario: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: SPACING.md,
    gap: SPACING.sm,
    minHeight: 72,
  },
  usuarioFila: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.accentMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarTexto: { color: colors.accentPressed, fontWeight: '700', fontSize: fontSizes[14] },
  usuarioTextos: { flex: 1, minWidth: 0 },
  nombre: { fontSize: fontSizes[16], fontWeight: '600', color: colors.textStrong },
  local: { fontSize: fontSizes[12], color: colors.textSecondary },
  total: { fontSize: fontSizes[20], fontWeight: '700', color: colors.textStrong, fontVariant: ['tabular-nums'] },
  desglose: { fontSize: fontSizes[12], color: colors.textSecondary, fontVariant: ['tabular-nums'] },
  ticket: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: SPACING.md,
    gap: SPACING.xs,
  },
  ticketCabecera: { flexDirection: 'row', justifyContent: 'space-between', gap: SPACING.sm },
  ticketMeta: { flex: 1, fontSize: fontSizes[13], color: colors.textSecondary },
  ticketImporte: { fontSize: fontSizes[16], fontWeight: '700', color: colors.textStrong, fontVariant: ['tabular-nums'] },
  ticketProducto: { fontSize: fontSizes[14], color: colors.textPrimary },
  motivo: {
    alignSelf: 'flex-start',
    overflow: 'hidden',
    borderRadius: radius.pill,
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xs,
    fontSize: fontSizes[12],
    fontWeight: '600',
  },
  vacio: { fontSize: fontSizes[14], color: colors.textSecondary, textAlign: 'center', padding: SPACING.lg },
});
