import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ScrollView } from 'react-native';
import { useRouter } from 'expo-router';
import { useFocusEffect } from '@react-navigation/native';
import { MaterialIcons } from '@expo/vector-icons';
import { fechaJornadaNegocioIso } from '../../lib/jornadaNegocio';
import { obtenerFilasObjetivos } from '../../lib/objetivosFilasApi';
import { API_BASE_URL as API_URL } from '../../utils/apiBaseUrl';
import { formatMoneda } from '../../utils/facturacion';
import { formatId6 } from '../../utils/idFormat';
import { apiFetch } from '../../utils/api';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { useAuth } from '../../contexts/AuthContext';
import {
  colors,
  fontFamily,
  fontSizes,
  radius,
  statusColors,
  typography,
  SPACING,
} from '../../constants/theme';
import {
  puedeProgramacionActuaciones,
  puedeGestionarArtistas,
} from '../../lib/permisosModulos';
import { MIN_TOUCH } from '../../constants/layout';
import { EstadoVacio } from '../../components/ui/EstadoVacio';
import { Etiqueta } from '../../components/ui/Etiqueta';
import { Skeleton } from '../../components/ui/Skeleton';
import { Tarjeta } from '../../components/ui/Tarjeta';

type ActuacionDia = {
  id_actuacion: string;
  fecha?: string;
  hora_inicio?: string;
  artista_nombre_snapshot?: string;
  local_nombre_snapshot?: string;
  id_local?: string;
  importe_previsto?: number | null;
  importe_final?: number | null;
};

type LocalParipe = {
  id_Locales?: string;
  nombre?: string;
  Nombre?: string;
  agoraCode?: string;
  AgoraCode?: string;
};

function num(v: unknown): number {
  if (v == null || v === '') return 0;
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function addDaysIso(iso: string, delta: number): string {
  const d = new Date(iso + 'T12:00:00');
  d.setDate(d.getDate() + delta);
  return d.toISOString().slice(0, 10);
}

function formatFechaLargaEs(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const meses = [
    'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
    'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
  ];
  const dias = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  const d = new Date(iso + 'T12:00:00');
  const dayName = dias[d.getDay()] ?? '';
  const cap = dayName ? dayName.charAt(0).toUpperCase() + dayName.slice(1) : '';
  return `${cap}, ${d.getDate()} de ${meses[d.getMonth()]} de ${d.getFullYear()}`;
}

/** Minutos desde medianoche para ordenar conciertos (menor = más arriba). Sin hora válida al final. */
function minutosHoraInicio(hora: string | undefined): number {
  const s = String(hora ?? '').trim();
  const m = s.match(/^(\d{1,2}):(\d{2})/);
  if (!m) return 24 * 60 + 999;
  const hh = Math.min(23, Math.max(0, parseInt(m[1], 10)));
  const mm = Math.min(59, Math.max(0, parseInt(m[2], 10)));
  return hh * 60 + mm;
}

function iniciales(nombre: string): string {
  const partes = nombre.split(/\s+/).filter(Boolean);
  if (partes.length === 0) return '?';
  const primera = partes[0].charAt(0);
  const segunda = partes.length > 1 ? partes[1].charAt(0) : '';
  return (primera + segunda).toUpperCase() || '?';
}

/** Importe a pagar por actuación: final si existe, si no previsto. */
function importeMusicoActuacion(a: ActuacionDia): number {
  if (a.importe_final != null && !Number.isNaN(Number(a.importe_final))) return num(a.importe_final);
  return num(a.importe_previsto);
}

export default function ActuacionesIndexScreen() {
  const router = useRouter();
  const { hasPermiso } = useAuth();
  const { isPhone, isTablet, isDesktop } = useBreakpoint();
  const puedeArtistas = puedeGestionarArtistas(hasPermiso);
  const puedeProgramacion = puedeProgramacionActuaciones(hasPermiso);

  const [diaSeleccionado, setDiaSeleccionado] = useState<string>(() => fechaJornadaNegocioIso());
  const [actuaciones, setActuaciones] = useState<ActuacionDia[]>([]);
  const [localesParipe, setLocalesParipe] = useState<LocalParipe[]>([]);
  const [previsionPorWorkplace, setPrevisionPorWorkplace] = useState<Record<string, number>>({});
  const [loadingActs, setLoadingActs] = useState(true);
  const [loadingPrev, setLoadingPrev] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const diaSeleccionadoRef = useRef(diaSeleccionado);
  diaSeleccionadoRef.current = diaSeleccionado;

  const locPorIdLocal = useMemo(() => {
    const m = new Map<string, LocalParipe>();
    for (const l of localesParipe) {
      const id = formatId6(String(l.id_Locales ?? ''));
      if (id) m.set(id, l);
    }
    return m;
  }, [localesParipe]);

  const cargarLocales = useCallback(() => {
    apiFetch('/api/locales?grupoParipe=1')
      .then((r) => r.json())
      .then((d: { locales?: LocalParipe[] }) => setLocalesParipe(Array.isArray(d.locales) ? d.locales : []))
      .catch(() => setLocalesParipe([]));
  }, []);

  const cargarActuacionesDia = useCallback(async (fecha: string) => {
    setLoadingActs(true);
    setError(null);
    const qs = new URLSearchParams();
    qs.set('fechaDesde', fecha);
    qs.set('fechaHasta', fecha);
    try {
      const r = await apiFetch(`/api/actuaciones?${qs.toString()}`);
      const d = await r.json();
      if (fecha !== diaSeleccionadoRef.current) return;
      if (d.error) setError(d.error);
      setActuaciones(Array.isArray(d.actuaciones) ? d.actuaciones : []);
    } catch (e) {
      if (fecha !== diaSeleccionadoRef.current) return;
      setError(e instanceof Error ? e.message : 'Error de red');
      setActuaciones([]);
    } finally {
      if (fecha === diaSeleccionadoRef.current) setLoadingActs(false);
    }
  }, []);

  const previsionToken = useRef(0);

  const cargarPrevisiones = useCallback(
    async (fecha: string, acts: ActuacionDia[]) => {
      const token = ++previsionToken.current;
      const sigueVigente = () =>
        token === previsionToken.current && fecha === diaSeleccionadoRef.current;
      const workplaceIds = new Set<string>();
      for (const a of acts) {
        const rawId = String(a.id_local ?? '').trim();
        if (!rawId) continue;
        const loc = locPorIdLocal.get(formatId6(rawId));
        const wp = (loc?.agoraCode ?? loc?.AgoraCode ?? '').toString().trim();
        if (wp) workplaceIds.add(wp);
      }
      if (workplaceIds.size === 0) {
        if (sigueVigente()) {
          setPrevisionPorWorkplace({});
          setLoadingPrev(false);
        }
        return;
      }
      setLoadingPrev(true);
      const next: Record<string, number> = {};
      try {
        await Promise.all(
          [...workplaceIds].map(async (wp) => {
            try {
              const filas = await obtenerFilasObjetivos(API_URL, wp, fecha, fecha);
              const fila = filas.find((x) => x.Fecha === fecha);
              next[wp] = fila?.TotalFacturadoComparativa ?? 0;
            } catch {
              next[wp] = 0;
            }
          }),
        );
      } finally {
        if (!sigueVigente()) return;
        setPrevisionPorWorkplace(next);
        setLoadingPrev(false);
      }
    },
    [locPorIdLocal],
  );

  /** Al volver a esta pantalla (p. ej. desde Programación), recarga actuaciones del día actual. */
  useFocusEffect(
    useCallback(() => {
      cargarLocales();
      void cargarActuacionesDia(diaSeleccionadoRef.current);
    }, [cargarLocales, cargarActuacionesDia]),
  );

  useEffect(() => {
    setPrevisionPorWorkplace({});
    setLoadingPrev(false);
    void cargarActuacionesDia(diaSeleccionado);
  }, [diaSeleccionado, cargarActuacionesDia]);

  useEffect(() => {
    if (loadingActs) return;
    void cargarPrevisiones(diaSeleccionado, actuaciones);
  }, [diaSeleccionado, actuaciones, loadingActs, localesParipe, cargarPrevisiones]);

  const agrupado = useMemo(() => {
    const map = new Map<
      string,
      { idKey: string; nombreLocal: string; workplaceId: string; acts: ActuacionDia[] }
    >();
    for (const a of actuaciones) {
      const rawId = String(a.id_local ?? '').trim();
      const nombreSnapshot = a.local_nombre_snapshot?.trim() || '';
      const idKey = rawId ? formatId6(rawId) : `nombre:${nombreSnapshot || 'sin-local'}`;
      const loc = rawId ? locPorIdLocal.get(idKey) : undefined;
      const nombreLocal =
        nombreSnapshot || loc?.nombre || loc?.Nombre || (rawId ? idKey : 'Local');
      const workplaceId = (loc?.agoraCode ?? loc?.AgoraCode ?? '').toString().trim();
      if (!map.has(idKey || '_')) {
        map.set(idKey || '_', {
          idKey: idKey || '_',
          nombreLocal,
          workplaceId,
          acts: [],
        });
      }
      map.get(idKey || '_')!.acts.push(a);
    }
    const list = [...map.values()];
    list.sort((a, b) =>
      a.nombreLocal.localeCompare(b.nombreLocal, 'es', { sensitivity: 'base' }),
    );
    for (const g of list) {
      g.acts.sort(
        (x, y) => minutosHoraInicio(x.hora_inicio) - minutosHoraInicio(y.hora_inicio),
      );
    }
    return list;
  }, [actuaciones, locPorIdLocal]);

  const totalDiaMusico = useMemo(
    () => actuaciones.reduce((s, a) => s + importeMusicoActuacion(a), 0),
    [actuaciones],
  );

  const tocarFecha = { minWidth: MIN_TOUCH, minHeight: MIN_TOUCH };

  const fechaNav = (
    <View style={[styles.fechaNav, isPhone && styles.fechaNavLlena]}>
      <TouchableOpacity
        onPress={() => {
          setLoadingActs(true);
          setDiaSeleccionado((d) => addDaysIso(d, -1));
        }}
        style={[styles.fechaNavBtn, tocarFecha]}
        accessibilityRole="button"
        accessibilityLabel="Día anterior"
      >
        <MaterialIcons name="chevron-left" size={26} color={colors.textStrong} />
      </TouchableOpacity>
      <View style={[styles.fechaNavCenter, isPhone ? styles.fechaNavCenterLlena : styles.fechaNavCenterTope]}>
        <Text style={styles.fechaNavTitulo} numberOfLines={2}>
          {formatFechaLargaEs(diaSeleccionado)}
        </Text>
        <TouchableOpacity
          onPress={() => {
            const hoy = fechaJornadaNegocioIso();
            if (hoy === diaSeleccionadoRef.current) return;
            setLoadingActs(true);
            setDiaSeleccionado(hoy);
          }}
          style={[styles.hoyLink, tocarFecha]}
          accessibilityRole="button"
          accessibilityLabel="Ir a hoy"
        >
          <Text style={styles.hoyLinkText}>Hoy</Text>
        </TouchableOpacity>
      </View>
      <TouchableOpacity
        onPress={() => {
          setLoadingActs(true);
          setDiaSeleccionado((d) => addDaysIso(d, 1));
        }}
        style={[styles.fechaNavBtn, tocarFecha]}
        accessibilityRole="button"
        accessibilityLabel="Día siguiente"
      >
        <MaterialIcons name="chevron-right" size={26} color={colors.textStrong} />
      </TouchableOpacity>
    </View>
  );

  const selector = (
    <View style={[styles.segmentado, isPhone && styles.segmentadoLleno]} accessibilityRole="tablist">
      {(
        [
          { id: 'dia', titulo: 'Día', permitido: true, ruta: null },
          { id: 'artistas', titulo: 'Artistas', permitido: puedeArtistas, ruta: '/actuaciones/artistas' },
          { id: 'programacion', titulo: 'Programación', permitido: puedeProgramacion, ruta: '/actuaciones/programacion' },
        ] as const
      ).map((op) => {
        const activo = op.id === 'dia';
        return (
          <TouchableOpacity
            key={op.id}
            disabled={!op.permitido}
            onPress={() => {
              if (op.ruta) router.push(op.ruta as never);
            }}
            style={[
              styles.segmentoOpt,
              isPhone && styles.segmentoOptLleno,
              activo && styles.segmentoOptOn,
              !op.permitido && styles.segmentoOff,
            ]}
            accessibilityRole="tab"
            accessibilityState={{ selected: activo, disabled: !op.permitido }}
          >
            <Text
              style={[styles.segmentoText, activo && styles.segmentoTextOn]}
              numberOfLines={1}
            >
              {op.titulo}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );

  const kpi = (
    <View style={[styles.kpi, !isDesktop && styles.kpiLleno]}>
      <Text style={styles.kpiEtiqueta}>Total del día</Text>
      {loadingActs ? (
        <Skeleton ancho={108} alto={24} />
      ) : (
        <Text style={styles.kpiValor}>{error ? '—' : formatMoneda(totalDiaMusico)}</Text>
      )}
    </View>
  );

  const titulo = <Text style={styles.titulo}>Actuaciones</Text>;

  return (
    <View style={styles.pantalla}>
      {isDesktop ? (
        <View style={styles.cabecera}>
          <View style={[styles.cabeceraFila, styles.cabeceraIzquierda]}>
            {titulo}
            {selector}
          </View>
          <View style={styles.cabeceraDerecha}>
            {fechaNav}
            {kpi}
          </View>
        </View>
      ) : isTablet ? (
        <View style={styles.cabeceraPila}>
          {titulo}
          <View style={styles.cabeceraFila}>
            {selector}
            {fechaNav}
          </View>
          {kpi}
        </View>
      ) : (
        <View style={styles.cabeceraPila}>
          {titulo}
          {selector}
          {fechaNav}
          {kpi}
        </View>
      )}

      {loadingPrev && !loadingActs && agrupado.length > 0 ? (
        <Text style={styles.hintPrevision}>Actualizando previsión de facturación…</Text>
      ) : null}
      {loadingActs ? (
        <View style={styles.rejilla}>
          <View style={[styles.grupo, isDesktop && styles.grupoTres]}>
            <Tarjeta style={styles.tarjetaCuerpo}>
              <Skeleton ancho="55%" alto={18} />
              <View style={styles.cifras}>
                <Skeleton ancho="30%" alto={36} />
                <Skeleton ancho="30%" alto={36} />
                <Skeleton ancho="30%" alto={36} />
              </View>
              <Skeleton alto={MIN_TOUCH} />
              <Skeleton alto={MIN_TOUCH} />
            </Tarjeta>
          </View>
        </View>
      ) : (
        <ScrollView
          style={styles.listaScroll}
          contentContainerStyle={styles.listaScrollContent}
          showsVerticalScrollIndicator
        >
          {error ? (
            <EstadoVacio icon="error-outline" mensaje={error} />
          ) : agrupado.length === 0 ? (
            <EstadoVacio icon="event-busy" mensaje="No hay actuaciones este día." />
          ) : (
            <View style={styles.rejilla}>
              {agrupado.map((grupo) => {
                const gastoLocal = grupo.acts.reduce((s, a) => s + importeMusicoActuacion(a), 0);
                const prev = grupo.workplaceId ? previsionPorWorkplace[grupo.workplaceId] : undefined;
                const hayPrevision = prev != null;
                const prevNum = prev ?? 0;
                const ratioPct = hayPrevision && prevNum > 0 && gastoLocal >= 0 ? (gastoLocal / prevNum) * 100 : null;
                const cifras = (
                  <View style={styles.cifras}>
                    <View style={styles.cifra}>
                      <Text style={styles.cifraEtiqueta}>Previsión</Text>
                      {hayPrevision ? (
                        <Text style={styles.cifraValor}>{formatMoneda(prevNum)}</Text>
                      ) : (
                        <Text style={styles.pillTextoVacio}>—</Text>
                      )}
                    </View>
                    <View style={styles.cifra}>
                      <Text style={styles.cifraEtiqueta}>Ratio</Text>
                      {hayPrevision && ratioPct != null ? (
                        <Etiqueta texto={`${ratioPct.toFixed(1)} %`} tono="info" />
                      ) : (
                        <Text style={styles.pillTextoVacio}>—</Text>
                      )}
                    </View>
                    <View style={styles.cifra}>
                      <Text style={styles.cifraEtiqueta}>Caché</Text>
                      <Text style={styles.cifraValor}>{formatMoneda(gastoLocal)}</Text>
                    </View>
                  </View>
                );
                const filas = grupo.acts.map((a) => {
                  const imp = importeMusicoActuacion(a);
                  const hora = a.hora_inicio?.trim() || '—';
                  const art = a.artista_nombre_snapshot?.trim() || '—';
                  const cuerpo = (
                    <>
                      <Text style={styles.filaHora}>{hora}</Text>
                      <View style={styles.avatar}>
                        <Text style={styles.avatarText}>{iniciales(art)}</Text>
                      </View>
                      <Text style={styles.filaArtista} numberOfLines={2}>{art}</Text>
                      <Text style={styles.filaImporte}>{formatMoneda(imp)}</Text>
                    </>
                  );
                  if (isPhone) {
                    return (
                      <Tarjeta key={a.id_actuacion} style={styles.filaAct}>
                        {cuerpo}
                      </Tarjeta>
                    );
                  }
                  return (
                    <View key={a.id_actuacion} style={[styles.filaAct, { minHeight: MIN_TOUCH }]}>
                      {cuerpo}
                    </View>
                  );
                });
                return (
                  <View key={grupo.idKey} style={[styles.grupo, isDesktop && styles.grupoTres]}>
                    <Tarjeta style={styles.tarjetaCuerpo}>
                      <View style={styles.localCabecera}>
                        <View style={styles.localNombreFila}>
                          <MaterialIcons name="place" size={18} color={colors.accent} />
                          <Text style={styles.localNombre} numberOfLines={1}>{grupo.nombreLocal}</Text>
                        </View>
                        {cifras}
                      </View>
                      {isPhone ? null : filas}
                    </Tarjeta>
                    {isPhone ? filas : null}
                  </View>
                );
              })}
            </View>
          )}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  pantalla: {
    flex: 1,
    minHeight: 0,
    padding: SPACING.lg,
    backgroundColor: colors.bg,
    gap: SPACING.md,
  },
  cabecera: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.lg,
  },
  cabeceraPila: { gap: SPACING.sm },
  cabeceraDerecha: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, flexShrink: 0 },
  cabeceraIzquierda: { flexShrink: 1, minWidth: 0 },
  cabeceraFila: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
    flexWrap: 'wrap',
  },
  titulo: {
    fontSize: fontSizes[20],
    fontFamily: fontFamily.bold,
    fontWeight: typography.titulo.fontWeight,
    color: colors.textStrong,
  },
  segmentado: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    backgroundColor: colors.navActive,
    borderRadius: radius.md,
    padding: 2,
  },
  segmentadoLleno: { alignSelf: 'stretch' },
  segmentoOpt: {
    justifyContent: 'center',
    alignItems: 'center',
    minHeight: MIN_TOUCH,
    paddingHorizontal: SPACING.md,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  segmentoOptLleno: { flex: 1 },
  segmentoOptOn: { backgroundColor: colors.surface, borderColor: colors.border },
  segmentoOff: { opacity: 0.4 },
  segmentoText: {
    fontSize: fontSizes[13],
    fontFamily: fontFamily.medium,
    fontWeight: typography.nav.fontWeight,
    color: colors.textMuted,
  },
  segmentoTextOn: {
    color: colors.textStrong,
    fontFamily: fontFamily.semibold,
    fontWeight: typography.boton.fontWeight,
  },
  fechaNav: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 0,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
  },
  fechaNavLlena: { alignSelf: 'stretch' },
  fechaNavBtn: { alignItems: 'center', justifyContent: 'center' },
  fechaNavCenter: { alignItems: 'center', minWidth: 0, paddingHorizontal: SPACING.xs },
  fechaNavCenterLlena: { flex: 1 },
  fechaNavCenterTope: { maxWidth: 280 },
  fechaNavTitulo: {
    fontSize: fontSizes[14],
    fontFamily: fontFamily.semibold,
    fontWeight: typography.boton.fontWeight,
    color: colors.textStrong,
    textAlign: 'center',
  },
  hoyLink: { justifyContent: 'center', paddingHorizontal: SPACING.sm },
  hoyLinkText: {
    fontSize: fontSizes[13],
    color: colors.accent,
    fontFamily: fontFamily.semibold,
    fontWeight: typography.boton.fontWeight,
  },
  kpi: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    gap: SPACING.xs,
    flexShrink: 0,
  },
  kpiLleno: { alignSelf: 'stretch' },
  kpiEtiqueta: {
    fontSize: fontSizes[12],
    fontFamily: fontFamily.regular,
    color: colors.textMuted,
  },
  kpiValor: {
    fontVariant: ['tabular-nums'],
    fontSize: fontSizes[20],
    fontFamily: fontFamily.bold,
    fontWeight: typography.titulo.fontWeight,
    color: colors.textStrong,
  },
  hintPrevision: {
    fontFamily: fontFamily.regular,
    fontSize: fontSizes[12],
    color: colors.textMuted,
  },
  listaScroll: { flex: 1, minHeight: 0 },
  listaScrollContent: { paddingBottom: SPACING.lg },
  rejilla: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
    marginHorizontal: -SPACING.sm,
  },
  grupo: { width: '100%', gap: SPACING.sm, paddingHorizontal: SPACING.sm, marginBottom: SPACING.md },
  grupoTres: { width: '33.333%' },
  tarjetaCuerpo: { gap: SPACING.sm },
  localCabecera: { gap: SPACING.sm },
  localNombreFila: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs, flex: 1, minWidth: 0 },
  localNombre: {
    flex: 1,
    fontSize: fontSizes[16],
    fontFamily: fontFamily.bold,
    fontWeight: typography.titulo.fontWeight,
    color: colors.textStrong,
  },
  cifras: { flexDirection: 'row', justifyContent: 'space-between', gap: SPACING.sm },
  cifra: { gap: SPACING.xs, alignItems: 'flex-start', flex: 1 },
  cifraEtiqueta: {
    fontSize: fontSizes[12],
    fontFamily: fontFamily.regular,
    color: colors.textMuted,
  },
  cifraValor: {
    fontVariant: ['tabular-nums'],
    fontSize: fontSizes[14],
    fontFamily: fontFamily.bold,
    fontWeight: typography.titulo.fontWeight,
    color: colors.textStrong,
  },
  pillTextoVacio: { fontSize: fontSizes[12], fontFamily: fontFamily.regular, color: colors.textMuted },
  filaAct: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  filaHora: {
    fontVariant: ['tabular-nums'],
    fontSize: fontSizes[13],
    fontFamily: fontFamily.semibold,
    fontWeight: typography.boton.fontWeight,
    color: colors.accent,
    width: 48,
    flexShrink: 0,
  },
  avatar: {
    width: 32,
    height: 32,
    borderRadius: radius.pill,
    backgroundColor: colors.accentMuted,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  avatarText: {
    fontSize: fontSizes[12],
    fontFamily: fontFamily.bold,
    fontWeight: typography.titulo.fontWeight,
    color: statusColors.info.text,
  },
  filaArtista: {
    flex: 1,
    minWidth: 0,
    fontSize: fontSizes[14],
    fontFamily: fontFamily.semibold,
    fontWeight: typography.boton.fontWeight,
    color: colors.textStrong,
  },
  filaImporte: {
    fontVariant: ['tabular-nums'],
    fontSize: fontSizes[14],
    fontFamily: fontFamily.bold,
    fontWeight: typography.titulo.fontWeight,
    color: colors.textStrong,
    flexShrink: 0,
  },
});
