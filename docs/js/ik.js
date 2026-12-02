// Relevé des indemnités kilométriques (IK) du frère. Fonctions pures, testées dans tests/ik.test.mjs.
// Sources : missions d'assistance (km IK des courses), Uber (export « driver_lifetime_trips »),
// Bolt (km saisis au mois en attendant le format de leur export).
import { baremeIk, BAREMES, cvBareme } from './calc.js';

/** Tranche du barème 5 CV selon le total des km de l'année (la tranche s'applique à tous les km). */
const fr = (x, d = 3) => x.toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d });
/** Les 3 lignes du barème pour une puissance donnée (affichage). */
export function lignesBareme(cv = 5) {
  const [t1, t2, f2, t3] = BAREMES[cvBareme(cv)];
  return [["Jusqu'à 5 000 km", `km × ${fr(t1)} €`], ['De 5 001 à 20 000 km', `km × ${fr(t2)} € + ${f2.toLocaleString('fr-FR')} €`], ['Au-delà de 20 000 km', `km × ${fr(t3)} €`]];
}
export function trancheIk(kmAnnee, cv = 5) {
  const d = Number(kmAnnee) || 0;
  const [t1, t2, , t3] = BAREMES[cvBareme(cv)];
  const l = lignesBareme(cv);
  if (d <= 5000) return { n: 1, libelle: "jusqu'à 5 000 km", formule: l[0][1], taux: t1, seuil: 5000 };
  if (d <= 20000) return { n: 2, libelle: 'de 5 001 à 20 000 km', formule: l[1][1], taux: t2, seuil: 20000 };
  return { n: 3, libelle: 'au-delà de 20 000 km', formule: l[2][1], taux: t3, seuil: null };
}
const MILE = 1.609344;
const r1 = (x) => Math.round(x * 10) / 10;
const r2 = (x) => Math.round(x * 100) / 100;

/** Lit un CSV (virgules, guillemets) → tableau d'objets. */
export function lireCsv(texte) {
  const lignes = [];
  let champ = '', ligne = [], guill = false;
  const t = texte.replace(/^﻿/, '');
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (guill) {
      if (c === '"' && t[i + 1] === '"') { champ += '"'; i++; }
      else if (c === '"') guill = false;
      else champ += c;
    } else if (c === '"') guill = true;
    else if (c === ',' || c === ';') { ligne.push(champ); champ = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && t[i + 1] === '\n') i++;
      ligne.push(champ); champ = '';
      if (ligne.length > 1 || ligne[0] !== '') lignes.push(ligne);
      ligne = [];
    } else champ += c;
  }
  if (champ !== '' || ligne.length) { ligne.push(champ); lignes.push(ligne); }
  if (!lignes.length) return [];
  const ent = lignes[0].map((h) => h.trim());
  return lignes.slice(1).map((l) => Object.fromEntries(ent.map((h, k) => [h, (l[k] ?? '').trim()])));
}

/**
 * Export Uber (driver_lifetime_trips.csv) → km par jour (courses terminées seulement).
 * Renvoie { parJour: { 'AAAA-MM-JJ': km }, nb, ignorees, debut, fin }.
 */
export function importerUber(texte) {
  const lignes = lireCsv(texte);
  if (!lignes.length || !('trip_distance_miles' in lignes[0])) {
    throw new Error("Ce n'est pas le fichier des courses Uber (il faut « driver_lifetime_trips.csv »).");
  }
  const parJour = {};
  let nb = 0, ignorees = 0;
  for (const l of lignes) {
    const fini = l.status === 'completed' || l.is_completed === 'true';
    const quand = l.begintrip_timestamp_local || l.request_timestamp_local || '';
    const miles = parseFloat(l.trip_distance_miles);
    if (!fini || !/^\d{4}-\d{2}-\d{2}/.test(quand) || !(miles > 0)) { ignorees++; continue; }
    const j = quand.slice(0, 10);
    parJour[j] = (parJour[j] || 0) + miles * MILE;
    nb++;
  }
  for (const j of Object.keys(parJour)) parJour[j] = r1(parJour[j]);
  const jours = Object.keys(parJour).sort();
  return { parJour, nb, ignorees, debut: jours[0] || null, fin: jours[jours.length - 1] || null };
}

/** Période : { type: 'mois'|'semaine', debut: 'AAAA-MM-JJ', fin: 'AAAA-MM-JJ' (inclus), libelle }. */
export function periodeMois(aaaamm) {
  const [a, m] = aaaamm.split('-').map(Number);
  const der = new Date(a, m, 0).getDate();
  return { type: 'mois', cle: aaaamm, debut: `${aaaamm}-01`, fin: `${aaaamm}-${String(der).padStart(2, '0')}`,
    libelle: new Date(a, m - 1, 1).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }) };
}

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Semaine du lundi au dimanche contenant le jour donné. */
export function periodeSemaine(aaaammjj) {
  const d = new Date(aaaammjj + 'T12:00');
  const lundi = new Date(d); lundi.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  const dim = new Date(lundi); dim.setDate(lundi.getDate() + 6);
  const f = (x) => x.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
  return { type: 'semaine', cle: iso(lundi), debut: iso(lundi), fin: iso(dim), libelle: `du ${f(lundi)} au ${f(dim)} ${dim.getFullYear()}` };
}

/** Année civile complète. */
export function periodeAnnee(aaaa) {
  return { type: 'annee', cle: String(aaaa), debut: `${aaaa}-01-01`, fin: `${aaaa}-12-31`, libelle: `année ${aaaa}` };
}

/** Période entre deux dates choisies (incluses), dans une même année civile. */
export function periodeLibre(debut, fin) {
  const f = (j) => new Date(j + 'T12:00').toLocaleDateString('fr-FR');
  return { type: 'libre', cle: `${debut}_${fin}`, debut, fin, libelle: `du ${f(debut)} au ${f(fin)}` };
}

export function decaler(p, n) {
  if (p.type === 'libre') return p;
  if (p.type === 'annee') return periodeAnnee(Number(p.cle) + n);
  if (p.type === 'mois') {
    const [a, m] = p.cle.split('-').map(Number);
    const d = new Date(a, m - 1 + n, 1);
    return periodeMois(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  }
  const d = new Date(p.debut + 'T12:00'); d.setDate(d.getDate() + 7 * n);
  return periodeSemaine(iso(d));
}

/** Km Bolt d'un mois, ramenés à la période (au prorata des jours pour une semaine). */
function kmBolt(p, bolt) {
  let total = 0;
  const d = new Date(p.debut + 'T12:00'), fin = new Date(p.fin + 'T12:00');
  while (d <= fin) {
    const mois = iso(d).slice(0, 7);
    const v = Number(bolt?.[mois]) || 0;
    if (v) total += v / new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    d.setDate(d.getDate() + 1);
  }
  return r1(total);
}

/**
 * Relevé IK d'une période.
 * missions : courses du frère [{ date, heure, ref, depart, arrivee, kmIk, statut }]
 * donnees  : { uber: { jour: km }, bolt: { 'AAAA-MM': km }, compteur: { 'AAAA-MM': { debut, fin } } }
 */
export function releve(p, missions, donnees = {}, cv = 5) {
  const dans = (j) => j >= p.debut && j <= p.fin;
  const assist = missions.filter((c) => c.statut !== 'annulee' && dans(c.date || '') && Number(c.kmIk) > 0)
    .sort((a, b) => (a.date + a.heure).localeCompare(b.date + b.heure));
  const uberJours = Object.entries(donnees.uber || {}).filter(([j]) => dans(j)).sort();
  const kmAssistance = r1(assist.reduce((t, c) => t + Number(c.kmIk), 0));
  const kmUber = r1(uberJours.reduce((t, [, k]) => t + Number(k), 0));
  const kmB = kmBolt(p, donnees.bolt);
  const total = r1(kmAssistance + kmUber + kmB);

  // Cumul de l'année jusqu'à la fin de la période (pour le barème annuel)
  const an = p.fin.slice(0, 4);
  const cumulP = { type: 'annee', debut: `${an}-01-01`, fin: p.fin };
  const cumulKm = p.debut.slice(0, 4) === an && p.debut === `${an}-01-01` && p.type === 'annee' ? total
    : r1(missions.filter((c) => c.statut !== 'annulee' && (c.date || '') >= cumulP.debut && (c.date || '') <= cumulP.fin).reduce((t, c) => t + (Number(c.kmIk) || 0), 0)
      + Object.entries(donnees.uber || {}).filter(([j]) => j >= cumulP.debut && j <= cumulP.fin).reduce((t, [, k]) => t + Number(k), 0)
      + kmBolt(cumulP, donnees.bolt));

  // Garde-fou compteur (relevés du mois)
  let compteur = null;
  if (p.type === 'mois') {
    const c = donnees.compteur?.[p.cle];
    if (c && Number(c.fin) > Number(c.debut)) {
      const roules = Number(c.fin) - Number(c.debut);
      compteur = { debut: Number(c.debut), fin: Number(c.fin), roules, depasse: total > roules, partPro: Math.round((total / roules) * 100) };
    }
  }

  return {
    periode: p,
    missions: assist.map((c) => ({ id: c.id, date: c.date, heure: c.heure, ref: c.ref, depart: c.depart, arrivee: c.arrivee, km: Number(c.kmIk) })),
    uber: uberJours.map(([date, km]) => ({ date, km: Number(km) })),
    kmAssistance, kmUber, kmBolt: kmB, total,
    // IK de la période = barème de l'année à la fin de la période − barème au début :
    // le taux suit la tranche du cumul, et la somme des mois donne toujours le barème annuel exact.
    cumulAvant: Math.max(0, r1(cumulKm - total)),
    ikPeriode: r2(baremeIk(cumulKm, cv) - baremeIk(Math.max(0, cumulKm - total), cv)), cv: cvBareme(cv),
    cumulKm, ikAnnuelleBareme: baremeIk(cumulKm, cv), tranche: trancheIk(cumulKm, cv),
    compteur,
  };
}
