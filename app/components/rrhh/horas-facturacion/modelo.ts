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
  minutosCuadrante: number | null;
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

/** Fila de la tabla «Por local» con todas sus cifras. */
export function filaLocalHoras(r: ResultadoLocal, coste: number): FilaLocalHoras {
  const imp = importeAPersonal(r.comparativa, r.ratioPersonal);
  const hp = horasPosiblesDe(r.comparativa, r.ratioPersonal, coste);
  const hc = r.minutosCuadrante != null ? r.minutosCuadrante / 60 : null;
  const delta = hp != null && hc != null ? hp - hc : null;
  return {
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
