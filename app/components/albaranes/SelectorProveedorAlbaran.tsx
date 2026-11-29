import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, Text, TextInput, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { SelectorDesplegable, type OpcionDesplegable } from '../SelectorDesplegable';
import { AyudaDesplegable } from '../ui/AyudaDesplegable';
import { apiFetch, errorMessage } from '../../utils/api';
import {
  colors,
  fontFamily,
  fontSizes,
  inputCursorProps,
  inputCursorStyle,
  radius,
  SPACING,
} from '../../constants/theme';
import {
  API_ALBARANES,
  leerJson,
  type AlbaranResumen,
  type CandidatoProveedor,
  type ProveedorAgora,
  type RespuestaCandidatos,
} from '../../lib/albaranesProveedor';

type Props = {
  albaranId: string;
  supplierId: string | null;
  proveedorNombre: string | null;
  disabled?: boolean;
  onCambiado: (albaran: AlbaranResumen) => void;
};

const MIN_CHARS = 2;
const ESPERA_BUSQUEDA_MS = 300;

const TEXTO_MOTIVO: Record<RespuestaCandidatos['motivo'], string> = {
  unico: 'Un proveedor de Ágora coincide con el CIF leído.',
  varios: 'Varios proveedores de Ágora tienen el CIF leído: elige uno.',
  ninguno: 'Ningún proveedor de Ágora tiene el CIF leído. Búscalo por nombre o CIF.',
  sin_cif: 'No se ha leído el CIF. Busca el proveedor por nombre o CIF.',
};

export function SelectorProveedorAlbaran({ albaranId, supplierId, proveedorNombre, disabled, onCambiado }: Props) {
  const [candidatos, setCandidatos] = useState<RespuestaCandidatos | null>(null);
  const [cargandoCandidatos, setCargandoCandidatos] = useState(true);
  const [busqueda, setBusqueda] = useState('');
  const [resultados, setResultados] = useState<ProveedorAgora[]>([]);
  const [buscando, setBuscando] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busquedaIdRef = useRef(0);

  useEffect(() => {
    let vivo = true;
    setCargandoCandidatos(true);
    setError(null);
    apiFetch(`${API_ALBARANES}/albaranes/${encodeURIComponent(albaranId)}/proveedores-candidatos`)
      .then(async (res) => {
        const data = await leerJson<RespuestaCandidatos>(res);
        if (!vivo) return;
        if (!res.ok) throw new Error(data.error || 'No se pudieron cargar los candidatos');
        setCandidatos({
          cifLeido: data.cifLeido ?? null,
          motivo: data.motivo ?? 'ninguno',
          candidatos: Array.isArray(data.candidatos) ? data.candidatos : [],
        });
      })
      .catch((e) => {
        if (vivo) setError(errorMessage(e, 'No se pudieron cargar los candidatos'));
      })
      .finally(() => {
        if (vivo) setCargandoCandidatos(false);
      });
    return () => {
      vivo = false;
    };
  }, [albaranId]);

  useEffect(() => {
    const q = busqueda.trim();
    const id = ++busquedaIdRef.current;
    if (q.length < MIN_CHARS) {
      setResultados([]);
      setBuscando(false);
      return undefined;
    }
    setBuscando(true);
    const t = setTimeout(() => {
      apiFetch(`${API_ALBARANES}/proveedores?q=${encodeURIComponent(q)}&limite=50`)
        .then(async (res) => {
          const data = await leerJson<{ proveedores: ProveedorAgora[] }>(res);
          if (id !== busquedaIdRef.current) return;
          if (!res.ok) throw new Error(data.error || 'No se pudo buscar el proveedor');
          setResultados(Array.isArray(data.proveedores) ? data.proveedores : []);
        })
        .catch((e) => {
          if (id === busquedaIdRef.current) setError(errorMessage(e, 'No se pudo buscar el proveedor'));
        })
        .finally(() => {
          if (id === busquedaIdRef.current) setBuscando(false);
        });
    }, ESPERA_BUSQUEDA_MS);
    return () => clearTimeout(t);
  }, [busqueda]);

  const opciones = useMemo<OpcionDesplegable[]>(() => {
    const vistos = new Set<string>();
    const out: OpcionDesplegable[] = [];
    const subtitulo = (cif: string | null, extra?: string) => [cif ? `CIF ${cif}` : 'Sin CIF', extra].filter(Boolean).join(' · ');
    for (const c of candidatos?.candidatos ?? ([] as CandidatoProveedor[])) {
      if (vistos.has(c.supplierId)) continue;
      vistos.add(c.supplierId);
      out.push({
        id: c.supplierId,
        titulo: c.nombre,
        subtitulo: subtitulo(c.cif, c.origen === 'historial' ? 'Compras anteriores' : 'Ágora'),
        icono: 'star-outline',
        grupo: 'Propuestos',
      });
    }
    for (const p of resultados) {
      if (vistos.has(p.supplierId)) continue;
      vistos.add(p.supplierId);
      out.push({ id: p.supplierId, titulo: p.nombre, subtitulo: subtitulo(p.cif), icono: 'store', grupo: 'Búsqueda' });
    }
    if (supplierId && !vistos.has(supplierId)) {
      out.unshift({ id: supplierId, titulo: proveedorNombre || supplierId, subtitulo: 'Actual', icono: 'check' });
    }
    return out;
  }, [candidatos, resultados, supplierId, proveedorNombre]);

  const elegir = async (id: string) => {
    if (id === supplierId) return;
    setGuardando(true);
    setError(null);
    try {
      const res = await apiFetch(`${API_ALBARANES}/albaranes/${encodeURIComponent(albaranId)}/proveedor`, {
        method: 'PUT',
        body: JSON.stringify({ supplierId: id }),
      });
      const data = await leerJson<{ ok: boolean; albaran: AlbaranResumen }>(res);
      if (!res.ok || !data.albaran) throw new Error(data.error || 'No se pudo guardar el proveedor');
      onCambiado(data.albaran);
    } catch (e) {
      setError(errorMessage(e, 'No se pudo guardar el proveedor'));
    } finally {
      setGuardando(false);
    }
  };

  return (
    <View style={styles.wrap}>
      <View style={styles.cabecera}>
        <Text style={styles.label}>Proveedor</Text>
        {candidatos ? <AyudaDesplegable tipo="info" textos={TEXTO_MOTIVO[candidatos.motivo]} /> : null}
        {guardando ? <ActivityIndicator size="small" color={colors.accent} /> : null}
      </View>
      <View style={styles.buscar}>
        <MaterialIcons name="search" size={16} color={colors.textMuted} />
        <TextInput
          style={[styles.buscarInput, Platform.OS === 'web' ? (inputCursorStyle as object) : null]}
          value={busqueda}
          onChangeText={setBusqueda}
          placeholder="Buscar en Ágora (nombre o CIF)"
          placeholderTextColor={colors.textMuted}
          editable={!disabled && !guardando}
          autoCorrect={false}
          {...inputCursorProps}
        />
        {buscando ? <ActivityIndicator size="small" color={colors.accent} /> : null}
      </View>
      <SelectorDesplegable
        placeholder="Elegir proveedor"
        icono="local-shipping"
        opciones={opciones}
        valorId={supplierId}
        onSeleccionar={(id) => void elegir(id)}
        tituloLista="Proveedor del albarán"
        iconoLista="local-shipping"
        loading={cargandoCandidatos}
        disabled={disabled || guardando}
        buscador
        buscadorPlaceholder="Filtrar…"
        vacioTexto={
          busqueda.trim().length >= MIN_CHARS
            ? 'Sin resultados en Ágora.'
            : 'Sin propuestos. Escribe arriba para buscar en Ágora.'
        }
      />
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: SPACING.xs },
  cabecera: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs },
  label: {
    fontFamily: fontFamily.semibold,
    fontSize: 11,
    color: colors.textSecondary,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  buscar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  buscarInput: {
    flex: 1,
    fontFamily: fontFamily.regular,
    fontSize: fontSizes[13],
    color: colors.textStrong,
    paddingVertical: Platform.OS === 'web' ? 2 : 0,
  },
  error: { fontFamily: fontFamily.regular, fontSize: fontSizes[12], color: colors.danger },
});
