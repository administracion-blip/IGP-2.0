/**
 * Calendario de «Mis tareas»: semana con pastillas o mes con puntos.
 *
 * Cada tarea cae en su `fecha_limite`. Las que no tienen vencimiento van al
 * cajón de abajo. El color es el departamento (paleta fija: el maestro no
 * guarda color).
 */
import { useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
} from 'react-native';
import {
  tasksColor,
  tasksRadius,
  tasksSpace,
  tasksSombraFlotante,
  tasksTabularNums,
  tasksTipo,
} from '../../constants/tasksUiTokens';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { sidebar } from '../../constants/theme';
import { hoyIso } from '../../lib/tasksUi';
import {
  agruparPorFechaLimite,
  celdasCalendarioMes,
  diaNumero,
  diasDeSemana,
  inicioMesIso,
  lunesDeSemanaIso,
  tareasSinFecha,
  weekdayHeaderEs,
  weekdayShortEs,
  weekdayUltraEs,
} from '../../lib/tasksCalendario';
import { colorDepartamento } from '../../lib/tasksDepartamentoColor';
import { PastillaTareaCalendario } from './PastillaTareaCalendario';
import type { Tarea } from '../../types/tasks';

/** Ancho mínimo de un día para pintarlo en columna, con el título de la tarea legible. */
const COL_DIA_MIN = 160;
const MAX_PUNTOS = 3;

function nombreDiaCorto(iso: string): string {
  const nombre = weekdayShortEs(iso);
  return nombre.charAt(0).toUpperCase() + nombre.slice(1);
}

export function LeyendaDepartamentos({
  tareas,
  nombreDepartamento,
}: {
  tareas: Tarea[];
  nombreDepartamento: (id?: string | null) => string;
}) {
  const items = useMemo(() => {
    const map = new Map<string, number>();
    let sin = 0;
    for (const t of tareas) {
      const id = (t.departamento_id ?? '').trim();
      if (!id) {
        sin += 1;
        continue;
      }
      map.set(id, (map.get(id) ?? 0) + 1);
    }
    const lista = [...map.entries()]
      .map(([id]) => ({
        id,
        nombre: nombreDepartamento(id),
        color: colorDepartamento(id),
      }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
    return { lista, sin };
  }, [tareas, nombreDepartamento]);

  if (items.lista.length === 0 && items.sin === 0) return null;

  return (
    <View style={styles.leyenda}>
      {items.lista.map((d) => (
        <View key={d.id} style={styles.leyendaItem}>
          <View style={[styles.leyendaPunto, { backgroundColor: d.color }]} />
          <Text style={styles.leyendaTexto}>{d.nombre}</Text>
        </View>
      ))}
      {items.sin > 0 ? (
        <View style={styles.leyendaItem}>
          <View style={[styles.leyendaPunto, { backgroundColor: tasksColor.textoTerciario }]} />
          <Text style={styles.leyendaTexto}>Sin departamento</Text>
        </View>
      ) : null}
    </View>
  );
}

export function CalendarioMisTareas({
  modo,
  ancla,
  tareas,
  nombreDepartamento,
  onAbrirTarea,
  onAbrirProyecto,
}: {
  modo: 'semana' | 'mes';
  /** Día ISO que ancla la semana o el mes visibles. Lo controla la barra de rango. */
  ancla: string;
  tareas: Tarea[];
  nombreDepartamento: (id?: string | null) => string;
  onAbrirTarea: (tarea: Tarea) => void;
  onAbrirProyecto: (tarea: Tarea) => void;
}) {
  const { width, isPhone } = useBreakpoint();
  const [diaSeleccionado, setDiaSeleccionado] = useState<string | null>(null);
  const [diaTira, setDiaTira] = useState<string | null>(null);

  const anchoContenido = Math.max(0, width - (isPhone ? 0 : sidebar.widthExpanded) - 32);
  const semanaEnColumnas = anchoContenido >= COL_DIA_MIN * 7 + tasksSpace[2] * 6;

  const hoy = hoyIso();
  const mesVisible = inicioMesIso(ancla);
  const porDia = useMemo(() => agruparPorFechaLimite(tareas), [tareas]);
  const sinFecha = useMemo(() => tareasSinFecha(tareas), [tareas]);

  const diasSemana = useMemo(() => diasDeSemana(lunesDeSemanaIso(ancla)), [ancla]);

  useEffect(() => {
    if (modo !== 'mes') return;
    if (diaSeleccionado && diaSeleccionado.slice(0, 7) !== mesVisible.slice(0, 7)) {
      setDiaSeleccionado(null);
    }
  }, [modo, mesVisible, diaSeleccionado]);

  useEffect(() => {
    if (modo !== 'semana' || semanaEnColumnas) return;
    setDiaTira((prev) => {
      if (prev && diasSemana.includes(prev)) return prev;
      if (diasSemana.includes(hoy)) return hoy;
      return diasSemana[0] ?? prev;
    });
  }, [modo, semanaEnColumnas, diasSemana, hoy]);

  const semanas = useMemo(() => {
    const celdas = celdasCalendarioMes(ancla);
    const filas: { iso: string; delMes: boolean }[][] = [];
    for (let i = 0; i < celdas.length; i += 7) {
      filas.push(celdas.slice(i, i + 7));
    }
    return filas;
  }, [ancla]);

  const pastilla = (tarea: Tarea, compacta = false) => (
    <PastillaTareaCalendario
      key={tarea.id_tarea}
      tarea={tarea}
      nombreDepartamento={nombreDepartamento}
      compacta={compacta}
      onAbrirTarea={() => onAbrirTarea(tarea)}
      onAbrirProyecto={tarea.proyecto_id ? () => onAbrirProyecto(tarea) : undefined}
    />
  );

  return (
    <View style={styles.wrap}>
      {modo === 'semana' ? (
        semanaEnColumnas ? (
          <View style={styles.semanaFila}>
            {diasSemana.map((iso) => {
              const delDia = porDia.get(iso) ?? [];
              const esHoy = iso === hoy;
              return (
                <View key={iso} style={[styles.col, esHoy && styles.colHoy]}>
                  <View style={styles.colHeader}>
                    <Text style={[styles.colDia, esHoy && styles.colDiaHoy]}>{nombreDiaCorto(iso).toUpperCase()}</Text>
                    <View style={styles.colNumFila}>
                      <Text style={[styles.colNum, esHoy && styles.colDiaHoy]}>{diaNumero(iso)}</Text>
                      {delDia.length > 0 ? <Text style={styles.colCount}>{delDia.length}</Text> : null}
                    </View>
                    {esHoy ? <Text style={styles.badgeHoy}>Hoy</Text> : null}
                  </View>
                  <ScrollView
                    style={styles.colLista}
                    contentContainerStyle={styles.colListaContent}
                    nestedScrollEnabled
                  >
                    {delDia.map((t) => pastilla(t))}
                  </ScrollView>
                </View>
              );
            })}
          </View>
        ) : (
          <View style={styles.tiraWrap}>
            <View style={styles.tira}>
              {diasSemana.map((iso) => {
                const n = porDia.get(iso)?.length ?? 0;
                const esHoy = iso === hoy;
                const sel = iso === diaTira;
                return (
                  <TouchableOpacity
                    key={iso}
                    style={[styles.tiraDia, esHoy && styles.tiraDiaHoy, sel && styles.tiraDiaSel]}
                    onPress={() => setDiaTira(iso)}
                    accessibilityLabel={`${weekdayHeaderEs(iso)}, ${n} tareas`}
                    accessibilityState={{ selected: sel }}
                  >
                    <Text style={[styles.tiraNombre, (sel || esHoy) && styles.tiraNombreActivo]} numberOfLines={1}>
                      {nombreDiaCorto(iso)}
                    </Text>
                    <Text style={[styles.tiraNum, (sel || esHoy) && styles.tiraNombreActivo]}>{diaNumero(iso)}</Text>
                    {n > 0 ? <Text style={styles.tiraCount}>{n}</Text> : <Text style={styles.tiraCount}> </Text>}
                  </TouchableOpacity>
                );
              })}
            </View>
            <ScrollView style={styles.tiraLista} contentContainerStyle={styles.tiraListaContent}>
              {(porDia.get(diaTira ?? '') ?? []).length === 0 ? (
                <Text style={styles.vacioDia}>No hay tareas este día.</Text>
              ) : (
                (porDia.get(diaTira ?? '') ?? []).map((t) => pastilla(t))
              )}
            </ScrollView>
          </View>
        )
      ) : (
        <View style={styles.mesWrap}>
          <View style={styles.mesCabecera}>
            {diasDeSemana(lunesDeSemanaIso(hoy)).map((iso) => (
              <Text key={iso} style={styles.mesDow}>
                {weekdayUltraEs(iso)}
              </Text>
            ))}
          </View>
          <View style={styles.mesMarco}>
            {semanas.map((fila, iFila) => (
              <View
                key={fila[0]?.iso ?? iFila}
                style={[styles.mesFila, iFila === semanas.length - 1 && styles.mesFilaUltima]}
              >
                {fila.map(({ iso, delMes }, iCol) => {
                  const delDia = porDia.get(iso) ?? [];
                  const colores = [...new Set(delDia.map((t) => colorDepartamento(t.departamento_id)))];
                  const visibles = colores.slice(0, MAX_PUNTOS);
                  const extra = colores.length - visibles.length;
                  const esHoy = iso === hoy;
                  const seleccionado = iso === diaSeleccionado;
                  return (
                    <TouchableOpacity
                      key={iso}
                      style={[
                        styles.celda,
                        iCol === fila.length - 1 && styles.celdaUltima,
                        !delMes && styles.celdaFuera,
                        esHoy && styles.celdaHoy,
                        seleccionado && styles.celdaSel,
                      ]}
                      onPress={() => setDiaSeleccionado(seleccionado ? null : iso)}
                      accessibilityLabel={`${weekdayHeaderEs(iso)}, ${delDia.length} tareas`}
                    >
                      <Text style={[styles.celdaNum, esHoy && styles.celdaNumHoy, !delMes && styles.celdaNumFuera]}>
                        {diaNumero(iso)}
                      </Text>
                      <View style={styles.puntos}>
                        {visibles.map((c) => (
                          <View key={c} style={[styles.punto, { backgroundColor: c }]} />
                        ))}
                        {extra > 0 ? <Text style={styles.masPuntos}>+{extra}</Text> : null}
                      </View>
                      {delDia.length > 0 ? <Text style={styles.celdaCount}>·{delDia.length}</Text> : null}
                    </TouchableOpacity>
                  );
                })}
              </View>
            ))}
          </View>

          {diaSeleccionado ? (
            <View style={styles.diaOverlay} pointerEvents="box-none">
              <View style={styles.diaPanel}>
                <View style={styles.diaPanelHeader}>
                  <Text style={styles.diaPanelTitulo}>
                    {weekdayHeaderEs(diaSeleccionado)}
                    {diaSeleccionado === hoy ? ' · Hoy' : ''}
                  </Text>
                  <TouchableOpacity onPress={() => setDiaSeleccionado(null)} accessibilityLabel="Cerrar">
                    <Text style={styles.diaCerrar}>Cerrar</Text>
                  </TouchableOpacity>
                </View>
                {(porDia.get(diaSeleccionado) ?? []).length === 0 ? (
                  <Text style={styles.vacioDia}>No hay tareas este día.</Text>
                ) : (
                  <ScrollView style={styles.diaListaScroll} contentContainerStyle={styles.diaLista}>
                    {(porDia.get(diaSeleccionado) ?? []).map((t) => pastilla(t))}
                  </ScrollView>
                )}
              </View>
            </View>
          ) : null}
        </View>
      )}

      {sinFecha.length > 0 ? (
        <View style={styles.cajon}>
          <Text style={styles.cajonTitulo}>Sin fecha ({sinFecha.length})</Text>
          <ScrollView
            horizontal
            contentContainerStyle={styles.cajonLista}
            showsHorizontalScrollIndicator={false}
          >
            {sinFecha.map((t) => (
              <View key={t.id_tarea} style={styles.cajonItem}>
                {pastilla(t, true)}
              </View>
            ))}
          </ScrollView>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, minHeight: 0, gap: tasksSpace[3] },
  semanaFila: { flex: 1, flexDirection: 'row', gap: tasksSpace[2], minHeight: 280 },
  col: {
    flex: 1,
    minWidth: 0,
    backgroundColor: tasksColor.superficie,
    borderRadius: tasksRadius.contenedor,
    borderWidth: 1,
    borderColor: tasksColor.bordeSutil,
    overflow: 'hidden',
  },
  colHoy: { borderColor: tasksColor.acento, backgroundColor: tasksColor.acentoSuave },
  colHeader: {
    gap: 2,
    paddingHorizontal: tasksSpace[2],
    paddingVertical: tasksSpace[2],
    borderBottomWidth: 1,
    borderBottomColor: tasksColor.bordeSutil,
  },
  colDia: { ...tasksTipo.micro, fontWeight: '600', letterSpacing: 0.3 },
  colDiaHoy: { color: tasksColor.acentoTexto },
  colNumFila: { flexDirection: 'row', alignItems: 'center', gap: tasksSpace[1] },
  colNum: { ...tasksTipo.dato, ...tasksTabularNums, fontWeight: '700' },
  badgeHoy: { ...tasksTipo.micro, color: tasksColor.textoEnlace },
  colCount: {
    marginLeft: 'auto',
    ...tasksTipo.micro,
    ...tasksTabularNums,
    color: tasksColor.textoTerciario,
  },
  tiraWrap: { flex: 1, minHeight: 0, gap: tasksSpace[2] },
  tira: { flexDirection: 'row', gap: 4 },
  tiraDia: {
    flex: 1,
    minWidth: 0,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 4,
    borderRadius: tasksRadius.contenedor,
    borderWidth: 1,
    borderColor: tasksColor.bordeSutil,
    backgroundColor: tasksColor.superficie,
  },
  tiraDiaHoy: { backgroundColor: tasksColor.acentoSuave, borderColor: tasksColor.acento },
  tiraDiaSel: { borderColor: tasksColor.acento, borderWidth: 2 },
  tiraNombre: { ...tasksTipo.micro, color: tasksColor.textoSecundario },
  tiraNombreActivo: { color: tasksColor.acentoTexto, fontWeight: '700' },
  tiraNum: { ...tasksTipo.dato, ...tasksTabularNums, fontWeight: '700', color: tasksColor.textoPrimario },
  tiraCount: { ...tasksTipo.micro, ...tasksTabularNums, color: tasksColor.textoTerciario, minHeight: 14 },
  tiraLista: { flex: 1, minHeight: 0 },
  tiraListaContent: { gap: tasksSpace[2], paddingBottom: tasksSpace[4] },
  colLista: { flex: 1, minHeight: 0 },
  colListaContent: { padding: tasksSpace[2], gap: tasksSpace[2] },

  mesWrap: { flex: 1, minHeight: 0, position: 'relative' },
  mesCabecera: { flexDirection: 'row', paddingBottom: tasksSpace[2] },
  mesDow: {
    flex: 1,
    textAlign: 'center',
    ...tasksTipo.micro,
    fontWeight: '600',
    letterSpacing: 0.4,
  },
  mesMarco: {
    flex: 1,
    minHeight: 0,
    borderWidth: 1,
    borderColor: tasksColor.bordeFuerte,
    borderRadius: tasksRadius.contenedor,
    overflow: 'hidden',
    backgroundColor: tasksColor.superficie,
  },
  mesFila: {
    flex: 1,
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: tasksColor.bordeSutil,
  },
  mesFilaUltima: { borderBottomWidth: 0 },
  celda: {
    flex: 1,
    minWidth: 0,
    paddingVertical: tasksSpace[2],
    paddingHorizontal: tasksSpace[1],
    alignItems: 'center',
    justifyContent: 'flex-start',
    gap: tasksSpace[1],
    borderRightWidth: 1,
    borderRightColor: tasksColor.bordeSutil,
    backgroundColor: tasksColor.superficie,
  },
  celdaUltima: { borderRightWidth: 0 },
  celdaFuera: { backgroundColor: tasksColor.superficieHundida },
  celdaHoy: { backgroundColor: tasksColor.acentoSuave },
  celdaSel: { backgroundColor: tasksColor.acentoSuave },
  celdaNum: {
    ...tasksTipo.dato,
    ...tasksTabularNums,
    color: tasksColor.textoPrimario,
  },
  celdaNumHoy: { color: tasksColor.acentoTexto },
  celdaNumFuera: { color: tasksColor.textoTerciario },
  puntos: { flexDirection: 'row', alignItems: 'center', gap: 2, minHeight: 8 },
  punto: { width: 7, height: 7, borderRadius: tasksRadius.pildora },
  masPuntos: { ...tasksTipo.micro, ...tasksTabularNums, color: tasksColor.textoSecundario },
  celdaCount: { ...tasksTipo.micro, ...tasksTabularNums, color: tasksColor.textoSecundario },
  diaOverlay: {
    position: 'absolute',
    left: tasksSpace[3],
    right: tasksSpace[3],
    bottom: tasksSpace[3],
    maxHeight: '42%',
  },
  diaPanel: {
    backgroundColor: tasksColor.superficie,
    borderRadius: tasksRadius.contenedor,
    borderWidth: 1,
    borderColor: tasksColor.bordeSutil,
    padding: tasksSpace[3],
    gap: tasksSpace[2],
    ...tasksSombraFlotante,
  },
  diaPanelHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: tasksSpace[2],
  },
  diaPanelTitulo: {
    ...tasksTipo.tituloSeccion,
    textTransform: 'uppercase',
  },
  diaCerrar: { ...tasksTipo.etiqueta, color: tasksColor.acento },
  diaListaScroll: { maxHeight: 180 },
  diaLista: { gap: tasksSpace[2] },
  vacioDia: { ...tasksTipo.cuerpo },

  cajon: { gap: tasksSpace[2] },
  cajonTitulo: {
    ...tasksTipo.etiqueta,
    textTransform: 'uppercase',
  },
  cajonLista: { gap: tasksSpace[2], paddingBottom: tasksSpace[1] },
  cajonItem: { width: 220 },

  leyenda: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: tasksSpace[3],
    marginBottom: tasksSpace[3],
  },
  leyendaItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  leyendaPunto: { width: 8, height: 8, borderRadius: tasksRadius.pildora },
  leyendaTexto: { ...tasksTipo.etiqueta, color: tasksColor.textoSecundario },
});
