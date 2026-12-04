/**
 * Número de albarán de entrada de IGP en Ágora (serie MIAAL por defecto).
 *
 * Mismo mecanismo que el contador de pedidos de MIA (`mia/contadorPedido.js`):
 * vive en Igp_Ajustes (PK = albaranes_contador, SK = <serie>) y sube con
 * condición; si otro proceso se adelanta, se reintenta. Solo sube. Si no hay
 * número, no se envía nada a Ágora. El ítem se crea en la primera reserva.
 */

import { GetCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { docClient, tables } from '../db.js';
import { leerConfigAlbaranes } from './config.js';

export const PK_CONTADOR = 'albaranes_contador';
export const INTENTOS_CONTADOR = 5;
export const MENSAJE_SIN_NUMERO = 'No se ha podido reservar el número de albarán. No se envía a Ágora.';

function fallo(mensaje, status) {
  return Object.assign(new Error(mensaje), { status, expose: true });
}

async function leerUltimo(serie) {
  const r = await docClient.send(new GetCommand({
    TableName: tables.ajustes,
    Key: { PK: PK_CONTADOR, SK: serie },
    ConsistentRead: true,
  }));
  const n = Number(r.Item?.ultimo);
  return Number.isInteger(n) && n >= 0 ? n : null;
}

/**
 * Reserva el siguiente número de la serie de albaranes.
 * @param {{ serie?: string }} [opts] serie ya resuelta (si no, la de la configuración).
 * @returns {Promise<{ serie: string, numero: number }>}
 */
export async function reservarNumeroAlbaran(opts = {}) {
  const serie = String(opts.serie || (await leerConfigAlbaranes()).serie).trim();
  if (!serie) throw fallo(MENSAJE_SIN_NUMERO, 409);
  for (let intento = 0; intento < INTENTOS_CONTADOR; intento += 1) {
    const actual = await leerUltimo(serie);
    const siguiente = (actual ?? 0) + 1;
    try {
      await docClient.send(new UpdateCommand({
        TableName: tables.ajustes,
        Key: { PK: PK_CONTADOR, SK: serie },
        UpdateExpression: 'SET ultimo = :siguiente, serie = :serie',
        ConditionExpression: actual == null ? 'attribute_not_exists(ultimo)' : 'ultimo = :esperado',
        ExpressionAttributeValues: {
          ':siguiente': siguiente,
          ':serie': serie,
          ...(actual == null ? {} : { ':esperado': actual }),
        },
      }));
      return { serie, numero: siguiente };
    } catch (err) {
      if (err?.name !== 'ConditionalCheckFailedException') throw err;
    }
  }
  throw fallo(MENSAJE_SIN_NUMERO, 409);
}
