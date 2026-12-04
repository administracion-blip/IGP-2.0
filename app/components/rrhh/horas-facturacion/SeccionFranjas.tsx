import { View, Text, TouchableOpacity, ActivityIndicator, ScrollView } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { SelectorDesplegable } from '../../SelectorDesplegable';
import type { EstadoHorasFacturacion } from '../../../hooks/useHorasFacturacion';
import { etiquetaDiaSemanaFecha, formatEur, formatFecha, formatHoras } from './modelo';
import { MenuDescargaHoras } from './MenuDescargaHoras';
import { styles } from './estilos';

type Props = Pick<
  EstadoHorasFacturacion,
  | 'from'
  | 'to'
  | 'selectedLocalIds'
  | 'plantillas'
  | 'plantillaFranjasId'
  | 'setPlantillaFranjasId'
  | 'resultadosFranjas'
  | 'etiquetasFranjas'
  | 'progresoFranjas'
  | 'loadingFranjas'
  | 'errorFranjas'
  | 'consultarFranjas'
> & {
  menuAbierto: boolean;
  onAlternarMenu: () => void;
  onExcel: () => void;
  onPdf: () => void;
  onCrearPlantilla: () => void;
};

/** Desglose de horas posibles por franja horaria, día a día. */
export function SeccionFranjas(p: Props) {
  const { resultadosFranjas, loadingFranjas, errorFranjas } = p;
  return (
    <View style={styles.seccionFranjas}>
      <View style={styles.franjasTituloRow}>
        <View style={{ flex: 1, minWidth: 200 }}>
          <Text style={styles.seccionTitulo}>Desglose por franjas, día a día</Text>
          <Text style={styles.seccionSubtitulo}>
            Horas posibles por tramo horario para cada día del rango (Desde/Hasta), por local. Usa la venta comparativa con la misma lógica que Cajas → Objetivos.
          </Text>
        </View>
        {resultadosFranjas && resultadosFranjas.length > 0 ? (
          <MenuDescargaHoras abierto={p.menuAbierto} onAlternar={p.onAlternarMenu} onExcel={p.onExcel} onPdf={p.onPdf} />
        ) : null}
      </View>

      <View style={styles.franjasToolbar}>
        <View style={[styles.filterField, { flex: 1, minWidth: 220, maxWidth: 360 }]}>
          <Text style={styles.filterLabel}>Plantilla de franjas</Text>
          <SelectorDesplegable
            placeholder="Selecciona plantilla…"
            icono="view-timeline"
            tituloLista="Plantilla de franjas"
            iconoLista="view-timeline"
            valorId={p.plantillaFranjasId || null}
            vacioTexto="Aún no hay plantillas de franjas."
            vacioAccion={{
              texto: 'Crear plantilla',
              onPress: p.onCrearPlantilla,
            }}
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
        <TouchableOpacity
          style={[styles.consultarBtn, (loadingFranjas || p.selectedLocalIds.length === 0) && styles.consultarBtnDisabled]}
          onPress={p.consultarFranjas}
          disabled={loadingFranjas || p.selectedLocalIds.length === 0}
          activeOpacity={0.7}
        >
          {loadingFranjas ? (
            <ActivityIndicator size="small" color="#fff" />
          ) : (
            <MaterialIcons name="schedule" size={16} color="#fff" />
          )}
          <Text style={styles.consultarBtnText}>
            {loadingFranjas
              ? p.progresoFranjas
                ? `Calculando… ${p.progresoFranjas.hechas}/${p.progresoFranjas.total}`
                : 'Calculando…'
              : 'Calcular franjas'}
          </Text>
        </TouchableOpacity>
      </View>

      {errorFranjas ? (
        <View style={styles.errorBar}>
          <MaterialIcons name="error-outline" size={16} color="#dc2626" />
          <Text style={styles.errorBarText}>{errorFranjas}</Text>
        </View>
      ) : null}

      {resultadosFranjas && resultadosFranjas.length > 0 ? (
        resultadosFranjas.map((loc) => (
          <View key={loc.localId} style={styles.franjasLocalCard}>
            <View style={styles.franjasLocalHeader}>
              <Text style={styles.franjasLocalNombre}>{loc.nombre}</Text>
              {loc.tieneAgora ? (
                <Text style={styles.franjasLocalMeta}>
                  {formatFecha(p.from)} → {formatFecha(p.to)}
                  {loc.ratioPersonal != null ? ` · ${loc.ratioPersonal}% personal` : ''}
                </Text>
              ) : (
                <Text style={styles.franjasLocalAviso}>{loc.aviso ?? 'Sin datos'}</Text>
              )}
            </View>
            {loc.tieneAgora && loc.dias.length > 0 ? (
              <>
                <ScrollView horizontal showsHorizontalScrollIndicator>
                  <View>
                    <View style={styles.tableHeader}>
                      <View style={[styles.cellHeader, { width: 130 }]}><Text style={styles.cellHeaderText}>Día</Text></View>
                      {p.etiquetasFranjas.map((et) => (
                        <View key={et} style={[styles.cellHeader, { width: 110 }]}>
                          <Text style={styles.cellHeaderText} numberOfLines={2}>{et}</Text>
                        </View>
                      ))}
                      <View style={[styles.cellHeader, { width: 90 }]}><Text style={styles.cellHeaderText}>Total día</Text></View>
                    </View>
                    {loc.dias.map((d, idx) => (
                      <View key={d.fecha} style={[styles.row, { backgroundColor: idx % 2 === 0 ? '#fff' : '#f8fafc' }]}>
                        <View style={[styles.cell, { width: 130, alignItems: 'flex-start' }]}>
                          <Text style={styles.cellTextNombre}>{etiquetaDiaSemanaFecha(d.fecha)}</Text>
                        </View>
                        {d.celdas.map((c, ci) => (
                          <View key={ci} style={[styles.cell, { width: 110 }]}>
                            <Text style={[styles.cellText, styles.cellStrong]}>{formatHoras(c.horasPosibles)}</Text>
                            <Text style={styles.cellSubComp}>{formatEur(c.comparativa)}</Text>
                          </View>
                        ))}
                        <View style={[styles.cell, { width: 90 }]}>
                          <Text style={[styles.cellText, styles.cellStrong]}>{formatHoras(d.totalHorasPosibles)}</Text>
                        </View>
                      </View>
                    ))}
                  </View>
                </ScrollView>
                {loc.aviso ? <Text style={styles.franjasLocalAviso}>{loc.aviso}</Text> : null}
                <Text style={styles.franjasCeldaLeyenda}>En cada celda: horas posibles (arriba) y venta comparativa de esa franja (abajo).</Text>
              </>
            ) : loc.tieneAgora ? (
              <Text style={styles.franjasHint}>Sin datos para este local en el rango.</Text>
            ) : null}
          </View>
        ))
      ) : !loadingFranjas && !errorFranjas ? (
        <Text style={styles.franjasHint}>
          Elige locales y rango arriba, una plantilla de franjas y pulsa «Calcular franjas».
        </Text>
      ) : null}

      <Text style={styles.ayudaText}>
        Horas posibles por franja = (comparativa de la franja × ratio personal %) ÷ (€/hora del local). Usa los mismos ratios que el resumen por periodo. Máx. 31 días por consulta.
      </Text>
    </View>
  );
}
