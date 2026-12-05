/**
 * RRHH — Horas por facturación.
 *
 * Estima las horas de cuadrante "posibles" a partir del facturado comparativa
 * (mismo periodo del año anterior, ajustado por festivos) y un ratio de
 * productividad (€ por hora) configurable por local. Permite agrupar locales y
 * comparar las horas posibles con las horas ya cuadradas (turnos planificados
 * en Factorial HR).
 *
 *   horas_posibles = facturado_comparativa × (ratio personal %) / (€ por hora)
 *
 * La pantalla solo compone bloques:
 *  - permiso `rrhh.horas`: se comprueba antes de cargar nada;
 *  - estado y cálculos: `useHorasFacturacion`;
 *  - descargas Excel/PDF: `useExportesHorasFacturacion`;
 *  - bloques visuales: `app/components/rrhh/horas-facturacion/`.
 */
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuth } from '../../contexts/AuthContext';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { useHorasFacturacion } from '../../hooks/useHorasFacturacion';
import { useExportesHorasFacturacion } from '../../hooks/useExportesHorasFacturacion';
import { colors, fontSizes, MIN_TOUCH, SPACING } from '../../constants/theme';
import { BarraFijaInferior } from '../../components/ui/BarraFijaInferior';
import { Boton } from '../../components/ui/Boton';
import { EstadoVacio } from '../../components/ui/EstadoVacio';
import { SelectorSegmentado } from '../../components/ui/SelectorSegmentado';
import { Skeleton } from '../../components/ui/Skeleton';
import { Tarjeta } from '../../components/ui/Tarjeta';
import { CabeceraHoras } from '../../components/rrhh/horas-facturacion/CabeceraHoras';
import { EsqueletoHoras } from '../../components/rrhh/horas-facturacion/EsqueletoHoras';
import { FiltrosHoras } from '../../components/rrhh/horas-facturacion/FiltrosHoras';
import { FiltrosHorasMovil } from '../../components/rrhh/horas-facturacion/FiltrosHorasMovil';
import { ListaLocalesMovil } from '../../components/rrhh/horas-facturacion/ListaLocalesMovil';
import { BarraResultadosHoras } from '../../components/rrhh/horas-facturacion/BarraResultadosHoras';
import { AvisoSinRatio } from '../../components/rrhh/horas-facturacion/AvisoSinRatio';
import { ResumenHoras } from '../../components/rrhh/horas-facturacion/ResumenHoras';
import { TarjetasAgrupaciones } from '../../components/rrhh/horas-facturacion/TarjetasAgrupaciones';
import { TablaLocales } from '../../components/rrhh/horas-facturacion/TablaLocales';
import { SeccionFranjas } from '../../components/rrhh/horas-facturacion/SeccionFranjas';
import { MensajeHoras } from '../../components/rrhh/horas-facturacion/MensajeHoras';

type Segmento = 'locales' | 'agrupaciones' | 'franjas';

const SEGMENTOS = [
  { id: 'locales', titulo: 'Locales' },
  { id: 'agrupaciones', titulo: 'Agrupaciones' },
  { id: 'franjas', titulo: 'Franjas' },
];

const TEXTO_VACIO = 'Elige locales y fechas y pulsa «Calcular».';
const TEXTO_SIN_LOCALES = 'Elige al menos un local para calcular.';

/** Puerta de la pantalla: sin el permiso `rrhh.horas` no se carga ni se pide nada. */
export default function HorasFacturacionScreen() {
  const { hasPermiso, user, permisosStatus } = useAuth();
  const puedeVer = hasPermiso('rrhh.horas');
  const permisoPendiente = !!user && user.Rol !== 'Administrador' && permisosStatus !== 'loaded';

  if (permisoPendiente) {
    return (
      <View style={styles.simple} accessibilityLabel="Cargando horas por facturación">
        <Skeleton ancho="40%" alto={28} />
        <Skeleton alto={MIN_TOUCH} />
        <Skeleton alto={MIN_TOUCH} />
      </View>
    );
  }

  if (!puedeVer) {
    return (
      <View style={styles.simple}>
        <EstadoVacio icon="lock-outline" mensaje="No tienes permiso para ver esta pantalla." />
      </View>
    );
  }

  return <ContenidoHoras />;
}

function ContenidoHoras() {
  const router = useRouter();
  const { isPhone } = useBreakpoint();
  const [segmento, setSegmento] = useState<Segmento>('locales');
  const h = useHorasFacturacion();
  const ex = useExportesHorasFacturacion({
    resultados: h.resultados,
    filasLocales: h.filasLocales,
    gruposVisibles: h.gruposVisibles,
    totalesTabla: h.totalesTabla,
    resultadosFranjas: h.resultadosFranjas,
    resumenFranjas: h.resumenFranjas,
    etiquetasFranjas: h.etiquetasFranjas,
    franjasUsadas: h.franjasUsadas,
    // Las descargas llevan el rango con el que se calculó, no el que haya ahora en el filtro.
    from: h.rangoCalculado?.from ?? h.from,
    to: h.rangoCalculado?.to ?? h.to,
    fromFranjas: h.rangoFranjas?.from ?? h.from,
    toFranjas: h.rangoFranjas?.to ?? h.to,
  });

  if (h.localesLoading) {
    return (
      <View style={styles.pantalla}>
        <View style={styles.simple}>
          <EsqueletoHoras etiqueta="Cargando locales" conFiltros />
        </View>
      </View>
    );
  }

  if (h.localesError) {
    return (
      <View style={styles.simple}>
        <EstadoVacio
          icon="error-outline"
          mensaje={h.localesError}
          accion={<Boton titulo="Reintentar" onPress={h.reintentarLocales} />}
        />
      </View>
    );
  }

  const { resultados, resumenTotal, rangoCalculado } = h;
  const calculando = h.loading;
  const sinLocales = h.selectedLocalIds.length === 0;
  const irALocales = () => router.push('/locales' as never);
  const hayResultados = !!resultados && !!resumenTotal && !!rangoCalculado;

  const mensajeError = h.error ? (
    <MensajeHoras
      tono="danger"
      accion={h.errorReintentable ? { titulo: 'Reintentar', onPress: h.consultar } : undefined}
    >
      {h.error}
    </MensajeHoras>
  ) : null;

  const franjas = (
    <SeccionFranjas
      localById={h.localById}
      selectedLocalIds={h.selectedLocalIds}
      plantillas={h.plantillas}
      plantillaFranjasId={h.plantillaFranjasId}
      setPlantillaFranjasId={h.setPlantillaFranjasId}
      resultadosFranjas={h.resultadosFranjas}
      etiquetasFranjas={h.etiquetasFranjas}
      rangoFranjas={h.rangoFranjas}
      localFranjasSel={h.localFranjasSel}
      setLocalFranjasSel={h.setLocalFranjasSel}
      franjasDesactualizadas={h.franjasDesactualizadas}
      progresoFranjas={h.progresoFranjas}
      loadingFranjas={h.loadingFranjas}
      errorFranjas={h.errorFranjas}
      errorFranjasReintentable={h.errorFranjasReintentable}
      consultarFranjas={h.consultarFranjas}
      menuAbierto={ex.franjasExportMenuOpen}
      onAlternarMenu={() => ex.setFranjasExportMenuOpen((o) => !o)}
      onExcel={ex.exportarFranjasExcel}
      onPdf={ex.exportarFranjasPDF}
      onCrearPlantilla={() => router.push('/cajas/franjas-horarias' as never)}
    />
  );

  const cabecera = (
    <CabeceraHoras
      onVolver={() => router.back()}
      menuAbierto={ex.exportMenuOpen}
      onAlternarMenu={() => ex.setExportMenuOpen((o) => !o)}
      onExcel={ex.exportarExcel}
      onPdf={ex.exportarPDF}
      sinResultados={!hayResultados}
    />
  );

  if (isPhone) {
    const calcular = async () => {
      // «Calcular» da el cálculo por periodo: se muestra en la pestaña Locales.
      setSegmento((s) => (s === 'franjas' ? 'locales' : s));
      await h.consultar();
    };
    const vacio = !h.error ? <EstadoVacio icon="bar-chart" mensaje={TEXTO_VACIO} /> : null;
    return (
      <View style={styles.pantalla}>
        <ScrollView
          style={styles.pantalla}
          contentContainerStyle={styles.paginaMovil}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.cabecera}>{cabecera}</View>

          <FiltrosHorasMovil
            selectedLocalIds={h.selectedLocalIds}
            selectedSet={h.selectedSet}
            localById={h.localById}
            localesOrdenados={h.localesOrdenados}
            localDropdownOpen={h.localDropdownOpen}
            setLocalDropdownOpen={h.setLocalDropdownOpen}
            resumenLocales={h.resumenLocales}
            toggleLocal={h.toggleLocal}
            seleccionarLocales={h.seleccionarLocales}
            quitarLocales={h.quitarLocales}
            toggleAgrupacion={h.toggleAgrupacion}
            agrupaciones={h.agrupaciones}
            from={h.from}
            setFrom={h.setFrom}
            to={h.to}
            setTo={h.setTo}
            loading={h.loading}
            consultar={calcular}
          />

          {mensajeError}

          {calculando ? (
            <EsqueletoHoras etiqueta="Calculando horas…" />
          ) : hayResultados ? (
            <>
              <BarraResultadosHoras
                from={rangoCalculado.from}
                to={rangoCalculado.to}
                nLocales={resultados.length}
                fechasCambiadas={h.fechasCambiadas}
              />
              <AvisoSinRatio excluidos={resumenTotal.excluidos} onConfigurar={irALocales} />
              <ResumenHoras resumen={resumenTotal} />
            </>
          ) : null}

          <SelectorSegmentado
            tono="neutro"
            accessibilityLabel="Ver por"
            opciones={SEGMENTOS}
            valorId={segmento}
            onCambiar={(id) => setSegmento(id as Segmento)}
          />

          {segmento === 'locales' && !calculando ? (
            hayResultados ? (
              <ListaLocalesMovil
                filas={h.filasLocales}
                totales={h.totalesTabla}
                resumen={resumenTotal}
                ratios={h.ratios}
                importeDefecto={h.importeDefecto}
                onGuardarRatio={h.guardarRatio}
                avisoGuardado={h.avisoGuardadoRatio}
              />
            ) : vacio
          ) : null}

          {segmento === 'agrupaciones' && !calculando ? (
            hayResultados && h.gruposVisibles.length > 0 ? (
              <TarjetasAgrupaciones grupos={h.gruposVisibles} sinTitulo />
            ) : hayResultados ? (
              <EstadoVacio icon="group-work" mensaje="No hay agrupaciones con los locales elegidos." />
            ) : vacio
          ) : null}

          {segmento === 'franjas' ? franjas : null}
        </ScrollView>

        <BarraFijaInferior>
          {sinLocales ? <Text style={styles.ayudaBarra}>{TEXTO_SIN_LOCALES}</Text> : null}
          <Boton
            titulo="Calcular"
            anchoCompleto
            onPress={calcular}
            disabled={calculando || sinLocales}
            cargando={calculando}
          />
        </BarraFijaInferior>
      </View>
    );
  }

  return (
    <ScrollView
      style={styles.pantalla}
      contentContainerStyle={styles.pagina}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.cabecera}>{cabecera}</View>

      <FiltrosHoras
        selectedLocalIds={h.selectedLocalIds}
        selectedSet={h.selectedSet}
        localById={h.localById}
        localesOrdenados={h.localesOrdenados}
        localDropdownOpen={h.localDropdownOpen}
        setLocalDropdownOpen={h.setLocalDropdownOpen}
        resumenLocales={h.resumenLocales}
        toggleLocal={h.toggleLocal}
        seleccionarLocales={h.seleccionarLocales}
        quitarLocales={h.quitarLocales}
        toggleAgrupacion={h.toggleAgrupacion}
        agrupaciones={h.agrupaciones}
        from={h.from}
        setFrom={h.setFrom}
        to={h.to}
        setTo={h.setTo}
        loading={h.loading}
        consultar={h.consultar}
      />

      {mensajeError}

      {calculando ? (
        <EsqueletoHoras etiqueta="Calculando horas…" />
      ) : hayResultados ? (
        <>
          <BarraResultadosHoras
            from={rangoCalculado.from}
            to={rangoCalculado.to}
            nLocales={resultados.length}
            fechasCambiadas={h.fechasCambiadas}
          />

          <AvisoSinRatio excluidos={resumenTotal.excluidos} onConfigurar={irALocales} />

          <ResumenHoras resumen={resumenTotal} />

          <TarjetasAgrupaciones grupos={h.gruposVisibles} />

          <TablaLocales
            filas={h.filasLocales}
            totales={h.totalesTabla}
            resumen={resumenTotal}
            ratios={h.ratios}
            importeDefecto={h.importeDefecto}
            onGuardarRatio={h.guardarRatio}
            avisoGuardado={h.avisoGuardadoRatio}
          />
        </>
      ) : !h.error ? (
        <Tarjeta elevada>
          <EstadoVacio icon="bar-chart" mensaje={TEXTO_VACIO} />
        </Tarjeta>
      ) : null}

      {franjas}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  // Fondo propio: sin él se ve el gris por defecto de React Navigation, no `colors.bg`.
  pantalla: { flex: 1, backgroundColor: colors.bg },
  simple: { flex: 1, backgroundColor: colors.bg, padding: SPACING.lg, gap: SPACING.md },
  pagina: { padding: SPACING.lg, gap: SPACING.lg, paddingBottom: SPACING.xl * 2 },
  paginaMovil: { padding: SPACING.md, gap: SPACING.md, paddingBottom: SPACING.xl },
  // Por encima de los filtros: el menú «Descargar» se abre sobre ellos.
  cabecera: { position: 'relative', zIndex: 300 },
  ayudaBarra: { fontSize: fontSizes[13], color: colors.textSecondary, textAlign: 'center', marginBottom: SPACING.sm },
});
