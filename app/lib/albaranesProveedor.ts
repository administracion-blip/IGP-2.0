import { Platform } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { apiFetch } from '../utils/api';
import { formatFecha } from '../utils/formatFecha';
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

/** `Status` de los pedidos de compra de Ágora. */
export type StatusPedido = 'Draft' | 'Confirmed' | 'PartialDelivery' | 'Delivered';

/** `MIA` si la serie es la de los pedidos de MIA; `AGORA` el resto. */
export type OrigenPedido = 'MIA' | 'AGORA';

/** Pedido vinculado al albarán. `puntuacion` es 0–1; `null` si lo eligió el usuario sin puntuar. */
export type PedidoRef = {
  serie: string;
  numero: number;
  fecha: string | null;
  origen: OrigenPedido | null;
  supplierId: string | null;
  puntuacion: number | null;
  manual: boolean;
  elegidoEn: string | null;
};

export type DesgloseCandidato = { fecha: number | null; productos: number | null; importe: number | null };

export type Candidato = {
  serie: string;
  numero: number;
  fecha: string | null;
  status: StatusPedido | null;
  origen: OrigenPedido | null;
  importe: number | null;
  numLineas: number;
  puntuacion: number;
  porcentaje: number;
  desglose: DesgloseCandidato;
  motivos: string[];
};

/**
 * `referencia` es el nº de albarán del proveedor. En Ágora, `serie`/`numero` son
 * los del albarán de compra; en IGP, los de su envío a Ágora si ya se envió.
 */
export type Duplicado = {
  en: 'igp' | 'agora';
  referencia: string | null;
  albaranId: string | null;
  estado: EstadoAlbaran | null;
  serie: string | null;
  numero: number | string | null;
  fecha: string | null;
  warehouseId: string | null;
  comprobadoEn: string | null;
};

export type ClaveComprobacion = 'proveedor' | 'numero' | 'fecha' | 'totales' | 'duplicado';
export type EstadoComprobacion = 'ok' | 'aviso' | 'error';
export type Comprobacion = { clave: ClaveComprobacion; estado: EstadoComprobacion; texto: string };

export type LineaPedidoVista = {
  lineIndex: number;
  productId: string | null;
  productName: string | null;
  purchaseUnitId: string | null;
  purchaseUnitName: string | null;
  orderedQuantity: number;
  deliveredQuantity: number;
  pendienteQuantity: number;
  price: number | null;
};

export type PedidoVista = {
  serie: string;
  numero: number;
  fecha: string | null;
  status: StatusPedido | null;
  origen: OrigenPedido | null;
  supplierId: string | null;
  supplierName: string | null;
  warehouseId: string | null;
  warehouseName: string | null;
  importe: number | null;
  numLineas: number;
  pendiente: boolean;
  sincronizadoEn: string | null;
  vigente: boolean;
  lineas: LineaPedidoVista[];
};

export type PedidoBusqueda = {
  serie: string;
  numero: number;
  fecha: string | null;
  status: StatusPedido | null;
  supplierId: string | null;
  supplierName: string | null;
  warehouseId: string;
  numLineas: number;
  importe: number | null;
  pendiente: boolean;
  enCopia: boolean;
};

export type RespuestaBusquedaAgora = { dia: string; filtradoPorProveedor: boolean; pedidos: PedidoBusqueda[] };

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
  pedido: PedidoRef | null;
  sinPedido: boolean;
  numCandidatos: number;
  duplicado: Duplicado | null;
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
  productId: string | null;
  productName: string | null;
  purchaseUnitId: string | null;
  purchaseUnitName: string | null;
  pedidoLineIndex: number | null;
  precargada: boolean;
};

export type AlbaranDetalle = AlbaranResumen & {
  empresaId: string | null;
  numeroProveedorNorm: string | null;
  paginas: PaginaRef[];
  candidatos: Candidato[];
  vinculoCalculadoEn: string | null;
  /** `"MIA#57"`: pedido del que salen las líneas precargadas. */
  lineasPrecargadas: string | null;
  comprobacion: Comprobacion[];
};

export type RespuestaAlbaran = {
  albaran: AlbaranDetalle;
  lineas: LineaLeida[];
  paginas: PaginaVista[];
  lote: { loteId: string; estado: EstadoLote | null };
  pedidoVinculado: PedidoVista | null;
};

export type CuerpoVinculo =
  | { modo: 'pedido'; serie: string; numero: number | string; dia?: string }
  | { modo: 'sin_pedido' }
  | { modo: 'auto' };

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

// ── Vínculo con el pedido ──

/** Estados en los que se puede cambiar el pedido vinculado. */
export const ESTADOS_VINCULO: EstadoAlbaran[] = ['para_revisar', 'con_diferencias', 'sin_pedido', 'listo_confirmar'];

/** Estados en los que el backend acepta cambiar el proveedor desde la pantalla del albarán. */
export const ESTADOS_PROVEEDOR: EstadoAlbaran[] = ['para_revisar', 'con_diferencias', 'sin_pedido'];

export function rutaAlbaran(albaranId: string): string {
  return `/compras/albaranes-proveedor/albaran/${encodeURIComponent(albaranId)}`;
}

export function rutaLote(loteId: string, albaranId?: string): string {
  const base = `/compras/albaranes-proveedor/lote/${encodeURIComponent(loteId)}`;
  return albaranId ? `${base}?albaranId=${encodeURIComponent(albaranId)}` : base;
}

export function textoPedido(serie: string | null | undefined, numero: number | string | null | undefined): string {
  if (!serie && (numero == null || numero === '')) return '—';
  return [serie, numero].filter((x) => x != null && x !== '').join('-');
}

/** `"MIA#57"` → `MIA-57`. */
export function textoClavePedido(clave: string | null | undefined): string | null {
  if (!clave) return null;
  const [serie, numero] = clave.split('#');
  return textoPedido(serie, numero);
}

export function mismoPedido(
  a: { serie: string; numero: number | string } | null | undefined,
  b: { serie: string; numero: number | string } | null | undefined,
): boolean {
  return !!a && !!b && a.serie === b.serie && String(a.numero) === String(b.numero);
}

export function porcentaje(puntuacion: number | null | undefined): number | null {
  if (puntuacion == null || !Number.isFinite(Number(puntuacion))) return null;
  return Math.round(Number(puntuacion) * 100);
}

/**
 * Columna «Pedido» de la bandeja: `MIA-57 · 86 %`, «Sin pedido (elegido)» si lo
 * marcó el usuario, «Sin pedido» si no hay candidatos, «3 candidatos» o «—».
 */
export function textoPedidoBandeja(a: Pick<AlbaranResumen, 'pedido' | 'sinPedido' | 'numCandidatos' | 'estado'>): string {
  if (a.pedido) {
    const pct = a.pedido.manual ? null : porcentaje(a.pedido.puntuacion);
    const ref = textoPedido(a.pedido.serie, a.pedido.numero);
    return pct == null ? ref : `${ref} · ${pct} %`;
  }
  if (a.sinPedido) return 'Sin pedido (elegido)';
  if (a.estado === 'sin_pedido') return 'Sin pedido';
  const n = a.numCandidatos ?? 0;
  if (n > 0) return n === 1 ? '1 candidato' : `${n} candidatos`;
  return '—';
}

/** «Ya existe en Ágora: AC-6250 (20/11/2026)» / «Ya está en IGP: nº A-123 (Para revisar)». */
export function textoDuplicado(d: Duplicado): string {
  const fecha = d.fecha ? ` (${formatFecha(d.fecha)})` : '';
  const doc = d.referencia ? `nº ${d.referencia}` : null;
  const enviado = d.serie && d.numero != null ? textoPedido(d.serie, d.numero) : null;
  if (d.en === 'agora') return `Ya existe en Ágora: ${enviado ?? doc ?? 'mismo número'}${fecha}`;
  const detalle = enviado ? `enviado como ${enviado}` : d.estado ? etiquetaEstado(d.estado) : null;
  return `Ya está en IGP: ${doc ?? 'mismo número'}${detalle ? ` (${detalle})` : ''}`;
}

const ETIQUETA_STATUS_PEDIDO: Record<StatusPedido, string> = {
  Draft: 'Borrador',
  Confirmed: 'Confirmado',
  PartialDelivery: 'Servido parcialmente',
  Delivered: 'Servido',
};

const ETIQUETA_ORIGEN_PEDIDO: Record<OrigenPedido, string> = {
  MIA: 'Pedido de MIA',
  AGORA: 'Pedido de Ágora',
};

export function etiquetaOrigenPedido(origen: string | null | undefined): string | null {
  if (!origen) return null;
  return ETIQUETA_ORIGEN_PEDIDO[origen as OrigenPedido] ?? origen;
}

export function etiquetaStatusPedido(status: string | null | undefined): string {
  if (!status) return '—';
  return ETIQUETA_STATUS_PEDIDO[status as StatusPedido] ?? status;
}

/** Error de la API con el código HTTP, para tratar 409/429/502 aparte. */
export class ErrorApiAlbaranes extends Error {
  status: number;
  constructor(mensaje: string, status: number) {
    super(mensaje);
    this.name = 'ErrorApiAlbaranes';
    this.status = status;
  }
}

function normalizarLinea(l: Partial<LineaLeida>): LineaLeida {
  return {
    indice: Number(l.indice) || 0,
    descripcionLeida: l.descripcionLeida ?? null,
    cantidadLeida: l.cantidadLeida ?? null,
    precioLeido: l.precioLeido ?? null,
    importeLeido: l.importeLeido ?? null,
    cantidad: l.cantidad ?? 0,
    precio: l.precio ?? 0,
    productId: l.productId ?? null,
    productName: l.productName ?? null,
    purchaseUnitId: l.purchaseUnitId ?? null,
    purchaseUnitName: l.purchaseUnitName ?? null,
    pedidoLineIndex: l.pedidoLineIndex ?? null,
    precargada: l.precargada === true,
  };
}

/** Rellena los campos del D que un backend anterior aún no envía. */
export function normalizarAlbaran<T extends Partial<AlbaranDetalle>>(a: T): T & AlbaranDetalle {
  return {
    ...a,
    avisos: Array.isArray(a.avisos) ? a.avisos : [],
    paginas: Array.isArray(a.paginas) ? a.paginas : [],
    pedido: a.pedido ?? null,
    sinPedido: a.sinPedido === true,
    numCandidatos: Number(a.numCandidatos) || 0,
    duplicado: a.duplicado ?? null,
    candidatos: Array.isArray(a.candidatos) ? a.candidatos : [],
    vinculoCalculadoEn: a.vinculoCalculadoEn ?? null,
    lineasPrecargadas: a.lineasPrecargadas ?? null,
    comprobacion: Array.isArray(a.comprobacion) ? a.comprobacion : [],
  } as T & AlbaranDetalle;
}

function normalizarRespuestaAlbaran(data: Partial<RespuestaAlbaran>): RespuestaAlbaran | null {
  if (!data.albaran) return null;
  const pv = data.pedidoVinculado ?? null;
  return {
    albaran: normalizarAlbaran(data.albaran),
    lineas: (Array.isArray(data.lineas) ? data.lineas : []).map(normalizarLinea),
    paginas: Array.isArray(data.paginas) ? data.paginas : [],
    lote: data.lote ?? { loteId: data.albaran.loteId ?? '', estado: null },
    pedidoVinculado: pv ? { ...pv, lineas: Array.isArray(pv.lineas) ? pv.lineas : [] } : null,
  };
}

async function respuestaAlbaran(res: Response, fallo: string): Promise<RespuestaAlbaran> {
  const data = await leerJson<RespuestaAlbaran>(res);
  const r = res.ok ? normalizarRespuestaAlbaran(data) : null;
  if (!r) throw new ErrorApiAlbaranes(data.error || fallo, res.status);
  return r;
}

function urlAlbaran(albaranId: string): string {
  return `${API_ALBARANES}/albaranes/${encodeURIComponent(albaranId)}`;
}

export async function cargarAlbaran(albaranId: string): Promise<RespuestaAlbaran> {
  const res = await apiFetch(urlAlbaran(albaranId));
  return respuestaAlbaran(res, 'No se pudo cargar el albarán');
}

/** `PUT /vinculo`. `version` es el `actualizadoEn` del albarán visto. */
export type RespuestaVinculo = RespuestaAlbaran & {
  /** Con `modo: 'auto'`, si la propuesta no se ha podido calcular ahora. */
  aviso?: string | null;
};

export async function guardarVinculo(
  albaranId: string,
  version: string,
  cuerpo: CuerpoVinculo,
): Promise<RespuestaVinculo> {
  const res = await apiFetch(`${urlAlbaran(albaranId)}/vinculo`, {
    method: 'PUT',
    body: JSON.stringify({ version, ...cuerpo }),
  });
  const data = await leerJson<RespuestaVinculo>(res);
  const r = res.ok ? normalizarRespuestaAlbaran(data) : null;
  if (!r) throw new ErrorApiAlbaranes(data.error || 'No se pudo guardar el pedido del albarán', res.status);
  return { ...r, aviso: typeof data.aviso === 'string' && data.aviso ? data.aviso : null };
}

export async function recalcularVinculo(albaranId: string): Promise<RespuestaAlbaran> {
  const res = await apiFetch(`${urlAlbaran(albaranId)}/vinculo/recalcular`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
  return respuestaAlbaran(res, 'No se pudo calcular el vínculo');
}

/** Consulta en directo a Ágora: puede tardar hasta 2 minutos. */
export async function buscarPedidosAgora(
  albaranId: string,
  dia: string,
  todos: boolean,
): Promise<RespuestaBusquedaAgora> {
  const qs = `dia=${encodeURIComponent(dia)}&todos=${todos ? 1 : 0}`;
  const res = await apiFetch(`${urlAlbaran(albaranId)}/pedidos-agora?${qs}`, { timeoutMs: 130000 });
  const data = await leerJson<RespuestaBusquedaAgora>(res);
  if (!res.ok) throw new ErrorApiAlbaranes(data.error || 'No se pudo consultar Ágora', res.status);
  return {
    dia: data.dia ?? dia,
    filtradoPorProveedor: data.filtradoPorProveedor === true,
    pedidos: Array.isArray(data.pedidos) ? data.pedidos : [],
  };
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
