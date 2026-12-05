/**
 * Tabla de la vista «Movimientos»: `TablaBasica` embebida en su tarjeta, con siete
 * columnas, etiqueta de banco, etiqueta «Sin asignar» e importe coloreado según
 * cargo/abono.
 */

import { useCallback } from 'react';
import { StyleSheet, Text } from 'react-native';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { fontFamily, fontSizes, statusColors } from '../../constants/theme';
import { TablaBasica } from '../TablaBasica';
import { Etiqueta } from '../ui/Etiqueta';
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

export const COLUMNAS_MOVIMIENTOS = [
  'Fecha',
  'Banco',
  'Concepto',
  'Beneficiario',
  'Importe',
  'Empresa',
  'Cuenta',
];

type Props = {
  movimientos: MovimientoBanca[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  busqueda: string;
  onBusquedaChange: (texto: string) => void;
  filaSeleccionada: number | null;
  onSeleccionarFila: (indice: number | null) => void;
  hayFiltro: boolean;
  onVolver: () => void;
};

export function TablaMovimientos({
  movimientos,
  loading,
  error,
  onRetry,
  busqueda,
  onBusquedaChange,
  filaSeleccionada,
  onSeleccionarFila,
  hayFiltro,
  onVolver,
}: Props) {
  const { isCompact } = useBreakpoint();

  const valorCelda = useCallback((m: MovimientoBanca, col: string): string => {
    switch (col) {
      case 'Fecha':
        return formatFecha(m.fechaOperacion || '');
      case 'Banco':
        return etiquetaBancoMovimiento(m);
      case 'Concepto':
        return conceptoCortoMovimiento(m);
      case 'Beneficiario':
        return beneficiarioMovimiento(m) || '—';
      case 'Importe':
        return formatMoneda(importeMovimiento(m));
      case 'Empresa':
        return String(m.empresaNombre || '').trim() || 'Sin asignar';
      case 'Cuenta':
        return ibanLegible(m.iban || m.cuentaRef);
      default:
        return '';
    }
  }, []);

  return (
    <TablaBasica<MovimientoBanca>
      title="Movimientos"
      onBack={onVolver}
      hideHeader
      hideToolbarActions
      embebida
      columnas={COLUMNAS_MOVIMIENTOS}
      datos={movimientos}
      getValorCelda={valorCelda}
      loading={loading}
      error={error}
      onRetry={onRetry}
      filtroBusqueda={busqueda}
      onFiltroChange={onBusquedaChange}
      selectedRowIndex={filaSeleccionada}
      onSelectRow={onSeleccionarFila}
      onCrear={() => {}}
      onEditar={() => {}}
      onBorrar={() => {}}
      columnasMoneda={['Importe']}
      defaultColWidth={96}
      getRowKey={(m, idx) => `${m.movementHash || 'mov'}-${idx}`}
      getColumnCellStyle={(col) => {
        if (col === 'Fecha') return { cell: { minWidth: 96 } };
        if (col === 'Banco') return { cell: { minWidth: 112 } };
        if (col === 'Concepto') return { cell: { minWidth: isCompact ? 180 : 240 } };
        if (col === 'Beneficiario') return { cell: { minWidth: isCompact ? 180 : 240 } };
        if (col === 'Importe') return { cell: { minWidth: 120 } };
        if (col === 'Cuenta') return { cell: { minWidth: 200 } };
        if (col === 'Empresa') return { cell: { minWidth: 160 } };
        return undefined;
      }}
      renderCell={(m, col, defaultText) => {
        if (col === 'Banco') {
          const c = estiloBadgeBanco(defaultText);
          return <Etiqueta texto={defaultText} fondo={c.fondo} colorTexto={c.texto} borde={c.borde} legible />;
        }
        if (col === 'Importe') {
          return (
            <Text style={[styles.importe, { color: esCargo(m) ? statusColors.danger.text : statusColors.success.text }]}>
              {defaultText}
            </Text>
          );
        }
        if (col === 'Empresa' && !String(m.empresaNombre || '').trim()) {
          return <Etiqueta texto="Sin asignar" tono="warning" legible />;
        }
        return null;
      }}
      emptyMessage={
        hayFiltro
          ? 'No hay movimientos con estos filtros'
          : 'Elige una empresa, una cuenta o marca «Sin conciliar» para consultar movimientos'
      }
      emptyFilterMessage="Ningún movimiento coincide con la búsqueda"
    />
  );
}

const styles = StyleSheet.create({
  importe: {
    fontFamily: fontFamily.semibold,
    fontSize: fontSizes[13],
    fontWeight: '700',
    textAlign: 'right',
    width: '100%',
    fontVariant: ['tabular-nums'],
  },
});
