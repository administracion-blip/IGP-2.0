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
  /** Fracción de Ágora (0,21 = 21 %). `null` si el pedido no lo trae. */
  vatRate: number | null;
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

/** `ambos`: producto y precio. `uno`: solo uno de los dos. */
export type MarcaCruce = 'ambos' | 'uno';

export type LineaAlbaranCruce = {
  indice: number;
  descripcion: string;
  cantidad: number | null;
  unidad: string | null;
  precio: number | null;
  importe: number | null;
  marca: MarcaCruce | null;
  lineIndex: number | null;
};

export type VistaPedidoCopia = {
  encontrado: true;
  pedido: PedidoVista & { notas: string | null };
  cruce: {
    pedido: { lineIndex: number; marca: MarcaCruce | null }[];
    albaran: LineaAlbaranCruce[];
  };
};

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
  /** Solo con número asignado en Ágora. */
  agoraSerie: string | null;
  agoraNumero: number | null;
  descarte: DescarteAlbaran | null;
  cambiosAlmacen: CambioAlmacen[];
};

export const MOTIVOS_DESCARTE = [
  { id: 'escaneo_erroneo', etiqueta: 'Escaneo erróneo' },
  { id: 'duplicado', etiqueta: 'Duplicado' },
  { id: 'no_es_albaran', etiqueta: 'No es un albarán' },
  { id: 'otro', etiqueta: 'Otro' },
] as const;

export type MotivoDescarte = (typeof MOTIVOS_DESCARTE)[number]['id'];

export type DescarteAlbaran = {
  motivo: MotivoDescarte;
  comentario: string | null;
  usuario: string | null;
  fecha: string | null;
  estadoAnterior: string | null;
};

export type CambioAlmacen = {
  desde: string;
  hacia: string;
  usuario: string | null;
  fecha: string;
};

export type PlanCambioAlmacen = {
  soltaran: { albaranId: string; numeroProveedor: string | null; pedido: string | null }[];
};

export function etiquetaMotivoDescarte(motivo: string | null | undefined): string {
  return MOTIVOS_DESCARTE.find((m) => m.id === motivo)?.etiqueta ?? 'Descartado';
}

/** Aún no se envía a Ágora y no está ya descartado. */
export function sePuedeDescartar(estado: string | null | undefined): boolean {
  return !!estado && estado !== 'enviando' && estado !== 'creado_en_agora' && estado !== 'descartado';
}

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
  codigoProveedor: string | null;
  unidadLeida: string | null;
  precioNetoLeido: number | null;
  ivaPctLeido: number | null;
  descuentoPctLeido: number | null;
  lecturaErronea: boolean;
};

export type DiferenciaLinea =
  | 'formato_inexistente'
  | 'no_pedido'
  | 'formato'
  | 'cantidad'
  | 'exceso'
  | 'precio'
  | 'ninguna';

export type DecisionFalta = 'servida' | 'pendiente';

export type ComparacionLinea = {
  deltaCantidadBase: number | null;
  deltaPrecioPct: number | null;
  texto: string | null;
};

/** Línea que devuelve el GET y el PUT de revisión. Los importes en base los calcula el servidor. */
export type LineaRevision = LineaLeida & {
  descuentoPct: number | null;
  ratioBase: number | null;
  cantidadBase: number | null;
  precioBase: number | null;
  pedidoCantidadBase: number | null;
  pedidoPrecioBase: number | null;
  pedidoUnidadNombre: string | null;
  diferencia: DiferenciaLinea | null;
  bloqueada: boolean;
  manual: boolean;
  decisionFalta: DecisionFalta | null;
  equivalenciaAplicada: boolean;
  pedirEquivalencia: boolean;
  /** Línea cargada del pedido que el usuario ya ha confirmado. */
  revisada: boolean;
  /** Por qué se propuso el producto del pedido. No es una confirmación. */
  motivoPropuesta: string | null;
  comparacion: ComparacionLinea | null;
};

export type FaltaPedido = {
  pedidoLineIndex: number;
  decisionFalta: DecisionFalta;
  sustituye: boolean;
  diferencia: string | null;
  productId: string | null;
  productName: string | null;
  cantidadBasePedida: number | null;
  cantidadBaseServida: number | null;
};

export type TipoIncidencia =
  | 'no_recibido'
  | 'cantidad_incorrecta'
  | 'producto_defectuoso'
  | 'precio_incorrecto'
  | 'otro';

export type EstadoIncidencia = 'abierta' | 'cerrada';

export type IncidenciaAlbaran = {
  n: number;
  tipoIncidencia: TipoIncidencia;
  lineaIndice: number | null;
  productId: string | null;
  comentario: string;
  estado: EstadoIncidencia;
  supplierId: string | null;
  warehouseId: string | null;
  albaranFecha: string | null;
  creadoPor: string | null;
  creadoEn: string | null;
  cerradoPor: string | null;
  cerradoEn: string | null;
};

export type AvisoPrecio = {
  productId: string | null;
  productName: string | null;
  precioReferenciaBase: number | null;
  precioNuevoBase: number | null;
  variacionPct: number | null;
  referencia: string | null;
  motivo: 'formato' | 'tarifa' | null;
  nivel: 'aviso' | 'info' | null;
  texto: string | null;
};

export type AvisoTotal = {
  suma: number | null;
  impreso: number | null;
  diferencia: number | null;
  texto: string | null;
};

export type AvisoFecha = {
  dias: number | null;
  texto: string | null;
};

export type ComparacionAlbaran = {
  avisosPrecio: AvisoPrecio[];
  avisoTotal: AvisoTotal | null;
  avisoFecha: AvisoFecha | null;
  puedeListo: boolean;
  motivosNoListo: string[];
};

export type EquivalenciaGuardada = {
  descripcion: string;
  productId: string;
  productName: string | null;
  purchaseUnitId: string;
  purchaseUnitName: string | null;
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
  revisadoPor: string | null;
  confirmadoPor: string | null;
  confirmadoEn: string | null;
  /** Número gastado en un intento que Ágora rechazó; no se reutiliza. */
  agoraNumeroReservado: number | null;
  numIncidencias: number;
  faltas: FaltaPedido[];
};

/**
 * Calculado sin consultar Ágora. `motivo` es el texto del 409 que daría confirmar.
 * `reintento`: se quedó en `enviando` sin respuesta y se puede comprobar de nuevo.
 */
export type Confirmable = { ok: boolean; motivo: string | null; reintento: boolean };

export type RespuestaAlbaran = {
  albaran: AlbaranDetalle;
  lineas: LineaRevision[];
  paginas: PaginaVista[];
  lote: { loteId: string; estado: EstadoLote | null };
  pedidoVinculado: PedidoVista | null;
  incidencias: IncidenciaAlbaran[];
  faltas: FaltaPedido[];
  comparacion: ComparacionAlbaran;
  confirmable: Confirmable;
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

/** Estados en los que se puede guardar la revisión. El resto responde 409. */
export const ESTADOS_REVISION: EstadoAlbaran[] = ['para_revisar', 'con_diferencias', 'sin_pedido', 'listo_confirmar'];

export const MAX_LINEAS_ALBARAN = 999;

export const TIPOS_INCIDENCIA: TipoIncidencia[] = [
  'no_recibido',
  'cantidad_incorrecta',
  'producto_defectuoso',
  'precio_incorrecto',
  'otro',
];

const ETIQUETA_DIFERENCIA: Record<DiferenciaLinea, string> = {
  formato_inexistente: 'Sin formato',
  no_pedido: 'No pedido',
  formato: 'Otro formato',
  cantidad: 'Cantidad',
  exceso: 'Llega de más',
  precio: 'Precio',
  ninguna: 'Cuadra',
};

const ETIQUETA_TIPO_INCIDENCIA: Record<TipoIncidencia, string> = {
  no_recibido: 'No recibido',
  cantidad_incorrecta: 'Cantidad incorrecta',
  producto_defectuoso: 'Producto defectuoso',
  precio_incorrecto: 'Precio incorrecto',
  otro: 'Otro',
};

export function etiquetaDiferencia(d: string | null | undefined): string | null {
  if (!d || d === 'ninguna') return null;
  return ETIQUETA_DIFERENCIA[d as DiferenciaLinea] ?? d;
}

export function etiquetaTipoIncidencia(t: string | null | undefined): string {
  if (!t) return 'Otro';
  return ETIQUETA_TIPO_INCIDENCIA[t as TipoIncidencia] ?? t;
}

export function comparacionVacia(): ComparacionAlbaran {
  return { avisosPrecio: [], avisoTotal: null, avisoFecha: null, puedeListo: false, motivosNoListo: [] };
}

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
  code: string | null;
  /** Pedido en borrador: las líneas enlazadas coinciden con lo pendiente. */
  cuadran: boolean | null;
  /** Pedido en borrador: diferencias por línea cuando no cuadran. */
  diferencias: string[];
  constructor(
    mensaje: string,
    status: number,
    extra?: { code?: string | null; cuadran?: boolean | null; diferencias?: string[] },
  ) {
    super(mensaje);
    this.name = 'ErrorApiAlbaranes';
    this.status = status;
    this.code = extra?.code ?? null;
    this.cuadran = extra?.cuadran ?? null;
    this.diferencias = extra?.diferencias ?? [];
  }
}

const DIFERENCIAS_LINEA = new Set<DiferenciaLinea>([
  'formato_inexistente',
  'no_pedido',
  'formato',
  'cantidad',
  'exceso',
  'precio',
  'ninguna',
]);

function numeroONull(v: unknown): number | null {
  if (v == null || v === '') return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

function textoONull(v: unknown): string | null {
  if (v == null) return null;
  const s = String(v).trim();
  return s ? s : null;
}

function normalizarComparacionLinea(v: unknown): ComparacionLinea | null {
  if (!v || typeof v !== 'object') return null;
  const c = v as Partial<ComparacionLinea>;
  return {
    deltaCantidadBase: numeroONull(c.deltaCantidadBase),
    deltaPrecioPct: numeroONull(c.deltaPrecioPct),
    texto: textoONull(c.texto),
  };
}

function normalizarLinea(l: Partial<LineaRevision>): LineaRevision {
  const diferencia = typeof l.diferencia === 'string' && DIFERENCIAS_LINEA.has(l.diferencia as DiferenciaLinea)
    ? (l.diferencia as DiferenciaLinea)
    : null;
  const decisionFalta = l.decisionFalta === 'servida' || l.decisionFalta === 'pendiente' ? l.decisionFalta : null;
  return {
    indice: Number(l.indice) || 0,
    descripcionLeida: l.descripcionLeida ?? null,
    cantidadLeida: numeroONull(l.cantidadLeida),
    precioLeido: numeroONull(l.precioLeido),
    importeLeido: numeroONull(l.importeLeido),
    cantidad: numeroONull(l.cantidad) ?? 0,
    precio: numeroONull(l.precio) ?? 0,
    productId: l.productId ?? null,
    productName: l.productName ?? null,
    purchaseUnitId: l.purchaseUnitId ?? null,
    purchaseUnitName: l.purchaseUnitName ?? null,
    pedidoLineIndex: numeroONull(l.pedidoLineIndex),
    precargada: l.precargada === true,
    codigoProveedor: textoONull(l.codigoProveedor),
    unidadLeida: textoONull(l.unidadLeida),
    precioNetoLeido: numeroONull(l.precioNetoLeido),
    ivaPctLeido: numeroONull(l.ivaPctLeido),
    descuentoPctLeido: numeroONull(l.descuentoPctLeido),
    lecturaErronea: l.lecturaErronea === true,
    descuentoPct: numeroONull(l.descuentoPct),
    ratioBase: numeroONull(l.ratioBase),
    cantidadBase: numeroONull(l.cantidadBase),
    precioBase: numeroONull(l.precioBase),
    pedidoCantidadBase: numeroONull(l.pedidoCantidadBase),
    pedidoPrecioBase: numeroONull(l.pedidoPrecioBase),
    pedidoUnidadNombre: textoONull(l.pedidoUnidadNombre),
    diferencia,
    bloqueada: l.bloqueada === true,
    manual: l.manual === true,
    decisionFalta,
    equivalenciaAplicada: l.equivalenciaAplicada === true,
    pedirEquivalencia: l.pedirEquivalencia === true,
    motivoPropuesta: textoONull(l.motivoPropuesta),
    revisada: l.revisada === true,
    comparacion: normalizarComparacionLinea(l.comparacion),
  };
}

function normalizarFalta(f: Partial<FaltaPedido>): FaltaPedido | null {
  const pedidoLineIndex = numeroONull(f.pedidoLineIndex);
  if (pedidoLineIndex == null) return null;
  return {
    pedidoLineIndex,
    decisionFalta: f.decisionFalta === 'servida' ? 'servida' : 'pendiente',
    sustituye: f.sustituye === true,
    diferencia: textoONull(f.diferencia),
    productId: textoONull(f.productId),
    productName: textoONull(f.productName),
    cantidadBasePedida: numeroONull(f.cantidadBasePedida),
    cantidadBaseServida: numeroONull(f.cantidadBaseServida),
  };
}

function normalizarIncidencia(i: Partial<IncidenciaAlbaran>): IncidenciaAlbaran | null {
  const n = numeroONull(i.n);
  if (n == null) return null;
  const tipo = TIPOS_INCIDENCIA.includes(i.tipoIncidencia as TipoIncidencia)
    ? (i.tipoIncidencia as TipoIncidencia)
    : 'otro';
  const estadoTxt = String(i.estado ?? '').toLowerCase();
  return {
    n,
    tipoIncidencia: tipo,
    lineaIndice: numeroONull(i.lineaIndice),
    productId: textoONull(i.productId),
    comentario: typeof i.comentario === 'string' ? i.comentario : '',
    estado: estadoTxt === 'cerrada' || estadoTxt === 'cerrado' ? 'cerrada' : 'abierta',
    supplierId: textoONull(i.supplierId),
    warehouseId: textoONull(i.warehouseId),
    albaranFecha: textoONull(i.albaranFecha),
    creadoPor: textoONull(i.creadoPor),
    creadoEn: textoONull(i.creadoEn),
    cerradoPor: textoONull(i.cerradoPor),
    cerradoEn: textoONull(i.cerradoEn),
  };
}

function normalizarAvisoPrecio(a: Partial<AvisoPrecio>): AvisoPrecio {
  const variacionPct = numeroONull(a.variacionPct);
  const nivel = a.nivel === 'info' || a.nivel === 'aviso' ? a.nivel : variacionPct != null && variacionPct < 0 ? 'info' : 'aviso';
  const motivo = a.motivo === 'formato' || a.motivo === 'tarifa' ? a.motivo : null;
  return {
    productId: textoONull(a.productId),
    productName: textoONull(a.productName),
    precioReferenciaBase: numeroONull(a.precioReferenciaBase),
    precioNuevoBase: numeroONull(a.precioNuevoBase),
    variacionPct,
    referencia: textoONull(a.referencia),
    motivo,
    nivel,
    texto: textoONull(a.texto),
  };
}

function normalizarAvisoTotal(v: unknown): AvisoTotal | null {
  if (!v || typeof v !== 'object') return null;
  const a = v as Partial<AvisoTotal>;
  return {
    suma: numeroONull(a.suma),
    impreso: numeroONull(a.impreso),
    diferencia: numeroONull(a.diferencia),
    texto: textoONull(a.texto),
  };
}

function normalizarDescarte(v: unknown): DescarteAlbaran | null {
  if (!v || typeof v !== 'object') return null;
  const d = v as Partial<DescarteAlbaran>;
  if (!MOTIVOS_DESCARTE.some((m) => m.id === d.motivo)) return null;
  return {
    motivo: d.motivo as MotivoDescarte,
    comentario: textoONull(d.comentario),
    usuario: textoONull(d.usuario),
    fecha: textoONull(d.fecha),
    estadoAnterior: textoONull(d.estadoAnterior),
  };
}

function normalizarCambiosAlmacen(v: unknown): CambioAlmacen[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((item) => {
    if (!item || typeof item !== 'object') return [];
    const c = item as Partial<CambioAlmacen>;
    const desde = textoONull(c.desde);
    const hacia = textoONull(c.hacia);
    const fecha = textoONull(c.fecha);
    if (!desde || !hacia || !fecha) return [];
    return [{ desde, hacia, usuario: textoONull(c.usuario), fecha }];
  });
}

function normalizarAvisoFecha(v: unknown): AvisoFecha | null {
  if (!v || typeof v !== 'object') return null;
  const a = v as Partial<AvisoFecha>;
  const texto = textoONull(a.texto);
  if (!texto && numeroONull(a.dias) == null) return null;
  return { dias: numeroONull(a.dias), texto };
}

function normalizarComparacion(v: unknown): ComparacionAlbaran {
  if (!v || typeof v !== 'object') return comparacionVacia();
  const c = v as Partial<ComparacionAlbaran>;
  return {
    avisosPrecio: (Array.isArray(c.avisosPrecio) ? c.avisosPrecio : []).map((a) => normalizarAvisoPrecio(a ?? {})),
    avisoTotal: normalizarAvisoTotal(c.avisoTotal),
    avisoFecha: normalizarAvisoFecha(c.avisoFecha),
    puedeListo: c.puedeListo === true,
    motivosNoListo: (Array.isArray(c.motivosNoListo) ? c.motivosNoListo : []).map((m) => String(m)).filter(Boolean),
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
    revisadoPor: a.revisadoPor ?? null,
    agoraSerie: textoONull(a.agoraSerie),
    agoraNumero: numeroONull(a.agoraNumero),
    descarte: normalizarDescarte(a.descarte),
    cambiosAlmacen: normalizarCambiosAlmacen(a.cambiosAlmacen),
    confirmadoPor: textoONull(a.confirmadoPor),
    confirmadoEn: textoONull(a.confirmadoEn),
    agoraNumeroReservado: numeroONull(a.agoraNumeroReservado),
    numIncidencias: Number(a.numIncidencias) || 0,
    faltas: (Array.isArray(a.faltas) ? a.faltas : []).map(normalizarFalta).filter((f): f is FaltaPedido => f != null),
  } as T & AlbaranDetalle;
}

function normalizarLineaPedido(l: LineaPedidoVista): LineaPedidoVista {
  const v = l?.vatRate;
  return { ...l, vatRate: typeof v === 'number' && Number.isFinite(v) ? v : null };
}

function normalizarRespuestaAlbaran(data: Partial<RespuestaAlbaran>): RespuestaAlbaran | null {
  if (!data.albaran) return null;
  const pv = data.pedidoVinculado ?? null;
  return {
    albaran: normalizarAlbaran(data.albaran),
    lineas: (Array.isArray(data.lineas) ? data.lineas : []).map(normalizarLinea),
    paginas: Array.isArray(data.paginas) ? data.paginas : [],
    lote: data.lote ?? { loteId: data.albaran.loteId ?? '', estado: null },
    pedidoVinculado: pv ? { ...pv, lineas: (Array.isArray(pv.lineas) ? pv.lineas : []).map(normalizarLineaPedido) } : null,
    incidencias: (Array.isArray(data.incidencias) ? data.incidencias : [])
      .map(normalizarIncidencia)
      .filter((i): i is IncidenciaAlbaran => i != null),
    faltas: (Array.isArray(data.faltas) ? data.faltas : []).map(normalizarFalta).filter((f): f is FaltaPedido => f != null),
    comparacion: normalizarComparacion(data.comparacion),
    confirmable: normalizarConfirmable(data.confirmable),
  };
}

function normalizarConfirmable(v: unknown): Confirmable {
  if (!v || typeof v !== 'object') return { ok: false, motivo: null, reintento: false };
  const c = v as Partial<Confirmable>;
  return { ok: c.ok === true, motivo: textoONull(c.motivo), reintento: c.reintento === true };
}

async function respuestaAlbaran(res: Response, fallo: string): Promise<RespuestaAlbaran> {
  const data = await leerJson<RespuestaAlbaran & { code?: string; cuadran?: boolean; diferencias?: string[] }>(res);
  const r = res.ok ? normalizarRespuestaAlbaran(data) : null;
  if (!r) {
    throw new ErrorApiAlbaranes(data.error || fallo, res.status, {
      code: typeof data.code === 'string' ? data.code : null,
      cuadran: typeof data.cuadran === 'boolean' ? data.cuadran : null,
      diferencias: Array.isArray(data.diferencias) ? data.diferencias.filter((d) => typeof d === 'string') : [],
    });
  }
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

function marcaCruce(v: unknown): MarcaCruce | null {
  return v === 'ambos' || v === 'uno' ? v : null;
}

/** Pedido tal como está en la copia de IGP, cruzado con las líneas leídas. No llama a Ágora. */
export async function leerPedidoCopia(
  albaranId: string,
  serie: string,
  numero: number,
): Promise<VistaPedidoCopia | { encontrado: false }> {
  const qs = `serie=${encodeURIComponent(serie)}&numero=${encodeURIComponent(String(numero))}`;
  const res = await apiFetch(`${urlAlbaran(albaranId)}/pedido-copia?${qs}`);
  const data = await leerJson<VistaPedidoCopia & { encontrado?: boolean }>(res);
  if (!res.ok) throw new ErrorApiAlbaranes(data.error || 'No se pudo leer el pedido', res.status);
  if (data.encontrado !== true || !data.pedido) return { encontrado: false };
  const pedido = data.pedido;
  const cruce = data.cruce;
  return {
    encontrado: true,
    pedido: {
      ...pedido,
      lineas: (Array.isArray(pedido.lineas) ? pedido.lineas : []).map(normalizarLineaPedido),
      notas: typeof pedido.notas === 'string' && pedido.notas.trim() ? pedido.notas.trim() : null,
    },
    cruce: {
      pedido: (Array.isArray(cruce?.pedido) ? cruce.pedido : []).map((m) => ({
        lineIndex: Number(m?.lineIndex),
        marca: marcaCruce(m?.marca),
      })),
      albaran: (Array.isArray(cruce?.albaran) ? cruce.albaran : []).map((l) => ({
        indice: Number(l?.indice) || 0,
        descripcion: typeof l?.descripcion === 'string' && l.descripcion ? l.descripcion : 'Sin descripción',
        cantidad: typeof l?.cantidad === 'number' ? l.cantidad : null,
        unidad: typeof l?.unidad === 'string' && l.unidad ? l.unidad : null,
        precio: typeof l?.precio === 'number' ? l.precio : null,
        importe: typeof l?.importe === 'number' ? l.importe : null,
        marca: marcaCruce(l?.marca),
        lineIndex: typeof l?.lineIndex === 'number' ? l.lineIndex : null,
      })),
    },
  };
}

export type LineaRevisionEnvio = {
  descripcionLeida: string | null;
  cantidadLeida: number | null;
  precioLeido: number | null;
  importeLeido: number | null;
  productId: string | null;
  purchaseUnitId: string | null;
  cantidad: number;
  precio: number;
  descuentoPct: number;
  pedidoLineIndex: number | null;
  decisionFalta: DecisionFalta | null;
  precargada: boolean;
  revisada: boolean;
  codigoProveedor: string | null;
  unidadLeida: string | null;
  precioNetoLeido: number | null;
  ivaPctLeido: number | null;
  descuentoPctLeido: number | null;
  lecturaErronea: boolean;
};

export type FaltaEnvio = {
  pedidoLineIndex: number;
  decisionFalta: DecisionFalta;
  sustituye: boolean;
};

export type CuerpoRevision = {
  version: string;
  fechaAlbaran: string;
  numeroProveedor: string;
  lineas: LineaRevisionEnvio[];
  faltas: FaltaEnvio[];
};

/**
 * Albaranes cuyo último `PUT /revision` respondió 500 (guardado largo a medias,
 * con `revisionMarca`). Solo entonces el siguiente intento lleva `reintentar`.
 * Cualquier otra respuesta (200, 409, 400…) lo olvida.
 */
const revisionAMedias = new Set<string>();

/** `PUT /revision`. `version` es el `actualizadoEn` del albarán visto. */
export async function guardarRevision(albaranId: string, cuerpo: CuerpoRevision): Promise<RespuestaAlbaran> {
  const reintentar = revisionAMedias.has(albaranId);
  const res = await apiFetch(`${urlAlbaran(albaranId)}/revision`, {
    method: 'PUT',
    body: JSON.stringify(reintentar ? { ...cuerpo, reintentar: true } : cuerpo),
  });
  if (res.status === 500) revisionAMedias.add(albaranId);
  else revisionAMedias.delete(albaranId);
  return respuestaAlbaran(res, 'No se pudo guardar la revisión');
}

/** `POST /releer`. Descarta las líneas leídas y vuelve a pasar el albarán por la lectura. */
export async function volverALeerAlbaran(albaranId: string, version: string): Promise<void> {
  const res = await apiFetch(`${urlAlbaran(albaranId)}/releer`, {
    method: 'POST',
    body: JSON.stringify({ version }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error((data as { error?: string }).error || 'No se pudo volver a leer');
  }
}

export type CuerpoIncidencia = {
  version: string;
  tipoIncidencia: TipoIncidencia;
  comentario: string;
  lineaIndice?: number | null;
  productId?: string | null;
};

export async function crearIncidencia(albaranId: string, cuerpo: CuerpoIncidencia): Promise<RespuestaAlbaran> {
  const res = await apiFetch(`${urlAlbaran(albaranId)}/incidencias`, {
    method: 'POST',
    body: JSON.stringify(cuerpo),
  });
  return respuestaAlbaran(res, 'No se pudo anotar la incidencia');
}

export async function actualizarIncidencia(
  albaranId: string,
  n: number,
  cuerpo: { version: string; tipoIncidencia?: TipoIncidencia; comentario?: string; estado?: EstadoIncidencia },
): Promise<RespuestaAlbaran> {
  const res = await apiFetch(`${urlAlbaran(albaranId)}/incidencias/${encodeURIComponent(String(n))}`, {
    method: 'PATCH',
    body: JSON.stringify(cuerpo),
  });
  return respuestaAlbaran(res, 'No se pudo actualizar la incidencia');
}

export async function borrarIncidencia(albaranId: string, n: number, version: string): Promise<RespuestaAlbaran> {
  const res = await apiFetch(`${urlAlbaran(albaranId)}/incidencias/${encodeURIComponent(String(n))}`, {
    method: 'DELETE',
    body: JSON.stringify({ version }),
  });
  return respuestaAlbaran(res, 'No se pudo borrar la incidencia');
}

/** No usa la versión del albarán. */
export async function guardarEquivalencia(
  albaranId: string,
  cuerpo: { descripcion: string; productId: string; purchaseUnitId: string; codigo?: string | null },
): Promise<EquivalenciaGuardada> {
  const res = await apiFetch(`${urlAlbaran(albaranId)}/equivalencia`, {
    method: 'PUT',
    body: JSON.stringify(cuerpo),
  });
  const data = await leerJson<{ equivalencia?: Partial<EquivalenciaGuardada> }>(res);
  const eq = data.equivalencia;
  if (!res.ok || !eq?.productId || !eq.purchaseUnitId) {
    throw new ErrorApiAlbaranes(data.error || 'No se pudo recordar la equivalencia', res.status);
  }
  return {
    descripcion: eq.descripcion ?? cuerpo.descripcion,
    productId: String(eq.productId),
    productName: eq.productName ?? null,
    purchaseUnitId: String(eq.purchaseUnitId),
    purchaseUnitName: eq.purchaseUnitName ?? null,
  };
}

// ── Confirmación en Ágora ──

/** El servidor espera hasta 60 s a Ágora, más las comprobaciones previas. */
const TIMEOUT_CONFIRMAR_MS = 150000;
export const MAX_CONFIRMAR_LOTE = 20;

export async function descartarAlbaran(
  albaranId: string,
  motivo: MotivoDescarte,
  comentario = '',
): Promise<RespuestaAlbaran> {
  const res = await apiFetch(`${urlAlbaran(albaranId)}/descartar`, {
    method: 'POST',
    body: JSON.stringify({ motivo, comentario }),
  });
  return respuestaAlbaran(res, 'No se pudo descartar el albarán');
}

export async function recuperarAlbaran(albaranId: string): Promise<RespuestaAlbaran & { aviso: string | null }> {
  const res = await apiFetch(`${urlAlbaran(albaranId)}/recuperar`, { method: 'POST', body: JSON.stringify({}) });
  const data = await leerJson<RespuestaAlbaran & { aviso?: string }>(res);
  const r = res.ok ? normalizarRespuestaAlbaran(data) : null;
  if (!r) throw new ErrorApiAlbaranes(data.error || 'No se pudo recuperar el albarán', res.status);
  return { ...r, aviso: typeof data.aviso === 'string' && data.aviso ? data.aviso : null };
}

export async function descartarAlbaranes(
  ids: string[],
  motivo: MotivoDescarte,
  comentario = '',
): Promise<string[]> {
  const res = await apiFetch(`${API_ALBARANES}/descartar`, {
    method: 'POST',
    body: JSON.stringify({ ids, motivo, comentario }),
  });
  const data = await leerJson<{ descartados?: string[] }>(res);
  if (!res.ok) throw new ErrorApiAlbaranes(data.error || 'No se pudieron descartar los albaranes', res.status);
  return Array.isArray(data.descartados) ? data.descartados.map(String) : [];
}

export async function listarAlmacenesAlbaranes(): Promise<AlmacenAlbaranes[]> {
  const res = await apiFetch(`${API_ALBARANES}/almacenes`);
  const data = await leerJson<{ almacenes?: AlmacenAlbaranes[] }>(res);
  if (!res.ok) throw new ErrorApiAlbaranes(data.error || 'No se pudieron cargar los almacenes', res.status);
  return Array.isArray(data.almacenes) ? data.almacenes : [];
}

export async function comprobarCambioAlmacen(ids: string[], warehouseId: string): Promise<PlanCambioAlmacen> {
  const uno = ids.length === 1;
  const res = await apiFetch(uno ? `${urlAlbaran(ids[0])}/almacen` : `${API_ALBARANES}/almacen`, {
    method: 'POST',
    body: JSON.stringify(uno ? { warehouseId, comprobar: true } : { ids, warehouseId, comprobar: true }),
  });
  const data = await leerJson<{ error?: string; soltaran?: PlanCambioAlmacen['soltaran'] }>(res);
  if (!res.ok) throw new ErrorApiAlbaranes(data.error || 'No se puede cambiar el almacén', res.status);
  return { soltaran: Array.isArray(data.soltaran) ? data.soltaran : [] };
}

export async function cambiarAlmacenAlbaran(albaranId: string, warehouseId: string): Promise<RespuestaAlbaran> {
  const res = await apiFetch(`${urlAlbaran(albaranId)}/almacen`, {
    method: 'POST',
    body: JSON.stringify({ warehouseId }),
  });
  return respuestaAlbaran(res, 'No se pudo cambiar el almacén');
}

export async function cambiarAlmacenSeleccion(
  ids: string[],
  warehouseId: string,
): Promise<{ movidos: string[]; soltados: string[] }> {
  const res = await apiFetch(`${API_ALBARANES}/almacen`, {
    method: 'POST',
    body: JSON.stringify({ ids, warehouseId }),
  });
  const data = await leerJson<{ movidos?: string[]; soltados?: string[] }>(res);
  if (!res.ok) throw new ErrorApiAlbaranes(data.error || 'No se pudo cambiar el almacén', res.status);
  return {
    movidos: Array.isArray(data.movidos) ? data.movidos.map(String) : [],
    soltados: Array.isArray(data.soltados) ? data.soltados.map(String) : [],
  };
}

export async function descartarLote(loteId: string, motivo: MotivoDescarte, comentario = ''): Promise<string[]> {
  const res = await apiFetch(`${API_ALBARANES}/lotes/${encodeURIComponent(loteId)}/descartar`, {
    method: 'POST',
    body: JSON.stringify({ motivo, comentario }),
  });
  const data = await leerJson<{ descartados?: string[] }>(res);
  if (!res.ok) throw new ErrorApiAlbaranes(data.error || 'No se pudo descartar el lote', res.status);
  return Array.isArray(data.descartados) ? data.descartados.map(String) : [];
}

/** `POST /confirmar`. 502: Ágora lo rechazó; 504: sin respuesta, se queda en `enviando`. */
export async function confirmarAlbaran(
  albaranId: string,
  version: string,
  opciones?: { confirmarPedidoBorrador?: boolean; aceptarDiferencias?: boolean },
): Promise<RespuestaAlbaran> {
  const res = await apiFetch(`${urlAlbaran(albaranId)}/confirmar`, {
    method: 'POST',
    body: JSON.stringify({
      version,
      ...(opciones?.confirmarPedidoBorrador ? { confirmarPedidoBorrador: true } : {}),
      ...(opciones?.aceptarDiferencias ? { aceptarDiferencias: true } : {}),
    }),
    timeoutMs: TIMEOUT_CONFIRMAR_MS,
  });
  return respuestaAlbaran(res, 'No se pudo confirmar el albarán en Ágora');
}

/**
 * `POST /liberar-envio`. Comprueba si Ágora llegó a crear el albarán.
 * 504 (`agora_sin_respuesta`): no se canceló, sigue en `enviando`. 409: no se canceló.
 */
export async function liberarEnvioAlbaran(albaranId: string, version: string): Promise<RespuestaAlbaran> {
  const res = await apiFetch(`${urlAlbaran(albaranId)}/liberar-envio`, {
    method: 'POST',
    body: JSON.stringify({ version }),
    timeoutMs: TIMEOUT_CONFIRMAR_MS,
  });
  return respuestaAlbaran(res, 'No se pudo cancelar el envío');
}

export type ResultadoConfirmar =
  | { albaranId: string; ok: true; agoraSerie: string | null; agoraNumero: number | null }
  | { albaranId: string; ok: false; error: string };

/** Lote de hasta `MAX_CONFIRMAR_LOTE`. Cada uno se confirma solo: un fallo no deshace los demás. */
export async function confirmarAlbaranes(ids: string[]): Promise<ResultadoConfirmar[]> {
  const res = await apiFetch(`${API_ALBARANES}/confirmar`, {
    method: 'POST',
    body: JSON.stringify({ ids }),
    timeoutMs: TIMEOUT_CONFIRMAR_MS * Math.max(1, ids.length),
  });
  type ResultadoCrudo = Partial<{ albaranId: string; ok: boolean; agoraSerie: string; agoraNumero: number; error: string }>;
  const data = await leerJson<{ resultados: ResultadoCrudo[] }>(res);
  if (!res.ok) throw new ErrorApiAlbaranes(data.error || 'No se pudieron confirmar los albaranes', res.status);
  return (Array.isArray(data.resultados) ? data.resultados : []).map((r): ResultadoConfirmar => {
    const albaranId = String(r.albaranId ?? '');
    if (r.ok === true) {
      return { albaranId, ok: true, agoraSerie: textoONull(r.agoraSerie), agoraNumero: numeroONull(r.agoraNumero) };
    }
    return { albaranId, ok: false, error: textoONull(r.error) ?? 'No se pudo confirmar' };
  });
}

/** `AC-6250`, o `null` si aún no tiene número en Ágora. */
export function textoAgora(a: { agoraSerie?: string | null; agoraNumero?: number | string | null }): string | null {
  if (a.agoraNumero == null || a.agoraNumero === '') return null;
  return textoPedido(a.agoraSerie, a.agoraNumero);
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

// ── Borrador de revisión (se edita en cliente; el servidor recalcula al guardar) ──

export type BorradorLinea = {
  clave: string;
  indice: number | null;
  descripcionLeida: string | null;
  cantidadLeida: number | null;
  precioLeido: number | null;
  importeLeido: number | null;
  productId: string | null;
  productName: string | null;
  purchaseUnitId: string | null;
  purchaseUnitName: string | null;
  cantidad: string;
  precio: string;
  descuentoPct: string;
  pedidoLineIndex: number | null;
    decisionFalta: DecisionFalta | null;
    precargada: boolean;
    revisada: boolean;
    codigoProveedor: string | null;
    unidadLeida: string | null;
    precioNetoLeido: number | null;
    ivaPctLeido: number | null;
    descuentoPctLeido: number | null;
    lecturaErronea: boolean;
    diferencia: DiferenciaLinea | null;
  bloqueada: boolean;
  equivalenciaAplicada: boolean;
  pedirEquivalencia: boolean;
  /** Por qué se propuso el producto del pedido. No es una confirmación. */
  motivoPropuesta: string | null;
  comparacion: ComparacionLinea | null;
  cantidadBase: number | null;
  precioBase: number | null;
};

export type DecisionFaltaBorrador = { decisionFalta: DecisionFalta; sustituye: boolean };

export type BorradorRevision = {
  fechaAlbaran: string;
  numeroProveedor: string;
  lineas: BorradorLinea[];
  decisionesFalta: Record<number, DecisionFaltaBorrador>;
};

export type FaltaVisible = FaltaPedido & {
  purchaseUnitName: string | null;
  pendienteQuantity: number | null;
};

export function fechaIsoValida(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

/** Acepta `1,5`, `1.5` y miles `1.234,56`. Vacío → null. */
export function parseImporte(s: string): number | null {
  const t = s.trim().replace(/\s/g, '');
  if (!t) return null;
  let norm = t;
  if (t.includes(',') && t.includes('.')) {
    norm = t.lastIndexOf(',') > t.lastIndexOf('.') ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
  } else if (t.includes(',')) {
    norm = t.replace(',', '.');
  }
  if (!/^-?\d+(\.\d+)?$/.test(norm)) return null;
  const n = Number(norm);
  return Number.isFinite(n) ? n : null;
}

export function textoNumero(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(Number(n))) return '';
  return String(n).replace('.', ',');
}

let claveNueva = 0;

export function lineaNueva(): BorradorLinea {
  claveNueva += 1;
  return {
    clave: `nueva-${Date.now()}-${claveNueva}`,
    indice: null,
    descripcionLeida: null,
    cantidadLeida: null,
    precioLeido: null,
    importeLeido: null,
    productId: null,
    productName: null,
    purchaseUnitId: null,
    purchaseUnitName: null,
    cantidad: '',
    precio: '',
    descuentoPct: '',
    pedidoLineIndex: null,
    decisionFalta: null,
    precargada: false,
    revisada: false,
    codigoProveedor: null,
    unidadLeida: null,
    precioNetoLeido: null,
    ivaPctLeido: null,
    descuentoPctLeido: null,
    lecturaErronea: false,
    diferencia: null,
    bloqueada: false,
    equivalenciaAplicada: false,
    pedirEquivalencia: false,
    motivoPropuesta: null,
    comparacion: null,
    cantidadBase: null,
    precioBase: null,
  };
}

function lineaABorrador(l: LineaRevision, i: number): BorradorLinea {
  return {
    clave: `srv-${i}-${l.indice}`,
    indice: l.indice,
    descripcionLeida: l.descripcionLeida,
    cantidadLeida: l.cantidadLeida,
    precioLeido: l.precioLeido,
    importeLeido: l.importeLeido,
    productId: l.productId,
    productName: l.productName,
    purchaseUnitId: l.purchaseUnitId,
    purchaseUnitName: l.purchaseUnitName,
    cantidad: textoNumero(l.cantidad),
    precio: textoNumero(l.precio),
    descuentoPct: l.descuentoPct == null ? '' : textoNumero(l.descuentoPct),
    pedidoLineIndex: l.pedidoLineIndex,
    decisionFalta: l.decisionFalta,
    precargada: l.precargada,
    revisada: l.revisada === true,
    codigoProveedor: l.codigoProveedor,
    unidadLeida: l.unidadLeida,
    precioNetoLeido: l.precioNetoLeido,
    ivaPctLeido: l.ivaPctLeido,
    descuentoPctLeido: l.descuentoPctLeido,
    lecturaErronea: l.lecturaErronea === true,
    diferencia: l.diferencia,
    bloqueada: l.bloqueada,
    equivalenciaAplicada: l.equivalenciaAplicada,
    pedirEquivalencia: l.pedirEquivalencia,
    motivoPropuesta: l.motivoPropuesta,
    comparacion: l.comparacion,
    cantidadBase: l.cantidadBase,
    precioBase: l.precioBase,
  };
}

export function borradorDesde(r: RespuestaAlbaran): BorradorRevision {
  const decisionesFalta: Record<number, DecisionFaltaBorrador> = {};
  for (const f of r.faltas) {
    decisionesFalta[f.pedidoLineIndex] = {
      decisionFalta: f.decisionFalta === 'servida' ? 'servida' : 'pendiente',
      sustituye: f.sustituye === true,
    };
  }
  return {
    fechaAlbaran: r.albaran.fechaAlbaran ?? '',
    numeroProveedor: r.albaran.numeroProveedor ?? '',
    lineas: r.lineas.map(lineaABorrador),
    decisionesFalta,
  };
}

function pendientePedido(pl: LineaPedidoVista): number {
  const p = Number(pl.pendienteQuantity);
  if (Number.isFinite(p)) return p;
  return Math.max(0, (Number(pl.orderedQuantity) || 0) - (Number(pl.deliveredQuantity) || 0));
}

/**
 * Conserva el índice si el producto sigue siendo el de esa línea del pedido.
 * Si no hay índice, el mismo orden que el servidor: misma unidad con pendiente,
 * mismo producto con pendiente, y solo después las ya servidas.
 */
export function enlazarPedido(lineas: BorradorLinea[], pedido: PedidoVista | null): BorradorLinea[] {
  if (!pedido) return lineas.map((l) => ({ ...l, pedidoLineIndex: null }));
  const porIndice = new Map(pedido.lineas.map((pl) => [pl.lineIndex, pl]));
  const usadas = new Set<number>();
  const out = lineas.map((l) => ({ ...l, pedidoLineIndex: null as number | null }));

  out.forEach((l, i) => {
    const original = lineas[i].pedidoLineIndex;
    if (original == null || !l.productId) return;
    const pl = porIndice.get(original);
    if (!pl || pl.productId !== l.productId) return;
    l.pedidoLineIndex = original;
    usadas.add(original);
  });

  const pases: Array<(l: BorradorLinea, pl: LineaPedidoVista) => boolean> = [
    (l, pl) => pl.productId === l.productId && pl.purchaseUnitId === l.purchaseUnitId && pendientePedido(pl) > 0,
    (l, pl) => pl.productId === l.productId && pendientePedido(pl) > 0,
    (l, pl) => pl.productId === l.productId && pl.purchaseUnitId === l.purchaseUnitId,
    (l, pl) => pl.productId === l.productId,
  ];
  for (const pasa of pases) {
    for (const l of out) {
      if (l.pedidoLineIndex != null || !l.productId) continue;
      const elegido = pedido.lineas.find((pl) => !usadas.has(pl.lineIndex) && pasa(l, pl));
      if (!elegido) continue;
      usadas.add(elegido.lineIndex);
      l.pedidoLineIndex = elegido.lineIndex;
    }
  }
  return out;
}

/** Líneas de pedido con pendiente y sin línea de albarán. Por defecto pendiente y sin sustituir. */
export function faltasVisibles(
  lineas: BorradorLinea[],
  pedido: PedidoVista | null,
  servidor: FaltaPedido[],
  decisiones: Record<number, DecisionFaltaBorrador>,
): FaltaVisible[] {
  if (!pedido) return [];
  const cubiertas = new Set(lineas.map((l) => l.pedidoLineIndex).filter((n): n is number => n != null));
  const porServidor = new Map(servidor.map((f) => [f.pedidoLineIndex, f]));
  const out: FaltaVisible[] = [];
  for (const pl of pedido.lineas) {
    if (!(Number(pl.pendienteQuantity) > 0) || cubiertas.has(pl.lineIndex)) continue;
    const srv = porServidor.get(pl.lineIndex);
    const dec = decisiones[pl.lineIndex];
    out.push({
      pedidoLineIndex: pl.lineIndex,
      decisionFalta: dec?.decisionFalta ?? srv?.decisionFalta ?? 'pendiente',
      sustituye: dec?.sustituye ?? srv?.sustituye ?? false,
      diferencia: srv?.diferencia ?? null,
      productId: srv?.productId ?? pl.productId,
      productName: srv?.productName ?? pl.productName,
      cantidadBasePedida: srv?.cantidadBasePedida ?? null,
      cantidadBaseServida: srv?.cantidadBaseServida ?? null,
      purchaseUnitName: pl.purchaseUnitName,
      pendienteQuantity: pl.pendienteQuantity,
    });
  }
  return out;
}

export function prepararRevision(
  borrador: BorradorRevision,
  pedido: PedidoVista | null,
  faltasServidor: FaltaPedido[],
): { ok: true; fechaAlbaran: string; numeroProveedor: string; lineas: LineaRevisionEnvio[]; faltas: FaltaEnvio[] } | { ok: false; error: string } {
  if (!fechaIsoValida(borrador.fechaAlbaran)) return { ok: false, error: 'Indica una fecha válida (dd/mm/aaaa)' };
  if (borrador.lineas.length > MAX_LINEAS_ALBARAN) {
    return { ok: false, error: 'El albarán admite como máximo 999 líneas.' };
  }
  const enlazadas = enlazarPedido(borrador.lineas, pedido);
  const lineas: LineaRevisionEnvio[] = [];
  for (const l of enlazadas) {
    const cantidad = parseImporte(l.cantidad);
    const precio = parseImporte(l.precio);
    const dto = l.descuentoPct.trim() === '' ? 0 : parseImporte(l.descuentoPct);
    if (cantidad == null || precio == null || dto == null) {
      return { ok: false, error: 'Revisa cantidad, precio y descuento.' };
    }
    if (cantidad < 0 || precio < 0 || dto < 0 || dto > 100) {
      return { ok: false, error: 'Cantidad y precio no pueden ser negativos. El descuento va de 0 a 100.' };
    }
    lineas.push({
      descripcionLeida: l.descripcionLeida,
      cantidadLeida: l.cantidadLeida,
      precioLeido: l.precioLeido,
      importeLeido: l.importeLeido,
      productId: l.productId,
      purchaseUnitId: l.purchaseUnitId,
      cantidad,
      precio,
      descuentoPct: dto,
      pedidoLineIndex: l.pedidoLineIndex,
      decisionFalta: l.decisionFalta,
      precargada: l.precargada,
      revisada: l.revisada === true,
      codigoProveedor: l.codigoProveedor,
      unidadLeida: l.unidadLeida,
      precioNetoLeido: l.precioNetoLeido,
      ivaPctLeido: l.ivaPctLeido,
      descuentoPctLeido: l.descuentoPctLeido,
      lecturaErronea: l.lecturaErronea === true,
    });
  }
  const faltas = faltasVisibles(enlazadas, pedido, faltasServidor, borrador.decisionesFalta).map((f) => ({
    pedidoLineIndex: f.pedidoLineIndex,
    decisionFalta: f.decisionFalta,
    sustituye: f.sustituye,
  }));
  return {
    ok: true,
    fechaAlbaran: borrador.fechaAlbaran,
    numeroProveedor: borrador.numeroProveedor.trim(),
    lineas,
    faltas,
  };
}
