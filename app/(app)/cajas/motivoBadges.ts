/**
 * Colores pastel consistentes para badges de motivo (Control de Excepciones).
 * Usado en tabla React Native y en PDF (jsPDF/autoTable).
 * Los hex viven en `excepcionColors.motivo`; aquí solo se elige cuál toca.
 */

import { excepcionColors } from '../../constants/theme';

export type MotivoBadgeStyle = {
  bg: string;
  text: string;
  border: string;
};

const MOTIVO = excepcionColors.motivo;

/** Motivos canónicos del backend (api/routes/agora.js) */
const KNOWN_MOTIVO_COLORS: Record<string, MotivoBadgeStyle> = {
  invitación: MOTIVO.invitacion,
  invitacion: MOTIVO.invitacion,
  'producto cortesía': MOTIVO.cortesia,
  'producto cortesia': MOTIVO.cortesia,
  'descuento manual': MOTIVO.descuentoManual,
  'documento anulado': MOTIVO.documentoAnulado,
  'línea anulada': MOTIVO.lineaAnulada,
  'linea anulada': MOTIVO.lineaAnulada,
};

/** Estilo lila para cualquier motivo que empiece por "Promoción" */
const PROMOCION_STYLE: MotivoBadgeStyle = MOTIVO.promocion;

/** Estilo cian pastel para el motivo "Cliente CONSUMO" */
const CONSUMO_STYLE: MotivoBadgeStyle = MOTIVO.consumo;

/** Paleta pastel para nombres de descuento u otros motivos dinámicos de Ágora */
const MOTIVO_PALETTE: readonly MotivoBadgeStyle[] = MOTIVO.paleta;

const DEFAULT_MOTIVO: MotivoBadgeStyle = MOTIVO.defecto;

function normalizeMotivoKey(reason: string | null | undefined): string {
  return String(reason ?? '')
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function hashMotivoKey(key: string): number {
  let h = 0;
  for (let i = 0; i < key.length; i++) {
    h = ((h << 5) - h + key.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

export function formatMotivoLabel(
  reason: string | null | undefined,
  discountRate?: number | null,
): string {
  const base = String(reason ?? '').trim() || '—';
  if (discountRate && discountRate > 0) return `${base} (${discountRate}%)`;
  return base;
}

export function getMotivoBadgeStyle(reason: string | null | undefined): MotivoBadgeStyle {
  const key = normalizeMotivoKey(reason);
  if (!key) return DEFAULT_MOTIVO;
  if (key.startsWith('promocion')) return PROMOCION_STYLE;
  if (key.startsWith('cliente consumo')) return CONSUMO_STYLE;
  const known = KNOWN_MOTIVO_COLORS[key];
  if (known) return known;
  return MOTIVO_PALETTE[hashMotivoKey(key) % MOTIVO_PALETTE.length];
}

export function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  if (h.length !== 6) return [248, 250, 252];
  return [
    parseInt(h.slice(0, 2), 16),
    parseInt(h.slice(2, 4), 16),
    parseInt(h.slice(4, 6), 16),
  ];
}

/** Estilos autoTable para la celda Motivo en PDF */
export function applyMotivoPdfCellStyle(
  cellStyles: Record<string, unknown>,
  reason: string | null | undefined,
): void {
  const badge = getMotivoBadgeStyle(reason);
  cellStyles.fillColor = hexToRgb(badge.bg);
  cellStyles.textColor = hexToRgb(badge.text);
  cellStyles.fontStyle = 'bold';
}
