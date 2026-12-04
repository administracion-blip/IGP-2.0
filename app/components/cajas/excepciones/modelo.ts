import { excepcionColors } from '../../../constants/theme';

export const PAGE_SIZE = 100;
export const PAGE_SIZE_GRUPOS = 50;
export const DEFAULT_COL_WIDTH = 90;
export const STORAGE_KEY_AGRUPAR = 'excepciones.agrupar.v1';
export const STORAGE_KEY_EXPANDIDOS = 'excepciones.expandidos.v1';

export const GROUP_COLS = ['Usuario', 'Invitaciones', 'Promociones', 'Descuentos', 'Anulaciones', 'Consumo', 'Total'] as const;
export const GROUP_COL_WIDTH: Record<(typeof GROUP_COLS)[number], number> = {
  Usuario: 280,
  Invitaciones: 220,
  Promociones: 200,
  Descuentos: 180,
  Anulaciones: 180,
  Consumo: 180,
  Total: 110,
};

export type ExceptionType = 'invitacion' | 'promocion' | 'descuento' | 'anulacion' | 'consumo';

export type ExceptionRow = {
  Type: ExceptionType;
  WorkplaceId: string;
  WorkplaceName: string | null;
  PosId: number | string | null;
  PosName: string | null;
  BusinessDay: string;
  DateTime: string;
  DocumentType: string;
  TicketNumber: string;
  InvoiceNumber: string;
  UserId: number | string | null;
  UserName: string | null;
  Amount: number;
  Quantity: number | null;
  ProductName: string | null;
  Reason: string | null;
  DiscountRate: number | null;
  OriginalInvoiceId: number | string | null;
  CustomerId?: number | string | null;
  CustomerName?: string | null;
};

export type LocalItem = { AgoraCode?: string; agoraCode?: string; Nombre?: string; nombre?: string };

export type SortDir = 'asc' | 'desc';

export type GrupoUsuario = {
  userKey: string;
  userName: string;
  invitacion: { count: number; quantity: number; amount: number };
  promocion: { count: number; quantity: number; amount: number };
  descuento: { count: number; quantity: number; amount: number };
  anulacion: { count: number; quantity: number; amount: number };
  consumo: { count: number; quantity: number; amount: number };
  totalCount: number;
  totalAmount: number;
  rows: ExceptionRow[];
};

export const TYPE_LABEL: Record<ExceptionType, string> = {
  invitacion: 'Invitación',
  promocion: 'Promoción',
  descuento: 'Descuento manual',
  anulacion: 'Anulación',
  consumo: 'Consumo',
};

export const TYPE_COLOR: Record<ExceptionType, { bg: string; text: string; border: string }> = excepcionColors.tipo;

export function formatMoneda(value: number): string {
  if (!Number.isFinite(value) || value === 0) return '—';
  const parts = value.toFixed(2).split('.');
  const intPart = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${intPart},${parts[1]} €`;
}

export function formatBusinessDayLabel(iso: string): string {
  if (!iso || typeof iso !== 'string') return '—';
  const parts = iso.trim().split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function formatHora(iso: string): string {
  if (!iso) return '—';
  const m = String(iso).match(/T(\d{2}):(\d{2})/);
  if (m) return `${m[1]}:${m[2]}`;
  const m2 = String(iso).match(/(\d{2}):(\d{2})(:\d{2})?/);
  if (m2) return `${m2[1]}:${m2[2]}`;
  return '—';
}

export async function safeJson<T = unknown>(res: Response): Promise<T> {
  const text = await res.text();
  const trimmed = text.trim();
  if (!trimmed || trimmed.startsWith('<')) {
    throw new Error(res.ok ? 'Respuesta no válida del servidor' : `Error ${res.status}: ${res.statusText || 'Servidor no disponible'}`);
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(res.ok ? 'Respuesta no válida del servidor' : `Error ${res.status}: ${res.statusText || 'Servidor no disponible'}`);
  }
}

export const COLUMNAS = [
  'Type', 'BusinessDay', 'Hora', 'Local', 'PosName', 'DocumentType',
  'TicketNumber', 'UserName', 'ProductName', 'Quantity', 'Amount', 'Customer', 'Reason',
] as const;

export const COL_LABELS: Record<string, string> = {
  Type: 'Tipo',
  BusinessDay: 'Fecha',
  Hora: 'Hora',
  Local: 'Local',
  PosName: 'POS',
  DocumentType: 'Doc',
  TicketNumber: 'Nº',
  UserName: 'Usuario',
  ProductName: 'Producto',
  Quantity: 'Cant.',
  Amount: 'Importe',
  Customer: 'Cliente',
  Reason: 'Motivo',
};

export const COL_DEFAULT_WIDTH: Record<string, number> = {
  Type: 110,
  BusinessDay: 78,
  Hora: 56,
  Local: 130,
  PosName: 90,
  DocumentType: 70,
  TicketNumber: 84,
  UserName: 130,
  ProductName: 180,
  Quantity: 60,
  Amount: 92,
  Customer: 120,
  Reason: 160,
};

export function isMonedaCol(col: string) {
  return col === 'Amount' || col === 'Quantity';
}
