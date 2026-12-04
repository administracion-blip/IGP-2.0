import { useBreakpoint } from '../../../hooks/useBreakpoint';
import { MensajeHoras } from './MensajeHoras';
import { textoAvisoCorto, textoAvisoExcluidos, type ExclusionMargen } from './modelo';

type Props = {
  excluidos: ExclusionMargen[];
  onConfigurar: () => void;
};

/**
 * Aviso amarillo: locales que no entran en el margen y por qué.
 * En móvil es una sola línea («2 locales no entran en el margen») con el enlace «Configurar».
 */
export function AvisoSinRatio({ excluidos, onConfigurar }: Props) {
  const { isPhone } = useBreakpoint();
  if (excluidos.length === 0) return null;
  const hayQueConfigurar = excluidos.some((e) => e.motivo === 'sin_ratio' || e.motivo === 'sin_factorial');

  if (isPhone) {
    return (
      <MensajeHoras
        tono="warning"
        unaLinea
        accion={hayQueConfigurar ? { titulo: 'Configurar', onPress: onConfigurar, accessibilityLabel: 'Configurar en Locales' } : undefined}
      >
        {textoAvisoCorto(excluidos)}
      </MensajeHoras>
    );
  }

  return (
    <MensajeHoras
      tono="warning"
      accion={hayQueConfigurar ? { titulo: 'Configurar en Locales', onPress: onConfigurar } : undefined}
    >
      {textoAvisoExcluidos(excluidos)}
    </MensajeHoras>
  );
}
