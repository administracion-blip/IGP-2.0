/**
 * Albaranes de proveedor (subida, lectura, vínculo con pedido y envío a Ágora).
 *
 * Permisos:
 *  - albaranes.ver
 *  - albaranes.subir
 *  - albaranes.confirmar (escribe en Ágora; incluye la confirmación rápida en lote)
 *  - albaranes.configurar
 *  - ajustes.sincronizaciones.pedidos_proveedor (tarjeta de Ajustes → Sincronizaciones)
 *
 * De momento solo la sincronización de pedidos (lee de Ágora, no escribe).
 */
import { Router } from 'express';
import { requireAnyPermission } from '../middleware/auth.js';
import { responderError } from '../lib/http/responderError.js';
import { sincronizarPedidosProveedor } from '../lib/albaranes/syncPedidos.js';

const router = Router();

router.post(
  '/albaranes-proveedor/pedidos/sync',
  requireAnyPermission('ajustes.sincronizaciones.pedidos_proveedor', 'albaranes.configurar'),
  async (req, res) => {
    try {
      const result = await sincronizarPedidosProveedor();
      req.log?.info?.(
        { ...result, errores: result.errores?.length },
        '[albaranes-proveedor/pedidos/sync] Completado',
      );
      if (!result.ok) return res.status(502).json(result);
      return res.json(result);
    } catch (err) {
      return responderError(res, err, {
        mensaje: 'Error sincronizando pedidos a proveedor',
        status: 502,
        extra: { ok: false },
      });
    }
  },
);

export default router;
