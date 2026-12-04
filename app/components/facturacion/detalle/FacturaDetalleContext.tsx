import { createContext, useContext, type ReactNode } from 'react';
import type { FacturaDetalleModel } from '../../../hooks/useFacturaDetalle';

const FacturaDetalleContext = createContext<FacturaDetalleModel | null>(null);

export function FacturaDetalleProvider({
  value,
  children,
}: {
  value: FacturaDetalleModel;
  children: ReactNode;
}) {
  return <FacturaDetalleContext.Provider value={value}>{children}</FacturaDetalleContext.Provider>;
}

export function useFacturaDetalleModel(): FacturaDetalleModel {
  const model = useContext(FacturaDetalleContext);
  if (!model) {
    throw new Error('useFacturaDetalleModel debe usarse dentro de FacturaDetalleProvider');
  }
  return model;
}
