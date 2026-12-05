/**
 * Tabla de la vista «Cargas»: `TablaBasica` con las once columnas del histórico,
 * botón «Borrar carga» en su barra y, a un lado (o debajo, si se apila), el panel
 * de detalle que le pasa la pantalla.
 * Mismo aspecto y comportamiento que tenía en la pantalla (checkpoint B: solo trocear).
 */

import type { ReactNode } from 'react';
import { useCallback } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { MIN_TOUCH } from '../../constants/layout';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { TablaBasica } from '../TablaBasica';
import { formatCreadoEn, formatFecha } from '../../utils/formatFecha';
import { etiquetaEstadoCarga, ibanLegible, nombreFormato, periodoCarga } from '../../lib/banca';
import type { CargaExtracto, FormatoExtracto } from '../../types/banca';

export const COLUMNAS_CARGAS = [
  'Importado',
  'Periodo',
  'Fichero',
  'Formato',
  'Estado',
  'Cuentas',
  'Leídos',
  'Nuevos',
  'Duplicados',
  'Errores',
  'Avisos',
];

type Props = {
  cargas: CargaExtracto[];
  formatos: FormatoExtracto[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  busqueda: string;
  onBusquedaChange: (texto: string) => void;
  filaSeleccionada: number | null;
  onSeleccionarFila: (indice: number | null) => void;
  puedeImportar: boolean;
  hayCargaSeleccionada: boolean;
  borrandoCarga: boolean;
  onBorrarCarga: () => void;
  /** Panel de detalle de la carga elegida (lo monta la pantalla). */
  panelDetalle?: ReactNode;
  onVolver: () => void;
};

export function TablaCargas({
  cargas,
  formatos,
  loading,
  error,
  onRetry,
  busqueda,
  onBusquedaChange,
  filaSeleccionada,
  onSeleccionarFila,
  puedeImportar,
  hayCargaSeleccionada,
  borrandoCarga,
  onBorrarCarga,
  panelDetalle,
  onVolver,
}: Props) {
  const { isCompact } = useBreakpoint();

  const valorCelda = useCallback(
    (c: CargaExtracto, col: string): string => {
      switch (col) {
        case 'Importado':
          return formatCreadoEn(c.importadoEn || '');
        case 'Periodo':
          return periodoCarga(c, formatFecha);
        case 'Fichero':
          return String(c.nombreFichero || '').trim() || '—';
        case 'Formato':
          return nombreFormato(c.formato, formatos);
        case 'Estado':
          return etiquetaEstadoCarga(c.estado);
        case 'Cuentas':
          return (c.cuentas || []).map((cu) => ibanLegible(cu.iban)).join(', ') || '—';
        case 'Leídos':
          return String(Number(c.movimientosLeidos) || 0);
        case 'Nuevos':
          return String(Number(c.movimientosNuevos) || 0);
        case 'Duplicados':
          return String(Number(c.movimientosDuplicados) || 0);
        case 'Errores':
          return String(Number(c.lineasConError) || 0);
        case 'Avisos':
          return String(Number(c.avisosTotal) || 0);
        default:
          return '';
      }
    },
    [formatos],
  );

  return (
    <TablaBasica<CargaExtracto>
      title="Cargas"
      onBack={onVolver}
      hideHeader
      hideToolbarActions
      embebida
      columnas={COLUMNAS_CARGAS}
      datos={cargas}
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
      onBorrar={onBorrarCarga}
      defaultColWidth={96}
      getRowKey={(c, idx) => `${c.hashFichero || 'carga'}-${idx}`}
      getColumnCellStyle={(col) => {
        if (col === 'Fichero') return { cell: { minWidth: 200 } };
        if (col === 'Periodo') return { cell: { minWidth: 160 } };
        if (col === 'Importado') return { cell: { minWidth: 140 } };
        if (col === 'Cuentas') return { cell: { minWidth: 180 } };
        if (col === 'Estado') return { cell: { minWidth: 130 } };
        return undefined;
      }}
      extraToolbarRight={
        puedeImportar ? (
          <TouchableOpacity
            style={[
              styles.btnBorrarCarga,
              isCompact && styles.btnBorrarCargaComodo,
              (!hayCargaSeleccionada || borrandoCarga) && styles.btnBorrarCargaDisabled,
            ]}
            onPress={onBorrarCarga}
            disabled={!hayCargaSeleccionada || borrandoCarga}
            accessibilityLabel="Borrar carga"
          >
            {borrandoCarga ? (
              <ActivityIndicator size="small" color="#dc2626" />
            ) : (
              <MaterialIcons
                name="delete-outline"
                size={16}
                color={hayCargaSeleccionada ? '#dc2626' : '#cbd5e1'}
              />
            )}
            <Text
              style={[
                styles.btnBorrarCargaTexto,
                !hayCargaSeleccionada && styles.btnBorrarCargaTextoDisabled,
              ]}
            >
              Borrar carga
            </Text>
          </TouchableOpacity>
        ) : null
      }
      renderCell={(c, col) => {
        if (col === 'Estado') {
          const pendiente = c.estado === 'pendiente_cuenta';
          return (
            <View style={[styles.chipEstado, pendiente ? styles.chipEstadoAviso : styles.chipEstadoOk]}>
              <Text
                style={[
                  styles.chipEstadoTexto,
                  pendiente ? styles.chipEstadoTextoAviso : styles.chipEstadoTextoOk,
                ]}
              >
                {etiquetaEstadoCarga(c.estado)}
              </Text>
            </View>
          );
        }
        if (col === 'Errores' || col === 'Avisos') {
          const total = col === 'Errores'
            ? Number(c.lineasConError) || 0
            : Number(c.avisosTotal) || 0;
          if (total === 0) return null;
          return (
            <Text style={col === 'Errores' ? styles.contadorError : styles.contadorAviso}>
              {total}
            </Text>
          );
        }
        return null;
      }}
      emptyMessage="Todavía no se ha importado ningún extracto"
      emptyFilterMessage="Ninguna carga coincide con la búsqueda"
      rightPanel={panelDetalle}
    />
  );
}

const styles = StyleSheet.create({
  btnBorrarCarga: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 7,
    paddingHorizontal: 10,
    borderRadius: 8,
    backgroundColor: '#fff1f2',
    borderWidth: 1,
    borderColor: '#fecdd3',
  },
  btnBorrarCargaComodo: { minHeight: MIN_TOUCH },
  btnBorrarCargaDisabled: { opacity: 0.5 },
  btnBorrarCargaTexto: { fontSize: 12, fontWeight: '700', color: '#dc2626' },
  btnBorrarCargaTextoDisabled: { color: '#94a3b8' },
  chipEstado: {
    alignSelf: 'flex-start',
    paddingVertical: 1,
    paddingHorizontal: 6,
    borderRadius: 6,
    borderWidth: 1,
  },
  chipEstadoOk: { backgroundColor: '#f0fdf4', borderColor: '#bbf7d0' },
  chipEstadoAviso: { backgroundColor: '#fffbeb', borderColor: '#fde68a' },
  chipEstadoTexto: { fontSize: 9, fontWeight: '700' },
  chipEstadoTextoOk: { color: '#15803d' },
  chipEstadoTextoAviso: { color: '#b45309' },
  contadorError: { fontSize: 10, fontWeight: '700', color: '#dc2626' },
  contadorAviso: { fontSize: 10, fontWeight: '700', color: '#d97706' },
});
