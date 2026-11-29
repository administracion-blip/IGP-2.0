import { Platform } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { apiFetch } from '../utils/api';
import { statusColors } from '../constants/theme';

export const API_ALBARANES = '/api/albaranes-proveedor';

export type EstadoAlbaran =
  | 'pendiente_separacion'
  | 'leyendo'
  | 'para_revisar'
  | 'con_diferencias'
  | 'sin_pedido'
  | 'error_lectura'
  | 'listo_confirmar'
  | 'enviando'
  | 'creado_en_agora'
  | 'descartado';

export type EstadoLote = 'subido' | 'separando' | 'separado' | 'error';

/** El backend copia los campos tal cual: un aviso antiguo puede venir sin alguno. */
export type AvisoAlbaran = { tipo?: string; nivel?: string; texto?: string };

export type TotalesLeidos = { base: number | null; iva: number | null; total: number | null };

export type AlbaranResumen = {
  albaranId: string;
  loteId: string;
  warehouseId: string;
  estado: EstadoAlbaran;
  motivoError: string | null;
  faseError: 'separacion' | 'lectura' | null;
  creadoEn: string;
  actualizadoEn: string;
  supplierId: string | null;
  proveedorNombre: string | null;
  proveedorManual: boolean;
  cifLeido: string | null;
  proveedorNombreLeido: string | null;
  numeroProveedor: string | null;
  fechaProveedor: string | null;
  fechaAlbaran: string | null;
  totalesLeidos: TotalesLeidos | null;
  iaUsada: boolean;
  numPaginas: number;
  avisos: AvisoAlbaran[];
  numAvisos: number;
};

export type ProgresoLote = { total: number; leidos: number; error: number; enCurso: number };

export type LoteResumen = {
  loteId: string;
  warehouseId: string;
  estado: EstadoLote;
  motivoError: string | null;
  creadoEn: string;
  creadoPorNombre: string | null;
  numPaginas: number;
  numAlbaranes: number;
  numLeidos: number;
  numError: number;
  progreso: ProgresoLote;
};

export type PaginaRef = { archivo: number; pagina: number };

export type PaginaVista = PaginaRef & {
  miniaturaUrl: string | null;
  imagenUrl: string | null;
  cif: string | null;
  numero: string | null;
  fecha: string | null;
  /** `null` mientras la página no se ha leído. */
  ocr: boolean | null;
};

export type ArchivoLote = {
  indice: number;
  nombre?: string;
  tipo?: string;
  bytes?: number;
  paginas?: number;
  url: string | null;
};

export type GrupoSeparacion = { albaranId: string | null; paginas: PaginaRef[] };

export type LoteDetalle = LoteResumen & {
  version: string;
  archivos: ArchivoLote[];
  separacion: GrupoSeparacion[];
  paginasQuitadas: PaginaRef[];
  editable: boolean;
};

export type RespuestaLote = { lote: LoteDetalle; albaranes: AlbaranResumen[]; paginas: PaginaVista[] };

export type LineaLeida = {
  indice: number;
  descripcionLeida: string | null;
  cantidadLeida: number | null;
  precioLeido: number | null;
  importeLeido: number | null;
  cantidad: number;
  precio: number;
};

export type AlbaranDetalle = AlbaranResumen & {
  empresaId: string | null;
  numeroProveedorNorm: string | null;
  paginas: PaginaRef[];
};

export type RespuestaAlbaran = {
  albaran: AlbaranDetalle;
  lineas: LineaLeida[];
  paginas: PaginaVista[];
  lote: { loteId: string; estado: EstadoLote | null };
};

export type CandidatoProveedor = {
  supplierId: string;
  nombre: string;
  cif: string | null;
  origen: 'agora' | 'historial';
  empresaId: string | null;
};

export type RespuestaCandidatos = {
  cifLeido: string | null;
  motivo: 'unico' | 'varios' | 'ninguno' | 'sin_cif';
  candidatos: CandidatoProveedor[];
};

export type ProveedorAgora = { supplierId: string; nombre: string; cif: string | null };

export type AlmacenAlbaranes = { warehouseId: string; nombre: string };

export type RespuestaBandeja = {
  albaranes: AlbaranResumen[];
  cursor: string | null;
  lotes: Record<string, LoteResumen>;
};

export const ESTADOS_ALBARAN: EstadoAlbaran[] = [
  'pendiente_separacion',
  'leyendo',
  'para_revisar',
  'con_diferencias',
  'sin_pedido',
  'error_lectura',
  'listo_confirmar',
  'enviando',
  'creado_en_agora',
  'descartado',
];

export const ETIQUETA_ESTADO: Record<EstadoAlbaran, string> = {
  pendiente_separacion: 'Separando',
  leyendo: 'Leyendo',
  para_revisar: 'Para revisar',
  con_diferencias: 'Con diferencias',
  sin_pedido: 'Sin pedido',
  error_lectura: 'Error de lectura',
  listo_confirmar: 'Listo para confirmar',
  enviando: 'Enviando',
  creado_en_agora: 'En Ágora',
  descartado: 'Descartado',
};

export const COLOR_ESTADO: Record<EstadoAlbaran, { bg: string; text: string }> = {
  pendiente_separacion: statusColors.neutral,
  leyendo: statusColors.neutral,
  para_revisar: statusColors.info,
  con_diferencias: statusColors.warning,
  sin_pedido: statusColors.warning,
  error_lectura: statusColors.danger,
  listo_confirmar: statusColors.success,
  enviando: statusColors.info,
  creado_en_agora: statusColors.success,
  descartado: statusColors.neutral,
};

export const ETIQUETA_ESTADO_LOTE: Record<EstadoLote, string> = {
  subido: 'Subido',
  separando: 'Separando',
  separado: 'Separado',
  error: 'Error',
};

export const ESTADOS_EN_CURSO: EstadoAlbaran[] = ['pendiente_separacion', 'leyendo'];

export function etiquetaEstado(estado: string): string {
  return ETIQUETA_ESTADO[estado as EstadoAlbaran] ?? estado;
}

export function colorEstado(estado: string): { bg: string; text: string } {
  return COLOR_ESTADO[estado as EstadoAlbaran] ?? statusColors.neutral;
}

export function albaranEnCurso(a: Pick<AlbaranResumen, 'estado'>): boolean {
  return ESTADOS_EN_CURSO.includes(a.estado);
}

export function textosAvisos(avisos: AvisoAlbaran[] | null | undefined): string[] {
  return (avisos ?? []).map((a) => a.texto || a.tipo || '').filter(Boolean);
}

export function textoProgreso(p: ProgresoLote | null | undefined): string {
  if (!p || !p.total) return '—';
  const base = `${p.leidos} de ${p.total} leídos`;
  return p.error > 0 ? `${base} · ${p.error} con error` : base;
}

/**
 * Fusiona la primera página recién pedida con la lista ya cargada (orden: más
 * recientes primero). Las filas de la primera página anterior que ya no vienen
 * se quitan solo si deberían haber venido (no las ha empujado a la página 2 una
 * subida nueva); el resto de filas cargadas se conservan tal cual.
 */
export function fusionarPrimeraPagina(
  previas: AlbaranResumen[],
  idsPrimeraAnterior: Set<string>,
  nueva: AlbaranResumen[],
  hayMas: boolean,
): AlbaranResumen[] {
  const idsNueva = new Set(nueva.map((f) => f.albaranId));
  const masAntigua = nueva.length ? nueva[nueva.length - 1].creadoEn : null;
  const resto = previas.filter((f) => {
    if (idsNueva.has(f.albaranId)) return false;
    if (!idsPrimeraAnterior.has(f.albaranId)) return true;
    const empujada = hayMas && masAntigua != null && f.creadoEn < masAntigua;
    return empujada;
  });
  return [...nueva, ...resto];
}

/** Lee el cuerpo JSON sin lanzar si viene vacío o no es JSON. */
export async function leerJson<T>(res: Response): Promise<Partial<T> & { error?: string }> {
  return (await res.json().catch(() => ({}))) as Partial<T> & { error?: string };
}

// ── Borrador de separación (edición local hasta «Guardar separación») ──

export function clavePagina(p: PaginaRef): string {
  return `${p.archivo}:${p.pagina}`;
}

export function clonarGrupos(grupos: GrupoSeparacion[]): GrupoSeparacion[] {
  return grupos.map((g) => ({ albaranId: g.albaranId, paginas: g.paginas.map((p) => ({ ...p })) }));
}

export function mismaSeparacion(a: GrupoSeparacion[], b: GrupoSeparacion[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((g, i) => {
    const o = b[i];
    if (g.albaranId !== o.albaranId || g.paginas.length !== o.paginas.length) return false;
    return g.paginas.every((p, j) => clavePagina(p) === clavePagina(o.paginas[j]));
  });
}

/** Parte el grupo en la página `pi`: la primera parte conserva el id, la segunda va con `null`. */
export function separarDesde(grupos: GrupoSeparacion[], gi: number, pi: number): GrupoSeparacion[] {
  const g = grupos[gi];
  if (!g || pi <= 0 || pi >= g.paginas.length) return grupos;
  const copia = clonarGrupos(grupos);
  const actual = copia[gi];
  const resto = actual.paginas.splice(pi);
  copia.splice(gi + 1, 0, { albaranId: null, paginas: resto });
  return copia;
}

/** Une el grupo con el anterior; se queda el id del anterior. */
export function unirConAnterior(grupos: GrupoSeparacion[], gi: number): GrupoSeparacion[] {
  if (gi <= 0 || gi >= grupos.length) return grupos;
  const copia = clonarGrupos(grupos);
  const [actual] = copia.splice(gi, 1);
  copia[gi - 1].paginas.push(...actual.paginas);
  return copia;
}

/** Quita la página; si el grupo se queda vacío, desaparece. */
export function quitarPagina(grupos: GrupoSeparacion[], gi: number, pi: number): GrupoSeparacion[] {
  const g = grupos[gi];
  if (!g || pi < 0 || pi >= g.paginas.length) return grupos;
  const copia = clonarGrupos(grupos);
  copia[gi].paginas.splice(pi, 1);
  return copia.filter((x) => x.paginas.length > 0);
}

export function totalPaginas(grupos: GrupoSeparacion[]): number {
  return grupos.reduce((s, g) => s + g.paginas.length, 0);
}

// ── Subida ──

export const MAX_ARCHIVOS_LOTE = 10;

export type ArchivoElegido = {
  nombre: string;
  tipo: string;
  /** Web: el fichero tal cual. */
  blob?: Blob;
  /** Nativo: URI local para `FormData`. */
  uri?: string;
};

/** Selector de PDF e imágenes, varios a la vez. `null` si se cancela. */
export async function elegirArchivosAlbaran(): Promise<ArchivoElegido[] | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: ['application/pdf', 'image/*'],
    multiple: true,
    copyToCacheDirectory: true,
  });
  if (result.canceled || !result.assets?.length) return null;
  const elegidos: ArchivoElegido[] = [];
  for (const asset of result.assets) {
    const nombre = asset.name || 'albaran';
    const tipo = asset.mimeType || (nombre.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/jpeg');
    if (Platform.OS === 'web') {
      const blob = asset.file ?? (await (await fetch(asset.uri)).blob());
      elegidos.push({ nombre, tipo, blob });
    } else {
      elegidos.push({ nombre, tipo, uri: asset.uri });
    }
  }
  return elegidos;
}

/** `POST /lotes` (202). Devuelve el lote creado. */
export async function subirLoteAlbaranes(
  warehouseId: string,
  archivos: ArchivoElegido[],
): Promise<{ loteId: string }> {
  const form = new FormData();
  form.append('warehouseId', warehouseId);
  for (const a of archivos) {
    if (a.blob) {
      form.append('archivos', a.blob, a.nombre);
    } else if (a.uri) {
      form.append('archivos', { uri: a.uri, name: a.nombre, type: a.tipo } as unknown as Blob);
    }
  }
  const res = await apiFetch(`${API_ALBARANES}/lotes`, { method: 'POST', body: form, timeoutMs: 120000 });
  const data = await leerJson<{ ok: boolean; loteId: string }>(res);
  if (!res.ok || !data.loteId) throw new Error(data.error || 'No se pudieron subir los albaranes');
  return { loteId: data.loteId };
}
