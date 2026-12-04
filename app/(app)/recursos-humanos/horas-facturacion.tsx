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
 *  - estado y cálculos: `useHorasFacturacion`;
 *  - descargas Excel/PDF: `useExportesHorasFacturacion`;
 *  - bloques visuales: `app/components/rrhh/horas-facturacion/`.
 */
import { useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { useHorasFacturacion } from '../../hooks/useHorasFacturacion';
import { useExportesHorasFacturacion } from '../../hooks/useExportesHorasFacturacion';
import { colors, fontSizes, SPACING, statusColors } from '../../constants/theme';
import { BarraFijaInferior } from '../../components/ui/BarraFijaInferior';
import { Boton } from '../../components/ui/Boton';
import { SelectorSegmentado } from '../../components/ui/SelectorSegmentado';
import { CabeceraHoras } from '../../components/rrhh/horas-facturacion/CabeceraHoras';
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

export default function HorasFacturacionScreen() {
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
      <View style={styles.centro}>
        <ActivityIndicator size="large" color={colors.accent} />
        <Text style={styles.centroTexto}>Cargando locales…</Text>
      </View>
    );
  }

  if (h.localesError) {
    return (
      <View style={styles.centro}>
        <MaterialIcons name="error-outline" size={48} color={statusColors.danger.text} />
        <Text style={styles.centroError}>{h.localesError}</Text>
      </View>
    );
  }

  const { resultados, resumenTotal, rangoCalculado } = h;
  const irALocales = () => router.push('/locales' as never);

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
      sinResultados={!resultados || resultados.length === 0}
    />
  );

  if (isPhone) {
    const calcular = async () => {
      // «Calcular» da el cálculo por periodo: se muestra en la pestaña Locales.
      setSegmento((s) => (s === 'franjas' ? 'locales' : s));
      await h.consultar();
    };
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

          {h.error ? <MensajeHoras tono="danger">{h.error}</MensajeHoras> : null}

          {resultados && resumenTotal && rangoCalculado ? (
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

          {segmento === 'locales' ? (
            resultados && resumenTotal ? (
              <ListaLocalesMovil
                filas={h.filasLocales}
                totales={h.totalesTabla}
                resumen={resumenTotal}
                ratios={h.ratios}
                importeDefecto={h.importeDefecto}
                onGuardarRatio={h.guardarRatio}
                avisoGuardado={h.avisoGuardadoRatio}
              />
            ) : (
              <Text style={styles.pista}>Elige locales y fechas y pulsa «Calcular».</Text>
            )
          ) : null}

          {segmento === 'agrupaciones' ? (
            resultados && h.gruposVisibles.length > 0 ? (
              <TarjetasAgrupaciones grupos={h.gruposVisibles} sinTitulo />
            ) : (
              <Text style={styles.pista}>
                {resultados ? 'No hay agrupaciones con los locales elegidos.' : 'Elige locales y fechas y pulsa «Calcular».'}
              </Text>
            )
          ) : null}

          {segmento === 'franjas' ? franjas : null}
        </ScrollView>

        <BarraFijaInferior>
          <Boton
            titulo="Calcular"
            anchoCompleto
            onPress={calcular}
            disabled={h.loading || h.selectedLocalIds.length === 0}
            cargando={h.loading}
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

      {h.error ? <MensajeHoras tono="danger">{h.error}</MensajeHoras> : null}

      {resultados && resumenTotal && rangoCalculado ? (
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
      ) : null}

      {franjas}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  // Fondo propio: sin él se ve el gris por defecto de React Navigation, no colors.bg.
  pantalla: { flex: 1, backgroundColor: colors.bg },
  pagina: { padding: SPACING.lg, gap: SPACING.lg, paddingBottom: SPACING.xl * 2 },
  paginaMovil: { padding: SPACING.md, gap: SPACING.md, paddingBottom: SPACING.xl },
  pista: { fontSize: fontSizes[14], color: colors.textSecondary, textAlign: 'center', paddingVertical: SPACING.lg },
  // Por encima de los filtros: el menú «Descargar» se abre sobre ellos.
  cabecera: { position: 'relative', zIndex: 300 },
  centro: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: SPACING.md },
  centroTexto: { fontSize: 13, color: colors.textSecondary },
  centroError: { fontSize: 13, color: statusColors.danger.text, textAlign: 'center' },
});
