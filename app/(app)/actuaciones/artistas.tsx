import { useEffect, useState, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Modal,
  ActivityIndicator,
  Switch,
  Platform,
  Pressable,
  KeyboardAvoidingView,
  Image,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useLocalToast } from '../../components/Toast';
import { EstadoVacio } from '../../components/ui/EstadoVacio';
import { Etiqueta } from '../../components/ui/Etiqueta';
import { Skeleton } from '../../components/ui/Skeleton';
import { Tarjeta } from '../../components/ui/Tarjeta';
import { ICONS, ICON_SIZE } from '../../constants/icons';
import { MIN_TOUCH } from '../../constants/layout';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { API_BASE_URL as API_URL } from '../../utils/apiBaseUrl';
import { formatMoneda } from '../../utils/facturacion';
import { apiFetch } from '../../utils/api';
import { useAuth } from '../../contexts/AuthContext';
import {
  colors,
  fontFamily,
  fontSizes,
  inputCursorProps,
  radius,
  statusColors,
  typography,
  SPACING,
} from '../../constants/theme';
import { puedeGestionarArtistas } from '../../lib/permisosModulos';

const ESTILOS_OPTS = [
  'pop', 'rock', 'flamenco', 'rumba', 'jazz', 'latina', 'electronica', 'comercial', 'urbana', 'versiones', 'chill', 'tributo',
];
const TIPO_OPTS = ['solista', 'duo', 'trio', 'banda', 'dj', 'tributo', 'animacion', 'espectaculo'];

const ESTILOS_OPTS_ORDEN = [...ESTILOS_OPTS].sort((a, b) => a.localeCompare(b, 'es'));
const TIPO_OPTS_ORDEN = [...TIPO_OPTS].sort((a, b) => a.localeCompare(b, 'es'));

function resumenSeleccion(arr: string[] | undefined, vacio: string): string {
  const a = arr?.filter(Boolean) ?? [];
  if (a.length === 0) return vacio;
  if (a.length <= 2) return a.join(', ');
  return `${a.slice(0, 2).join(', ')} +${a.length - 2}`;
}

async function appendImagenAlFormData(form: FormData, uri: string, nombreArchivo: string, mimeType?: string) {
  if (Platform.OS === 'web') {
    const res = await fetch(uri);
    const blob = await res.blob();
    const name = nombreArchivo || 'imagen.jpg';
    form.append('file', blob, name);
  } else {
    form.append(
      'file',
      {
        uri,
        name: nombreArchivo || 'imagen.jpg',
        type: mimeType || 'image/jpeg',
      } as unknown as Blob
    );
  }
}

const COLUMNAS_TABLA = ['Nombre', 'Imagen', 'Componentes', 'Tipo', 'Estilos', 'Activo', 'Teléfono', 'Email', 'T. Laborable', 'T. Fin semana', 'T. Festivo', 'N. Laborable', 'N. Fin semana', 'N. Festivo'] as const;

/** Matriz fija: franjas tarde/noche × tipo de día (coherente con api/lib/tarifaActuacion.js). */
type TipoDiaColumna = 'laborable' | 'fin_semana' | 'festivo';
type TarifaMatriz = {
  tarde: Record<TipoDiaColumna, number>;
  noche: Record<TipoDiaColumna, number>;
};

type TarifaRowLegacy = { codigo?: string; tipo_dia: string; franja: string; importe: number };
type Artista = {
  id_artista: string;
  nombre_artistico: string;
  componentes?: number;
  estilos_musicales?: string[];
  tipo_artista?: string[];
  imagen_key?: string;
  activo?: boolean;
  telefono_contacto?: string;
  email_contacto?: string;
  observaciones?: string;
  tarifas?: TarifaMatriz | TarifaRowLegacy[];
};

function tarifasMatrizVacia(): TarifaMatriz {
  return {
    tarde: { laborable: 0, fin_semana: 0, festivo: 0 },
    noche: { laborable: 0, fin_semana: 0, festivo: 0 },
  };
}

function normalizeTipoDiaKey(tipoDia: string): TipoDiaColumna {
  const t = String(tipoDia || '').toLowerCase();
  if (t === 'festivo') return 'festivo';
  if (t === 'fin_semana' || t === 'fin semana') return 'fin_semana';
  return 'laborable';
}

/** Lista antigua del API → matriz (mañana → tarde). */
function arrayTarifasToMatriz(arr: unknown): TarifaMatriz {
  const out = tarifasMatrizVacia();
  if (!Array.isArray(arr)) return out;
  for (const t of arr) {
    if (!t || typeof t !== 'object') continue;
    const row = t as TarifaRowLegacy;
    let fr = String(row.franja || '').toLowerCase();
    if (fr === 'mañana' || fr === 'manana' || fr === 'morning') fr = 'tarde';
    if (fr !== 'tarde' && fr !== 'noche') continue;
    const tipo = normalizeTipoDiaKey(row.tipo_dia);
    const raw = Number(row.importe);
    if (!Number.isFinite(raw)) continue;
    out[fr as 'tarde' | 'noche'][tipo] = Math.round(raw * 100) / 100;
  }
  return out;
}

/** Texto escrito en celda de tarifa (€) → número para estado/API. */
function parseEuroInputToNumber(t: string): number {
  let s = t.replace(/€/g, '').replace(/\s/g, '').trim();
  if (s === '') return 0;
  if (s.includes(',')) {
    s = s.replace(/\./g, '').replace(',', '.');
  }
  const n = parseFloat(s);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

/** Valor numérico → texto editable sin símbolo € (al enfocar la celda). */
function numeroATextoTarifaEditable(n: number): string {
  if (n === 0) return '';
  return new Intl.NumberFormat('es-ES', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(n);
}

function sanitizeMatrizDesdeObj(obj: unknown): TarifaMatriz {
  const out = tarifasMatrizVacia();
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return out;
  const o = obj as Record<string, Record<string, unknown>>;
  for (const fr of ['tarde', 'noche'] as const) {
    const row = o[fr];
    if (!row || typeof row !== 'object') continue;
    for (const td of ['laborable', 'fin_semana', 'festivo'] as const) {
      const raw = Number(row[td]);
      out[fr][td] = Number.isFinite(raw) ? Math.round(raw * 100) / 100 : 0;
    }
  }
  return out;
}

function tarifasDesdeApi(raw: Artista['tarifas']): TarifaMatriz {
  if (raw == null) return tarifasMatrizVacia();
  if (Array.isArray(raw)) return arrayTarifasToMatriz(raw);
  return sanitizeMatrizDesdeObj(raw);
}

const emptyArtista = (): Partial<Artista> => ({
  nombre_artistico: '',
  componentes: 1,
  estilos_musicales: [],
  tipo_artista: [],
  activo: true,
  telefono_contacto: '',
  email_contacto: '',
  observaciones: '',
});

function getValorCeldaArtista(item: Artista, col: string): string {
  switch (col) {
    case 'Nombre':
      return item.nombre_artistico?.trim() || '—';
    case 'Imagen':
      return item.imagen_key ? 'sí' : '—';
    case 'Componentes':
      return item.componentes != null ? String(item.componentes) : '—';
    case 'Tipo':
      return Array.isArray(item.tipo_artista) && item.tipo_artista.length ? item.tipo_artista.join(', ') : '—';
    case 'Estilos':
      return Array.isArray(item.estilos_musicales) && item.estilos_musicales.length ? item.estilos_musicales.join(', ') : '—';
    case 'Activo':
      return item.activo === false ? 'Inactivo' : 'Activo';
    case 'Teléfono':
      return item.telefono_contacto?.trim() || '—';
    case 'Email':
      return item.email_contacto?.trim() || '—';
    case 'T. Laborable':
    case 'T. Fin semana':
    case 'T. Festivo':
    case 'N. Laborable':
    case 'N. Fin semana':
    case 'N. Festivo': {
      const t = tarifasDesdeApi(item.tarifas);
      const franja = col.startsWith('T.') ? 'tarde' : 'noche';
      const tipoDia = col.includes('Laborable') ? 'laborable' : col.includes('Fin semana') ? 'fin_semana' : 'festivo';
      const v = t[franja][tipoDia];
      return v > 0 ? formatMoneda(v) : '—';
    }
    default:
      return '—';
  }
}

function inicialesArtista(nombre: string): string {
  const partes = nombre.split(/\s+/).filter(Boolean);
  if (partes.length === 0) return '?';
  const segunda = partes.length > 1 ? partes[1].charAt(0) : '';
  return (partes[0].charAt(0) + segunda).toUpperCase() || '?';
}

function textoTipo(a: Artista): string {
  return Array.isArray(a.tipo_artista) && a.tipo_artista.length ? a.tipo_artista.join(', ') : '—';
}

function tarifaBaseTexto(a: Artista): string {
  const valor = tarifasDesdeApi(a.tarifas).tarde.laborable;
  return valor > 0 ? formatMoneda(valor) : '—';
}

export default function ArtistasScreen() {
  const { isPhone, isTablet, isDesktop } = useBreakpoint();
  const { hasPermiso } = useAuth();
  const puedeGestionar = puedeGestionarArtistas(hasPermiso);
  const { show: showToast, ToastView } = useLocalToast();
  const [lista, setLista] = useState<Artista[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filtroBusqueda, setFiltroBusqueda] = useState('');
  const [menuArtista, setMenuArtista] = useState<Artista | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Partial<Artista> | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [tarifas, setTarifas] = useState<TarifaMatriz>(() => tarifasMatrizVacia());
  /** Celda de tarifa en edición: texto libre; al desenfocar se muestra formatMoneda. */
  const [focusedTarifa, setFocusedTarifa] = useState<{ key: string; text: string } | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [confirmDeleteVisible, setConfirmDeleteVisible] = useState(false);
  const [artistaToDelete, setArtistaToDelete] = useState<Artista | null>(null);
  const [pickerEstilosOpen, setPickerEstilosOpen] = useState(false);
  const [pickerTipoOpen, setPickerTipoOpen] = useState(false);
  /** Vista previa local (file:// / blob) tras elegir imagen */
  const [imagenPreviewUri, setImagenPreviewUri] = useState<string | null>(null);
  const [imagenSubiendo, setImagenSubiendo] = useState(false);
  /** URL firmada del servidor para mostrar foto guardada en el formulario */
  const [imagenUrlServidor, setImagenUrlServidor] = useState<string | null>(null);
  const [imagenUrlServidorLoading, setImagenUrlServidorLoading] = useState(false);
  /** Modal pantalla completa: ver imagen desde la tabla */
  const [vistaImagenOpen, setVistaImagenOpen] = useState(false);
  const [vistaImagenTitulo, setVistaImagenTitulo] = useState('');
  const [vistaImagenUrl, setVistaImagenUrl] = useState<string | null>(null);
  const [vistaImagenLoading, setVistaImagenLoading] = useState(false);
  const [vistaImagenError, setVistaImagenError] = useState<string | null>(null);

  const fetchLista = useCallback(() => {
    setLoading(true);
    setError(null);
    apiFetch('/api/artistas')
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((d) => setLista(d.artistas || []))
      .catch((e) => {
        setLista([]);
        setError(e instanceof Error ? e.message : 'Error de conexión');
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    fetchLista();
  }, [fetchLista]);

  /** Carga URL firmada para la miniatura del formulario cuando hay imagen en servidor y no hay preview local */
  useEffect(() => {
    if (!modalOpen || !editing?.id_artista || !editing.imagen_key) {
      setImagenUrlServidor(null);
      setImagenUrlServidorLoading(false);
      return;
    }
    if (imagenPreviewUri) {
      setImagenUrlServidorLoading(false);
      return;
    }
    let cancelled = false;
    setImagenUrlServidorLoading(true);
    setImagenUrlServidor(null);
    apiFetch(`/api/artistas/${editing.id_artista}/imagen-url`)
      .then((r) => r.json())
      .then((d: { url?: string | null }) => {
        if (!cancelled) {
          setImagenUrlServidor(d?.url ?? null);
          setImagenUrlServidorLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setImagenUrlServidor(null);
          setImagenUrlServidorLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [modalOpen, editing?.id_artista, editing?.imagen_key, imagenPreviewUri]);

  const listaFiltrada = useMemo(() => {
    const q = filtroBusqueda.trim().toLowerCase();
    if (!q) return lista;
    return lista.filter((a) => COLUMNAS_TABLA.some((col) => getValorCeldaArtista(a, col).toLowerCase().includes(q)));
  }, [lista, filtroBusqueda]);

  function abrirNuevo() {
    setEditing(emptyArtista());
    setTarifas(tarifasMatrizVacia());
    setFocusedTarifa(null);
    setImagenPreviewUri(null);
    setImagenUrlServidor(null);
    setModalError(null);
    setModalOpen(true);
  }

  function abrirEditar(a: Artista) {
    setEditing({ ...a });
    setTarifas(tarifasDesdeApi(a.tarifas));
    setFocusedTarifa(null);
    setImagenPreviewUri(null);
    setImagenUrlServidor(null);
    setModalError(null);
    setModalOpen(true);
  }

  function cerrarModal() {
    setModalOpen(false);
    setModalError(null);
    setFocusedTarifa(null);
    setImagenPreviewUri(null);
    setImagenUrlServidor(null);
  }

  const abrirVistaImagenDesdeTabla = useCallback(async (a: Artista) => {
    if (!a.imagen_key) return;
    setVistaImagenOpen(true);
    setVistaImagenTitulo(a.nombre_artistico?.trim() || 'Artista');
    setVistaImagenUrl(null);
    setVistaImagenError(null);
    setVistaImagenLoading(true);
    try {
      const r = await apiFetch(`/api/artistas/${a.id_artista}/imagen-url`);
      const d = (await r.json()) as { url?: string | null; error?: string };
      if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
      if (!d.url) setVistaImagenError('No hay imagen disponible');
      else setVistaImagenUrl(d.url);
    } catch (e) {
      setVistaImagenError(e instanceof Error ? e.message : 'Error al cargar la imagen');
    } finally {
      setVistaImagenLoading(false);
    }
  }, []);

  const cerrarVistaImagen = useCallback(() => {
    setVistaImagenOpen(false);
    setVistaImagenUrl(null);
    setVistaImagenError(null);
  }, []);

  async function guardar() {
    if (!editing?.nombre_artistico?.trim()) {
      const msg = 'Indica el nombre artístico del artista o grupo.';
      setModalError(msg);
      showToast('Falta el nombre', msg, 'warning');
      return;
    }
    setModalError(null);
    setSaving(true);
    const tarifasPayload: TarifaMatriz = sanitizeMatrizDesdeObj(tarifas);
    const body: Record<string, unknown> = {
      nombre_artistico: editing.nombre_artistico,
      componentes: Number(editing.componentes) || 1,
      estilos_musicales: Array.isArray(editing.estilos_musicales) ? editing.estilos_musicales : [],
      tipo_artista: Array.isArray(editing.tipo_artista) ? editing.tipo_artista : [],
      imagen_key: editing.imagen_key ?? '',
      activo: editing.activo !== false,
      telefono_contacto: editing.telefono_contacto ?? '',
      email_contacto: editing.email_contacto ?? '',
      observaciones: editing.observaciones ?? '',
      tarifas: tarifasPayload,
    };
    try {
      const isNew = !editing.id_artista;
      const url = isNew
        ? '/api/artistas'
        : `/api/artistas/${editing.id_artista}`;
      const res = await apiFetch(url, {
        method: isNew ? 'POST' : 'PUT',
        body: JSON.stringify(body),
      });
      const text = await res.text();
      let data: { error?: string; artista?: Artista } = {};
      try {
        data = text ? (JSON.parse(text) as { error?: string; artista?: Artista }) : {};
      } catch {
        throw new Error(text?.slice(0, 200) || `Respuesta no válida (HTTP ${res.status})`);
      }
      if (!res.ok) throw new Error(data.error || `Error al guardar (HTTP ${res.status})`);
      setModalError(null);
      const artista = data.artista;
      const uriImagenPendiente = imagenPreviewUri;
      if (isNew && artista?.id_artista) {
        setEditing(artista);
        setTarifas(tarifasDesdeApi(artista.tarifas));
        if (uriImagenPendiente) {
          setImagenSubiendo(true);
          try {
            const up = await subirImagenAlServidor(artista.id_artista, uriImagenPendiente);
            if (up.imagen_key) {
              setEditing((prev) => (prev ? { ...prev, imagen_key: up.imagen_key } : prev));
            }
            setImagenPreviewUri(null);
            showToast('Guardado', 'Artista e imagen guardados correctamente.', 'success');
          } catch (imgErr) {
            showToast(
              'Artista guardado',
              imgErr instanceof Error ? `Imagen no subida: ${imgErr.message}` : 'No se pudo subir la imagen. Puedes intentarlo de nuevo desde el recuadro.',
              'warning'
            );
          } finally {
            setImagenSubiendo(false);
          }
        } else {
          showToast('Artista guardado', 'Los datos se han guardado correctamente.', 'success');
        }
      } else {
        setModalOpen(false);
        showToast('Artista guardado', 'Los datos se han guardado correctamente.', 'success');
      }
      fetchLista();
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Error desconocido';
      const hint =
        /fetch|NetworkError|Failed to fetch|aborted/i.test(msg)
          ? ` No se pudo conectar con ${API_URL}. Comprueba que el API esté en marcha y que EXPO_PUBLIC_API_URL sea correcto.`
          : '';
      setModalError(msg + hint);
      showToast('No se pudo guardar', msg + hint, 'error');
    } finally {
      setSaving(false);
    }
  }

  /** Sube archivo local al API; devuelve imagen_key */
  async function subirImagenAlServidor(idArtista: string, uri: string, mimeType?: string, fileName?: string) {
    const form = new FormData();
    const nombre =
      fileName || (uri.split('/').pop() ?? 'imagen.jpg').split('?')[0] || 'imagen.jpg';
    await appendImagenAlFormData(form, uri, nombre, mimeType ?? 'image/jpeg');
    const res = await apiFetch(`/api/artistas/${idArtista}/imagen`, { method: 'POST', body: form });
    const data = (await res.json()) as { error?: string; imagen_key?: string };
    if (!res.ok) {
      throw new Error(data.error || 'No se pudo subir la imagen');
    }
    return data;
  }

  /** Elige imagen: si aún no hay artista guardado, solo vista previa (se sube al pulsar Guardar). Si ya hay id, sube al momento. */
  async function elegirImagenFormulario() {
    if (imagenSubiendo) return;
    try {
      const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== 'granted') {
        showToast('Permisos', 'Se necesita acceso a la galería para elegir una imagen.', 'warning');
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [4, 3],
        quality: 0.85,
      });
      if (result.canceled || !result.assets?.[0]) return;
      const asset = result.assets[0];
      setImagenPreviewUri(asset.uri);
      if (!editing?.id_artista) {
        return;
      }
      setImagenSubiendo(true);
      try {
        const data = await subirImagenAlServidor(editing.id_artista, asset.uri, asset.mimeType ?? undefined, asset.fileName ?? undefined);
        if (data.imagen_key) {
          setEditing((prev) => (prev ? { ...prev, imagen_key: data.imagen_key } : prev));
        }
        setImagenPreviewUri(null);
        showToast('OK', 'Imagen guardada', 'success');
        fetchLista();
      } catch (e) {
        setImagenPreviewUri(null);
        showToast('Error', e instanceof Error ? e.message : 'No se pudo subir', 'error');
      } finally {
        setImagenSubiendo(false);
      }
    } catch (e) {
      showToast('Error', e instanceof Error ? e.message : 'No se pudo procesar la imagen', 'error');
    }
  }

  const solicitarBorrado = useCallback((item: Artista) => {
    setArtistaToDelete(item);
    setConfirmDeleteVisible(true);
  }, []);

  const cancelarBorrado = useCallback(() => {
    if (!deleting) {
      setConfirmDeleteVisible(false);
      setArtistaToDelete(null);
    }
  }, [deleting]);

  const confirmarBorrado = useCallback(async () => {
    if (!artistaToDelete?.id_artista) return;
    setDeleting(true);
    try {
      const res = await apiFetch(`/api/artistas/${artistaToDelete.id_artista}`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast('No se pudo borrar', (data as { error?: string }).error || `HTTP ${res.status}`, 'error');
        return;
      }
      showToast('Eliminado', 'El artista se ha eliminado.', 'success');
      setConfirmDeleteVisible(false);
      setArtistaToDelete(null);
      fetchLista();
    } catch (e) {
      showToast('Error', e instanceof Error ? e.message : 'Error de red', 'error');
    } finally {
      setDeleting(false);
    }
  }, [artistaToDelete, fetchLista, showToast]);

  function toggleEstilo(e: string) {
    if (!editing) return;
    const cur = new Set(editing.estilos_musicales || []);
    if (cur.has(e)) cur.delete(e);
    else cur.add(e);
    setEditing({ ...editing, estilos_musicales: [...cur] });
  }

  function toggleTipo(e: string) {
    if (!editing) return;
    const cur = new Set(editing.tipo_artista || []);
    if (cur.has(e)) cur.delete(e);
    else cur.add(e);
    setEditing({ ...editing, tipo_artista: [...cur] });
  }

  return (
    <View style={styles.screenWrap}>
      {ToastView}
      {!puedeGestionar ? (
        <View style={styles.sinPermisoBox}>
          <MaterialIcons name="lock-outline" size={28} color={colors.textMuted} />
          <Text style={styles.sinPermisoText}>No tienes permiso para gestionar artistas.</Text>
        </View>
      ) : (
      <>
      <View style={[styles.cabecera, !isDesktop && styles.cabeceraPila]}>
        <View style={styles.cabeceraTitulo}>
          <Text style={styles.titulo}>Artistas</Text>
          {!loading && !error ? (
            <Text style={styles.contador}>
              {listaFiltrada.length === 1 ? '1 artista' : `${listaFiltrada.length} artistas`}
            </Text>
          ) : null}
        </View>
        <View style={[styles.cabeceraBusca, !isDesktop && styles.cabeceraBuscaPila]}>
          <View style={styles.busca}>
            <MaterialIcons name="search" size={ICON_SIZE} color={colors.textMuted} />
            <TextInput
              {...inputCursorProps}
              style={styles.buscaInput}
              value={filtroBusqueda}
              onChangeText={setFiltroBusqueda}
              placeholder="Buscar artista"
              placeholderTextColor={colors.textMuted}
              accessibilityLabel="Buscar artista"
            />
          </View>
          {isPhone ? null : (
            <TouchableOpacity
              style={styles.btnNuevo}
              onPress={abrirNuevo}
              accessibilityRole="button"
              accessibilityLabel="Nuevo artista"
            >
              <MaterialIcons name={ICONS.add} size={ICON_SIZE} color={colors.surface} />
              <Text style={styles.btnNuevoText}>Nuevo artista</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      {loading ? (
        <View style={styles.lista}>
          {(isPhone ? [0, 1, 2] : [0, 1, 2, 3, 4]).map((i) =>
            isPhone ? (
              <Tarjeta key={i} style={styles.ficha}>
                <Skeleton ancho="62%" alto={20} />
                <Skeleton ancho="40%" alto={14} />
                <Skeleton alto={MIN_TOUCH} />
              </Tarjeta>
            ) : (
              <Skeleton key={i} alto={MIN_TOUCH + SPACING.md} />
            ),
          )}
        </View>
      ) : error ? (
        <EstadoVacio
          icon="error-outline"
          mensaje={error}
          accion={
            <TouchableOpacity style={styles.btnNuevo} onPress={fetchLista} accessibilityRole="button">
              <Text style={styles.btnNuevoText}>Reintentar</Text>
            </TouchableOpacity>
          }
        />
      ) : listaFiltrada.length === 0 ? (
        <EstadoVacio
          icon="person-outline"
          mensaje={filtroBusqueda.trim() ? 'Ningún artista coincide con la búsqueda' : 'No hay artistas. Pulsa crear para añadir uno.'}
          accion={
            <TouchableOpacity style={styles.btnNuevo} onPress={abrirNuevo} accessibilityRole="button" accessibilityLabel="Nuevo artista">
              <MaterialIcons name={ICONS.add} size={ICON_SIZE} color={colors.surface} />
              <Text style={styles.btnNuevoText}>Nuevo artista</Text>
            </TouchableOpacity>
          }
        />
      ) : isPhone ? (
        <ScrollView style={styles.listaScroll} contentContainerStyle={[styles.lista, styles.listaConFab]} keyboardShouldPersistTaps="handled">
          {listaFiltrada.map((a) => {
            const nombre = a.nombre_artistico?.trim() || '—';
            const estilos = (a.estilos_musicales ?? []).filter(Boolean);
            return (
              <Tarjeta key={a.id_artista} style={styles.ficha}>
                <View style={styles.fichaTope}>
                  <View style={styles.avatar}>
                    <Text style={styles.avatarTexto}>{inicialesArtista(nombre)}</Text>
                  </View>
                  <Text style={styles.nombre} numberOfLines={1}>{nombre}</Text>
                  <Etiqueta texto={a.activo === false ? 'Inactivo' : 'Activo'} tono={a.activo === false ? 'danger' : 'success'} />
                  <TouchableOpacity
                    style={styles.menuBtn}
                    onPress={() => setMenuArtista(a)}
                    accessibilityRole="button"
                    accessibilityLabel={`Acciones de ${nombre}`}
                  >
                    <MaterialIcons name="more-vert" size={ICON_SIZE} color={colors.textStrong} />
                  </TouchableOpacity>
                </View>
                <Text style={styles.meta} numberOfLines={1}>
                  {textoTipo(a)}
                  {a.componentes != null ? ` · ${a.componentes} componentes` : ''}
                </Text>
                {estilos.length > 0 ? (
                  <View style={styles.chips}>
                    {estilos.slice(0, 3).map((e) => <Etiqueta key={e} texto={e} />)}
                    {estilos.length > 3 ? <Text style={styles.meta}>+{estilos.length - 3}</Text> : null}
                  </View>
                ) : null}
                <View style={styles.fichaTarifa}>
                  <View>
                    <Text style={styles.cifraEtiqueta}>Tarifa base</Text>
                    <Text style={styles.cifraValor}>{tarifaBaseTexto(a)}</Text>
                  </View>
                  <TouchableOpacity style={styles.verTarifasBtn} onPress={() => abrirEditar(a)} accessibilityRole="button">
                    <Text style={styles.verTarifas} numberOfLines={1}>Ver tarifas</Text>
                  </TouchableOpacity>
                </View>
              </Tarjeta>
            );
          })}
        </ScrollView>
      ) : (
        <View style={styles.tabla}>
          <View style={styles.filaCabecera}>
            <Text style={[styles.cabCol, styles.colArtista]}>Artista</Text>
            <Text style={[styles.cabCol, styles.colTipo]}>Tipo</Text>
            {isTablet ? null : <Text style={[styles.cabCol, styles.colComponentes]}>Componentes</Text>}
            {isTablet ? null : <Text style={[styles.cabCol, styles.colEstilos]}>Estilos</Text>}
            <Text style={[styles.cabCol, styles.colEstado]}>Estado</Text>
            <Text style={[styles.cabCol, styles.colTarifa]}>Tarifa base</Text>
            <View style={styles.colMenu} />
          </View>
          <ScrollView style={styles.listaScroll} keyboardShouldPersistTaps="handled">
            {listaFiltrada.map((a) => {
              const nombre = a.nombre_artistico?.trim() || '—';
              const estilos = (a.estilos_musicales ?? []).filter(Boolean);
              return (
                <View key={a.id_artista} style={styles.fila}>
                  <View style={[styles.celda, styles.colArtista]}>
                    <View style={styles.avatar}>
                      <Text style={styles.avatarTexto}>{inicialesArtista(nombre)}</Text>
                    </View>
                    <Text style={styles.nombre} numberOfLines={1}>{nombre}</Text>
                  </View>
                  <Text style={[styles.celdaTexto, styles.colTipo]} numberOfLines={1}>{textoTipo(a)}</Text>
                  {isTablet ? null : (
                    <Text style={[styles.celdaTexto, styles.colComponentes]} numberOfLines={1}>
                      {a.componentes != null ? String(a.componentes) : '—'}
                    </Text>
                  )}
                  {isTablet ? null : (
                    <View style={[styles.celda, styles.colEstilos]}>
                      <View style={styles.chips}>
                        {estilos.slice(0, 2).map((e) => <Etiqueta key={e} texto={e} />)}
                        {estilos.length > 2 ? <Text style={styles.meta}>+{estilos.length - 2}</Text> : null}
                        {estilos.length === 0 ? <Text style={styles.celdaTexto}>—</Text> : null}
                      </View>
                    </View>
                  )}
                  <View style={[styles.celda, styles.colEstado]}>
                    <Etiqueta texto={a.activo === false ? 'Inactivo' : 'Activo'} tono={a.activo === false ? 'danger' : 'success'} />
                  </View>
                  <View style={[styles.celda, styles.colTarifa]}>
                    <Text style={styles.cifraValor} numberOfLines={1}>{tarifaBaseTexto(a)}</Text>
                    <TouchableOpacity style={styles.verTarifasBtn} onPress={() => abrirEditar(a)} accessibilityRole="button">
                      <Text style={styles.verTarifas} numberOfLines={1}>Ver tarifas</Text>
                    </TouchableOpacity>
                  </View>
                  <TouchableOpacity
                    style={[styles.menuBtn, styles.colMenu]}
                    onPress={() => setMenuArtista(a)}
                    accessibilityRole="button"
                    accessibilityLabel={`Acciones de ${nombre}`}
                  >
                    <MaterialIcons name="more-vert" size={ICON_SIZE} color={colors.textStrong} />
                  </TouchableOpacity>
                </View>
              );
            })}
          </ScrollView>
        </View>
      )}

      {isPhone && !loading && !error ? (
        <TouchableOpacity
          style={styles.fab}
          onPress={abrirNuevo}
          accessibilityRole="button"
          accessibilityLabel="Nuevo artista"
        >
          <MaterialIcons name="add" size={28} color={colors.surface} />
        </TouchableOpacity>
      ) : null}

      <Modal visible={menuArtista != null} transparent animationType="fade" onRequestClose={() => setMenuArtista(null)}>
        <View style={styles.menuFondo}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setMenuArtista(null)} accessibilityLabel="Cerrar menú" />
          <View style={styles.menuCaja}>
            <Text style={styles.menuTitulo} numberOfLines={1}>{menuArtista?.nombre_artistico?.trim() || 'Artista'}</Text>
            {menuArtista?.imagen_key ? (
              <TouchableOpacity
                style={styles.menuOpcion}
                onPress={() => {
                  const artista = menuArtista;
                  setMenuArtista(null);
                  if (artista) void abrirVistaImagenDesdeTabla(artista);
                }}
                accessibilityRole="button"
              >
                <MaterialIcons name="photo-camera" size={ICON_SIZE} color={colors.textStrong} />
                <Text style={styles.menuOpcionTexto}>Ver imagen</Text>
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity
              style={styles.menuOpcion}
              onPress={() => {
                const artista = menuArtista;
                setMenuArtista(null);
                if (artista) abrirEditar(artista);
              }}
              accessibilityRole="button"
            >
              <MaterialIcons name={ICONS.edit} size={ICON_SIZE} color={colors.textStrong} />
              <Text style={styles.menuOpcionTexto}>Editar</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.menuOpcion}
              onPress={() => {
                const artista = menuArtista;
                setMenuArtista(null);
                if (artista) solicitarBorrado(artista);
              }}
              accessibilityRole="button"
            >
              <MaterialIcons name={ICONS.delete} size={ICON_SIZE} color={colors.danger} />
              <Text style={[styles.menuOpcionTexto, styles.menuOpcionPeligro]}>Eliminar</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <Modal visible={modalOpen} animationType="fade" transparent onRequestClose={cerrarModal}>
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          keyboardVerticalOffset={Platform.OS === 'ios' ? 24 : 0}
        >
          {/* Fondo no pulsable: el formulario se cierra con la X (evita perder datos). */}
          <View style={styles.modalBackdrop} />
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{editing?.id_artista ? 'Editar artista' : 'Nuevo artista'}</Text>
              <TouchableOpacity onPress={cerrarModal}>
                <MaterialIcons name="close" size={22} color={colors.textMuted} />
              </TouchableOpacity>
            </View>
            <ScrollView style={styles.modalScroll} keyboardShouldPersistTaps="handled" nestedScrollEnabled>
              <Text style={styles.label}>Nombre artístico *</Text>
              <TextInput
                style={[styles.input, modalError ? styles.inputError : undefined]}
                value={editing?.nombre_artistico || ''}
                onChangeText={(t) => {
                  setModalError(null);
                  editing && setEditing({ ...editing, nombre_artistico: t });
                }}
                placeholder="Nombre o grupo"
              />
              <Text style={styles.label}>Componentes</Text>
              <TextInput
                style={styles.input}
                keyboardType="number-pad"
                value={String(editing?.componentes ?? 1)}
                onChangeText={(t) => editing && setEditing({ ...editing, componentes: parseInt(t, 10) || 1 })}
              />
              <Text style={styles.label}>Estilos musicales</Text>
              <TouchableOpacity
                style={styles.selectField}
                onPress={() => setPickerEstilosOpen(true)}
                activeOpacity={0.75}
                accessibilityRole="button"
                accessibilityLabel="Abrir lista de estilos musicales"
              >
                <Text
                  style={[styles.selectFieldText, !(editing?.estilos_musicales?.length) && styles.selectFieldPlaceholder]}
                  numberOfLines={3}
                >
                  {resumenSeleccion(editing?.estilos_musicales, 'Seleccionar estilos…')}
                </Text>
                <MaterialIcons name="arrow-drop-down" size={24} color={colors.textMuted} />
              </TouchableOpacity>
              <Text style={styles.label}>Tipo artista</Text>
              <TouchableOpacity
                style={styles.selectField}
                onPress={() => setPickerTipoOpen(true)}
                activeOpacity={0.75}
                accessibilityRole="button"
                accessibilityLabel="Abrir lista de tipo de artista"
              >
                <Text
                  style={[styles.selectFieldText, !(editing?.tipo_artista?.length) && styles.selectFieldPlaceholder]}
                  numberOfLines={3}
                >
                  {resumenSeleccion(editing?.tipo_artista, 'Seleccionar tipos…')}
                </Text>
                <MaterialIcons name="arrow-drop-down" size={24} color={colors.textMuted} />
              </TouchableOpacity>
              <View style={styles.rowBetween}>
                <Text style={styles.label}>Activo</Text>
                <Switch
                  value={editing?.activo !== false}
                  onValueChange={(v) => {
                    if (editing) setEditing({ ...editing, activo: v });
                  }}
                />
              </View>
              <Text style={styles.label}>Teléfono</Text>
              <TextInput
                style={styles.input}
                value={editing?.telefono_contacto || ''}
                onChangeText={(t) => editing && setEditing({ ...editing, telefono_contacto: t })}
                keyboardType="phone-pad"
              />
              <Text style={styles.label}>Email</Text>
              <TextInput
                style={styles.input}
                value={editing?.email_contacto || ''}
                onChangeText={(t) => editing && setEditing({ ...editing, email_contacto: t })}
                keyboardType="email-address"
                autoCapitalize="none"
              />
              <Text style={styles.label}>Observaciones</Text>
              <TextInput
                style={[styles.input, { minHeight: 72 }]}
                multiline
                value={editing?.observaciones || ''}
                onChangeText={(t) => editing && setEditing({ ...editing, observaciones: t })}
              />

              <Text style={styles.label}>Imagen</Text>
              <View style={styles.imgSection}>
                <Text style={styles.imgStatus}>
                  {!editing?.id_artista
                    ? imagenPreviewUri
                      ? 'Vista previa lista. La imagen se subirá al pulsar «Guardar».'
                      : 'Puedes elegir una imagen; se subirá al crear el artista.'
                    : editing.imagen_key
                      ? 'Imagen guardada. Pulsa la foto para cambiarla.'
                      : 'Sin imagen en servidor. Pulsa el recuadro para elegir y subir.'}
                </Text>
                <Pressable
                  style={styles.imgPreviewTouchable}
                  onPress={() => !imagenSubiendo && elegirImagenFormulario()}
                  disabled={imagenSubiendo}
                  accessibilityRole="button"
                  accessibilityLabel="Elegir imagen del artista"
                >
                  {imagenPreviewUri ? (
                    <Image source={{ uri: imagenPreviewUri }} style={styles.imgPreview} resizeMode="cover" />
                  ) : imagenUrlServidorLoading ? (
                    <View style={styles.imgPreviewPlaceholder}>
                      <ActivityIndicator size="large" color={colors.accent} />
                      <Text style={styles.imgPreviewPlaceholderHint}>Cargando imagen…</Text>
                    </View>
                  ) : imagenUrlServidor ? (
                    <Image source={{ uri: imagenUrlServidor }} style={styles.imgPreview} resizeMode="cover" />
                  ) : editing?.imagen_key ? (
                    <View style={styles.imgPreviewPlaceholder}>
                      <MaterialIcons name="broken-image" size={40} color={colors.textMuted} />
                      <Text style={styles.imgPreviewPlaceholderText}>No se pudo cargar la vista previa</Text>
                      <Text style={styles.imgPreviewPlaceholderHint}>Pulsa para sustituir</Text>
                    </View>
                  ) : (
                    <View style={styles.imgPreviewPlaceholder}>
                      <MaterialIcons name="add-photo-alternate" size={52} color={colors.textMuted} />
                      <Text style={styles.imgPreviewPlaceholderText}>Toca para elegir imagen</Text>
                    </View>
                  )}
                  {imagenSubiendo ? (
                    <View style={styles.imgPreviewLoading}>
                      <ActivityIndicator size="large" color={colors.surface} />
                    </View>
                  ) : null}
                </Pressable>
                <Text style={styles.imgFormatHint}>
                  Formatos habituales: JPG, PNG, WebP. Si el artista aún no existe, la foto se sube al guardar.
                </Text>
              </View>

              <Text style={styles.label}>Tarifas (€)</Text>
              <View style={styles.tarifaHintBox}>
                <Text style={styles.tarifaHint}>
                  Tipo de día: festivo si aplica; si no, sábado/domingo = fin de semana; resto = laborable. Franjas: TARDE 12:00–22:59 (el tramo
                  09:31–11:59 se cobra como tarde). NOCHE 23:00–23:59 y 00:00–09:30.
                </Text>
              </View>
              <View style={styles.tarifaTable}>
                <View style={styles.tarifaTableRow}>
                  <View style={styles.tarifaTableCorner} />
                  {(['laborable', 'fin_semana', 'festivo'] as const).map((td) => (
                    <Text key={td} style={styles.tarifaTableHead}>
                      {td === 'laborable' ? 'Laborable' : td === 'fin_semana' ? 'Fin semana' : 'Festivo'}
                    </Text>
                  ))}
                </View>
                {(['tarde', 'noche'] as const).map((fr) => (
                  <View key={fr} style={[styles.tarifaTableRow, fr === 'noche' && styles.tarifaTableRowLast]}>
                    <View style={styles.tarifaFranjaLabel}>
                      <Text style={styles.tarifaFranjaTitle}>{fr === 'tarde' ? 'Tarde' : 'Noche'}</Text>
                    </View>
                    {(['laborable', 'fin_semana', 'festivo'] as const).map((td) => {
                      const cellKey = `${fr}-${td}`;
                      const imp = tarifas[fr][td];
                      const editingCell = focusedTarifa?.key === cellKey;
                      return (
                        <TextInput
                          key={cellKey}
                          style={styles.tarifaCellInput}
                          keyboardType="decimal-pad"
                          placeholder="0,00 €"
                          placeholderTextColor={colors.textMuted}
                          value={
                            editingCell && focusedTarifa?.key === cellKey
                              ? focusedTarifa.text
                              : imp === 0
                                ? ''
                                : formatMoneda(imp)
                          }
                          onFocus={() => {
                            setFocusedTarifa({
                              key: cellKey,
                              text: numeroATextoTarifaEditable(imp),
                            });
                          }}
                          onChangeText={(t) => {
                            setFocusedTarifa({ key: cellKey, text: t });
                            const n = parseEuroInputToNumber(t);
                            setTarifas((prev) => ({
                              ...prev,
                              [fr]: { ...prev[fr], [td]: n },
                            }));
                          }}
                          onBlur={() => {
                            setFocusedTarifa(null);
                          }}
                        />
                      );
                    })}
                  </View>
                ))}
              </View>

              {modalError ? (
                <View style={styles.errorBanner}>
                  <MaterialIcons name="error-outline" size={18} color={statusColors.danger.text} />
                  <Text style={styles.errorBannerText}>{modalError}</Text>
                </View>
              ) : null}

              <Pressable
                style={({ pressed }) => [styles.saveBtn, saving && styles.saveBtnDisabled, pressed && !saving && styles.saveBtnPressed]}
                onPress={() => guardar()}
                disabled={saving}
                accessibilityRole="button"
                accessibilityLabel="Guardar artista"
              >
                {saving ? <ActivityIndicator color={colors.surface} /> : <Text style={styles.saveBtnText}>Guardar</Text>}
              </Pressable>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <Modal visible={vistaImagenOpen} transparent animationType="fade" onRequestClose={cerrarVistaImagen}>
        <View style={styles.vistaImagenOverlay}>
          <Pressable style={styles.vistaImagenBackdrop} onPress={cerrarVistaImagen} accessibilityLabel="Cerrar" />
          <View style={styles.vistaImagenCard} onStartShouldSetResponder={() => true}>
            <View style={styles.vistaImagenHeader}>
              <Text style={styles.vistaImagenTitle} numberOfLines={1}>
                {vistaImagenTitulo}
              </Text>
              <TouchableOpacity onPress={cerrarVistaImagen} accessibilityLabel="Cerrar">
                <MaterialIcons name="close" size={26} color={colors.surface} />
              </TouchableOpacity>
            </View>
            {vistaImagenLoading ? (
              <View style={styles.vistaImagenBody}>
                <ActivityIndicator size="large" color={colors.accent} />
              </View>
            ) : vistaImagenError ? (
              <View style={styles.vistaImagenBody}>
                <MaterialIcons name="error-outline" size={40} color={colors.danger} />
                <Text style={styles.vistaImagenError}>{vistaImagenError}</Text>
              </View>
            ) : vistaImagenUrl ? (
              <View style={styles.vistaImagenImgWrap}>
                <Image source={{ uri: vistaImagenUrl }} style={styles.vistaImagenImg} resizeMode="contain" />
              </View>
            ) : (
              <View style={styles.vistaImagenBody}>
                <Text style={styles.vistaImagenError}>Sin imagen</Text>
              </View>
            )}
          </View>
        </View>
      </Modal>

      <Modal visible={confirmDeleteVisible} transparent animationType="fade" onRequestClose={cancelarBorrado}>
        <Pressable style={styles.confirmOverlay} onPress={cancelarBorrado}>
          <Pressable style={styles.confirmCard} onPress={(e) => e.stopPropagation()}>
            <MaterialIcons name="warning" size={36} color="#f59e0b" style={{ alignSelf: 'center' }} />
            <Text style={styles.confirmTitle}>Eliminar artista</Text>
            <Text style={styles.confirmText}>
              ¿Eliminar <Text style={{ fontFamily: fontFamily.bold, fontWeight: typography.titulo.fontWeight }}>{artistaToDelete?.nombre_artistico || 'este artista'}</Text>? Esta acción no se puede deshacer.
            </Text>
            <View style={styles.confirmButtons}>
              <TouchableOpacity style={styles.confirmBtn} onPress={cancelarBorrado} disabled={deleting}>
                <Text style={styles.confirmBtnText}>Cancelar</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.confirmBtn, styles.confirmBtnDanger]} onPress={confirmarBorrado} disabled={deleting}>
                {deleting ? <ActivityIndicator size="small" color={colors.surface} /> : <Text style={styles.confirmBtnTextDanger}>Eliminar</Text>}
              </TouchableOpacity>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal visible={pickerEstilosOpen} transparent animationType="fade" onRequestClose={() => setPickerEstilosOpen(false)}>
        <Pressable style={styles.dropdownOverlay} onPress={() => setPickerEstilosOpen(false)}>
          <View style={styles.dropdownCard} onStartShouldSetResponder={() => true}>
            <Text style={styles.dropdownTitle}>Estilos musicales</Text>
            <Text style={styles.dropdownSubtitle}>Toca para marcar o desmarcar (orden alfabético)</Text>
            <ScrollView style={styles.dropdownList} keyboardShouldPersistTaps="handled" nestedScrollEnabled>
              {ESTILOS_OPTS_ORDEN.map((e) => {
                const on = (editing?.estilos_musicales || []).includes(e);
                return (
                  <TouchableOpacity
                    key={e}
                    style={[styles.dropdownRow, on && styles.dropdownRowOn]}
                    onPress={() => toggleEstilo(e)}
                    activeOpacity={0.7}
                  >
                    <MaterialIcons name={on ? 'check-box' : 'check-box-outline-blank'} size={22} color={on ? colors.accent : colors.textMuted} />
                    <Text style={[styles.dropdownRowText, on && styles.dropdownRowTextOn]}>{e}</Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
            <TouchableOpacity style={styles.dropdownDone} onPress={() => setPickerEstilosOpen(false)}>
              <Text style={styles.dropdownDoneText}>Listo</Text>
            </TouchableOpacity>
          </View>
        </Pressable>
      </Modal>

      <Modal visible={pickerTipoOpen} transparent animationType="fade" onRequestClose={() => setPickerTipoOpen(false)}>
        <Pressable style={styles.dropdownOverlay} onPress={() => setPickerTipoOpen(false)}>
          <View style={styles.dropdownCard} onStartShouldSetResponder={() => true}>
            <Text style={styles.dropdownTitle}>Tipo de artista</Text>
            <Text style={styles.dropdownSubtitle}>Toca para marcar o desmarcar (orden alfabético)</Text>
            <ScrollView style={styles.dropdownList} keyboardShouldPersistTaps="handled" nestedScrollEnabled>
              {TIPO_OPTS_ORDEN.map((e) => {
                const on = (editing?.tipo_artista || []).includes(e);
                return (
                  <TouchableOpacity
                    key={e}
                    style={[styles.dropdownRow, on && styles.dropdownRowOn]}
                    onPress={() => toggleTipo(e)}
                    activeOpacity={0.7}
                  >
                    <MaterialIcons name={on ? 'check-box' : 'check-box-outline-blank'} size={22} color={on ? colors.accent : colors.textMuted} />
                    <Text style={[styles.dropdownRowText, on && styles.dropdownRowTextOn]}>{e}</Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
            <TouchableOpacity style={styles.dropdownDone} onPress={() => setPickerTipoOpen(false)}>
              <Text style={styles.dropdownDoneText}>Listo</Text>
            </TouchableOpacity>
          </View>
        </Pressable>
      </Modal>
      </>
      )}
    </View>
  );
}

/** Entre radius.sm (6) y radius.md (10). */
const RADIO_MEDIO = 8;
/** Entre radius.lg (12) y radius.xl (16). */
const RADIO_TARJETA = 14;

const styles = StyleSheet.create({
  screenWrap: { flex: 1, backgroundColor: colors.bg },
  sinPermisoBox: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: SPACING.sm, padding: SPACING.xl },
  sinPermisoText: { fontFamily: fontFamily.regular, fontSize: fontSizes[14], color: colors.textMuted, textAlign: 'center' },
  cabecera: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    padding: SPACING.lg,
    paddingBottom: SPACING.sm,
  },
  cabeceraPila: { flexDirection: 'column', alignItems: 'stretch' },
  cabeceraTitulo: { flexDirection: 'row', alignItems: 'baseline', gap: SPACING.sm, flexShrink: 0 },
  titulo: {
    fontSize: fontSizes[20],
    fontFamily: fontFamily.bold,
    fontWeight: typography.titulo.fontWeight,
    color: colors.textStrong,
  },
  contador: { fontFamily: fontFamily.regular, fontSize: fontSizes[13], color: colors.textMuted },
  cabeceraBusca: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, minWidth: 0 },
  cabeceraBuscaPila: { flexGrow: 0, alignSelf: 'stretch' },
  busca: {
    flex: 1,
    minWidth: 0,
    minHeight: MIN_TOUCH,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    paddingHorizontal: SPACING.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
  },
  buscaInput: {
    flex: 1,
    minWidth: 0,
    minHeight: MIN_TOUCH,
    fontFamily: fontFamily.regular,
    fontSize: fontSizes[14],
    color: colors.textStrong,
  },
  btnNuevo: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.xs,
    minHeight: MIN_TOUCH,
    paddingHorizontal: SPACING.md,
    borderRadius: radius.md,
    backgroundColor: colors.accent,
  },
  btnNuevoText: {
    fontFamily: fontFamily.semibold,
    fontWeight: typography.boton.fontWeight,
    fontSize: fontSizes[14],
    color: colors.surface,
  },
  lista: { gap: SPACING.sm, paddingHorizontal: SPACING.lg, paddingBottom: SPACING.lg },
  listaConFab: { paddingBottom: MIN_TOUCH + SPACING.xl * 2 },
  listaScroll: { flex: 1, minHeight: 0 },
  tabla: { flex: 1, minHeight: 0, paddingHorizontal: SPACING.lg },
  filaCabecera: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingVertical: SPACING.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  cabCol: {
    fontFamily: fontFamily.semibold,
    fontWeight: typography.boton.fontWeight,
    fontSize: fontSizes[12],
    color: colors.textMuted,
  },
  fila: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    minHeight: MIN_TOUCH + SPACING.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  celda: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, minWidth: 0 },
  celdaTexto: {
    fontFamily: fontFamily.regular,
    fontSize: fontSizes[14],
    color: colors.textStrong,
  },
  colArtista: { flex: 2.2, minWidth: 0 },
  colTipo: { flex: 1.2, minWidth: 0 },
  colComponentes: { width: 110 },
  colEstilos: { flex: 2, minWidth: 0 },
  colEstado: { width: 96 },
  colTarifa: { flex: 1.6, minWidth: 0, flexDirection: 'column', alignItems: 'flex-start' },
  colMenu: { width: MIN_TOUCH, flexGrow: 0 },
  avatar: {
    width: 32,
    height: 32,
    borderRadius: radius.pill,
    backgroundColor: colors.accentMuted,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  avatarTexto: {
    fontSize: fontSizes[12],
    fontFamily: fontFamily.bold,
    fontWeight: typography.titulo.fontWeight,
    color: statusColors.info.text,
  },
  nombre: {
    flex: 1,
    minWidth: 0,
    fontFamily: fontFamily.semibold,
    fontWeight: typography.boton.fontWeight,
    fontSize: fontSizes[14],
    color: colors.textStrong,
  },
  meta: { fontFamily: fontFamily.regular, fontSize: fontSizes[13], color: colors.textMuted },
  chips: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs, flexWrap: 'wrap', flex: 1, minWidth: 0 },
  cifraEtiqueta: { fontFamily: fontFamily.regular, fontSize: fontSizes[12], color: colors.textMuted },
  cifraValor: {
    fontVariant: ['tabular-nums'],
    fontFamily: fontFamily.bold,
    fontWeight: typography.titulo.fontWeight,
    fontSize: fontSizes[14],
    color: colors.textStrong,
  },
  verTarifasBtn: {
    minHeight: MIN_TOUCH,
    justifyContent: 'center',
    paddingHorizontal: SPACING.xs,
    alignSelf: 'stretch',
  },
  verTarifas: {
    fontFamily: fontFamily.semibold,
    fontWeight: typography.boton.fontWeight,
    fontSize: fontSizes[13],
    color: colors.accent,
  },
  menuBtn: { width: MIN_TOUCH, height: MIN_TOUCH, alignItems: 'center', justifyContent: 'center' },
  ficha: { gap: SPACING.sm },
  fichaTope: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  fichaTarifa: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: SPACING.sm },
  fab: {
    position: 'absolute',
    right: SPACING.lg,
    bottom: SPACING.lg,
    width: MIN_TOUCH + SPACING.md,
    height: MIN_TOUCH + SPACING.md,
    borderRadius: radius.pill,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
  menuFondo: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: SPACING.lg,
    backgroundColor: colors.overlay,
  },
  menuCaja: {
    width: '100%',
    maxWidth: 320,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: SPACING.sm,
    gap: SPACING.xs,
    zIndex: 2,
  },
  menuTitulo: {
    fontFamily: fontFamily.semibold,
    fontWeight: typography.boton.fontWeight,
    fontSize: fontSizes[14],
    color: colors.textStrong,
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.sm,
  },
  menuOpcion: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    minHeight: MIN_TOUCH,
    paddingHorizontal: SPACING.sm,
    borderRadius: radius.md,
  },
  menuOpcionTexto: {
    fontFamily: fontFamily.semibold,
    fontWeight: typography.boton.fontWeight,
    fontSize: fontSizes[14],
    color: colors.textStrong,
  },
  menuOpcionPeligro: { color: colors.danger },

  cellImagenBtn: { alignItems: 'center', justifyContent: 'center', padding: SPACING.xs },
  vistaImagenOverlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  /** Más oscuro que colors.overlay. */
  vistaImagenBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(15, 23, 42, 0.92)',
  },
  vistaImagenCard: {
    width: '100%',
    maxWidth: 520,
    maxHeight: '90%',
    zIndex: 2,
    borderRadius: radius.lg,
    overflow: 'hidden',
    backgroundColor: '#1e293b', // Cromo oscuro del visor; no es colors.textStrong.
  },
  vistaImagenHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: SPACING.md,
    backgroundColor: colors.textStrong,
  },
  vistaImagenTitle: { flex: 1, fontSize: fontSizes[16], fontFamily: fontFamily.bold, fontWeight: typography.titulo.fontWeight, color: colors.bg, marginRight: SPACING.sm },
  vistaImagenBody: {
    minHeight: 180,
    justifyContent: 'center',
    alignItems: 'center',
    padding: SPACING.xl,
    gap: SPACING.md,
  },
  vistaImagenError: { color: '#fecaca', fontFamily: fontFamily.regular, fontSize: fontSizes[14], textAlign: 'center' },
  vistaImagenImgWrap: {
    width: '100%',
    backgroundColor: colors.textStrong,
    alignItems: 'center',
  },
  vistaImagenImg: { width: '100%', height: 380, backgroundColor: colors.textStrong },
  refreshBtn: {
    padding: 6,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    backgroundColor: colors.bg,
  },
  badge: { paddingHorizontal: SPACING.sm, paddingVertical: 2, borderRadius: radius.sm, alignSelf: 'flex-start' },
  badgeText: { fontFamily: fontFamily.semibold, fontWeight: typography.boton.fontWeight },
  badgeActivo: { backgroundColor: statusColors.success.bg },
  badgeInactivo: { backgroundColor: statusColors.danger.bg },
  badgeTextActivo: { color: colors.success },
  badgeTextInactivo: { color: colors.danger },
  /** Más oscuro que colors.overlay. */
  confirmOverlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    padding: 20,
  },
  confirmCard: {
    width: '100%',
    maxWidth: 400,
    backgroundColor: colors.surface,
    borderRadius: RADIO_TARJETA,
    padding: 20,
  },
  /** 17 px: entre fontSizes[16] y fontSizes[18]. */
  confirmTitle: { fontSize: 17, fontFamily: fontFamily.bold, fontWeight: typography.titulo.fontWeight, color: colors.textPrimary, textAlign: 'center', marginTop: SPACING.sm },
  confirmText: { fontFamily: fontFamily.regular, fontSize: fontSizes[14], color: colors.textMuted, textAlign: 'center', marginTop: 10, lineHeight: 20 },
  confirmButtons: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 20 },
  confirmBtn: { paddingVertical: 10, paddingHorizontal: SPACING.lg, borderRadius: RADIO_MEDIO, borderWidth: 1, borderColor: colors.border },
  confirmBtnDanger: { backgroundColor: colors.danger, borderColor: colors.danger },
  confirmBtnText: { fontSize: fontSizes[14], color: colors.textPrimary, fontFamily: fontFamily.semibold, fontWeight: typography.boton.fontWeight },
  confirmBtnTextDanger: { fontSize: fontSizes[14], color: colors.surface, fontFamily: fontFamily.bold, fontWeight: typography.titulo.fontWeight },
  modalOverlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: SPACING.xl,
  },
  /** Más oscuro que colors.overlay. */
  modalBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
  },
  modalCard: {
    width: '100%',
    maxWidth: 400,
    maxHeight: '88%',
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    paddingBottom: SPACING.lg,
    overflow: 'hidden',
    shadowColor: colors.textStrong,
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.25,
    shadowRadius: 24,
    elevation: 12,
  },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: SPACING.lg, borderBottomWidth: 1, borderBottomColor: colors.border },
  modalTitle: { fontSize: fontSizes[18], fontFamily: fontFamily.bold, fontWeight: typography.titulo.fontWeight, color: colors.textPrimary },
  modalScroll: { padding: SPACING.lg },
  label: { fontSize: fontSizes[12], fontFamily: fontFamily.semibold, fontWeight: typography.boton.fontWeight, color: colors.textPrimary, marginBottom: SPACING.xs, marginTop: 10 },
  selectField: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: RADIO_MEDIO,
    paddingHorizontal: 10,
    paddingVertical: Platform.OS === 'ios' ? 10 : 8,
    backgroundColor: colors.bg,
    gap: 6,
  },
  selectFieldText: { flex: 1, fontFamily: fontFamily.regular, fontSize: fontSizes[14], color: colors.textPrimary },
  selectFieldPlaceholder: { color: colors.textMuted },
  /** Más oscuro que colors.overlay. */
  dropdownOverlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    padding: 20,
  },
  dropdownCard: {
    width: '100%',
    maxWidth: 360,
    maxHeight: '70%',
    backgroundColor: colors.surface,
    borderRadius: RADIO_TARJETA,
    padding: SPACING.lg,
    overflow: 'hidden',
  },
  dropdownTitle: { fontSize: 17, fontFamily: fontFamily.bold, fontWeight: typography.titulo.fontWeight, color: colors.textPrimary },
  dropdownSubtitle: { fontFamily: fontFamily.regular, fontSize: typography.etiqueta.fontSize, color: colors.textMuted, marginTop: SPACING.xs, marginBottom: SPACING.sm },
  dropdownList: { maxHeight: 320 },
  dropdownRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: SPACING.xs,
    borderBottomWidth: 1,
    borderBottomColor: colors.navActive,
  },
  dropdownRowOn: { backgroundColor: colors.accentMuted },
  dropdownRowText: { flex: 1, fontFamily: fontFamily.regular, fontSize: fontSizes[14], color: colors.textPrimary },
  dropdownRowTextOn: { fontFamily: fontFamily.semibold, fontWeight: typography.boton.fontWeight, color: statusColors.info.text },
  dropdownDone: {
    marginTop: SPACING.md,
    backgroundColor: colors.accent,
    borderRadius: radius.md,
    paddingVertical: SPACING.md,
    alignItems: 'center',
  },
  dropdownDoneText: { color: colors.surface, fontFamily: fontFamily.bold, fontWeight: typography.titulo.fontWeight, fontSize: fontSizes[16] },
  imgSection: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: RADIO_MEDIO,
    padding: SPACING.md,
    backgroundColor: '#fafafa',
  },
  imgStatus: { fontFamily: fontFamily.regular, fontSize: fontSizes[13], color: colors.textPrimary, marginBottom: SPACING.sm },
  imgPreviewTouchable: {
    width: '100%',
    minHeight: 180,
    maxHeight: 220,
    borderRadius: radius.lg,
    overflow: 'hidden',
    backgroundColor: colors.navActive,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderStyle: 'dashed',
  },
  imgPreview: { width: '100%', minHeight: 180, maxHeight: 220 },
  imgPreviewPlaceholder: {
    minHeight: 180,
    justifyContent: 'center',
    alignItems: 'center',
    padding: SPACING.lg,
    gap: 6,
  },
  imgPreviewPlaceholderText: { fontSize: fontSizes[14], color: colors.textMuted, fontFamily: fontFamily.semibold, fontWeight: typography.boton.fontWeight, textAlign: 'center' },
  imgPreviewPlaceholderHint: { fontFamily: fontFamily.regular, fontSize: fontSizes[12], color: colors.textMuted, textAlign: 'center' },
  /** Más oscuro que colors.overlay. */
  imgPreviewLoading: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  imgFormatHint: { fontFamily: fontFamily.regular, fontSize: typography.etiqueta.fontSize, color: colors.textMuted, marginTop: SPACING.sm, lineHeight: 16 },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: RADIO_MEDIO,
    paddingHorizontal: 10,
    paddingVertical: Platform.OS === 'ios' ? 10 : 6,
    fontFamily: fontFamily.regular, fontSize: fontSizes[14],
    color: colors.textPrimary,
    backgroundColor: colors.bg,
  },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: SPACING.sm },
  tarifaHintBox: {
    backgroundColor: colors.navActive,
    borderRadius: RADIO_MEDIO,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 10,
    paddingVertical: SPACING.sm,
    marginBottom: SPACING.sm,
  },
  tarifaHint: { fontFamily: fontFamily.regular, fontSize: fontSizes.badge, color: colors.textMuted, lineHeight: 14 },
  tarifaTable: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: RADIO_MEDIO,
    overflow: 'hidden',
    backgroundColor: colors.surface,
  },
  tarifaTableRow: { flexDirection: 'row', alignItems: 'stretch', borderBottomWidth: 1, borderBottomColor: colors.border },
  tarifaTableRowLast: { borderBottomWidth: 0 },
  tarifaTableCorner: { width: 72, minHeight: 36, borderRightWidth: 1, borderRightColor: colors.border, backgroundColor: colors.bg },
  tarifaTableHead: {
    flex: 1,
    textAlign: 'center',
    fontSize: typography.etiqueta.fontSize,
    fontFamily: fontFamily.bold, fontWeight: typography.titulo.fontWeight,
    color: colors.textPrimary,
    paddingVertical: SPACING.sm,
    borderRightWidth: 1,
    borderRightColor: colors.border,
    backgroundColor: colors.navActive,
  },
  tarifaFranjaLabel: {
    width: 72,
    justifyContent: 'center',
    paddingHorizontal: 6,
    borderRightWidth: 1,
    borderRightColor: colors.border,
    backgroundColor: colors.bg,
  },
  tarifaFranjaTitle: { fontSize: fontSizes[12], fontFamily: fontFamily.bold, fontWeight: typography.titulo.fontWeight, color: colors.textPrimary },
  tarifaCellInput: {
    flex: 1,
    minWidth: 0,
    borderRightWidth: 1,
    borderRightColor: colors.border,
    paddingVertical: Platform.OS === 'ios' ? 10 : 8,
    paddingHorizontal: 6,
    fontFamily: fontFamily.regular, fontSize: fontSizes[13],
    color: colors.textPrimary,
    textAlign: 'right',
    fontVariant: ['tabular-nums'],
    backgroundColor: colors.surface,
  },
  saveBtn: { backgroundColor: colors.accent, borderRadius: radius.md, padding: 14, alignItems: 'center', marginTop: SPACING.md },
  saveBtnDisabled: { opacity: 0.6 },
  saveBtnPressed: { opacity: 0.85 },
  saveBtnText: { color: colors.surface, fontFamily: fontFamily.bold, fontWeight: typography.titulo.fontWeight, fontSize: fontSizes[16] },
  inputError: { borderColor: colors.danger, backgroundColor: '#fff7ed' },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING.sm,
    marginTop: SPACING.md,
    padding: 10,
    borderRadius: RADIO_MEDIO,
    backgroundColor: statusColors.danger.bg,
    borderWidth: 1,
    borderColor: '#fecaca',
  },
  errorBannerText: { flex: 1, fontFamily: fontFamily.regular, fontSize: fontSizes[12], color: '#991b1b', lineHeight: 18 },
});
