/**
 * Piezas pequeñas del detalle de una carga de extracto: contador, dato y bloque de
 * incidencias (líneas con error o avisos del lector).
 */

import { StyleSheet, Text, View } from 'react-native';
import { colors, fontFamily, fontSizes, statusColors, SPACING } from '../../constants/theme';
import type { IncidenciaCarga } from '../../types/banca';
import { AvisoBanca } from './AvisoBanca';

type TonoContador = 'neutral' | 'success' | 'warning' | 'danger';

/** Cifra grande con su etiqueta debajo. Sin tono, la cifra va en el color de texto fuerte. */
export function Contador({ etiqueta, valor, tono }: { etiqueta: string; valor: number; tono?: TonoContador }) {
  return (
    <View style={styles.contador}>
      <Text style={[styles.contadorValor, tono ? { color: statusColors[tono].text } : null]}>{valor}</Text>
      <Text style={styles.contadorEtiqueta}>{etiqueta}</Text>
    </View>
  );
}

export function Dato({ etiqueta, valor }: { etiqueta: string; valor: string }) {
  return (
    <View style={styles.dato}>
      <Text style={styles.datoEtiqueta}>{etiqueta}</Text>
      <Text style={styles.datoValor}>{valor}</Text>
    </View>
  );
}

function textoIncidencia(incidencia: IncidenciaCarga): string {
  const linea = Number(incidencia.linea) || 0;
  const tipo = String(incidencia.tipo || '').trim();
  const motivo = String(incidencia.motivo || '').trim() || 'Sin detalle';
  const prefijo = [linea ? `Línea ${linea}` : '', tipo ? `registro ${tipo}` : '']
    .filter(Boolean)
    .join(' · ');
  return prefijo ? `${prefijo} — ${motivo}` : motivo;
}

export function BloqueIncidencias({
  titulo,
  icono,
  tono,
  incidencias,
  truncadas,
  total,
}: {
  titulo: string;
  icono: 'error-outline' | 'warning-amber';
  tono: 'danger' | 'warning';
  incidencias: IncidenciaCarga[];
  truncadas: boolean;
  total: number;
}) {
  if (incidencias.length === 0) return null;
  return (
    <AvisoBanca tono={tono} icono={icono} titulo={`${titulo} (${total})`}>
      {incidencias.map((incidencia, idx) => (
        <Text key={`${incidencia.linea ?? 'x'}-${idx}`} style={styles.incidenciaTexto}>
          {textoIncidencia(incidencia)}
        </Text>
      ))}
      {truncadas ? (
        <Text style={styles.incidenciaTruncada}>
          Solo se guardan las 100 primeras. Descarga el fichero original para revisar el resto.
        </Text>
      ) : null}
    </AvisoBanca>
  );
}

const styles = StyleSheet.create({
  dato: { minWidth: 140, gap: 2 },
  datoEtiqueta: { fontFamily: fontFamily.semibold, fontSize: fontSizes[12], color: colors.textSecondary },
  datoValor: {
    fontSize: fontSizes[13],
    fontWeight: '500',
    color: colors.textPrimary,
    fontVariant: ['tabular-nums'],
  },
  contador: { minWidth: 88, gap: 2 },
  contadorValor: {
    fontFamily: fontFamily.bold,
    fontSize: fontSizes[18],
    fontWeight: '700',
    color: colors.textStrong,
    fontVariant: ['tabular-nums'],
  },
  contadorEtiqueta: { fontSize: fontSizes[12], color: colors.textSecondary },
  incidenciaTexto: { fontSize: fontSizes[13], color: colors.textPrimary, lineHeight: 19 },
  incidenciaTruncada: {
    fontSize: fontSizes[12],
    color: colors.textSecondary,
    fontStyle: 'italic',
    marginTop: SPACING.xs,
  },
});
