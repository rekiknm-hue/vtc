// Adresses → coordonnées, et distances par la route.
// Services publics gratuits, sans clé :
//  - adresses : Géoplateforme de l'IGN (Base Adresse Nationale), repli sur api-adresse.data.gouv.fr ;
//  - lieux connus par leur nom (gares, hôpitaux…) : voir lieux.js ;
//  - rues absentes de la liste des adresses : carte des routes de l'IGN (BD TOPO) ;
//  - itinéraires : Géoplateforme de l'IGN (moteur OSRM, voiture, le plus rapide).
// Si une clé OpenRouteService est saisie dans les Réglages, elle sert de repli pour les itinéraires.

import { lieuxProposes, lieuExact } from './lieux.js';

const NANTES = { lat: 47.2184, lon: -1.5536 };
const cache = new Map();

async function json(url, opts) {
  const r = await fetch(url, opts);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

// Quand une rue manque dans sa liste, le service d'adresses renvoie la plus ressemblante
// (« Boulevard de l'Europe » → « Boulevard Lelasseur ») avec un score parfois correct.
// On compare donc le nom de la rue trouvée avec celui de la rue demandée.
export const SCORE_AUTRE_RUE = 0.3; // trouvée, mais ce n'est pas la même rue : traitée comme « peu sûre »
const SCORE_LIEU = 0.9; // lieu reconnu par son nom (gare, hôpital…)
const SCORE_CARTE_ROUTES = 0.8; // rue trouvée dans la carte des routes, sans le numéro
const ETENDUE_MAX_KM = 3; // au-delà, le milieu de la rue est trop loin du numéro pour être fiable

const TYPES_VOIE = {
  rue: 'rue', r: 'rue', avenue: 'avenue', av: 'avenue', ave: 'avenue', boulevard: 'boulevard', bd: 'boulevard', bvd: 'boulevard', boul: 'boulevard',
  allee: 'allee', allees: 'allee', all: 'allee', chemin: 'chemin', che: 'chemin', chem: 'chemin', route: 'route', rte: 'route', place: 'place', pl: 'place',
  impasse: 'impasse', imp: 'impasse', quai: 'quai', qu: 'quai', cours: 'cours', crs: 'cours', square: 'square', sq: 'square',
  esplanade: 'esplanade', esp: 'esplanade', passage: 'passage', pas: 'passage', mail: 'mail', sentier: 'sentier', promenade: 'promenade', parvis: 'parvis',
};
const PETITS_MOTS = new Set(['de', 'du', 'des', 'la', 'le', 'les', 'l', 'd', 'a', 'au', 'aux', 'et', 'en', 'sur', 'bis', 'ter', 'quater']);

const motsDe = (t) => (t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/œ/g, 'oe').split(/[^a-z0-9]+/).filter(Boolean);

/** « Gare SNCF, 27 bd de l'Europe, 44000 Nantes » → { type: 'boulevard', mots: ['europe'], tous: [...], ville: '44000 Nantes' } */
function decouper(adresse, villeTrouvee) {
  const cp = [...adresse.matchAll(/(?<!\d)\d{5}(?!\d)/g)].pop();
  let rue = cp ? adresse.slice(0, cp.index) : adresse;
  let ville = cp ? adresse.slice(cp.index).trim() : '';
  if (!cp) {
    const i = adresse.lastIndexOf(',');
    if (i > 0) { rue = adresse.slice(0, i); ville = adresse.slice(i + 1).trim(); }
  }
  let mots = motsDe(rue);
  // ni code postal ni virgule : « 12 rue de la Paix Nantes »
  const v = motsDe(villeTrouvee);
  if (!ville && v.length && mots.length > v.length && mots.slice(-v.length).join() === v.join()) { mots = mots.slice(0, -v.length); ville = villeTrouvee; }
  const i = mots.findIndex((m) => TYPES_VOIE[m]);
  return { type: i >= 0 ? TYPES_VOIE[mots[i]] : '', mots: (i >= 0 ? mots.slice(i + 1) : mots).filter((m) => !PETITS_MOTS.has(m)), tous: mots, ville };
}

/** Deux mots identiques, à une ou deux erreurs de lecture près (jamais sur les nombres). */
function memeMot(a, b) {
  if (a === b) return true;
  const n = Math.max(a.length, b.length);
  if (n < 5 || /\d/.test(a + b)) return false;
  const max = n >= 8 ? 2 : 1;
  if (Math.abs(a.length - b.length) > max) return false;
  let prec = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prec[j] + 1, cur[j - 1] + 1, prec[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prec = cur;
  }
  return prec[b.length] <= max;
}

/**
 * La rue trouvée porte-t-elle le nom demandé ? On exige le même type de voie (rue, boulevard…)
 * et le dernier mot du nom, celui qui distingue : « rue du Gal de Gaulle » = « Rue du Général de Gaulle ».
 */
export function memeRue(adresse, rueTrouvee, villeTrouvee = '') {
  const d = decouper(adresse, villeTrouvee);
  if (!d.mots.length) return !d.type; // seulement une ville : rien à comparer
  const trouve = motsDe(rueTrouvee);
  const type = TYPES_VOIE[trouve[0]] || '';
  if (d.type && type && d.type !== type) return false;
  const noms = trouve.slice(type ? 1 : 0).filter((m) => !PETITS_MOTS.has(m));
  // « Clinique Jules Verne » n'est pas la « Rue Jules Verne » : sans type de voie, tous les mots doivent y être
  if (!d.type && type && !d.mots.every((m) => /^\d+$/.test(m) || noms.some((n) => memeMot(m, n)))) return false;
  const dernier = noms[noms.length - 1] || trouve[trouve.length - 1];
  return !!dernier && d.tous.some((m) => memeMot(m, dernier));
}

const kmEntre = (a, b) => Math.hypot((a[1] - b[1]) * 111.2, (a[0] - b[0]) * 111.2 * Math.cos(a[1] * Math.PI / 180));

/** Cherche une rue dans la carte des routes de l'IGN, dans la commune demandée. Renvoie null si elle n'y est pas. */
async function rueCarteRoutes(adresse) {
  const { type, mots, ville } = decouper(adresse);
  if (!type || !mots.length || !ville) return null;
  const signal = () => (AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined);
  const jv = await json(`https://data.geopf.fr/geocodage/search?q=${encodeURIComponent(ville)}&type=municipality&index=address&limit=1`, { signal: signal() });
  const com = jv.features && jv.features[0];
  if (!com || com.properties.score < 0.6) return null;
  const [lon, lat] = com.geometry.coordinates;
  const insee = String(com.properties.citycode).replace(/\W/g, '');
  // mots en majuscules sans accent, lettres et chiffres seulement : rien à échapper dans la requête
  const nom = mots[mots.length - 1].toUpperCase();
  const filtre = `BBOX(geometrie,${lon - 0.15},${lat - 0.1},${lon + 0.15},${lat + 0.1},'EPSG:4326') AND insee_commune_gauche='${insee}' AND nom_collaboratif_gauche LIKE '%${nom}'`;
  const j = await json('https://data.geopf.fr/wfs/ows?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=BDTOPO_V3:troncon_de_route'
    + '&OUTPUTFORMAT=application/json&COUNT=500&SRSNAME=EPSG:4326&PROPERTYNAME=nom_collaboratif_gauche,geometrie'
    + `&CQL_FILTER=${encodeURIComponent(filtre)}`, { signal: signal() });
  // même type de voie et tous les mots du nom ; une seule rue possible, sinon on ne devine pas
  const cle = (n) => { const d = decouper(n); return d.type + ' ' + d.mots.join(' '); };
  const voulu = `${type} ${mots.join(' ')}`;
  const pts = (j.features || []).filter((f) => cle(f.properties.nom_collaboratif_gauche || '') === voulu).flatMap((f) => f.geometry.coordinates);
  if (!pts.length) return null;
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const milieu = [(x0 + x1) / 2, (y0 + y1) / 2];
  const p = pts.reduce((m, q) => (kmEntre(q, milieu) < kmEntre(m, milieu) ? q : m)); // un point sur la rue elle-même
  const libelle = adresse.slice(0, adresse.lastIndexOf(ville)).replace(/[\s,]+$/, '');
  const debut = libelle.search(new RegExp(`(?<![A-Za-zÀ-ÿ])(${Object.keys(TYPES_VOIE).join('|')}|allées?)(?![A-Za-zÀ-ÿ])`, 'i'));
  return { lon: p[0], lat: p[1], label: `${libelle.slice(Math.max(debut, 0))} ${com.properties.postcode} ${com.properties.city} (milieu de la rue)`,
    score: kmEntre([x0, y0], [x1, y1]) <= ETENDUE_MAX_KM ? SCORE_CARTE_ROUTES : 0.5 };
}

/** Adresse → { lat, lon, label, score } (ou null si introuvable). */
export async function geocoder(adresse) {
  const q = (adresse || '').trim();
  if (q.length < 5) return null;
  const cle = 'g:' + q.toLowerCase();
  if (cache.has(cle) && !cache.get(cle).autreRue) return cache.get(cle);
  // pas de rue dans le texte : c'est peut-être un lieu (« Gare SNCF, 44000 Nantes »)
  if (sansRue(q)) {
    const lieu = await lieuExact(q, json).catch(() => null);
    if (lieu) { const res = { ...lieu, score: SCORE_LIEU }; cache.set(cle, res); return res; }
  }
  const r = await geocoderListe(q);
  if (r && !r.autreRue) return r;
  try {
    const rue = await rueCarteRoutes(q);
    if (rue) { cache.set(cle, rue); return rue; }
  } catch { /* carte des routes injoignable : on garde l'alerte « pas la même rue » */ }
  return r;
}

/** Le texte ne commence pas par un numéro et ne contient pas de type de voie (rue, boulevard…). */
const sansRue = (q) => { const d = decouper(q); return !/^\d/.test(q) && !d.type && d.mots.length > 0; };

/** Recherche dans la liste officielle des adresses. */
async function geocoderListe(adresse) {
  const q = (adresse || '').trim();
  if (q.length < 5) return null;
  const cle = 'g:' + q.toLowerCase();
  if (cache.has(cle)) return cache.get(cle);
  const params = `q=${encodeURIComponent(q)}&limit=1&lat=${NANTES.lat}&lon=${NANTES.lon}`;
  const urls = [
    `https://data.geopf.fr/geocodage/search?${params}&index=address`,
    `https://api-adresse.data.gouv.fr/search/?${params}`,
  ];
  let derniere;
  for (const u of urls) {
    try {
      const j = await json(u);
      const f = j.features && j.features[0];
      if (!f) return null;
      const res = {
        lon: f.geometry.coordinates[0],
        lat: f.geometry.coordinates[1],
        label: f.properties.label,
        score: f.properties.score,
      };
      if (!memeRue(q, f.properties.street || f.properties.name || '', f.properties.city)) {
        res.autreRue = true;
        res.score = Math.min(res.score, SCORE_AUTRE_RUE);
      }
      cache.set(cle, res);
      return res;
    } catch (e) { derniere = e; }
  }
  throw new Error("Service d'adresses injoignable (" + (derniere && derniere.message) + ')');
}

/**
 * Propositions pendant la frappe : lieux connus d'abord (gares, hôpitaux…), puis adresses de la Base Adresse Nationale.
 * Renvoie jusqu'à 7 [{ label, lat, lon }] ; les coordonnées sont gardées pour le calcul des km.
 */
export async function suggestions(texte) {
  const q = (texte || '').trim();
  if (q.length < 3) return [];
  const [lieux, adresses] = await Promise.all([sansRue(q) ? lieuxProposes(q, json).catch(() => []) : [], adressesProposees(q)]);
  lieux.forEach((x) => cache.set('g:' + x.label.toLowerCase(), { ...x, score: SCORE_LIEU }));
  // un lieu reconnu : 3 adresses au plus derrière (souvent des homonymes d'autres villes)
  return lieux.length ? [...lieux, ...adresses.slice(0, 3)] : adresses;
}

async function adressesProposees(q) {
  const params = `q=${encodeURIComponent(q)}&limit=6&autocomplete=1&lat=${NANTES.lat}&lon=${NANTES.lon}`;
  const urls = [
    `https://data.geopf.fr/geocodage/search?${params}&index=address`,
    `https://api-adresse.data.gouv.fr/search/?${params}`,
  ];
  for (const u of urls) {
    try {
      const j = await json(u);
      const res = (j.features || []).map((f) => ({ label: f.properties.label, lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1], score: 1 }));
      res.forEach((x) => cache.set('g:' + x.label.toLowerCase(), x)); // une adresse choisie n'est plus recherchée
      return res;
    } catch { /* service suivant */ }
  }
  return [];
}

async function routeIgn(a, b) {
  const u = 'https://data.geopf.fr/navigation/itineraire?resource=bdtopo-osrm&profile=car&optimization=fastest'
    + `&start=${a.lon},${a.lat}&end=${b.lon},${b.lat}&distanceUnit=kilometer&timeUnit=minute&getSteps=false&getBbox=false`;
  const j = await json(u);
  if (typeof j.distance !== 'number') throw new Error('réponse IGN inattendue');
  return j.distance;
}

async function routeOrs(a, b, cleOrs) {
  const j = await json('https://api.openrouteservice.org/v2/directions/driving-car', {
    method: 'POST',
    headers: { Authorization: cleOrs, 'Content-Type': 'application/json' },
    body: JSON.stringify({ coordinates: [[a.lon, a.lat], [b.lon, b.lat]] }),
  });
  return j.routes[0].summary.distance / 1000;
}

/** Distance routière en km entre deux points { lat, lon }, arrondie à 0,1 km. */
export async function distanceRoute(a, b, cleOrs) {
  const cle = `r:${a.lat.toFixed(5)},${a.lon.toFixed(5)}>${b.lat.toFixed(5)},${b.lon.toFixed(5)}`;
  if (cache.has(cle)) return cache.get(cle);
  let km, erreur;
  try { km = await routeIgn(a, b); } catch (e) { erreur = e; }
  if (km == null && cleOrs) {
    try { km = await routeOrs(a, b, cleOrs); } catch (e) { erreur = e; }
  }
  if (km == null) throw new Error("Calcul d'itinéraire impossible (" + (erreur && erreur.message) + ')');
  km = Math.round(km * 10) / 10;
  cache.set(cle, km);
  return km;
}
