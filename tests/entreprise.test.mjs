import { test } from 'node:test';
import assert from 'node:assert/strict';
import { siretValide, formaterImmat } from '../docs/js/entreprise.js';

// Construit un SIRET fictif valide (clé de Luhn) pour les tests.
function avecCle(d13) {
  for (let k = 0; k < 10; k++) if (siretValide(d13 + k)) return d13 + k;
  throw new Error('impossible');
}

test('SIRET : clé de contrôle', () => {
  const ok = avecCle('1234567890001');
  assert.equal(siretValide(ok), true);
  assert.equal(siretValide(ok.slice(0, 13) + ((Number(ok[13]) + 1) % 10)), false);
  assert.equal(siretValide(ok.replace(/(\d{3})(\d{3})(\d{3})(\d{5})/, '$1 $2 $3 $4')), true); // espaces acceptés
  assert.equal(siretValide('123'), false);
});

test('immatriculation : format AA-123-AA', () => {
  assert.deepEqual(formaterImmat('ab123cd'), { ok: true, texte: 'AB-123-CD' });
  assert.deepEqual(formaterImmat('AB 123 CD'), { ok: true, texte: 'AB-123-CD' });
  assert.equal(formaterImmat('ABC').ok, false);
});
