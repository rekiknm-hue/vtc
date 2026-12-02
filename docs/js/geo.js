// Adresses → coordonnées, et distances par la route.
// Services publics gratuits, sans clé :
//  - adresses : Géoplateforme de l'IGN (Base Adresse Nationale), repli sur api-adresse.data.gouv.fr ;
//  - itinéraires : Géoplateforme de l'IGN (moteur OSRM, voiture, le plus rapide).
// Si une clé OpenRouteService est saisie dans les Réglages, elle sert de repli pour les itinéraires.

const NANTES = { lat: 47.2184, lon: -1.5536 };
const cache = new Map();

async function json(url, opts) {
  const r = await fetch(url, opts);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

/** Adresse → { lat, lon, label, score } (ou null si introuvable). */
export async function geocoder(adresse) {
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
      cache.set(cle, res);
      return res;
    } catch (e) { derniere = e; }
  }
  throw new Error("Service d'adresses injoignable (" + (derniere && derniere.message) + ')');
}

/**
 * Propositions d'adresses pendant la frappe (autocomplétion de la Base Adresse Nationale).
 * Renvoie jusqu'à 6 [{ label, lat, lon }] ; les coordonnées sont gardées pour le calcul des km.
 */
export async function suggestions(texte) {
  const q = (texte || '').trim();
  if (q.length < 4) return [];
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
