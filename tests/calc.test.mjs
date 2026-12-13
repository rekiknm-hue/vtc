import { test } from 'node:test';
import assert from 'node:assert/strict';
import { creneau, fraisApproche, montantChauffeur, kmIk, kmArrondi, kmCourseRetenus, baremeIk5cv } from '../docs/js/calc.js';

test('créneau selon l\'heure de prise en charge', () => {
  assert.equal(creneau('06:59'), 'nuit');
  assert.equal(creneau('07:00'), 'jour');
  assert.equal(creneau('19:59'), 'jour');
  assert.equal(creneau('20:00'), 'nuit');
  assert.equal(creneau('00:30'), 'nuit');
});

test('frais d\'approche par tranche', () => {
  assert.equal(fraisApproche(true, 3).montant, 5);
  assert.equal(fraisApproche(false, 9).montant, 7);
  assert.equal(fraisApproche(false, 15).montant, 10);
  assert.equal(fraisApproche(false, 19.9).montant, 10);
  assert.equal(fraisApproche(false, 20).montant, 15);
  assert.equal(fraisApproche(false, 25).montant, 15);
  const loin = fraisApproche(false, 31);
  assert.equal(loin.montant, 15);
  assert.match(loin.note, /recalculer/);
});

test('montant : approche + km × tarif, ou minimum du créneau', () => {
  assert.equal(montantChauffeur({ heure: '10:00', kmCourse: 20, approche: 7 }).montant, 38); // 7 + 20 × 1,55
  assert.equal(montantChauffeur({ heure: '22:00', kmCourse: 20, approche: 7 }).montant, 50.2); // 7 + 20 × 2,16
  assert.equal(montantChauffeur({ heure: '10:00', kmCourse: 5, approche: 5 }).montant, 18.18); // 12,75 < minimum jour
  assert.equal(montantChauffeur({ heure: '23:00', kmCourse: 5, approche: 5 }).montant, 27.27); // 15,80 < minimum nuit
});

test('DPR : minimum seul, sans approche', () => {
  assert.equal(montantChauffeur({ heure: '10:00', kmCourse: 50, approche: 15, dpr: true }).montant, 18.18);
  assert.equal(montantChauffeur({ heure: '21:00', kmCourse: 50, approche: 15, dpr: true }).montant, 27.27);
});

test('km IK : domicile → PEC + course + dépose → domicile', () => {
  assert.equal(kmIk({ kmAller: 8.2, kmCourse: 20.5, kmRetour: 11.1 }), 40); // 8 + 21 + 11
  assert.equal(kmIk({ kmAller: 8, kmCourse: 20, kmRetour: 11, dpr: true }), 16); // aller-retour à la PEC
});

test('barème 5 CV', () => {
  assert.equal(baremeIk5cv(4000), 2544);
  assert.equal(baremeIk5cv(10000), 4965);
  assert.equal(baremeIk5cv(100000), 42700);
});

test('km arrondis au km le plus proche (,0-,4 en dessous ; ,5-,9 au-dessus)', () => {
  assert.equal(kmArrondi(4.4), 4);
  assert.equal(kmArrondi(4.5), 5);
  assert.equal(kmArrondi(4.7), 5);
  assert.equal(kmArrondi(12.04), 12);
  assert.equal(kmArrondi(null), 0);
  assert.equal(kmCourseRetenus({ kmCalcules: 4.7 }), 5);
  assert.equal(kmCourseRetenus({ kmCalcules: 4.7, kmConfirmes: 6.4 }), 6);
});

test('barème IK selon la puissance fiscale (2025-2026)', async () => {
  const { baremeIk, cvBareme } = await import('../docs/js/calc.js');
  assert.equal(baremeIk(4000, 3), 2116);       // 4000 × 0,529
  assert.equal(baremeIk(10000, 6), 5197);      // 10000 × 0,374 + 1457
  assert.equal(baremeIk(30000, 7), 14100);     // 30000 × 0,470
  assert.equal(baremeIk(30000, 12), 14100);    // 12 CV → ligne « 7 CV et plus »
  assert.equal(baremeIk(10000, ''), 4965);     // vide → 5 CV
  assert.equal(cvBareme('2'), 3);
});

test('dimanche : tarif nuit toute la journée (décision 13/12)', () => {
  // 13/12/2026 = dimanche ; 12/12 = samedi ; 14/12 = lundi
  assert.equal(creneau('10:00', '2026-12-13'), 'nuit');
  assert.equal(creneau('00:00', '2026-12-13'), 'nuit');
  assert.equal(creneau('23:59', '2026-12-13'), 'nuit');
  assert.equal(creneau('10:00', '2026-12-12'), 'jour');
  assert.equal(creneau('19:59', '2026-12-12'), 'jour');
  assert.equal(creneau('20:00', '2026-12-12'), 'nuit');
  assert.equal(creneau('07:00', '2026-12-14'), 'jour');
  assert.equal(creneau('10:00', ''), 'jour'); // sans date : règle horaire seule
  assert.equal(montantChauffeur({ heure: '10:00', date: '2026-12-13', kmCourse: 20, approche: 7 }).montant, 50.2);
  assert.equal(montantChauffeur({ heure: '10:00', date: '2026-12-13', kmCourse: 5, approche: 5 }).montant, 27.27);
  assert.equal(montantChauffeur({ heure: '10:00', date: '2026-12-13', dpr: true }).montant, 27.27);
  assert.equal(montantChauffeur({ heure: '10:00', date: '2026-12-14', kmCourse: 20, approche: 7 }).montant, 38);
});
