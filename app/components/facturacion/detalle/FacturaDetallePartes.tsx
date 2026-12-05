import { View } from 'react-native';
import { useFacturaDetalleModel } from './FacturaDetalleContext';
import { FacturaDetalleSelectorEmpresa } from './FacturaDetalleSelectorEmpresa';
import { styles } from './facturaDetalleStyles';

/** Une las partes no vacías de una dirección: «CIF · calle», «CP municipio, provincia», email, IBAN. */
function lineasDetalle(
  cif: string,
  direccion: string,
  cp: string,
  municipio: string,
  provincia: string,
  email: string,
  iban: string,
): string[] {
  const unir = (partes: string[], sep: string) => partes.map((p) => (p ?? '').trim()).filter(Boolean).join(sep);
  return [
    unir([cif, direccion], ' · '),
    unir([unir([cp, municipio], ' '), provincia], ', '),
    unir([email], ''),
    iban ? `IBAN: ${iban}` : '',
  ].filter(Boolean);
}

export function FacturaDetallePartes() {
  const {
    layout,
    esVenta,
    esEditable,
    emisorSearch,
    emisorNombre,
    setEmisorSearch,
    setShowEmisorDropdown,
    setShowEmpresaDropdown,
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

  // En recibidas el proveedor va primero (es lo que se coteja con el documento) y la sociedad
  // del grupo después. En emitidas se queda Emisor → Receptor. El bloque de arriba lleva el
  // zIndex mayor para que su desplegable quede por encima del de abajo.
  const proveedorPrimero = !esVenta;
  const zEmisor = proveedorPrimero ? 100 : 110;
  const zContraparte = proveedorPrimero ? 110 : 100;

  // EMISOR (OUT) o Empresa GRUPO PARIPE (IN)
  const bloqueEmisor = (
    <FacturaDetalleSelectorEmpresa
      style={styles.parte}
      titulo={esVenta ? 'Emisor *' : 'Empresa *'}
      pista={!esVenta ? 'Solo sociedades con sede GRUPO PARIPE (receptora del gasto)' : undefined}
      placeholder={esVenta ? 'Buscar emisor por nombre o CIF…' : 'Buscar empresa por nombre o CIF…'}
      seleccionado={!!emisorNombre}
      nombre={emisorNombre}
      detalle={lineasDetalle(emisorCif, emisorDireccion, emisorCp, emisorMunicipio, emisorProvincia, emisorEmail, emisorIban)}
      busqueda={emisorSearch}
      onBusqueda={setEmisorSearch}
      abierto={showEmisorDropdown}
      onAbrir={() => { setShowEmisorDropdown(true); setShowEmpresaDropdown(false); }}
      onCerrar={() => setShowEmisorDropdown(false)}
      resultados={emisorFiltradas}
      onSeleccionar={selectEmisor}
      editable={esEditable}
      tactilActivo={layout.compacto}
      zIndex={zEmisor}
    />
  );

  // RECEPTOR (OUT) o Proveedor (IN)
  const bloqueContraparte = (
    <FacturaDetalleSelectorEmpresa
      style={styles.parte}
      titulo={esVenta ? 'Receptor *' : 'Proveedor *'}
      placeholder={esVenta ? 'Buscar receptor por nombre o CIF…' : 'Buscar proveedor por nombre o CIF…'}
      seleccionado={!!empresaId}
      nombre={empresaNombre}
      detalle={lineasDetalle(empresaCif, empresaDireccion, empresaCp, empresaMunicipio, empresaProvincia, empresaEmail, empresaIban)}
      busqueda={empresaSearch}
      onBusqueda={setEmpresaSearch}
      abierto={showEmpresaDropdown}
      onAbrir={() => { setShowEmpresaDropdown(true); setShowEmisorDropdown(false); }}
      onCerrar={() => setShowEmpresaDropdown(false)}
      resultados={empresasFiltradas}
      onSeleccionar={selectEmpresa}
      editable={esEditable}
      tactilActivo={layout.compacto}
      zIndex={zContraparte}
    />
  );

  return (
    <View
      style={[
        styles.empresaRow,
        !layout.partesEnColumnas && { flexDirection: 'column' },
      ]}
    >
      {proveedorPrimero ? bloqueContraparte : bloqueEmisor}
      {proveedorPrimero ? bloqueEmisor : bloqueContraparte}
    </View>
  );
}
