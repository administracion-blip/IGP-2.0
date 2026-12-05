import { createContext, useContext, type ReactNode } from 'react';
import type { FacturaDetalleModel } from '../../../hooks/useFacturaDetalle';
import type { DocumentoFactura } from '../../../hooks/useDocumentoFactura';
import type { LayoutFactura } from '../../../lib/layoutFactura';

/** Estado del visor del documento del proveedor (solo facturas recibidas con adjunto). */
export type VisorFactura = {
  /** Documento previsualizable (PDF o imagen); `null` si no hay ninguno. */
  documento: DocumentoFactura | null;
  /** El navegador puede pintar el documento (web); en la app se usa la descarga/compartir. */
  soportaVisor: boolean;
  /** En la vista de dos columnas: el usuario lo ha ocultado. */
  oculto: boolean;
  /** Hoja a pantalla completa abierta (cuando no caben dos columnas). */
  hojaAbierta: boolean;
  /**
   * «Ver documento»: en dos columnas lo muestra u oculta; si no caben, abre la hoja
   * (web) o descarga/comparte el archivo (app).
   */
  alternar: () => void;
  /** Pulsar un adjunto de la lista: lo muestra en el visor (web) o lo descarga/comparte (app). */
  abrirAdjunto: (id: string) => void;
  cerrarHoja: () => void;
};

export type FacturaDetalleContextValue = FacturaDetalleModel & {
  layout: LayoutFactura;
  visor: VisorFactura;
  /** Teclado en pantalla abierto (móvil/tablet): la barra de acciones se aparta. */
  tecladoAbierto: boolean;
};

const FacturaDetalleContext = createContext<FacturaDetalleContextValue | null>(null);

export function FacturaDetalleProvider({
  value,
  children,
}: {
  value: FacturaDetalleContextValue;
  children: ReactNode;
}) {
  return <FacturaDetalleContext.Provider value={value}>{children}</FacturaDetalleContext.Provider>;
}

export function useFacturaDetalleModel(): FacturaDetalleContextValue {
  const model = useContext(FacturaDetalleContext);
  if (!model) {
    throw new Error('useFacturaDetalleModel debe usarse dentro de FacturaDetalleProvider');
  }
  return model;
}
