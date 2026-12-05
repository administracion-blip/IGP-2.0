import { View, Text, ScrollView, Pressable, StyleSheet } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useBreakpoint } from '../../../hooks/useBreakpoint';
import type { ControlExcepcionesModel } from '../../../hooks/useControlExcepciones';
import { colors, fontSizes, radius, SPACING, MIN_TOUCH } from '../../../constants/theme';
import { Tarjeta } from '../../ui/Tarjeta';
import { Boton } from '../../ui/Boton';
import { EstadoVacio } from '../../ui/EstadoVacio';
import { Skeleton } from '../../ui/Skeleton';
import { styles } from './estilos';
import { CabeceraTablaUsuarios, FilasTablaUsuarios } from './TablaUsuariosExcepciones';
import { CabeceraTablaDetalle, FilasTablaDetalle } from './TablaDetalleExcepciones';
import { PAGE_SIZE, PAGE_SIZE_GRUPOS } from './modelo';
import { TarjetasExcepciones } from './TarjetasExcepciones';

function EsqueletoResultados({ tarjetas }: { tarjetas: boolean }) {
  const altos = tarjetas ? [88, 88, 88, 88] : [36, 44, 44, 44, 44, 44, 44, 44];
  return (
    <View style={stylesTarjeta.esqueleto} accessibilityLabel="Cargando excepciones">
      {altos.map((alto, i) => (
        <Skeleton key={i} alto={alto} radio={tarjetas ? radius.lg : radius.md} />
      ))}
    </View>
  );
}

function VacioResultados({ model, onCambiarFiltros }: { model: ControlExcepcionesModel; onCambiarFiltros: () => void }) {
  const { rows, consultedFrom } = model;
  if (rows.length === 0 && consultedFrom) {
    return (
      <EstadoVacio
        icon="event-busy"
        mensaje="No hay excepciones en estas fechas y locales"
        accion={<Boton titulo="Cambiar filtros" variante="secundario" onPress={onCambiarFiltros} />}
      />
    );
  }
  if (rows.length === 0) {
    return <EstadoVacio icon="event-busy" mensaje="Consulta un rango para ver las excepciones" />;
  }
  return <EstadoVacio icon="search-off" mensaje="Ningún resultado con el filtro actual" />;
}

export function ResultadosExcepciones({
  model,
  onCambiarFiltros,
}: {
  model: ControlExcepcionesModel;
  onCambiarFiltros: () => void;
}) {
  const { isPhone } = useBreakpoint();
  const {
    error, loading, rows, onConsultar, agrupar,
    grupos, sortedRows, paginatedGrupos, paginatedList,
    effectivePageGrupos, setCurrentPageGrupos, totalPagesGrupos,
    effectivePage, setCurrentPage, totalPages,
  } = model;

  const total = agrupar ? grupos.length : sortedRows.length;
  const pagina = agrupar ? effectivePageGrupos : effectivePage;
  const paginas = agrupar ? totalPagesGrupos : totalPages;
  const tamano = agrupar ? PAGE_SIZE_GRUPOS : PAGE_SIZE;
  const desde = total === 0 ? 0 : (pagina - 1) * tamano + 1;
  const hasta = Math.min(pagina * tamano, total);
  const ir = agrupar ? setCurrentPageGrupos : setCurrentPage;
  const listaVacia = agrupar ? paginatedGrupos.length === 0 : paginatedList.length === 0;
  const aviso = error ? (
    <EstadoVacio
      icon="error-outline"
      mensaje={error}
      accion={<Boton titulo="Reintentar" variante="secundario" onPress={onConsultar} disabled={loading} />}
    />
  ) : loading && rows.length === 0 ? (
    <EsqueletoResultados tarjetas={isPhone} />
  ) : listaVacia ? (
    <VacioResultados model={model} onCambiarFiltros={onCambiarFiltros} />
  ) : null;

  const paginacion = total > 0 && !error ? (
    <View style={stylesTarjeta.paginacion}>
      <Text style={stylesTarjeta.rango}>Mostrando {desde}–{hasta} de {total}</Text>
      <View style={stylesTarjeta.botones}>
        <Pressable
          style={stylesTarjeta.pagina}
          onPress={() => ir((p) => Math.max(1, p - 1))}
          disabled={pagina <= 1}
          accessibilityLabel="Página anterior"
        >
          <MaterialIcons name="chevron-left" size={22} color={pagina <= 1 ? colors.textMuted : colors.textPrimary} />
          <Text style={[stylesTarjeta.paginaTexto, pagina <= 1 && stylesTarjeta.paginaOff]}>Anterior</Text>
        </Pressable>
        <Pressable
          style={stylesTarjeta.pagina}
          onPress={() => ir((p) => Math.min(paginas, p + 1))}
          disabled={pagina >= paginas}
          accessibilityLabel="Página siguiente"
        >
          <Text style={[stylesTarjeta.paginaTexto, pagina >= paginas && stylesTarjeta.paginaOff]}>Siguiente</Text>
          <MaterialIcons name="chevron-right" size={22} color={pagina >= paginas ? colors.textMuted : colors.textPrimary} />
        </Pressable>
      </View>
    </View>
  ) : null;

  if (isPhone) {
    return (
      <View style={stylesTarjeta.movil}>
        {aviso ?? (
          <ScrollView style={stylesTarjeta.movilScroll} contentContainerStyle={stylesTarjeta.movilCuerpo}>
            <TarjetasExcepciones model={model} />
          </ScrollView>
        )}
        {paginacion}
      </View>
    );
  }

  return (
    <Tarjeta style={stylesTarjeta.tarjeta}>
      {aviso ?? (
        <ScrollView horizontal style={styles.tableScroll} contentContainerStyle={stylesTarjeta.scroll} showsHorizontalScrollIndicator>
          <View style={[styles.tableWrapper, stylesTarjeta.tabla, { minWidth: 1360 }]}>
            {agrupar ? <CabeceraTablaUsuarios /> : <CabeceraTablaDetalle model={model} />}
            <ScrollView style={styles.tableInner} showsVerticalScrollIndicator>
              <View style={styles.table}>
                {agrupar ? <FilasTablaUsuarios model={model} /> : <FilasTablaDetalle model={model} />}
              </View>
            </ScrollView>
          </View>
        </ScrollView>
      )}
      {paginacion}
    </Tarjeta>
  );
}

const stylesTarjeta = StyleSheet.create({
  tarjeta: { flex: 1, minHeight: 240, padding: SPACING.sm, gap: SPACING.sm },
  scroll: { flexGrow: 1 },
  tabla: { flexGrow: 1, flex: 1 },
  paginacion: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
    flexWrap: 'wrap',
  },
  rango: { fontSize: fontSizes[13], color: colors.textSecondary, fontVariant: ['tabular-nums'] },
  botones: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  pagina: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: MIN_TOUCH,
    paddingHorizontal: SPACING.sm,
  },
  paginaTexto: { fontSize: fontSizes[14], color: colors.textPrimary, fontWeight: '600' },
  paginaOff: { color: colors.textMuted },
  esqueleto: { gap: SPACING.sm, paddingVertical: SPACING.sm },
  movil: { flex: 1, minHeight: 0, gap: SPACING.sm },
  movilScroll: { flex: 1 },
  movilCuerpo: { gap: SPACING.sm, paddingBottom: SPACING.lg },
});
