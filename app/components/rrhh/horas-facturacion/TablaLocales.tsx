import { View, Text, ScrollView } from 'react-native';
import type { AcumuladoHoras, FilaLocalHoras } from './modelo';
import { formatEur, formatHoras } from './modelo';
import { DeltaBadge, RatioInput } from './celdasHoras';
import { styles } from './estilos';

type Props = {
  filas: FilaLocalHoras[];
  /** Total del pie; solo se pinta con más de un local. */
  totales: AcumuladoHoras | null;
  /** € por hora propio de cada local (0 = hereda el importe por defecto). */
  ratios: Record<string, number>;
  importeDefecto: number;
  onGuardarRatio: (localId: string, n: number) => void;
};

/** Tabla «Por local» con el € / hora editable y la fila de total. */
export function TablaLocales({ filas, totales, ratios, importeDefecto, onGuardarRatio }: Props) {
  return (
    <View style={styles.seccion}>
      <Text style={styles.seccionTitulo}>Por local</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator>
        <View>
          <View style={styles.tableHeader}>
            <View style={[styles.cellHeader, { width: 200 }]}><Text style={styles.cellHeaderText}>Local</Text></View>
            <View style={[styles.cellHeader, { width: 120 }]}><Text style={styles.cellHeaderText}>Comparativa</Text></View>
            <View style={[styles.cellHeader, { width: 120 }]}><Text style={styles.cellHeaderText}>Real</Text></View>
            <View style={[styles.cellHeader, { width: 80 }]}><Text style={styles.cellHeaderText}>Ratio pers.</Text></View>
            <View style={[styles.cellHeader, { width: 110 }]}><Text style={styles.cellHeaderText}>€ a personal</Text></View>
            <View style={[styles.cellHeader, { width: 90 }]}><Text style={styles.cellHeaderText}>€ / hora</Text></View>
            <View style={[styles.cellHeader, { width: 110 }]}><Text style={styles.cellHeaderText}>Horas posibles</Text></View>
            <View style={[styles.cellHeader, { width: 110 }]}><Text style={styles.cellHeaderText}>Horas cuadradas</Text></View>
            <View style={[styles.cellHeader, { width: 90 }]}><Text style={styles.cellHeaderText}>Δ</Text></View>
          </View>
          {filas.map((f, idx) => {
            const sinRatio = f.ratioPersonal == null;
            return (
              <View key={f.localId} style={[styles.row, { backgroundColor: idx % 2 === 0 ? '#fff' : '#f8fafc' }]}>
                <View style={[styles.cell, { width: 200, alignItems: 'flex-start' }]}>
                  <Text style={styles.cellTextNombre} numberOfLines={1}>{f.nombre}</Text>
                  {!f.tieneAgora && <Text style={styles.cellSubtext}>sin Ágora</Text>}
                  {!f.tieneFactorial && <Text style={styles.cellSubtext}>sin Factorial</Text>}
                  {sinRatio && <Text style={styles.cellSubtextWarn}>sin ratio personal</Text>}
                </View>
                <View style={[styles.cell, { width: 120 }]}><Text style={styles.cellText}>{formatEur(f.comparativa)}</Text></View>
                <View style={[styles.cell, { width: 120 }]}><Text style={styles.cellText}>{formatEur(f.real)}</Text></View>
                <View style={[styles.cell, { width: 80 }]}><Text style={styles.cellText}>{f.ratioPersonal != null ? `${f.ratioPersonal}%` : '—'}</Text></View>
                <View style={[styles.cell, { width: 110 }]}><Text style={styles.cellText}>{f.importePersonal != null ? formatEur(f.importePersonal) : '—'}</Text></View>
                <View style={[styles.cell, { width: 90 }]}>
                  <RatioInput valor={ratios[f.localId] || 0} defecto={importeDefecto} onCommit={(n) => onGuardarRatio(f.localId, n)} />
                </View>
                <View style={[styles.cell, { width: 110 }]}><Text style={[styles.cellText, styles.cellStrong]}>{formatHoras(f.horasPosibles)}</Text></View>
                <View style={[styles.cell, { width: 110 }]}><Text style={styles.cellText}>{formatHoras(f.horasCuadradas)}</Text></View>
                <View style={[styles.cell, styles.cellDelta]}>
                  <DeltaBadge delta={f.delta} />
                </View>
              </View>
            );
          })}
          {totales && filas.length > 1 && (() => {
            const tDelta = totales.horasPosibles != null && totales.horasCuadradas != null
              ? totales.horasPosibles - totales.horasCuadradas
              : null;
            return (
              <View style={[styles.row, styles.rowTotal]}>
                <View style={[styles.cell, { width: 200, alignItems: 'flex-start' }]}><Text style={styles.cellTotalText}>Total</Text></View>
                <View style={[styles.cell, { width: 120 }]}><Text style={styles.cellTotalText}>{formatEur(totales.comparativa)}</Text></View>
                <View style={[styles.cell, { width: 120 }]}><Text style={styles.cellTotalText}>{formatEur(totales.real)}</Text></View>
                <View style={[styles.cell, { width: 80 }]}><Text style={styles.cellTotalText}>—</Text></View>
                <View style={[styles.cell, { width: 110 }]}><Text style={styles.cellTotalText}>{totales.importePersonal != null ? formatEur(totales.importePersonal) : '—'}</Text></View>
                <View style={[styles.cell, { width: 90 }]}><Text style={styles.cellTotalText}>—</Text></View>
                <View style={[styles.cell, { width: 110 }]}><Text style={styles.cellTotalText}>{formatHoras(totales.horasPosibles)}</Text></View>
                <View style={[styles.cell, { width: 110 }]}><Text style={styles.cellTotalText}>{formatHoras(totales.horasCuadradas)}</Text></View>
                <View style={[styles.cell, styles.cellDelta]}>
                  <DeltaBadge delta={tDelta} />
                </View>
              </View>
            );
          })()}
        </View>
      </ScrollView>
      <Text style={styles.ayudaText}>
        € a personal = facturado comparativa × (Ratio personal % del local). Horas posibles = € a personal ÷ (€ por hora). El € por hora se guarda por local. Δ = horas posibles − horas ya cuadradas.
      </Text>
    </View>
  );
}
