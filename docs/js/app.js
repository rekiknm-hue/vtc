// Écrans de l'appli : Courses (liste + ajout par le bouton +), IK, Chauffeurs, Compte ; fiche et détail d'une course.
import { analyser } from './parse.js';
import { creneau, fraisApproche, montantChauffeur, kmIk, kmCourseRetenus, kmArrondi, volOiseau } from './calc.js';
import { geocoder, distanceRoute, suggestions, SCORE_AUTRE_RUE } from './geo.js';
import { siretValide, chiffresSiret, formaterImmat, rechercherEntreprises } from './entreprise.js';
import { importerUber, releve, periodeMois, periodeAnnee, decaler, lignesBareme } from './ik.js';
import { courses, reglages, enregistrerReglages, nouvelId, session, partage, demarrer, connexion, motDePasseOublie, deconnexion, ouvrirChauffeur, chauffeurs as gestionChauffeurs, ik as donneesIk, oublierLien, creerCompteChauffeur, rattacher, afficherCode, normaliserCode, inviterSuperviseur, supprimerMonCompte, justificatifs, ESPACE, RACINE, allerEspace, entrerDansEspace, changerEspace } from './store.js';

const $ = (s, r = document) => r.querySelector(s);
const vue = $('#vue');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const eur = (x) => (x == null || Number.isNaN(x) ? '—' : x.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €');
// km affichés arrondis au km le plus proche (les distances brutes restent enregistrées)
const km = (x) => (x == null || x === '' || Number.isNaN(+x) ? '—' : kmArrondi(x).toLocaleString('fr-FR') + ' km');
const aujourdhui = () => new Date().toLocaleDateString('sv-SE'); // AAAA-MM-JJ, heure locale
const auteur = () => (session.role === 'chauffeur' ? session.nom : 'Superviseur');
const estChauffeur = () => session.role === 'chauffeur';

// le mois affiché survit au rechargement de la page (glisser vers le bas), pas à la fermeture de l'onglet
const moisGarde = () => { try { const m = sessionStorage.getItem(`moisAffiche${ESPACE}`); return /^\d{4}-\d{2}$/.test(m || '') ? m : null; } catch { return null; } };
// onglet (et course ouverte) gardés aussi au rechargement
const ouGarde = () => { try { return JSON.parse(sessionStorage.getItem(`ouAffiche${ESPACE}`) || 'null'); } catch { return null; } };
const ECRANS_GARDES = ['courses', 'ik', 'chauffeurs', 'compte', 'detail'];
function etatInitial() {
  const ou = ouGarde();
  return { onglet: 'courses', ecran: 'courses', mois: moisGarde() || aujourdhui().slice(0, 7), brouillon: null, idDetail: null,
    ...(ou && ECRANS_GARDES.includes(ou.ecran) ? { onglet: ou.onglet || 'courses', ecran: ou.ecran, idDetail: ou.idDetail || null } : {}) };
}
let etat = etatInitial();

/** Message avec bouton « Annuler » pendant 5 secondes. */
function toastAnnuler(msg, annuler) {
  const t = $('#toast');
  t.innerHTML = `<span>${esc(msg)}</span><button class="annuler">Annuler</button>`;
  t.classList.add('on', 'actif');
  t.querySelector('.annuler').onclick = () => { clearTimeout(toast.t); t.classList.remove('on', 'actif'); annuler(); };
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on', 'actif'), 5000);
}

/** Glisser une course vers la gauche ou la droite dans la liste = la supprimer (annulable 5 s). */
const VERSION = '5.9';
const SEUIL = 90; // px de glissement pour supprimer
// Glisser une course : la supprime ; dans la liste des supprimées, la restaure.
function activerGlissement(liste, restaurer = false) {
  vue.querySelectorAll('.it[data-detail]').forEach((el) => {
    let x0 = null, y0 = 0, dx = 0, horizontal = null;
    el.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; dx = 0; horizontal = null; el.style.transition = 'none'; }, { passive: true });
    el.addEventListener('touchmove', (e) => {
      if (x0 == null) return;
      const mx = e.touches[0].clientX - x0, my = e.touches[0].clientY - y0;
      if (horizontal == null && (Math.abs(mx) > 8 || Math.abs(my) > 8)) horizontal = Math.abs(mx) > Math.abs(my);
      if (!horizontal) return;
      dx = mx;
      el.style.transform = `translateX(${dx}px)`;
      el.style.background = Math.abs(dx) > SEUIL ? (restaurer ? '#dcfce7' : '#fee2e2') : '';
    }, { passive: true });
    el.addEventListener('touchcancel', () => { x0 = null; el.style.transform = ''; el.style.background = ''; });
    el.addEventListener('touchend', async () => {
      if (x0 == null) return;
      x0 = null;
      el.style.transition = 'transform .2s, opacity .2s';
      if (!horizontal || Math.abs(dx) < SEUIL) { el.style.transform = ''; el.style.background = ''; return; }
      el.dataset.glisse = '1'; // évite d'ouvrir la course au relâchement
      el.style.transform = `translateX(${dx > 0 ? '' : '-'}110%)`; el.style.opacity = '0';
      const c = liste.find((x) => x.id === el.dataset.detail);
      try {
        await sauver(c, { supprimee: !restaurer });
        toastAnnuler(restaurer ? 'Course restaurée.' : 'Course supprimée.', async () => { await sauver(c, { supprimee: restaurer }); rendre(); });
        setTimeout(() => rendre(), 220);
      } catch (err) { toast('Suppression impossible : ' + err.message); rendre(); }
    });
  });
}

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.classList.remove('actif'); t.classList.add('on');
  // le temps de lire : 2,6 s minimum, plus pour les messages longs
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), Math.max(2600, String(msg).length * 55));
}

/** Feuille de choix en bas d'écran (remplace les fenêtres du navigateur). Résout la valeur du champ, true, ou false. */
function feuille({ titre, texte = '', champ = null, ok = 'Confirmer', annuler = 'Annuler', danger = false, action = null }) {
  return new Promise((fin) => {
    const v = document.createElement('div');
    v.className = 'voile'; v.id = 'feuilleConf';
    v.innerHTML = `<div class="feuille" role="dialog" aria-label="${esc(titre)}"><div class="poignee"></div><h2>${esc(titre)}</h2>
      ${texte ? `<div class="sm" style="margin:0 4px 14px;white-space:pre-line">${esc(texte)}</div>` : ''}
      ${champ ? `<input id="fcChamp" type="${champ.type || 'text'}" placeholder="${esc(champ.placeholder || '')}" autocomplete="off" style="margin-bottom:12px">` : ''}
      <div id="fcMsg"></div>
      <button class="btn${danger ? ' rouge' : ''}" id="fcOk">${esc(ok)}</button>
      <button class="btn sec" id="fcNon" style="margin-top:8px">${esc(annuler)}</button></div>`;
    document.body.appendChild(v);
    requestAnimationFrame(() => v.classList.add('on'));
    const fermer = (r) => { v.remove(); fin(r); };
    v.addEventListener('click', (e) => { if (e.target === v) fermer(false); });
    v.querySelector('#fcNon').onclick = () => fermer(false);
    v.querySelector('#fcOk').onclick = async () => {
      const val = champ ? v.querySelector('#fcChamp').value : true;
      if (!action) return fermer(val);
      const b = v.querySelector('#fcOk'); b.disabled = true;
      try { await action(val); fermer(val); } catch (e) { v.querySelector('#fcMsg').innerHTML = msgErreur(e); b.disabled = false; }
    };
    if (champ) setTimeout(() => v.querySelector('#fcChamp').focus(), 50);
  });
}
/** Confirmation : première ligne = titre, le reste = explication. */
function confirmer(message, opts = {}) {
  const [titre, ...reste] = String(message).split('\n\n');
  return feuille({ titre, texte: reste.join('\n\n'), ...opts });
}

/** En-tête : un onglet a un grand titre ; un écran ouvert depuis un onglet a en plus `retour` et une ligne `sous` (où l'on est). */
function entete(titre, retour, sous = '') {
  $('#titre').textContent = titre;
  $('#sousTitre').textContent = sous;
  $('.top').classList.toggle('sous', !!retour);
  $('#retour').hidden = !retour;
  $('#retour').onclick = retour || null;
  document.querySelectorAll('.tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.onglet === etat.onglet)));
}

function aller(ecran, extra = {}) {
  etat = { ...etat, ...extra, ecran };
  window.scrollTo(0, 0);
  rendre();
}

document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => {
  etat.onglet = b.dataset.onglet;
  etat.voirSupprimees = false; etat.voirChSuppr = false; etat.sousCompte = ''; etat.filtreAConfirmer = false; etat.filtreForfait = false;
  if (b.dataset.onglet === 'ik') periodeIk = periodeMois(etat.mois); // même mois que l'onglet Courses
  aller(b.dataset.onglet, { brouillon: null });
}));

// ---------- Calculs d'une course ----------

/** Valeurs dérivées (montant, km IK, créneau…) à partir des champs saisis. */
function deriver(c, reg) {
  const kmC = kmCourseRetenus(c);
  const fa = c.approcheManuelle != null && c.approcheManuelle !== ''
    ? { montant: Number(c.approcheManuelle), note: 'saisi à la main' }
    : fraisApproche(c.dansPeriph, c.kmCentre);
  let m = montantChauffeur({ heure: c.heure, date: c.date, kmCourse: kmC, approche: fa.montant, dpr: c.dpr });
  // forfait validé par le superviseur : il remplace la grille
  if (forfaitValide(c)) m = { ...m, montant: Number(c.forfait.montant), detail: 'forfait validé (au lieu de la grille)' };
  const estFrere = !estChauffeur() && (c._frere != null ? c._frere : (!c.chauffeur || c.chauffeur === reg.frere));
  return {
    creneau: creneau(c.heure, c.date),
    kmCourseRetenus: kmC,
    approche: fa.montant,
    approcheNote: fa.note,
    montant: c.statut === 'annulee' || c.supprimee ? 0 : m.montant,
    montantDetail: m.detail,
    montantPeages: c.statut === 'annulee' || c.supprimee ? 0 : totalPeages(c),
    kmIk: estFrere && c.statut !== 'annulee' && !c.supprimee ? kmIk({ kmAller: c.kmAller, kmCourse: kmC, kmRetour: c.kmRetour, dpr: c.dpr }) : 0,
  };
}

/** Forfait et péages d'une course.
 *  forfait = { montant (HT), statut: 'propose' | 'valide' | 'refuse', par, le } : le chauffeur le propose, le superviseur valide.
 *  peages = [{ id, montant (payé, frais réels), libelle, justifs: [{ id }], par, le, retire? }] : un péage retiré reste gardé. */
const forfaitValide = (c) => !!(c.forfait && c.forfait.statut === 'valide' && Number(c.forfait.montant) >= 0);
const forfaitEnAttente = (c) => !!(c.forfait && c.forfait.statut === 'propose');
const peagesActifs = (c) => (c.peages || []).filter((p) => !p.retire);
const totalPeages = (c) => Math.round(peagesActifs(c).reduce((t, p) => t + (Number(p.montant) || 0), 0) * 100) / 100;
const nombreFr = (v) => { const x = parseFloat(String(v ?? '').replace(/\s/g, '').replace(',', '.')); return Number.isFinite(x) && x >= 0 ? Math.round(x * 100) / 100 : null; };

/** Géocode les adresses et calcule les distances par la route. Modifie c. */
async function calculerTrajets(c, reg) {
  const avecDomicile = !estChauffeur() && (!c.chauffeur || c.chauffeur === reg.frere);
  if (avecDomicile && (!reg.domicile || reg.domicile.lat == null)) throw new Error('Adresse du domicile à saisir dans l\'onglet Compte.');
  const [dep, arr] = await Promise.all([geocoder(c.depart), geocoder(c.arrivee)]);
  c.departTrouve = dep ? dep.label : null;
  c.arriveeTrouvee = arr ? arr.label : null;
  c.departScore = dep ? dep.score : null;
  c.arriveeScore = arr ? arr.score : null;
  if (!dep || !arr) throw new Error(!dep ? 'Adresse de départ introuvable.' : "Adresse d'arrivée introuvable.");
  let centre = reg.centre;
  if (centre.lat == null) {
    const g = await geocoder(centre.adresse);
    if (g) { centre = { ...centre, ...g }; reg.centre = centre; if (!estChauffeur()) enregistrerReglages(reg); }
  }
  const dom = reg.domicile;
  const [aller, course, retour, kc] = await Promise.all([
    avecDomicile ? distanceRoute(dom, dep, reg.cleOrs) : Promise.resolve(null),
    distanceRoute(dep, arr, reg.cleOrs),
    avecDomicile ? distanceRoute(arr, dom, reg.cleOrs) : Promise.resolve(null),
    centre.lat != null ? distanceRoute(centre, dep, reg.cleOrs) : Promise.resolve(null),
  ]);
  Object.assign(c, { kmAller: aller, kmCalcules: course, kmRetour: retour, kmCentre: kc });
  c.dansPeriph = centre.lat != null ? volOiseau(centre, dep) <= Number(reg.rayonPeriph) : false;
  c.calculeLe = new Date().toISOString();
}

// ---------- Liste des courses ----------

/** État d'une course en pastilles (liste et détail). */
function pastilles(c, d) {
  const pill = c.supprimee ? '<span class="pill p-ann">supprimée</span>' : c.statut === 'annulee' ? '<span class="pill p-ann">annulée</span>'
    : c.dpr ? '<span class="pill p-dpr">DPR</span>'
      : c.statut === 'confirmee' ? '<span class="pill p-ok">confirmée</span>' : '<span class="pill p-todo">à confirmer</span>';
  return pill + (forfaitEnAttente(c) ? ' <span class="pill p-forf">forfait à valider</span>' : forfaitValide(c) ? ' <span class="pill p-forf">forfait</span>' : '')
    + (d.montantPeages ? ` <span class="pill p-dpr">péages ${eur(d.montantPeages)}</span>` : '');
}

async function ecranCourses() {
  entete('Courses');
  try { sessionStorage.setItem(`moisAffiche${ESPACE}`, etat.mois); } catch { /* navigation privée */ }
  $('#action').innerHTML = '';
  const reg = reglages();
  const n = rendu;
  const toutes = (await courses.tout({ de: `${etat.mois}-01`, a: `${etat.mois}-31` })).sort((a, b) => (b.date + b.heure).localeCompare(a.date + a.heure));
  const duMois = toutes.filter((c) => (c.date || '').startsWith(etat.mois));
  const nbSuppr = duMois.filter((c) => c.supprimee).length;
  const aFaire = (c) => !c.supprimee && c.statut === 'a_confirmer' && !c.dpr && (c.date || '') <= aujourdhui();
  const forfaitAValider = (c) => !c.supprimee && c.statut !== 'annulee' && forfaitEnAttente(c);
  const mois = duMois.filter((c) => etat.voirSupprimees ? c.supprimee : etat.filtreAConfirmer ? aFaire(c) : etat.filtreForfait ? forfaitAValider(c) : !c.supprimee);
  const nbForfaits = duMois.filter(forfaitAValider).length;
  const [a, m] = etat.mois.split('-').map(Number);
  const libMois = new Date(a, m - 1, 1).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });

  let kmIkMois = 0;
  const parChauffeur = {};
  let aConfirmer = 0;
  for (const c of mois) {
    const d = deriver(c, reg);
    kmIkMois += d.kmIk;
    if (c.statut !== 'annulee') {
      const n = c.chauffeur || reg.frere;
      parChauffeur[n] = parChauffeur[n] || { nb: 0, montant: 0, peages: 0 };
      parChauffeur[n].nb++; parChauffeur[n].montant += d.montant; parChauffeur[n].peages += d.montantPeages;
      if (c.statut === 'a_confirmer' && c.date <= aujourdhui()) aConfirmer++;
    }
  }

  let html = `<div class="mois"><button data-mois="-1" aria-label="Mois précédent">‹</button><b>${esc(libMois)}</b><button data-mois="1" aria-label="Mois suivant">›</button></div>`;
  if (etat.voirSupprimees) html += `<div class="alerte" style="background:#f0fdf4;border-color:#bbf7d0;color:#166534">Courses supprimées. Fais glisser une course pour la <b>restaurer</b>.<button class="btn sec" id="sortirSuppr" style="margin-top:10px;min-height:44px;padding:10px">‹ Revenir aux courses</button></div>`;
  if (!estChauffeur()) {
    const rv0 = reg.releve || {};
    const etapes = [['fiche', 'Ton nom et l\'adresse du domicile', !!(reg.domicile && rv0.nom)], ['vehicule', 'Ton véhicule (puissance, immatriculation)', !!rv0.immat],
      ['signature', 'Ta signature (pour le PDF des IK)', !!rv0.signature]];
    if (etapes.some((e) => !e[2])) html += `<div class="card demarrage"><h2>Pour bien démarrer</h2>${etapes.map(([k, t, ok]) => `<button class="etape${ok ? ' ok' : ''}" data-etape="${k}"><span class="coche">${ok ? '✓' : ''}</span><span class="grow">${t}</span>${ok ? '' : '<span class="chev">›</span>'}</button>`).join('')}</div>`;
  }
  if (estChauffeur() && !session.compte && partage) html += `<div class="alerte" style="background:#f0fdf4;border-color:#bbf7d0;color:#166534">Crée ton compte (1 minute) pour te connecter avec ton e-mail, sans garder le lien. <button class="btn vert" id="versCompte" style="margin-top:8px;min-height:44px;padding:10px">Créer mon compte</button></div>`;
  if (etat.filtreForfait) html += `<button class="alerte bandeau" id="filtreForf">Seulement les forfaits à valider · <b>‹ Voir toutes les courses</b></button>`;
  else if (nbForfaits && !estChauffeur() && !etat.voirSupprimees && !etat.filtreAConfirmer) html += `<button class="alerte bandeau" id="filtreForf" style="background:#fff7ed;border-color:#fed7aa;color:#9a3412">${nbForfaits} forfait${nbForfaits > 1 ? 's' : ''} proposé${nbForfaits > 1 ? 's' : ''} par les chauffeurs, à valider · <b>Les voir ›</b></button>`;
  if (etat.filtreForfait) { /* bandeau ci-dessus */ } else if (etat.filtreAConfirmer) html += `<button class="alerte bandeau" id="filtreAC">Seulement les courses à confirmer · <b>‹ Voir toutes les courses</b></button>`;
  else if (aConfirmer && !etat.voirSupprimees) html += `<button class="alerte bandeau" id="filtreAC">${aConfirmer} course${aConfirmer > 1 ? 's' : ''} à confirmer (km réels ou DPR) · <b>Les voir ›</b></button>`;
  const totalDu = Object.values(parChauffeur).reduce((t, x) => t + x.montant, 0);
  const totalPeagesMois = Math.round(Object.values(parChauffeur).reduce((t, x) => t + x.peages, 0) * 100) / 100;
  html += `<div class="card"><div class="row"><div>${estChauffeur()
    ? (session.tva ? `<div class="xs">Montant estimé ce mois (TTC, TVA 10 %)</div><div class="big">≈ ${eur(montantsTva(totalDu, true).ttc)}</div><div class="xs">dont ${eur(montantsTva(totalDu, true).ht)} HT</div>` : `<div class="xs">Montant estimé ce mois (HT)</div><div class="big">≈ ${eur(Math.round(totalDu * 100) / 100)}</div>`) + (totalPeagesMois ? `<div class="xs">+ péages ${eur(totalPeagesMois)}</div>` : '')
    : `<div class="xs">Km IK du mois (${esc(reg.frere)})</div><div class="big">${km(Math.round(kmIkMois * 10) / 10)}</div>`}</div>
    <div style="text-align:right"><div class="xs">Courses</div><div class="big">${mois.filter((c) => c.statut !== 'annulee').length}</div></div></div>`;
  const noms = Object.keys(parChauffeur);
  if (noms.length && !estChauffeur()) {
    html += `<div style="margin-top:8px">` + noms.map((n) => `<div class="kv"><span>${esc(n)} · ${parChauffeur[n].nb} course${parChauffeur[n].nb > 1 ? 's' : ''}</span><span>${(() => { const f = ficheDe(n); const mt = montantsTva(parChauffeur[n].montant, f && f.tva); return (mt.avecTva ? `≈ ${eur(mt.ttc)} TTC` : `≈ ${eur(mt.ht)} HT`) + (parChauffeur[n].peages ? ` <span class="xs">+ péages ${eur(Math.round(parChauffeur[n].peages * 100) / 100)}</span>` : ''); })()}</span></div>`).join('') + `<div class="xs" style="margin-top:6px">Montants des chauffeurs : estimations, susceptibles d'être revues.</div></div>`;
  }
  html += `</div>`;

  if (!mois.length) {
    html += `<div class="vide">Aucune course ce mois-ci.<br><br><button class="btn" data-ajout>Ajouter une course</button></div>`;
  } else {
    let jourCourant = '';
    for (const c of mois) {
      if (c.date !== jourCourant) {
        jourCourant = c.date;
        const lib = c.date ? new Date(c.date + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }) : 'Sans date';
        html += `<div class="jour">${esc(lib)}</div>`;
      }
      const d = deriver(c, reg);
      html += `<button class="it" data-detail="${esc(c.id)}">
        <div class="h">${esc(c.heure || '--:--')}</div>
        <div class="grow"><div class="tr">${esc(lieuCourt(c.depart, c.arrivee))} → ${esc(lieuCourt(c.arrivee, c.depart))}</div>
          <div class="xs">${esc(c.chauffeur || reg.frere)} · ${esc(c.ref || 'sans n°')} ${pastilles(c, d)}</div></div>
        <div class="right"><div class="amt">≈ ${eur(d.montant)}</div><div class="xs">${km(d.kmCourseRetenus)}</div></div>
      </button>`;
    }
  }
  if (!estChauffeur() && (nbSuppr || etat.voirSupprimees)) {
    html += `<button class="btn lien" id="voirSuppr">${etat.voirSupprimees ? '‹ Revenir aux courses' : `Voir les courses supprimées (${nbSuppr})`}</button>`;
  }
  html += `<button class="btn sec" data-export="csv" style="margin-top:16px">Exporter le mois (tableur)</button>`;
  if (!etat.voirSupprimees) html += `<button class="fab" data-ajout aria-label="Ajouter une course"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg></button>`;
  if (n !== rendu) return; // l'utilisateur a changé d'écran entre-temps
  vue.innerHTML = html;
  if ($('#filtreAC')) $('#filtreAC').onclick = () => { etat.filtreAConfirmer = !etat.filtreAConfirmer; rendre(); };
  if ($('#filtreForf')) $('#filtreForf').onclick = () => { etat.filtreForfait = !etat.filtreForfait; etat.filtreAConfirmer = false; rendre(); };
  vue.querySelectorAll('[data-etape]').forEach((b) => b.onclick = () => { etat.onglet = 'compte'; etat.sousCompte = b.dataset.etape; aller('compte'); });
  if ($('#versCompte')) $('#versCompte').onclick = () => { etat.onglet = 'compte'; aller('compte'); };
  if ($('#sortirSuppr')) $('#sortirSuppr').onclick = () => { etat.voirSupprimees = false; rendre(); };
  if ($('#voirSuppr')) $('#voirSuppr').onclick = () => { etat.voirSupprimees = !etat.voirSupprimees; rendre(); };
  if (!estChauffeur()) activerGlissement(mois, !!etat.voirSupprimees);
  // retour d'une course : la liste reprend là où on l'avait laissée
  if (etat.remettre) { window.scrollTo(0, etat.remettre); etat.remettre = 0; }
}

/** Ville du domicile du superviseur (pour « Fait à »). */
function villeDomicile(reg) {
  const d = reg.domicile;
  if (!d) return '';
  for (const x of [d.label, d.adresse]) {
    const m = String(x || '').match(/\d{5}\s+(.+)$/);
    if (m) return m[1].trim();
  }
  return '';
}

/** Lieu court pour la liste : la rue (sans code postal) ; la ville en plus si elle diffère de l'autre bout. */
function lieuCourt(adr, autre) {
  const a = String(adr || '').trim();
  const rue = a.replace(/,?\s*\d{5}\s+.+$/, '').replace(/,\s*$/, '').trim();
  const v = ville(a), v2 = ville(autre);
  if (!rue || rue === a) return v;
  return v && v !== v2 ? `${rue}, ${v}` : rue;
}

function ville(adr) {
  const m = String(adr || '').match(/\d{5}\s+(.+)$/);
  return m ? m[1] : String(adr || '?').slice(0, 24);
}

// ---------- Ajouter : capture ou texte collé ----------

// Le bouton « + » de la liste ouvre un petit menu : capture, SMS collé ou saisie à la main.
function menuAjout() {
  fermerMenu();
  const m = document.createElement('div');
  m.className = 'voile'; m.id = 'menuAjout';
  m.innerHTML = `<div class="feuille" role="dialog" aria-label="Ajouter une course">
    <div class="poignee"></div><h2>Nouvelle course</h2>
    <label class="choix"><input type="file" accept="image/*" id="choixPhoto" hidden><span class="ico">📷</span><span><b>Capture d'écran</b><small>Fiche Comet ou SMS, lue dans le téléphone</small></span></label>
    <button class="choix" id="choixSms"><span class="ico">💬</span><span><b>Coller le SMS</b><small>Copier le texte du SMS, puis le coller</small></span></button>
    <button class="choix" id="choixManuel"><span class="ico">✏️</span><span><b>Saisie à la main</b><small>Remplir les champs soi-même</small></span></button>
    <button class="btn sec" id="choixFermer" style="margin-top:6px">Fermer</button></div>`;
  document.body.appendChild(m);
  requestAnimationFrame(() => m.classList.add('on'));
  m.addEventListener('click', (e) => { if (e.target === m) fermerMenu(); });
  $('#choixFermer').onclick = fermerMenu;
  $('#choixPhoto').onchange = (e) => { const f = e.target.files[0]; fermerMenu(); if (f) aller('ajouter', { fichier: f }); };
  $('#choixSms').onclick = () => { fermerMenu(); aller('ajouter', { fichier: null }); setTimeout(() => $('#texte') && $('#texte').focus(), 50); };
  $('#choixManuel').onclick = () => { fermerMenu(); ouvrirFiche({ source: 'Manuel', manquants: [] }); };
}
function fermerMenu() { const m = $('#menuAjout'); if (m) m.remove(); }

function ecranAjouter() {
  entete('Nouvelle course', () => aller('courses', { fichier: null }), 'Courses');
  $('#action').innerHTML = '';
  const fichier = etat.fichier; etat.fichier = null;
  vue.innerHTML = `
    <div id="lecture"></div>
    <div class="card"><h2>Coller le texte du SMS</h2>
      <textarea id="texte" placeholder="Appui long dans le SMS → Copier, puis coller ici"></textarea>
      <button class="btn" id="lireTexte" style="margin-top:10px">Lire le texte</button></div>
    <label class="btn sec">Choisir une capture d'écran<input type="file" accept="image/*" id="fichier" hidden></label>
    <button class="btn lien" id="manuel">Saisir à la main</button>`;
  const lire = async (f) => {
    const zone = $('#lecture');
    zone.innerHTML = `<div class="card"><div class="sm" id="etape">Préparation de la lecture…</div><div class="prog"><i id="barre"></i></div>
      <div class="xs">La 1re lecture télécharge le moteur (≈ 5 Mo), ensuite c'est plus rapide.</div></div>`;
    try {
      const { lireCapture } = await import('./ocr.js');
      const texte = await lireCapture(f, (p) => {
        $('#etape') && ($('#etape').textContent = `Lecture de la capture… ${p} %`);
        $('#barre') && ($('#barre').style.width = p + '%');
      });
      ouvrirFiche(analyser(texte));
    } catch (err) {
      zone.innerHTML = `<div class="alerte erreur">Lecture impossible : ${esc(err.message)}. Essaie de coller le texte, ou saisis à la main.</div>`;
    }
  };
  $('#fichier').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) lire(f); });
  if (fichier) lire(fichier);
  $('#lireTexte').onclick = () => {
    const t = $('#texte').value.trim();
    if (!t) return toast('Colle d\'abord le texte du SMS.');
    ouvrirFiche(analyser(t));
  };
  $('#manuel').onclick = () => ouvrirFiche({ source: 'Manuel', manquants: [] });
}

function ouvrirFiche(lu) {
  const reg = reglages();
  const c = {
    id: nouvelId(), source: lu.source || 'Manuel', ref: lu.ref || '', assisteur: lu.assisteur || '',
    date: lu.date || '', heure: lu.heure || '', depart: lu.depart || '', arrivee: lu.arrivee || '',
    passagers: lu.passagers || '', kmIndicatif: lu.kmIndicatif || '', chauffeur: estChauffeur() ? session.nom : reg.frere,
    kmAller: null, kmCalcules: null, kmRetour: null, kmCentre: null, dansPeriph: false,
    approcheManuelle: null, kmConfirmes: null, dpr: false, statut: 'a_confirmer', historique: [],
  };
  c._manquants = lu.manquants || [];
  if (!c.date) c.date = aujourdhui();
  aller('fiche', { brouillon: c });
}

// ---------- Fiche (nouvelle course) et détail (course enregistrée) ----------

function champsHtml(c, reg) {
  const manque = (k) => (c._manquants || []).includes(k) ? ' manque' : '';
  const autres = partage ? gestionChauffeurs.liste().filter((x) => x.actif).map((x) => x.nom) : reg.chauffeurs;
  const chauffeurs = estChauffeur() ? [session.nom] : [reg.frere, ...autres.filter((n) => n && n !== reg.frere)];
  if (c.chauffeur && !chauffeurs.includes(c.chauffeur)) chauffeurs.push(c.chauffeur);
  const lbl = (trouve, score) => trouve
    ? `<div class="lbl${score != null && score < 0.5 ? ' ko' : ''}">Trouvé : ${esc(trouve)}${score === SCORE_AUTRE_RUE ? ' (ce n\'est pas la même rue, vérifie)' : score != null && score < 0.5 ? ' (peu sûr, vérifie)' : ''}</div>` : '';
  return `
    <div class="g2">
      <label class="f${manque('date')}"><span>Date</span><input type="date" name="date" value="${esc(c.date)}"></label>
      <label class="f${manque('heure')}"><span>Heure de prise en charge</span><input type="time" name="heure" value="${esc(c.heure)}"></label>
    </div>
    <label class="f${manque('depart')}"><span>Départ (prise en charge)</span><input name="depart" value="${esc(c.depart)}" autocomplete="off" data-adresse placeholder="Adresse ou lieu (gare, hôpital…)"></label>
    ${lbl(c.departTrouve, c.departScore)}
    <label class="f${manque('arrivee')}"><span>Arrivée (dépose)</span><input name="arrivee" value="${esc(c.arrivee)}" autocomplete="off" data-adresse placeholder="Adresse ou lieu (gare, hôpital…)"></label>
    ${lbl(c.arriveeTrouvee, c.arriveeScore)}
    <div class="g2">
      <label class="f"><span>N° de dossier</span><input name="ref" value="${esc(c.ref)}" autocapitalize="characters"></label>
      <label class="f"><span>Assisteur</span><input name="assisteur" value="${esc(c.assisteur)}"></label>
    </div>
    <div class="g2">
      <label class="f"${estChauffeur() ? ' hidden' : ''}><span>Chauffeur</span><select name="chauffeur">${chauffeurs.map((n) => `<option${n === c.chauffeur ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></label>
      <label class="f"><span>Passagers</span><input name="passagers" inputmode="numeric" value="${esc(c.passagers)}"></label>
    </div>`;
}

function resultatHtml(c, reg) {
  if (c.kmCalcules == null && !c.kmManuels) return `<div class="card"><div class="sm">Km pas encore calculés.</div></div>`;
  const d = deriver(c, reg);
  const estFrere = !estChauffeur() && (c._frere != null ? c._frere : (!c.chauffeur || c.chauffeur === reg.frere));
  return `<div class="card"><h2>Calcul</h2>
    <div class="kv"><span>Km de course${c.kmManuels ? ' (saisis à la main, adresse hors liste)' : c.kmConfirmes != null && c.kmConfirmes !== '' ? ' (confirmés)' : ' (par la route)'}</span><span>${km(d.kmCourseRetenus)}</span></div>
    ${c.kmIndicatif ? `<div class="kv"><span>Km indiqués par l'assisteur</span><span>${km(c.kmIndicatif)}</span></div>` : ''}
    <div class="kv"><span>Créneau</span><span><span class="pill p-${d.creneau}">${d.creneau}</span></span></div>
    <div class="kv"><span>Frais d'approche ${c.dansPeriph ? '(dans le périph)' : `(${km(c.kmCentre)} du centre)`}</span><span>${eur(d.approche)}${d.approcheNote ? ` <span class="xs">${esc(d.approcheNote)}</span>` : ''}</span></div>
    <div class="kv"><span>Montant estimé pour le chauffeur (HT${forfaitValide(c) ? ', forfait' : ''})</span><span class="amt">≈ ${eur(d.montant)}</span></div>
    ${forfaitEnAttente(c) ? `<div class="xs" style="color:var(--org)">Forfait de ${eur(Number(c.forfait.montant))} HT proposé, en attente de validation : la grille s'applique d'ici là.</div>` : ''}
    ${d.montantPeages ? `<div class="kv"><span>Péages (frais réels, en plus)</span><span>${eur(d.montantPeages)}</span></div>` : ''}
    <div class="xs" style="margin-top:2px">Estimation, susceptible d'être revue (frais d'approche, km confirmés, vérification du superviseur).</div>
    <div class="xs" style="margin:2px 0 8px">${esc(d.montantDetail)}</div>
    ${estFrere ? `
    <div class="kv"><span>Domicile → prise en charge</span><span>${km(c.kmAller)}</span></div>
    <div class="kv"><span>Dépose → domicile</span><span>${km(c.kmRetour)}</span></div>
    <div class="kv"><span><b>Km IK retenus</b></span><span>${km(d.kmIk)}</span></div>` : `<div class="xs">${estChauffeur() ? 'Montant calculé selon le barème du superviseur.' : `Course d'un autre chauffeur : pas de km IK pour ${esc(reg.frere)}.`}</div>`}
  </div>`;
}

function lireChamps(c) {
  vue.querySelectorAll('[name]').forEach((el) => {
    let v = el.value.trim();
    if (el.name === 'ref') v = v.toUpperCase();
    c[el.name] = v;
  });
}

// Encadré « Km saisis à la main » de la fiche : ouvert à l'enregistrement si une adresse pose problème,
// refermé dès qu'un calcul réussit avec deux adresses sûres.
const KM_HORS_LISTE = "Adresse hors liste : les km ne peuvent pas être calculés. Saisis-les d'après le compteur ou le GPS, puis confirme.";
const KM_PEU_SURS = "Adresse reconnue sans certitude : les km calculés sont peut-être faux. Choisis l'adresse dans la liste proposée puis recalcule, ou saisis les km et confirme.";
const adressePeuSure = (c) => [c.departScore, c.arriveeScore].some((sc) => sc != null && sc < 0.6);
/** Domicile, centre, course modifiée : demande confirmation si l'adresse trouvée n'est pas sûre. */
const confirmerAdresse = (trouvees) => confirmer(`Adresse reconnue sans certitude.\n\nTrouvé : ${trouvees.join('\net ')}\n\nSi ce n'est pas le bon endroit, les km seront faux.`, { ok: 'C\'est le bon endroit', annuler: 'Corriger' });
function fermerKmMain() {
  const bloc = $('#kmMain');
  if (!bloc) return;
  bloc.hidden = true;
  // la confirmation valait pour les anciennes adresses : à refaire si l'encadré se rouvre
  bloc.querySelectorAll('input').forEach((i) => { if (i.type === 'checkbox') i.checked = false; else i.value = ''; });
}

async function ecranFiche() {
  const c = etat.brouillon;
  const reg = reglages();
  entete('Vérifier la course', () => aller('courses', { brouillon: null }), 'Nouvelle course');
  $('#action').innerHTML = '';
  const nbManq = (c._manquants || []).length;
  vue.innerHTML = `
    <div class="alerte" style="${nbManq ? '' : 'background:#eff6ff;border-color:#bfdbfe;color:#1e3a8a'}">
      ${c.source === 'Manuel' ? 'Saisie à la main.' : `Lu depuis ${esc(c.source)}. ${nbManq ? `${nbManq} champ${nbManq > 1 ? 's' : ''} à compléter.` : 'Vérifie les champs, puis calcule.'}`}
      Le nom et le téléphone du client ne sont jamais enregistrés.</div>
    <div class="card">${champsHtml(c, reg)}</div>
    <div id="resultat">${resultatHtml(c, reg)}</div>
    <div id="msg"></div>
    <div class="card" id="kmMain" hidden><h2>Km saisis à la main</h2>
      <div class="alerte" style="margin-bottom:10px">${KM_HORS_LISTE}</div>
      <label class="f"><span>Km de la course (prise en charge → dépose)</span><input id="kmmCourse" inputmode="decimal"></label>
      ${!estChauffeur() ? `<div id="kmmIk" class="g2"><label class="f"><span>Domicile → prise en charge</span><input id="kmmAller" inputmode="decimal"></label>
      <label class="f"><span>Dépose → domicile</span><input id="kmmRetour" inputmode="decimal"></label></div>` : ''}
      <label class="chk"><input type="checkbox" id="kmmOk"> Je confirme ces km</label></div>
    <div class="card"><label class="chk"><input type="checkbox" id="ficheForfait"${c.forfait ? ' checked' : ''}> Forfait au lieu de la grille</label>
      <div id="ficheForfaitZone"${c.forfait ? '' : ' hidden'}>
        <label class="f"><span>Montant du forfait (HT, €)</span><input id="ficheForfaitMt" inputmode="decimal" value="${c.forfait ? esc(String(c.forfait.montant).replace('.', ',')) : ''}"></label>
        <div class="xs">${estChauffeur() ? 'Le superviseur doit le valider. D\'ici là, la grille s\'applique.' : 'Appliqué tout de suite (tu es superviseur).'} Les péages s'ajoutent ensuite, depuis la course enregistrée.</div></div></div>
    <button class="btn sec" id="calculer">Calculer les km</button>
    <button class="btn" id="enregistrer">Enregistrer la course</button>`;
  $('#ficheForfait').onchange = (e) => { $('#ficheForfaitZone').hidden = !e.target.checked; };
  $('#calculer').onclick = () => calculer(c);
  const nombre = (id) => { const el = $('#' + id); if (!el) return null; const v = parseFloat(el.value.replace(',', '.')); return Number.isNaN(v) || v < 0 ? null : v; };
  $('#enregistrer').onclick = async () => {
    lireChamps(c);
    if (!c.date || !c.heure || !c.depart || !c.arrivee) return toast('Date, heure, départ et arrivée sont obligatoires.');
    if ($('#ficheForfait').checked) {
      const mt = nombreFr($('#ficheForfaitMt').value);
      if (mt == null || mt === 0) return toast('Saisis le montant du forfait (HT), ou décoche « Forfait ».');
      c.forfait = { montant: mt, statut: estChauffeur() ? 'propose' : 'valide', par: auteur(), le: new Date().toISOString() };
    } else delete c.forfait;
    if (Math.abs(new Date(c.date + 'T12:00') - new Date()) > 60 * 86400000 && !(await confirmer(`La date ${new Date(c.date + 'T12:00').toLocaleDateString('fr-FR')} est à plus de 2 mois d'aujourd'hui.\n\nC'est bien la bonne date ?`, { ok: 'Oui, enregistrer', annuler: 'Corriger la date' }))) return;
    let calculOk = c.kmCalcules != null && c._calculPour === c.depart + '|' + c.arrivee;
    if (!calculOk) calculOk = await calculer(c);
    // Adresse absente de la liste (introuvable ou reconnue avec peu de certitude) : km saisis et confirmés à la main
    const horsListe = !calculOk || adressePeuSure(c);
    const bloc = $('#kmMain');
    const frere = !estChauffeur() && (!c.chauffeur || c.chauffeur === reg.frere);
    if (!horsListe) { fermerKmMain(); c.kmManuels = false; }
    else {
      if ($('#kmmIk')) $('#kmmIk').hidden = !frere;
      if (bloc.hidden) {
        bloc.hidden = false; $('#msg').innerHTML = '';
        bloc.querySelector('.alerte').textContent = calculOk ? KM_PEU_SURS : KM_HORS_LISTE;
        bloc.scrollIntoView({ behavior: 'smooth', block: 'center' });
        if (!navigator.onLine) {
          bloc.querySelector('.alerte').textContent = 'Pas de réseau : les km ne peuvent pas être calculés. Réessaie « Enregistrer » dès que le réseau revient, ou saisis les km à la main.';
          return toast('Pas de réseau : calcul des km impossible pour l\'instant.');
        }
        return toast('Adresse hors liste : saisis les km à la main, puis confirme.');
      }
      const kc = nombre('kmmCourse'), ka = nombre('kmmAller'), kr = nombre('kmmRetour');
      if (kc == null) return toast('Saisis les km de la course.');
      if (frere && (ka == null || kr == null)) return toast('Saisis aussi les km domicile → prise en charge et dépose → domicile.');
      if (!$('#kmmOk').checked) return toast('Coche « Je confirme ces km ».');
      Object.assign(c, { kmCalcules: null, kmCentre: null, dansPeriph: false, kmAller: frere ? ka : null, kmRetour: frere ? kr : null,
        kmConfirmes: kmArrondi(kc), kmManuels: true, statut: 'confirmee' });
    }
    delete c._manquants; delete c._calculPour;
    Object.assign(c, deriver(c, reg));
    c.creeLe = new Date().toISOString();
    c.historique = [{ le: c.creeLe, par: auteur(), champ: 'Création', avant: '', apres: `depuis ${c.source}` }];
    if (c.kmManuels) c.historique.push({ le: c.creeLe, par: auteur(), champ: 'Km confirmés', avant: '', apres: `${c.kmConfirmes} km saisis à la main (adresse hors liste)` });
    if (c.forfait) c.historique.push({ le: c.creeLe, par: auteur(), champ: 'Forfait', avant: '', apres: `${eur(c.forfait.montant)} HT ${c.forfait.statut === 'valide' ? 'appliqué' : 'proposé (à valider)'}` });
    await courses.ecrire(c);
    toast('Course enregistrée.');
    etat.onglet = 'courses';
    aller('courses', { brouillon: null, mois: c.date.slice(0, 7) });
  };
  if (c.depart && c.arrivee && c.kmCalcules == null && (reg.domicile || estChauffeur())) calculer(c);
}

async function calculer(c) {
  lireChamps(c);
  const reg = reglages();
  const msg = $('#msg'), btn = $('#calculer');
  if (btn) { btn.disabled = true; btn.textContent = 'Calcul en cours…'; }
  try {
    await calculerTrajets(c, reg);
    c._calculPour = c.depart + '|' + c.arrivee;
    if (msg) msg.innerHTML = '';
    if (!adressePeuSure(c)) fermerKmMain();
    else if ($('#kmMain')) $('#kmMain .alerte').textContent = KM_PEU_SURS;
    return true;
  } catch (e) {
    if (msg) msg.innerHTML = `<div class="alerte erreur">${esc(e.message)} ${/introuvable/.test(e.message) ? 'Corrige l\'adresse puis relance.' : ''}</div>`;
    return false;
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Recalculer les km'; }
    const r = $('#resultat');
    if (r) r.innerHTML = resultatHtml(c, reg);
    // met à jour l'affichage « Trouvé : … » sous les adresses
    if (etat.ecran === 'fiche') { const keep = { ...c }; etat.brouillon = keep; rendreChampsSeuls(keep); }
  }
}

function rendreChampsSeuls(c) {
  const carte = vue.querySelector('.card');
  if (carte) carte.innerHTML = champsHtml(c, reglages());
}

// ---------- Détail : confirmer, DPR, modifier, historique ----------

const LIB = { supprimee: 'Supprimée', date: 'Date', heure: 'Heure', depart: 'Départ', arrivee: 'Arrivée', ref: 'N° de dossier', assisteur: 'Assisteur',
  chauffeur: 'Chauffeur', passagers: 'Passagers', kmConfirmes: 'Km confirmés', dpr: 'DPR', statut: 'Statut', approcheManuelle: "Frais d'approche" };

async function ecranDetail() {
  const reg = reglages();
  const n = rendu;
  const c = await courses.lire(etat.idDetail);
  if (n !== rendu) return; // l'utilisateur a changé d'écran entre-temps
  if (!c) return aller('courses');
  const jour = c.date ? new Date(c.date + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' }) : 'sans date';
  entete(`Course · ${jour}`, () => { etat.onglet = 'courses'; aller('courses', { remettre: etat.defil }); },
    [c.heure, estChauffeur() ? '' : c.chauffeur || reg.frere, c.ref].filter(Boolean).join(' · '));
  $('#action').innerHTML = '';
  const kmDefaut = kmArrondi(c.kmConfirmes != null && c.kmConfirmes !== '' ? c.kmConfirmes : (c.kmCalcules ?? 0));
  vue.innerHTML = `
    ${c.statut === 'annulee' ? '<div class="alerte">Course annulée : elle reste dans l\'historique mais ne compte plus.</div>' : ''}
    <div class="card"><div class="trajet"><i></i><span>${esc(c.depart || 'Départ à compléter')}</span><i class="fil"></i><span></span><i class="fin"></i><span>${esc(c.arrivee || 'Arrivée à compléter')}</span></div>${pastilles(c, deriver(c, reg))}</div>
    <div class="card"><h2>Confirmer après la course</h2>
      <div class="seg"><button data-dpr="0" aria-pressed="${!c.dpr}">Course faite</button><button data-dpr="1" aria-pressed="${!!c.dpr}">DPR (client absent)</button></div>
      <div id="zoneKm" ${c.dpr ? 'hidden' : ''}>
        <div class="xs" style="text-align:center">Km de course réels (compteur)</div>
        <div class="step"><button data-pas="-1" aria-label="moins 1 km">−</button><input id="kmConf" inputmode="decimal" value="${esc(String(kmDefaut).replace('.', ','))}"><button data-pas="1" aria-label="plus 1 km">+</button></div>
        <div class="xs" style="text-align:center">Calculé par la route : ${km(c.kmCalcules)}</div>
      </div>
      <button class="btn" id="confirmer" style="margin-top:12px">${c.statut === 'confirmee' ? 'Mettre à jour' : 'Confirmer'}</button>
    </div>
    <div id="resultat">${resultatHtml(c, reg)}</div>
    ${carteForfait(c)}
    ${cartePeages(c)}
    <details class="card repli" ${etat.ouvrirModif ? 'open' : ''}><summary><h2>Modifier la course</h2><span class="xs">adresses, date, n°, chauffeur…</span></summary>${champsHtml(c, reg)}
      ${estChauffeur() ? '' : `<label class="f"><span>Frais d'approche (laisser vide = automatique)</span><input name="approcheManuelle" inputmode="decimal" value="${esc(c.approcheManuelle ?? '')}"></label>`}
      <div id="msg"></div>
      <button class="btn sec" id="modifier">Enregistrer les modifications</button></details>
    <details class="card repli"><summary><h2>Historique</h2><span class="xs">${(c.historique || []).length} entrée${(c.historique || []).length > 1 ? 's' : ''}</span></summary>${(c.historique || []).slice().reverse().map((h) => `
      <div class="hist"><b>${esc(LIB[h.champ] || h.champ)}</b> ${h.avant !== '' && h.avant != null ? `: ${esc(h.avant)} → ` : ': '}${esc(h.apres)}
      <div class="xs">${new Date(h.le).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })} · ${esc(h.par)}</div></div>`).join('')}</details>
    ${c.supprimee ? '<div class="alerte">Course supprimée : elle n\'apparaît plus et ne compte plus, mais reste conservée (historique).</div>' : ''}
    ${c.statut === 'annulee'
    ? '<button class="btn sec" id="annuler" data-v="a_confirmer">Rétablir la course</button>'
    : '<button class="btn warn" id="annuler" data-v="annulee">Annuler la course (client, assisteur)</button>'}
    ${estChauffeur() ? '' : c.supprimee
    ? '<button class="btn sec" id="supprimer" data-v="0" style="margin-top:10px">Restaurer la course</button>'
    : '<button class="btn warn" id="supprimer" data-v="1" style="margin-top:10px;color:var(--red);border-color:var(--red)">Supprimer (doublon, brouillon, erreur)</button>'}`;

  let dpr = !!c.dpr;
  vue.querySelectorAll('[data-dpr]').forEach((b) => b.onclick = () => {
    dpr = b.dataset.dpr === '1';
    vue.querySelectorAll('[data-dpr]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    $('#zoneKm').hidden = dpr;
  });
  vue.querySelectorAll('[data-pas]').forEach((b) => b.onclick = () => {
    const i = $('#kmConf');
    const v = parseFloat(i.value.replace(',', '.')) || 0;
    i.value = String(Math.max(0, Math.round(v + Number(b.dataset.pas)))).replace('.', ',');
  });
  $('#confirmer').onclick = async () => {
    const v = parseFloat($('#kmConf').value.replace(',', '.'));
    const nouv = { dpr, statut: c.statut === 'annulee' ? 'annulee' : 'confirmee' };
    if (!dpr) {
      if (Number.isNaN(v) || v < 0) return toast('Km invalides.');
      nouv.kmConfirmes = kmArrondi(v);
    }
    await sauver(c, nouv);
    toast(dpr ? 'DPR enregistré.' : 'Course confirmée.');
    rendre();
  };
  brancherForfait(c);
  brancherPeages(c);
  $('#modifier').onclick = async () => {
    const copie = { ...c };
    lireChamps(copie);
    if (!vue.querySelector('[name=approcheManuelle]')) copie.approcheManuelle = c.approcheManuelle; // réservé au superviseur
    else if (copie.approcheManuelle === '') copie.approcheManuelle = null;
    else copie.approcheManuelle = Number(String(copie.approcheManuelle).replace(',', '.'));
    const nouv = {};
    for (const k of ['date', 'heure', 'depart', 'arrivee', 'ref', 'assisteur', 'chauffeur', 'passagers', 'approcheManuelle']) {
      if (String(copie[k] ?? '') !== String(c[k] ?? '')) nouv[k] = copie[k];
    }
    if (!Object.keys(nouv).length) return toast('Aucune modification.');
    // course passée au superviseur sans trajets domicile (saisie par un chauffeur) : il faut les calculer pour les IK
    const versFrere = 'chauffeur' in nouv && !estChauffeur() && (!nouv.chauffeur || nouv.chauffeur === reg.frere) && (c.kmAller == null || c.kmRetour == null);
    if (versFrere && !reg.domicile) { $('#msg').innerHTML = '<div class="alerte erreur">Saisis d\'abord l\'adresse du domicile (onglet Compte) : elle sert aux km IK.</div>'; return; }
    if ('depart' in nouv || 'arrivee' in nouv || versFrere) {
      const essai = { ...c, ...nouv };
      try { await calculerTrajets(essai, reg); } catch (e) {
        $('#msg').innerHTML = `<div class="alerte erreur">${esc(e.message)}</div>`;
        return;
      }
      const douteuses = [[essai.departTrouve, essai.departScore], [essai.arriveeTrouvee, essai.arriveeScore]].filter(([, sc]) => sc != null && sc < 0.6).map(([t]) => t);
      if (douteuses.length && !(await confirmerAdresse(douteuses))) return;
      for (const k of ['kmAller', 'kmCalcules', 'kmRetour', 'kmCentre', 'dansPeriph', 'departTrouve', 'arriveeTrouvee', 'departScore', 'arriveeScore', 'calculeLe']) c[k] = essai[k];
    }
    await sauver(c, nouv);
    toast('Modifications enregistrées.');
    rendre();
  };
  if ($('#supprimer')) $('#supprimer').onclick = async (e) => {
    const sup = e.target.dataset.v === '1';
    if (sup && !(await confirmer('Supprimer cette course ?\n\nElle disparaît des listes et des calculs. Elle reste conservée et peut être restaurée.', { ok: 'Supprimer', danger: true }))) return;
    await sauver(c, { supprimee: sup });
    toast(sup ? 'Course supprimée.' : 'Course restaurée.');
    if (sup) { etat.onglet = 'courses'; aller('courses'); } else rendre();
  };
  $('#annuler').onclick = async (e) => {
    const v = e.target.dataset.v;
    if (v === 'annulee' && !(await confirmer('Annuler cette course ?\n\nElle reste visible dans l\'historique mais ne compte plus.', { ok: 'Annuler la course', annuler: 'Garder', danger: true }))) return;
    await sauver(c, { statut: v });
    rendre();
  };
}

// ---------- Forfait (proposé par le chauffeur, validé par le superviseur) ----------

function carteForfait(c) {
  if (c.statut === 'annulee' || c.supprimee) return '';
  const f = c.forfait;
  const sup = !estChauffeur();
  const qui = f ? `<div class="xs">${esc(f.par || '')}${f.le ? ' · ' + new Date(f.le).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : ''}</div>` : '';
  const saisie = (lib, bouton) => `<div id="zoneForfait" hidden>
      <label class="f"><span>${lib}</span><input id="forfaitMt" inputmode="decimal" placeholder="ex. 45"></label>
      <button class="btn sec" id="forfaitProposer">${bouton}</button></div>`;
  let corps;
  if (!f || f.statut === 'refuse') {
    corps = `${f ? `<div class="alerte" style="margin-bottom:10px">Forfait de ${eur(Number(f.montant))} HT refusé : la grille s'applique.</div>${qui}` : '<div class="xs" style="margin-bottom:8px">Par défaut, la course suit la grille (km, approche, minimum).</div>'}
      <label class="chk"><input type="checkbox" id="forfaitCase"> Forfait au lieu de la grille</label>
      ${saisie('Montant du forfait (HT, €)', sup ? 'Appliquer le forfait' : 'Proposer le forfait au superviseur')}`;
  } else if (f.statut === 'propose') {
    corps = `<div class="kv"><span>Forfait proposé</span><span class="amt">${eur(Number(f.montant))} HT</span></div>${qui}
      <div class="alerte" style="margin:8px 0">En attente de validation du superviseur. D'ici là, la grille s'applique.</div>
      ${sup ? '<div class="g2"><button class="btn" id="forfaitValider">Valider</button><button class="btn warn" id="forfaitRefuser">Refuser</button></div>'
    : '<button class="btn sec" id="forfaitRetirer">Retirer ma proposition</button>'}`;
  } else {
    corps = `<div class="kv"><span>Forfait validé</span><span class="amt">${eur(Number(f.montant))} HT</span></div>${qui}
      <div class="xs" style="margin:4px 0 8px">Il remplace la grille pour cette course.</div>
      ${sup ? '<button class="btn sec" id="forfaitGrille">Revenir à la grille</button>' : `<button class="btn lien" id="forfaitAutre">Proposer un autre montant</button>${saisie('Nouveau montant (HT, €)', 'Proposer ce montant')}`}`;
  }
  return `<div class="card" id="carteForfait"><h2>Forfait</h2>${corps}</div>`;
}

function brancherForfait(c) {
  const carte = $('#carteForfait'); if (!carte) return;
  const sup = !estChauffeur();
  const maintenant = () => new Date().toISOString();
  const caseF = $('#forfaitCase');
  if (caseF) caseF.onchange = () => { $('#zoneForfait').hidden = !caseF.checked; if (caseF.checked) $('#forfaitMt').focus(); };
  if ($('#forfaitAutre')) $('#forfaitAutre').onclick = () => { $('#zoneForfait').hidden = false; $('#forfaitAutre').hidden = true; $('#forfaitMt').focus(); };
  const ecrire = async (forfait, note, msg) => { await sauver(c, { forfait: () => forfait }, [{ champ: 'Forfait', ...note }]); toast(msg); rendre(); };
  if ($('#forfaitProposer')) $('#forfaitProposer').onclick = async () => {
    const mt = nombreFr($('#forfaitMt').value);
    if (mt == null || mt === 0) return toast('Saisis le montant du forfait (HT).');
    const f = { montant: mt, statut: sup ? 'valide' : 'propose', par: auteur(), le: maintenant() };
    await ecrire(f, { avant: c.forfait ? `${eur(Number(c.forfait.montant))} HT` : 'grille', apres: `${eur(mt)} HT ${sup ? 'appliqué' : 'proposé (à valider)'}` },
      sup ? 'Forfait appliqué.' : 'Forfait proposé au superviseur.');
  };
  if ($('#forfaitValider')) $('#forfaitValider').onclick = () => ecrire({ ...c.forfait, statut: 'valide', valideLe: maintenant(), validePar: auteur() },
    { apres: `${eur(Number(c.forfait.montant))} HT validé` }, 'Forfait validé.');
  if ($('#forfaitRefuser')) $('#forfaitRefuser').onclick = async () => {
    if (!(await confirmer(`Refuser le forfait de ${eur(Number(c.forfait.montant))} HT ?\n\nLa course reviendra à la grille.`, { ok: 'Refuser', danger: true }))) return;
    ecrire({ ...c.forfait, statut: 'refuse', refuseLe: maintenant(), refusePar: auteur() }, { apres: `${eur(Number(c.forfait.montant))} HT refusé, grille appliquée` }, 'Forfait refusé.');
  };
  if ($('#forfaitRetirer')) $('#forfaitRetirer').onclick = () => ecrire(null, { avant: `${eur(Number(c.forfait.montant))} HT proposé`, apres: 'proposition retirée, grille' }, 'Proposition retirée.');
  if ($('#forfaitGrille')) $('#forfaitGrille').onclick = async () => {
    if (!(await confirmer('Revenir à la grille pour cette course ?\n\nLe forfait reste visible dans l\'historique.', { ok: 'Revenir à la grille' }))) return;
    ecrire({ ...c.forfait, statut: 'refuse', refuseLe: maintenant(), refusePar: auteur() }, { avant: `${eur(Number(c.forfait.montant))} HT`, apres: 'grille appliquée' }, 'Retour à la grille.');
  };
}

// ---------- Péages et justificatifs (photos) ----------

/** Réduit une photo ou une capture (JPEG, ≤ 1600 px, ~600 Ko max) pour la ranger dans la base gratuite. */
async function compresserImage(fichier) {
  const url = URL.createObjectURL(fichier);
  try {
    const img = await new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ko(new Error('image illisible (format non pris en charge)')); i.src = url; });
    let cote = 1600, q = 0.72, data = '';
    for (let essai = 0; essai < 7; essai++) {
      const k = Math.min(1, cote / Math.max(img.naturalWidth, img.naturalHeight));
      const cv = document.createElement('canvas');
      cv.width = Math.max(1, Math.round(img.naturalWidth * k)); cv.height = Math.max(1, Math.round(img.naturalHeight * k));
      const ctx = cv.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height); ctx.drawImage(img, 0, 0, cv.width, cv.height);
      data = cv.toDataURL('image/jpeg', q);
      if (data.length <= 600000) return data;
      cote = Math.round(cote * 0.8); q = Math.max(0.5, q - 0.06);
    }
    return data;
  } finally { URL.revokeObjectURL(url); }
}

function cartePeages(c) {
  if (c.supprimee) return '';
  const actifs = peagesActifs(c), retires = (c.peages || []).filter((p) => p.retire);
  const ligne = (p) => `<div class="peage" data-peage="${esc(p.id)}">
      <div class="row"><div class="grow"><b>${eur(Number(p.montant))}</b> ${p.libelle ? `· ${esc(p.libelle)}` : ''}
        <div class="xs">${esc(p.par || '')}${p.le ? ' · ' + new Date(p.le).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : ''} · ${(p.justifs || []).length ? `${p.justifs.length} justificatif${p.justifs.length > 1 ? 's' : ''}` : '<span style="color:var(--red)">sans justificatif</span>'}</div></div>
        ${p.retire ? '<span class="pill p-ann">retiré</span>' : `<button class="btn lien" data-retirer="${esc(p.id)}" style="width:auto;min-height:40px">Retirer</button>`}</div>
      ${(p.justifs || []).length ? `<div class="vignettes">${p.justifs.map((j) => `<button class="vignette" data-justif="${esc(j.id)}" aria-label="Voir le justificatif"><span class="xs">…</span></button>`).join('')}</div>` : ''}
    </div>`;
  return `<div class="card" id="cartePeages"><h2>Péages${actifs.length ? ` · ${eur(totalPeages(c))}` : ''}</h2>
    ${actifs.length ? actifs.map(ligne).join('') : '<div class="xs" style="margin-bottom:8px">Aucun péage sur cette course.</div>'}
    <div id="zonePeage" hidden>
      <div class="g2"><label class="f"><span>Montant payé (€)</span><input id="peageMt" inputmode="decimal" placeholder="ex. 4,30"></label>
      <label class="f"><span>Lieu (optionnel)</span><input id="peageLib" placeholder="ex. A11 Ancenis"></label></div>
      <div class="xs" style="margin-bottom:6px">Justificatifs : photo du ticket, capture d'écran (télépéage, appli)…</div>
      <label class="btn sec" style="display:flex;justify-content:center;align-items:center">📷 Ajouter des photos ou captures<input type="file" id="peageFichiers" accept="image/*" multiple hidden></label>
      <div class="vignettes" id="peageApercu"></div>
      <button class="btn" id="peageEnreg" style="margin-top:10px">Enregistrer le péage</button>
    </div>
    <button class="btn sec" id="peageAjout">+ Ajouter un péage</button>
    ${retires.length ? `<details class="repli" style="margin-top:8px"><summary><span class="xs">${retires.length} péage${retires.length > 1 ? 's' : ''} retiré${retires.length > 1 ? 's' : ''} (gardé${retires.length > 1 ? 's' : ''})</span></summary>${retires.map(ligne).join('')}</details>` : ''}
    <div class="xs" style="margin-top:8px">Péages remboursés au prix payé, en plus du montant de la course (sans TVA ajoutée).</div>
  </div>`;
}

/** Affiche une image en plein écran (toucher pour fermer). */
function voirImage(data) {
  const o = document.createElement('div');
  o.className = 'plein-ecran';
  o.innerHTML = `<img alt="Justificatif"><button class="btn sec" style="position:fixed;bottom:16px;left:16px;right:16px;width:auto">Fermer</button>`;
  o.querySelector('img').src = data;
  o.onclick = () => o.remove();
  document.body.appendChild(o);
}

function brancherPeages(c) {
  const carte = $('#cartePeages'); if (!carte) return;
  // vignettes des justificatifs enregistrés (chargées une à une)
  carte.querySelectorAll('[data-justif]').forEach(async (b) => {
    const data = await justificatifs.lire({ id: b.dataset.justif, data: ((c.peages || []).flatMap((p) => p.justifs || []).find((j) => j.id === b.dataset.justif) || {}).data });
    if (!data) { b.innerHTML = '<span class="xs">illisible</span>'; return; }
    b.innerHTML = ''; const im = new Image(); im.src = data; im.alt = 'Justificatif'; b.appendChild(im);
    b.onclick = () => voirImage(data);
  });
  const photos = [];
  const apercu = () => {
    $('#peageApercu').innerHTML = photos.map((d, i) => `<button class="vignette" data-sansphoto="${i}" aria-label="Retirer cette photo"><img src="${d}" alt=""><span class="croix">×</span></button>`).join('');
    $('#peageApercu').querySelectorAll('[data-sansphoto]').forEach((b) => b.onclick = () => { photos.splice(Number(b.dataset.sansphoto), 1); apercu(); });
  };
  $('#peageAjout').onclick = () => { $('#zonePeage').hidden = false; $('#peageAjout').hidden = true; $('#peageMt').focus(); };
  $('#peageFichiers').onchange = async (e) => {
    for (const f of [...e.target.files]) {
      try { photos.push(await compresserImage(f)); } catch (err) { toast(`${f.name} : ${err.message}`); }
    }
    e.target.value = ''; apercu();
  };
  $('#peageEnreg').onclick = async () => {
    const mt = nombreFr($('#peageMt').value);
    if (mt == null || mt === 0) return toast('Saisis le montant du péage.');
    if (!photos.length && !(await confirmer('Enregistrer ce péage sans justificatif ?\n\nTu pourras le retirer et le ressaisir avec une photo.', { ok: 'Enregistrer sans photo', annuler: 'Ajouter une photo' }))) return;
    const b = $('#peageEnreg'); b.disabled = true; b.textContent = 'Envoi des photos…';
    try {
      const justifs = [];
      for (const d of photos) justifs.push(await justificatifs.ajouter(c, d));
      const lib = $('#peageLib').value.trim().slice(0, 80);
      const p = { id: 'p' + Date.now().toString(36), montant: mt, libelle: lib, justifs, par: auteur(), le: new Date().toISOString() };
      await sauver(c, { peages: (cur) => [...(cur || []), p] },
        [{ champ: 'Péage', apres: `+ ${eur(mt)}${lib ? ` (${lib})` : ''}, ${justifs.length} justificatif${justifs.length > 1 ? 's' : ''}` }]);
      toast('Péage enregistré.');
      rendre();
    } catch (err) {
      b.disabled = false; b.textContent = 'Enregistrer le péage';
      toast(`Envoi impossible : ${err.message}`);
    }
  };
  carte.querySelectorAll('[data-retirer]').forEach((b) => b.onclick = async () => {
    const p = (c.peages || []).find((x) => x.id === b.dataset.retirer); if (!p) return;
    if (!(await confirmer(`Retirer le péage de ${eur(Number(p.montant))} ?\n\nIl ne compte plus, mais reste gardé avec ses justificatifs.`, { ok: 'Retirer', danger: true }))) return;
    await sauver(c, { peages: (cur) => (cur || []).map((x) => (x.id === p.id ? { ...x, retire: true, retireLe: new Date().toISOString(), retirePar: auteur() } : x)) },
      [{ champ: 'Péage', avant: `${eur(Number(p.montant))}${p.libelle ? ` (${p.libelle})` : ''}`, apres: 'retiré' }]);
    toast('Péage retiré.');
    rendre();
  });
}

/** Enregistre des changements en les traçant dans l'historique (rien ne s'efface). */
async function sauver(c, nouv, notes = []) {
  const reg = reglages();
  const le = new Date().toISOString();
  // Repartir de la version la plus récente : si quelqu'un d'autre a modifié la course entre-temps,
  // ses changements et son historique sont gardés (seuls les champs modifiés ici sont remplacés).
  if (partage) {
    const frais = await courses.lire(c.id).catch(() => null);
    if (frais) { const garde = {}; for (const k of Object.keys(c)) if (k.startsWith('km') || /Trouv|Score|calculeLe|dansPeriph/.test(k)) garde[k] = c[k]; Object.assign(c, frais, ['depart', 'arrivee', 'chauffeur'].some((k) => k in nouv) ? garde : {}); }
  }
  c.historique = c.historique || [];
  for (let [k, v] of Object.entries(nouv)) {
    const avant = c[k];
    // forfait et péages : valeur calculée sur la version la plus récente, historique fourni par l'appelant (notes)
    if (typeof v === 'function') v = v(avant, c);
    if ((v && typeof v === 'object') || (avant && typeof avant === 'object')) {
      if (JSON.stringify(avant ?? null) !== JSON.stringify(v ?? null)) c[k] = v;
      continue;
    }
    if (String(avant ?? '') === String(v ?? '')) continue;
    const f = (x) => (typeof x === 'boolean' ? (x ? 'oui' : 'non') : k === 'statut' ? ({ a_confirmer: 'à confirmer', confirmee: 'confirmée', annulee: 'annulée' }[x] || x) : x ?? '');
    c.historique.push({ le, par: auteur(), champ: k, avant: f(avant), apres: f(v) });
    c[k] = v;
  }
  for (const n of notes) c.historique.push({ le, par: auteur(), avant: '', ...n });
  Object.assign(c, deriver(c, reg));
  await courses.ecrire(c);
}

// ---------- Onglet Chauffeurs (superviseur) ----------

function ecranChauffeurs() {
  const reg = reglages();
  entete('Chauffeurs');
  $('#action').innerHTML = '';
  if (!partage) {
    vue.innerHTML = `<div class="card"><h2>Chauffeurs</h2>
      <label class="f"><span>Un nom par ligne</span><textarea id="chauffeurs" style="min-height:110px">${esc(reg.chauffeurs.join('\n'))}</textarea></label>
      <button class="btn" id="enregCh">Enregistrer</button></div>`;
    $('#enregCh').onclick = () => {
      const r = reglages();
      r.chauffeurs = $('#chauffeurs').value.split('\n').map((x) => x.trim()).filter(Boolean);
      enregistrerReglages(r); toast('Chauffeurs enregistrés.');
    };
    return;
  }
  const tous = gestionChauffeurs.liste();
  const suppr = tous.filter((x) => x.supprime);
  const l = (etat.voirChSuppr ? suppr : tous.filter((x) => !x.supprime)).sort((a, b) => (b.actif - a.actif) || a.nom.localeCompare(b.nom, 'fr'));
  const sousTitre = (ch) => {
    const v = ch.vehicule || {}, so = ch.societe || {};
    const bouts = [v.immat, v.modele, so.nom].filter(Boolean);
    return bouts.length ? bouts.map(esc).join(' · ') : 'Fiche à compléter';
  };
  if (etat.voirChSuppr) {
    vue.innerHTML = `<div class="alerte" style="background:#eff6ff;border-color:#bfdbfe;color:#1e3a8a">Chauffeurs supprimés : leur lien ne marche plus, leurs courses restent dans l'onglet Courses et les exports.</div>
      ${l.map((ch) => `<div class="card ch inactif"><div class="ch-tete"><span class="avatar">${esc((ch.prenom || ch.nom || '?').trim().charAt(0).toUpperCase())}</span>
        <span class="grow"><b>${esc(ch.nom)}</b><span class="xs">${sousTitre(ch)}</span></span></div>
        <div class="ch-actions"><button class="btn sec" data-restaurer="${esc(ch.acces)}">Restaurer</button></div></div>`).join('') || '<div class="vide">Aucun chauffeur supprimé.</div>'}
      <button class="btn lien" id="voirChSuppr">‹ Revenir aux chauffeurs</button>`;
    $('#voirChSuppr').onclick = () => { etat.voirChSuppr = false; rendre(); };
    vue.querySelectorAll('[data-restaurer]').forEach((b) => b.onclick = async () => {
      await gestionChauffeurs.restaurer(b.dataset.restaurer); toast('Chauffeur restauré.'); rendre();
    });
    return;
  }
  vue.innerHTML = `
    <div class="card"><h2>Ajouter un chauffeur</h2>
      <div class="g2" style="grid-template-columns:1fr auto"><input id="nouveauCh" placeholder="Prénom (ou prénom et nom)" autocapitalize="words">
      <button class="btn" id="ajoutCh" style="width:auto;padding:0 18px">Ajouter</button></div>
      <div class="xs" style="margin-top:8px">Chaque chauffeur reçoit une invitation et crée son compte. Il ne voit que ses courses et ce qui lui est dû.</div></div>
    ${l.length ? '' : '<div class="vide">Aucun chauffeur pour l\'instant.</div>'}
    ${l.map((ch) => `<div class="card ch${ch.actif ? '' : ' inactif'}">
      <button class="poubelle" data-suppr="${esc(ch.acces)}" aria-label="Supprimer ${esc(ch.nom)}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6"/></svg></button>
      <button class="ch-tete" data-fiche="${esc(ch.acces)}">
        <span class="avatar">${esc((ch.prenom || ch.nom || '?').trim().charAt(0).toUpperCase())}</span>
        <span class="grow"><b>${esc(ch.nom)}</b><span class="xs">${sousTitre(ch)}</span></span>
        <span>${ch.actif ? `${ch.compte ? '<span class="pill p-ok">compte ✓</span>' : '<span class="pill p-todo">invité</span>'}${ch.siret && !ch.siretVerifie ? ' <span class="pill p-todo">SIRET ?</span>' : ''}${ch.tva ? ' <span class="pill p-ok">TVA 10 %</span>' : ''}` : '<span class="pill p-ann">désactivé</span>'}</span>
      </button>
      <div class="ch-actions"><button class="btn" data-recap="${esc(ch.acces)}">Envoyer le récap</button></div>
      <div class="ch-actions">
        ${ch.actif ? `<button class="btn sec" data-lien="${esc(ch.acces)}">${ch.compte ? 'Renvoyer l\'accès' : 'Envoyer l\'invitation'}</button>` : ''}
        <button class="btn ${ch.actif ? 'warn' : 'sec'}" data-actif="${esc(ch.acces)}" data-v="${ch.actif ? '0' : '1'}">${ch.actif ? 'Désactiver' : 'Réactiver'}</button>
      </div></div>`).join('')}
    ${suppr.length ? `<button class="btn lien" id="voirChSuppr">Voir les chauffeurs supprimés (${suppr.length})</button>` : ''}`;
  if ($('#voirChSuppr')) $('#voirChSuppr').onclick = () => { etat.voirChSuppr = true; rendre(); };
  vue.querySelectorAll('[data-suppr]').forEach((b) => b.onclick = async () => {
    const ch = tous.find((x) => x.acces === b.dataset.suppr);
    if (!(await confirmer(`Supprimer ${ch.nom} ?\n\nIl ne pourra plus se connecter. S'il a déjà des courses, elles sont gardées (onglet Courses, exports) et le chauffeur reste restaurable.`, { ok: 'Supprimer', danger: true }))) return;
    try {
      const r = await gestionChauffeurs.supprimer(ch.acces);
      if (r === 'masque') toastAnnuler(`${ch.nom} supprimé.`, async () => { await gestionChauffeurs.restaurer(ch.acces); rendre(); });
      else toast(`${ch.nom} supprimé (aucune course).`);
      rendre();
    } catch (e) { toast('Suppression impossible : ' + e.message); }
  });
  $('#ajoutCh').onclick = async () => {
    const nom = $('#nouveauCh').value.trim();
    if (!nom) return toast('Saisis le nom du chauffeur.');
    if (nom.toLowerCase() === (reg.frere || '').toLowerCase()) return toast(`« ${nom} » est le nom du superviseur (onglet Compte) : choisis un autre nom.`);
    if (gestionChauffeurs.liste().some((x) => x.nom.toLowerCase() === nom.toLowerCase() && !x.supprime)) return toast('Ce chauffeur existe déjà (ou est désactivé : réactive-le).');
    try {
      const { lien, code } = await gestionChauffeurs.creer(nom);
      toast(`${nom} ajouté. Complète sa fiche, puis envoie-lui son invitation.`);
      aller('ficheChauffeur', { acces: `${lien}-${code}` });
    } catch (e) { toast('Erreur : ' + e.message); }
  };
  vue.querySelectorAll('[data-lien]').forEach((b) => b.onclick = () => envoyerLien(b.dataset.lien));
  vue.querySelectorAll('[data-recap]').forEach((b) => b.onclick = () => feuilleRecap(tous.find((x) => x.acces === b.dataset.recap)));
  vue.querySelectorAll('[data-fiche]').forEach((b) => b.onclick = () => aller('ficheChauffeur', { acces: b.dataset.fiche }));
  vue.querySelectorAll('[data-actif]').forEach((b) => b.onclick = async () => {
    const activer = b.dataset.v === '1';
    if (!activer && !(await confirmer('Désactiver ce chauffeur ?\n\nIl ne pourra plus se connecter ni saisir de courses. Ses courses restent visibles.', { ok: 'Désactiver', danger: true }))) return;
    await gestionChauffeurs.activer(b.dataset.actif, activer); toast(activer ? 'Chauffeur réactivé.' : 'Chauffeur désactivé.'); rendre();
  });
}

async function envoyerLien(acces) {
  const ch = gestionChauffeurs.liste().find((x) => x.acces === acces);
  let texte;
  const appli = `${RACINE}chauffeur/`;
  if (ch.compte) {
    texte = `Bonjour ${ch.prenom || ch.nom}, pour saisir tes courses : ${appli}\nConnecte-toi avec ton e-mail (${ch.compteEmail || 'celui de ton compte'}) et ton mot de passe.`;
  } else {
    let code = null;
    try { code = await gestionChauffeurs.invitation(acces); } catch { /* règles pas encore publiées : ancien lien */ }
    if (code) {
      texte = `Bonjour ${ch.prenom || ch.nom}, crée ton compte pour saisir tes courses : ${gestionChauffeurs.lienInvitation(code)}\nCode d'invitation : ${afficherCode(code)}\nCode valable 7 jours. Tu choisis ton e-mail et ton mot de passe, puis tu te connectes quand tu veux depuis ${appli}`;
    } else {
      const { url, code: c } = gestionChauffeurs.lienDe(acces);
      texte = `Bonjour ${ch.nom}, voici ton accès pour saisir tes courses : ${url}\nCode : ${c}\nSur iPhone : ouvre le lien dans Safari, puis Partager → Sur l'écran d'accueil.`;
    }
  }
  if (navigator.share) {
    try { await navigator.share({ text: texte }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  try { await navigator.clipboard.writeText(texte); toast('Lien et code copiés.'); } catch { prompt('Copie ce texte :', texte); }
}

// ---------- Onglet Compte ----------

function ecranCompteChauffeur() {
  const sup = session.superviseur || {};
  vue.innerHTML = `<div class="card"><h2>Mon accès</h2>
    <div class="kv"><span>Chauffeur</span><span>${esc(session.nom)}</span></div>
    ${session.compte ? `<div class="kv"><span>Compte</span><span>${esc(session.email || '')}</span></div>` : ''}
    <div class="xs" style="margin-top:6px">Tu vois uniquement tes courses et le montant qui t'est dû. Le superviseur voit aussi tes courses.</div></div>
    <div class="card"><h2>Ton superviseur</h2>
    ${sup.nom || sup.societe ? `${sup.nom ? `<div class="kv"><span>Nom</span><span>${esc(sup.nom)}</span></div>` : ''}
    ${sup.societe ? `<div class="kv"><span>Société</span><span>${esc(sup.societe)}</span></div>` : ''}` : '<div class="sm">Ton superviseur n\'a pas encore renseigné son nom ni sa société.</div>'}</div>
    ${session.compte ? '' : `<div class="card bord-ch"><h2>Créer mon compte</h2>
      <div class="sm" style="margin-bottom:8px">Avec un compte, tu te connectes avec ton e-mail et ton mot de passe, sur n'importe quel téléphone, sans garder le lien. Tes courses restent les mêmes.</div>
      ${champsCompte(true)}<div id="msg"></div>
      <button class="btn vert" id="creerCompte">Créer mon compte</button></div>`}
    <button class="btn sec" id="changer">Changer d'espace</button>
    <button class="btn sec" id="deco">Se déconnecter</button>
    ${session.compte ? '<button class="btn lien" id="supCompte" style="color:var(--red);margin-top:8px">Supprimer mon compte</button>' : ''}
    <div class="xs" style="text-align:center;margin-top:12px">Version ${VERSION}</div>`;
  $('#changer').onclick = changerEspace;
  if ($('#supCompte')) $('#supCompte').onclick = () => feuille({
    titre: 'Supprimer mon compte',
    texte: 'Ton compte (e-mail et mot de passe) est effacé. Les courses déjà saisies restent chez ton superviseur : elles prouvent les missions et les montants. Pour confirmer, saisis ton mot de passe.',
    champ: { type: 'password', placeholder: 'Mot de passe' },
    ok: 'Supprimer définitivement', danger: true,
    action: async (mdp) => { await supprimerMonCompte(mdp); },
  });
  $('#deco').onclick = async () => (await confirmer(session.compte ? 'Se déconnecter ?' : 'Se déconnecter ?\n\nIl faudra le lien et le code pour revenir.', { ok: 'Se déconnecter' })) && deconnexion();
  if ($('#creerCompte')) $('#creerCompte').onclick = async () => {
    if (!mdpOk()) return;
    const b = $('#creerCompte'); b.disabled = true;
    try { await creerCompteChauffeur($('#email').value, $('#mdp').value, { acces: session.acces }); toast('Compte créé. Connecte-toi désormais avec ton e-mail.'); rendre(); }
    catch (e) { $('#msg').innerHTML = msgErreur(e); } finally { b.disabled = false; }
  };
}

/** Zone où l'on signe au doigt. valeur() renvoie une image PNG (texte « data: ») ou '' si vide. */
function padSignature(canvas, initiale) {
  const ratio = window.devicePixelRatio || 1;
  const larg = canvas.clientWidth || 300, haut = Math.round(larg / 3);
  canvas.style.height = haut + 'px';
  canvas.width = Math.round(larg * ratio); canvas.height = Math.round(haut * ratio);
  const ctx = canvas.getContext('2d');
  ctx.scale(ratio, ratio); ctx.lineWidth = 2.4; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#111827';
  let vide = !initiale, dessin = false, modifie = false;
  let verrou = !!initiale; // signature enregistrée : figée tant qu'on n'appuie pas sur « Modifier »
  canvas.classList.toggle('verrou', verrou);
  if (initiale) { const img = new Image(); img.onload = () => ctx.drawImage(img, 0, 0, larg, haut); img.src = initiale; }
  const pos = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  canvas.addEventListener('pointerdown', (e) => { if (verrou) return; dessin = true; canvas.setPointerCapture(e.pointerId); const [x, y] = pos(e); ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 0.1, y + 0.1); ctx.stroke(); vide = false; modifie = true; });
  canvas.addEventListener('pointermove', (e) => { if (verrou || !dessin) return; const [x, y] = pos(e); ctx.lineTo(x, y); ctx.stroke(); });
  const fin = () => { dessin = false; };
  canvas.addEventListener('pointerup', fin); canvas.addEventListener('pointercancel', fin);
  return {
    effacer() { ctx.clearRect(0, 0, larg, haut); vide = true; modifie = true; },
    deverrouiller() { verrou = false; canvas.classList.remove('verrou'); },
    valeur() {
      if (vide) return '';
      if (!modifie) return initiale;
      const c = document.createElement('canvas'); c.width = 600; c.height = 200; // taille fixe : image légère
      c.getContext('2d').drawImage(canvas, 0, 0, 600, 200);
      return c.toDataURL('image/png');
    },
  };
}

/** Onglet Compte : un menu, puis une page par sujet (chacune avec son bouton Enregistrer). */
function ecranCompte() {
  const reg = reglages();
  const rv = { ...{ nom: '', societe: '', siret: '', modele: '', immat: '', cv: '5' }, ...(reg.releve || {}) };
  $('#action').innerHTML = '';
  if (estChauffeur()) { entete('Compte'); return ecranCompteChauffeur(); }
  const sec = etat.sousCompte || '';
  const PAGES = {
    fiche: 'Ma fiche', vehicule: 'Mon véhicule', signature: 'Ma signature', approche: 'Frais d\'approche',
    email: 'Envoi des récaps par e-mail', inviter: 'Inviter un superviseur', donnees: 'Sauvegarde', avance: 'Réglages avancés',
  };
  if (!sec) {
    entete('Compte');
    const mail = (reg.envoiMail || {}).url;
    const lignes = [
      ['fiche', '👤', rv.nom || 'Nom, domicile, société', rv.nom ? [reg.domicile ? ville(reg.domicile.adresse) : 'domicile à saisir', rv.societe].filter(Boolean).join(' · ') : 'À compléter : sert au PDF des IK', !rv.nom || !reg.domicile],
      ['vehicule', '🚗', 'Mon véhicule', [rv.modele, rv.immat, rv.cv ? `${rv.cv} CV` : ''].filter(Boolean).join(' · ') || 'Puissance fiscale : sert au barème des IK', !rv.cv],
      ['signature', '✍️', 'Ma signature', rv.signature ? 'Enregistrée, reportée sur le PDF des IK' : 'À dessiner : reportée sur le PDF des IK', !rv.signature],
      ['approche', '📍', 'Frais d\'approche', `Centre : ${reg.centre.adresse} · périph ${String(reg.rayonPeriph).replace('.', ',')} km`],
      ...(partage ? [['email', '✉️', 'Envoi des récaps par e-mail', mail ? 'Activé (depuis ton Gmail)' : 'Pas encore activé']] : []),
      ...(partage ? [['inviter', '🤝', 'Inviter un superviseur', 'Code d\'invitation pour ouvrir un autre espace']] : []),
      ['donnees', '💾', 'Sauvegarde', reg.derniereSauvegarde ? `Dernière : ${new Date(reg.derniereSauvegarde).toLocaleDateString('fr-FR')}` : 'Aucune sauvegarde pour l\'instant'],
      ['avance', '⚙️', 'Réglages avancés', 'Clé de secours des itinéraires'],
    ];
    vue.innerHTML = `
      ${partage ? `<div class="card"><div class="kv"><span>Connecté</span><span>${esc(session.email)}</span></div></div>` : ''}
      <div class="menu">${lignes.map(([k, ico, t, st, todo]) => `<button class="menu-l" data-sec="${k}"><span class="ico">${ico}</span>
        <span class="grow"><b>${esc(t)}</b><small>${esc(st)}</small></span>${todo ? '<span class="pastille" aria-label="à compléter"></span>' : ''}<span class="chev">›</span></button>`).join('')}</div>
      ${partage ? '<button class="btn sec" id="changer" style="margin-top:14px">Changer d\'espace</button><button class="btn warn" id="deco">Se déconnecter</button>' : ''}
      <div class="xs" style="text-align:center;margin-top:12px">Version ${VERSION} · ${partage ? 'base partagée' : 'données sur ce téléphone uniquement'}</div>`;
    vue.querySelectorAll('[data-sec]').forEach((x) => x.onclick = () => { etat.sousCompte = x.dataset.sec; rendre(); window.scrollTo(0, 0); });
    if (partage) $('#changer').onclick = changerEspace;
    if (partage) $('#deco').onclick = async () => (await confirmer('Se déconnecter ?', { ok: 'Se déconnecter' })) && deconnexion();
    return;
  }
  let modifie = false;
  entete(PAGES[sec], async () => {
    if (modifie && !(await confirmer('Quitter sans enregistrer ?\n\nTes modifications seront perdues.', { ok: 'Quitter', annuler: 'Rester' }))) return;
    etat.sousCompte = ''; rendre();
  }, 'Compte');
  const enreg = '<div id="msg"></div><button class="btn" id="enreg">Enregistrer</button>';
  const erreur = (m) => { $('#msg').innerHTML = `<div class="alerte erreur">${esc(m)}</div>`; };
  const fini = (r) => { enregistrerReglages(r); toast('Enregistré.'); etat.sousCompte = ''; rendre(); };
  const page = {
    fiche: () => `<div class="sm" style="margin:4px 4px 8px">Ces informations figurent sur le PDF des IK. Tes chauffeurs voient seulement ton nom et ta société.</div>
      <div class="card"><h2>Identité</h2>
        <label class="f"><span>Nom et prénom</span><input id="rvNom" value="${esc(rv.nom)}" autocapitalize="words" placeholder="ex. Rekik Merwan"></label>
        <label class="f"><span>Adresse du domicile (départ et retour des missions)</span><input id="dom" value="${esc(reg.domicile ? reg.domicile.adresse : '')}" autocomplete="off" data-adresse placeholder="n°, rue, code postal, ville"></label>
        ${reg.domicile && reg.domicile.label ? `<div class="lbl">Trouvé : ${esc(reg.domicile.label)}</div>` : ''}
        <label class="f"><span>Nom affiché pour tes courses dans la liste</span><input id="frere" value="${esc(reg.frere)}"></label></div>
      <div class="card"><h2>Société</h2>
        ${champSociete('rv', rv.siret)}
        <div id="rvResSiret">${rv.siretVerif ? resultatSiret(rv.siretVerif, rv.siret) : ''}</div>
        <label class="f"><span>Nom de la société</span><input id="rvSoc" value="${esc(rv.societe)}"></label>
        <label class="f"><span>Adresse de la société</span><input id="rvAdrSoc" value="${esc(rv.adresseSociete || '')}"></label></div>${enreg}`,
    vehicule: () => `<div class="card"><h2>Véhicule</h2>
        <div class="g2"><label class="f"><span>Immatriculation</span><input id="rvImmat" value="${esc(rv.immat)}" autocapitalize="characters" placeholder="AB-123-CD"></label>
        <label class="f"><span>Puissance (CV)</span><input id="rvCv" inputmode="numeric" value="${esc(rv.cv)}"></label></div>
        <label class="f"><span>Marque et modèle</span><input id="rvModele" value="${esc(rv.modele)}" placeholder="ex. Toyota Auris hybride"></label>
        <div class="xs">Sur la carte grise : marque D.1, modèle D.3, puissance fiscale P.6. La puissance choisit la ligne du barème des IK.</div></div>${enreg}`,
    signature: () => `<div class="card"><h2>Signature</h2>
        <div class="xs" style="margin:-2px 0 8px">Dessine-la avec le doigt : elle est reportée en bas du PDF des IK.</div>
        <canvas id="sig" class="sig" aria-label="Zone de signature"></canvas>
        <div class="row" style="margin-top:6px"><span class="xs" id="sigEtat">${rv.signature ? 'Signature enregistrée (figée).' : 'Pas encore de signature.'}</span>
        <span><button class="btn lien" id="sigModifier" style="width:auto;min-height:36px;padding:4px 8px" ${rv.signature ? '' : 'hidden'}>Modifier</button>
        <button class="btn lien" id="sigEffacer" style="width:auto;min-height:36px;padding:4px 8px" ${rv.signature ? 'hidden' : ''}>Effacer</button></span></div></div>${enreg}`,
    approche: () => `<div class="card"><h2>Frais d'approche des chauffeurs</h2>
        <label class="f"><span>Point « Nantes centre »</span><input id="centre" value="${esc(reg.centre.adresse)}" autocomplete="off" data-adresse></label>
        ${reg.centre.label ? `<div class="lbl">Trouvé : ${esc(reg.centre.label)}</div>` : ''}
        <label class="f"><span>« Dans le périphérique » = à moins de … km du centre (vol d'oiseau)</span><input id="rayon" inputmode="decimal" value="${esc(String(reg.rayonPeriph).replace('.', ','))}"></label>
        <div class="xs">Le montant d'approche reste modifiable sur chaque course.</div></div>${enreg}`,
    email: () => `<div class="card"><h2>Envoi direct des récaps</h2>
        <div class="sm" style="margin-bottom:10px">Gratuit : les e-mails partent de ton Gmail (jusqu'à 100 par jour), PDF en pièce jointe. Installation unique, 10 minutes.</div>
        <a class="btn sec" href="./aide-email.html" target="_blank" rel="noopener">Voir les étapes d'installation</a>
        <button class="btn sec" id="copScript" style="margin-top:8px">1. Copier le script (avec ta clé)</button>
        <label class="f" style="margin-top:10px"><span>2. Coller ici le lien du script (se termine par /exec)</span><input id="mailUrl" value="${esc((reg.envoiMail || {}).url || '')}" autocomplete="off" spellcheck="false" inputmode="url" placeholder="https://script.google.com/macros/s/…/exec"></label>
        <button class="btn sec" id="testMail">3. Tester (m'envoyer un e-mail)</button>
        <div id="mailEtat" class="xs" style="margin-top:6px">${(reg.envoiMail || {}).url ? 'Envoi direct activé.' : 'Pas encore activé.'}</div></div>`,
    inviter: () => `<div class="card"><h2>Inviter un superviseur</h2>
        <div class="sm" style="margin-bottom:10px">Pour qu'une autre personne ouvre son propre espace (ses courses, ses chauffeurs). Elle ne voit rien du tien, et toi rien du sien. Le code ne sert qu'une fois et expire après 7 jours.</div>
        <div id="codeSupZone"></div>
        <button class="btn" id="genSup">Créer et envoyer une invitation</button></div>`,
    donnees: () => `<div class="card"><h2>Sauvegarde</h2>
        <div class="sm" style="margin-bottom:10px">${partage ? 'Les courses sont gardées en ligne. Une copie de temps en temps (Fichiers ou Google Drive) reste prudente.' : 'Les courses sont gardées dans ce téléphone. Fais une sauvegarde chaque semaine (Fichiers ou Google Drive).'}
        ${reg.derniereSauvegarde ? `<br>Dernière : ${new Date(reg.derniereSauvegarde).toLocaleDateString('fr-FR')}` : ''}</div>
        <button class="btn sec" data-export="json">Sauvegarder toutes les courses</button>
        <label class="btn sec" style="margin-top:10px">Restaurer une sauvegarde<input type="file" accept="application/json,.json" id="restaurer" hidden></label>
        <div class="xs" style="margin-top:8px">Restaurer n'efface ni ne remplace rien : seules les courses absentes sont ajoutées.</div></div>`,
    avance: () => `<div class="card"><h2>Itinéraires</h2>
        <label class="f"><span>Clé OpenRouteService (facultatif, secours si le service IGN ne répond pas)</span><input id="ors" value="${esc(reg.cleOrs)}" autocomplete="off" spellcheck="false"></label></div>${enreg}`,
  }[sec];
  if (!page) { etat.sousCompte = ''; return rendre(); }
  vue.innerHTML = page();
  vue.addEventListener('input', () => { modifie = true; }, { once: true });

  if (sec === 'fiche') {
    let verifSiret = rv.siretVerif || null;
    brancherRechercheSociete('rv', { societe: $('#rvSoc'), adresse: $('#rvAdrSoc'), res: $('#rvResSiret') }, (v) => { verifSiret = v; });
    $('#enreg').onclick = async () => {
      const r = reglages();
      const frere = $('#frere').value.trim() || 'Moi';
      if (partage && gestionChauffeurs.liste().some((x) => x.nom.toLowerCase() === frere.toLowerCase())) return erreur('Ce nom est déjà celui d\'un chauffeur : choisis-en un autre.');
      const siret = chiffresSiret($('#rvSiret').value);
      if (siret && !siretValide(siret)) return erreur('SIRET invalide (clé de contrôle).');
      const adr = $('#dom').value.trim();
      const b = $('#enreg'); b.disabled = true;
      try {
        if (adr && (!r.domicile || r.domicile.adresse !== adr || r.domicile.lat == null)) {
          const g = await geocoder(adr);
          if (!g) throw new Error('Adresse du domicile introuvable.');
          if (g.score < 0.6 && !(await confirmerAdresse([g.label]))) { b.disabled = false; return; }
          r.domicile = { adresse: adr, ...g };
        }
        r.frere = frere;
        r.releve = { ...rv, nom: $('#rvNom').value.trim(), societe: $('#rvSoc').value.trim(), siret, adresseSociete: $('#rvAdrSoc').value.trim(),
          siretVerifie: !!(verifSiret && verifSiret.trouve && verifSiret.siret === siret && verifSiret.actif), siretVerif: verifSiret && verifSiret.siret === siret ? verifSiret : null };
        fini(r);
      } catch (e) { erreur(e.message); b.disabled = false; }
    };
  }
  if (sec === 'vehicule') $('#enreg').onclick = () => {
    const r = reglages();
    const im = formaterImmat($('#rvImmat').value);
    const cv = $('#rvCv').value.trim();
    if (cv && !/^\d{1,2}$/.test(cv)) return erreur('Puissance fiscale : un nombre de CV (case P.6 de la carte grise), ex. 5.');
    if ($('#rvImmat').value.trim() && !im.ok) return erreur('Immatriculation non reconnue (format AB-123-CD).');
    r.releve = { ...rv, immat: im.ok ? im.texte : '', cv, modele: $('#rvModele').value.trim() };
    fini(r);
  };
  if (sec === 'signature') {
    const sig = padSignature($('#sig'), rv.signature || '');
    $('#sigEffacer').onclick = () => { sig.effacer(); modifie = true; $('#sigEtat').textContent = 'Signature effacée : appuie sur Enregistrer pour valider.'; };
    $('#sigModifier').onclick = () => {
      sig.deverrouiller(); $('#sigModifier').hidden = true; $('#sigEffacer').hidden = false;
      $('#sigEtat').textContent = 'Tu peux signer à nouveau (Effacer pour repartir de zéro).';
    };
    $('#sig').addEventListener('pointerup', () => { if (!$('#sig').classList.contains('verrou')) { modifie = true; $('#sigEtat').textContent = 'Appuie sur Enregistrer pour garder cette signature.'; } });
    $('#enreg').onclick = () => { const r = reglages(); r.releve = { ...rv, signature: sig.valeur() }; fini(r); };
  }
  if (sec === 'approche') $('#enreg').onclick = async () => {
    const r = reglages();
    const cen = $('#centre').value.trim();
    const rayon = parseFloat($('#rayon').value.replace(',', '.'));
    if (!(rayon > 0 && rayon < 50)) return erreur('Rayon du périphérique : un nombre de km, ex. 4,5.');
    const b = $('#enreg'); b.disabled = true;
    try {
      if (cen && (cen !== r.centre.adresse || r.centre.lat == null)) {
        const g = await geocoder(cen);
        if (!g) throw new Error('Point « Nantes centre » introuvable.');
        if (g.score < 0.6 && !(await confirmerAdresse([g.label]))) { b.disabled = false; return; }
        r.centre = { adresse: cen, ...g };
      }
      r.rayonPeriph = rayon;
      fini(r);
    } catch (e) { erreur(e.message); b.disabled = false; }
  };
  if (sec === 'avance') $('#enreg').onclick = () => { const r = reglages(); r.cleOrs = $('#ors').value.trim(); fini(r); };
  if (sec === 'inviter') $('#genSup').onclick = async () => {
    const b = $('#genSup'); b.disabled = true;
    try {
      const code = await inviterSuperviseur();
      const lien = `${RACINE}superviseur/#s=${code}`;
      $('#codeSupZone').innerHTML = `<div class="kv"><span>Code</span><b>${esc(afficherCode(code))}</b></div><div class="xs" style="margin:4px 0 10px">Valable 7 jours, une seule fois.</div>`;
      const texte = `Bonjour, voici ton invitation pour ouvrir ton espace superviseur (relevé des courses et IK) : ${lien}\nCode : ${afficherCode(code)} (valable 7 jours).`;
      if (navigator.share) { try { await navigator.share({ text: texte }); } catch { /* annulé */ } }
      else { try { await navigator.clipboard.writeText(texte); toast('Invitation copiée.'); } catch { prompt('Copie ce texte :', texte); } }
    } catch (e) { toast('Invitation impossible : ' + texteErreur(e)); }
    finally { b.disabled = false; }
  };
  if (sec === 'email') {
    const confMail = () => {
      const r = reglages();
      if (!r.envoiMail || !r.envoiMail.cle) {
        const a = crypto.getRandomValues(new Uint8Array(18));
        r.envoiMail = { url: '', cle: Array.from(a, (x) => x.toString(16).padStart(2, '0')).join('') };
        enregistrerReglages(r);
      }
      return r.envoiMail;
    };
    modifie = false; vue.addEventListener('input', () => { modifie = false; }); // enregistré automatiquement
    $('#copScript').onclick = async () => {
      const s = scriptGmail(confMail().cle);
      try { await navigator.clipboard.writeText(s); toast('Script copié. Colle-le dans Apps Script.'); } catch { prompt('Copie ce script :', s); }
    };
    $('#mailUrl').onchange = () => {
      const u = $('#mailUrl').value.trim();
      if (u && !/^https:\/\/script\.google\.com\/.+\/exec$/.test(u)) { $('#mailEtat').textContent = 'Lien non reconnu : il doit commencer par https://script.google.com/ et finir par /exec.'; return; }
      const r = reglages(); r.envoiMail = { ...confMail(), url: u }; enregistrerReglages(r);
      $('#mailEtat').textContent = u ? 'Lien enregistré. Fais le test.' : 'Envoi direct désactivé.';
    };
    $('#testMail').onclick = async () => {
      const c = reglages().envoiMail || {};
      if (!c.url) return toast('Colle d\'abord le lien du script.');
      const a = await feuille({ titre: 'Adresse pour le test', champ: { type: 'email', placeholder: session.email || 'ton e-mail' }, ok: 'Envoyer le test' });
      const dest = (a || '').trim() || session.email;
      if (!a && a !== '') return;
      if (!mailValide(dest)) return toast('Adresse e-mail invalide.');
      $('#mailEtat').textContent = 'Envoi du test…';
      try {
        const { jsPDF } = await import('../vendor/jspdf.js');
        const d = new jsPDF(); d.text('Test d\'envoi des recaps : tout fonctionne.', 20, 30);
        const j = await envoyerMailDirect(c, dest, 'Test envoi des récaps', 'Si tu lis cet e-mail avec un PDF joint, l\'envoi direct des récaps fonctionne.', d.output('blob'), 'test.pdf', '');
        $('#mailEtat').textContent = `Test réussi : e-mail envoyé à ${dest}.${j.reste != null ? ` Il reste ${j.reste} envois aujourd'hui.` : ''}`;
      } catch (e) { $('#mailEtat').textContent = 'Échec du test : ' + e.message; }
    };
  }
  if (sec === 'donnees') $('#restaurer').onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      let j; try { j = JSON.parse(await f.text()); } catch { throw new Error('ce fichier n\'est pas une sauvegarde de l\'appli (.json).'); }
      if (!j || !Array.isArray(j.courses)) throw new Error('ce fichier n\'est pas une sauvegarde de l\'appli.');
      if (!(await confirmer(`Importer les ${j.courses.length} courses de la sauvegarde ?\n\nSeules les courses absentes sont ajoutées : rien n'est remplacé ni effacé.`, { ok: 'Importer' }))) return;
      const r = await courses.importer(j.courses);
      // réglages : seulement ceux encore vides (ne remplace ni la fiche, ni la signature, ni le domicile actuels)
      if (j.reglages) { const act = reglages(); const comp = {}; for (const [k, v] of Object.entries(j.reglages)) if (act[k] == null || act[k] === '' || (Array.isArray(act[k]) && !act[k].length)) comp[k] = v; enregistrerReglages({ ...act, ...comp }); }
      toast(`Sauvegarde restaurée : ${r.ajoutees} course${r.ajoutees > 1 ? 's' : ''} ajoutée${r.ajoutees > 1 ? 's' : ''}, ${r.gardees} déjà présente${r.gardees > 1 ? 's' : ''} (gardée${r.gardees > 1 ? 's' : ''} telle${r.gardees > 1 ? 's' : ''} quelle${r.gardees > 1 ? 's' : ''}).`);
      rendre();
    } catch (err) { toast('Restauration impossible : ' + err.message); }
  };
}

// ---------- Exports ----------

async function partager(nom, contenu, type, texte) {
  const fichier = new File([contenu], nom, { type });
  if (navigator.canShare && navigator.canShare({ files: [fichier] })) {
    try { await navigator.share({ files: [fichier], title: nom, ...(texte ? { text: texte } : {}) }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(fichier); a.download = nom;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

async function exporter(type) {
  const reg = reglages();
  const toutes = await courses.tout(type === 'json' ? null : { de: `${etat.mois}-01`, a: `${etat.mois}-31` });
  if (type === 'json') {
    const r = { ...reg }; delete r.cleOrs; delete r.envoiMail; // les clés ne quittent pas le téléphone
    await partager(`sauvegarde-courses-${aujourdhui()}.json`, JSON.stringify({ version: 1, exporteLe: new Date().toISOString(), reglages: r, courses: toutes }, null, 1), 'application/json');
    reg.derniereSauvegarde = new Date().toISOString(); enregistrerReglages(reg);
    return;
  }
  const mois = toutes.filter((c) => !c.supprimee && (c.date || '').startsWith(etat.mois)).sort((a, b) => (a.date + a.heure).localeCompare(b.date + b.heure));
  const col = ['Date', 'Heure', 'N° dossier', 'Assisteur', 'Chauffeur', 'Départ', 'Arrivée', 'Km domicile→PEC', 'Km course', 'Km dépose→domicile', 'Km IK', 'Créneau', 'Approche €', 'Montant HT €', 'DPR', 'Statut', 'Forfait HT €', 'Forfait statut', 'Péages €', 'Nb justificatifs'];
  const num = (x) => (x == null || x === '' ? '' : String(x).replace('.', ','));
  const lignes = mois.map((c) => {
    const d = deriver(c, reg);
    return [c.date, c.heure, c.ref, c.assisteur, c.chauffeur, c.depart, c.arrivee, num(c.kmAller == null ? null : kmArrondi(c.kmAller)), num(d.kmCourseRetenus), num(c.kmRetour == null ? null : kmArrondi(c.kmRetour)), num(d.kmIk), d.creneau, num(d.approche), num(d.montant), c.dpr ? 'oui' : '', c.statut,
      c.forfait ? num(c.forfait.montant) : '', c.forfait ? ({ propose: 'à valider', valide: 'validé', refuse: 'refusé' }[c.forfait.statut] || '') : '',
      d.montantPeages ? num(d.montantPeages) : '', peagesActifs(c).reduce((t, p) => t + (p.justifs || []).length, 0) || ''];
  });
  const csv = '﻿' + [col, ...lignes].map((l) => l.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(';')).join('\r\n');
  await partager(`courses-${etat.mois}.csv`, csv, 'text/csv');
}

// ---------- Événements communs ----------

// ---------- Adresses : propositions pendant la frappe ----------

let minuteurAdresse = null;
function listeAdresses(input) {
  const hote = input.closest('label') || input;
  let l = hote.nextElementSibling;
  if (!l || !l.classList.contains('liste-adr')) {
    l = document.createElement('div'); l.className = 'liste-ent liste-adr'; l.hidden = true;
    hote.after(l);
  }
  return l;
}
vue.addEventListener('input', (e) => {
  const input = e.target;
  if (!input.matches('[data-adresse]')) return;
  input.dataset.choisie = '';
  const ok = input.closest('label')?.querySelector('.adr-ok'); if (ok) ok.remove();
  clearTimeout(minuteurAdresse);
  const l = listeAdresses(input);
  if (input.value.trim().length < 3) { l.hidden = true; return; }
  minuteurAdresse = setTimeout(async () => {
    const res = await suggestions(input.value).catch(() => []);
    if (document.activeElement !== input) return;
    if (!res.length) { l.innerHTML = '<div class="xs" style="padding:10px 12px">Rien trouvé : vérifie le numéro, la rue et la ville, ou le nom du lieu.</div>'; l.hidden = false; return; }
    l.innerHTML = res.map((a, i) => `<button type="button" class="ent" data-adr="${i}">${esc(a.label)}</button>`).join('');
    l.hidden = false;
    l.querySelectorAll('[data-adr]').forEach((b) => b.addEventListener('pointerdown', (ev) => {
      ev.preventDefault(); // garde le clavier ouvert le temps du choix
      input.value = res[Number(b.dataset.adr)].label; input.dataset.choisie = '1';
      l.hidden = true;
      const lab = input.closest('label');
      if (lab && !lab.querySelector('.adr-ok')) lab.insertAdjacentHTML('beforeend', '<span class="adr-ok">✓ Adresse reconnue</span>');
      lab?.classList.remove('manque');
    }));
  }, 250);
});
vue.addEventListener('focusout', (e) => {
  if (!e.target.matches('[data-adresse]')) return;
  const l = listeAdresses(e.target);
  setTimeout(() => { l.hidden = true; }, 150);
});

vue.addEventListener('click', (e) => {
  if (e.target.closest('[data-ajout]')) return menuAjout();
  const t = e.target.closest('[data-detail],[data-aller],[data-mois],[data-export]');
  if (!t) return;
  if (t.dataset.glisse) return;
  if (t.dataset.detail) aller('detail', { idDetail: t.dataset.detail, defil: window.scrollY });
  else if (t.dataset.aller) { etat.onglet = t.dataset.aller; aller(t.dataset.aller); }
  else if (t.dataset.mois) {
    const [a, m] = etat.mois.split('-').map(Number);
    const d = new Date(a, m - 1 + Number(t.dataset.mois), 1);
    aller('courses', { mois: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` });
  } else if (t.dataset.export) exporter(t.dataset.export).catch((err) => toast('Export impossible : ' + err.message));
});

// ---------- Fiche chauffeur (superviseur) ----------

function ecranFicheChauffeur() {
  const ch = gestionChauffeurs.liste().find((x) => x.acces === etat.acces);
  if (!ch) return aller('chauffeurs');
  entete(ch.nom, () => aller('chauffeurs'), 'Fiche chauffeur');
  $('#action').innerHTML = '';
  const v = ch.vehicule || {}, so = ch.societe || {};
  const verif = ch.siretVerif;
  vue.innerHTML = `
    <div class="card"><h2>Identité</h2>
      <div class="g2"><label class="f"><span>Prénom</span><input id="fPrenom" value="${esc(ch.prenom ?? ch.nom)}" autocapitalize="words"></label>
      <label class="f"><span>Nom</span><input id="fNom" value="${esc(ch.nomFamille ?? '')}" autocapitalize="characters"></label></div>
      <div class="g2"><label class="f"><span>Téléphone</span><input id="fTel" type="tel" value="${esc(ch.telephone ?? '')}"></label>
      <label class="f"><span>E-mail</span><input id="fMail" type="email" value="${esc(ch.email ?? '')}" autocapitalize="off"></label></div>
      <div class="xs">Nom affiché dans l'appli : prénom + nom. Téléphone et e-mail servent à lui envoyer son lien et son récap.</div></div>
    <div class="card"><h2>Véhicule</h2>
      <div class="g2"><label class="f"><span>Immatriculation</span><input id="fImmat" value="${esc(v.immat ?? '')}" autocapitalize="characters" placeholder="AB-123-CD"></label>
      <label class="f"><span>Puissance (CV)</span><input id="fCv" inputmode="numeric" value="${esc(v.cv ?? '')}"></label></div>
      <label class="f"><span>Marque et modèle</span><input id="fModele" value="${esc(v.modele ?? '')}"></label>
      <label class="f"><span>Énergie</span><select id="fEnergie">${['', 'Hybride', 'Essence', 'Diesel', 'Électrique', 'GPL'].map((e) => `<option${e === (v.energie || '') ? ' selected' : ''}>${e}</option>`).join('')}</select></label>
      <div class="xs">Sur la carte grise : marque D.1, modèle D.3, puissance fiscale P.6 (pas de recherche gratuite par plaque).</div></div>
    <div class="card"><h2>Société</h2>
      ${champSociete('f', so.siret ?? '')}
      <div id="resSiret">${verif ? resultatSiret(verif, so.siret) : ''}</div>
      <label class="f"><span>Nom de la société</span><input id="fSociete" value="${esc(so.nom ?? '')}"></label>
      <label class="f"><span>Adresse de la société</span><input id="fAdrSoc" value="${esc(so.adresse ?? '')}"></label>
      <label class="f"><span>TVA</span><select id="fTva"><option value="0"${ch.tva ? '' : ' selected'}>Sans TVA : montants HT (micro-entreprise, franchise)</option><option value="1"${ch.tva ? ' selected' : ''}>Avec TVA : HT + 10 % (TTC)</option></select></label>
      <div class="xs">Les tarifs saisis sont HT. « Avec TVA » ajoute 10 % au total du récap mensuel.</div></div>
    <div id="msg"></div>
    <button class="btn" id="enregFiche">Enregistrer la fiche</button>
    <div class="card" style="margin-top:16px"><h2>Récap du mois</h2>
      <div class="xs" style="margin:-2px 0 10px">PDF de ses courses et du montant dû, envoyé par e-mail et SMS (mois au choix).</div>
      <button class="btn sec" id="envRecap">Envoyer le récap</button></div>
    <div class="card"><h2>Accès</h2>
      ${ch.compte ? `<div class="kv"><span>Compte</span><span><span class="pill p-ok">créé</span> ${esc(ch.compteEmail || '')}</span></div>
        <div class="xs" style="margin:6px 0 10px">Il se connecte avec son e-mail et son mot de passe (« Mot de passe oublié » s'il l'a perdu). Il change d'adresse e-mail ? « Réinitialiser l'accès » plus bas, puis renvoie-lui l'invitation.</div>
        <button class="btn sec" id="envLien">Renvoyer l'accès</button>`
      : `<div class="kv"><span>Code d'invitation</span><span id="codeInv">${ch.invitation ? esc(afficherCode(ch.invitation)) : '—'}</span></div>
        <div class="xs" style="margin:6px 0 10px">Il ouvre le lien d'invitation (code déjà rempli), choisit son e-mail et son mot de passe. Le code ne sert qu'une fois.</div>
        <button class="btn sec" id="envLien">Envoyer l'invitation</button>`}
      <div class="xs" style="margin:14px 0 8px">En cas de doute (lien transféré, compte piraté) : tout repart à zéro, il faudra une nouvelle invitation. Ses courses sont gardées.</div>
      <button class="btn warn" id="regen">Réinitialiser l'accès</button></div>`;
  $('#envLien').onclick = () => envoyerLien(ch.acces);
  if ($('#detacher')) $('#detacher').onclick = async () => {
    if (!(await confirmer(`Détacher le compte de ${ch.nom} ?\n\nIl ne pourra plus se connecter avec ce compte. Ses courses sont gardées. Envoie-lui ensuite une nouvelle invitation.`))) return;
    try { await gestionChauffeurs.detacher(ch.acces); toast('Compte détaché.'); rendre(); } catch (e) { toast('Impossible : ' + e.message); }
  };
  $('#regen').onclick = async () => {
    if (!(await confirmer(`Réinitialiser l'accès de ${ch.nom} ?\n\nSon ancien lien et son compte ne marcheront plus. Ses courses sont gardées. Envoie-lui ensuite la nouvelle invitation.`, { ok: 'Réinitialiser', danger: true }))) return;
    const b = $('#regen'); b.disabled = true; b.textContent = 'Réinitialisation…';
    try {
      const nouvel = await gestionChauffeurs.regenerer(ch.acces);
      toast('Accès réinitialisé. Envoie-lui la nouvelle invitation.');
      aller('ficheChauffeur', { acces: nouvel });
    } catch (e) { toast('Régénération impossible : ' + e.message); b.disabled = false; b.textContent = 'Réinitialiser l\'accès'; }
  };
  $('#envRecap').onclick = () => feuilleRecap(gestionChauffeurs.liste().find((x) => x.acces === ch.acces) || ch);

  let derniere = verif || null;
  brancherRechercheSociete('f', { societe: $('#fSociete'), adresse: $('#fAdrSoc'), res: $('#resSiret') }, (v) => { derniere = v; });
  $('#enregFiche').onclick = async () => {
    const prenom = $('#fPrenom').value.trim(), nomFamille = $('#fNom').value.trim();
    if (!prenom) return toast('Le prénom est obligatoire.');
    const nom = `${prenom} ${nomFamille}`.trim();
    if (gestionChauffeurs.liste().some((x) => x.acces !== ch.acces && x.nom.toLowerCase() === nom.toLowerCase())) return toast('Un autre chauffeur porte déjà ce nom.');
    if (nom.toLowerCase() === (reglages().frere || '').toLowerCase()) return toast('Ce nom est celui du superviseur (onglet Compte) : choisis-en un autre.');
    const im = formaterImmat($('#fImmat').value);
    if ($('#fImmat').value.trim() && !im.ok) return toast('Immatriculation non reconnue (format AB-123-CD).');
    const siret = chiffresSiret($('#fSiret').value);
    if (siret && !siretValide(siret)) return toast('SIRET invalide.');
    const champs = {
      nom, prenom, nomFamille, telephone: $('#fTel').value.trim(), email: $('#fMail').value.trim(),
      vehicule: { immat: im.texte, modele: $('#fModele').value.trim(), cv: $('#fCv').value.trim(), energie: $('#fEnergie').value },
      societe: { nom: $('#fSociete').value.trim(), siret, adresse: $('#fAdrSoc').value.trim() },
      siretVerifie: !!(derniere && derniere.trouve && derniere.siret === siret && derniere.actif),
      siretVerif: derniere && derniere.siret === siret ? derniere : null,
      tva: $('#fTva').value === '1',
    };
    try {
      await gestionChauffeurs.maj(ch.acces, champs);
      toast('Fiche enregistrée.');
      aller('chauffeurs');
    } catch (e) { $('#msg').innerHTML = `<div class="alerte erreur">${esc(e.message)}</div>`; }
  };
}

/** Champ SIRET avec loupe : on tape un SIRET (ou un nom de société) puis on cherche dans l'annuaire. */
function champSociete(prefixe, siret) {
  return `<label class="f"><span>SIRET ou nom de la société, puis la loupe</span>
    <span class="champ-loupe"><input id="${prefixe}Siret" value="${esc(String(siret || '').replace(/^(\d{3})(\d{3})(\d{3})(\d{5})$/, '$1 $2 $3 $4'))}" autocomplete="off" enterkeyhint="search" placeholder="ex. 732 829 320 00074 ou nom">
    <button type="button" class="loupe" id="${prefixe}Loupe" aria-label="Rechercher la société"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg></button></span></label>
    <div id="${prefixe}Liste" class="liste-ent" hidden></div>`;
}

/** Recherche dans l'annuaire public et remplit société, SIRET et adresse au choix d'une ligne. */
function brancherRechercheSociete(prefixe, champs, surChoix) {
  const siret = $(`#${prefixe}Siret`), loupe = $(`#${prefixe}Loupe`), liste = $(`#${prefixe}Liste`);
  const choisir = (e) => {
    const v = { trouve: true, nom: e.nom, adresse: e.adresse, actif: e.actif, activite: e.activite, dateCreation: e.dateCreation, le: new Date().toISOString(), siret: e.siret };
    siret.value = e.siret.replace(/(\d{3})(\d{3})(\d{3})(\d{5})/, '$1 $2 $3 $4');
    champs.societe.value = e.nom; champs.adresse.value = e.adresse;
    champs.res.innerHTML = resultatSiret(v, e.siret);
    liste.hidden = true; liste.innerHTML = '';
    surChoix(v);
  };
  const chercher = async () => {
    const q = siret.value.trim() || champs.societe.value.trim();
    if (q.length < 3) return toast('Tape un SIRET ou au moins 3 lettres du nom de la société.');
    const d = chiffresSiret(q);
    if (/^[\d\s]+$/.test(q) && d.length === 14 && !siretValide(d)) {
      champs.res.innerHTML = '<div class="alerte erreur">Numéro invalide : la clé de contrôle ne correspond pas (faute de frappe ?).</div>'; return;
    }
    loupe.disabled = true; liste.hidden = false; liste.innerHTML = '<div class="xs" style="padding:12px">Recherche dans l\'annuaire des entreprises…</div>';
    try {
      const res = await rechercherEntreprises(q);
      if (!res.length) { liste.innerHTML = '<div class="xs" style="padding:12px">Aucune société trouvée. Vérifie le numéro ou essaie avec le nom.</div>'; return; }
      if (res.length === 1 && d.length === 14 && res[0].siret === d) return choisir(res[0]); // SIRET exact : rempli directement
      liste.innerHTML = res.map((e, i) => `<button type="button" class="ent" data-i="${i}"><b>${esc(e.nom)}</b>
        <span class="xs">${esc(e.siret.replace(/(\d{3})(\d{3})(\d{3})(\d{5})/, '$1 $2 $3 $4'))} · ${esc(e.adresse)}</span>
        ${e.actif ? '' : '<span class="pill p-todo">fermée</span>'}</button>`).join('');
      liste.querySelectorAll('[data-i]').forEach((b) => b.onclick = () => choisir(res[Number(b.dataset.i)]));
    } catch (e) {
      liste.innerHTML = `<div class="alerte" style="margin:8px">L'annuaire des entreprises ne répond pas (${esc(e.message)}). Réessaie plus tard.</div>`;
    } finally { loupe.disabled = false; }
  };
  loupe.onclick = chercher;
  siret.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); chercher(); } });
}

/** Script Google Apps Script à installer sur le compte Gmail du superviseur (envoi direct des récaps). */
function scriptGmail(cle) {
  return `// Envoi des récaps chauffeurs (appli VTC). Ne partage pas ce script : il contient ta clé.
const CLE = '${cle}';

function doPost(e) {
  try {
    const d = JSON.parse(e.postData.contents);
    if (d.cle !== CLE) return reponse({ ok: false, erreur: 'clé incorrecte' });
    if (!/^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$/.test(d.a || '')) return reponse({ ok: false, erreur: 'adresse e-mail invalide' });
    const pdf = Utilities.newBlob(Utilities.base64Decode(d.pdf), 'application/pdf', d.nomFichier || 'recap.pdf');
    MailApp.sendEmail({ to: d.a, subject: String(d.sujet || 'Récap'), body: String(d.texte || ''), name: String(d.expediteur || ''), attachments: [pdf] });
    return reponse({ ok: true, reste: MailApp.getRemainingDailyQuota() });
  } catch (err) {
    return reponse({ ok: false, erreur: String(err.message || err) });
  }
}

function autoriser() { MailApp.getRemainingDailyQuota(); }

function reponse(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
`;
}

/** Courses d'un chauffeur sur un mois (hors supprimées). */
async function coursesDuChauffeur(ch, aaaamm) {
  const toutes = partage && ch.acces ? await courses.duChauffeur(ch.acces, aaaamm) : await courses.tout({ de: `${aaaamm}-01`, a: `${aaaamm}-31` });
  return toutes.filter((c) => !c._frere && c.chauffeur === ch.nom && !c.supprimee && (c.date || '').startsWith(aaaamm))
    .sort((a, b) => (a.date + a.heure).localeCompare(b.date + b.heure));
}

/** TVA des chauffeurs : les tarifs sont HT ; un chauffeur « avec TVA » facture HT + 10 %. */
const TAUX_TVA = 0.10;
const cents = (x) => Math.round(x * 100) / 100;
function montantsTva(ht, avecTva) { const h = cents(ht); const t = avecTva ? cents(h * TAUX_TVA) : 0; return { ht: h, tva: t, ttc: cents(h + t), avecTva: !!avecTva }; }
const ficheDe = (nom) => (gestionChauffeurs.liste() || []).find((x) => x.nom === nom);

/** Récap mensuel d'un chauffeur : fabrique le PDF et le texte d'accompagnement (null si aucune course). */
async function preparerRecap(ch, aaaamm) {
  const reg = reglages();
  const rv = { nom: '', societe: '', siret: '', ...(reg.releve || {}) };
  const lst = await coursesDuChauffeur(ch, aaaamm);
  if (!lst.length) return null;
  const [a, m] = aaaamm.split('-').map(Number);
  const libMois = new Date(a, m - 1, 1).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
  let totKm = 0, totMontant = 0, nb = 0, totPeages = 0;
  const peages = [], aJustifier = [];
  const lignes = lst.map((c) => {
    const d = deriver(c, reg);
    const annulee = c.statut === 'annulee';
    const dateFr = new Date(c.date + 'T12:00').toLocaleDateString('fr-FR');
    if (!annulee) {
      nb++; totKm += d.kmCourseRetenus; totMontant += d.montant; totPeages += d.montantPeages;
      for (const p of peagesActifs(c)) {
        peages.push({ date: dateFr, ref: c.ref || '', libelle: p.libelle || '', montant: eur(Number(p.montant)), nbJ: (p.justifs || []).length });
        (p.justifs || []).forEach((j, k) => aJustifier.push({ ref: j, legende: `Péage ${eur(Number(p.montant))} · ${dateFr}${c.ref ? ' · ' + c.ref : ''}${p.libelle ? ' · ' + p.libelle : ''}${p.justifs.length > 1 ? ` (${k + 1}/${p.justifs.length})` : ''}` }));
      }
    }
    const statut = annulee ? 'Annulée' : c.dpr ? 'DPR (client absent)' : c.statut === 'confirmee' ? 'Confirmée' : 'À confirmer';
    return {
      date: dateFr, heure: c.heure || '', ref: c.ref || '',
      trajet: `${ville(c.depart)} > ${ville(c.arrivee)}`,
      detail: annulee ? statut : forfaitValide(c) ? `${statut}, forfait` : forfaitEnAttente(c) ? `${statut}, forfait ${eur(Number(c.forfait.montant))} à valider` : statut,
      creneau: d.creneau, km: c.dpr || annulee ? '—' : km(d.kmCourseRetenus), approche: c.dpr || annulee || forfaitValide(c) ? '—' : eur(d.approche ?? 0),
      montant: annulee ? '—' : eur(d.montant), annulee,
    };
  });
  const so = ch.societe || {};
  const mt = montantsTva(totMontant, ch.tva);
  totPeages = cents(totPeages);
  const general = cents((mt.avecTva ? mt.ttc : mt.ht) + totPeages);
  // photos des justificatifs, ajoutées en annexe du PDF
  const annexes = [];
  for (const a of aJustifier) { const data = await justificatifs.lire(a.ref).catch(() => null); annexes.push({ data, legende: a.legende }); }
  const { pdfRecapChauffeur } = await import('./pdfik.js');
  const blob = await pdfRecapChauffeur({
    mois: libMois, edite: new Date().toLocaleDateString('fr-FR'),
    emetteur: { nom: rv.nom, societe: rv.societe, siret: rv.siret },
    chauffeur: { nom: ch.nom, societe: so.nom || '', siret: so.siret || '', immat: (ch.vehicule || {}).immat || '' },
    lignes, totaux: { nb, km: km(totKm), montant: eur(mt.ht), tva: mt.avecTva ? eur(mt.tva) : null, ttc: mt.avecTva ? eur(mt.ttc) : null,
      peages: totPeages ? eur(totPeages) : null, general: eur(general) },
    tva: mt.avecTva, peages, annexes,
    tarifs: (mt.avecTva ? 'Chauffeur assujetti à la TVA : TVA de 10 % ajoutée au total HT. ' : 'Chauffeur sans TVA : montants HT, aucune TVA ajoutée. ') + (totPeages ? 'Péages remboursés au prix payé (frais réels, justificatifs en annexe), sans TVA ajoutée. ' : '') + 'Un forfait validé par le donneur d\'ordre remplace la grille. Tarifs HT : jour (7 h-20 h) 1,55 €/km, minimum 18,18 € ; nuit (20 h-7 h et tout le dimanche) 2,16 €/km, minimum 27,27 € ; frais d\'approche selon la distance au centre de Nantes ; DPR = minimum du créneau.',
  });
  const pg = totPeages ? `, + péages ${eur(totPeages)}, soit ${eur(general)} au total` : '';
  const resume = mt.avecTva
    ? `${nb} course${nb > 1 ? 's' : ''}, environ ${eur(mt.ttc)} TTC (${eur(mt.ht)} HT + TVA 10 % ${eur(mt.tva)})${pg} (estimation, susceptible d'être revue)`
    : `${nb} course${nb > 1 ? 's' : ''}, environ ${eur(mt.ht)} HT, sans TVA${pg} (estimation, susceptible d'être revue)`;
  return {
    blob, libMois, resume, expediteur: rv.societe || rv.nom || '',
    nom: `recap-${ch.nom.replace(/\s+/g, '-').toLowerCase()}-${aaaamm}.pdf`,
    texte: `Bonjour ${ch.prenom || ch.nom}, voici ton récap de ${libMois} : ${resume}.`,
  };
}

const moisDecale = (aaaamm, n) => { const [a, m] = aaaamm.split('-').map(Number); const d = new Date(a, m - 1 + n, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const libelleMois = (aaaamm) => { const [a, m] = aaaamm.split('-').map(Number); return new Date(a, m - 1, 1).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }); };
const mailValide = (x) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x || '');
const telPropre = (x) => (x || '').replace(/[^\d+]/g, '');

/** Envoi direct d'un e-mail avec PDF joint, via le script Google (Gmail du superviseur). */
async function envoyerMailDirect(conf, a, sujet, texte, blob, nomFichier, expediteur) {
  const pdf = await new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = ko; r.readAsDataURL(blob); });
  const rep = await fetch(conf.url, { method: 'POST', body: JSON.stringify({ cle: conf.cle, a, sujet, texte, pdf, nomFichier, expediteur }) });
  let j; try { j = await rep.json(); } catch { throw new Error('réponse du script illisible (vérifie le lien du script)'); }
  if (!j.ok) throw new Error(j.erreur || 'refusé par le script');
  return j;
}

/** Feuille « Envoyer le récap » : choix du mois, puis envoi par e-mail (PDF joint) et SMS. */
async function feuilleRecap(ch) {
  fermerMenu();
  let mois = etat.mois;
  const conf = reglages().envoiMail || {};
  const auto = !!(conf.url && conf.cle);
  const mail = mailValide(ch.email) ? ch.email.trim() : '';
  const tel = telPropre(ch.telephone);
  const m = document.createElement('div');
  m.className = 'voile'; m.id = 'menuAjout';
  m.innerHTML = `<div class="feuille" role="dialog" aria-label="Envoyer le récap">
    <div class="poignee"></div><h2>Récap de ${esc(ch.nom)}</h2>
    <div class="mois" style="margin:0 0 4px"><button id="rmPrec" aria-label="Mois précédent">‹</button><b id="rmLib"></b><button id="rmSuiv" aria-label="Mois suivant">›</button></div>
    <div class="xs" id="rmNb" style="text-align:center;margin-bottom:10px">&nbsp;</div>
    <div class="card" style="margin-bottom:10px">
      <div class="kv"><span>📧 E-mail</span><span>${mail ? esc(mail) : '<span class="pill p-todo">à compléter</span>'}</span></div>
      <div class="kv"><span>💬 SMS</span><span>${tel ? esc(ch.telephone) : '<span class="pill p-todo">à compléter</span>'}</span></div>
      <div class="xs" style="margin-top:6px">${auto ? 'Le PDF part directement par e-mail depuis ton Gmail. Le SMS (résumé, sans PDF) s\'ouvre ensuite, prêt à envoyer.'
        : 'Envoi direct par e-mail pas encore activé (Compte › Avancé) : le PDF s\'ouvrira dans le partage, choisis Gmail ; l\'adresse est copiée, colle-la.'}</div>
      ${!mail || !tel ? '<button class="btn lien" id="rmFiche" style="min-height:36px">Compléter la fiche du chauffeur</button>' : ''}</div>
    <button class="btn" id="rmEnvoyer"></button>
    <button class="btn sec" id="rmAutre" style="margin-top:8px">Autre moyen (WhatsApp…)</button>
    <button class="btn lien" id="rmFermer">Fermer</button></div>`;
  document.body.appendChild(m);
  requestAnimationFrame(() => m.classList.add('on'));
  m.addEventListener('click', (e) => { if (e.target === m) fermerMenu(); });
  $('#rmFermer').onclick = fermerMenu;
  if ($('#rmFiche')) $('#rmFiche').onclick = () => { fermerMenu(); aller('ficheChauffeur', { acces: ch.acces }); };
  const canaux = [mail && 'e-mail', tel && 'SMS'].filter(Boolean);
  const btn = $('#rmEnvoyer');
  btn.textContent = canaux.length ? `Envoyer par ${canaux.join(' + ')}` : 'Envoyer';
  btn.disabled = !canaux.length;
  const maj = async () => {
    $('#rmLib').textContent = libelleMois(mois);
    $('#rmNb').textContent = 'Comptage…';
    const n = (await coursesDuChauffeur(ch, mois)).length;
    if ($('#rmNb')) $('#rmNb').textContent = n ? `${n} course${n > 1 ? 's' : ''} ce mois-ci` : 'Aucune course ce mois-ci';
  };
  $('#rmPrec').onclick = () => { mois = moisDecale(mois, -1); maj(); };
  $('#rmSuiv').onclick = () => { mois = moisDecale(mois, 1); maj(); };
  maj();
  const preparer = async (b) => {
    const t = b.textContent; b.disabled = true; b.textContent = 'Préparation du PDF…';
    try {
      const r = await preparerRecap(ch, mois);
      if (!r) toast(`Aucune course de ${ch.nom} en ${libelleMois(mois)}.`);
      return r;
    } finally { b.disabled = false; b.textContent = t; }
  };
  $('#rmAutre').onclick = async () => {
    try { const r = await preparer($('#rmAutre')); if (r) await partager(r.nom, r.blob, 'application/pdf', r.texte); } catch (e) { toast('Récap impossible : ' + e.message); }
  };
  btn.onclick = async () => {
    let r;
    try { r = await preparer(btn); } catch (e) { return toast('Récap impossible : ' + e.message); }
    if (!r) return;
    let mailParti = false;
    if (mail) {
      const sujet = `Récap de vos courses – ${r.libMois}`;
      const corps = `${r.texte}\n\nLe détail est dans le PDF joint. Les montants sont des estimations, susceptibles d'être revues.\n\n${r.expediteur}`;
      if (auto) {
        btn.disabled = true; btn.textContent = 'Envoi de l\'e-mail…';
        try { await envoyerMailDirect(conf, mail, sujet, corps, r.blob, r.nom, r.expediteur); mailParti = true; toast(`E-mail envoyé à ${mail}.`); }
        catch (e) { toast('E-mail non envoyé : ' + e.message); }
        finally { btn.disabled = false; btn.textContent = `Envoyer par ${canaux.join(' + ')}`; }
      } else {
        try { await navigator.clipboard.writeText(mail); } catch { /* presse-papiers indisponible */ }
        await partager(r.nom, r.blob, 'application/pdf', corps);
        mailParti = true;
      }
    }
    if (tel) {
      const sms = `${r.texte}${mailParti ? ' Le PDF détaillé t\'a été envoyé par e-mail.' : ''}`;
      const url = `sms:${tel}?body=${encodeURIComponent(sms)}`;
      if (window.__ouvrir) window.__ouvrir(url); else location.href = url; // __ouvrir : uniquement pour les tests
    }
  };
}

function resultatSiret(r, siret) {
  if (!r.trouve) return '<div class="alerte erreur">SIRET introuvable dans l\'annuaire des entreprises.</div>';
  const date = r.le ? ` · vérifié le ${new Date(r.le).toLocaleDateString('fr-FR')}` : '';
  return `<div class="alerte" style="${r.actif ? 'background:#f0fdf4;border-color:#bbf7d0;color:#166534' : ''}">
    <b>${esc(r.nom)}</b> ${r.actif ? '· en activité' : '· <b>établissement fermé</b>'}<br>
    <span class="xs" style="color:inherit">${esc(r.adresse)}${r.activite ? ` · code NAF ${esc(r.activite)}` : ''}${date}</span></div>`;
}

// ---------- Indemnités kilométriques (superviseur) ----------

let periodeIk = null;

async function ecranIk() {
  entete('Indemnités km');
  $('#action').innerHTML = '';
  const reg = reglages();
  if (!periodeIk) periodeIk = periodeMois(aujourdhui().slice(0, 7));
  const p = periodeIk;
  const n = rendu;
  const [toutes, donnees] = await Promise.all([courses.tout({ de: `${p.debut.slice(0, 4)}-01-01`, a: p.fin }), donneesIk.lire()]);
  if (n !== rendu) return; // l'utilisateur a changé d'écran entre-temps
  const missions = toutes.map((c) => ({ ...c, kmIk: deriver(c, reg).kmIk }));
  const cvVeh = (reg.releve || {}).cv;
  const r = releve(p, missions, donnees, cvVeh);
  const libCv = r.cv >= 7 ? '7 CV et plus' : r.cv <= 3 ? '3 CV et moins' : `${r.cv} CV`;
  const jours = Object.keys(donnees.uber || {}).sort();
  const dateFr = (j) => new Date(j + 'T12:00').toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' });
  const an = p.fin.slice(0, 4);
  const cpt = (donnees.compteur || {})[p.cle] || {};
  const tr = r.tranche, tranche = tr.n;
  const tauxPeriode = r.total > 0 ? (r.ikPeriode / r.total).toLocaleString('fr-FR', { maximumFractionDigits: 3 }) : null;
  const fr0 = (x) => Math.round(x).toLocaleString('fr-FR');
  vue.innerHTML = `
    <div class="rapport-entete"><h2 style="margin:0">Relevé kilométrique · ${esc(reg.frere)}</h2>
      <div class="sm">Période : ${esc(p.libelle)} · Véhicule ${esc(libCv)} · édité le ${new Date().toLocaleDateString('fr-FR')}</div></div>
    <div class="seg no-print"><button data-per="mois" aria-pressed="${p.type === 'mois'}">Mois</button><button data-per="annee" aria-pressed="${p.type === 'annee'}">Année</button></div>
    <div class="mois no-print"><button data-ikdec="-1" aria-label="Période précédente">‹</button><b>${esc(p.libelle)}</b><button data-ikdec="1" aria-label="Période suivante">›</button></div>
    ${r.compteur && r.compteur.depasse ? `<div class="alerte erreur">Attention : ${km(r.total)} déclarés pour ${km(r.compteur.roules)} roulés au compteur. Vérifie avant de sortir le relevé.</div>` : ''}
    <div class="card"><div class="row"><div><div class="xs">Km professionnels</div><div class="big">${km(r.total)}</div></div>
      <div style="text-align:right"><div class="xs">IK de la période</div><div class="big">${eur(r.ikPeriode)}</div></div></div>
      <div class="xs" style="margin-top:4px">Tranche ${tranche} du barème (${tr.libelle} dans l'année)${tauxPeriode ? ` · soit ${tauxPeriode} €/km sur la période` : ''}</div>
      <div style="margin-top:8px">
      <div class="kv"><span>Missions d'assistance (${r.missions.length})</span><span>${km(r.kmAssistance)}</span></div>
      <div class="kv"><span>Uber (${r.uber.length} jour${r.uber.length > 1 ? 's' : ''})</span><span>${km(r.kmUber)}</span></div>
      <div class="kv"><span>Bolt</span><span>${km(r.kmBolt)}</span></div>
      ${r.compteur ? `<div class="kv"><span>Compteur : km roulés du mois</span><span>${km(r.compteur.roules)} · ${r.compteur.partPro} % pro</span></div>` : ''}</div></div>
    <div class="card"><h2>Barème IK 2025-2026 · ${esc(libCv)}</h2>
      <table class="tbl"><thead><tr><th>Km pro dans l'année</th><th class="n">Calcul des IK</th></tr></thead><tbody>
        ${lignesBareme(r.cv).map(([a, f], i) => `<tr${tranche === i + 1 ? ' class="actuelle"' : ''}><td>${a}</td><td class="n">${f}</td></tr>`).join('')}</tbody></table>
      <div class="xs" style="margin-top:6px">La tranche s'applique à <b>tous</b> les km de l'année (pas par paliers). Source : barème officiel, impots.gouv.fr.</div>
      <div class="kv" style="margin-top:8px"><span>Km cumulés ${esc(an)} au ${dateFr(p.fin)}</span><span>${km(r.cumulKm)}</span></div>
      <div class="kv"><span>IK si l'année s'arrêtait là</span><span>${eur(r.ikAnnuelleBareme)}</span></div>
      <div class="alerte" style="margin:10px 0 0;background:#eff6ff;border-color:#bfdbfe;color:#1e3a8a">
        <b>Tu es en tranche ${tranche}</b> : ${km(r.cumulKm)} depuis le 1er janvier, donc IK de l'année = ${tr.formule} = ${eur(r.ikAnnuelleBareme)}.
        ${tr.seuil ? `<br>Passage en tranche ${tranche + 1} dans ${fr0(tr.seuil - r.cumulKm)} km (à ${fr0(tr.seuil)} km).` : '<br>Dernière tranche : elle ne change plus jusqu\'à la fin de l\'année.'}
        <br><br><b>Montant de la période</b> = IK de l'année à la fin de la période (${eur(r.ikAnnuelleBareme)}) − IK de l'année au début (${eur(Math.round((r.ikAnnuelleBareme - r.ikPeriode) * 100) / 100)}). Le taux suit donc la tranche tout seul, et le total des mois est toujours égal au barème officiel de l'année.</div></div>
    ${p.type === 'mois' ? `<div class="card no-print"><h2>Compléter le mois</h2>
      <label class="f"><span>Km Bolt du mois (en attendant l'import de leur export)</span><input id="bolt" inputmode="decimal" value="${esc(String((donnees.bolt || {})[p.cle] ?? '').replace('.', ','))}"></label>
      <div class="g2"><label class="f"><span>Compteur début de mois</span><input id="cptD" inputmode="numeric" value="${esc(cpt.debut ?? '')}"></label>
      <label class="f"><span>Compteur fin de mois</span><input id="cptF" inputmode="numeric" value="${esc(cpt.fin ?? '')}"></label></div>
      <div class="xs" style="margin:-4px 0 10px">Garde la photo du compteur : c'est ta preuve.</div>
      <button class="btn sec" id="enregIk">Enregistrer</button></div>` : '<div class="xs no-print" style="margin:0 4px 12px">Bolt et compteur se saisissent dans la vue Mois.</div>'}
    <div class="card no-print"><h2>Import Uber</h2>
      <div class="sm" style="margin-bottom:10px">Fichier <b>driver_lifetime_trips.csv</b> de l'export de données Uber. Tu peux réimporter un export plus récent : les jours déjà présents sont remplacés, rien n'est compté deux fois.
      ${jours.length ? `<br>Déjà importé : du ${new Date(jours[0] + 'T12:00').toLocaleDateString('fr-FR')} au ${new Date(jours[jours.length - 1] + 'T12:00').toLocaleDateString('fr-FR')}.` : ''}</div>
      <label class="btn sec">Importer le fichier Uber<input type="file" accept=".csv,text/csv" id="fichierUber" hidden></label></div>
    <div class="card"><h2>Détail</h2>
      ${r.missions.length || r.uber.length ? `<table class="tbl"><thead><tr><th>Date</th><th>Source</th><th class="n">Km</th></tr></thead><tbody>
      ${[...r.missions.map((m) => ({ d: m.date, t: `Assistance ${m.ref ? '· ' + m.ref : ''}<div class="xs">${esc(ville(m.depart))} → ${esc(ville(m.arrivee))}</div>`, k: m.km })),
    ...r.uber.map((u) => ({ d: u.date, t: 'Uber (total du jour)', k: u.km }))]
    .sort((a, b) => a.d.localeCompare(b.d))
    .map((l) => `<tr><td>${dateFr(l.d)}</td><td>${l.t}</td><td class="n">${km(l.k)}</td></tr>`).join('')}
      ${r.kmBolt ? `<tr><td>—</td><td>Bolt (déclaré)</td><td class="n">${km(r.kmBolt)}</td></tr>` : ''}
      </tbody></table>` : `<div class="sm">Rien sur cette période. Utilise ‹ › pour changer de mois.${missions.some((c) => !c._frere && c.statut !== 'annulee' && (c.date || '') >= p.debut && (c.date || '') <= p.fin) ? ' Les courses des chauffeurs ne comptent pas dans tes IK.' : ''}</div>`}
      <div class="xs" style="margin-top:8px">Méthode : chaque mission d'assistance compte domicile → prise en charge, la course, puis dépose → domicile (distances routières). Uber : km des courses terminées de l'export. Bolt : km déclarés.</div></div>
    <div class="no-print"><button class="btn sec" id="csvIk">Exporter (tableur)</button><button class="btn" id="pdfIk">PDF</button></div>`;

  vue.querySelectorAll('[data-per]').forEach((b) => b.onclick = () => {
    const per = b.dataset.per;
    if (per === p.type) return;
    periodeIk = per === 'mois' ? periodeMois(p.type === 'annee' && p.cle === aujourdhui().slice(0, 4) ? aujourdhui().slice(0, 7) : `${p.debut.slice(0, 4)}-${p.type === 'annee' ? '01' : p.debut.slice(5, 7)}`)
      : periodeAnnee(p.debut.slice(0, 4));
    rendre();
  });
  vue.querySelectorAll('[data-ikdec]').forEach((b) => b.onclick = () => { periodeIk = decaler(p, Number(b.dataset.ikdec)); rendre(); });
  if ($('#enregIk')) $('#enregIk').onclick = async () => {
    const n = (s) => { const v = parseFloat(String(s).replace(/\s/g, '').replace(',', '.')); return Number.isNaN(v) ? null : v; };
    const bolt = n($('#bolt').value), d = n($('#cptD').value), f = n($('#cptF').value);
    if (d != null && f != null && f <= d) return toast('Le compteur de fin doit être plus grand que celui du début.');
    const patch = {};
    if (bolt != null) patch.bolt = { [p.cle]: bolt };
    if (d != null || f != null) patch.compteur = { [p.cle]: { debut: d, fin: f } };
    if (!Object.keys(patch).length) return toast('Rien à enregistrer.');
    await donneesIk.completer(patch);
    toast('Enregistré.'); rendre();
  };
  $('#fichierUber').onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const res = importerUber(await f.text());
      if (!res.nb) throw new Error('aucune course terminée dans ce fichier');
      await donneesIk.completer({ uber: res.parJour });
      toast(`${res.nb} courses Uber lues (${Object.keys(res.parJour).length} jours). Un jour déjà importé est remplacé, jamais compté deux fois.`);
      rendre();
    } catch (err) { toast('Import impossible : ' + err.message); }
  };
  import('./pdfik.js').catch(() => {}); // préchargé : le partage doit suivre vite l'appui sur le bouton
  $('#pdfIk').onclick = async () => {
    const b = $('#pdfIk'); b.disabled = true; b.textContent = 'Préparation du PDF…';
    try {
      const { pdfReleve } = await import('./pdfik.js');
      const rv = { nom: '', societe: '', siret: '', modele: '', immat: '', cv: '5', ...(reg.releve || {}) };
      const parId = new Map(missions.map((c) => [c.id, c]));
      const jfr = (j) => new Date(j + 'T12:00').toLocaleDateString('fr-FR');
      const k0 = (x) => kmArrondi(x).toLocaleString('fr-FR');
      const lignes = [
        ...r.missions.map((m) => {
          const c = parId.get(m.id) || {};
          const aller = kmArrondi(c.kmAller), course = c.dpr ? 0 : kmCourseRetenus(c), retour = c.dpr ? aller : kmArrondi(c.kmRetour);
          return { d: m.date + (m.heure || ''), date: jfr(m.date), nature: c.dpr ? 'Assistance (DPR)' : 'Assistance', ref: [m.ref, c.assisteur].filter(Boolean).join(' · '),
            trajet: c.dpr ? `Domicile > prise en charge (${m.depart}) > domicile. Client absent.` : `Prise en charge : ${m.depart}\nDépose : ${m.arrivee}`,
            aller: k0(aller), course: c.dpr ? '—' : k0(course), retour: k0(retour), total: k0(m.km) };
        }),
        ...r.uber.map((u) => ({ d: u.date, date: jfr(u.date), nature: 'Uber', ref: '', trajet: 'Courses du jour, km du relevé officiel Uber (export des données)', aller: '—', course: '—', retour: '—', total: k0(u.km) })),
      ].sort((x, y) => x.d.localeCompare(y.d));
      if (r.kmBolt) lignes.push({ date: p.type === 'mois' ? 'mois' : 'année', nature: 'Bolt', ref: '', trajet: `Km déclarés pour ${p.type === 'mois' ? 'le mois' : "l'année (total des mois déclarés)"} d'après l'application Bolt`, aller: '—', course: '—', retour: '—', total: k0(r.kmBolt) });
      const veille = new Date(p.debut + 'T12:00'); veille.setDate(veille.getDate() - 1);
      const debutAnnee = p.debut.slice(5) === '01-01';
      const ikDebut = Math.round((r.ikAnnuelleBareme - r.ikPeriode) * 100) / 100;
      const blob = await pdfReleve({
        titre: 'RELEVÉ DES INDEMNITÉS KILOMÉTRIQUES',
        periode: { libelle: p.libelle, du: jfr(p.debut), au: jfr(p.fin) }, edite: new Date().toLocaleDateString('fr-FR'),
        signature: rv.signature || '',
        faitA: villeDomicile(reg), faitLe: new Date().toLocaleDateString('fr-FR'),
        beneficiaire: { nom: rv.nom || (reg.frere && reg.frere !== 'Moi' ? reg.frere : ''), societe: rv.societe, adresse: rv.adresseSociete || '', siret: rv.siret ? rv.siret.replace(/(\d{3})(\d{3})(\d{3})(\d{5})/, '$1 $2 $3 $4') : '' },
        vehicule: { modele: rv.modele, immat: rv.immat, cv: rv.cv },
        compteur: r.compteur,
        chiffres: { total: km(r.total), ik: eur(r.ikPeriode), cumul: km(r.cumulKm), cumulAu: dateFr(p.fin) },
        repartition: [["Missions d'assistance (domicile > prise en charge > dépose > domicile)", r.missions.length, km(r.kmAssistance)],
          ['Uber (jours importés)', r.uber.length, km(r.kmUber)], ['Bolt (km déclarés)', r.kmBolt ? 1 : 0, km(r.kmBolt)],
          ['Total', r.missions.length + r.uber.length + (r.kmBolt ? 1 : 0), km(r.total)]],
        lignes, totalKm: km(r.total),
        bareme: {
          tranche: r.tranche.n,
          lignes: lignesBareme(r.cv).map(([a, f]) => [a, f.replace(/×/g, 'x')]), cv: libCv,
          debut: { au: debutAnnee ? `01/01/${an}` : jfr(veille.toISOString().slice(0, 10)), km: km(r.cumulAvant), ik: eur(ikDebut) },
          fin: { au: jfr(p.fin), km: km(r.cumulKm), ik: eur(r.ikAnnuelleBareme), formule: r.tranche.formule.replace(/×/g, 'x') },
          ik: eur(r.ikPeriode),
        },
        notes: [
          "Méthode : chaque mission d'assistance compte le trajet domicile > prise en charge, la course, puis dépose > domicile, en distances routières (IGN Géoplateforme) arrondies au km le plus proche ; les km de course sont ceux confirmés après la course. En cas de client absent (DPR), seul l'aller-retour domicile > prise en charge est compté.",
          "Uber : km des courses terminées figurant dans l'export officiel des données Uber (driver_lifetime_trips.csv). Bolt : km déclarés d'après l'application Bolt.",
          `Calcul : barème kilométrique fiscal (véhicule de ${libCv}) appliqué au cumul des km professionnels depuis le 1er janvier ; l'indemnité de la période est la différence entre le barème au dernier jour de la période et le barème la veille du premier jour. La somme des périodes est égale au barème de l'année.`,
        ],
      });
      if (!rv.nom || !rv.immat) toast('PDF prêt. Pense à remplir la fiche superviseur (onglet Compte) : société, SIRET, véhicule.');
      await partager(`releve-ik-${p.cle}.pdf`, blob, 'application/pdf');
    } catch (err) { toast('PDF impossible : ' + err.message); }
    finally { b.disabled = false; b.textContent = 'PDF'; }
  };
  $('#csvIk').onclick = () => {
    const num = (x) => String(x ?? '').replace('.', ',');
    const corps = [];
    r.missions.forEach((m) => corps.push([m.date, 'Assistance', m.ref, m.depart, m.arrivee, num(m.km)]));
    r.uber.forEach((u) => corps.push([u.date, 'Uber', '', '', '', num(u.km)]));
    corps.sort((x, y) => x[0].localeCompare(y[0]));
    const l = [['Date', 'Source', 'N° dossier', 'Départ', 'Arrivée', 'Km'], ...corps];
    if (r.kmBolt) l.push([p.cle, 'Bolt (déclaré)', '', '', '', num(r.kmBolt)]);
    l.push([], ['Total km', '', '', '', '', num(r.total)], [`IK (tranche ${r.tranche.n})`, '', '', '', '', num(r.ikPeriode)]);
    const csv = '\ufeff' + l.map((x) => x.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(';')).join('\r\n');
    partager(`releve-ik-${p.cle}.csv`, csv, 'text/csv').catch((err) => toast('Export impossible : ' + err.message));
  };
}

// ---------- Connexion ----------

const ERREURS_AUTH = { 'auth/invalid-credential': 'E-mail ou mot de passe incorrect.', 'auth/wrong-password': 'E-mail ou mot de passe incorrect.', 'auth/user-not-found': 'E-mail ou mot de passe incorrect.',
  'auth/email-already-in-use': 'Un compte existe déjà avec cet e-mail : connecte-toi. Pour un 2e compte (ex. superviseur et chauffeur), prends une autre adresse. Astuce Gmail : ajoute +chauffeur avant le @ (prenom.nom+chauffeur@gmail.com), les e-mails arrivent dans la même boîte.', 'auth/weak-password': 'Mot de passe trop court (8 caractères minimum).',
  'auth/invalid-email': 'E-mail invalide.', 'auth/missing-password': 'Saisis un mot de passe.', 'auth/network-request-failed': 'Pas de réseau.',
  'auth/too-many-requests': 'Trop d\'essais, réessaie dans quelques minutes.', 'permission-denied': 'Accès refusé.' };
const msgErreur = (e) => `<div class="alerte erreur">${esc(ERREURS_AUTH[e.code] || e.message)}</div>`;
const entrer = () => { document.querySelector('.tabs').hidden = false; etat.onglet = 'courses'; aller('courses'); };
const champsCompte = (nouveau) => `
  <label class="f"><span>E-mail</span><input id="email" type="email" autocomplete="username" inputmode="email" autocapitalize="off"></label>
  <label class="f"><span>Mot de passe${nouveau ? ' (8 caractères minimum)' : ''}</span><input id="mdp" type="password" autocomplete="${nouveau ? 'new-password' : 'current-password'}"></label>
  ${nouveau ? '<label class="f"><span>Confirme le mot de passe</span><input id="mdp2" type="password" autocomplete="new-password"></label>' : ''}`;
const mdpOk = () => {
  if (!$('#mdp2')) return true;
  if ($('#mdp').value.length < 8) { $('#msg').innerHTML = '<div class="alerte erreur">Mot de passe trop court : 8 caractères minimum.</div>'; return false; }
  if ($('#mdp').value !== $('#mdp2').value) { $('#msg').innerHTML = '<div class="alerte erreur">Les deux mots de passe ne sont pas identiques.</div>'; return false; }
  return true;
};

/** Page d'accueil : choix de l'espace. Chaque bouton ouvre la page de son espace, qui a sa propre connexion. */
function ecranAccueil() {
  document.querySelector('.tabs').hidden = true;
  if (etat.accueil === 'lien') return ecranAncienLien();
  const qui = (x) => (!x ? '' : `<small><b style="font-size:inherit">${x === 'lien' ? 'Déjà connecté' : `Connecté : ${esc(x)}`}</b></small>`);
  entete('Bienvenue');
  vue.innerHTML = `<div class="accueil">
    <div class="sm" style="text-align:center;margin:8px 0 18px">Relevé des courses et des kilomètres</div>
    <button class="role role-sup" id="rSup"><span class="ico">🧭</span><b>Superviseur</b><small>Je gère mes courses, mes IK et mes chauffeurs</small>${qui(session.connectes.superviseur)}</button>
    <button class="role role-ch" id="rCh"><span class="ico">🚗</span><b>Chauffeur</b><small>Je saisis mes courses pour mon superviseur</small>${qui(session.connectes.chauffeur)}</button>
    <button class="btn lien" id="ancienLien" style="margin-top:14px">J'ai seulement un ancien lien d'accès</button></div>`;
  const ouvrir = async (espace) => {
    vue.innerHTML = ''; entete('\u00a0'); window.scrollTo(0, 0);
    try { await entrerDansEspace(espace); } catch (e) { return echecDemarrage(e); }
    etat = etatInitial(); // onglet et mois gardés pour cet espace
    rendre();
  };
  $('#rSup').onclick = () => ouvrir('superviseur');
  $('#rCh').onclick = () => ouvrir('chauffeur');
  $('#ancienLien').onclick = () => { etat.accueil = 'lien'; rendre(); };
}

function ecranAncienLien() {
  entete('Ancien lien', () => { etat.accueil = ''; rendre(); }, 'Accueil');
  vue.innerHTML = `<div class="card"><h2>Ancien lien chauffeur</h2><div class="sm" style="margin-bottom:8px">Ouvre le lien reçu par message, ou colle-le ici.</div>
    <input id="lienColle" placeholder="https://…#c=…" autocomplete="off" spellcheck="false">
    <button class="btn" id="goLien" style="margin-top:10px">Continuer</button></div>`;
  $('#goLien').onclick = () => {
    const m = $('#lienColle').value.match(/#([ci])=([A-Za-z0-9-]+)/);
    if (!m) return toast('Lien non reconnu.');
    allerEspace('chauffeur', `#${m[1]}=${m[2]}`);
  };
}

/** Le compte n'a pas pu être vérifié (réseau faible) : on n'ouvre aucun espace au hasard. */
function ecranReessayer() {
  document.querySelector('.tabs').hidden = true;
  entete('Pas de réseau');
  vue.innerHTML = `<div class="card"><h2>Connexion impossible</h2>
    <div class="sm" style="margin-bottom:12px">L'appli n'a pas réussi à vérifier ton compte. Tes données ne sont pas touchées. Vérifie ta connexion internet, puis réessaie.</div>
    <button class="btn" id="reessayer">Réessayer</button></div>`;
  $('#reessayer').onclick = () => location.reload();
}

/** Connexion ou création du compte, dans l'espace de cette page. */
function ecranConnexion() {
  document.querySelector('.tabs').hidden = true;
  const sup = ESPACE === 'superviseur';
  const nouveau = etat.nouveauCompte ?? !!(sup ? session.invitationSup : session.invitation);
  entete(nouveau ? 'Mon compte' : 'Connexion', changerEspace, `Espace ${ESPACE}`);
  const titre = sup ? (nouveau ? 'Créer mon espace superviseur' : 'Connexion superviseur') : (nouveau ? 'Créer mon compte chauffeur' : 'Connexion chauffeur');
  vue.innerHTML = `<div class="card bord-${sup ? 'sup' : 'ch'}"><h2>${titre}</h2>
    ${sup && nouveau ? `<div class="sm" style="margin-bottom:8px">L'ouverture d'un espace superviseur se fait sur invitation d'un superviseur existant.</div>
      <label class="f"><span>Code d'invitation superviseur</span><input id="codeSup" value="${esc(afficherCode(session.invitationSup || ''))}" autocapitalize="characters" autocomplete="off" spellcheck="false" placeholder="ABCD-1234" style="font-size:22px;letter-spacing:.12em;text-align:center"></label>` : ''}
    ${!sup && nouveau ? `<label class="f"><span>Code d'invitation (reçu de ton superviseur)</span><input id="codeInv" value="${esc(afficherCode(session.invitation || ''))}" autocapitalize="characters" autocomplete="off" spellcheck="false" placeholder="ABCD-1234" style="font-size:22px;letter-spacing:.12em;text-align:center"></label>` : ''}
    ${champsCompte(nouveau)}
    <div id="msg"></div>
    <button class="btn ${sup ? '' : 'vert'}" id="go">${nouveau ? 'Créer mon compte' : 'Se connecter'}</button>
    ${nouveau ? '' : '<button class="btn lien" id="oubli">Mot de passe oublié</button>'}</div>
    <button class="btn lien" id="bascule">${nouveau ? 'J\'ai déjà un compte : me connecter' : (sup ? 'Première fois : créer mon espace' : 'Première fois : j\'ai un code d\'invitation')}</button>`;
  $('#bascule').onclick = () => { etat.nouveauCompte = !nouveau; rendre(); };
  if ($('#oubli')) $('#oubli').onclick = async () => {
    if (!$('#email').value.trim()) return $('#msg').innerHTML = '<div class="alerte erreur">Saisis ton e-mail, puis appuie sur « Mot de passe oublié ».</div>';
    try { await motDePasseOublie($('#email').value); $('#msg').innerHTML = '<div class="alerte" style="background:#f0fdf4;border-color:#bbf7d0;color:#166534">E-mail envoyé : ouvre le lien reçu pour choisir un nouveau mot de passe (regarde aussi dans les spams).</div>'; }
    catch (e) { $('#msg').innerHTML = msgErreur(e); }
  };
  $('#go').onclick = async () => {
    const b = $('#go'); if (b.disabled) return;
    if (!mdpOk()) return;
    const lib = b.textContent; b.disabled = true; b.textContent = nouveau ? 'Création du compte…' : 'Connexion…'; $('#msg').innerHTML = '';
    try {
      if (!sup && nouveau) {
        const code = normaliserCode($('#codeInv').value);
        if (code.length !== 8) throw new Error('Le code d\'invitation fait 8 caractères (ex. ABCD-1234).');
        await creerCompteChauffeur($('#email').value, $('#mdp').value, { code });
      } else {
        if (sup && nouveau && normaliserCode($('#codeSup').value).length !== 8) throw new Error('Le code d\'invitation superviseur fait 8 caractères (ex. ABCD-1234).');
        await connexion($('#email').value, $('#mdp').value, { creer: nouveau, codeSup: nouveau ? $('#codeSup').value : null });
        delete session.invitationSup; history.replaceState(null, '', location.pathname + location.search);
      }
      if (session.role === 'rattacher') return rendre();
      entrer();
    } catch (e) { $('#msg').innerHTML = msgErreur(e); } finally { b.disabled = false; b.textContent = lib; }
  };
}

/** Compte chauffeur sans fiche (code faux à la création, accès réinitialisé…) : saisir un code d'invitation. */
function ecranRattacher() {
  document.querySelector('.tabs').hidden = true;
  entete('Invitation');
  vue.innerHTML = `<div class="card bord-ch"><h2>Code d'invitation</h2>
    <div class="sm" style="margin-bottom:10px">${session.desactive ? 'Ton accès a été désactivé par ton superviseur. Demande-lui une nouvelle invitation.' : 'Ton compte n\'est relié à aucun superviseur (accès réinitialisé ou code non validé). Saisis le code d\'invitation qu\'il t\'a envoyé.'}</div>
    <input id="codeInv" value="${esc(afficherCode(session.invitation || ''))}" autocapitalize="characters" autocomplete="off" placeholder="ABCD-1234" style="font-size:22px;letter-spacing:.12em;text-align:center">
    <div id="msg"></div>
    <button class="btn vert" id="go" style="margin-top:10px">Valider</button></div>
    <div class="xs" style="text-align:center">Connecté : ${esc(session.email || '')}</div>
    <button class="btn lien" id="deco">Se déconnecter</button>`;
  $('#deco').onclick = () => deconnexion();
  $('#go').onclick = async () => {
    const code = normaliserCode($('#codeInv').value);
    if (code.length !== 8) return $('#msg').innerHTML = '<div class="alerte erreur">Le code fait 8 caractères (ex. ABCD-1234).</div>';
    try { await rattacher({ code }); if (session.role === 'chauffeur') entrer(); else rendre(); } catch (e) { $('#msg').innerHTML = msgErreur(e); }
  };
}

function ecranCode() {
  document.querySelector('.tabs').hidden = true;
  entete('Accès');
  vue.innerHTML = `<div class="card"><h2>Code d'accès</h2>
    <div class="sm" style="margin-bottom:10px">Saisis le code reçu avec ton lien.</div>
    <input id="code" inputmode="numeric" maxlength="6" autocomplete="one-time-code" style="font-size:28px;text-align:center;letter-spacing:.3em">
    <div id="msg" style="margin-top:10px"></div>
    <button class="btn" id="go" style="margin-top:10px">Entrer</button></div>
    <button class="btn lien" id="avecMail">J'ai un compte : me connecter avec mon e-mail</button>
    <button class="btn lien" id="sup">Je suis superviseur</button>`;
  $('#sup').onclick = () => allerEspace('superviseur');
  $('#avecMail').onclick = () => { oublierLien(); etat.nouveauCompte = false; rendre(); };
  $('#go').onclick = async () => {
    const code = $('#code').value.trim();
    if (!/^(\d{4}|\d{6})$/.test(code)) return toast('Le code fait 6 chiffres (4 pour les plus anciens).');
    try {
      await ouvrirChauffeur(session.lienEnAttente, code);
      document.querySelector('.tabs').hidden = false; etat.onglet = 'courses'; aller('courses');
    } catch (e) { $('#msg').innerHTML = `<div class="alerte erreur">${esc(e.code === 'permission-denied' ? 'Code incorrect. Si tu as déjà créé ton compte, connecte-toi avec ton e-mail (bouton ci-dessous).' : e.message)}</div>`; }
  };
}

// Erreurs non rattrapées : jamais de bouton « muet »
const texteErreur = (e) => (e && e.code === 'permission-denied' ? 'Accès refusé (droits insuffisants ou accès désactivé). Recharge la page.' : (e && e.message) || String(e));
window.addEventListener('unhandledrejection', (ev) => { toast('Erreur : ' + texteErreur(ev.reason)); });
window.addEventListener('hors-ligne', () => setTimeout(() => toast('Pas de réseau : enregistré sur le téléphone, envoi automatique au retour du réseau.'), 2700));
// Retour sur l'appli (après un passage dans une autre appli) : listes remises à jour sans recharger la page.
// Le « glisser vers le bas » du navigateur est coupé (il rechargeait toute l'appli).
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || !['courses', 'chauffeurs'].includes(etat.ecran)) return;
  if (document.querySelector('.feuille, #menuAjout') || ['INPUT', 'TEXTAREA', 'SELECT'].includes((document.activeElement || {}).tagName)) return;
  rendre();
});
window.addEventListener('erreur-envoi', (ev) => toast('Envoi refusé : ' + texteErreur(ev.detail)));

let rendu = 0; // numéro du dernier affichage demandé
function rendre() {
  rendu++;
  if (session.role === 'redirection') return; // une autre page s'ouvre
  if (session.role === 'accueil') return ecranAccueil();
  if (session.role === 'reessayer') return ecranReessayer();
  if (session.role === 'deconnecte') return ecranConnexion();
  if (session.role === 'code') return ecranCode();
  if (session.role === 'rattacher') return ecranRattacher();
  document.querySelector('.tabs').hidden = false;
  $('#ongletIk').hidden = estChauffeur();
  $('#ongletChauffeurs').hidden = estChauffeur();
  if (['ik', 'chauffeurs', 'ficheChauffeur'].includes(etat.ecran) && estChauffeur()) etat.ecran = etat.onglet = 'courses';
  if (etat.ecran !== 'courses') fermerMenu();
  try { sessionStorage.setItem(`ouAffiche${ESPACE}`, JSON.stringify(ECRANS_GARDES.includes(etat.ecran) ? { onglet: etat.onglet, ecran: etat.ecran, idDetail: etat.ecran === 'detail' ? etat.idDetail : null } : { onglet: etat.onglet, ecran: etat.onglet })); } catch { /* navigation privée */ }
  document.querySelectorAll('.tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.onglet === etat.onglet)));
  const f = { courses: ecranCourses, ajouter: ecranAjouter, fiche: ecranFiche, detail: ecranDetail, compte: ecranCompte, chauffeurs: ecranChauffeurs, ik: ecranIk, ficheChauffeur: ecranFicheChauffeur }[etat.ecran];
  Promise.resolve(f()).catch((e) => { vue.innerHTML = `<div class="alerte erreur">Erreur : ${esc(e.message)}</div>`; });
}

// Appli installée sur l'écran d'accueil : fonctionne aussi sans réseau (sauf calcul des km)
if ('serviceWorker' in navigator) {
  // à l'arrivée d'une nouvelle version, recharge une fois pour l'utiliser tout de suite
  const avait = !!navigator.serviceWorker.controller;
  let recharge = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (avait && !recharge) { recharge = true; location.reload(); } });
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

function echecDemarrage(e) { vue.innerHTML = `<div class="alerte erreur">Démarrage impossible : ${esc(e.message)}</div>`; }
demarrer().then(() => { etat = etatInitial(); rendre(); }).catch(echecDemarrage);
