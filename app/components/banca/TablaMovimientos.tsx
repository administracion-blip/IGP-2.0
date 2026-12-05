/**
 * Tabla de la vista «Movimientos»: `TablaBasica` con sus siete columnas, badge de
 * banco, chip «Sin asignar» e importe coloreado según cargo/abono.
 * Mismo aspecto y comportamiento que tenía en la pantalla (checkpoint B: solo trocear).
 */

import { useCallback } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { TablaBasica } from '../TablaBasica';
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
      dense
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
      defaultColWidth={88}
      getRowKey={(m, idx) => `${m.movementHash || 'mov'}-${idx}`}
      getColumnCellStyle={(col) => {
        if (col === 'Fecha') return { cell: { minWidth: 88 } };
        if (col === 'Banco') return { cell: { minWidth: 96 } };
        if (col === 'Concepto') return { cell: { minWidth: isCompact ? 160 : 220 } };
        if (col === 'Beneficiario') return { cell: { minWidth: isCompact ? 160 : 220 } };
        if (col === 'Importe') return { cell: { minWidth: 100 } };
        if (col === 'Cuenta') return { cell: { minWidth: 180 } };
        if (col === 'Empresa') return { cell: { minWidth: 140 } };
        return undefined;
      }}
      renderCell={(m, col, defaultText) => {
        if (col === 'Banco') {
          const colores = estiloBadgeBanco(defaultText);
          return (
            <View
              style={[
                styles.badgeBanco,
                { backgroundColor: colores.fondo, borderColor: colores.borde },
              ]}
            >
              <Text style={[styles.badgeBancoTexto, { color: colores.texto }]} numberOfLines={1}>
                {defaultText}
              </Text>
            </View>
          );
        }
        if (col === 'Importe') {
          return (
            <Text style={[styles.importe, esCargo(m) ? styles.importeCargo : styles.importeAbono]}>
              {defaultText}
            </Text>
          );
        }
        if (col === 'Empresa' && !String(m.empresaNombre || '').trim()) {
          return (
            <View style={styles.chipSinEmpresa}>
              <Text style={styles.chipSinEmpresaTexto}>Sin asignar</Text>
            </View>
          );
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
  badgeBanco: {
    alignSelf: 'flex-start',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
    maxWidth: '100%',
  },
  badgeBancoTexto: { fontSize: 10, fontWeight: '700' },
  importe: { fontSize: 10, fontWeight: '700', textAlign: 'right', width: '100%' },
  importeCargo: { color: '#dc2626' },
  importeAbono: { color: '#16a34a' },
  chipSinEmpresa: {
    alignSelf: 'flex-start',
    paddingVertical: 1,
    paddingHorizontal: 6,
    borderRadius: 6,
    backgroundColor: '#fffbeb',
    borderWidth: 1,
    borderColor: '#fde68a',
  },
  chipSinEmpresaTexto: { fontSize: 9, fontWeight: '700', color: '#b45309' },
});
