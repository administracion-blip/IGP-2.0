/**
 * Piezas pequeñas del detalle de una carga de extracto: contador, dato y bloque de
 * incidencias (líneas con error o avisos del lector).
 * Mismo aspecto y comportamiento que tenían en `CargaExtractoDetalle` (checkpoint B).
 */

import { StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import type { IncidenciaCarga } from '../../types/banca';

export function Contador({ etiqueta, valor, color }: { etiqueta: string; valor: number; color?: string }) {
  return (
    <View style={styles.contador}>
      <Text style={[styles.contadorValor, color ? { color } : null]}>{valor}</Text>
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
  color,
  fondo,
  borde,
  incidencias,
  truncadas,
  total,
}: {
  titulo: string;
  icono: 'error-outline' | 'warning-amber';
  color: string;
  fondo: string;
  borde: string;
  incidencias: IncidenciaCarga[];
  truncadas: boolean;
  total: number;
}) {
  if (incidencias.length === 0) return null;
  return (
    <View style={[styles.bloqueIncidencias, { backgroundColor: fondo, borderColor: borde }]}>
      <View style={styles.bloqueIncidenciasCabecera}>
        <MaterialIcons name={icono} size={16} color={color} />
        <Text style={[styles.bloqueIncidenciasTitulo, { color }]}>
          {titulo} ({total})
        </Text>
      </View>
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
    </View>
  );
}

const styles = StyleSheet.create({
  dato: { minWidth: 120, gap: 1 },
  datoEtiqueta: { fontSize: 10, fontWeight: '600', color: '#94a3b8', textTransform: 'uppercase' },
  datoValor: { fontSize: 12, color: '#334155', fontWeight: '500' },
  contador: { minWidth: 78, gap: 1 },
  contadorValor: { fontSize: 16, fontWeight: '700', color: '#0f172a' },
  contadorEtiqueta: { fontSize: 10, color: '#94a3b8' },
  bloqueIncidencias: { gap: 4, padding: 10, borderRadius: 8, borderWidth: 1 },
  bloqueIncidenciasCabecera: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  bloqueIncidenciasTitulo: { fontSize: 12, fontWeight: '700' },
  incidenciaTexto: { fontSize: 11, color: '#475569', lineHeight: 16 },
  incidenciaTruncada: { fontSize: 11, color: '#64748b', fontStyle: 'italic', marginTop: 2 },
});
