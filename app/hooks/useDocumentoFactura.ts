/**
 * Carga el documento adjunto de una factura para previsualizarlo (solo web).
 *
 * No usa `adj.url`: es una URL firmada de S3 que caduca a la hora y, con la ficha abierta más
 * tiempo, el visor se quedaría en blanco. Pide el archivo al endpoint
 * `/api/facturacion/facturas/:id/adjuntos/:adjId/descargar` (el mismo de «Descargar»), crea
 * una URL local (blob) y la libera al cambiar de documento o al cerrar.
 */

import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { apiFetch } from '../utils/api';

export type DocumentoFactura = {
  id: string;
  nombre: string;
  tipo: string;
  /** Cambia cuando se sube o sustituye el archivo: fuerza a recargarlo. */
  version: string;
};

const MENSAJE_ERROR = 'No se ha podido cargar el documento.';

export function useDocumentoFactura(
  facturaId: string,
  documento: DocumentoFactura | null,
  activo: boolean,
): { previewUrl: string; cargando: boolean; error: string | null; reintentar: () => void } {
  const [previewUrl, setPreviewUrl] = useState('');
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [intento, setIntento] = useState(0);

  const id = documento?.id ?? '';
  const version = documento?.version ?? '';
  const tipo = documento?.tipo ?? '';

  useEffect(() => {
    setPreviewUrl('');
    setError(null);
    if (!activo || Platform.OS !== 'web' || !facturaId || !id) {
      setCargando(false);
      return undefined;
    }

    let vivo = true;
    let urlLocal = '';
    setCargando(true);
    apiFetch(
      `/api/facturacion/facturas/${encodeURIComponent(facturaId)}/adjuntos/${encodeURIComponent(id)}/descargar`,
      { timeoutMs: 0 },
    )
      .then(async (res) => {
        if (!res.ok) {
          const data = await res.json().catch(() => ({} as { error?: string }));
          throw new Error(typeof data.error === 'string' && data.error ? data.error : MENSAJE_ERROR);
        }
        const blob = await res.blob();
        if (!vivo) return;
        urlLocal = URL.createObjectURL(new Blob([blob], { type: blob.type || tipo || 'application/octet-stream' }));
        setPreviewUrl(urlLocal);
      })
      .catch((e: unknown) => {
        if (!vivo) return;
        // Solo se enseña el texto del servidor (Error plano); los fallos del navegador, no.
        setError(e instanceof Error && e.name === 'Error' && e.message ? e.message : MENSAJE_ERROR);
      })
      .finally(() => {
        if (vivo) setCargando(false);
      });

    return () => {
      vivo = false;
      if (urlLocal) URL.revokeObjectURL(urlLocal);
    };
  }, [activo, facturaId, id, version, tipo, intento]);

  return { previewUrl, cargando, error, reintentar: () => setIntento((n) => n + 1) };
}
