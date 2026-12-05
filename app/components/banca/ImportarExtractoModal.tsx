/**
 * Modal de importación de un extracto bancario.
 *
 * La subida sigue el patrón de `facturacion/registro-masivo`: `FormData` con
 * `apiFetch` y sin tocar `Content-Type` (lo calcula fetch con su boundary).
 *
 * Los tres desenlaces que el backend distingue se tratan como tres estados
 * distintos, porque para quien usa esto no son lo mismo:
 * - importado: se muestra el resumen de lo que ha entrado;
 * - `yaCargado`: el fichero ya estaba subido y NO se ha reprocesado (no es un error);
 * - `409 SOLAPAMIENTO`: el extracto pisa un periodo ya cargado y hace falta una
 *   decisión informada antes de reenviarlo con `confirmar=true`.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { colors, fontFamily, fontSizes, radius, statusColors, SPACING } from '../../constants/theme';
import { apiFetch } from '../../utils/api';
import { formatFecha } from '../../utils/formatFecha';
import { limpiarIban, validarIban } from '../../lib/iban';
import {
  aceptaExtracto,
  extensionesAceptadas,
  ibanLegible,
  mensajeError,
  tamanoLegible,
  textoErrorImportacion,
} from '../../lib/banca';
import { SelectorDesplegable } from '../SelectorDesplegable';
import { Boton } from '../ui/Boton';
import { Campo } from '../ui/Campo';
import { Ventana } from '../ui/Ventana';
import { AvisoBanca } from './AvisoBanca';
import { CargaExtractoDetalle } from './CargaExtractoDetalle';
import type { CargaExtracto, FormatoExtracto, Solapamiento } from '../../types/banca';

type Fase = 'seleccion' | 'enviando' | 'solapamiento' | 'resultado';

type MensajeError = { titulo: string; mensaje: string };

type Props = {
  visible: boolean;
  formatos: FormatoExtracto[];
  formatosCargando?: boolean;
  onClose: () => void;
  /** Se llama al terminar; `yaCargado` indica que no se ha escrito nada nuevo. */
  onImportado: (carga: CargaExtracto | null, yaCargado: boolean) => void;
};

/** La View de RN Web no reenvía onDrop al DOM: la zona de soltar es un div. */
function zonaDropWebStyle(activa: boolean, deshabilitada: boolean): React.CSSProperties {
  return {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.sm,
    padding: SPACING.xl,
    border: `2px dashed ${deshabilitada ? colors.border : activa ? colors.accent : colors.borderStrong}`,
    borderRadius: radius.md,
    backgroundColor: deshabilitada ? colors.bg : activa ? colors.accentMuted : colors.surface,
    boxSizing: 'border-box',
    cursor: deshabilitada ? 'not-allowed' : 'pointer',
  };
}

export function ImportarExtractoModal({
  visible,
  formatos,
  formatosCargando = false,
  onClose,
  onImportado,
}: Props) {
  const esWeb = Platform.OS === 'web';

  const [fase, setFase] = useState<Fase>('seleccion');
  const [fichero, setFichero] = useState<File | null>(null);
  const [formatoClave, setFormatoClave] = useState('');
  const [ibanTexto, setIbanTexto] = useState('');
  const [arrastrando, setArrastrando] = useState(false);
  const [errorImport, setErrorImport] = useState<MensajeError | null>(null);
  const [solapamientos, setSolapamientos] = useState<Solapamiento[]>([]);
  const [resumen, setResumen] = useState<CargaExtracto | null>(null);
  const [yaCargado, setYaCargado] = useState(false);
  const [mensajeResultado, setMensajeResultado] = useState('');
  /**
   * Espejo síncrono del envío: el estado no se ha repintado cuando llega un
   * segundo toque en el mismo tick, y sin esto se colarían dos importaciones.
   */
  const enviandoRef = useRef(false);

  const extensiones = useMemo(() => extensionesAceptadas(formatos), [formatos]);
  const formatoElegido = useMemo(
    () => formatos.find((f) => f.clave === formatoClave) ?? null,
    [formatos, formatoClave],
  );
  const ibanObligatorio = formatoElegido != null && !formatoElegido.traeIban;
  const enviando = fase === 'enviando';

  const reiniciar = useCallback(() => {
    setFase('seleccion');
    setFichero(null);
    setFormatoClave('');
    setIbanTexto('');
    setArrastrando(false);
    setErrorImport(null);
    setSolapamientos([]);
    setResumen(null);
    setYaCargado(false);
    setMensajeResultado('');
  }, []);

  useEffect(() => {
    if (visible) reiniciar();
  }, [visible, reiniciar]);

  const cerrar = useCallback(() => {
    if (enviandoRef.current) return;
    onClose();
  }, [onClose]);

  const aceptarFichero = useCallback(
    (candidato: File | null | undefined) => {
      if (!candidato) return;
      if (!aceptaExtracto(candidato.name, extensiones)) {
        setErrorImport({
          titulo: 'Fichero no admitido',
          mensaje: `Solo se aceptan extractos ${extensiones.join(', ')}. Descárgalo de la banca electrónica en uno de esos formatos.`,
        });
        return;
      }
      setErrorImport(null);
      setSolapamientos([]);
      setFichero(candidato);
      setFase('seleccion');
    },
    [extensiones],
  );

  const seleccionarFichero = useCallback(() => {
    if (!esWeb || enviando) return;
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = extensiones.join(',');
    input.onchange = () => aceptarFichero(input.files?.[0]);
    input.click();
  }, [aceptarFichero, enviando, esWeb, extensiones]);

  const dropHandlers = useMemo(() => {
    if (!esWeb) return {};
    return {
      onDragOver: (e: React.DragEvent<HTMLDivElement>) => {
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = enviando ? 'none' : 'copy';
        if (!enviando) setArrastrando(true);
      },
      onDragLeave: (e: React.DragEvent<HTMLDivElement>) => {
        e.preventDefault();
        e.stopPropagation();
        const relacionado = e.relatedTarget as Node | null;
        if (!relacionado || !e.currentTarget.contains(relacionado)) setArrastrando(false);
      },
      onDrop: (e: React.DragEvent<HTMLDivElement>) => {
        e.preventDefault();
        e.stopPropagation();
        setArrastrando(false);
        if (enviando) return;
        aceptarFichero(e.dataTransfer?.files?.[0]);
      },
      onClick: () => seleccionarFichero(),
      // Con teclado: Intro o Espacio abren el selector de ficheros, como un botón.
      onKeyDown: (e: React.KeyboardEvent<HTMLDivElement>) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        seleccionarFichero();
      },
    };
  }, [aceptarFichero, enviando, esWeb, seleccionarFichero]);

  const enviar = useCallback(
    async (confirmar: boolean) => {
      if (enviandoRef.current) return;
      if (!fichero) {
        setErrorImport({ titulo: 'Falta el extracto', mensaje: 'Selecciona el fichero que has descargado del banco.' });
        return;
      }

      const ibanLimpio = limpiarIban(ibanTexto);
      if (ibanObligatorio && !ibanLimpio) {
        setErrorImport({
          titulo: 'Falta el IBAN de la cuenta',
          mensaje: `Los extractos ${formatoElegido?.nombre ?? 'de este formato'} no identifican la cuenta: escribe el IBAN al que corresponden los movimientos.`,
        });
        return;
      }
      if (ibanLimpio) {
        const validacion = validarIban(ibanLimpio);
        if (!validacion.valido) {
          setErrorImport({
            titulo: 'IBAN inválido',
            mensaje: `${validacion.motivo ?? 'Revisa el IBAN'}. Puedes pegarlo con espacios o guiones.`,
          });
          return;
        }
      }

      const faseAnterior: Fase = confirmar ? 'solapamiento' : 'seleccion';
      enviandoRef.current = true;
      setErrorImport(null);
      setFase('enviando');

      try {
        const cuerpo = new FormData();
        cuerpo.append('file', fichero);
        if (ibanLimpio) cuerpo.append('iban', ibanLimpio);
        if (formatoClave) cuerpo.append('formato', formatoClave);
        if (confirmar) cuerpo.append('confirmar', 'true');

        // Un extracto de varios miles de apuntes se escribe movimiento a
        // movimiento: el timeout por defecto (30 s) se queda corto.
        const res = await apiFetch('/api/banca/importar', {
          method: 'POST',
          body: cuerpo,
          timeoutMs: 300_000,
        });
        const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;

        if (res.status === 409 && data?.code === 'SOLAPAMIENTO') {
          setSolapamientos(Array.isArray(data.solapamientos) ? (data.solapamientos as Solapamiento[]) : []);
          setFase('solapamiento');
          return;
        }

        if (!res.ok) {
          setErrorImport(
            textoErrorImportacion(
              typeof data.code === 'string' ? data.code : undefined,
              typeof data.error === 'string' ? data.error : undefined,
              Array.isArray(data.ibanesFichero) ? (data.ibanesFichero as string[]) : undefined,
            ),
          );
          setFase(faseAnterior);
          return;
        }

        const carga = (data.resumen ?? null) as CargaExtracto | null;
        const repetido = Boolean(data.yaCargado);
        setResumen(carga);
        setYaCargado(repetido);
        setMensajeResultado(typeof data.mensaje === 'string' ? data.mensaje : '');
        setSolapamientos([]);
        setFase('resultado');
        onImportado(carga, repetido);
      } catch (e) {
        setErrorImport({
          titulo: 'No se ha podido subir el extracto',
          mensaje: mensajeError(e, 'Revisa la conexión con el servidor e inténtalo de nuevo.'),
        });
        setFase(faseAnterior);
      } finally {
        enviandoRef.current = false;
      }
    },
    [fichero, formatoClave, formatoElegido, ibanObligatorio, ibanTexto, onImportado],
  );

  const opcionesFormato = useMemo(
    () => [
      { id: '', titulo: 'Detectar por la extensión', subtitulo: 'Recomendado', icono: 'auto-fix-high' as const },
      ...formatos.map((f) => ({
        id: f.clave,
        titulo: f.nombre,
        subtitulo: f.extensiones.join(', '),
        icono: 'description' as const,
      })),
    ],
    [formatos],
  );

  const totalSolapado = solapamientos.reduce(
    (acc, s) => acc + (Number(s.movimientosExistentes) || 0),
    0,
  );

  const resultado = fase === 'resultado';

  const pie = resultado ? (
    <>
      <Boton
        titulo="Nueva importación"
        variante="secundario"
        onPress={reiniciar}
        icono={<MaterialIcons name="upload-file" size={18} color={colors.textStrong} />}
      />
      <Boton titulo="Cerrar" onPress={cerrar} />
    </>
  ) : (
    <>
      <Boton titulo="Cancelar" variante="secundario" onPress={cerrar} disabled={enviando} />
      {fase === 'solapamiento' ? (
        <Boton
          titulo="Importar igualmente"
          variante="peligro"
          onPress={() => void enviar(true)}
          disabled={enviando}
          icono={<MaterialIcons name="playlist-add-check" size={18} color={colors.surface} />}
        />
      ) : (
        <Boton
          titulo={enviando ? 'Importando…' : 'Importar extracto'}
          onPress={() => void enviar(false)}
          disabled={!fichero || enviando || !esWeb}
          cargando={enviando}
          icono={<MaterialIcons name="cloud-upload" size={18} color={colors.surface} />}
        />
      )}
    </>
  );

  return (
    <Ventana
      visible={visible}
      onCerrar={cerrar}
      titulo="Importar extracto bancario"
      subtitulo="Sube el fichero tal como lo descargas de la banca electrónica. Subir dos veces el mismo extracto no duplica movimientos."
      ancho={640}
      desplazable
      // Un toque perdido fuera no debe tirar el fichero y el IBAN ya elegidos.
      cierraAlTocarFuera={false}
      pie={pie}
    >
      {resultado ? (
        <>
          <AvisoBanca
            tono={yaCargado ? 'info' : 'success'}
            icono={yaCargado ? 'info-outline' : 'check-circle'}
            titulo={yaCargado ? 'Este extracto ya estaba cargado' : 'Extracto importado'}
            texto={
              yaCargado
                ? mensajeResultado
                  || 'El fichero ya se había subido antes, así que no se ha vuelto a procesar. Abajo tienes el resumen de aquella carga.'
                : `Se han guardado ${Number(resumen?.movimientosNuevos) || 0} movimiento(s) nuevo(s) de ${Number(resumen?.movimientosLeidos) || 0} leído(s).`
            }
            accessibilityLiveRegion="polite"
          />
          <View style={styles.detalle}>
            <CargaExtractoDetalle
              carga={resumen}
              formatos={formatos}
              onCargaActualizada={(carga) => {
                setResumen(carga);
                // Refresca listados del padre sin toast de importación.
                onImportado(carga, true);
              }}
            />
          </View>
        </>
      ) : (
        <>
          {esWeb ? (
            <div
              {...dropHandlers}
              role="button"
              tabIndex={enviando ? -1 : 0}
              aria-disabled={enviando}
              aria-label={
                fichero
                  ? `Extracto elegido: ${fichero.name}. Pulsa para cambiarlo`
                  : 'Elegir el fichero del extracto'
              }
              style={zonaDropWebStyle(arrastrando, enviando)}
            >
              <MaterialIcons
                name={fichero ? 'insert-drive-file' : 'file-upload'}
                size={32}
                color={arrastrando ? colors.accent : colors.textSecondary}
              />
              <Text style={styles.zonaTitulo}>
                {fichero
                  ? fichero.name
                  : arrastrando
                    ? 'Suelta aquí el extracto'
                    : 'Arrastra el extracto o pulsa para elegirlo'}
              </Text>
              <Text style={styles.zonaPista}>
                {fichero
                  ? `${tamanoLegible(fichero.size)} · pulsa para cambiarlo`
                  : `${extensiones.join(', ')} · máximo 10 MB`}
              </Text>
            </div>
          ) : (
            <View style={styles.zonaNoWeb}>
              <MaterialIcons name="desktop-windows" size={28} color={colors.textSecondary} />
              <Text style={styles.zonaPista}>
                La subida de extractos solo está disponible en la versión web. Los movimientos
                ya importados sí se pueden consultar aquí.
              </Text>
            </View>
          )}

          <SelectorDesplegable
            label="Formato del extracto"
            icono="description"
            tituloLista="Formato"
            iconoLista="description"
            placeholder="Detectar por la extensión"
            opciones={opcionesFormato}
            valorId={formatoClave}
            onSeleccionar={setFormatoClave}
            loading={formatosCargando}
            disabled={enviando}
            vacioTexto="El servidor no ha devuelto ningún formato de extracto."
          />

          <View style={styles.campo}>
            <Campo
              etiqueta={`IBAN de la cuenta ${ibanObligatorio ? '*' : '(opcional)'}`}
              value={ibanTexto}
              onChangeText={setIbanTexto}
              placeholder="ES00 0000 0000 0000 0000 0000"
              autoCapitalize="characters"
              autoCorrect={false}
              editable={!enviando}
            />
            <Text style={styles.campoPista}>
              {ibanObligatorio
                ? 'Este formato no identifica la cuenta: indica a qué IBAN pertenecen los movimientos.'
                : 'En los ficheros Norma 43 la cuenta viene dentro. Si lo rellenas se usa como comprobación: si no coincide, no se importa.'}
            </Text>
          </View>

          {fase === 'solapamiento' ? (
            <AvisoBanca
              tono="warning"
              icono="warning-amber"
              titulo="Este extracto pisa un periodo ya cargado"
              texto={`La cuenta ya tiene ${totalSolapado} movimiento(s) guardado(s) en las fechas que cubre el fichero. No se ha importado nada todavía.`}
              accessibilityLiveRegion="polite"
            >
              {solapamientos.map((s, idx) => (
                <View key={`${s.cuentaRef || s.iban || 'cuenta'}-${idx}`} style={styles.solapamientoBloque}>
                  <Text style={styles.solapamientoCuenta}>{ibanLegible(s.iban || s.cuentaRef)}</Text>
                  <Text style={styles.solapamientoDetalle}>
                    Periodo del extracto: {formatFecha(s.desde)} – {formatFecha(s.hasta)} ·{' '}
                    {Number(s.movimientosExistentes) || 0} movimiento(s) ya guardado(s)
                  </Text>
                  {(s.cargas || []).map((carga, i) => (
                    <Text key={`${carga.hashFichero || 'carga'}-${i}`} style={styles.solapamientoCarga}>
                      · {String(carga.nombreFichero || '').trim() || 'Carga anterior sin nombre'} —{' '}
                      {Number(carga.movimientos) || 0} movimiento(s)
                    </Text>
                  ))}
                </View>
              ))}
              <Text style={styles.solapamientoAdvertencia}>
                Si confirmas, el extracto se importará igualmente. Los apuntes idénticos ya
                guardados no se repiten, pero los apuntes repetidos del mismo día (mismo importe
                y misma fecha) pueden quedar duplicados, porque cada fichero los numera a su
                manera. Confirma solo si sabes que el periodo anterior estaba incompleto.
              </Text>
            </AvisoBanca>
          ) : null}

          {errorImport ? (
            <AvisoBanca
              tono="danger"
              icono="error-outline"
              titulo={errorImport.titulo}
              texto={errorImport.mensaje}
              accessibilityLiveRegion="assertive"
            />
          ) : null}

          {enviando ? (
            <View style={styles.progreso} accessibilityLiveRegion="polite">
              <ActivityIndicator size="small" color={statusColors.info.text} />
              <Text style={styles.progresoTexto}>
                Procesando el extracto… con varios miles de movimientos puede tardar un par de
                minutos. No cierres la ventana ni vuelvas a enviarlo.
              </Text>
            </View>
          ) : null}
        </>
      )}
    </Ventana>
  );
}

const styles = StyleSheet.create({
  /** El detalle trae su propio marco; aquí solo le damos altura para que no se quede en 0. */
  detalle: { height: 420 },
  zonaTitulo: {
    fontFamily: fontFamily.semibold,
    fontSize: fontSizes[14],
    fontWeight: '600',
    color: colors.textPrimary,
    textAlign: 'center',
  },
  zonaPista: { fontSize: fontSizes[13], color: colors.textSecondary, textAlign: 'center', lineHeight: 19 },
  zonaNoWeb: {
    alignItems: 'center',
    gap: SPACING.sm,
    padding: SPACING.xl,
    borderRadius: radius.md,
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: colors.borderStrong,
    backgroundColor: colors.bg,
  },
  campo: { gap: SPACING.xs },
  campoPista: { fontSize: fontSizes[12], color: colors.textSecondary, lineHeight: 18 },
  solapamientoBloque: {
    gap: SPACING.xs,
    padding: SPACING.md,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
  },
  solapamientoCuenta: {
    fontFamily: fontFamily.semibold,
    fontSize: fontSizes[13],
    fontWeight: '700',
    color: colors.textStrong,
    letterSpacing: 0.3,
    fontVariant: ['tabular-nums'],
  },
  solapamientoDetalle: { fontSize: fontSizes[13], color: colors.textPrimary, lineHeight: 19 },
  solapamientoCarga: { fontSize: fontSizes[13], color: colors.textSecondary, lineHeight: 19 },
  solapamientoAdvertencia: {
    fontSize: fontSizes[13],
    color: statusColors.warning.text,
    lineHeight: 19,
    fontWeight: '500',
  },
  progreso: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    padding: SPACING.md,
    borderRadius: radius.md,
    backgroundColor: statusColors.info.bg,
  },
  progresoTexto: { flex: 1, fontSize: fontSizes[13], color: statusColors.info.text, lineHeight: 19 },
});
