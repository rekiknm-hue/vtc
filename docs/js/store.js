// Stockage sur le téléphone (IndexedDB) + réglages (localStorage).
// V1 : les données restent sur le téléphone du frère, avec une sauvegarde à exporter.
// Les comptes chauffeurs (semaine suivante) passeront par une base en ligne :
// tout l'accès aux données passe par ce fichier pour pouvoir le remplacer sans toucher aux écrans.

const DB = 'releve-courses', VERSION = 1, T = 'courses';
let dbp;

function db() {
  if (!dbp) {
    dbp = new Promise((ok, ko) => {
      const r = indexedDB.open(DB, VERSION);
      r.onupgradeneeded = () => r.result.createObjectStore(T, { keyPath: 'id' });
      r.onsuccess = () => ok(r.result);
      r.onerror = () => ko(r.error);
    });
    // demande à Safari / Chrome de ne pas effacer les données en cas de manque de place
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  }
  return dbp;
}

async function tx(mode, f) {
  const d = await db();
  return new Promise((ok, ko) => {
    const t = d.transaction(T, mode);
    const res = f(t.objectStore(T));
    t.oncomplete = () => ok(res && 'result' in res ? res.result : res);
    t.onerror = () => ko(t.error);
  });
}

export const courses = {
  tout: () => tx('readonly', (s) => s.getAll()),
  lire: (id) => tx('readonly', (s) => s.get(id)),
  ecrire: (c) => tx('readwrite', (s) => s.put(c)),
  remplacerTout: async (liste) => {
    await tx('readwrite', (s) => s.clear());
    for (const c of liste) await courses.ecrire(c);
  },
};

const DEFAUTS = {
  domicile: null,          // { adresse, label, lat, lon }
  centre: { adresse: 'Place Royale, 44000 Nantes' }, // point « Nantes centre » (H4, à confirmer)
  rayonPeriph: 4.5,        // km à vol d'oiseau depuis le centre = « dans le périphérique »
  frere: 'Moi',            // nom affiché pour les courses du frère (seules à compter dans les IK)
  chauffeurs: [],          // autres chauffeurs
  cleOrs: '',              // facultatif : clé OpenRouteService (repli des itinéraires)
  derniereSauvegarde: null,
};

export function reglages() {
  try { return { ...DEFAUTS, ...JSON.parse(localStorage.getItem('reglages') || '{}') }; }
  catch { return { ...DEFAUTS }; }
}

export function enregistrerReglages(r) {
  localStorage.setItem('reglages', JSON.stringify(r));
}

export function nouvelId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}
