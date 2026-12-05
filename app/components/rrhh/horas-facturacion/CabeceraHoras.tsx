import { useBreakpoint } from '../../../hooks/useBreakpoint';
import { CabeceraPagina } from '../../ui/CabeceraPagina';
import { MenuDescarga } from '../../ui/MenuDescarga';
import { colors, statusColors } from '../../../constants/theme';

type Props = {
  onVolver: () => void;
  menuAbierto: boolean;
  onAlternarMenu: () => void;
  onExcel: () => void;
  onPdf: () => void;
  /** Sin cálculo todavía no hay nada que descargar. */
  sinResultados: boolean;
};

/** Cabecera: volver, título y el menú «Descargar» del cálculo por periodo (solo icono en móvil). */
export function CabeceraHoras({ onVolver, menuAbierto, onAlternarMenu, onExcel, onPdf, sinResultados }: Props) {
  const { isPhone } = useBreakpoint();
  return (
    <CabeceraPagina
      miga="Recursos humanos"
      volverLabel="Volver a Recursos humanos"
      onVolver={onVolver}
      titulo="Horas por facturación"
      descripcion="Cuántas horas de personal te puedes permitir según lo que facturaste el año pasado, y cuántas llevas ya planificadas."
      accion={(
        <MenuDescarga
          abierto={menuAbierto}
          onAlternar={onAlternarMenu}
          disabled={sinResultados}
          soloIcono={isPhone}
          items={[
            { id: 'excel', titulo: 'Excel (.xlsx)', icono: 'grid-on', colorIcono: statusColors.success.text, onPress: onExcel },
            { id: 'pdf', titulo: 'PDF (.pdf)', icono: 'picture-as-pdf', colorIcono: colors.danger, onPress: onPdf },
          ]}
        />
      )}
    />
  );
}
