/**
 * Detalle de una carga de extracto bancario: contadores, cuentas del fichero,
 * descuadres contables e incidencias del lector.
 *
 * Lo usan el modal de importación (para el resumen de lo que acaba de subirse) y
 * la vista «Cargas» (para el histórico), así que no asume de dónde vienen los
 * datos ni los pide él: los recibe ya cargados.
 */

import {
  Platform,
  ActivityIndicator,
  Linking,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { MIN_TOUCH } from '../../constants/layout';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { useAuth } from '../../contexts/AuthContext';
import { formatCreadoEn } from '../../utils/formatFecha';
import { etiquetaEstadoCarga, nombreFormato, tamanoLegible } from '../../lib/banca';
import { BloqueIncidencias, Contador, Dato } from './PiezasDetalleCarga';
import { CuentaCargada, type ResumenAsignacionCuenta } from './CuentaCargada';
import type { CargaExtracto, FormatoExtracto } from '../../types/banca';

export type { ResumenAsignacionCuenta };

type Props = {
  carga: CargaExtracto | null;
  formatos: FormatoExtracto[];
  /** URL firmada de S3 del fichero tal como lo mandó el banco (puede venir vacía). */
  urlOriginal?: string;
  cargando?: boolean;
  error?: string | null;
  onReintentar?: () => void;
  /** El modal ya pinta el nombre del fichero en su cabecera. */
  mostrarCabecera?: boolean;
  vacioTexto?: string;
  /**
   * Tras dar de alta la cuenta pendiente desde el aviso ámbar. El padre
   * sustituye la carga por `fichero` de la respuesta.
   */
  onCargaActualizada?: (carga: CargaExtracto, resumen: ResumenAsignacionCuenta) => void;
};

function abrirUrl(url: string) {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    window.open(url, '_blank', 'noopener,noreferrer');
    return;
  }
  void Linking.openURL(url).catch(() => {});
}

export function CargaExtractoDetalle({
  carga,
  formatos,
  urlOriginal,
  cargando = false,
  error = null,
  onReintentar,
  mostrarCabecera = true,
  vacioTexto = 'Selecciona una carga para ver su detalle.',
  onCargaActualizada,
}: Props) {
  const { hasPermiso } = useAuth();
  const { isCompact, shouldStackPanels } = useBreakpoint();
  const compacta = isCompact || shouldStackPanels;
  const puedeAsignar = hasPermiso('empresas.editar') && Boolean(String(carga?.hashFichero || '').trim());

  if (cargando && !carga) {
    return (
      <View style={styles.estado}>
        <ActivityIndicator size="small" color="#0ea5e9" />
        <Text style={styles.estadoTexto}>Cargando detalle…</Text>
      </View>
    );
  }

  if (error && !carga) {
    return (
      <View style={styles.estadoError}>
        <MaterialIcons name="error-outline" size={16} color="#dc2626" />
        <Text style={styles.estadoErrorTexto}>{error}</Text>
        {onReintentar ? (
          <TouchableOpacity
            style={[styles.btnSecundario, compacta && styles.pulsableComodo]}
            onPress={onReintentar}
          >
            <Text style={styles.btnSecundarioTexto}>Reintentar</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    );
  }

  if (!carga) {
    return (
      <View style={styles.vacio}>
        <MaterialIcons name="description" size={32} color="#cbd5e1" />
        <Text style={styles.vacioTexto}>{vacioTexto}</Text>
      </View>
    );
  }

  const errores = carga.errores || [];
  const avisos = carga.avisos || [];
  const cuentas = carga.cuentas || [];
  const estado = String(carga.estado || '');
  const hashFichero = String(carga.hashFichero || '').trim();

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.scrollContenido}
      keyboardShouldPersistTaps="handled"
    >
      {mostrarCabecera ? (
        <View style={styles.cabecera}>
          <MaterialIcons name="insert-drive-file" size={16} color="#0ea5e9" />
          <Text style={styles.cabeceraNombre} numberOfLines={2}>
            {String(carga.nombreFichero || '').trim() || 'Extracto sin nombre'}
          </Text>
        </View>
      ) : null}

      <View style={styles.chipsFila}>
        <View style={[styles.chip, estado === 'pendiente_cuenta' ? styles.chipAmbar : styles.chipVerde]}>
          <Text
            style={[
              styles.chipTexto,
              estado === 'pendiente_cuenta' ? styles.chipTextoAmbar : styles.chipTextoVerde,
            ]}
          >
            {etiquetaEstadoCarga(estado)}
          </Text>
        </View>
        <View style={styles.chip}>
          <Text style={styles.chipTexto}>{nombreFormato(carga.formato, formatos)}</Text>
        </View>
        {carga.importadoConSolapamiento ? (
          <View style={[styles.chip, styles.chipAmbar]}>
            <Text style={[styles.chipTexto, styles.chipTextoAmbar]}>Importado con solapamiento</Text>
          </View>
        ) : null}
      </View>

      <View style={[styles.datosGrid, compacta && styles.datosGridCompacto]}>
        <Dato etiqueta="Importado" valor={formatCreadoEn(carga.importadoEn)} />
        <Dato etiqueta="Por" valor={String(carga.importadoPor || '').trim() || '—'} />
        <Dato etiqueta="Tamaño" valor={tamanoLegible(carga.tamanoBytes)} />
        <Dato etiqueta="Codificación" valor={String(carga.codificacion || '').trim() || '—'} />
      </View>

      <View style={styles.contadoresFila}>
        <Contador etiqueta="Leídos" valor={Number(carga.movimientosLeidos) || 0} />
        <Contador etiqueta="Nuevos" valor={Number(carga.movimientosNuevos) || 0} color="#16a34a" />
        <Contador etiqueta="Ya existían" valor={Number(carga.movimientosDuplicados) || 0} color="#64748b" />
        <Contador
          etiqueta="Líneas con error"
          valor={Number(carga.lineasConError) || 0}
          color={(Number(carga.lineasConError) || 0) > 0 ? '#dc2626' : undefined}
        />
        <Contador
          etiqueta="Avisos"
          valor={Number(carga.avisosTotal) || 0}
          color={(Number(carga.avisosTotal) || 0) > 0 ? '#d97706' : undefined}
        />
      </View>

      {urlOriginal ? (
        <TouchableOpacity
          style={[styles.btnDescargar, compacta && styles.pulsableComodo]}
          onPress={() => abrirUrl(urlOriginal)}
          accessibilityLabel="Descargar el fichero original del banco"
        >
          <MaterialIcons name="download" size={16} color="#0369a1" />
          <Text style={styles.btnDescargarTexto}>Descargar el fichero original</Text>
        </TouchableOpacity>
      ) : carga.s3Key ? (
        <Text style={styles.pista}>
          No se ha podido generar el enlace de descarga del fichero original. Inténtalo de nuevo en
          unos minutos.
        </Text>
      ) : null}

      {cuentas.length === 0 ? (
        <Text style={styles.pista}>El extracto no traía ninguna cuenta.</Text>
      ) : (
        <View style={styles.cuentas}>
          <Text style={styles.seccionTitulo}>
            {cuentas.length === 1 ? 'Cuenta del extracto' : `Cuentas del extracto (${cuentas.length})`}
          </Text>
          {cuentas.map((cuenta, idx) => (
            <CuentaCargada
              key={`${cuenta.cuentaRef || cuenta.iban || 'cuenta'}-${idx}`}
              cuenta={cuenta}
              compacta={compacta}
              hashFichero={hashFichero}
              puedeAsignar={puedeAsignar}
              onCargaActualizada={onCargaActualizada}
            />
          ))}
        </View>
      )}

      <BloqueIncidencias
        titulo="Líneas con error"
        icono="error-outline"
        color="#b91c1c"
        fondo="#fef2f2"
        borde="#fecaca"
        incidencias={errores}
        truncadas={Boolean(carga.erroresTruncados)}
        total={Number(carga.lineasConError) || errores.length}
      />
      <BloqueIncidencias
        titulo="Avisos del lector"
        icono="warning-amber"
        color="#b45309"
        fondo="#fffbeb"
        borde="#fde68a"
        incidencias={avisos}
        truncadas={Boolean(carga.avisosTruncados)}
        total={Number(carga.avisosTotal) || avisos.length}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1, minHeight: 0, position: 'relative', zIndex: 0 },
  scrollContenido: { padding: 12, gap: 10 },
  estado: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 14 },
  estadoTexto: { fontSize: 12, color: '#64748b' },
  estadoError: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    margin: 12,
    padding: 10,
    borderRadius: 8,
    backgroundColor: '#fef2f2',
    borderWidth: 1,
    borderColor: '#fecaca',
    flexWrap: 'wrap',
  },
  estadoErrorTexto: { flex: 1, fontSize: 12, color: '#b91c1c', lineHeight: 17 },
  vacio: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8, padding: 24 },
  vacioTexto: { fontSize: 12, color: '#94a3b8', textAlign: 'center' },
  cabecera: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  cabeceraNombre: { flex: 1, fontSize: 13, fontWeight: '700', color: '#334155' },
  chipsFila: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: '#f1f5f9',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  chipVerde: { backgroundColor: '#f0fdf4', borderColor: '#bbf7d0' },
  chipAmbar: { backgroundColor: '#fffbeb', borderColor: '#fde68a' },
  chipTexto: { fontSize: 11, fontWeight: '600', color: '#475569' },
  chipTextoVerde: { color: '#15803d' },
  chipTextoAmbar: { color: '#b45309' },
  datosGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  datosGridCompacto: { gap: 8 },
  contadoresFila: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  btnDescargar: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    paddingVertical: 7,
    paddingHorizontal: 10,
    borderRadius: 8,
    backgroundColor: '#f0f9ff',
    borderWidth: 1,
    borderColor: '#bae6fd',
  },
  btnDescargarTexto: { fontSize: 12, fontWeight: '600', color: '#0369a1' },
  pulsableComodo: { minHeight: MIN_TOUCH, justifyContent: 'center' },
  pista: { fontSize: 11, color: '#94a3b8', lineHeight: 16 },
  seccionTitulo: { fontSize: 12, fontWeight: '700', color: '#334155' },
  cuentas: { gap: 8, position: 'relative', zIndex: 1 },
  btnSecundario: {
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: '#e2e8f0',
    alignItems: 'center',
  },
  btnSecundarioTexto: { fontSize: 12, fontWeight: '600', color: '#475569' },
});
