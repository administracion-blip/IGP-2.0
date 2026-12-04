import { View, Text } from 'react-native';
import type { AcumuladoHoras } from './modelo';
import { formatEur, formatHoras } from './modelo';
import { DeltaBadge, Metric } from './celdasHoras';
import { styles } from './estilos';

export type GrupoHoras = AcumuladoHoras & {
  id: string;
  nombre: string;
  color: string;
  nLocales: number;
};

type Props = {
  grupos: GrupoHoras[];
};

/** Una tarjeta por agrupación con sus cifras sumadas. */
export function TarjetasAgrupaciones({ grupos }: Props) {
  if (grupos.length === 0) return null;
  return (
    <View style={styles.seccion}>
      <Text style={styles.seccionTitulo}>Agrupaciones</Text>
      {grupos.map((g) => {
        const delta = g.horasPosibles != null && g.horasCuadradas != null ? g.horasPosibles - g.horasCuadradas : null;
        return (
          <View key={g.id} style={[styles.grupoCard, { borderLeftColor: g.color }]}>
            <View style={styles.grupoHeader}>
              <Text style={styles.grupoNombre}>{g.nombre}</Text>
              <Text style={styles.grupoMeta}>{g.nLocales} local{g.nLocales !== 1 ? 'es' : ''}</Text>
            </View>
            <View style={styles.grupoMetricsRow}>
              <Metric label="Comparativa" value={formatEur(g.comparativa)} />
              <Metric label="Real" value={formatEur(g.real)} />
              <Metric label="€ a personal" value={g.importePersonal != null ? formatEur(g.importePersonal) : '—'} />
              <Metric label="Horas posibles" value={formatHoras(g.horasPosibles)} strong />
              <Metric label="Horas cuadradas" value={formatHoras(g.horasCuadradas)} />
              <View style={styles.metric}>
                <Text style={styles.metricLabel}>Δ posibles − cuadradas</Text>
                <DeltaBadge delta={delta} />
              </View>
            </View>
          </View>
        );
      })}
    </View>
  );
}
