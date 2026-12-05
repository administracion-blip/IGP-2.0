/**
 * Reparto de la ficha de factura según el ÁREA DE CONTENIDO disponible (no la ventana:
 * la sidebar ocupa 220 px). Función pura: la pantalla solo mide y pinta.
 *
 * | Situación                                   | Resultado                                       |
 * |---------------------------------------------|-------------------------------------------------|
 * | Móvil / tablet vertical (`apilado`)          | 1 columna, líneas en tarjetas, documento en hoja |
 * | Ancho útil ≥ 1200, recibida con documento    | Documento a la izquierda (45 %) + formulario     |
 * | Resto de escritorio / tablet horizontal      | Formulario centrado (máx. 1100), documento en hoja |
 */

import {
  ANCHO_FORMULARIO_FACTURA,
  ANCHO_MIN_FACTURA_2_COLUMNAS,
  ANCHO_MIN_FACTURA_3_COLUMNAS,
  ANCHO_MIN_FACTURA_ACCIONES_EN_LINEA,
  ANCHO_MIN_FACTURA_CON_VISOR,
  ANCHO_MIN_FACTURA_TABLA,
  PROPORCION_VISOR_FACTURA,
} from '../constants/layout';

export type LayoutFactura = {
  /** Móvil o tablet vertical: todo en una columna y a ancho completo. */
  apilado: boolean;
  /** Táctil (todo menos escritorio): controles de tamaño cómodo. */
  compacto: boolean;
  /** Cabe el documento al lado del formulario (aunque esté oculto por el usuario). */
  cabeVisorEnColumna: boolean;
  /** El documento está ahora mismo a la izquierda del formulario. */
  visorEnColumna: boolean;
  /** Ancho del bloque de formulario, para decidir columnas internas. */
  anchoFormulario: number;
  columnasDatos: 1 | 2 | 3;
  partesEnColumnas: boolean;
  lineasEnTabla: boolean;
  accionesEnLinea: boolean;
};

type Entrada = {
  /** Ancho del área de contenido medido con `onLayout` (0 = aún sin medir). */
  anchoContenido: number;
  isPhone: boolean;
  isDesktop: boolean;
  shouldStackPanels: boolean;
  /** Recibida con un documento que se puede previsualizar. */
  hayDocumento: boolean;
  /** El usuario ha ocultado el documento en la vista de dos columnas. */
  visorOculto: boolean;
};

export function calcularLayoutFactura({
  anchoContenido,
  isPhone,
  isDesktop,
  shouldStackPanels,
  hayDocumento,
  visorOculto,
}: Entrada): LayoutFactura {
  const apilado = isPhone || shouldStackPanels;
  const cabeVisorEnColumna = !apilado && anchoContenido >= ANCHO_MIN_FACTURA_CON_VISOR;
  const visorEnColumna = cabeVisorEnColumna && hayDocumento && !visorOculto;
  const anchoFormulario = visorEnColumna
    ? Math.round(anchoContenido * (1 - PROPORCION_VISOR_FACTURA))
    : Math.min(anchoContenido, ANCHO_FORMULARIO_FACTURA);
  const columnasDatos: 1 | 2 | 3 =
    anchoFormulario >= ANCHO_MIN_FACTURA_3_COLUMNAS
      ? 3
      : anchoFormulario >= ANCHO_MIN_FACTURA_2_COLUMNAS
        ? 2
        : 1;
  return {
    apilado,
    compacto: !isDesktop,
    cabeVisorEnColumna,
    visorEnColumna,
    anchoFormulario,
    columnasDatos,
    partesEnColumnas: !apilado && anchoFormulario >= ANCHO_MIN_FACTURA_TABLA,
    lineasEnTabla: !apilado && anchoFormulario >= ANCHO_MIN_FACTURA_TABLA,
    accionesEnLinea: !apilado && anchoContenido >= ANCHO_MIN_FACTURA_ACCIONES_EN_LINEA,
  };
}
