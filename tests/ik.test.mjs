import { test } from 'node:test';
import assert from 'node:assert/strict';
import { importerUber, releve, periodeMois, periodeSemaine, decaler, lireCsv } from '../docs/js/ik.js';

const UBER = `city_name,request_timestamp_local,begintrip_timestamp_local,trip_distance_miles,status,is_completed
Nantes,2027-01-05 08:00:00,2027-01-05 08:05:00,10.0,completed,true
Nantes,2027-01-05 09:00:00,2027-01-05 09:04:00,5.0,completed,true
Nantes,2027-01-06 10:00:00,,0.0,requester_canceled,false
Nantes,2027-01-31 23:50:00,2027-01-31 23:55:00,"2.5",completed,true
`;

test('CSV avec guillemets', () => {
  assert.deepEqual(lireCsv('a,b\n"x, y","z ""q"""\n'), [{ a: 'x, y', b: 'z "q"' }]);
});

test('import Uber : km par jour, courses annulées ignorées, miles → km', () => {
  const r = importerUber(UBER);
  assert.equal(r.nb, 3);
  assert.equal(r.ignorees, 1);
  assert.deepEqual(r.parJour, { '2027-01-05': 24.1, '2027-01-31': 4 });
});

test('import Uber : mauvais fichier refusé', () => {
  assert.throws(() => importerUber('week,total_earnings\n2027-01-04,100\n'), /driver_lifetime_trips/);
});

test('périodes', () => {
  assert.deepEqual([periodeMois('2027-02').debut, periodeMois('2027-02').fin], ['2027-02-01', '2027-02-28']);
  const s = periodeSemaine('2027-01-07'); // jeudi
  assert.deepEqual([s.debut, s.fin], ['2027-01-04', '2027-01-10']);
  assert.equal(decaler(s, 1).debut, '2027-01-11');
  assert.equal(decaler(periodeMois('2027-12'), 1).cle, '2028-01');
});

test('relevé du mois : assistance + Uber + Bolt, IK à 0,427, garde-fou compteur', () => {
  const missions = [
    { date: '2027-01-05', heure: '10:00', kmIk: 40, statut: 'confirmee' },
    { date: '2027-01-06', heure: '10:00', kmIk: 30, statut: 'annulee' },
    { date: '2027-02-01', heure: '10:00', kmIk: 99, statut: 'confirmee' },
  ];
  const donnees = { uber: importerUber(UBER).parJour, bolt: { '2027-01': 310 }, compteur: { '2027-01': { debut: 100000, fin: 100300 } } };
  const r = releve(periodeMois('2027-01'), missions, donnees);
  assert.equal(r.kmAssistance, 40);
  assert.equal(r.kmUber, 28.1);
  assert.equal(r.kmBolt, 310);
  assert.equal(r.total, 378.1);
  assert.equal(r.ikPeriode, 240.47); // 378,1 km en 1re tranche × 0,636
  assert.equal(r.tranche.n, 1);
  assert.equal(r.cumulKm, 378.1);
  assert.equal(r.compteur.roules, 300);
  assert.equal(r.compteur.depasse, true);
});

test('relevé de la semaine : Bolt au prorata des jours', () => {
  const r = releve(periodeSemaine('2027-01-05'), [], { bolt: { '2027-01': 310 } });
  assert.equal(r.kmBolt, 70); // 7 jours × 310 / 31
});

test('IK du mois = barème du cumul de fin − barème du cumul de début (changement de tranche)', () => {
  // 4 000 km en janvier, 3 000 en février : février franchit les 5 000 km
  const missions = [{ date: '2027-01-10', kmIk: 4000, statut: 'confirmee' }, { date: '2027-02-10', kmIk: 3000, statut: 'confirmee' }];
  const jan = releve(periodeMois('2027-01'), missions, {});
  const fev = releve(periodeMois('2027-02'), missions, {});
  assert.equal(jan.ikPeriode, 2544); // 4 000 × 0,636
  assert.equal(fev.tranche.n, 2);
  assert.equal(fev.ikPeriode, 3894 - 2544); // (7 000 × 0,357 + 1 395) − 2 544
  assert.equal(jan.ikPeriode + fev.ikPeriode, fev.ikAnnuelleBareme);
});
