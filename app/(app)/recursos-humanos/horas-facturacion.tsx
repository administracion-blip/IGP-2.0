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
import { View, Text, ScrollView, ActivityIndicator } from 'react-native';
import { useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { useHorasFacturacion } from '../../hooks/useHorasFacturacion';
import { useExportesHorasFacturacion } from '../../hooks/useExportesHorasFacturacion';
import { CabeceraHoras } from '../../components/rrhh/horas-facturacion/CabeceraHoras';
import { FiltrosHoras } from '../../components/rrhh/horas-facturacion/FiltrosHoras';
import { BarraResultadosHoras } from '../../components/rrhh/horas-facturacion/BarraResultadosHoras';
import { AvisoSinRatio } from '../../components/rrhh/horas-facturacion/AvisoSinRatio';
import { TarjetasAgrupaciones } from '../../components/rrhh/horas-facturacion/TarjetasAgrupaciones';
import { TablaLocales } from '../../components/rrhh/horas-facturacion/TablaLocales';
import { SeccionFranjas } from '../../components/rrhh/horas-facturacion/SeccionFranjas';
import { styles } from '../../components/rrhh/horas-facturacion/estilos';

export default function HorasFacturacionScreen() {
  const router = useRouter();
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
    from: h.from,
    to: h.to,
  });

  if (h.localesLoading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#0ea5e9" />
        <Text style={styles.loadingText}>Cargando locales…</Text>
      </View>
    );
  }

  if (h.localesError) {
    return (
      <View style={styles.center}>
        <MaterialIcons name="error-outline" size={48} color="#f87171" />
        <Text style={styles.errorText}>{h.localesError}</Text>
      </View>
    );
  }

  const { resultados } = h;

  return (
    <View style={styles.container}>
      <CabeceraHoras onVolver={() => router.back()} />

      <FiltrosHoras
        selectedLocalIds={h.selectedLocalIds}
        selectedSet={h.selectedSet}
        localById={h.localById}
        localesFiltrados={h.localesFiltrados}
        localDropdownOpen={h.localDropdownOpen}
        setLocalDropdownOpen={h.setLocalDropdownOpen}
        localSearch={h.localSearch}
        setLocalSearch={h.setLocalSearch}
        etiquetaLocales={h.etiquetaLocales}
        toggleLocal={h.toggleLocal}
        seleccionarTodosFiltrados={h.seleccionarTodosFiltrados}
        quitarSeleccionFiltrados={h.quitarSeleccionFiltrados}
        toggleAgrupacion={h.toggleAgrupacion}
        agrupaciones={h.agrupaciones}
        from={h.from}
        setFrom={h.setFrom}
        to={h.to}
        setTo={h.setTo}
        loading={h.loading}
        consultar={h.consultar}
      />

      {h.error ? (
        <View style={styles.errorBar}>
          <MaterialIcons name="error-outline" size={16} color="#dc2626" />
          <Text style={styles.errorBarText}>{h.error}</Text>
        </View>
      ) : null}

      <ScrollView style={styles.scroll} contentContainerStyle={{ paddingBottom: 24 }}>
        {resultados ? (
          <>
            <BarraResultadosHoras
              from={h.from}
              to={h.to}
              nLocales={resultados.length}
              menuAbierto={ex.exportMenuOpen}
              onAlternarMenu={() => ex.setExportMenuOpen((o) => !o)}
              onExcel={ex.exportarExcel}
              onPdf={ex.exportarPDF}
            />

            {resultados.some((r) => r.ratioPersonal == null) && (
              <AvisoSinRatio onIrALocales={() => router.push('/locales' as never)} />
            )}

            <TarjetasAgrupaciones grupos={h.gruposVisibles} />

            <TablaLocales
              filas={h.filasLocales}
              totales={h.totalesTabla}
              ratios={h.ratios}
              importeDefecto={h.importeDefecto}
              onGuardarRatio={h.guardarRatio}
            />
          </>
        ) : null}

        <SeccionFranjas
          from={h.from}
          to={h.to}
          selectedLocalIds={h.selectedLocalIds}
          plantillas={h.plantillas}
          plantillaFranjasId={h.plantillaFranjasId}
          setPlantillaFranjasId={h.setPlantillaFranjasId}
          resultadosFranjas={h.resultadosFranjas}
          etiquetasFranjas={h.etiquetasFranjas}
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
      </ScrollView>
    </View>
  );
}
