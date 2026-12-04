/**
 * RRHH — Horas por facturación: estado, carga de datos y cálculos de la pantalla.
 *
 * Reutiliza:
 *  - `obtenerFilasObjetivos` (facturado real/comparativa por día, vía Ágora).
 *  - `/api/personal/cuadrante` (minutos planificados por local).
 *  - `useAgrupacionesObjetivos` (grupos de locales).
 *  - `useRatiosHoras` (ratio € / hora por local, persistido en ajustes).
 *  - `obtenerVentasPorHora` + plantillas de franjas (desglose horario por día).
 *
 * Todo el código se movió tal cual desde la pantalla: no cambia ningún cálculo.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fechaJornadaNegocioIso } from '../lib/jornadaNegocio';
import { apiFetch } from '../utils/api';
import { useAuth } from '../contexts/AuthContext';
import { fechaComparacion, obtenerFilasObjetivos } from '../lib/objetivosFilasApi';
import {
  type Franja,
  type PlantillaFranjas,
  agruparEnFranjas,
  obtenerPlantillasFranjas,
  obtenerVentasPorHora,
} from '../lib/ventasPorHoraApi';
import { useAgrupacionesObjetivos } from './useAgrupacionesObjetivos';
import { useRatiosHoras } from './useRatiosHoras';
import { fetchImporteHoraDefecto } from '../lib/personalizacion';
import {
  type CeldaFranja,
  type FilaDiaFranjas,
  type LocalItem,
  type ResultadoFranjasLocal,
  type ResultadoLocal,
  acumularResultados,
  agoraCodeDe,
  diasDelRango,
  filaLocalHoras,
  fechasHanCambiado,
  minutosCuadranteDe,
  ratioPersonalDe,
  resumenFranjasDe,
  resumenMargen,
  resumenSeleccionLocales,
  validarRangoFechas,
} from '../components/rrhh/horas-facturacion/modelo';

const MENSAJE_LOCALES = 'No se han podido cargar los locales.';
const MENSAJE_CALCULO = 'No se ha podido calcular. Comprueba la conexión e inténtalo de nuevo.';
const MENSAJE_FRANJAS = 'No se han podido calcular las franjas. Comprueba la conexión e inténtalo de nuevo.';

export function useHorasFacturacion() {
  const { localPermitido } = useAuth();

  const [locales, setLocales] = useState<LocalItem[]>([]);
  const [localesLoading, setLocalesLoading] = useState(true);
  const [localesError, setLocalesError] = useState<string | null>(null);
  const [intentosLocales, setIntentosLocales] = useState(0);

  const [selectedLocalIds, setSelectedLocalIds] = useState<string[]>([]);
  const [from, setFrom] = useState<string>(() => fechaJornadaNegocioIso());
  const [to, setTo] = useState<string>(() => fechaJornadaNegocioIso());
  const [localDropdownOpen, setLocalDropdownOpen] = useState(false);

  const [resultados, setResultados] = useState<ResultadoLocal[] | null>(null);
  // Rango con el que se calculó `resultados`: las descargas y la cabecera usan este, no el del filtro.
  const [rangoCalculado, setRangoCalculado] = useState<{ from: string; to: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Solo los fallos inesperados se pueden reintentar; un dato mal elegido se corrige en el filtro.
  const [errorReintentable, setErrorReintentable] = useState(false);

  const { agrupaciones } = useAgrupacionesObjetivos();
  const { ratios, guardarRatio: guardarRatioRemoto } = useRatiosHoras();
  // Aviso breve tras editar un «€ / hora» (afecta a todos los usuarios).
  const [avisoGuardadoRatio, setAvisoGuardadoRatio] = useState<'ok' | 'error' | null>(null);
  const avisoRatioTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [importeDefecto, setImporteDefecto] = useState(0);

  // Desglose por franjas día a día (matriz día × franja por local) sobre el rango Desde/Hasta.
  const [plantillas, setPlantillas] = useState<PlantillaFranjas[]>([]);
  const [plantillaFranjasId, setPlantillaFranjasId] = useState('');
  const [resultadosFranjas, setResultadosFranjas] = useState<ResultadoFranjasLocal[] | null>(null);
  const [etiquetasFranjas, setEtiquetasFranjas] = useState<string[]>([]);
  // Franjas crudas de la plantilla usada al calcular (para cabeceras en dos líneas).
  const [franjasUsadas, setFranjasUsadas] = useState<Franja[]>([]);
  const [progresoFranjas, setProgresoFranjas] = useState<{ hechas: number; total: number } | null>(null);
  const [loadingFranjas, setLoadingFranjas] = useState(false);
  const [errorFranjas, setErrorFranjas] = useState<string | null>(null);
  const [errorFranjasReintentable, setErrorFranjasReintentable] = useState(false);
  const [rangoFranjas, setRangoFranjas] = useState<{ from: string; to: string } | null>(null);
  // Local que se muestra en pantalla; 'todos' apila todos. Las descargas siempre incluyen todos.
  const [localFranjasSel, setLocalFranjasSel] = useState<string>('todos');
  // Se cambió un «€ / hora» después de calcular las franjas: no se recalculan solas.
  const [franjasDesactualizadas, setFranjasDesactualizadas] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchImporteHoraDefecto().then((v) => {
      if (!cancelled) setImporteDefecto(v);
    });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    obtenerPlantillasFranjas()
      .then((p) => {
        if (cancelled) return;
        setPlantillas(p);
        if (p.length === 1) setPlantillaFranjasId(p[0].plantillaId);
      })
      .catch(() => {
        if (!cancelled) setPlantillas([]);
      });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLocalesLoading(true);
    setLocalesError(null);
    apiFetch('/api/locales')
      .then((res) => res.json())
      .then((res: { locales?: LocalItem[]; error?: string }) => {
        if (cancelled) return;
        if (res.error) {
          console.error('No se pudieron cargar los locales', res.error);
          setLocalesError(MENSAJE_LOCALES);
        } else {
          setLocales((res.locales || []).filter((l) => localPermitido(String(l.nombre ?? '').trim())));
        }
      })
      .catch((e) => {
        console.error('No se pudieron cargar los locales', e);
        if (!cancelled) setLocalesError(MENSAJE_LOCALES);
      })
      .finally(() => {
        if (!cancelled) setLocalesLoading(false);
      });
    return () => { cancelled = true; };
  }, [localPermitido, intentosLocales]);
  const reintentarLocales = useCallback(() => setIntentosLocales((n) => n + 1), []);

  const localById = useMemo(() => {
    const m = new Map<string, LocalItem>();
    for (const l of locales) if (l.id_Locales) m.set(l.id_Locales, l);
    return m;
  }, [locales]);

  // Opciones del desplegable de locales, por nombre. La búsqueda vive en el propio desplegable.
  const localesOrdenados = useMemo(
    () => [...locales].sort((x, y) => (x.nombre || '').localeCompare(y.nombre || '', 'es')),
    [locales],
  );
  const selectedSet = useMemo(() => new Set(selectedLocalIds), [selectedLocalIds]);

  const toggleLocal = (id: string) => {
    setSelectedLocalIds((prev) => {
      const s = new Set(prev);
      if (s.has(id)) s.delete(id);
      else s.add(id);
      return [...s];
    });
  };

  /** Marca los locales de la lista que se ve (respeta la búsqueda del desplegable). */
  const seleccionarLocales = (ids: string[]) => {
    setSelectedLocalIds((prev) => {
      const s = new Set(prev);
      for (const id of ids) if (id) s.add(id);
      return [...s];
    });
  };

  /** Desmarca los locales de la lista que se ve. */
  const quitarLocales = (ids: string[]) => {
    const quitar = new Set(ids);
    setSelectedLocalIds((prev) => prev.filter((id) => !quitar.has(id)));
  };
  const toggleAgrupacion = (localIds: string[]) => {
    const ids = localIds.filter((id) => localById.has(id));
    const todosDentro = ids.length > 0 && ids.every((id) => selectedSet.has(id));
    setSelectedLocalIds((prev) => {
      const s = new Set(prev);
      if (todosDentro) ids.forEach((id) => s.delete(id));
      else ids.forEach((id) => s.add(id));
      return [...s];
    });
  };

  const resumenLocales = useMemo(
    () => resumenSeleccionLocales(
      selectedLocalIds.length,
      locales.length,
      selectedLocalIds.length === 1 ? (localById.get(selectedLocalIds[0])?.nombre || selectedLocalIds[0]) : undefined,
    ),
    [selectedLocalIds, locales.length, localById],
  );
  const consultar = useCallback(async () => {
    setErrorReintentable(false);
    if (selectedLocalIds.length === 0) {
      setError('Selecciona al menos un local');
      return;
    }
    const errorRango = validarRangoFechas(from, to);
    if (errorRango) {
      setError(errorRango);
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const seleccionados = selectedLocalIds
        .map((id) => localById.get(id))
        .filter((l): l is LocalItem => !!l && !!l.id_Locales);

      // 1) Facturado comparativa por local (Ágora) en paralelo.
      const comparativaPorLocal = await Promise.all(
        seleccionados.map(async (l) => {
          const code = agoraCodeDe(l);
          if (!code) return { localId: l.id_Locales as string, comparativa: 0, real: 0, tieneAgora: false };
          try {
            const filas = await obtenerFilasObjetivos('', code, from, to);
            let comp = 0;
            let real = 0;
            for (const f of filas) {
              comp += f.TotalFacturadoComparativa || 0;
              real += f.TotalFacturadoReal || 0;
            }
            return { localId: l.id_Locales as string, comparativa: comp, real, tieneAgora: true };
          } catch {
            return { localId: l.id_Locales as string, comparativa: 0, real: 0, tieneAgora: false };
          }
        }),
      );

      // 2) Horas cuadradas (minutos planificados) del cuadrante para los locales con Factorial.
      const conFactorial = seleccionados.filter((l) => String(l.factorial_location_id || '').trim() !== '');
      const minutosPorLocal = new Map<string, number>();
      if (conFactorial.length > 0) {
        const listParam = conFactorial.map((l) => encodeURIComponent(l.id_Locales as string)).join(',');
        const qs = `local_ids=${listParam}&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;
        try {
          const res = await apiFetch(`/api/personal/cuadrante?${qs}`);
          const json = await res.json();
          if (res.ok && json?.ok && Array.isArray(json.por_local)) {
            for (const b of json.por_local) {
              minutosPorLocal.set(String(b.local_id), Number(b?.totales?.minutos_planificados) || 0);
            }
          }
        } catch {
          // Sin cuadrante: esos locales quedan «sin dato» (no cuentan como 0 h).
        }
      }

      const compMap = new Map(comparativaPorLocal.map((c) => [c.localId, c]));
      const out: ResultadoLocal[] = seleccionados.map((l) => {
        const id = l.id_Locales as string;
        const c = compMap.get(id);
        const tieneFactorial = String(l.factorial_location_id || '').trim() !== '';
        const cuadrante = minutosCuadranteDe(tieneFactorial, id, minutosPorLocal);
        return {
          localId: id,
          nombre: l.nombre || id,
          comparativa: c?.comparativa ?? 0,
          real: c?.real ?? 0,
          minutosCuadrante: cuadrante.minutos,
          cuadranteSinDato: cuadrante.sinDato,
          ratioPersonal: ratioPersonalDe(l),
          tieneAgora: c?.tieneAgora ?? false,
          tieneFactorial,
        };
      });
      setResultados(out);
      setRangoCalculado({ from, to });
    } catch (e) {
      console.error('No se pudo calcular las horas por facturación', e);
      setError(MENSAJE_CALCULO);
      setErrorReintentable(true);
      setResultados(null);
      setRangoCalculado(null);
    } finally {
      setLoading(false);
    }
  }, [selectedLocalIds, from, to, localById]);

  // Coste/hora efectivo: el propio del local si existe; si no, el importe global por defecto.
  const ratioEfectivo = useCallback(
    (localId: string): number => {
      const propio = ratios[localId] || 0;
      return propio > 0 ? propio : importeDefecto;
    },
    [ratios, importeDefecto],
  );

  const plantillaFranjasSel = useMemo(
    () => plantillas.find((p) => p.plantillaId === plantillaFranjasId) ?? null,
    [plantillas, plantillaFranjasId],
  );

  const consultarFranjas = useCallback(async () => {
    setErrorFranjasReintentable(false);
    if (selectedLocalIds.length === 0) {
      setErrorFranjas('Selecciona al menos un local');
      return;
    }
    const errorRango = validarRangoFechas(from, to);
    if (errorRango) {
      setErrorFranjas(errorRango);
      return;
    }
    if (!plantillaFranjasSel || plantillaFranjasSel.franjas.length === 0) {
      setErrorFranjas('Selecciona una plantilla de franjas');
      return;
    }

    // Lista de días del rango (límite de seguridad para no saturar Ágora).
    const dias = diasDelRango(from, to);
    const MAX_DIAS = 31;
    if (dias.length > MAX_DIAS) {
      setErrorFranjas(`El rango es demasiado amplio (máx. ${MAX_DIAS} días). Acórtalo.`);
      return;
    }

    setErrorFranjas(null);
    setLoadingFranjas(true);
    setFranjasDesactualizadas(false);
    const franjasPlantilla = plantillaFranjasSel.franjas;
    setEtiquetasFranjas(agruparEnFranjas({}, {}, franjasPlantilla).map((f) => f.label));
    setFranjasUsadas(franjasPlantilla);

    try {
      const seleccionados = selectedLocalIds
        .map((id) => localById.get(id))
        .filter((l): l is LocalItem => !!l && !!l.id_Locales);

      // Una "tarea" por cada (local, día) con Ágora. Resolvemos con concurrencia limitada.
      type Tarea = { localId: string; code: string; fecha: string };
      const tareas: Tarea[] = [];
      const conAgora = seleccionados.filter((l) => agoraCodeDe(l) !== '');
      for (const l of conAgora) {
        for (const d of dias) tareas.push({ localId: l.id_Locales as string, code: agoraCodeDe(l), fecha: d });
      }

      setProgresoFranjas({ hechas: 0, total: tareas.length });
      let hechas = 0;
      const celdaPorClave = new Map<string, { fechaComp: string; celdas: CeldaFranja[]; totalComp: number }>();

      const CONCURRENCIA = 4;
      let cursorTarea = 0;
      const worker = async () => {
        while (cursorTarea < tareas.length) {
          const t = tareas[cursorTarea++];
          try {
            const filasObj = await obtenerFilasObjetivos('', t.code, t.fecha, t.fecha);
            const fechaComp = filasObj[0]?.FechaComparacion ?? fechaComparacion(t.fecha);
            const [real, comp] = await Promise.all([
              obtenerVentasPorHora(t.code, t.fecha),
              obtenerVentasPorHora(t.code, fechaComp),
            ]);
            const filasFranja = agruparEnFranjas(real.porHora, comp.porHora, franjasPlantilla);
            const ratioPers = ratioPersonalDe(localById.get(t.localId) as LocalItem);
            const coste = ratioEfectivo(t.localId);
            let totalComp = 0;
            const celdas: CeldaFranja[] = filasFranja.map((f) => {
              totalComp += f.comparativa;
              const importePers = ratioPers != null && ratioPers > 0 ? f.comparativa * (ratioPers / 100) : null;
              const hp = importePers != null && coste > 0 ? importePers / coste : null;
              return { comparativa: f.comparativa, real: f.real, horasPosibles: hp };
            });
            celdaPorClave.set(`${t.localId}|${t.fecha}`, { fechaComp, celdas, totalComp });
          } catch {
            // Día sin datos: se deja sin celda (se mostrará como —).
          } finally {
            hechas++;
            setProgresoFranjas({ hechas, total: tareas.length });
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(CONCURRENCIA, tareas.length) }, worker));

      const out: ResultadoFranjasLocal[] = seleccionados.map((l) => {
        const id = l.id_Locales as string;
        const nombre = l.nombre || id;
        const code = agoraCodeDe(l);
        const ratioPers = ratioPersonalDe(l);
        const coste = ratioEfectivo(id);
        const hpValido = ratioPers != null && ratioPers > 0 && coste > 0;

        if (!code) {
          return { localId: id, nombre, ratioPersonal: ratioPers, dias: [], tieneAgora: false, aviso: 'Sin código Ágora' };
        }

        const filasDia: FilaDiaFranjas[] = dias.map((d) => {
          const got = celdaPorClave.get(`${id}|${d}`);
          const celdas = got?.celdas ?? franjasPlantilla.map(() => ({ comparativa: 0, real: 0, horasPosibles: hpValido ? 0 : null }));
          let totalHp = 0;
          for (const c of celdas) if (c.horasPosibles != null) totalHp += c.horasPosibles;
          return {
            fecha: d,
            fechaComparacion: got?.fechaComp ?? fechaComparacion(d),
            celdas,
            totalComparativa: got?.totalComp ?? 0,
            totalHorasPosibles: hpValido ? totalHp : null,
          };
        });

        return {
          localId: id,
          nombre,
          ratioPersonal: ratioPers,
          dias: filasDia,
          tieneAgora: true,
          aviso: ratioPers == null ? 'Sin ratio personal (%)' : undefined,
        };
      });

      out.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' }));
      setResultadosFranjas(out);
      setRangoFranjas({ from, to });
      setLocalFranjasSel('todos');
    } catch (e) {
      console.error('No se pudieron calcular las franjas', e);
      setErrorFranjas(MENSAJE_FRANJAS);
      setErrorFranjasReintentable(true);
      setResultadosFranjas(null);
    } finally {
      setLoadingFranjas(false);
      setProgresoFranjas(null);
    }
  }, [selectedLocalIds, from, to, plantillaFranjasSel, localById, ratioEfectivo]);

  // Resumen del rango por local × franja: suma de horas posibles y comparativa de cada franja.
  const resumenFranjas = useMemo(
    () => resumenFranjasDe(resultadosFranjas, etiquetasFranjas),
    [resultadosFranjas, etiquetasFranjas],
  );

  const resultadoMap = useMemo(() => {
    const m = new Map<string, ResultadoLocal>();
    for (const r of resultados || []) m.set(r.localId, r);
    return m;
  }, [resultados]);

  // Totales del pie de la tabla por local.
  const totalesTabla = useMemo(() => {
    if (!resultados) return null;
    return acumularResultados(resultados, ratioEfectivo);
  }, [resultados, ratioEfectivo]);

  // Agrupaciones con al menos un local calculado; suman solo los locales calculados.
  const gruposVisibles = useMemo(() => {
    if (!resultados) return [];
    return agrupaciones
      .map((ag) => {
        const ids = ag.localIds.filter((id) => resultadoMap.has(id));
        if (ids.length === 0) return null;
        const delGrupo = ids.map((id) => resultadoMap.get(id) as ResultadoLocal);
        // `acumulado` alimenta las descargas (sin cambios); `margen` es lo que se ve en pantalla.
        const acumulado = acumularResultados(delGrupo, ratioEfectivo);
        return {
          id: ag.id,
          nombre: ag.nombre,
          color: ag.color,
          nLocales: ids.length,
          ...acumulado,
          margen: resumenMargen(delGrupo, ratioEfectivo),
        };
      })
      .filter((g): g is NonNullable<typeof g> => g != null);
  }, [agrupaciones, resultados, resultadoMap, ratioEfectivo]);

  // Resumen de pantalla: posibles, cuadrante y margen cuentan los mismos locales.
  const resumenTotal = useMemo(() => {
    if (!resultados) return null;
    return resumenMargen(resultados, ratioEfectivo);
  }, [resultados, ratioEfectivo]);

  const fechasCambiadas = fechasHanCambiado(rangoCalculado, from, to);

  /** Guarda el «€ / hora» de un local y avisa del resultado. */
  const guardarRatio = useCallback(
    async (localId: string, n: number) => {
      const ok = await guardarRatioRemoto(localId, n);
      if (avisoRatioTimer.current) clearTimeout(avisoRatioTimer.current);
      setAvisoGuardadoRatio(ok ? 'ok' : 'error');
      avisoRatioTimer.current = setTimeout(() => setAvisoGuardadoRatio(null), 3500);
      if (ok) setFranjasDesactualizadas(true);
    },
    [guardarRatioRemoto],
  );

  useEffect(() => () => {
    if (avisoRatioTimer.current) clearTimeout(avisoRatioTimer.current);
  }, []);

  // Filas de la tabla «Por local» (también las usan las descargas Excel/PDF).
  const filasLocales = useMemo(() => {
    if (!resultados) return [];
    return resultados.map((r) => filaLocalHoras(r, ratioEfectivo(r.localId)));
  }, [resultados, ratioEfectivo]);

  return {
    // locales y selección
    locales,
    localesLoading,
    localesError,
    reintentarLocales,
    localById,
    selectedLocalIds,
    selectedSet,
    localesOrdenados,
    localDropdownOpen,
    setLocalDropdownOpen,
    resumenLocales,
    toggleLocal,
    seleccionarLocales,
    quitarLocales,
    toggleAgrupacion,
    // rango
    from,
    setFrom,
    to,
    setTo,
    // cálculo por periodo
    resultados,
    loading,
    error,
    errorReintentable,
    consultar,
    agrupaciones,
    ratios,
    guardarRatio,
    importeDefecto,
    filasLocales,
    totalesTabla,
    gruposVisibles,
    resumenTotal,
    rangoCalculado,
    fechasCambiadas,
    avisoGuardadoRatio,
    // franjas
    rangoFranjas,
    localFranjasSel,
    setLocalFranjasSel,
    franjasDesactualizadas,
    plantillas,
    plantillaFranjasId,
    setPlantillaFranjasId,
    resultadosFranjas,
    etiquetasFranjas,
    franjasUsadas,
    progresoFranjas,
    loadingFranjas,
    errorFranjas,
    errorFranjasReintentable,
    consultarFranjas,
    resumenFranjas,
  };
}

export type EstadoHorasFacturacion = ReturnType<typeof useHorasFacturacion>;
