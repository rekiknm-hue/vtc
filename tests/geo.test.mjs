import { test } from 'node:test';
import assert from 'node:assert/strict';
import { memeRue, geocoder, SCORE_AUTRE_RUE } from '../docs/js/geo.js';

test('même rue : abréviations, titres, erreurs de lecture', () => {
  for (const [a, r, v] of [
    ["27 bd de l'Europe, 44120 Vertou", "Boulevard de l'Europe", 'Vertou'],
    ["Gare SNCF, Boulevard de l’Europe, 44120 Vertou", "Boulevard de l'Europe", 'Vertou'],
    ['3 rue du Gal de Gaulle, 44000 Nantes', 'Rue du Général de Gaulle', 'Nantes'],
    ['12 rue de la Corbineric, 44000 Nantes', 'Rue de la Corbinerie', 'Nantes'],
    ['6 allee des Erables, 44800 Saint-Herblain', 'Allée des Érables', 'Saint-Herblain'],
    ['12 rue de la Paix Nantes', 'Rue de la Paix', 'Nantes'],
    ['44000 Nantes', 'Nantes', 'Nantes'],
    ['La Garillère, 44230 Saint-Sébastien-sur-Loire', 'la Garillère', 'Saint-Sébastien-sur-Loire'],
  ]) assert.equal(memeRue(a, r, v), true, a);
});

test('autre rue : signalée', () => {
  for (const [a, r, v] of [
    ["Boulevard de l'Europe, 44000 Nantes", 'Boulevard Lelasseur', 'Nantes'],
    ["Boulevard de l'Europe, 44300 Nantes", "Rue de l'Europe", 'Nantes'],
    ['Rue de Nulle Part, 44000 Nantes', 'Nantes', 'Nantes'],
    ['12 rue Jean Jaurès, 44000 Nantes', 'Rue Jean Moulin', 'Nantes'],
    ['Rue du 8 mai 1945, 44000 Nantes', 'Rue du 11 novembre 1918', 'Nantes'],
  ]) assert.equal(memeRue(a, r, v), false, a);
});

const adr = (street, city, lon, lat, score, extra = {}) => ({ features: [{ geometry: { coordinates: [lon, lat] }, properties: { label: `${street} ${city}`, street, city, score, ...extra } }] });
const ville = adr('', 'Nantes', -1.5553, 47.2394, 0.96, { citycode: '44109', postcode: '44000' });
function simuler(routes) {
  const appels = [];
  globalThis.fetch = async (u) => {
    appels.push(u);
    const rep = u.includes('/wfs/') ? routes : u.includes('type=municipality') ? ville : adr('Boulevard Lelasseur', 'Nantes', -1.569, 47.231, 0.601);
    if (rep instanceof Error) throw rep;
    return { ok: true, json: async () => rep };
  };
  return appels;
}
const troncon = (nom, ...c) => ({ properties: { nom_collaboratif_gauche: nom }, geometry: { coordinates: c } });

test('rue absente de la liste mais présente sur la carte des routes', async () => {
  simuler({ features: [troncon("BD DE L'EUROPE", [-1.5367, 47.2166], [-1.5384, 47.2168], [-1.5395, 47.2166]), troncon("R DE L'EUROPE", [-1.507, 47.26], [-1.508, 47.26])] });
  const g = await geocoder("Gare SNCF, Boulevard de l'Europe, 44000 Nantes");
  assert.deepEqual([g.lon, g.lat], [-1.5384, 47.2168]);
  assert.equal(g.label, "Boulevard de l'Europe 44000 Nantes (milieu de la rue)");
  assert.ok(g.score >= 0.6);
});

test('rue introuvable partout, ou carte des routes en panne : alerte', async () => {
  simuler({ features: [] });
  assert.equal((await geocoder('1 Boulevard Imaginaire, 44000 Nantes')).score, SCORE_AUTRE_RUE);
  simuler(new Error('panne'));
  assert.equal((await geocoder('2 Boulevard Imaginaire, 44000 Nantes')).score, SCORE_AUTRE_RUE);
});
