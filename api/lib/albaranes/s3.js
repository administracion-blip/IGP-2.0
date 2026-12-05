/**
 * Ficheros de los lotes de albaranes en S3: originales, páginas PNG, miniaturas
 * JPEG y texto de cada página. Patrón de `api/lib/activos/s3.js`: cliente propio,
 * URL firmadas de vida corta y nunca se guarda una URL firmada.
 *
 * Toda clave pasa por `validarClaveS3` con el prefijo `albaranes/lotes/`: una
 * clave de otro módulo no se lee, no se escribe ni se firma desde aquí.
 *
 * `nn` = índice del archivo + 1 con 2 dígitos; `ppp` = página con 3 dígitos.
 */

import { S3Client, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { validarClaveS3 } from '../s3/claves.js';

const region = process.env.AWS_REGION || 'eu-west-3';
const S3_BUCKET = process.env.S3_BUCKET || 'igp-2.0-files';
// Con timeout: la lectura en segundo plano va de una en una y una petición
// colgada pararía la cola entera.
const s3 = new S3Client({
  region,
  requestHandler: { connectionTimeout: 5000, requestTimeout: 60000 },
});

export const PREFIJO_LOTES = 'albaranes/lotes/';
export const URL_FIRMADA_SEGUNDOS = 900;

function nn(archivo) {
  return String(Number(archivo) + 1).padStart(2, '0');
}

function ppp(pagina) {
  return String(Number(pagina)).padStart(3, '0');
}

function idSeguro(loteId) {
  const id = String(loteId ?? '');
  if (!/^[A-Za-z0-9-]{1,64}$/.test(id)) throw Object.assign(new Error('Lote no válido'), { status: 400 });
  return id;
}

export function claveOriginal(loteId, archivo, ext) {
  const e = String(ext || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '') || 'bin';
  return `${PREFIJO_LOTES}${idSeguro(loteId)}/${nn(archivo)}.${e}`;
}

export function clavePagina(loteId, archivo, pagina) {
  return `${PREFIJO_LOTES}${idSeguro(loteId)}/paginas/${nn(archivo)}-${ppp(pagina)}.png`;
}

export function claveMiniatura(loteId, archivo, pagina) {
  return `${PREFIJO_LOTES}${idSeguro(loteId)}/miniaturas/${nn(archivo)}-${ppp(pagina)}.jpg`;
}

export function claveTexto(loteId, archivo, pagina) {
  return `${PREFIJO_LOTES}${idSeguro(loteId)}/paginas/${nn(archivo)}-${ppp(pagina)}.txt`;
}

function claveValida(key) {
  const v = validarClaveS3(key, [PREFIJO_LOTES]);
  if (!v.ok) throw Object.assign(new Error('Clave de fichero no válida'), { status: 400 });
  return v.key;
}

async function cuerpoABuffer(body) {
  if (typeof body?.transformToByteArray === 'function') return Buffer.from(await body.transformToByteArray());
  const trozos = [];
  for await (const t of body) trozos.push(typeof t === 'string' ? Buffer.from(t) : t);
  return Buffer.concat(trozos);
}

const implReal = {
  async subir(key, body, contentType) {
    await s3.send(new PutObjectCommand({
      Bucket: S3_BUCKET,
      Key: key,
      Body: body,
      ContentType: contentType || 'application/octet-stream',
    }));
  },
  async bajar(key) {
    const obj = await s3.send(new GetObjectCommand({ Bucket: S3_BUCKET, Key: key }));
    if (!obj?.Body) throw new Error(`Objeto S3 vacío: ${key}`);
    return cuerpoABuffer(obj.Body);
  },
  async urlFirmada(key, expiresIn) {
    return getSignedUrl(s3, new GetObjectCommand({ Bucket: S3_BUCKET, Key: key }), { expiresIn });
  },
};

let impl = implReal;

/**
 * Sustituye el acceso a S3 (las pruebas usan un almacén en memoria).
 * Devuelve una función que restaura el anterior.
 * @param {{ subir: Function, bajar: Function, urlFirmada: Function }} nuevo
 */
export function fijarS3Albaranes(nuevo) {
  const anterior = impl;
  impl = { ...implReal, ...nuevo };
  return () => {
    impl = anterior;
  };
}

export async function subir(key, body, contentType) {
  await impl.subir(claveValida(key), body, contentType);
  return key;
}

/** Contenido del objeto. Lanza si no existe o S3 falla. */
export async function bajar(key) {
  return impl.bajar(claveValida(key));
}

/** Texto UTF-8 del objeto; '' si no existe o no se puede leer. */
export async function bajarTexto(key) {
  try {
    return (await bajar(key)).toString('utf8');
  } catch {
    return '';
  }
}

/** URL firmada de lectura; `null` si la clave no es del módulo o no se puede firmar. */
export async function urlFirmada(key, expiresIn = URL_FIRMADA_SEGUNDOS) {
  const v = validarClaveS3(key, [PREFIJO_LOTES]);
  if (!v.ok) return null;
  try {
    return await impl.urlFirmada(v.key, expiresIn);
  } catch (err) {
    console.warn('[albaranes/s3] No se pudo firmar la URL:', err?.message || err);
    return null;
  }
}
