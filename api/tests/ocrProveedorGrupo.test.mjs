/**
 * Elección de proveedor OCR cuando hay CIFs de sede GRUPO PARIPE.
 * La función es pura: el predicado «es del grupo» se inyecta, no hay Dynamo.
 */

import test from 'node:test';
import { strict as assert } from 'node:assert';
import {
  elegirEntidadProveedorExcluyendoGrupo,
  ibanUnicoEnEntidadesGrupo,
  netEmisorScore,
  reconciliarFacturaOcr,
} from '../lib/ocrFacturaEntidades.js';
import { cifsNormalizadosSedeGrupoParipe, esEmpresaSedeGrupoParipe } from '../lib/empresaCif.js';

const GRUPO = { cif: 'B20000028', score_emisor: 30, score_receptor: 0, nombre_candidato: 'SOCIEDAD GRUPO' };
const PRIMERO = { cif: 'A10000019', score_emisor: 20, score_receptor: 18, nombre_candidato: 'PRIMERO EN EL TEXTO' };
const EXTERNO = { cif: 'A30000037', score_emisor: 6, score_receptor: 0, nombre_candidato: 'PROVEEDOR EXTERNO' };

function esGrupo(cif) {
  return cif === 'B20000028' || cif === 'B44444446';
}

test('elige el CIF externo aunque el del grupo tenga mejor score y vaya delante', () => {
  const elegido = elegirEntidadProveedorExcluyendoGrupo([GRUPO, EXTERNO], esGrupo);
  assert.equal(elegido, EXTERNO);
  assert.ok(netEmisorScore(GRUPO) > netEmisorScore(EXTERNO));
});

test('si solo hay CIFs del grupo, devuelve null', () => {
  const otroGrupo = { cif: 'B44444446', score_emisor: 4, score_receptor: 0 };
  const elegido = elegirEntidadProveedorExcluyendoGrupo([GRUPO, otroGrupo], esGrupo);
  assert.equal(elegido, null);
});

test('el orden es netEmisorScore, no la posición ni score_emisor a secas', () => {
  // PRIMERO va antes en el array y tiene más score_emisor, pero su neto es menor.
  assert.ok(netEmisorScore(PRIMERO) < netEmisorScore(EXTERNO));
  assert.ok(PRIMERO.score_emisor > EXTERNO.score_emisor);
  const elegido = elegirEntidadProveedorExcluyendoGrupo([PRIMERO, GRUPO, EXTERNO], esGrupo);
  assert.equal(elegido, EXTERNO);
});

test('el predicado recibe el CIF normalizado', () => {
  const vistos = [];
  const elegido = elegirEntidadProveedorExcluyendoGrupo(
    [
      { cif: 'b-20.000.028', score_emisor: 15, score_receptor: 0 },
      { cif: 'a30000037', score_emisor: 3, score_receptor: 0 },
    ],
    (cif) => {
      vistos.push(cif);
      return cif === 'B20000028';
    },
  );
  assert.equal(elegido.cif, 'a30000037');
  assert.ok(vistos.includes('B20000028'));
  assert.ok(vistos.every((c) => c === c.toUpperCase() && !c.includes('-')));
});

test('el único IBAN colgado de la sociedad del grupo pasa al proveedor externo', () => {
  const grupo = { ...GRUPO, iban_candidato: 'ES9121000418450200051332' };
  const externo = { ...EXTERNO, iban_candidato: '' };
  assert.equal(ibanUnicoEnEntidadesGrupo([grupo, externo], esGrupo), 'ES9121000418450200051332');
  assert.equal(
    ibanUnicoEnEntidadesGrupo(
      [grupo, { ...externo, cif: 'B44444446', iban_candidato: 'ES7921000813610123456789' }],
      esGrupo,
    ),
    '',
  );
});

test('un Set de CIF normalizados equivale al predicado', () => {
  const elegido = elegirEntidadProveedorExcluyendoGrupo(
    [GRUPO, EXTERNO],
    new Set(['B20000028']),
  );
  assert.equal(elegido, EXTERNO);
});

test('la sede GRUPO PARIPE se detecta sin distinguir mayúsculas y no exige igualdad exacta', () => {
  assert.equal(esEmpresaSedeGrupoParipe({ sede: 'grupo paripe norte' }), true);
  assert.equal(esEmpresaSedeGrupoParipe({ Sede: 'Otra sede' }), false);
  const set = cifsNormalizadosSedeGrupoParipe([
    { Sede: 'GRUPO PARIPE', Cif: 'b-20.000.028' },
    { sede: 'Madrid', cif: 'A30000037' },
    { Sede: 'Grupo Paripe, S.L.', NIF: 'B44444446' },
  ]);
  assert.deepEqual([...set].sort(), ['B20000028', 'B44444446']);
});

function deps(esCifGrupoParipe, buscarEmpresaPorCif = async () => null) {
  return {
    buscarEmpresaPorCif,
    getNombreFromEmpresaItem: (e) => e?.Nombre || '',
    getIdEmpresaFromItem: (e) => (e?.id_empresa != null ? String(e.id_empresa) : ''),
    esCifGrupoParipe,
  };
}

const SNAP = {
  proveedor_cif: 'B20000028',
  base_imponible: 100,
  total_iva: 21,
  retencion: 0,
  total_factura: 121,
};

test('reconciliar salta un CIF del grupo que no es la sociedad elegida', async () => {
  const out = await reconciliarFacturaOcr(
    {
      sociedad_cif: 'B11111111',
      entidades_candidatas: [
        { cif: 'B11111111', score_emisor: 1, score_receptor: 9 },
        { cif: 'B20000028', score_emisor: 12, score_receptor: 0, nombre_candidato: 'OTRA DEL GRUPO' },
        { cif: 'A30000037', score_emisor: 4, score_receptor: 0, nombre_candidato: 'PROVEEDOR EXTERNO' },
      ],
      extraction_snapshot: SNAP,
      campos_manuales: {},
    },
    deps((cif) => cif === 'B11111111' || cif === 'B20000028'),
  );
  assert.equal(out.proveedor_cif, 'A30000037');
  assert.equal(out.proveedor_nombre, 'PROVEEDOR EXTERNO');
  assert.equal(out.proveedor_en_maestros, false);
  assert.match(out.warning, /GRUPO PARIPE/);
});

test('reconciliar deja el proveedor vacío si todos los CIF son del grupo', async () => {
  let consultas = 0;
  const out = await reconciliarFacturaOcr(
    {
      sociedad_cif: 'B11111111',
      entidades_candidatas: [
        { cif: 'B20000028', score_emisor: 10, score_receptor: 0 },
        { cif: 'B44444446', score_emisor: 3, score_receptor: 0 },
      ],
      extraction_snapshot: SNAP,
      campos_manuales: {},
    },
    deps(
      (cif) => cif === 'B20000028' || cif === 'B44444446' || cif === 'B11111111',
      async () => {
        consultas += 1;
        return { Nombre: 'No debería usarse', id_empresa: '000001' };
      },
    ),
  );
  assert.equal(out.proveedor_cif, '');
  assert.equal(out.proveedor_nombre, '');
  assert.equal(out.empresa_id, '');
  assert.equal(out.proveedor_iban, '');
  assert.equal(out.nombre_sugerido_ocr, '');
  assert.equal(out.proveedor_en_maestros, false);
  assert.equal(consultas, 0);
});

test('campos_manuales.proveedor_cif no se sustituye aunque sea del grupo', async () => {
  const out = await reconciliarFacturaOcr(
    {
      sociedad_cif: 'B11111111',
      entidades_candidatas: [
        { cif: 'B20000028', score_emisor: 20, score_receptor: 0, nombre_candidato: 'GRUPO' },
        { cif: 'A30000037', score_emisor: 4, score_receptor: 0, nombre_candidato: 'EXTERNO' },
      ],
      extraction_snapshot: { ...SNAP, proveedor_cif: 'B20000028' },
      campos_manuales: { proveedor_cif: true },
    },
    deps(
      (cif) => cif === 'B20000028',
      async (cif) => (cif === 'B20000028' ? { Nombre: 'Fijado a mano', id_empresa: '000007' } : null),
    ),
  );
  assert.equal(out.proveedor_cif, 'B20000028');
  assert.equal(out.proveedor_nombre, 'Fijado a mano');
  assert.equal(out.empresa_id, '000007');
  assert.equal(out.proveedor_en_maestros, true);
  assert.equal(out.proveedor_iban, '');
});

test('si el CIF elegido está en maestros y no es del grupo, nombre e id salen del maestro y el IBAN no', async () => {
  const out = await reconciliarFacturaOcr(
    {
      sociedad_cif: 'B11111111',
      entidades_candidatas: [
        { cif: 'B20000028', score_emisor: 9, score_receptor: 0 },
        {
          cif: 'A30000037',
          score_emisor: 4,
          score_receptor: 0,
          nombre_candidato: 'OCR',
          iban_candidato: 'ES9121000418450200051332',
        },
      ],
      extraction_snapshot: SNAP,
      campos_manuales: {},
    },
    deps(
      (cif) => cif === 'B20000028',
      async () => ({ Nombre: 'Pescados del Sur', id_empresa: '000042' }),
    ),
  );
  assert.equal(out.proveedor_cif, 'A30000037');
  assert.equal(out.proveedor_nombre, 'Pescados del Sur');
  assert.equal(out.empresa_id, '000042');
  assert.equal(out.proveedor_en_maestros, true);
  assert.equal(out.nombre_sugerido_ocr, '');
  assert.equal(out.proveedor_iban, '');
});
