/**
 * Tabla de la vista «Cargas»: `TablaBasica` embebida con las once columnas del
 * histórico, botón «Borrar carga» en su barra y, a un lado (o debajo, si se apila),
 * el panel de detalle que le pasa la pantalla.
 */

import type { ReactNode } from 'react';
import { useCallback } from 'react';
import { StyleSheet, Text } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { colors, fontFamily, fontSizes, statusColors } from '../../constants/theme';
import { TablaBasica } from '../TablaBasica';
import { Boton } from '../ui/Boton';
import { Etiqueta } from '../ui/Etiqueta';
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

/** Columnas de cifras: `TablaBasica` las alinea a la derecha con cifras de ancho fijo. */
const COLUMNAS_CIFRAS = ['Leídos', 'Nuevos', 'Duplicados', 'Errores', 'Avisos'];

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

  const sinSeleccion = !hayCargaSeleccionada;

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
      columnasMoneda={COLUMNAS_CIFRAS}
      defaultColWidth={96}
      getRowKey={(c, idx) => `${c.hashFichero || 'carga'}-${idx}`}
      getColumnCellStyle={(col) => {
        if (col === 'Fichero') return { cell: { minWidth: 220 } };
        if (col === 'Periodo') return { cell: { minWidth: 170 } };
        if (col === 'Importado') return { cell: { minWidth: 150 } };
        if (col === 'Cuentas') return { cell: { minWidth: 200 } };
        if (col === 'Estado') return { cell: { minWidth: 150 } };
        return undefined;
      }}
      extraToolbarRight={
        puedeImportar ? (
          <Boton
            titulo="Borrar carga"
            variante="secundario"
            onPress={onBorrarCarga}
            disabled={sinSeleccion || borrandoCarga}
            cargando={borrandoCarga}
            accessibilityLabel="Borrar carga seleccionada"
            icono={
              <MaterialIcons
                name="delete-outline"
                size={18}
                color={sinSeleccion ? colors.textDisabled : statusColors.danger.text}
              />
            }
          />
        ) : null
      }
      renderCell={(c, col) => {
        if (col === 'Estado') {
          const pendiente = c.estado === 'pendiente_cuenta';
          return (
            <Etiqueta
              texto={etiquetaEstadoCarga(c.estado)}
              tono={pendiente ? 'warning' : 'success'}
              legible
            />
          );
        }
        if (col === 'Errores' || col === 'Avisos') {
          const total = col === 'Errores' ? Number(c.lineasConError) || 0 : Number(c.avisosTotal) || 0;
          if (total === 0) return null;
          return (
            <Text
              style={[
                styles.contador,
                { color: col === 'Errores' ? statusColors.danger.text : statusColors.warning.text },
              ]}
            >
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
  contador: {
    fontFamily: fontFamily.semibold,
    fontSize: fontSizes[13],
    fontWeight: '700',
    textAlign: 'right',
    width: '100%',
    fontVariant: ['tabular-nums'],
  },
});
