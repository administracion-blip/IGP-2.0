import { View, Text, TextInput, TouchableOpacity, ScrollView } from 'react-native';
import { colors } from '../../../constants/theme';
import { useFacturaDetalleModel } from './FacturaDetalleContext';
import { styles } from './facturaDetalleStyles';

export function FacturaDetallePartes() {
  const {
    isWide,
    esVenta,
    emisorSearch,
    emisorNombre,
    setEmisorSearch,
    setShowEmisorDropdown,
    setEmisorId,
    setEmisorNombre,
    setEmisorCif,
    setEmisorDireccion,
    setEmisorCp,
    setEmisorMunicipio,
    setEmisorProvincia,
    setEmisorEmail,
    setEmisorIban,
    setEmisorIbanAlt,
    setShowEmpresaDropdown,
    esEditable,
    showEmisorDropdown,
    emisorFiltradas,
    selectEmisor,
    emisorCif,
    emisorDireccion,
    emisorCp,
    emisorMunicipio,
    emisorProvincia,
    emisorEmail,
    emisorIban,
    empresaSearch,
    empresaNombre,
    setEmpresaSearch,
    setEmpresaId,
    setEmpresaNombre,
    setEmpresaCif,
    setEmpresaDireccion,
    setEmpresaCp,
    setEmpresaMunicipio,
    setEmpresaProvincia,
    setEmpresaEmail,
    setEmpresaIban,
    setEmpresaIbanAlt,
    showEmpresaDropdown,
    empresasFiltradas,
    selectEmpresa,
    empresaId,
    empresaCif,
    empresaDireccion,
    empresaCp,
    empresaMunicipio,
    empresaProvincia,
    empresaEmail,
    empresaIban,
  } = useFacturaDetalleModel();

  return (
    <View style={[styles.empresaRow, !isWide && { flexDirection: 'column' }]}>
      {/* EMISOR (OUT) o Empresa GRUPO PARIPE (IN) */}
      <View style={[styles.section, { flex: 1, zIndex: 110, overflow: 'visible' } as any]}>
        <Text style={styles.sectionTitle}>{esVenta ? 'Emisor *' : 'Empresa *'}</Text>
        {!esVenta ? (
          <Text style={styles.sectionHint}>Solo sociedades con sede GRUPO PARIPE (receptora del gasto)</Text>
        ) : null}
        <View style={styles.empresaSelector}>
          <TextInput
            style={styles.input}
            placeholder={esVenta ? 'Buscar emisor por nombre o CIF…' : 'Buscar empresa por nombre o CIF…'}
            placeholderTextColor={colors.textMuted}
            value={emisorSearch || emisorNombre}
            onChangeText={(t) => {
              setEmisorSearch(t);
              setShowEmisorDropdown(true);
              if (!t) {
                setEmisorId(''); setEmisorNombre(''); setEmisorCif('');
                setEmisorDireccion(''); setEmisorCp(''); setEmisorMunicipio('');
                setEmisorProvincia(''); setEmisorEmail('');
                setEmisorIban(''); setEmisorIbanAlt('');
              }
            }}
            onFocus={() => { setShowEmisorDropdown(true); setShowEmpresaDropdown(false); }}
            editable={esEditable}
          />
          {showEmisorDropdown && emisorFiltradas.length > 0 && (
            <View style={styles.dropdown}>
              <ScrollView style={styles.dropdownScroll} nestedScrollEnabled>
                {emisorFiltradas.slice(0, 20).map((e) => (
                  <TouchableOpacity
                    key={e.id_empresa}
                    style={styles.dropdownItem}
                    onPress={() => selectEmisor(e)}
                  >
                    <Text style={styles.dropdownName}>{e.nombre}</Text>
                    <Text style={styles.dropdownCif}>{e.cif}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
          )}
        </View>
        {emisorNombre ? (
          <View style={styles.empresaInfo}>
            <Text style={styles.empresaInfoText}>{emisorCif} · {emisorDireccion}</Text>
            <Text style={styles.empresaInfoText}>{emisorCp} {emisorMunicipio}, {emisorProvincia}</Text>
            {emisorEmail ? <Text style={styles.empresaInfoText}>{emisorEmail}</Text> : null}
            {emisorIban ? <Text style={styles.empresaInfoText}>IBAN: {emisorIban}</Text> : null}
          </View>
        ) : null}
      </View>

      {/* RECEPTOR (OUT) o Proveedor (IN) */}
      <View style={[styles.section, { flex: 1, zIndex: 100, overflow: 'visible' } as any]}>
        <Text style={styles.sectionTitle}>{esVenta ? 'Receptor *' : 'Proveedor *'}</Text>
        <View style={styles.empresaSelector}>
          <TextInput
            style={styles.input}
            placeholder={esVenta ? 'Buscar receptor por nombre o CIF…' : 'Buscar proveedor por nombre o CIF…'}
            placeholderTextColor={colors.textMuted}
            value={empresaSearch || empresaNombre}
            onChangeText={(t) => {
              setEmpresaSearch(t);
              setShowEmpresaDropdown(true);
              if (!t) {
                setEmpresaId(''); setEmpresaNombre(''); setEmpresaCif('');
                setEmpresaDireccion(''); setEmpresaCp(''); setEmpresaMunicipio('');
                setEmpresaProvincia(''); setEmpresaEmail('');
                setEmpresaIban(''); setEmpresaIbanAlt('');
              }
            }}
            onFocus={() => { setShowEmpresaDropdown(true); setShowEmisorDropdown(false); }}
            editable={esEditable}
          />
          {showEmpresaDropdown && empresasFiltradas.length > 0 && (
            <View style={styles.dropdown}>
              <ScrollView style={styles.dropdownScroll} nestedScrollEnabled>
                {empresasFiltradas.slice(0, 20).map((e) => (
                  <TouchableOpacity
                    key={e.id_empresa}
                    style={styles.dropdownItem}
                    onPress={() => selectEmpresa(e)}
                  >
                    <Text style={styles.dropdownName}>{e.nombre}</Text>
                    <Text style={styles.dropdownCif}>{e.cif}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
          )}
        </View>
        {empresaId ? (
          <View style={styles.empresaInfo}>
            <Text style={styles.empresaInfoText}>{empresaCif} · {empresaDireccion}</Text>
            <Text style={styles.empresaInfoText}>{empresaCp} {empresaMunicipio}, {empresaProvincia}</Text>
            {empresaEmail ? <Text style={styles.empresaInfoText}>{empresaEmail}</Text> : null}
            {empresaIban ? <Text style={styles.empresaInfoText}>IBAN: {empresaIban}</Text> : null}
          </View>
        ) : null}
      </View>
    </View>
  );
}
