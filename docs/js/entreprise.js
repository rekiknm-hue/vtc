// Contrôles d'identité des chauffeurs : SIRET et immatriculation.
// SIRET : contrôle de la clé (algorithme de Luhn) puis annuaire public des entreprises
// (recherche-entreprises.api.gouv.fr, gratuit, sans clé).
// Immatriculation : pas d'API gratuite et fiable pour retrouver le modèle et la puissance :
// on vérifie seulement le format ; modèle et puissance se lisent sur la carte grise (D.3 et P.6).

/** Garde les chiffres d'un SIRET saisi avec des espaces. */
export const chiffresSiret = (s) => String(s || '').replace(/\D/g, '');

/** Clé de contrôle du SIRET (Luhn ; cas particulier de La Poste). */
export function siretValide(s) {
  const d = chiffresSiret(s);
  if (d.length !== 14) return false;
  if (d.startsWith('356000000')) return [...d].reduce((t, c) => t + Number(c), 0) % 5 === 0;
  let t = 0;
  for (let i = 0; i < 14; i++) {
    let n = Number(d[13 - i]);
    if (i % 2 === 1) { n *= 2; if (n > 9) n -= 9; }
    t += n;
  }
  return t % 10 === 0;
}

/** Immatriculation au format actuel AA-123-AA (ou ancien format FNI), remise en forme. */
export function formaterImmat(s) {
  const b = String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const m = b.match(/^([A-Z]{2})(\d{3})([A-Z]{2})$/);
  if (m) return { ok: true, texte: `${m[1]}-${m[2]}-${m[3]}` };
  if (/^\d{1,4}[A-Z]{1,3}\d{2,3}$/.test(b)) return { ok: true, texte: b }; // ancien format
  return { ok: false, texte: String(s || '').toUpperCase().trim() };
}

/**
 * Cherche le SIRET dans l'annuaire public des entreprises.
 * Renvoie { trouve, nom, adresse, actif, activite, dateCreation } ou { trouve: false }.
 */
export async function verifierSiret(siret) {
  const d = chiffresSiret(siret);
  const r = await fetch(`https://recherche-entreprises.api.gouv.fr/search?q=${d}&page=1&per_page=1`);
  if (!r.ok) throw new Error(`annuaire indisponible (HTTP ${r.status})`);
  const j = await r.json();
  const e = j.results && j.results[0];
  if (!e) return { trouve: false };
  const etab = (e.matching_etablissements || []).find((x) => x.siret === d)
    || (e.siege && e.siege.siret === d ? e.siege : null);
  if (!etab) return { trouve: false, nom: e.nom_complet };
  return {
    trouve: true,
    nom: e.nom_complet || e.nom_raison_sociale || '',
    adresse: etab.adresse || '',
    actif: (etab.etat_administratif || e.etat_administratif) === 'A',
    activite: etab.activite_principale || e.activite_principale || '',
    dateCreation: etab.date_creation || e.date_creation || '',
  };
}

/**
 * Recherche de sociétés dans l'annuaire public, par nom, SIREN ou SIRET.
 * Renvoie jusqu'à 8 propositions [{ nom, siret, adresse, actif, activite, dateCreation }].
 */
export async function rechercherEntreprises(q) {
  const texte = String(q || '').trim();
  const chiffres = chiffresSiret(texte);
  const parNumero = /^[\d\s]+$/.test(texte) && (chiffres.length === 9 || chiffres.length === 14);
  const r = await fetch(`https://recherche-entreprises.api.gouv.fr/search?q=${encodeURIComponent(parNumero ? chiffres : texte)}&page=1&per_page=8`);
  if (!r.ok) throw new Error(`annuaire indisponible (HTTP ${r.status})`);
  const j = await r.json();
  return (j.results || []).map((e) => {
    const etab = (parNumero && chiffres.length === 14 && (e.matching_etablissements || []).find((x) => x.siret === chiffres)) || e.siege || {};
    return {
      nom: e.nom_complet || e.nom_raison_sociale || '',
      siret: etab.siret || '',
      adresse: etab.adresse || '',
      actif: (etab.etat_administratif || e.etat_administratif) === 'A',
      activite: etab.activite_principale || e.activite_principale || '',
      dateCreation: etab.date_creation || e.date_creation || '',
    };
  }).filter((x) => x.siret);
}
