import type { Ref } from 'react';
import { View, Text, ScrollView, TouchableOpacity, TextInput, Pressable, StyleSheet, Platform, Modal } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useBreakpoint } from '../../../hooks/useBreakpoint';
import { InputFecha } from '../../InputFecha';
import { Tarjeta } from '../../ui/Tarjeta';
import { Boton } from '../../ui/Boton';
import { KpisExcepciones } from './KpisExcepciones';
import type { ControlExcepcionesModel } from '../../../hooks/useControlExcepciones';
import { colors, fontSizes, radius, shadow, SPACING, MIN_TOUCH } from '../../../constants/theme';
import { formatBusinessDayLabel } from './modelo';

export function FiltrosExcepciones({
  model,
  hojaAbierta,
  onHoja,
  refDesde,
}: {
  model: ControlExcepcionesModel;
  hojaAbierta: boolean;
  onHoja: (abierta: boolean) => void;
  refDesde: Ref<View>;
}) {
  const { isPhone } = useBreakpoint();
  const insets = useSafeAreaInsets();
  const hoja = hojaAbierta;
  const setHoja = onHoja;
  const {
    localesOpen, usuariosOpen, fechaDesdeInput, setFechaDesdeInput, fechaHastaInput, setFechaHastaInput,
    loading, filtroLocales, setFiltroLocales, agoraCodeToNombre, localesOrdenados, toggleLocal,
    setUsuariosOpen, setLocalesOpen, filtroUsuarios, usuariosUnicos, usuariosUnicosFiltrados,
    usuariosSearch, setUsuariosSearch, toggleUsuario, seleccionarTodosUsuarios, onConsultar, onRecargar,
    incluirConsumo, setIncluirConsumo, setCurrentPage, setCurrentPageGrupos,
    filtroBusquedaInput, setFiltroBusquedaInput,
  } = model;
  const abierto = localesOpen || usuariosOpen;
  const resumenFechas = resumenRango(fechaDesdeInput, fechaHastaInput);
  const resumenLocales = filtroLocales.length === 0
    ? 'Todos los locales'
    : filtroLocales.length === 1
      ? (agoraCodeToNombre[filtroLocales[0]] ?? filtroLocales[0])
      : `${filtroLocales.length} locales`;
  const resumenUsuarios = filtroUsuarios.size === 0
    ? 'Todos los usuarios'
    : filtroUsuarios.size === 1
      ? (usuariosUnicos.find(([id]) => filtroUsuarios.has(id))?.[1] ?? '1 usuario')
      : `${filtroUsuarios.size} usuarios`;

  const campos = (
      <View style={styles.filtros}>
        <View style={styles.campoFecha} ref={refDesde}>
          <Text style={styles.etiqueta}>Desde</Text>
          <InputFecha
            valueIso={fechaDesdeInput}
            onChangeIso={setFechaDesdeInput}
            placeholder="dd/mm/aaaa"
            editable={!loading}
            style={styles.fecha}
          />
        </View>
        <View style={styles.campoFecha}>
          <Text style={styles.etiqueta}>Hasta</Text>
          <InputFecha
            valueIso={fechaHastaInput}
            onChangeIso={setFechaHastaInput}
            placeholder="dd/mm/aaaa"
            editable={!loading}
            style={styles.fecha}
          />
        </View>

        <View style={styles.campoAncho}>
          <Text style={styles.etiqueta}>Locales</Text>
          <View style={styles.chips}>
            {filtroLocales.length === 0 ? (
              <Text style={styles.todos}>Todos</Text>
            ) : (
              filtroLocales.map((code) => (
                <View key={code} style={styles.chip}>
                  <Text style={styles.chipTexto} numberOfLines={1}>
                    {agoraCodeToNombre[code] ?? code}
                  </Text>
                  <Pressable
                    onPress={() => toggleLocal(code)}
                    accessibilityLabel={`Quitar ${agoraCodeToNombre[code] ?? code}`}
                    hitSlop={8}
                    style={styles.chipQuitar}
                  >
                    <MaterialIcons name="close" size={16} color={colors.textSecondary} />
                  </Pressable>
                </View>
              ))
            )}
            <View style={[styles.ancla, localesOpen && styles.anclaAbierta]}>
              <Pressable
                onPress={() => {
                  setUsuariosOpen(false);
                  setLocalesOpen((v) => !v);
                }}
                disabled={loading}
                accessibilityLabel="Añadir local"
                style={styles.anadir}
              >
                <Text style={styles.anadirTexto}>+ Añadir</Text>
              </Pressable>
              {localesOpen ? (
                <>
                  <Pressable style={styles.overlay} onPress={() => setLocalesOpen(false)} />
                  <View style={styles.lista}>
                    <TouchableOpacity
                      style={[styles.opcion, filtroLocales.length === 0 && styles.opcionActiva]}
                      onPress={() => setFiltroLocales([])}
                    >
                      <Text style={[styles.opcionTexto, filtroLocales.length === 0 && styles.opcionTextoActiva]}>Todos</Text>
                      {filtroLocales.length === 0 ? <MaterialIcons name="check" size={16} color={colors.accent} /> : null}
                    </TouchableOpacity>
                    <ScrollView style={styles.listaScroll} nestedScrollEnabled>
                      {localesOrdenados.map((loc) => {
                        const code = String(loc.agoraCode ?? loc.AgoraCode ?? '').trim();
                        if (!code) return null;
                        const nombre = String(loc.nombre ?? loc.Nombre ?? code).trim();
                        const selected = filtroLocales.includes(code);
                        return (
                          <TouchableOpacity
                            key={code}
                            style={[styles.opcion, selected && styles.opcionActiva]}
                            onPress={() => toggleLocal(code)}
                          >
                            <MaterialIcons
                              name={selected ? 'check-box' : 'check-box-outline-blank'}
                              size={18}
                              color={selected ? colors.accent : colors.borderStrong}
                            />
                            <Text style={[styles.opcionTexto, selected && styles.opcionTextoActiva]} numberOfLines={1}>
                              {nombre}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </ScrollView>
                  </View>
                </>
              ) : null}
            </View>
          </View>
        </View>

        <View style={styles.campoAncho}>
          <Text style={styles.etiqueta}>Usuario</Text>
          <View style={styles.usuarioFila}>
            <View style={[styles.ancla, usuariosOpen && styles.anclaAbierta, styles.usuarioAncla]}>
              <Pressable
                style={styles.usuarioTrigger}
                onPress={() => {
                  setLocalesOpen(false);
                  setUsuariosOpen((v) => !v);
                }}
                disabled={loading || usuariosUnicos.length === 0}
                accessibilityLabel="Filtrar por usuario"
              >
                <Text style={styles.usuarioTexto} numberOfLines={1}>
                  {filtroUsuarios.size === 0
                    ? 'Todos'
                    : filtroUsuarios.size === 1
                      ? (usuariosUnicos.find(([id]) => filtroUsuarios.has(id))?.[1] ?? '1 usuario')
                      : `${filtroUsuarios.size} usuarios`}
                </Text>
                <MaterialIcons name={usuariosOpen ? 'expand-less' : 'expand-more'} size={20} color={colors.textSecondary} />
              </Pressable>
              {usuariosOpen ? (
                <>
                  <Pressable style={styles.overlay} onPress={() => setUsuariosOpen(false)} />
                  <View style={[styles.lista, styles.listaUsuario]}>
                    <View style={styles.busqueda}>
                      <MaterialIcons name="search" size={16} color={colors.textMuted} />
                      <TextInput
                        style={styles.busquedaInput}
                        placeholder="Buscar usuario…"
                        value={usuariosSearch}
                        onChangeText={setUsuariosSearch}
                        placeholderTextColor={colors.textMuted}
                        autoFocus
                        accessibilityLabel="Buscar usuario"
                      />
                      {usuariosSearch.length > 0 ? (
                        <Pressable onPress={() => setUsuariosSearch('')} accessibilityLabel="Borrar búsqueda">
                          <MaterialIcons name="close" size={16} color={colors.textMuted} />
                        </Pressable>
                      ) : null}
                    </View>
                    <TouchableOpacity
                      style={[styles.opcion, filtroUsuarios.size === 0 && styles.opcionActiva]}
                      onPress={seleccionarTodosUsuarios}
                    >
                      <Text style={[styles.opcionTexto, filtroUsuarios.size === 0 && styles.opcionTextoActiva]}>Todos</Text>
                      {filtroUsuarios.size === 0 ? <MaterialIcons name="check" size={16} color={colors.accent} /> : null}
                    </TouchableOpacity>
                    <ScrollView style={styles.listaScroll} nestedScrollEnabled keyboardShouldPersistTaps="handled">
                      {usuariosUnicosFiltrados.length === 0 ? (
                        <Text style={styles.vacio}>
                          {usuariosUnicos.length === 0 ? 'No hay usuarios en el resultado' : 'Sin coincidencias'}
                        </Text>
                      ) : (
                        usuariosUnicosFiltrados.map(([id, nombre]) => {
                          const selected = filtroUsuarios.has(id);
                          return (
                            <TouchableOpacity
                              key={id}
                              style={[styles.opcion, selected && styles.opcionActiva]}
                              onPress={() => toggleUsuario(id)}
                            >
                              <MaterialIcons
                                name={selected ? 'check-box' : 'check-box-outline-blank'}
                                size={18}
                                color={selected ? colors.accent : colors.borderStrong}
                              />
                              <Text style={[styles.opcionTexto, selected && styles.opcionTextoActiva]} numberOfLines={1}>
                                {nombre}
                              </Text>
                            </TouchableOpacity>
                          );
                        })
                      )}
                    </ScrollView>
                  </View>
                </>
              ) : null}
            </View>
            {filtroUsuarios.size > 0 ? (
              <Boton titulo="Quitar filtro" variante="texto" onPress={seleccionarTodosUsuarios} />
            ) : null}
          </View>
        </View>

        <View style={styles.acciones}>
        {isPhone ? null : (
          <Boton titulo="Consultar" onPress={onConsultar} disabled={loading} cargando={loading} />
        )}
        <Pressable
          onPress={onRecargar}
          disabled={loading}
          accessibilityLabel="Recargar"
          style={[styles.recargar, loading && styles.off]}
        >
          <MaterialIcons name="refresh" size={22} color={colors.textSecondary} />
        </Pressable>
        <Pressable
          onPress={() => {
            setIncluirConsumo((v) => !v);
            setCurrentPage(1);
            setCurrentPageGrupos(1);
          }}
          disabled={loading}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: incluirConsumo }}
          style={[styles.consumo, loading && styles.off]}
        >
          <MaterialIcons
            name={incluirConsumo ? 'check-box' : 'check-box-outline-blank'}
            size={22}
            color={incluirConsumo ? colors.accent : colors.textMuted}
          />
          <Text style={[styles.consumoTexto, incluirConsumo && styles.consumoActivo]}>Incluir consumo</Text>
        </Pressable>
        </View>
      </View>
  );

  if (isPhone) {
    return (
      <View style={styles.resumenBloque}>
        <Pressable
          onPress={() => setHoja(true)}
          accessibilityRole="button"
          accessibilityLabel="Abrir filtros"
          style={styles.resumen}
        >
          <Text style={styles.resumenTexto}>
            {resumenFechas} · {resumenLocales} · {resumenUsuarios}
          </Text>
          <MaterialIcons name="tune" size={20} color={colors.textSecondary} />
        </Pressable>
        <View style={styles.busquedaLista}>
          <MaterialIcons name="search" size={18} color={colors.textMuted} />
          <TextInput
            style={[styles.busquedaListaInput, styles.busquedaListaMovil]}
            placeholder="Buscar usuario, producto, ticket…"
            value={filtroBusquedaInput}
            onChangeText={setFiltroBusquedaInput}
            placeholderTextColor={colors.textMuted}
            accessibilityLabel="Buscar usuario, producto o ticket"
          />
        </View>
        <Modal visible={hoja} animationType="slide" onRequestClose={() => setHoja(false)}>
          <View style={[styles.hoja, { paddingTop: insets.top + SPACING.sm }]} accessibilityViewIsModal>
            <View style={styles.hojaCabecera}>
              <Text style={styles.hojaTitulo}>Filtros</Text>
              <Pressable onPress={() => setHoja(false)} accessibilityLabel="Cerrar filtros" style={styles.hojaCerrar}>
                <MaterialIcons name="close" size={22} color={colors.textStrong} />
              </Pressable>
            </View>
            <ScrollView contentContainerStyle={styles.hojaCuerpo} keyboardShouldPersistTaps="handled">
              {campos}
            </ScrollView>
            <View style={[styles.hojaPie, { paddingBottom: Math.max(insets.bottom, SPACING.md) }]}>
              <View style={styles.consultarAncho}>
                <Boton
                  titulo="Consultar"
                  onPress={() => { onConsultar(); setHoja(false); }}
                  disabled={loading}
                  cargando={loading}
                  anchoCompleto
                />
              </View>
            </View>
          </View>
        </Modal>
      </View>
    );
  }

  return (
    <Tarjeta style={[styles.tarjeta, abierto && styles.tarjetaAbierta]}>
      {campos}
      <View style={styles.separador} />
      <View style={styles.franja}>
        <KpisExcepciones model={model} denso />
        <View style={styles.busquedaLista}>
          <MaterialIcons name="search" size={18} color={colors.textMuted} />
          <TextInput
            style={[styles.busquedaListaInput, isPhone && styles.busquedaListaMovil]}
            placeholder="Buscar usuario, producto, ticket…"
            value={filtroBusquedaInput}
            onChangeText={setFiltroBusquedaInput}
            placeholderTextColor={colors.textMuted}
            accessibilityLabel="Buscar usuario, producto o ticket"
          />
        </View>
      </View>
    </Tarjeta>
  );
}

function resumenRango(desde: string, hasta: string): string {
  const a = formatBusinessDayLabel(desde);
  const b = formatBusinessDayLabel(hasta);
  if (!desde || a === '—') return 'Elige fechas';
  if (a === b) return a;
  const anioA = a.slice(-4);
  const anioB = b.slice(-4);
  if (anioA === anioB) return `${a.slice(0, 5)} – ${b}`;
  return `${a} – ${b}`;
}

const styles = StyleSheet.create({
  tarjeta: { zIndex: 200, ...(Platform.OS === 'web' ? { overflow: 'visible' as const } : {}) },
  tarjetaAbierta: { zIndex: 1000, ...(Platform.OS === 'web' ? { isolation: 'isolate' as const } : {}) },
  filtros: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.md, alignItems: 'flex-end' },
  campoFecha: { width: 260, minWidth: 260, maxWidth: '100%', gap: SPACING.xs },
  fecha: { fontSize: fontSizes[16], minHeight: MIN_TOUCH, paddingHorizontal: SPACING.sm },
  campoAncho: { flexGrow: 1, flexBasis: 240, minWidth: 200, gap: SPACING.xs },
  etiqueta: { fontSize: fontSizes[13], fontWeight: '600', color: colors.textSecondary },
  todos: { fontSize: fontSizes[14], color: colors.textPrimary, minHeight: MIN_TOUCH, textAlignVertical: 'center', lineHeight: MIN_TOUCH },
  chips: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: SPACING.sm },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    backgroundColor: colors.navActive,
    borderRadius: radius.pill,
    paddingLeft: SPACING.sm,
    minHeight: MIN_TOUCH,
  },
  chipTexto: { fontSize: fontSizes[13], color: colors.textPrimary, maxWidth: 160 },
  chipQuitar: { width: MIN_TOUCH, height: MIN_TOUCH, alignItems: 'center', justifyContent: 'center' },
  ancla: { position: 'relative', zIndex: 210 },
  anclaAbierta: { zIndex: 1010 },
  anadir: { minHeight: MIN_TOUCH, justifyContent: 'center', paddingHorizontal: SPACING.sm },
  anadirTexto: { fontSize: fontSizes[14], color: colors.accent, fontWeight: '600' },
  overlay: { position: 'fixed' as 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 1005 },
  lista: {
    position: 'absolute',
    top: '100%',
    left: 0,
    marginTop: 4,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    minWidth: 240,
    zIndex: 1010,
    ...shadow.card,
  },
  listaUsuario: { minWidth: 280 },
  listaScroll: { maxHeight: 240 },
  opcion: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.sm,
    minHeight: MIN_TOUCH,
  },
  opcionActiva: { backgroundColor: colors.accentMuted },
  opcionTexto: { flex: 1, fontSize: fontSizes[14], color: colors.textPrimary },
  opcionTextoActiva: { color: colors.accentPressed, fontWeight: '600' },
  vacio: { fontSize: fontSizes[13], color: colors.textMuted, padding: SPACING.sm },
  usuarioFila: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, flexWrap: 'wrap' },
  usuarioAncla: { flexGrow: 1, minWidth: 220 },
  usuarioTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    minHeight: MIN_TOUCH,
    paddingHorizontal: SPACING.sm,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
  },
  usuarioTexto: { flex: 1, fontSize: fontSizes[14], color: colors.textPrimary },
  busqueda: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    minHeight: MIN_TOUCH,
  },
  busquedaInput: {
    flex: 1,
    fontSize: fontSizes[16],
    color: colors.textPrimary,
    minHeight: 32,
    ...(Platform.OS === 'web' ? { outlineStyle: 'none' as unknown as 'solid' } : {}),
  },
  acciones: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, flexWrap: 'wrap' },
  separador: { height: 1, backgroundColor: colors.border, marginVertical: SPACING.md },
  franja: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: SPACING.sm },
  busquedaLista: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    flexGrow: 1,
    flexBasis: 220,
    minWidth: 200,
    minHeight: MIN_TOUCH,
    paddingHorizontal: SPACING.sm,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    backgroundColor: colors.bg,
  },
  busquedaListaInput: {
    flex: 1,
    fontSize: fontSizes[14],
    color: colors.textPrimary,
    minHeight: MIN_TOUCH,
    ...(Platform.OS === 'web' ? { outlineStyle: 'none' as unknown as 'solid' } : {}),
  },
  busquedaListaMovil: { fontSize: fontSizes[16] },
  resumenBloque: { gap: SPACING.sm },
  resumen: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    minHeight: MIN_TOUCH,
    paddingHorizontal: SPACING.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
  },
  resumenTexto: { flex: 1, fontSize: fontSizes[14], color: colors.textPrimary },
  hoja: { flex: 1, backgroundColor: colors.bg },
  hojaCabecera: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.md,
    minHeight: MIN_TOUCH,
  },
  hojaTitulo: { fontSize: fontSizes[18], fontWeight: '700', color: colors.textStrong },
  hojaCerrar: { width: MIN_TOUCH, height: MIN_TOUCH, alignItems: 'center', justifyContent: 'center' },
  hojaCuerpo: { padding: SPACING.md, paddingBottom: SPACING.xl },
  hojaPie: {
    paddingHorizontal: SPACING.md,
    paddingTop: SPACING.sm,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  consultarAncho: { width: '100%' },
  recargar: {
    width: MIN_TOUCH,
    height: MIN_TOUCH,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.md,
  },
  consumo: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs, minHeight: MIN_TOUCH, paddingHorizontal: SPACING.sm },
  consumoTexto: { fontSize: fontSizes[14], color: colors.textSecondary },
  consumoActivo: { color: colors.accentPressed, fontWeight: '600' },
  off: { opacity: 0.5 },
});
