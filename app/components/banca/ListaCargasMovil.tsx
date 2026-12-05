/**
 * Móvil: la vista «Cargas» como tarjetas en lugar de tabla. Cada tarjeta lleva el
 * fichero, el periodo, el estado y los contadores. Al tocar una, su detalle se abre
 * justo debajo y empuja hacia abajo las demás (no hay pantalla aparte); al volver a
 * tocarla se cierra. «Borrar carga» aparece dentro de la tarjeta abierta.
 */

import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { colors, fontSizes, radius, statusColors, MIN_TOUCH, SPACING } from '../../constants/theme';
import { Boton } from '../ui/Boton';
import { Campo } from '../ui/Campo';
import { EstadoVacio } from '../ui/EstadoVacio';
import { Etiqueta } from '../ui/Etiqueta';
import { Skeleton } from '../ui/Skeleton';
import { Tarjeta } from '../ui/Tarjeta';
import { formatFecha } from '../../utils/formatFecha';
import { etiquetaEstadoCarga, nombreFormato, periodoCarga } from '../../lib/banca';
import { Contador } from './PiezasDetalleCarga';
import type { CargaExtracto, FormatoExtracto } from '../../types/banca';

type Props = {
  cargas: CargaExtracto[];
  formatos: FormatoExtracto[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  busqueda: string;
  onBusquedaChange: (texto: string) => void;
  /** Hay filtros de estado o de fechas aplicados (para el texto del vacío). */
  hayFiltros: boolean;
  filaSeleccionada: number | null;
  onSeleccionarFila: (indice: number | null) => void;
  puedeImportar: boolean;
  borrandoCarga: boolean;
  onBorrarCarga: () => void;
  /** Detalle de la carga abierta (lo monta la pantalla). */
  detalle: ReactNode;
};

export function ListaCargasMovil({
  cargas,
  formatos,
  loading,
  error,
  onRetry,
  busqueda,
  onBusquedaChange,
  hayFiltros,
  filaSeleccionada,
  onSeleccionarFila,
  puedeImportar,
  borrandoCarga,
  onBorrarCarga,
  detalle,
}: Props) {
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
        placeholder="Buscar en las cargas"
        accessibilityLabel="Buscar en las cargas"
        autoCorrect={false}
      />

      {loading ? (
        <View style={styles.lista} accessibilityLabel="Cargando cargas">
          <Skeleton alto={150} />
          <Skeleton alto={150} />
          <Skeleton alto={150} />
        </View>
      ) : cargas.length === 0 ? (
        <Tarjeta elevada>
          <EstadoVacio
            icon="inbox"
            mensaje={
              busqueda.trim() || hayFiltros
                ? 'Ninguna carga coincide con la búsqueda o los filtros.'
                : 'Todavía no se ha importado ningún extracto.'
            }
          />
        </Tarjeta>
      ) : (
        cargas.map((c, idx) => {
          const abierta = filaSeleccionada === idx;
          const pendiente = c.estado === 'pendiente_cuenta';
          const errores = Number(c.lineasConError) || 0;
          const avisos = Number(c.avisosTotal) || 0;
          const nombre = String(c.nombreFichero || '').trim() || 'Extracto sin nombre';
          return (
            <Tarjeta
              key={`${c.hashFichero || 'carga'}-${idx}`}
              elevada
              style={[styles.tarjeta, abierta && styles.tarjetaAbierta]}
            >
              <Pressable
                onPress={() => onSeleccionarFila(abierta ? null : idx)}
                accessibilityRole="button"
                accessibilityState={{ expanded: abierta, selected: abierta }}
                accessibilityLabel={`${abierta ? 'Cerrar' : 'Abrir'} el detalle de la carga ${nombre}`}
                style={styles.cabecera}
              >
                <View style={styles.filaFichero}>
                  <Text style={styles.fichero} numberOfLines={2}>
                    {nombre}
                  </Text>
                  <MaterialIcons
                    name={abierta ? 'expand-less' : 'expand-more'}
                    size={24}
                    color={colors.textSecondary}
                  />
                </View>
                <Text style={styles.periodo}>
                  Periodo {periodoCarga(c, formatFecha)}
                </Text>
                <View style={styles.chips}>
                  <Etiqueta
                    texto={etiquetaEstadoCarga(c.estado)}
                    tono={pendiente ? 'warning' : 'success'}
                    legible
                  />
                  <Etiqueta texto={nombreFormato(c.formato, formatos)} tono="neutral" legible />
                </View>
                <View style={styles.contadores}>
                  <Contador etiqueta="Leídos" valor={Number(c.movimientosLeidos) || 0} />
                  <Contador etiqueta="Nuevos" valor={Number(c.movimientosNuevos) || 0} tono="success" />
                  <Contador etiqueta="Duplicados" valor={Number(c.movimientosDuplicados) || 0} tono="neutral" />
                  <Contador etiqueta="Errores" valor={errores} tono={errores > 0 ? 'danger' : undefined} />
                  <Contador etiqueta="Avisos" valor={avisos} tono={avisos > 0 ? 'warning' : undefined} />
                </View>
              </Pressable>

              {abierta ? (
                <View style={styles.detalle}>
                  {puedeImportar ? (
                    <Boton
                      titulo="Borrar carga"
                      variante="secundario"
                      onPress={onBorrarCarga}
                      disabled={borrandoCarga}
                      cargando={borrandoCarga}
                      accessibilityLabel="Borrar carga seleccionada"
                      anchoCompleto
                      icono={<MaterialIcons name="delete-outline" size={18} color={statusColors.danger.text} />}
                    />
                  ) : null}
                  {detalle}
                </View>
              ) : null}
            </Tarjeta>
          );
        })
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  lista: { gap: SPACING.md },
  tarjeta: { padding: 0, overflow: 'hidden' },
  tarjetaAbierta: { borderColor: colors.accent },
  cabecera: { gap: SPACING.sm, padding: SPACING.lg, minHeight: MIN_TOUCH },
  filaFichero: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  fichero: { flex: 1, minWidth: 0, fontSize: fontSizes[16], fontWeight: '700', color: colors.textStrong },
  periodo: { fontSize: fontSizes[13], color: colors.textSecondary, fontVariant: ['tabular-nums'] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
  contadores: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.lg,
    padding: SPACING.md,
    borderRadius: radius.md,
    backgroundColor: colors.bg,
  },
  detalle: {
    gap: SPACING.md,
    padding: SPACING.lg,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
});
