// Règles de calcul (fiche besoin v3, section 3, décisions de Naïm du 02/12/2026).
// Fonctions pures : testées dans tests/calc.test.mjs.

export const TARIFS = {
  jour: { prixKm: 1.55, minimum: 18.18 }, // prise en charge de 7 h à 20 h
  nuit: { prixKm: 2.16, minimum: 27.27 }, // prise en charge de 20 h à 7 h, et tout le dimanche
};

/** true si la date « AAAA-MM-JJ » (jour de la prise en charge, heure de Paris) est un dimanche. */
export function estDimanche(date) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(date || ''));
  if (!m) return false;
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDay() === 0;
}

/** Créneau selon l'heure de prise en charge « HH:MM » et, si donnée, sa date « AAAA-MM-JJ ».
 *  Dimanche de 00 h 00 à 23 h 59 : tarif nuit toute la journée (décision Naïm 13/12). */
export function creneau(hhmm, date) {
  if (estDimanche(date)) return 'nuit';
  const h = parseInt(String(hhmm || '').slice(0, 2), 10);
  if (Number.isNaN(h)) return 'jour';
  return h >= 7 && h < 20 ? 'jour' : 'nuit';
}

/**
 * Frais d'approche selon la position de la prise en charge par rapport à « Nantes centre ».
 * dansPeriph : true si la prise en charge est dans le périphérique.
 * kmCentre : distance routière Nantes centre → prise en charge.
 */
export function fraisApproche(dansPeriph, kmCentre) {
  if (dansPeriph) return { montant: 5, note: '' };
  if (kmCentre == null || Number.isNaN(kmCentre)) return { montant: null, note: 'distance inconnue' };
  if (kmCentre < 15) return { montant: 7, note: '' };
  if (kmCentre < 20) return { montant: 10, note: '' };
  if (kmCentre <= 25) return { montant: 15, note: '' };
  return { montant: 15, note: 'à recalculer (plus de 25 km)' };
}

const arrondi = (x) => Math.round(x * 100) / 100;
const fr = (x) => String(x).replace('.', ',');

/**
 * Montant dû au chauffeur (HT).
 * = le plus grand de (frais d'approche + km de course × prix au km) et du minimum du créneau.
 * DPR : minimum du créneau seul, sans frais d'approche.
 */
export function montantChauffeur({ heure, date, kmCourse, approche, dpr }) {
  const c = creneau(heure, date);
  const t = TARIFS[c];
  const dim = estDimanche(date) ? ' (dimanche)' : '';
  if (dpr) return { creneau: c, montant: t.minimum, detail: 'DPR : minimum du créneau' + dim };
  const km = Number(kmCourse) || 0;
  const app = Number(approche) || 0;
  const calcule = arrondi(app + km * t.prixKm);
  if (calcule < t.minimum) return { creneau: c, montant: t.minimum, detail: `minimum ${c}${dim}` };
  return { creneau: c, montant: calcule, detail: `${fr(app)} € + ${fr(km)} km × ${fr(t.prixKm)} €${dim}` };
}

/** Km arrondis au km le plus proche (décision Naïm 02/12) : ,0 à ,4 → en dessous ; ,5 à ,9 → au-dessus. */
export function kmArrondi(x) {
  const v = Number(x);
  return Number.isFinite(v) ? Math.round(v) : 0;
}

/** Km retenus pour les IK du frère : domicile → prise en charge + course + dépose → domicile. */
export function kmIk({ kmAller, kmCourse, kmRetour, dpr }) {
  const a = kmArrondi(kmAller), c = kmArrondi(kmCourse), r = kmArrondi(kmRetour);
  // DPR : le frère s'est déplacé jusqu'à la prise en charge puis est rentré, sans course.
  if (dpr) return arrondi(a * 2);
  return arrondi(a + c + r);
}

/** Km de course retenus : ceux confirmés par le chauffeur, sinon ceux calculés par la route. */
export function kmCourseRetenus(course) {
  if (course.kmConfirmes != null && course.kmConfirmes !== '') return kmArrondi(course.kmConfirmes);
  return kmArrondi(course.kmCalcules);
}

/** Distance à vol d'oiseau en km (formule de haversine). */
export function volOiseau(a, b) {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

/**
 * Barème kilométrique 5 CV (barème publié pour les revenus 2025).
 * Sert au relevé IK (V2) ; donné ici pour l'estimation affichée dans la liste.
 */
/** Barème kilométrique fiscal (voitures thermiques/hybrides), identique en 2025 et 2026 :
 *  [taux jusqu'à 5 000 km, taux 5 001-20 000 km, forfait 5 001-20 000 km, taux au-delà de 20 000 km]. */
export const BAREMES = { 3: [0.529, 0.316, 1065, 0.370], 4: [0.606, 0.340, 1330, 0.407], 5: [0.636, 0.357, 1395, 0.427], 6: [0.665, 0.374, 1457, 0.447], 7: [0.697, 0.394, 1515, 0.470] };
/** Puissance fiscale ramenée au barème : 3 et moins → 3, 7 et plus → 7, vide ou illisible → 5. */
export function cvBareme(cv) {
  const n = parseInt(cv, 10);
  if (!Number.isFinite(n) || n <= 0) return 5;
  return Math.min(7, Math.max(3, n));
}
export function baremeIk(kmAnnuels, cv = 5) {
  const d = Number(kmAnnuels) || 0;
  const [t1, t2, f2, t3] = BAREMES[cvBareme(cv)];
  if (d <= 5000) return arrondi(d * t1);
  if (d <= 20000) return arrondi(d * t2 + f2);
  return arrondi(d * t3);
}
export function baremeIk5cv(kmAnnuels) { return baremeIk(kmAnnuels, 5); }
