import { test } from 'node:test';
import assert from 'node:assert/strict';
import { memeRue, geocoder, SCORE_AUTRE_RUE } from '../docs/js/geo.js';
import { lieuxProposes, lieuExact } from '../docs/js/lieux.js';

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

test('un lieu n\'est pas la rue du même nom', () => {
  assert.equal(memeRue('Clinique Jules Verne, 44300 Nantes', 'Rue Jules Verne', 'Nantes'), false);
  assert.equal(memeRue('Jules Verne, 44300 Nantes', 'Rue Jules Verne', 'Nantes'), true);
});

// ---------- Lieux ----------
const poi = (toponym, category, lon, lat, city = 'Nantes', postcode = ['44000', '44300']) => ({ geometry: { coordinates: [lon, lat] }, properties: { toponym, category: [category], city: [city], postcode } });
const liste = (...f) => async () => ({ features: f });
const IGN = liste(
  poi('Gare de Nantes', 'gare voyageurs et fret', -1.541651, 47.217708), poi('Gare de Chantenay', 'gare voyageurs et fret', -1.594362, 47.197214),
  poi('Gare Sncf', 'station de tramway', -1.5426, 47.2178), poi('Parking Gare Sud', 'parking', -1.54, 47.216), poi('Équipement de transport', 'gare routière', -1.54018, 47.2158),
  poi('Gare Routière de Nantes', 'gare routière', -1.552572, 47.212799), poi('Clinique Jules Verne', 'hôpital', -1.519898, 47.248856));

test('lieux proposés : ni parking, ni tram, ni doublon de la gare', async () => {
  assert.deepEqual((await lieuxProposes('gare sncf nantes', IGN)).map((x) => x.label),
    ['Gare de Nantes (accès nord), 44000 Nantes', 'Gare de Nantes (accès sud), 44000 Nantes', 'Gare routière de Nantes, 44000 Nantes', 'Gare de Chantenay, 44000 Nantes']);
  assert.ok((await lieuxProposes('CHU', IGN)).some((x) => x.label.startsWith('CHU Hôtel-Dieu')));
  assert.equal((await lieuxProposes('aérop', async () => { throw new Error('panne'); })).length, 1); // IGN en panne : liste intégrée
});

test('lieu exact : reconnu, ou rien si ambigu', async () => {
  assert.match((await lieuExact('Gare SNCF, 44000 Nantes', IGN)).label, /^Gare de Nantes/);
  assert.equal((await lieuExact('Gare de Nantes (accès sud), 44000 Nantes', IGN)).lat, 47.21623);
  assert.equal((await lieuExact('Clinique Jules Verne, 44300 Nantes', IGN)).lat, 47.248856);
  for (const t of ['CHU, 44000 Nantes', 'Jules Verne, 44300 Nantes', 'Clinique Inconnue, 44000 Nantes', '44000 Nantes']) assert.equal(await lieuExact(t, IGN), null, t);
});
