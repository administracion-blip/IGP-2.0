import { View, Text, ScrollView, TouchableOpacity, TextInput, Pressable, ActivityIndicator } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { InputFecha } from '../../InputFecha';
import { styles } from './estilos';
import type { ControlExcepcionesModel } from '../../../hooks/useControlExcepciones';
export function FiltrosExcepciones({ model }: { model: ControlExcepcionesModel }) {
  const {
    localesOpen, usuariosOpen, fechaDesdeInput, setFechaDesdeInput, fechaHastaInput, setFechaHastaInput,
    loading, filtroLocales, setFiltroLocales, agoraCodeToNombre, localesOrdenados, toggleLocal,
    setUsuariosOpen, setLocalesOpen, filtroUsuarios, usuariosUnicos, usuariosUnicosFiltrados,
    usuariosSearch, setUsuariosSearch, toggleUsuario, seleccionarTodosUsuarios, onConsultar, onRecargar,
    agrupar, setAgrupar, setCurrentPage, setCurrentPageGrupos, incluirConsumo, setIncluirConsumo,
    puedeExportar, rowsVisibles, setDownloadMenuOpen
  } = model;
  return (
      <View style={[styles.queryBlock, (localesOpen || usuariosOpen) && styles.queryBlockElevated]}>
        <Text style={styles.queryBlockTitle}>Consulta</Text>
        <View style={[styles.queryRow, styles.queryRowFilters]}>
          <View style={styles.dateWrap}>
            <Text style={styles.dateLabel}>Desde</Text>
            <InputFecha
              valueIso={fechaDesdeInput}
              onChangeIso={setFechaDesdeInput}
              placeholder="dd/mm/aaaa"
              style={styles.dateInput}
              editable={!loading}
            />
          </View>
          <View style={styles.dateWrap}>
            <Text style={styles.dateLabel}>Hasta</Text>
            <InputFecha
              valueIso={fechaHastaInput}
              onChangeIso={setFechaHastaInput}
              placeholder="dd/mm/aaaa"
              style={styles.dateInput}
              editable={!loading}
            />
          </View>

          <View style={styles.dateWrap}>
            <Text style={styles.dateLabel}>Locales</Text>
            <View style={[styles.builderDropdownWrap, localesOpen && styles.builderDropdownWrapOpen]}>
              <TouchableOpacity
                style={styles.builderDropdownTrigger}
                onPress={() => {
                  setUsuariosOpen(false);
                  setLocalesOpen((v) => !v);
                }}
                disabled={loading}
              >
                <Text style={styles.builderDropdownText} numberOfLines={1}>
                  {filtroLocales.length === 0
                    ? 'Todos'
                    : filtroLocales.length === 1
                      ? (agoraCodeToNombre[filtroLocales[0]] ?? filtroLocales[0])
                      : `${filtroLocales.length} locales`}
                </Text>
                <MaterialIcons name={localesOpen ? 'expand-less' : 'expand-more'} size={18} color="#64748b" />
              </TouchableOpacity>
              {localesOpen && (
                <>
                  <Pressable style={styles.ddOverlay} onPress={() => setLocalesOpen(false)} />
                  <View style={styles.builderDropdownList}>
                    <TouchableOpacity
                      style={[styles.builderDropdownOption, styles.builderDropdownOptionCompact, filtroLocales.length === 0 && styles.builderDropdownOptionSelected]}
                      onPress={() => setFiltroLocales([])}
                    >
                      <Text style={[styles.builderDropdownOptionText, styles.builderDropdownOptionTextCompact, filtroLocales.length === 0 && styles.builderDropdownOptionTextSelected]}>
                        Todos
                      </Text>
                      {filtroLocales.length === 0 ? <MaterialIcons name="check" size={14} color="#0ea5e9" /> : null}
                    </TouchableOpacity>
                    <View style={styles.ddDivider} />
                    <ScrollView style={styles.builderDropdownScrollCompact} nestedScrollEnabled>
                      {localesOrdenados.map((loc) => {
                        const code = String(loc.agoraCode ?? loc.AgoraCode ?? '').trim();
                        if (!code) return null;
                        const nombre = String(loc.nombre ?? loc.Nombre ?? code).trim();
                        const selected = filtroLocales.includes(code);
                        return (
                          <TouchableOpacity
                            key={code}
                            style={[styles.builderDropdownOption, styles.builderDropdownOptionCompact, styles.builderDropdownOptionWithCheck, selected && styles.builderDropdownOptionSelected]}
                            onPress={() => toggleLocal(code)}
                          >
                            <View style={styles.ddCheckboxCompact}>
                              {selected ? <MaterialIcons name="check-box" size={14} color="#0ea5e9" /> : <MaterialIcons name="check-box-outline-blank" size={14} color="#cbd5e1" />}
                            </View>
                            <Text style={[styles.builderDropdownOptionText, styles.builderDropdownOptionTextCompact, selected && styles.builderDropdownOptionTextSelected]} numberOfLines={1}>
                              {nombre}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </ScrollView>
                  </View>
                </>
              )}
            </View>
          </View>

          <View style={styles.dateWrap}>
            <Text style={styles.dateLabel}>Usuario</Text>
            <View style={[styles.builderDropdownWrap, usuariosOpen && styles.builderDropdownWrapOpen]}>
              <TouchableOpacity
                style={[styles.builderDropdownTrigger, { minWidth: 220 }]}
                onPress={() => {
                  setLocalesOpen(false);
                  setUsuariosOpen((v) => !v);
                }}
                disabled={loading || usuariosUnicos.length === 0}
              >
                <Text style={styles.builderDropdownText} numberOfLines={1}>
                  {filtroUsuarios.size === 0
                    ? 'Todos'
                    : filtroUsuarios.size === 1
                      ? (usuariosUnicos.find(([id]) => filtroUsuarios.has(id))?.[1] ?? '1 usuario')
                      : `${filtroUsuarios.size} usuarios`}
                </Text>
                <MaterialIcons name={usuariosOpen ? 'expand-less' : 'expand-more'} size={18} color="#64748b" />
              </TouchableOpacity>
              {usuariosOpen && (
                <>
                  <Pressable style={styles.ddOverlay} onPress={() => setUsuariosOpen(false)} />
                  <View style={[styles.builderDropdownList, { minWidth: 280 }]}>
                    <View style={styles.ddSearchWrap}>
                      <MaterialIcons name="search" size={13} color="#94a3b8" />
                      <TextInput
                        style={[styles.ddSearchInput, styles.ddSearchInputCompact]}
                        placeholder="Buscar usuario…"
                        value={usuariosSearch}
                        onChangeText={setUsuariosSearch}
                        placeholderTextColor="#94a3b8"
                        autoFocus
                      />
                      {usuariosSearch.length > 0 && (
                        <TouchableOpacity onPress={() => setUsuariosSearch('')}>
                          <MaterialIcons name="close" size={13} color="#94a3b8" />
                        </TouchableOpacity>
                      )}
                    </View>
                    <View style={styles.ddDivider} />
                    <TouchableOpacity
                      style={[styles.builderDropdownOption, styles.builderDropdownOptionCompact, filtroUsuarios.size === 0 && styles.builderDropdownOptionSelected]}
                      onPress={seleccionarTodosUsuarios}
                    >
                      <Text style={[styles.builderDropdownOptionText, styles.builderDropdownOptionTextCompact, filtroUsuarios.size === 0 && styles.builderDropdownOptionTextSelected]}>
                        Todos
                      </Text>
                      {filtroUsuarios.size === 0 ? <MaterialIcons name="check" size={14} color="#0ea5e9" /> : null}
                    </TouchableOpacity>
                    <View style={styles.ddDivider} />
                    <ScrollView style={styles.builderDropdownScrollCompact} nestedScrollEnabled keyboardShouldPersistTaps="handled">
                      {usuariosUnicosFiltrados.length === 0 ? (
                        <View style={styles.ddEmptyWrap}>
                          <Text style={styles.ddEmptyText}>
                            {usuariosUnicos.length === 0 ? 'No hay usuarios en el resultado' : 'Sin coincidencias'}
                          </Text>
                        </View>
                      ) : (
                        usuariosUnicosFiltrados.map(([id, nombre]) => {
                          const selected = filtroUsuarios.has(id);
                          return (
                            <TouchableOpacity
                              key={id}
                              style={[styles.builderDropdownOption, styles.builderDropdownOptionCompact, styles.builderDropdownOptionWithCheck, selected && styles.builderDropdownOptionSelected]}
                              onPress={() => toggleUsuario(id)}
                            >
                              <View style={styles.ddCheckboxCompact}>
                                {selected ? <MaterialIcons name="check-box" size={14} color="#0ea5e9" /> : <MaterialIcons name="check-box-outline-blank" size={14} color="#cbd5e1" />}
                              </View>
                              <Text style={[styles.builderDropdownOptionText, styles.builderDropdownOptionTextCompact, selected && styles.builderDropdownOptionTextSelected]} numberOfLines={1}>
                                {nombre}
                              </Text>
                            </TouchableOpacity>
                          );
                        })
                      )}
                    </ScrollView>
                  </View>
                </>
              )}
            </View>
          </View>
          {filtroUsuarios.size > 0 && (
            <TouchableOpacity
              style={styles.toolbarBtn}
              onPress={seleccionarTodosUsuarios}
            >
              <MaterialIcons name="filter-alt-off" size={14} color="#64748b" />
              <Text style={styles.toolbarBtnText}>Quitar filtro usuarios</Text>
            </TouchableOpacity>
          )}
        </View>

        {/* Segunda fila del bloque de consulta: botones */}
        <View style={[styles.queryRow, styles.queryRowActions, { marginTop: 8 }]}>
          <TouchableOpacity
            style={[styles.toolbarBtnPrimary, loading && styles.toolbarBtnDisabled]}
            onPress={onConsultar}
            disabled={loading}
          >
            {loading ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <MaterialIcons name="search" size={16} color="#fff" />
            )}
            <Text style={styles.toolbarBtnPrimaryText}>Consultar</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.toolbarBtn, loading && styles.toolbarBtnDisabled]}
            onPress={onRecargar}
            disabled={loading}
          >
            <MaterialIcons name="refresh" size={16} color="#64748b" />
            <Text style={styles.toolbarBtnText}>Recargar</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.toolbarBtn, agrupar && styles.toolbarBtnActive, loading && styles.toolbarBtnDisabled]}
            onPress={() => { setAgrupar((v) => !v); setCurrentPage(1); setCurrentPageGrupos(1); }}
            disabled={loading}
          >
            <MaterialIcons name="group-work" size={16} color={agrupar ? '#0369a1' : '#64748b'} />
            <Text style={[styles.toolbarBtnText, agrupar && styles.toolbarBtnTextActive]}>
              {agrupar ? 'Agrupado' : 'Agrupar'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.consumoCheckRow, loading && styles.toolbarBtnDisabled]}
            onPress={() => {
              setIncluirConsumo((v) => !v);
              setCurrentPage(1);
              setCurrentPageGrupos(1);
            }}
            disabled={loading}
          >
            <MaterialIcons
              name={incluirConsumo ? 'check-box' : 'check-box-outline-blank'}
              size={18}
              color={incluirConsumo ? '#0ea5e9' : '#94a3b8'}
            />
            <Text style={[styles.consumoCheckText, incluirConsumo && styles.consumoCheckTextActive]}>
              Incluir consumo
            </Text>
          </TouchableOpacity>

          {puedeExportar && (
            <TouchableOpacity
              style={[styles.toolbarBtn, (rowsVisibles.length === 0 || loading) && styles.toolbarBtnDisabled]}
              onPress={() => setDownloadMenuOpen(true)}
              disabled={rowsVisibles.length === 0 || loading}
            >
              <MaterialIcons name="file-download" size={16} color="#64748b" />
              <Text style={styles.toolbarBtnText}>Descarga</Text>
              <MaterialIcons name="expand-more" size={14} color="#64748b" />
            </TouchableOpacity>
          )}
        </View>
      </View>
  );
}
