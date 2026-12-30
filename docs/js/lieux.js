// Lieux connus par leur nom (gares, aéroport, hôpitaux…), pour la barre de recherche d'adresses.
// Source : lieux de l'IGN (Géoplateforme, index « poi »), gratuit et sans clé, complétée par la liste ci-dessous.

// Lieux que l'IGN trouve mal, ou dont l'entrée compte pour les km (gare nord / sud).
// `alias` : autres mots que l'on peut taper. Positions vérifiées dans les bases IGN le 30/12/2026.
const CP_NANTES = '44000 44100 44200 44300'; // Comet n'écrit pas toujours le bon des quatre
const LIEUX_CONNUS = [
  { nom: 'Gare de Nantes (accès nord)', alias: 'jardin des plantes stalingrad', cp: '44000', cps: CP_NANTES, ville: 'Nantes', lat: 47.21784, lon: -1.54193 },
  { nom: 'Gare de Nantes (accès sud)', alias: 'lourmel', cp: '44000', cps: CP_NANTES, ville: 'Nantes', lat: 47.21623, lon: -1.541735 },
  // l'IGN donne encore l'ancienne gare routière, à 1 km de là
  { nom: 'Gare routière de Nantes', alias: 'cars bus', cp: '44000', cps: CP_NANTES, ville: 'Nantes', lat: 47.215795, lon: -1.540179 },
  { nom: 'Aéroport Nantes Atlantique', alias: 'aerogare', cp: '44340', ville: 'Bouguenais', lat: 47.157765, lon: -1.601952 },
  { nom: 'CHU Hôtel-Dieu', alias: 'hopital nantes', cp: '44000', cps: CP_NANTES, ville: 'Nantes', lat: 47.211977, lon: -1.554098 },
  { nom: 'CHU Hôpital Laennec', alias: 'nord nantes', cp: '44800', ville: 'Saint-Herblain', lat: 47.236039, lon: -1.638702 },
  { nom: 'CHU Hôpital Saint-Jacques', alias: 'nantes', cp: '44200', cps: CP_NANTES, ville: 'Nantes', lat: 47.196036, lon: -1.537194 },
  { nom: 'Centre hospitalier de Saint-Nazaire (Cité sanitaire)', alias: 'hopital', cp: '44600', ville: 'Saint-Nazaire', lat: 47.267149, lon: -2.257126 },
  { nom: 'Centre commercial Atlantis', alias: '', cp: '44800', ville: 'Saint-Herblain', lat: 47.220956, lon: -1.629344 },
];

// Lieux utiles pour une course. Écartés exprès : parkings, arrêts de tram, stations de vélos, et
// « aérodrome » (l'IGN place le point au milieu de la piste, « aérogare » est le terminal).
const CATEGORIES = new Set(['gare voyageurs et fret', 'gare voyageurs uniquement', 'gare routière', 'aérogare', 'hôpital', 'etablissement hospitalier',
  'parc des expositions', 'stade', 'divers commercial', 'salle de spectacle ou conférence', 'gare maritime']);
const SANS_NOM = /^([ée]quipement de|zone d'activit)/i;

const MOTS_VIDES = new Set(['de', 'du', 'des', 'la', 'le', 'les', 'l', 'd', 'a', 'au', 'aux', 'et', 'en', 'sur', 'sncf', 'tgv', 'ter', 'fr', 'france']);
const mots = (t) => (t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/c\.\s?h\.\s?u\b\.?/g, 'chu')
  .split(/[^a-z0-9]+/).filter((m) => m && !MOTS_VIDES.has(m));

const label = (l) => `${l.nom}, ${[l.cp, l.ville].filter(Boolean).join(' ')}`;
const metres = (a, b) => Math.hypot((a.lat - b.lat) * 111200, (a.lon - b.lon) * 111200 * Math.cos(a.lat * Math.PI / 180));

/** Tous les mots tapés sont-ils dans le lieu ? (le dernier peut être incomplet pendant la frappe) */
function correspond(demande, lieu, frappe) {
  const dispo = mots(`${lieu.nom} ${lieu.alias || ''} ${lieu.cps || lieu.cp || ''} ${lieu.ville}`);
  return demande.length > 0 && demande.every((m, i) => dispo.some((d) => d === m || (frappe && i === demande.length - 1 && d.startsWith(m))));
}

async function chercher(texte, lireJson, frappe) {
  const demande = mots(texte);
  if (!demande.some((m) => /[a-z]/.test(m))) return [];
  const res = LIEUX_CONNUS.filter((l) => correspond(demande, l, frappe));
  try {
    const q = demande.filter((m) => !/^\d{5}$/.test(m)).join(' ');
    const j = await lireJson(`https://data.geopf.fr/geocodage/search?q=${encodeURIComponent(q)}&index=poi&limit=20&autocomplete=1&lat=47.2184&lon=-1.5536`);
    for (const f of j.features || []) {
      const p = f.properties;
      if (!(p.category || []).some((c) => CATEGORIES.has(c)) || !p.toponym || SANS_NOM.test(p.toponym)) continue;
      const l = { nom: p.toponym, ville: (p.city || [])[0] || '', cp: (p.postcode || [])[0] || '', cps: (p.postcode || []).join(' '), lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] };
      if (correspond(demande, l, frappe) && !res.some((r) => r.nom.toLowerCase() === l.nom.toLowerCase() && r.ville === l.ville || LIEUX_CONNUS.includes(r) && metres(r, l) < 300)) res.push(l);
    }
  } catch { /* IGN injoignable : il reste les lieux connus */ }
  return res;
}

/** Propositions pendant la frappe : [{ label, lat, lon }], au plus 4. */
export async function lieuxProposes(texte, lireJson) {
  return (await chercher(texte, lireJson, true)).slice(0, 4).map((l) => ({ label: label(l), lat: l.lat, lon: l.lon }));
}

// Sans l'un de ces mots, le texte peut désigner autre chose (« Jules Verne » : la clinique ou la rue ?).
const GENRES = new Set(['gare', 'aeroport', 'aerogare', 'chu', 'hopital', 'hospitalier', 'clinique', 'polyclinique', 'stade', 'commercial', 'congres', 'expositions']);

/** Lieu désigné sans ambiguïté, sinon null (« CHU, 44000 Nantes » : plusieurs sites, on ne devine pas). */
export async function lieuExact(texte, lireJson) {
  const res = await chercher(texte, lireJson, false);
  const rendu = (l) => ({ label: label(l), lat: l.lat, lon: l.lon });
  const choisi = res.find((x) => label(x).toLowerCase() === texte.trim().toLowerCase()); // choisi dans la liste
  if (choisi) return rendu(choisi);
  const demande = mots(texte);
  if (!demande.some((m) => GENRES.has(m))) return null;
  // « Gare SNCF, 44000 Nantes » : Gare de Nantes, pas Gare de Chantenay (dont le nom a un mot de plus)
  const nommes = res.filter((x) => mots(x.nom.replace(/\(.*?\)/g, '')).every((m) => demande.includes(m)));
  const l = nommes.length ? nommes : res;
  return l.length && l.every((x) => metres(x, l[0]) < 500) ? rendu(l[0]) : null;
}
