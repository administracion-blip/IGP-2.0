/**
 * Horas por facturación — tipos y cálculos puros (sin React ni red).
 *
 * Todo lo que hay aquí se movió tal cual desde la pantalla: no cambia ninguna fórmula.
 * Se mantiene sin dependencias de React Native para poder probarlo con `node --test`.
 */
import type { Franja } from '../../../lib/ventasPorHoraApi';

export type LocalItem = {
  id_Locales?: string;
  nombre?: string;
  agoraCode?: string;
  AgoraCode?: string;
  factorial_location_id?: string;
  ratio_personal?: string | number;
};

export type ResultadoLocal = {
  localId: string;
  nombre: string;
  comparativa: number;
  real: number;
  /** Minutos planificados en Factorial. null = sin dato (no hay Factorial o falló la consulta). */
  minutosCuadrante: number | null;
  /** true si el local tiene Factorial pero el cuadrante no se pudo leer (no es lo mismo que 0 h). */
  cuadranteSinDato: boolean;
  ratioPersonal: number | null;
  tieneAgora: boolean;
  tieneFactorial: boolean;
};

/** Celda (día × franja): horas posibles y comparativa de esa franja en ese día. */
export type CeldaFranja = {
  comparativa: number;
  real: number;
  horasPosibles: number | null;
};

/** Una fila de la matriz = un día concreto del rango, con sus franjas. */
export type FilaDiaFranjas = {
  fecha: string;
  fechaComparacion: string;
  celdas: CeldaFranja[];
  totalComparativa: number;
  totalHorasPosibles: number | null;
};

export type ResultadoFranjasLocal = {
  localId: string;
  nombre: string;
  ratioPersonal: number | null;
  dias: FilaDiaFranjas[];
  tieneAgora: boolean;
  aviso?: string;
};

/** Fila de la tabla «Por local» ya calculada (la usan la pantalla y las descargas). */
export type FilaLocalHoras = {
  localId: string;
  nombre: string;
  tieneAgora: boolean;
  tieneFactorial: boolean;
  comparativa: number;
  real: number;
  ratioPersonal: number | null;
  importePersonal: number | null;
  costeHora: number | null;
  horasPosibles: number | null;
  horasCuadradas: number | null;
  delta: number | null;
  cuadranteSinDato: boolean;
  /** Margen = posibles − cuadrante; solo con ratio y con dato del cuadrante. */
  entraEnMargen: boolean;
  motivoExclusion: MotivoExclusion | null;
};

/** Por qué un local no entra en el margen. */
export type MotivoExclusion = 'sin_ratio' | 'sin_coste' | 'sin_factorial' | 'sin_dato_cuadrante';

export type ExclusionMargen = { localId: string; nombre: string; motivo: MotivoExclusion };

/** Cifras del resumen y de cada agrupación: los tres números cuentan los mismos locales. */
export type ResumenMargen = {
  /** Facturado del año pasado de los locales que entran en el margen. */
  facturadoComparativa: number;
  horasPosibles: number | null;
  horasCuadrante: number | null;
  /** posibles − cuadrante; null si ningún local entra. */
  margen: number | null;
  nLocalesEnMargen: number;
  excluidos: ExclusionMargen[];
  /** Horas de cuadrante de locales con dato que no entran (por falta de ratio). */
  horasFueraDelMargen: number;
};

/** Suma de varios locales (total de la tabla o de una agrupación). */
export type AcumuladoHoras = {
  comparativa: number;
  real: number;
  importePersonal: number | null;
  horasPosibles: number | null;
  horasCuadradas: number | null;
};

export type ResumenFranjasLocal = {
  localId: string;
  nombre: string;
  tieneAgora: boolean;
  horasPorFranja: number[];
  compPorFranja: number[];
  totalHoras: number | null;
  totalComp: number;
};

/** Ratio personal (%) del local como número 0–100, o null si no está configurado. */
export function ratioPersonalDe(l: LocalItem): number | null {
  const raw = l.ratio_personal;
  if (raw == null || String(raw).trim() === '') return null;
  const n = typeof raw === 'number' ? raw : parseFloat(String(raw).replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function agoraCodeDe(l: LocalItem): string {
  return String(l.agoraCode ?? l.AgoraCode ?? '').trim();
}

export function formatEur(n: number): string {
  return (n || 0).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
}

export function formatHoras(h: number | null): string {
  if (h == null) return '—';
  return h.toLocaleString('es-ES', { minimumFractionDigits: 0, maximumFractionDigits: 1 }) + ' h';
}

export function formatFecha(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

const DIAS_SEMANA_CORTO = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'] as const;

/** "2026-06-30" → "lun 30/06". */
export function etiquetaDiaSemanaFecha(iso: string): string {
  const d = new Date(iso + 'T12:00:00');
  const dia = DIAS_SEMANA_CORTO[d.getDay()] ?? '';
  const [, m, dd] = iso.split('-');
  return `${dia} ${dd}/${m}`;
}

/** Cabecera de franja en dos líneas: nombre arriba y "(desde–hasta)" debajo. */
export function cabeceraFranjaDosLineas(f: Franja): string {
  const rango = `${f.desde}–${f.hasta}`;
  const etq = (f.etiqueta ?? '').trim();
  return etq ? `${etq}\n(${rango})` : rango;
}

/** Valida el rango Desde/Hasta (ISO). Devuelve el mensaje de error o null si es válido. */
export function validarRangoFechas(from: string, to: string): string | null {
  const isoRe = /^\d{4}-\d{2}-\d{2}$/;
  if (!isoRe.test(from) || !isoRe.test(to)) return 'Revisa las fechas (dd/mm/aaaa)';
  if (from > to) return 'La fecha "Desde" debe ser anterior o igual a "Hasta"';
  return null;
}

/** Lista de días ISO del rango, ambos incluidos. */
export function diasDelRango(from: string, to: string): string[] {
  const dias: string[] = [];
  const cursor = new Date(from + 'T12:00:00');
  const fin = new Date(to + 'T12:00:00');
  while (cursor <= fin) {
    dias.push(cursor.toISOString().slice(0, 10));
    cursor.setDate(cursor.getDate() + 1);
  }
  return dias;
}

/** Importe del facturado comparativa destinado a personal (€), o null si no hay ratio personal. */
export function importeAPersonal(comparativa: number, ratioPersonal: number | null): number | null {
  if (ratioPersonal == null || ratioPersonal <= 0) return null;
  return comparativa * (ratioPersonal / 100);
}

/** horas_posibles = (comparativa × ratio personal %) ÷ coste por hora; null si falta algún dato. */
export function horasPosiblesDe(comparativa: number, ratioPersonal: number | null, coste: number): number | null {
  const importe = importeAPersonal(comparativa, ratioPersonal);
  if (importe == null) return null;
  return coste > 0 ? importe / coste : null;
}

/** Suma de un conjunto de locales. `costeDe` da el € por hora efectivo de cada local. */
export function acumularResultados(
  resultados: ResultadoLocal[],
  costeDe: (localId: string) => number,
): AcumuladoHoras {
  let comparativa = 0;
  let real = 0;
  let importePers = 0;
  let importePersValido = false;
  let horasPos = 0;
  let horasPosValida = false;
  let minutos = 0;
  let minutosValido = false;
  for (const r of resultados) {
    comparativa += r.comparativa;
    real += r.real;
    const imp = importeAPersonal(r.comparativa, r.ratioPersonal);
    if (imp != null) { importePers += imp; importePersValido = true; }
    const hp = horasPosiblesDe(r.comparativa, r.ratioPersonal, costeDe(r.localId));
    if (hp != null) { horasPos += hp; horasPosValida = true; }
    if (r.minutosCuadrante != null) { minutos += r.minutosCuadrante; minutosValido = true; }
  }
  return {
    comparativa,
    real,
    importePersonal: importePersValido ? importePers : null,
    horasPosibles: horasPosValida ? horasPos : null,
    horasCuadradas: minutosValido ? minutos / 60 : null,
  };
}

/**
 * Minutos del cuadrante de un local. Un local con Factorial que no aparece en la
 * respuesta (o con la consulta caída) es «sin dato», no 0 h.
 */
export function minutosCuadranteDe(
  tieneFactorial: boolean,
  localId: string,
  minutosPorLocal: Map<string, number>,
): { minutos: number | null; sinDato: boolean } {
  if (!tieneFactorial) return { minutos: null, sinDato: false };
  const m = minutosPorLocal.get(localId);
  if (m == null) return { minutos: null, sinDato: true };
  return { minutos: m, sinDato: false };
}

/** Motivo por el que un local queda fuera del margen, o null si entra. */
export function motivoExclusionDe(r: ResultadoLocal, coste: number): MotivoExclusion | null {
  if (r.ratioPersonal == null || r.ratioPersonal <= 0) return 'sin_ratio';
  if (!(coste > 0)) return 'sin_coste';
  if (r.minutosCuadrante == null) return r.cuadranteSinDato ? 'sin_dato_cuadrante' : 'sin_factorial';
  return null;
}

/**
 * Horas posibles, horas en el cuadrante y margen de un conjunto de locales.
 * Los tres cuentan SOLO los locales con ratio y con dato del cuadrante.
 */
export function resumenMargen(resultados: ResultadoLocal[], costeDe: (localId: string) => number): ResumenMargen {
  let facturado = 0;
  let posibles = 0;
  let minutos = 0;
  let fuera = 0;
  let n = 0;
  const excluidos: ExclusionMargen[] = [];
  for (const r of resultados) {
    const coste = costeDe(r.localId);
    const motivo = motivoExclusionDe(r, coste);
    if (motivo) {
      excluidos.push({ localId: r.localId, nombre: r.nombre, motivo });
      if (r.minutosCuadrante != null) fuera += r.minutosCuadrante / 60;
      continue;
    }
    n += 1;
    facturado += r.comparativa;
    posibles += horasPosiblesDe(r.comparativa, r.ratioPersonal, coste) ?? 0;
    minutos += r.minutosCuadrante ?? 0;
  }
  const hp = n > 0 ? posibles : null;
  const hc = n > 0 ? minutos / 60 : null;
  return {
    facturadoComparativa: facturado,
    horasPosibles: hp,
    horasCuadrante: hc,
    margen: hp != null && hc != null ? hp - hc : null,
    nLocalesEnMargen: n,
    excluidos,
    horasFueraDelMargen: fuera,
  };
}

const FRASE_EXCLUSION: Record<MotivoExclusion, string> = {
  sin_ratio: 'Sin «Ratio personal (%)»',
  sin_coste: 'Sin «€ / hora»',
  sin_factorial: 'Sin Factorial configurado',
  sin_dato_cuadrante: 'Sin datos del cuadrante',
};

const ORDEN_EXCLUSION: MotivoExclusion[] = ['sin_ratio', 'sin_coste', 'sin_factorial', 'sin_dato_cuadrante'];

/** Texto del aviso amarillo: un motivo por frase, con los locales afectados. */
export function textoAvisoExcluidos(excluidos: ExclusionMargen[]): string {
  const frases = ORDEN_EXCLUSION.map((m) => {
    const nombres = excluidos.filter((e) => e.motivo === m).map((e) => e.nombre);
    return nombres.length > 0 ? `${FRASE_EXCLUSION[m]}: ${nombres.join(', ')}.` : null;
  }).filter((f): f is string => f != null);
  return `${frases.join(' ')} No entran en el margen.`;
}

export type TonoMargen = 'positivo' | 'negativo' | 'neutro' | 'sin_dato';

/** Verde si sobran horas, rojo si te pasas, gris si queda en cero (a 1 decimal) o no hay dato. */
export function tonoMargen(margen: number | null): TonoMargen {
  if (margen == null) return 'sin_dato';
  const redondeado = Math.round(margen * 10) / 10;
  if (redondeado > 0) return 'positivo';
  if (redondeado < 0) return 'negativo';
  return 'neutro';
}

/** Texto en lenguaje llano del margen. */
export function textoMargen(margen: number | null): string {
  const tono = tonoMargen(margen);
  if (margen == null || tono === 'sin_dato') return 'Sin dato para calcular el margen';
  const abs = numeroEs(Math.abs(margen), 0, 1);
  const unidad = abs === '1' ? 'hora' : 'horas';
  if (tono === 'positivo') return `Aún caben ${abs} ${unidad} sin pasarse`;
  if (tono === 'negativo') return `Te pasas ${abs} ${unidad}`;
  return 'Justo las horas posibles';
}

/** Cuánto de las horas posibles ocupa el cuadrante: barra de 0 a 1 (tope 100 %) y si se pasa. */
export function proporcionBarra(cuadrante: number | null, posibles: number | null): { relleno: number; excedido: boolean } {
  const c = cuadrante ?? 0;
  const p = posibles ?? 0;
  if (p <= 0) return { relleno: c > 0 ? 1 : 0, excedido: c > 0 };
  const ratio = c / p;
  return { relleno: Math.min(Math.max(ratio, 0), 1), excedido: ratio > 1 };
}

/** Las fechas del filtro ya no son las del último cálculo. */
export function fechasHanCambiado(rango: { from: string; to: string } | null, from: string, to: string): boolean {
  if (!rango) return false;
  return rango.from !== from || rango.to !== to;
}

/** Texto del desplegable de locales cerrado. */
export function resumenSeleccionLocales(seleccionados: number, total: number, nombreUnico?: string): string {
  if (seleccionados <= 0) return 'Selecciona locales';
  if (seleccionados === 1) return nombreUnico || '1 local';
  if (total > 1 && seleccionados >= total) return `Todos los locales (${total})`;
  return `${seleccionados} locales`;
}

export type TonoCalor = 'ninguno' | 'bajo' | 'medio' | 'alto';

/** Tono de fondo de una celda de franja según su valor frente al máximo de la tabla. */
export function tonoCalor(valor: number | null, maximo: number): TonoCalor {
  if (valor == null || !(valor > 0) || !(maximo > 0)) return 'ninguno';
  const r = valor / maximo;
  if (r >= 2 / 3) return 'alto';
  if (r >= 1 / 3) return 'medio';
  return 'bajo';
}

/** Número en formato español con miles (1.234,5), sin depender de Intl. */
export function numeroEs(n: number, decimalesMin: number, decimalesMax: number): string {
  const negativo = n < 0 && Math.round(Math.abs(n) * 10 ** decimalesMax) > 0;
  const base = Math.abs(n).toLocaleString('en-US', {
    minimumFractionDigits: decimalesMin,
    maximumFractionDigits: decimalesMax,
    useGrouping: false,
  });
  const [entero, decimales] = base.split('.');
  const conMiles = entero.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${negativo ? '-' : ''}${conMiles}${decimales ? `,${decimales}` : ''}`;
}

/** Euros para pantalla: 1.234,56 €. */
export function fmtEur(n: number): string {
  return `${numeroEs(n || 0, 2, 2)} €`;
}

/** Horas para pantalla: 1.177 h (hasta 1 decimal). «—» si no hay dato. */
export function fmtHoras(h: number | null): string {
  if (h == null) return '—';
  return `${numeroEs(h, 0, 1)} h`;
}

/** Margen con signo explícito: +12,3 h / −4 h / 0 h. «—» si no hay dato. */
export function fmtMargen(h: number | null): string {
  if (h == null) return '—';
  const redondeado = Math.round(h * 10) / 10;
  if (redondeado === 0) return '0 h';
  return `${redondeado > 0 ? '+' : '−'}${numeroEs(Math.abs(redondeado), 0, 1)} h`;
}

const ISO_FECHA = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Rango para la fila resumen del móvil: «01/12 – 31/12/2026» (el año una sola vez si coincide). */
export function textoRangoCorto(from: string, to: string): string {
  const a = ISO_FECHA.exec(from);
  const b = ISO_FECHA.exec(to);
  if (!a || !b) return 'Elige fechas';
  if (from === to) return `${a[3]}/${a[2]}/${a[1]}`;
  if (a[1] === b[1]) return `${a[3]}/${a[2]} – ${b[3]}/${b[2]}/${b[1]}`;
  return `${a[3]}/${a[2]}/${a[1]} – ${b[3]}/${b[2]}/${b[1]}`;
}

/** Cuántas agrupaciones tienen todos sus locales (los que existen) elegidos. */
export function contarAgrupacionesActivas(
  agrupaciones: { localIds: string[] }[],
  existe: (localId: string) => boolean,
  seleccionado: (localId: string) => boolean,
): number {
  return agrupaciones.filter((ag) => {
    const ids = ag.localIds.filter(existe);
    return ids.length > 0 && ids.every(seleccionado);
  }).length;
}

/** Fila resumen de filtros del móvil: «01/12 – 31/12/2026 · 5 locales · 2 agrupaciones». */
export function resumenFiltrosMovil(from: string, to: string, nLocales: number, nAgrupaciones: number): string {
  const partes = [
    textoRangoCorto(from, to),
    nLocales <= 0 ? 'Sin locales' : `${nLocales} ${nLocales === 1 ? 'local' : 'locales'}`,
  ];
  if (nAgrupaciones > 0) partes.push(`${nAgrupaciones} ${nAgrupaciones === 1 ? 'agrupación' : 'agrupaciones'}`);
  return partes.join(' · ');
}

/** Aviso de una línea (móvil): cuántos locales quedan fuera del margen. */
export function textoAvisoCorto(excluidos: ExclusionMargen[]): string {
  const n = excluidos.length;
  return `${n} ${n === 1 ? 'local no entra' : 'locales no entran'} en el margen`;
}

/** Mayor valor de horas posibles de una franja de un local (referencia del mapa de calor). */
export function maximoHorasFranjas(loc: ResultadoFranjasLocal): number {
  let max = 0;
  for (const d of loc.dias) {
    for (const c of d.celdas) {
      if (c.horasPosibles != null && c.horasPosibles > max) max = c.horasPosibles;
    }
  }
  return max;
}
/** Fila de la tabla «Por local» con todas sus cifras. */
export function filaLocalHoras(r: ResultadoLocal, coste: number): FilaLocalHoras {
  const imp = importeAPersonal(r.comparativa, r.ratioPersonal);
  const hp = horasPosiblesDe(r.comparativa, r.ratioPersonal, coste);
  const hc = r.minutosCuadrante != null ? r.minutosCuadrante / 60 : null;
  const delta = hp != null && hc != null ? hp - hc : null;
  const motivo = motivoExclusionDe(r, coste);
  return {
    cuadranteSinDato: r.cuadranteSinDato,
    entraEnMargen: motivo == null,
    motivoExclusion: motivo,
    localId: r.localId,
    nombre: r.nombre,
    tieneAgora: r.tieneAgora,
    tieneFactorial: r.tieneFactorial,
    comparativa: r.comparativa,
    real: r.real,
    ratioPersonal: r.ratioPersonal,
    importePersonal: imp,
    costeHora: coste > 0 ? coste : null,
    horasPosibles: hp,
    horasCuadradas: hc,
    delta,
  };
}

/** Resumen del rango por local × franja: suma de horas posibles y comparativa de cada franja. */
export function resumenFranjasDe(
  resultadosFranjas: ResultadoFranjasLocal[] | null,
  etiquetasFranjas: string[],
): ResumenFranjasLocal[] | null {
  if (!resultadosFranjas || etiquetasFranjas.length === 0) return null;
  return resultadosFranjas.map((loc) => {
    const horasPorFranja = etiquetasFranjas.map(() => 0);
    const compPorFranja = etiquetasFranjas.map(() => 0);
    let hpValido = false;
    let totalHoras = 0;
    let totalComp = 0;
    for (const dia of loc.dias) {
      dia.celdas.forEach((c, i) => {
        compPorFranja[i] += c.comparativa;
        totalComp += c.comparativa;
        if (c.horasPosibles != null) {
          horasPorFranja[i] += c.horasPosibles;
          totalHoras += c.horasPosibles;
          hpValido = true;
        }
      });
    }
    return {
      localId: loc.localId,
      nombre: loc.nombre,
      tieneAgora: loc.tieneAgora,
      horasPorFranja,
      compPorFranja,
      totalHoras: hpValido ? totalHoras : null,
      totalComp,
    };
  });
}
