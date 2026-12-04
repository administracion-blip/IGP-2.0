import { View, Text, TouchableOpacity } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { BadgeEstado } from '../../../components/BadgeEstado';
import { BadgeEnRemesa } from '../../../components/BadgeEnRemesa';
import { BadgeAbono } from '../../../components/BadgeAbono';
import { BadgeExceso } from '../../../components/BadgeExceso';
import { tieneExcesoPendiente } from '../../../utils/facturacion';
import { colors } from '../../../constants/theme';
import { useFacturaDetalleModel } from './FacturaDetalleContext';
import { styles } from './facturaDetalleStyles';

export function FacturaDetalleCabecera() {
  const {
    router,
    backPath,
    titulo,
    modo,
    estado,
    excesoPendiente,
    tipo,
    remesaActiva,
    esVenta,
    esAbono,
  } = useFacturaDetalleModel();

  return (
    <View style={styles.headerRow}>
      <TouchableOpacity
        onPress={() => {
          if (router.canGoBack()) router.back();
          else router.push(backPath as never);
        }}
        style={styles.backBtn}
        accessibilityLabel="Volver al listado"
      >
        <MaterialIcons name="arrow-back" size={20} color={colors.textPrimary} />
      </TouchableOpacity>
      <View style={styles.headerTitleWrap}>
        <Text style={styles.title}>{titulo}</Text>
        {modo === 'editar' && <BadgeEstado estado={estado} />}
        {modo === 'editar' && tieneExcesoPendiente({ exceso_pendiente: excesoPendiente }) ? (
          <BadgeExceso importe={excesoPendiente} />
        ) : null}
        {tipo === 'IN' && remesaActiva ? <BadgeEnRemesa /> : null}
        {esVenta && esAbono ? <BadgeAbono /> : null}
      </View>
    </View>
  );
}
