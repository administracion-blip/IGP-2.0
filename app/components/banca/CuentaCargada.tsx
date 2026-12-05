/**
 * Una cuenta del extracto dentro del detalle de una carga: IBAN, empresa, periodo,
 * saldos, contadores, descuadres y, si está pendiente, el aviso con el formulario
 * para asignarla a una empresa.
 * El estado y las llamadas son los de siempre; aquí solo cambia la presentación.
 */

import { useCallback, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { colors, fontFamily, fontSizes, radius, typography, MIN_TOUCH, SPACING } from '../../constants/theme';
import { apiFetch } from '../../utils/api';
import { formatFecha } from '../../utils/formatFecha';
import { formatMoneda } from '../../utils/facturacion';
import {
  bancoDesdeIban,
  etiquetaDescuadre,
  ibanLegible,
  mensajeError,
  urlAsignarCuentaCarga,
  valorDescuadre,
} from '../../lib/banca';
import { SelectorDesplegable, type OpcionDesplegable } from '../SelectorDesplegable';
import { Boton } from '../ui/Boton';
import { Campo } from '../ui/Campo';
import { Etiqueta } from '../ui/Etiqueta';
import { AvisoBanca } from './AvisoBanca';
import { Contador, Dato } from './PiezasDetalleCarga';
import type { CargaExtracto, CuentaCarga } from '../../types/banca';

export type ResumenAsignacionCuenta = {
  movimientosAsignados: number;
  empresaNombre: string;
};

type RespuestaAsignar = {
  ok?: boolean;
  movimientosAsignados?: number;
  fichero?: CargaExtracto;
  error?: string;
};

/** Igual que la importación: el alta de cuenta también toca todos los movimientos. */
const TIMEOUT_ASIGNAR_MS = 300_000;

/** El abort del timeout llega como DOMException sin mensaje útil para el usuario. */
function esAborto(e: unknown): boolean {
  return Boolean(e && typeof e === 'object' && (e as { name?: unknown }).name === 'AbortError');
}

function nombreEmpresaItem(item: Record<string, unknown>): string {
  const candidatos = [item.Nombre, item.nombre, item.Alias, item.alias];
  for (const c of candidatos) {
    const texto = String(c ?? '').trim();
    if (texto) return texto;
  }
  return '';
}

export function CuentaCargada({
  cuenta,
  compacta,
  hashFichero,
  puedeAsignar,
  onCargaActualizada,
}: {
  cuenta: CuentaCarga;
  compacta: boolean;
  hashFichero: string;
  puedeAsignar: boolean;
  onCargaActualizada?: (carga: CargaExtracto, resumen: ResumenAsignacionCuenta) => void;
}) {
  const descuadres = cuenta.descuadres || [];
  const rango =
    cuenta.fechaDesde || cuenta.fechaHasta
      ? `${formatFecha(cuenta.fechaDesde)} – ${formatFecha(cuenta.fechaHasta)}`
      : '—';
  const iban = String(cuenta.iban || cuenta.cuentaRef || '').trim();

  const [formAbierto, setFormAbierto] = useState(false);
  const [empresaId, setEmpresaId] = useState('');
  const [bancoNombre, setBancoNombre] = useState('');
  const [notas, setNotas] = useState('');
  const [predeterminada, setPredeterminada] = useState(false);
  const [opcionesEmpresa, setOpcionesEmpresa] = useState<OpcionDesplegable[]>([]);
  const [empresasCargando, setEmpresasCargando] = useState(false);
  const [empresasError, setEmpresasError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [errorForm, setErrorForm] = useState<string | null>(null);

  const enviandoRef = useRef(false);
  const secuenciaRef = useRef(0);
  const empresasCargadasRef = useRef(false);

  const cargarEmpresas = useCallback(async () => {
    if (empresasCargadasRef.current && opcionesEmpresa.length > 0) return;
    const secuencia = ++secuenciaRef.current;
    setEmpresasCargando(true);
    setEmpresasError(null);
    try {
      const res = await apiFetch('/api/empresas');
      const data = await res.json().catch(() => ({}));
      if (secuencia !== secuenciaRef.current) return;
      if (!res.ok) {
        setEmpresasError(data?.error || 'No se han podido cargar las empresas');
        return;
      }
      const lista = Array.isArray(data.empresas) ? (data.empresas as Record<string, unknown>[]) : [];
      const opciones = lista
        .map((item) => {
          const id = String(item.id_empresa ?? '').trim();
          const titulo = nombreEmpresaItem(item);
          return id && titulo ? { id, titulo } : null;
        })
        .filter((o): o is OpcionDesplegable => Boolean(o))
        .sort((a, b) => a.titulo.localeCompare(b.titulo, 'es'));
      setOpcionesEmpresa(opciones);
      empresasCargadasRef.current = true;
    } catch (e) {
      if (secuencia !== secuenciaRef.current) return;
      setEmpresasError(mensajeError(e, 'No se han podido cargar las empresas'));
    } finally {
      if (secuencia === secuenciaRef.current) setEmpresasCargando(false);
    }
  }, [opcionesEmpresa.length]);

  const abrirFormulario = useCallback(() => {
    setErrorForm(null);
    setEmpresaId('');
    setBancoNombre(bancoDesdeIban(iban).nombre);
    setNotas('');
    setPredeterminada(false);
    setFormAbierto(true);
    void cargarEmpresas();
  }, [cargarEmpresas, iban]);

  const cancelarFormulario = useCallback(() => {
    if (enviandoRef.current) return;
    setFormAbierto(false);
    setErrorForm(null);
  }, []);

  const confirmarAsignacion = useCallback(async () => {
    if (enviandoRef.current) return;
    const hash = hashFichero.trim();
    if (!hash) {
      setErrorForm('Falta el identificador de la carga.');
      return;
    }
    if (!empresaId.trim()) {
      setErrorForm('Selecciona la empresa a la que pertenece la cuenta.');
      return;
    }
    if (!iban) {
      setErrorForm('El extracto no trae un IBAN utilizable.');
      return;
    }

    enviandoRef.current = true;
    const secuencia = ++secuenciaRef.current;
    setEnviando(true);
    setErrorForm(null);
    try {
      // El alta recorre y actualiza todos los movimientos huérfanos de la cuenta:
      // con extractos grandes pasa del timeout por defecto de `apiFetch`.
      const res = await apiFetch(urlAsignarCuentaCarga(hash), {
        method: 'POST',
        timeoutMs: TIMEOUT_ASIGNAR_MS,
        body: JSON.stringify({
          empresaId: empresaId.trim(),
          iban,
          bancoNombre: bancoNombre.trim(),
          notas: notas.trim(),
          predeterminada,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as RespuestaAsignar;
      if (secuencia !== secuenciaRef.current) return;
      if (!res.ok || !data.fichero) {
        setErrorForm(data.error || 'No se ha podido asignar la cuenta');
        return;
      }
      const empresaNombre =
        opcionesEmpresa.find((o) => o.id === empresaId.trim())?.titulo || empresaId.trim();
      onCargaActualizada?.(data.fichero, {
        movimientosAsignados: Number(data.movimientosAsignados) || 0,
        empresaNombre,
      });
      setFormAbierto(false);
    } catch (e) {
      if (secuencia !== secuenciaRef.current) return;
      setErrorForm(
        esAborto(e)
          ? 'La asignación está tardando más de lo esperado. Puede que haya terminado en el servidor: recarga las cargas antes de reintentar.'
          : mensajeError(e, 'No se ha podido asignar la cuenta'),
      );
    } finally {
      enviandoRef.current = false;
      if (secuencia === secuenciaRef.current) setEnviando(false);
    }
  }, [
    bancoNombre,
    empresaId,
    hashFichero,
    iban,
    notas,
    onCargaActualizada,
    opcionesEmpresa,
    predeterminada,
  ]);

  return (
    <View style={[styles.cuenta, cuenta.pendienteAsignar && styles.cuentaPendiente]}>
      <View style={styles.cuentaCabecera}>
        <MaterialIcons name="account-balance" size={18} color={colors.textSecondary} />
        <Text style={styles.cuentaIban} selectable>
          {ibanLegible(cuenta.iban || cuenta.cuentaRef)}
        </Text>
        {cuenta.ibanValido === false ? <Etiqueta texto="IBAN no válido" tono="danger" legible /> : null}
      </View>

      {cuenta.titular ? <Text style={styles.cuentaTitular}>{cuenta.titular}</Text> : null}

      {cuenta.pendienteAsignar ? (
        <View style={[styles.pendiente, formAbierto && styles.pendienteFormulario]}>
          <AvisoBanca
            tono="warning"
            icono="link-off"
            texto="Esta cuenta no está dada de alta en ninguna empresa. Los movimientos se han guardado, pero quedan sin empresa asociada: da de alta la cuenta en la ficha de la empresa para que aparezcan al filtrar por empresa."
          >
            {puedeAsignar && !formAbierto ? (
              <View style={styles.accionAviso}>
                <Boton
                  titulo="Asignar"
                  onPress={abrirFormulario}
                  accessibilityLabel="Asignar cuenta a una empresa"
                  icono={<MaterialIcons name="link" size={18} color={colors.surface} />}
                />
              </View>
            ) : null}
          </AvisoBanca>

          {puedeAsignar && formAbierto ? (
            <View style={styles.formAsignar}>
              <View style={styles.campoForm}>
                <Text style={styles.etiquetaForm}>IBAN</Text>
                <Text style={styles.ibanSoloLectura} selectable>
                  {ibanLegible(iban)}
                </Text>
              </View>

              <View style={styles.campoDesplegable}>
                <SelectorDesplegable
                  label="Empresa"
                  icono="business"
                  tituloLista="Empresa"
                  iconoLista="business"
                  placeholder="Selecciona una empresa"
                  opciones={opcionesEmpresa}
                  valorId={empresaId}
                  onSeleccionar={setEmpresaId}
                  loading={empresasCargando}
                  disabled={enviando}
                  buscador
                  buscadorPlaceholder="Buscar empresa…"
                  vacioTexto={empresasError || 'No hay empresas en el maestro.'}
                />
              </View>

              <Campo
                etiqueta="Banco"
                value={bancoNombre}
                onChangeText={setBancoNombre}
                placeholder="Nombre del banco"
                editable={!enviando}
              />

              <Campo
                etiqueta="Notas"
                value={notas}
                onChangeText={setNotas}
                placeholder="Opcional"
                multiline
                editable={!enviando}
              />

              <Pressable
                style={styles.checkFila}
                onPress={() => setPredeterminada((v) => !v)}
                disabled={enviando}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: predeterminada, disabled: enviando }}
                accessibilityLabel="Cuenta predeterminada"
              >
                <MaterialIcons
                  name={predeterminada ? 'check-box' : 'check-box-outline-blank'}
                  size={24}
                  color={predeterminada ? colors.accent : colors.textSecondary}
                />
                <Text style={styles.checkTexto}>Cuenta predeterminada</Text>
              </Pressable>

              {errorForm || empresasError ? (
                <AvisoBanca
                  tono="danger"
                  icono="error-outline"
                  texto={errorForm || empresasError || ''}
                  accessibilityLiveRegion="polite"
                />
              ) : null}

              <View style={[styles.formAcciones, compacta && styles.formAccionesApiladas]}>
                <View style={styles.btnFormAccion}>
                  <Boton
                    titulo="Cancelar"
                    variante="secundario"
                    onPress={cancelarFormulario}
                    disabled={enviando}
                    accessibilityLabel="Cancelar asignación"
                    anchoCompleto
                  />
                </View>
                <View style={styles.btnFormAccion}>
                  <Boton
                    titulo="Confirmar"
                    onPress={() => void confirmarAsignacion()}
                    cargando={enviando}
                    accessibilityLabel="Confirmar asignación de cuenta"
                    anchoCompleto
                  />
                </View>
              </View>
            </View>
          ) : null}
        </View>
      ) : (
        <Text style={styles.cuentaEmpresa}>
          Empresa: {String(cuenta.empresaNombre || '').trim() || cuenta.empresaId || '—'}
        </Text>
      )}

      <View style={[styles.datosGrid, compacta && styles.datosGridCompacto]}>
        <Dato etiqueta="Periodo" valor={rango} />
        <Dato etiqueta="Saldo inicial" valor={formatMoneda(Number(cuenta.saldoInicial) || 0)} />
        <Dato
          etiqueta="Saldo final"
          valor={cuenta.saldoFinal == null ? '—' : formatMoneda(Number(cuenta.saldoFinal) || 0)}
        />
      </View>

      <View style={styles.contadoresFila}>
        <Contador etiqueta="Movimientos" valor={Number(cuenta.movimientos) || 0} />
        <Contador etiqueta="Nuevos" valor={Number(cuenta.nuevos) || 0} tono="success" />
        <Contador etiqueta="Ya existían" valor={Number(cuenta.duplicados) || 0} tono="neutral" />
      </View>

      {descuadres.length > 0 ? (
        <AvisoBanca
          tono="danger"
          icono="rule"
          titulo={`Descuadre contable (${descuadres.length})`}
          texto="Lo que suman los movimientos no coincide con lo que declara el banco. Revisa el extracto antes de dar los datos por buenos."
        >
          {descuadres.map((descuadre) => (
            <View key={descuadre.campo} style={styles.descuadreFila}>
              <Text style={styles.descuadreCampo}>{etiquetaDescuadre(descuadre.campo)}</Text>
              <Text style={styles.descuadreValor}>
                Banco: {valorDescuadre(descuadre, 'declarado')}
              </Text>
              <Text style={styles.descuadreValor}>
                Calculado: {valorDescuadre(descuadre, 'calculado')}
              </Text>
            </View>
          ))}
        </AvisoBanca>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  cuenta: {
    gap: SPACING.md,
    padding: SPACING.lg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    position: 'relative',
    zIndex: 1,
  },
  cuentaPendiente: { borderColor: colors.warning },
  cuentaCabecera: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, flexWrap: 'wrap' },
  cuentaIban: {
    fontFamily: fontFamily.semibold,
    fontSize: fontSizes[14],
    fontWeight: '700',
    color: colors.textStrong,
    letterSpacing: 0.3,
    fontVariant: ['tabular-nums'],
  },
  cuentaTitular: { fontSize: fontSizes[13], color: colors.textPrimary },
  cuentaEmpresa: { fontSize: fontSizes[13], color: colors.textPrimary, fontWeight: '500' },
  pendiente: { gap: SPACING.md },
  pendienteFormulario: {
    position: 'relative',
    zIndex: 20,
    ...(Platform.OS === 'web' ? {} : { elevation: 8 }),
  },
  accionAviso: { alignSelf: 'flex-start' },
  formAsignar: { gap: SPACING.md, position: 'relative', zIndex: 21 },
  campoForm: { gap: SPACING.xs },
  campoDesplegable: {
    position: 'relative',
    zIndex: 30,
    ...(Platform.OS === 'web' ? {} : { elevation: 10 }),
  },
  etiquetaForm: { ...typography.etiqueta },
  ibanSoloLectura: {
    fontFamily: fontFamily.semibold,
    fontSize: fontSizes[14],
    fontWeight: '700',
    color: colors.textStrong,
    letterSpacing: 0.3,
    fontVariant: ['tabular-nums'],
  },
  checkFila: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    alignSelf: 'flex-start',
    minHeight: MIN_TOUCH,
  },
  checkTexto: { fontSize: fontSizes[14], color: colors.textPrimary, fontWeight: '500' },
  formAcciones: { flexDirection: 'row', gap: SPACING.sm, justifyContent: 'flex-end' },
  formAccionesApiladas: { flexDirection: 'column' },
  btnFormAccion: { flexGrow: 1, minWidth: 120 },
  datosGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.lg },
  datosGridCompacto: { gap: SPACING.md },
  contadoresFila: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.lg },
  descuadreFila: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm, alignItems: 'center' },
  descuadreCampo: {
    fontFamily: fontFamily.semibold,
    fontSize: fontSizes[13],
    fontWeight: '700',
    color: colors.textStrong,
    minWidth: 160,
  },
  descuadreValor: { fontSize: fontSizes[13], color: colors.textPrimary, fontVariant: ['tabular-nums'] },
});
