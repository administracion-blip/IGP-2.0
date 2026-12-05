/**
 * Detalle de una carga de extracto bancario: contadores, cuentas del fichero,
 * descuadres contables e incidencias del lector.
 *
 * Lo usan el modal de importación (para el resumen de lo que acaba de subirse) y
 * la vista «Cargas» (para el histórico), así que no asume de dónde vienen los
 * datos ni los pide él: los recibe ya cargados.
 */

import { Linking, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { useAuth } from '../../contexts/AuthContext';
import { colors, fontFamily, fontSizes, radius, SPACING } from '../../constants/theme';
import { formatCreadoEn } from '../../utils/formatFecha';
import { etiquetaEstadoCarga, nombreFormato, tamanoLegible } from '../../lib/banca';
import { Boton } from '../ui/Boton';
import { EstadoVacio } from '../ui/EstadoVacio';
import { Etiqueta } from '../ui/Etiqueta';
import { Skeleton } from '../ui/Skeleton';
import { AvisoBanca } from './AvisoBanca';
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
   * Sin scroll propio ni alto fijo: el detalle crece con su contenido. Para móvil, donde la
   * pantalla ya hace scroll y el detalle se abre dentro de la tarjeta de la carga.
   */
  sinScroll?: boolean;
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
  sinScroll = false,
  onCargaActualizada,
}: Props) {
  const { hasPermiso } = useAuth();
  const { isCompact, shouldStackPanels } = useBreakpoint();
  const compacta = isCompact || shouldStackPanels;
  const puedeAsignar = hasPermiso('empresas.editar') && Boolean(String(carga?.hashFichero || '').trim());

  if (cargando && !carga) {
    return (
      <View style={[styles.panel, sinScroll && styles.panelFlujo]} accessibilityLabel="Cargando el detalle de la carga">
        <View style={styles.esqueleto}>
          <Skeleton ancho="60%" alto={20} />
          <View style={styles.esqueletoFila}>
            <Skeleton ancho={96} alto={24} radio={radius.pill} />
            <Skeleton ancho={72} alto={24} radio={radius.pill} />
          </View>
          <Skeleton alto={56} />
          <Skeleton alto={56} />
          <Skeleton alto={120} />
        </View>
      </View>
    );
  }

  if (error && !carga) {
    return (
      <View style={[styles.panel, sinScroll && styles.panelFlujo]}>
        <View style={styles.errorWrap}>
          <AvisoBanca tono="danger" icono="error-outline" texto={error} accessibilityLiveRegion="polite" />
          {onReintentar ? <Boton titulo="Reintentar" variante="secundario" onPress={onReintentar} /> : null}
        </View>
      </View>
    );
  }

  if (!carga) {
    return (
      <View style={[styles.panel, styles.panelCentrado, sinScroll && styles.panelFlujo]}>
        <EstadoVacio icon="description" mensaje={vacioTexto} />
      </View>
    );
  }

  const errores = carga.errores || [];
  const avisos = carga.avisos || [];
  const cuentas = carga.cuentas || [];
  const estado = String(carga.estado || '');
  const hashFichero = String(carga.hashFichero || '').trim();
  const lineasConError = Number(carga.lineasConError) || 0;
  const avisosTotal = Number(carga.avisosTotal) || 0;

  const Contenedor = sinScroll ? View : ScrollView;
  const propsContenedor = sinScroll
    ? { style: styles.scrollContenido }
    : {
        style: styles.scroll,
        contentContainerStyle: styles.scrollContenido,
        keyboardShouldPersistTaps: 'handled' as const,
      };

  return (
    <View style={[styles.panel, sinScroll && styles.panelFlujo]}>
      <Contenedor {...propsContenedor}>
        {mostrarCabecera ? (
          <View style={styles.cabecera}>
            <MaterialIcons name="insert-drive-file" size={20} color={colors.textSecondary} />
            <Text style={styles.cabeceraNombre} numberOfLines={2}>
              {String(carga.nombreFichero || '').trim() || 'Extracto sin nombre'}
            </Text>
          </View>
        ) : null}

        <View style={styles.chipsFila}>
          <Etiqueta
            texto={etiquetaEstadoCarga(estado)}
            tono={estado === 'pendiente_cuenta' ? 'warning' : 'success'}
            legible
          />
          <Etiqueta texto={nombreFormato(carga.formato, formatos)} tono="neutral" legible />
          {carga.importadoConSolapamiento ? (
            <Etiqueta texto="Importado con solapamiento" tono="warning" legible />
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
          <Contador etiqueta="Nuevos" valor={Number(carga.movimientosNuevos) || 0} tono="success" />
          <Contador etiqueta="Ya existían" valor={Number(carga.movimientosDuplicados) || 0} tono="neutral" />
          <Contador
            etiqueta="Líneas con error"
            valor={lineasConError}
            tono={lineasConError > 0 ? 'danger' : undefined}
          />
          <Contador etiqueta="Avisos" valor={avisosTotal} tono={avisosTotal > 0 ? 'warning' : undefined} />
        </View>

        {urlOriginal ? (
          <View style={compacta ? styles.descargaCompacta : styles.descarga}>
            <Boton
              titulo="Descargar el fichero original"
              variante="secundario"
              onPress={() => abrirUrl(urlOriginal)}
              accessibilityLabel="Descargar el fichero original del banco"
              anchoCompleto={compacta}
              icono={<MaterialIcons name="download" size={18} color={colors.textStrong} />}
            />
          </View>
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
          tono="danger"
          incidencias={errores}
          truncadas={Boolean(carga.erroresTruncados)}
          total={lineasConError || errores.length}
        />
        <BloqueIncidencias
          titulo="Avisos del lector"
          icono="warning-amber"
          tono="warning"
          incidencias={avisos}
          truncadas={Boolean(carga.avisosTruncados)}
          total={avisosTotal || avisos.length}
        />
      </Contenedor>
    </View>
  );
}

const styles = StyleSheet.create({
  /** Tarjeta del panel: marco suave igual que el de la tabla de al lado. */
  panel: {
    flex: 1,
    minHeight: 0,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    overflow: 'hidden',
  },
  panelCentrado: { justifyContent: 'center' },
  /** Sin alto propio: lo da el contenido. */
  panelFlujo: { flex: 0, flexGrow: 0, flexShrink: 0, flexBasis: 'auto' },
  scroll: { flex: 1, minHeight: 0, position: 'relative', zIndex: 0 },
  scrollContenido: { padding: SPACING.lg, gap: SPACING.lg },
  esqueleto: { padding: SPACING.lg, gap: SPACING.md },
  esqueletoFila: { flexDirection: 'row', gap: SPACING.sm },
  errorWrap: { padding: SPACING.lg, gap: SPACING.md, alignItems: 'flex-start' },
  cabecera: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  cabeceraNombre: {
    flex: 1,
    fontFamily: fontFamily.semibold,
    fontSize: fontSizes[16],
    fontWeight: '600',
    color: colors.textStrong,
  },
  chipsFila: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
  datosGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.lg },
  datosGridCompacto: { gap: SPACING.md },
  contadoresFila: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.lg,
    padding: SPACING.md,
    borderRadius: radius.md,
    backgroundColor: colors.bg,
  },
  descarga: { alignSelf: 'flex-start', maxWidth: '100%' },
  descargaCompacta: { alignSelf: 'stretch' },
  pista: { fontSize: fontSizes[12], color: colors.textSecondary, lineHeight: 18 },
  seccionTitulo: {
    fontFamily: fontFamily.semibold,
    fontSize: fontSizes[14],
    fontWeight: '600',
    color: colors.textStrong,
  },
  cuentas: { gap: SPACING.md, position: 'relative', zIndex: 1 },
});
