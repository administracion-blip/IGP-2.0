/**
 * Móvil: la vista «Movimientos» como tarjetas en lugar de tabla. Cada tarjeta lleva
 * fecha y banco arriba, concepto, beneficiario, el importe en grande y, abajo, la
 * empresa y la cuenta. Mantiene la búsqueda libre de la tabla y sus estados
 * (cargando, error, sin filtro, sin resultados).
 */

import { StyleSheet, Text, View } from 'react-native';
import { colors, fontFamily, fontSizes, statusColors, SPACING } from '../../constants/theme';
import { Boton } from '../ui/Boton';
import { Campo } from '../ui/Campo';
import { EstadoVacio } from '../ui/EstadoVacio';
import { Etiqueta } from '../ui/Etiqueta';
import { Skeleton } from '../ui/Skeleton';
import { Tarjeta } from '../ui/Tarjeta';
import { formatMoneda } from '../../utils/facturacion';
import { formatFecha } from '../../utils/formatFecha';
import {
  beneficiarioMovimiento,
  conceptoCortoMovimiento,
  esCargo,
  estiloBadgeBanco,
  etiquetaBancoMovimiento,
  ibanLegible,
  importeMovimiento,
} from '../../lib/banca';
import type { MovimientoBanca } from '../../types/banca';

type Props = {
  movimientos: MovimientoBanca[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  busqueda: string;
  onBusquedaChange: (texto: string) => void;
  hayFiltro: boolean;
};

export function ListaMovimientosMovil({
  movimientos,
  loading,
  error,
  onRetry,
  busqueda,
  onBusquedaChange,
  hayFiltro,
}: Props) {
  if (!hayFiltro && !loading && !error) {
    return (
      <Tarjeta elevada>
        <EstadoVacio
          icon="account-balance"
          mensaje="Elige una empresa, una cuenta o marca «Sin conciliar» para consultar movimientos."
        />
      </Tarjeta>
    );
  }

  if (error && !loading) {
    return (
      <Tarjeta elevada>
        <View accessibilityRole="alert" accessibilityLiveRegion="assertive">
          <EstadoVacio
            icon="error-outline"
            mensaje={error}
            accion={<Boton titulo="Reintentar" onPress={onRetry} />}
          />
        </View>
      </Tarjeta>
    );
  }

  return (
    <View style={styles.lista}>
      <Campo
        value={busqueda}
        onChangeText={onBusquedaChange}
        placeholder="Buscar en los movimientos"
        accessibilityLabel="Buscar en los movimientos"
        autoCorrect={false}
      />

      {loading ? (
        <View style={styles.lista} accessibilityLabel="Cargando movimientos">
          <Skeleton alto={150} />
          <Skeleton alto={150} />
          <Skeleton alto={150} />
        </View>
      ) : movimientos.length === 0 ? (
        <Tarjeta elevada>
          <EstadoVacio
            icon="search-off"
            mensaje={
              busqueda.trim()
                ? 'Ningún movimiento coincide con la búsqueda.'
                : 'No hay movimientos con estos filtros.'
            }
          />
        </Tarjeta>
      ) : (
        movimientos.map((m, idx) => {
          const cargo = esCargo(m);
          const banco = etiquetaBancoMovimiento(m);
          const colorBanco = estiloBadgeBanco(banco);
          const beneficiario = beneficiarioMovimiento(m);
          const empresa = String(m.empresaNombre || '').trim();
          return (
            <Tarjeta key={`${m.movementHash || 'mov'}-${idx}`} elevada style={styles.tarjeta}>
              <View style={styles.filaSuperior}>
                <Text style={styles.fecha}>{formatFecha(m.fechaOperacion || '')}</Text>
                <Etiqueta
                  texto={banco}
                  fondo={colorBanco.fondo}
                  colorTexto={colorBanco.texto}
                  borde={colorBanco.borde}
                  legible
                />
              </View>

              <Text style={styles.concepto} numberOfLines={3}>
                {conceptoCortoMovimiento(m)}
              </Text>
              {beneficiario ? (
                <Text style={styles.beneficiario} numberOfLines={2}>
                  {beneficiario}
                </Text>
              ) : null}

              <Text
                style={[
                  styles.importe,
                  { color: cargo ? statusColors.danger.text : statusColors.success.text },
                ]}
              >
                {formatMoneda(importeMovimiento(m))}
              </Text>

              <View style={styles.pie}>
                {empresa ? (
                  <Text style={styles.empresa} numberOfLines={2}>
                    {empresa}
                  </Text>
                ) : (
                  <Etiqueta texto="Sin asignar" tono="warning" legible />
                )}
                <Text style={styles.cuenta} numberOfLines={1}>
                  {ibanLegible(m.iban || m.cuentaRef)}
                </Text>
              </View>
            </Tarjeta>
          );
        })
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  lista: { gap: SPACING.md },
  tarjeta: { gap: SPACING.sm },
  filaSuperior: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: SPACING.sm },
  fecha: { fontSize: fontSizes[13], color: colors.textSecondary, fontVariant: ['tabular-nums'] },
  concepto: { fontSize: fontSizes[14], fontWeight: '600', color: colors.textStrong, lineHeight: 20 },
  beneficiario: { fontSize: fontSizes[13], color: colors.textSecondary, lineHeight: 18 },
  importe: {
    fontFamily: fontFamily.bold,
    fontSize: fontSizes[20],
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  pie: {
    gap: SPACING.xs,
    paddingTop: SPACING.sm,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  empresa: { fontSize: fontSizes[13], color: colors.textPrimary, fontWeight: '500' },
  cuenta: { fontSize: fontSizes[13], color: colors.textSecondary, fontVariant: ['tabular-nums'] },
});
