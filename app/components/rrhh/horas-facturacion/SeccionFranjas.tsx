import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useBreakpoint } from '../../../hooks/useBreakpoint';
import type { EstadoHorasFacturacion } from '../../../hooks/useHorasFacturacion';
import { colors, escalaFranjas, fontSizes, radius, statusColors, SPACING } from '../../../constants/theme';
import { SelectorDesplegable } from '../../SelectorDesplegable';
import { Boton } from '../../ui/Boton';
import { EstadoVacio } from '../../ui/EstadoVacio';
import { MenuDescarga } from '../../ui/MenuDescarga';
import { Tarjeta } from '../../ui/Tarjeta';
import { FranjasLocalMovil } from './FranjasLocalMovil';
import { MensajeHoras } from './MensajeHoras';
import {
  etiquetaDiaSemanaFecha,
  fmtEur,
  fmtHoras,
  formatFecha,
  maximoHorasFranjas,
  tonoCalor,
  type ResultadoFranjasLocal,
} from './modelo';

const TODOS = 'todos';
const ANCHO_DIA = 112;
const ANCHO_FRANJA = 100;
const ANCHO_TOTAL = 100;

type Props = Pick<
  EstadoHorasFacturacion,
  | 'localById'
  | 'selectedLocalIds'
  | 'plantillas'
  | 'plantillaFranjasId'
  | 'setPlantillaFranjasId'
  | 'resultadosFranjas'
  | 'etiquetasFranjas'
  | 'rangoFranjas'
  | 'localFranjasSel'
  | 'setLocalFranjasSel'
  | 'franjasDesactualizadas'
  | 'progresoFranjas'
  | 'loadingFranjas'
  | 'errorFranjas'
  | 'errorFranjasReintentable'
  | 'consultarFranjas'
> & {
  menuAbierto: boolean;
  onAlternarMenu: () => void;
  onExcel: () => void;
  onPdf: () => void;
  onCrearPlantilla: () => void;
};

/** Horas posibles por franja horaria, día a día, con celdas más oscuras cuanto más horas. */
export function SeccionFranjas(p: Props) {
  const { isPhone } = useBreakpoint();
  const { resultadosFranjas, loadingFranjas, errorFranjas } = p;
  const hayResultados = !!resultadosFranjas && resultadosFranjas.length > 0;

  const opcionesLocal = [
    { id: TODOS, titulo: 'Todos los locales', icono: 'store' as const },
    ...(resultadosFranjas
      ? resultadosFranjas.map((l) => ({ id: l.localId, titulo: l.nombre, icono: 'store' as const }))
      : p.selectedLocalIds.map((id) => ({
          id,
          titulo: p.localById.get(id)?.nombre || id,
          icono: 'store' as const,
        }))),
  ];
  const seleccionado = opcionesLocal.some((o) => o.id === p.localFranjasSel) ? p.localFranjasSel : TODOS;
  const visibles = hayResultados
    ? (seleccionado === TODOS ? resultadosFranjas : resultadosFranjas.filter((l) => l.localId === seleccionado))
    : [];

  const etiquetaBoton = loadingFranjas
    ? (p.progresoFranjas ? `Calculando… ${p.progresoFranjas.hechas}/${p.progresoFranjas.total}` : 'Calculando…')
    : 'Calcular franjas';

  return (
    <Tarjeta elevada style={styles.tarjeta}>
      <View style={styles.titulos}>
        <View style={styles.titulosTexto}>
          <Text style={styles.titulo} accessibilityRole="header">Horas posibles por franja, día a día</Text>
          <Text style={styles.explicacion}>
            Cuántas horas de personal caben en cada tramo del día, según lo que se vendió ese mismo día el año pasado. Máximo 31 días por consulta.
          </Text>
        </View>
        {hayResultados ? (
          <MenuDescarga
            abierto={p.menuAbierto}
            onAlternar={p.onAlternarMenu}
            soloIcono={isPhone}
            titulo={isPhone ? 'Descargar franjas' : undefined}
            items={[
              { id: 'excel', titulo: 'Excel (.xlsx)', icono: 'grid-on', colorIcono: statusColors.success.text, onPress: p.onExcel },
              { id: 'pdf', titulo: 'PDF (.pdf)', icono: 'picture-as-pdf', colorIcono: colors.danger, onPress: p.onPdf },
            ]}
          />
        ) : null}
      </View>

      <View style={styles.barra}>
        <View style={[styles.selector, isPhone && styles.selectorMovil]}>
          <SelectorDesplegable
            label="Local"
            placeholder="Todos los locales"
            icono="store"
            tituloLista="Local de las franjas"
            iconoLista="store"
            valorId={seleccionado}
            opciones={opcionesLocal}
            onSeleccionar={p.setLocalFranjasSel}
            disabled={!hayResultados}
          />
        </View>
        <View style={[styles.selector, isPhone && styles.selectorMovil]}>
          <SelectorDesplegable
            label="Plantilla de franjas"
            placeholder="Elige una plantilla"
            icono="view-timeline"
            tituloLista="Plantilla de franjas"
            iconoLista="view-timeline"
            valorId={p.plantillaFranjasId || null}
            vacioTexto="Aún no hay plantillas de franjas."
            vacioAccion={{ texto: 'Crear plantilla', onPress: p.onCrearPlantilla }}
            opciones={p.plantillas.map((pl) => {
              const preview = pl.franjas.slice(0, 3).map((f) => `${f.desde}–${f.hasta}`).join(' · ');
              return {
                id: pl.plantillaId,
                titulo: pl.nombre,
                subtitulo: `${pl.franjas.length} ${pl.franjas.length === 1 ? 'franja' : 'franjas'}${preview ? ` · ${preview}${pl.franjas.length > 3 ? '…' : ''}` : ''}`,
                icono: 'schedule' as const,
              };
            })}
            onSeleccionar={p.setPlantillaFranjasId}
          />
        </View>
        <Boton
          titulo={etiquetaBoton}
          variante="secundario"
          anchoCompleto={isPhone}
          onPress={p.consultarFranjas}
          disabled={loadingFranjas || p.selectedLocalIds.length === 0}
          icono={loadingFranjas ? <ActivityIndicator size="small" color={colors.textStrong} /> : undefined}
        />
      </View>

      {errorFranjas ? (
        <MensajeHoras
          tono="danger"
          accion={p.errorFranjasReintentable ? { titulo: 'Reintentar', onPress: p.consultarFranjas } : undefined}
        >
          {errorFranjas}
        </MensajeHoras>
      ) : null}
      {hayResultados && p.franjasDesactualizadas ? (
        <MensajeHoras tono="info">Vuelve a calcular las franjas para aplicar el cambio.</MensajeHoras>
      ) : null}

      {hayResultados ? (
        <>
          {visibles.map((loc) => (
            isPhone
              ? <FranjasLocalMovil key={loc.localId} loc={loc} etiquetas={p.etiquetasFranjas} rango={p.rangoFranjas} />
              : <TablaFranjasLocal key={loc.localId} loc={loc} etiquetas={p.etiquetasFranjas} rango={p.rangoFranjas} />
          ))}
          <Text style={styles.leyenda}>
            En cada celda: horas posibles (arriba) y venta del año pasado de esa franja (abajo). Cuanto más oscura la celda, más horas.
          </Text>
        </>
      ) : !loadingFranjas && !errorFranjas ? (
        <EstadoVacio icon="view-timeline" mensaje="Elige locales y fechas arriba, una plantilla de franjas y pulsa «Calcular franjas»." />
      ) : null}
    </Tarjeta>
  );
}

function TablaFranjasLocal({
  loc,
  etiquetas,
  rango,
}: {
  loc: ResultadoFranjasLocal;
  etiquetas: string[];
  rango: { from: string; to: string } | null;
}) {
  const maximo = maximoHorasFranjas(loc);
  const anchoMinimo = ANCHO_DIA + etiquetas.length * ANCHO_FRANJA + ANCHO_TOTAL;

  return (
    <View style={styles.local}>
      <View style={styles.localCabecera}>
        <Text style={styles.localNombre}>{loc.nombre}</Text>
        {loc.tieneAgora ? (
          <Text style={styles.localMeta}>
            {rango ? `${formatFecha(rango.from)} – ${formatFecha(rango.to)}` : ''}
            {loc.ratioPersonal != null ? ` · ${loc.ratioPersonal} % personal` : ''}
          </Text>
        ) : null}
      </View>

      {!loc.tieneAgora ? (
        <Text style={styles.localAviso}>{loc.aviso ?? 'Sin datos'}</Text>
      ) : loc.dias.length === 0 ? (
        <Text style={styles.pista}>Sin datos para este local en el rango.</Text>
      ) : (
        <>
          <ScrollView horizontal showsHorizontalScrollIndicator contentContainerStyle={{ flexGrow: 1, minWidth: anchoMinimo }}>
            <View style={[styles.tabla, { minWidth: anchoMinimo }]}>
              <View style={styles.filaCabecera}>
                <View style={[styles.celdaDia, styles.celdaCab]}><Text style={styles.cabTexto}>Día</Text></View>
                {etiquetas.map((et) => (
                  <View key={et} style={[styles.celdaFranja, styles.celdaCab]}>
                    <Text style={[styles.cabTexto, styles.centro]} numberOfLines={2}>{et}</Text>
                  </View>
                ))}
                <View style={[styles.celdaTotal, styles.celdaCab]}>
                  <Text style={[styles.cabTexto, styles.derecha]}>Total día</Text>
                </View>
              </View>
              {loc.dias.map((d) => (
                <View key={d.fecha} style={styles.fila}>
                  <View style={styles.celdaDia}>
                    <Text style={styles.dia}>{etiquetaDiaSemanaFecha(d.fecha)}</Text>
                  </View>
                  {d.celdas.map((c, i) => {
                    const tono = tonoCalor(c.horasPosibles, maximo);
                    return (
                      <View
                        key={i}
                        style={[styles.celdaFranja, tono !== 'ninguno' && { backgroundColor: escalaFranjas[tono] }]}
                      >
                        <Text style={styles.horas}>{fmtHoras(c.horasPosibles)}</Text>
                        <Text style={styles.venta}>{fmtEur(c.comparativa)}</Text>
                      </View>
                    );
                  })}
                  <View style={styles.celdaTotal}>
                    <Text style={styles.totalDia}>{fmtHoras(d.totalHorasPosibles)}</Text>
                  </View>
                </View>
              ))}
            </View>
          </ScrollView>
          {loc.aviso ? (
            <View style={styles.localAvisoFila}>
              <MaterialIcons name="warning-amber" size={16} color={statusColors.warning.text} />
              <Text style={styles.localAviso}>{loc.aviso}</Text>
            </View>
          ) : null}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  tarjeta: { gap: SPACING.md, position: 'relative', zIndex: 100 },
  // Ancla del menú «Descargar»: por encima de los selectores y tablas que van debajo.
  titulos: { position: 'relative', zIndex: 20, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', justifyContent: 'space-between', gap: SPACING.md },
  titulosTexto: { flex: 1, minWidth: 220, gap: SPACING.xs },
  titulo: { fontSize: fontSizes[16], fontWeight: '700', color: colors.textStrong },
  explicacion: { fontSize: fontSizes[13], color: colors.textSecondary, lineHeight: 18 },
  barra: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', gap: SPACING.md },
  selector: { flexGrow: 1, flexBasis: 220, minWidth: 200, maxWidth: 360 },
  selectorMovil: { flexBasis: '100%', maxWidth: '100%', minWidth: 0 },
  pista: { fontSize: fontSizes[13], color: colors.textSecondary, paddingVertical: SPACING.sm },
  leyenda: { fontSize: fontSizes[12], color: colors.textSecondary },
  local: { gap: SPACING.sm },
  localCabecera: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', gap: SPACING.sm },
  localNombre: { fontSize: fontSizes[14], fontWeight: '700', color: colors.textStrong },
  localMeta: { fontSize: fontSizes[12], color: colors.textSecondary, fontVariant: ['tabular-nums'] },
  localAvisoFila: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs },
  localAviso: { fontSize: fontSizes[13], color: statusColors.warning.text },
  tabla: { flexGrow: 1, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, overflow: 'hidden' },
  filaCabecera: { flexDirection: 'row', backgroundColor: colors.bg, borderBottomWidth: 1, borderBottomColor: colors.border },
  fila: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: colors.border },
  celdaCab: { paddingVertical: SPACING.sm, justifyContent: 'center' },
  celdaDia: { width: ANCHO_DIA, paddingHorizontal: SPACING.sm, paddingVertical: SPACING.sm, justifyContent: 'center' },
  celdaFranja: {
    flexGrow: 1,
    flexBasis: ANCHO_FRANJA,
    minWidth: ANCHO_FRANJA,
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.sm,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  celdaTotal: {
    width: ANCHO_TOTAL,
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.sm,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  cabTexto: { fontSize: fontSizes[12], fontWeight: '700', color: colors.textSecondary },
  centro: { textAlign: 'center' },
  derecha: { textAlign: 'right' },
  dia: { fontSize: fontSizes[13], fontWeight: '600', color: colors.textStrong },
  horas: { fontSize: fontSizes[14], fontWeight: '600', color: colors.textStrong, fontVariant: ['tabular-nums'] },
  venta: { fontSize: fontSizes[12], color: colors.textSecondary, fontVariant: ['tabular-nums'] },
  totalDia: { fontSize: fontSizes[14], fontWeight: '700', color: colors.textStrong, fontVariant: ['tabular-nums'] },
});
