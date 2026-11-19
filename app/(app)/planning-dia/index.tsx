import { View, Text, StyleSheet, TouchableOpacity, ScrollView, Alert, Platform } from 'react-native';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { MaterialIcons } from '@expo/vector-icons';
import { useAuth } from '../../contexts/AuthContext';
import { useHubNavGrid } from '../../hooks/useHubNavGrid';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { hubCardSpanWidthPercent, hubCardWidthPercent } from '../../constants/layout';
import { fechaJornadaNegocioIso } from '../../lib/jornadaNegocio';
import { hubAccentById } from '../../lib/hubNavAccent';
import { apiFetch } from '../../utils/api';
import { abrirEnlaceExterno } from '../../utils/enlaceExterno';
import {
  type EnlacePlanning,
  enlacesDesdeItemAjuste,
  enlacePlanningVisible,
  iconoEnlaceValido,
} from '../../lib/planningEnlaces';
import { EstrellaFavorito } from '../../components/EstrellaFavorito';
import { HubNavCard, HubNavGrid } from '../../components/ui/HubNavCard';
import { SoftPulseBorderWrap } from '../../components/ui/SoftPulseBorderWrap';
import { ObjetivoMensualCard, type ObjetivoMensualLocal } from '../../components/ObjetivoMensualCard';
import { CampanasActivasPlanningCard } from '../../components/CampanasActivasPlanningCard';
import { TopCamarerosPlanningCard } from '../../components/TopCamarerosPlanningCard';
import { prefetchTopCamarerosPlanning } from '../../lib/topCamarerosPlanningCache';
import {
  puedeVerActuacionesPlanning,
  puedeVerActivacionesPlanning,
  puedeVerArqueoCaja,
} from '../../lib/permisosModulos';
import {
  colors,
  fontFamily,
  fontSizes,
  typography,
  sidebar,
  SPACING,
} from '../../constants/theme';

type IconName = React.ComponentProps<typeof MaterialIcons>['name'];

type TarjetaInterna = {
  id: string;
  label: string;
  descripcion: string;
  icon: IconName;
  ruta: string;
  permiso: string;
  variant?: 'default' | 'accent';
};

const TARJETAS_INTERNAS: TarjetaInterna[] = [
  {
    id: 'inventario',
    label: 'Inventario',
    descripcion: 'Contar el almacén sin ver el stock teórico',
    icon: 'inventory',
    ruta: '/planning-dia/inventario',
    permiso: 'inventario.contar',
  },
  {
    id: 'cuadrante',
    label: 'Cuadrante de personal',
    descripcion: 'Turnos vs fichajes (Factorial HR) por local y fechas',
    icon: 'groups',
    ruta: '/planning-dia/cuadrante',
    permiso: 'planning_dia.ver',
  },
  {
    id: 'hacer-pedido',
    label: 'Hacer pedido',
    descripcion: 'Crear un pedido del local y enviarlo al almacén',
    icon: 'local-shipping',
    ruta: '/compras/pedidos?vista=tarjetas',
    permiso: 'pedidos.ver',
  },
  {
    id: 'almacen',
    label: 'Preparar pedidos',
    descripcion: 'Almacén: preparar los pedidos enviados por los locales',
    icon: 'inventory-2',
    ruta: '/compras/almacen',
    permiso: 'pedidos.preparar',
    variant: 'accent',
  },
  {
    id: 'actuaciones',
    label: 'Actuaciones del día',
    descripcion: 'Músicos del día, firma, observaciones y valoración',
    icon: 'mic',
    ruta: '/planning-dia/actuaciones',
    permiso: 'actuaciones.ver',
  },
  {
    id: 'arqueo-caja',
    label: 'Arqueo de Caja',
    descripcion: 'Cuadrar y cerrar caja al final del día',
    icon: 'account-balance-wallet',
    ruta: '/cajas/arqueo-caja',
    permiso: 'cierres.ver',
  },
  {
    id: 'activaciones',
    label: 'Activaciones del día',
    descripcion: 'Campañas de marca programadas para hoy en tu local',
    icon: 'celebration',
    ruta: '/planning-dia/activaciones-dia',
    permiso: 'activaciones.ver',
  },
  {
    id: 'limpieza',
    label: 'Limpieza de hoy',
    descripcion: 'Checklist de limpieza pendiente por local con foto y firma',
    icon: 'cleaning-services',
    ruta: '/mantenimiento/limpieza/registros',
    permiso: 'limpieza.ver',
  },
  {
    id: 'mis-tareas',
    label: 'Mis tareas',
    descripcion: 'Tareas abiertas asignadas a ti',
    icon: 'assignment',
    ruta: '/proyectos/mis-tareas',
    permiso: 'proyectos.ver',
  },
  {
    id: 'reportar-incidencia',
    label: 'Reportar incidencia',
    descripcion: 'Avisar de una avería o incidencia en el local',
    icon: 'report-problem',
    ruta: '/mantenimiento/reportar',
    permiso: 'mantenimiento.crear',
  },
];

function aviso(msg: string) {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    window.alert(msg);
  } else {
    Alert.alert('Planning del día', msg);
  }
}

export default function PlanningDiaIndexScreen() {
  const router = useRouter();
  const { hasPermiso } = useAuth();
  const { compact } = useHubNavGrid();
  const { width, isPhone, isPortrait } = useBreakpoint();
  // El menú lateral resta ancho real. Tres tarjetas de objetivo no caben en una tablet
  // aunque la ventana supere 1024 px.
  const anchoContenido = Math.max(0, width - (isPhone ? 0 : sidebar.widthExpanded) - SPACING.xl * 2);
  const cabeFilaKpis = anchoContenido >= 320 * 3 + SPACING.md * 2;
  const apilarKpis = !cabeFilaKpis;
  const columnasHub = isPhone ? 1 : isPortrait && !cabeFilaKpis ? 1 : cabeFilaKpis ? 3 : 2;
  const cardWidth = hubCardWidthPercent(columnasHub);
  const anchoFila = apilarKpis ? '100%' : hubCardSpanWidthPercent(columnasHub, columnasHub);
  const [activacionesHoy, setActivacionesHoy] = useState(0);
  const [actuacionesHoy, setActuacionesHoy] = useState(0);
  const [limpiezaHoy, setLimpiezaHoy] = useState(0);
  const [tareasVencidas, setTareasVencidas] = useState(0);
  const [objetivoLocalIdx, setObjetivoLocalIdx] = useState(0);
  const [objetivoLocales, setObjetivoLocales] = useState<ObjetivoMensualLocal[]>([]);
  const [enlacesExternos, setEnlacesExternos] = useState<EnlacePlanning[]>([]);
  const puedeObjetivoCard = hasPermiso('planning_dia.objetivo_card');
  const puedeCampanasActivas = hasPermiso('incentivos_producto.ver');
  const puedeTopCamareros = hasPermiso('top.ver');
  const muestraFilaSuperior = puedeObjetivoCard || puedeCampanasActivas || puedeTopCamareros;
  const localIdObjetivo = objetivoLocales[objetivoLocalIdx]?.localId ?? null;

  useEffect(() => {
    if (!hasPermiso('top.ver') || objetivoLocales.length === 0) return;
    prefetchTopCamarerosPlanning(objetivoLocales.map((l) => l.localId));
  }, [objetivoLocales, hasPermiso]);

  const tarjetaInternaVisible = useCallback(
    (t: TarjetaInterna) => {
      if (t.id === 'inventario') return hasPermiso('inventario.contar') || hasPermiso('inventario.gestionar');
      if (t.id === 'actuaciones') return puedeVerActuacionesPlanning(hasPermiso);
      if (t.id === 'activaciones') return puedeVerActivacionesPlanning(hasPermiso);
      if (t.id === 'arqueo-caja') return puedeVerArqueoCaja(hasPermiso);
      if (t.id === 'limpieza') return hasPermiso('limpieza.ver');
      return hasPermiso(t.permiso);
    },
    [hasPermiso],
  );

  const cargarEnlacesExternos = useCallback(async () => {
    if (!hasPermiso('planning_dia.ver')) {
      setEnlacesExternos([]);
      return;
    }
    try {
      const r = await apiFetch('/api/ajustes/planning_dia/enlaces');
      const d = await r.json();
      if (r.ok && d?.item) {
        setEnlacesExternos(enlacesDesdeItemAjuste(d.item as Record<string, unknown>));
      } else {
        setEnlacesExternos([]);
      }
    } catch {
      setEnlacesExternos([]);
    }
  }, [hasPermiso]);

  const abrirEnlace = useCallback(async (url: string) => {
    const res = await abrirEnlaceExterno(url);
    if (!res.ok) aviso(res.error);
  }, []);

  const cargarContadoresDia = useCallback(async () => {
    const fecha = encodeURIComponent(fechaJornadaNegocioIso());

    if (!puedeVerActivacionesPlanning(hasPermiso)) {
      setActivacionesHoy(0);
    } else {
      try {
        const r = await apiFetch(`/api/activaciones/sesiones/pendientes-dia?fecha=${fecha}`);
        const d = await r.json();
        setActivacionesHoy(r.ok ? Number(d.total) || 0 : 0);
      } catch {
        setActivacionesHoy(0);
      }
    }

    if (!puedeVerActuacionesPlanning(hasPermiso)) {
      setActuacionesHoy(0);
    } else {
      try {
        const r = await apiFetch(`/api/actuaciones/dia/total?fecha=${fecha}`);
        const d = await r.json();
        setActuacionesHoy(r.ok ? Number(d.total) || 0 : 0);
      } catch {
        setActuacionesHoy(0);
      }
    }

    if (!hasPermiso('limpieza.ver')) {
      setLimpiezaHoy(0);
    } else {
      try {
        const r = await apiFetch(`/api/limpieza/registros/pendientes-dia?fecha=${fecha}`);
        const d = await r.json();
        setLimpiezaHoy(r.ok ? Number(d.total) || 0 : 0);
      } catch {
        setLimpiezaHoy(0);
      }
    }

    if (!hasPermiso('proyectos.ver')) {
      setTareasVencidas(0);
    } else {
      try {
        const r = await apiFetch('/api/tareas/mias?limite=1');
        const d = await r.json();
        setTareasVencidas(r.ok ? Number(d.vencidas) || 0 : 0);
      } catch {
        setTareasVencidas(0);
      }
    }
  }, [hasPermiso]);

  useFocusEffect(
    useCallback(() => {
      cargarContadoresDia();
      cargarEnlacesExternos();
    }, [cargarContadoresDia, cargarEnlacesExternos]),
  );

  const enlacesVisibles = useMemo(
    () => enlacesExternos.filter((e) => enlacePlanningVisible(e, hasPermiso)),
    [enlacesExternos, hasPermiso],
  );

  const tarjetasInternasVisibles = useMemo(
    () => TARJETAS_INTERNAS.filter((t) => tarjetaInternaVisible(t)),
    [tarjetaInternaVisible],
  );

  const hayContenido = tarjetasInternasVisibles.length > 0 || enlacesVisibles.length > 0;

  const objetivosThirdStyle = useMemo(
    () => [
      styles.objetivosThird,
      apilarKpis && styles.objetivosThirdStack,
    ],
    [apilarKpis],
  );

  const hubItems = useMemo(() => {
    type Item =
      | {
          kind: 'internal';
          id: string;
          label: string;
          descripcion: string;
          icon: IconName;
          ruta: string;
          permiso: string;
          variant?: 'default' | 'accent';
          badgeCount?: number;
        }
      | {
          kind: 'external';
          id: string;
          label: string;
          descripcion: string;
          icon: IconName;
          url: string;
        };

    const internas: Item[] = tarjetasInternasVisibles.map((t) => ({
      kind: 'internal',
      id: t.id,
      label: t.label,
      descripcion:
        t.id === 'mis-tareas' && tareasVencidas > 0
          ? `Tareas abiertas asignadas a ti · ${tareasVencidas} vencida${tareasVencidas === 1 ? '' : 's'}`
          : t.descripcion,
      icon: t.icon,
      ruta: t.ruta,
      permiso: t.permiso,
      variant: t.variant,
      badgeCount:
        t.id === 'activaciones'
          ? activacionesHoy
          : t.id === 'actuaciones'
            ? actuacionesHoy
            : t.id === 'limpieza'
              ? limpiezaHoy
              : t.id === 'mis-tareas' && tareasVencidas > 0
                ? tareasVencidas
                : undefined,
    }));

    const externas: Item[] = enlacesVisibles.map((e) => ({
      kind: 'external',
      id: e.id,
      label: e.label,
      descripcion: e.descripcion ?? 'Abre enlace externo en nueva pestaña',
      icon: iconoEnlaceValido(e.icon) as IconName,
      url: e.url,
    }));

    return [...internas, ...externas].sort((a, b) => a.label.localeCompare(b.label, 'es'));
  }, [tarjetasInternasVisibles, enlacesVisibles, activacionesHoy, actuacionesHoy, limpiezaHoy, tareasVencidas]);

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <TouchableOpacity onPress={() => router.push('/' as never)} style={styles.backBtn}>
          <MaterialIcons name="arrow-back" size={22} color={colors.textPrimary} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Planning del día</Text>
          <Text style={styles.subtitle}>Acciones rápidas del día a día</Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent}>
        {!hayContenido && !muestraFilaSuperior ? (
          <View style={styles.emptyBox}>
            <MaterialIcons name="lock-outline" size={28} color={colors.textMuted} />
            <Text style={styles.emptyText}>
              No tienes permisos para acceder a las acciones del día.
            </Text>
          </View>
        ) : (
          <>
            {muestraFilaSuperior ? (
              <View
                style={[
                  styles.objetivosRow,
                  { width: anchoFila },
                  apilarKpis && styles.objetivosRowStack,
                ]}
              >
                {puedeObjetivoCard ? (
                  <View style={objetivosThirdStyle}>
                    <ObjetivoMensualCard
                      localIndex={objetivoLocalIdx}
                      onLocalIndexChange={setObjetivoLocalIdx}
                      onLocalesLoaded={setObjetivoLocales}
                      style={apilarKpis ? styles.kpiCardStack : undefined}
                    />
                  </View>
                ) : null}
                {puedeCampanasActivas ? (
                  <View style={objetivosThirdStyle}>
                    <CampanasActivasPlanningCard
                      localId={localIdObjetivo}
                      filtrarPorLocal={puedeObjetivoCard}
                      localIndex={objetivoLocalIdx}
                      style={apilarKpis ? styles.kpiCardStack : undefined}
                    />
                  </View>
                ) : null}
                {puedeTopCamareros ? (
                  <View style={objetivosThirdStyle}>
                    <TopCamarerosPlanningCard
                      localId={localIdObjetivo}
                      filtrarPorLocal={puedeObjetivoCard}
                      localIndex={objetivoLocalIdx}
                      style={apilarKpis ? styles.kpiCardStack : undefined}
                    />
                  </View>
                ) : null}
              </View>
            ) : null}
            {muestraFilaSuperior ? (
              <View style={[styles.sectionDivider, { width: anchoFila }]} />
            ) : null}
            <HubNavGrid>
            {hubItems.map((item) => {
              const accent = hubAccentById(item.id);
              if (item.kind === 'internal') {
                const esHacerPedido = item.id === 'hacer-pedido';
                const tarjeta = (
                  <HubNavCard
                    key={item.id}
                    label={item.label}
                    description={item.descripcion}
                    icon={item.icon}
                    accentBg={esHacerPedido ? '#fce7f3' : accent.accentBg}
                    accentFg={esHacerPedido ? '#db2777' : accent.accentFg}
                    variant={item.variant === 'accent' ? 'accent' : 'default'}
                    width={esHacerPedido ? '100%' : cardWidth}
                    compact={compact}
                    badgeCount={item.badgeCount}
                    onPress={() => router.push(item.ruta as never)}
                    style={esHacerPedido ? { backgroundColor: '#fdf2f8', borderColor: 'transparent' } : undefined}
                    trailing={
                      <EstrellaFavorito
                        favorito={{
                          route: item.ruta,
                          label: item.label,
                          icon: item.icon,
                          permiso: item.permiso,
                        }}
                      />
                    }
                  />
                );
                if (!esHacerPedido) return tarjeta;
                return (
                  <SoftPulseBorderWrap
                    key={item.id}
                    preset="favoritos"
                    borderRadius={8}
                    style={{ width: cardWidth }}
                  >
                    {tarjeta}
                  </SoftPulseBorderWrap>
                );
              }
              return (
                <HubNavCard
                  key={`ext-${item.id}`}
                  label={item.label}
                  description={item.descripcion}
                  icon={item.icon}
                  accentBg={accent.accentBg}
                  accentFg={accent.accentFg}
                  width={cardWidth}
                  compact={compact}
                  onPress={() => { void abrirEnlace(item.url); }}
                />
              );
            })}
          </HubNavGrid>
          </>
        )}
      </ScrollView>
    </View>
  );
}

/** Entre radius.sm (6) y radius.md (10). */
const RADIO_MEDIO = 8;

const styles = StyleSheet.create({
  container: { flex: 1, padding: SPACING.xl, backgroundColor: colors.bg },
  headerRow: { flexDirection: 'row', alignItems: 'center', marginBottom: SPACING.lg, gap: 10 },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: RADIO_MEDIO,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
  },
  title: {
    fontFamily: fontFamily.semibold,
    fontSize: fontSizes[24],
    fontWeight: typography.boton.fontWeight,
    lineHeight: 30,
    color: colors.textStrong,
  },
  subtitle: {
    fontFamily: fontFamily.regular,
    fontSize: fontSizes[14],
    fontWeight: typography.cuerpo.fontWeight,
    lineHeight: 20,
    color: colors.textPrimary,
    marginTop: 2,
  },
  scrollContent: { paddingBottom: SPACING.xl },
  objetivosRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    marginBottom: SPACING.md,
    gap: SPACING.md,
  },
  sectionDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
    marginTop: SPACING.xs,
    marginBottom: SPACING.lg,
    alignSelf: 'flex-start',
  },
  objetivosRowStack: {
    flexDirection: 'column',
  },
  objetivosThird: {
    flex: 1,
    flexBasis: 0,
    minWidth: 0,
    alignSelf: 'stretch',
  },
  objetivosThirdStack: {
    flexGrow: 0,
    flexShrink: 0,
    flexBasis: 'auto',
    width: '100%',
  },
  kpiCardStack: {
    flexGrow: 0,
  },
  emptyBox: { alignItems: 'center', gap: SPACING.sm, paddingVertical: 40 }, // 40 sin token
  emptyText: {
    fontFamily: fontFamily.regular,
    fontSize: fontSizes[14],
    fontWeight: typography.cuerpo.fontWeight,
    lineHeight: 20,
    color: colors.textPrimary,
    textAlign: 'center',
  },
});
