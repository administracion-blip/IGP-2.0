/**
 * Empresa del grupo a partir de los CIF del documento.
 * CIF inventados. Sin cuentas ni números de factura.
 */

import test from 'node:test';
import { strict as assert } from 'node:assert';
import { aplicarSugerenciaSociedad, elegirSociedadGrupo } from '../lib/ocrSociedadGrupo.js';
import { proveedorCoincideConSociedad } from '../lib/facturacion/validarProveedorSociedad.js';

const FICHA_A = {
  id_empresa: '000101',
  Nombre: 'Sociedad Alfa',
  Cif: 'B10000018',
  Sede: 'GRUPO PARIPE',
};
const FICHA_B = {
  id_empresa: '000102',
  Nombre: 'Sociedad Beta',
  Cif: 'B10000029',
  Sede: 'GRUPO PARIPE',
};
const PROVEEDOR = {
  id_empresa: '000201',
  Nombre: 'Proveedor Externo',
  Cif: 'B10000037',
  Sede: 'Madrid',
};

const acceso = (ids) => (id) => ids.has(String(id));

test('una sola coincidencia rellena la Empresa', () => {
  const s = elegirSociedadGrupo(
    [{ cif: 'B10000018' }, { cif: 'B10000037' }],
    [FICHA_A, PROVEEDOR],
    acceso(new Set(['000101', '000201'])),
  );
  assert.deepEqual(s, { id: '000101', nombre: 'Sociedad Alfa', cif: 'B10000018' });
});

test('ninguna coincidencia deja la Empresa vacía', () => {
  const s = elegirSociedadGrupo(
    [{ cif: 'B10000037' }],
    [FICHA_A, PROVEEDOR],
    acceso(new Set(['000101'])),
  );
  assert.equal(s, null);
});

test('dos sociedades distintas dejan la Empresa vacía', () => {
  const s = elegirSociedadGrupo(
    [{ cif: 'B10000018' }, { cif: 'B10000029' }],
    [FICHA_A, FICHA_B],
    acceso(new Set(['000101', '000102'])),
  );
  assert.equal(s, null);
});

test('el mismo CIF con espacios, minúsculas o prefijo ES cuenta como una sola empresa', () => {
  const s = elegirSociedadGrupo(
    [{ cif: 'es-b10000018' }, { cif: 'B 10000018' }],
    [FICHA_A, { ...FICHA_A, id_empresa: '000301', Cif: 'ES-B10000018' }],
    acceso(new Set(['000101', '000301'])),
  );
  assert.equal(s.id, '000101');
  assert.equal(s.cif, 'B10000018');
});

test('sin acceso a esa sociedad la Empresa queda vacía', () => {
  const s = elegirSociedadGrupo(
    [{ cif: 'B10000018' }],
    [FICHA_A],
    acceso(new Set(['000999'])),
  );
  assert.equal(s, null);
});

test('la Empresa elegida a mano no se pisa', () => {
  const actual = { id: '000102', nombre: 'Sociedad Beta', cif: 'B10000029' };
  const sugerencia = { id: '000101', nombre: 'Sociedad Alfa', cif: 'B10000018' };
  assert.deepEqual(aplicarSugerenciaSociedad(actual, sugerencia, true), actual);
});

test('un proveedor externo no es la Empresa', () => {
  assert.equal(proveedorCoincideConSociedad({
    sociedad_grupo_id: '000101',
    sociedad_grupo_cif: 'B10000018',
    sociedad_grupo_nombre: 'Sociedad Alfa',
    proveedor_cif: 'B10000037',
    proveedor_nombre: 'Proveedor Externo',
    empresa_id: '000201',
  }), false);
});

test('el proveedor se borra solo si es la misma Empresa, aunque el CIF lleve prefijo', () => {
  assert.equal(proveedorCoincideConSociedad({
    sociedad_grupo_cif: 'B10000018',
    sociedad_grupo_nombre: 'Sociedad Alfa',
    sociedad_grupo_id: '000101',
    proveedor_cif: 'ES-B10000018',
    proveedor_nombre: 'Otro nombre',
    empresa_id: '000888',
  }), true);
});
