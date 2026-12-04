import { MensajeHoras } from './MensajeHoras';
import { textoAvisoExcluidos, type ExclusionMargen } from './modelo';

type Props = {
  excluidos: ExclusionMargen[];
  onConfigurar: () => void;
};

/** Aviso amarillo: locales que no entran en el margen y por qué. */
export function AvisoSinRatio({ excluidos, onConfigurar }: Props) {
  if (excluidos.length === 0) return null;
  const hayQueConfigurar = excluidos.some((e) => e.motivo === 'sin_ratio' || e.motivo === 'sin_factorial');
  return (
    <MensajeHoras
      tono="warning"
      accion={hayQueConfigurar ? { titulo: 'Configurar en Locales', onPress: onConfigurar } : undefined}
    >
      {textoAvisoExcluidos(excluidos)}
    </MensajeHoras>
  );
}
