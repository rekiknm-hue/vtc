// Accès aux données. Deux modes :
//  - « téléphone seul » (pas de base configurée) : IndexedDB + réglages en localStorage ;
//  - « base partagée » (Firebase) : le superviseur (le frère) voit tout, chaque chauffeur ne voit que ses courses.
// Tous les écrans passent par ce fichier.
import { FIREBASE, EMULATEUR, APPCHECK } from './config.js';

// ---------- Espaces (superviseur / chauffeur) ----------
// Chaque espace a sa page (superviseur/, chauffeur/), sa connexion, sa copie locale de la base et ses réglages :
// on peut être connecté aux deux en même temps, et c'est l'adresse de la page qui décide de l'espace ouvert.
// Avant la v5.5, il n'y avait qu'une connexion pour les deux (« instance » d'origine) : elle reste en place et
// est attribuée une fois pour toutes à l'espace de son compte. Personne n'est déconnecté, rien n'est déplacé.

/** Espace de cette page : 'superviseur', 'chauffeur', ou '' (page d'accueil). */
export let ESPACE = document.documentElement.dataset.espace || '';
/** Adresse de la page d'accueil (racine de l'appli), sans paramètre. */
export const RACINE = new URL('./', document.baseURI).href;
const ORIGINE = '[DEFAULT]'; // nom que Firebase donne à l'instance d'origine
const parametre = (k) => new URLSearchParams(location.hash.slice(1)).get(k);

/** Ouvre la page d'un espace ('' = accueil), en gardant les paramètres de l'adresse. */
export function allerEspace(espace, ancre = '') {
  location.replace(`${RACINE}${espace ? `${espace}/` : ''}${location.search}${ancre}`);
}
/** Depuis l'accueil : passe dans un espace sans recharger la page (sinon Android affiche un trait de chargement
 *  sous la barre d'état). Le résultat est le même que d'ouvrir l'adresse de l'espace. */
export async function entrerDansEspace(espace) {
  const nom = espace === 'superviseur' ? 'Superviseur' : 'Chauffeur';
  // l'adresse change : les fichiers de l'appli restent cherchés à la racine
  const base = document.createElement('base'); base.href = RACINE; document.head.prepend(base);
  history.replaceState(null, '', `${RACINE}${espace}/${location.search}`);
  document.querySelector('link[rel=manifest]').href = `${RACINE}${espace}/manifest.webmanifest`;
  document.querySelector('meta[name=apple-mobile-web-app-title]').content = nom;
  document.title = `${nom} · Relevé de courses`;
  document.documentElement.dataset.espace = espace;
  document.querySelector('#bande').textContent = `Espace ${espace}`;
  ESPACE = espace;
  delete session.connectes;
  return reessayable(ouvrirEspace);
}
/** Page d'accueil avec le choix de l'espace, même si un seul des deux est connecté. */
export const changerEspace = () => allerEspace('', '#accueil');

/** { superviseur, chauffeur } → instance Firebase de chaque espace ; null tant que ce n'est pas attribué. */
function instances() {
  try { return JSON.parse(localStorage.getItem('instances')); } catch { return null; }
}
/** Nom d'un réglage local : chaque espace a les siens. */
const cle = (k, espace = ESPACE) => {
  const i = instances();
  return !espace || !i || i[espace] === ORIGINE ? k : `${espace}:${k}`;
};

// ---------- Réglages (copie locale, synchronisée avec la base en mode partagé) ----------

const DEFAUTS = {
  domicile: null,          // { adresse, label, lat, lon }
  centre: { adresse: 'Place Royale, 44000 Nantes' }, // point « Nantes centre » (H4, à confirmer)
  rayonPeriph: 4.5,        // km à vol d'oiseau depuis le centre = « dans le périphérique »
  frere: 'Moi',            // nom affiché pour les courses du frère (seules à compter dans les IK)
  chauffeurs: [],          // mode téléphone seul : noms des chauffeurs
  releve: { nom: '', societe: '', siret: '', modele: '', immat: '', cv: '5' }, // en-tête du relevé IK
  envoiMail: null,         // { url, cle } : script Google pour envoyer les récaps par e-mail
  cleOrs: '',              // facultatif : clé OpenRouteService (repli des itinéraires)
  derniereSauvegarde: null,
};

export function reglages() {
  try { return { ...DEFAUTS, ...JSON.parse(localStorage.getItem(cle('reglages')) || '{}') }; }
  catch { return { ...DEFAUTS }; }
}

export function enregistrerReglages(r) {
  localStorage.setItem(cle('reglages'), JSON.stringify(r));
  if (session.role === 'superviseur') {
    const { cleOrs, derniereSauvegarde, ...partage } = r;
    fb.setDoc(fb.doc(fb.db, 'espaces', session.uid), { reglages: partage }, { merge: true }).catch(() => {});
    // les chauffeurs ont besoin du point « centre » et du rayon pour les frais d'approche
    for (const ch of session.chauffeurs || []) {
      if (ch.centre?.lat !== r.centre?.lat || ch.rayonPeriph !== r.rayonPeriph) {
        fb.setDoc(fb.doc(fb.db, 'chauffeurs', ch.acces), { centre: r.centre, rayonPeriph: r.rayonPeriph, frere: r.frere }, { merge: true }).catch(() => {});
      }
    }
    publierIdentite(r.releve);
  }
}

/** Ce que les chauffeurs voient de leur superviseur : nom et société, rien d'autre (ni e-mail, ni adresse, ni SIRET). */
const identite = (releve) => ({ nom: (releve && releve.nom) || '', societe: (releve && releve.societe) || '' });

/** Recopie nom et société du superviseur sur la fiche de chacun de ses chauffeurs (seulement si ça a changé). */
function publierIdentite(releve) {
  const superviseur = identite(releve);
  for (const ch of session.chauffeurs || []) {
    if (ch.superviseur?.nom === superviseur.nom && ch.superviseur?.societe === superviseur.societe) continue;
    ch.superviseur = superviseur;
    fb.setDoc(fb.doc(fb.db, 'chauffeurs', ch.acces), { superviseur }, { merge: true }).catch(() => {});
  }
}

export function nouvelId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

function secret(n = 20) {
  const a = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const r = crypto.getRandomValues(new Uint8Array(n));
  return Array.from(r, (x) => a[x % a.length]).join('');
}

// ---------- Session ----------

/** role : 'local' (téléphone seul) | 'superviseur' | 'chauffeur' | 'deconnecte' | 'code' | 'rattacher'
 *         | 'accueil' (choix de l'espace) | 'reessayer' (compte invérifiable, réseau faible) */
export const session = { role: 'local', uid: null, email: null, acces: null, nom: null, chauffeurs: [] };
export const partage = !!FIREBASE || EMULATEUR;
let fb = null; // instance Firebase de l'espace de cette page

/** Ouvre l'instance Firebase demandée : une connexion et une copie locale de la base par instance. */
async function ouvrirInstance(nom) {
  const m = await import('../vendor/firebase.js');
  const app = m.initializeApp(FIREBASE || { apiKey: 'demo', projectId: 'demo-releve', authDomain: 'localhost' }, nom);
  const auth = m.getAuth(app);
  let db;
  try {
    db = m.initializeFirestore(app, { localCache: m.persistentLocalCache({ tabManager: m.persistentSingleTabManager() }) });
  } catch { db = m.initializeFirestore(app, {}); }
  if (EMULATEUR) {
    m.connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    m.connectFirestoreEmulator(db, '127.0.0.1', 8080);
  }
  // App Check : seules les pages de l'appli peuvent parler à la base (activé quand la clé est renseignée)
  if (APPCHECK && !EMULATEUR) { try { m.initializeAppCheck(app, { provider: new m.ReCaptchaV3Provider(APPCHECK), isTokenAutoRefreshEnabled: true }); } catch { /* sans App Check */ } }
  return { ...m, auth, db };
}
const ouvertes = {}; // instances déjà ouvertes sur cette page
const instance = (nom) => (ouvertes[nom] ||= ouvrirInstance(nom));

async function chargerFirebase() {
  fb ||= await instance(instances()[ESPACE]);
  return fb;
}

/** Compte connecté sur une instance (null si aucun). */
const utilisateur = (f) => new Promise((ok) => { const off = f.onAuthStateChanged(f.auth, (u) => { off(); ok(u); }); });

const erreurReseau = () => Object.assign(new Error('Impossible de vérifier ton compte. Vérifie ta connexion internet, puis réessaie.'), { reseau: true });

/** Vrai espace d'un compte e-mail : chauffeur si marqué dans comptes/{uid}, sinon superviseur.
 *  Lecture impossible (réseau) = erreur, jamais un espace choisi par défaut. */
async function espaceDuCompte(f, user) {
  const c = await f.getDoc(f.doc(f.db, 'comptes', user.uid)).catch(() => null);
  if (c) return c.exists() ? 'chauffeur' : 'superviseur';
  // hors réseau : l'espace gardé dans le téléphone prouve que c'est un superviseur
  const e = await f.getDoc(f.doc(f.db, 'espaces', user.uid)).catch(() => null);
  if (e && e.exists()) return 'superviseur';
  throw erreurReseau();
}

/** Première ouverture depuis la v5.5 : attribue la connexion d'origine à l'espace de son compte. */
async function attribuerInstances() {
  if (instances()) return;
  const f = await instance(ORIGINE);
  const user = await utilisateur(f);
  let espace = 'superviseur';
  if (user && !user.isAnonymous) {
    espace = await espaceDuCompte(f, user);
    localStorage.setItem('compteVerifie', user.uid);
  } else if (localStorage.getItem('lienChauffeur') && localStorage.getItem('codeChauffeur')) espace = 'chauffeur';
  localStorage.setItem('instances', JSON.stringify({ superviseur: 'superviseur', chauffeur: 'chauffeur', [espace]: ORIGINE }));
}

/** Qui est connecté à cet espace sur ce téléphone ? (e-mail, 'lien' pour un ancien lien, null si personne) */
async function connecteA(espace) {
  const f = await instance(instances()[espace]);
  const u = await utilisateur(f);
  if (u && !u.isAnonymous) return u.email;
  return espace === 'chauffeur' && localStorage.getItem(cle('lienChauffeur', espace)) && localStorage.getItem(cle('codeChauffeur', espace)) ? 'lien' : null;
}

/** Attend l'état de connexion au démarrage. Renvoie la session (role 'redirection' : une autre page s'ouvre). */
export async function demarrer() {
  if (!FIREBASE && !EMULATEUR) { session.role = 'local'; return session; }
  // Un lien reçu ouvre toujours son espace, y compris les anciens liens vers la page d'accueil
  const vise = parametre('c') || parametre('i') ? 'chauffeur' : (parametre('s') ? 'superviseur' : ESPACE);
  if (vise !== ESPACE) { session.role = 'redirection'; allerEspace(vise, location.hash); return session; }
  return reessayable(async () => {
    await attribuerInstances();
    return ESPACE ? ouvrirEspace() : accueil();
  });
}

/** Réseau trop faible pour vérifier le compte : écran « Réessayer », jamais un espace au hasard. */
async function reessayable(f) {
  try { return await f(); } catch (e) {
    if (!e.reseau) throw e;
    session.role = 'reessayer';
    return session;
  }
}

/** Page d'accueil : un seul espace connecté = on l'ouvre ; aucun ou les deux = on demande. */
async function accueil() {
  const [superviseur, chauffeur] = await Promise.all([connecteA('superviseur'), connecteA('chauffeur')]);
  if (!!superviseur !== !!chauffeur && location.hash !== '#accueil') {
    return entrerDansEspace(superviseur ? 'superviseur' : 'chauffeur');
  }
  Object.assign(session, { role: 'accueil', connectes: { superviseur, chauffeur } });
  return session;
}

async function ouvrirEspace() {
  await chargerFirebase();
  const lien = parametre('c');
  if (lien) {
    // Lien chauffeur : l'icône de l'écran d'accueil doit garder le lien (sinon iPhone ouvre la page sans lui)
    document.querySelector('link[rel=manifest]')?.remove();
  }
  if (parametre('i')) session.invitation = normaliserCode(parametre('i'));
  if (parametre('s')) session.invitationSup = normaliserCode(parametre('s'));
  const user = await utilisateur(fb);
  if (user && !user.isAnonymous) {
    // connexion interrompue avant la vérification (page fermée au mauvais moment) : on vérifie maintenant
    let bon = localStorage.getItem(cle('compteVerifie')) === user.uid;
    if (!bon) { try { await verifierEspace(user); bon = true; } catch (e) { if (e.reseau) throw e; } }
    if (bon) { await ouvrirCompte(user); return session; }
  }
  // Le lien n'est mémorisé qu'après un code valide : ouvrir un lien sans code ne bloque pas l'appli
  const lienMemo = localStorage.getItem(cle('lienChauffeur'));
  const code = localStorage.getItem(cle('codeChauffeur'));
  const essai = lien || lienMemo;
  if (ESPACE === 'chauffeur' && essai && code && (!lien || lien === lienMemo)) {
    try { await ouvrirChauffeur(essai, code); return session; } catch { localStorage.removeItem(cle('codeChauffeur')); }
  }
  if (lien) { session.role = 'code'; session.lienEnAttente = lien; return session; }
  session.role = 'deconnecte';
  return session;
}

/** Code d'invitation : 8 caractères sans ambiguïté (pas de O/0, I/1). */
const ALPHA_INV = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const normaliserCode = (x) => String(x || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
export const afficherCode = (c) => (c && c.length === 8 ? `${c.slice(0, 4)}-${c.slice(4)}` : c || '');
function nouvelleInvitation() {
  return Array.from(crypto.getRandomValues(new Uint8Array(8)), (x) => ALPHA_INV[x % 32]).join('');
}

const ouvrirCompte = (user) => (ESPACE === 'chauffeur' ? ouvrirChauffeurCompte(user) : ouvrirSuperviseur(user));

/** Refuse (et déconnecte) un compte qui n'appartient pas à l'espace de cette page. */
async function verifierEspace(user) {
  const reel = await espaceDuCompte(fb, user);
  if (reel === ESPACE) { localStorage.setItem(cle('compteVerifie'), user.uid); return; }
  await fb.signOut(fb.auth);
  throw new Error(`Cette adresse est celle d'un compte ${reel}. Saisis l'adresse de ton compte ${ESPACE}, ou reviens à l'accueil et choisis « ${reel === 'superviseur' ? 'Superviseur' : 'Chauffeur'} ».`);
}

/** Compte chauffeur : retrouve sa fiche (rattachée à son compte). Sans fiche : il doit saisir son code. */
async function ouvrirChauffeurCompte(user) {
  const s = await fb.getDocs(fb.query(fb.collection(fb.db, 'chauffeurs'), fb.where('compte', '==', user.uid)));
  if (s.empty && s.metadata.fromCache) throw erreurReseau(); // hors réseau : « aucune fiche » ne veut rien dire
  Object.assign(session, { role: 'rattacher', uid: user.uid, email: user.email, compte: true, acces: null, chauffeurs: [] });
  const fiches = s.docs.map((d) => ({ acces: d.id, ...d.data() }));
  const f = fiches.find((x) => x.actif && !x.supprime);
  if (!f) { session.desactive = fiches.length > 0; return; }
  Object.assign(session, { role: 'chauffeur', acces: f.acces, nom: f.nom, owner: f.owner, tva: !!f.tva, superviseur: identite(f.superviseur) });
  localStorage.removeItem(cle('codeChauffeur')); localStorage.removeItem(cle('lienChauffeur'));
  localStorage.setItem(cle('reglages'), JSON.stringify({ ...reglages(), centre: f.centre || DEFAUTS.centre, rayonPeriph: f.rayonPeriph || DEFAUTS.rayonPeriph, frere: f.frere || 'Moi', domicile: null }));
}

/** Rattache le compte connecté à une fiche, via le code d'invitation ou l'accès déjà connu (ancien lien). */
export async function rattacher({ code, acces }) {
  const uid = fb.auth.currentUser.uid;
  if (code) {
    const i = await fb.getDoc(fb.doc(fb.db, 'invitations', normaliserCode(code))).catch(() => null);
    if (!i || !i.exists()) throw erreurInvitation();
    acces = i.data().acces;
  }
  const f = await fb.getDoc(fb.doc(fb.db, 'chauffeurs', acces)).catch(() => null);
  if (!f || !f.exists()) throw new Error('Fiche chauffeur introuvable. Demande un nouveau code.');
  if (!f.data().actif) throw new Error('Cet accès a été désactivé par ton superviseur.');
  if (f.data().compte && f.data().compte !== uid) throw new Error('Cette fiche est déjà rattachée à un autre compte.');
  if (!f.data().compte) await fb.setDoc(fb.doc(fb.db, 'chauffeurs', acces), { compte: uid, compteEmail: fb.auth.currentUser.email, compteLe: new Date().toISOString() }, { merge: true });
  // usage unique : l'invitation ne sert plus
  for (const c of new Set([code && normaliserCode(code), f.data().invitation].filter(Boolean))) await fb.deleteDoc(fb.doc(fb.db, 'invitations', c)).catch(() => {});
  delete session.invitation;
  history.replaceState(null, '', location.pathname + location.search);
  await ouvrirChauffeurCompte(fb.auth.currentUser);
}

/** Création d'un compte chauffeur : e-mail + mot de passe, puis rattachement (code ou ancien lien). */
export async function creerCompteChauffeur(email, mdp, { code, acces }) {
  await chargerFirebase();
  if (code) {
    // vérifie le code avant de créer le compte (évite un compte orphelin si le code est faux)
    if (!fb.auth.currentUser) await fb.signInAnonymously(fb.auth);
    const i = await fb.getDoc(fb.doc(fb.db, 'invitations', normaliserCode(code))).catch(() => null);
    if (!i || !i.exists()) throw erreurInvitation();
  }
  const cred = await fb.createUserWithEmailAndPassword(fb.auth, email.trim(), mdp);
  await fb.setDoc(fb.doc(fb.db, 'comptes', cred.user.uid), { role: 'chauffeur', creeLe: new Date().toISOString() });
  localStorage.setItem(cle('compteVerifie'), cred.user.uid);
  await rattacher({ code, acces });
}

async function ouvrirSuperviseur(user) {
  const e = await fb.getDoc(fb.doc(fb.db, 'espaces', user.uid)).catch(() => null);
  // ni la base ni le téléphone n'ont les réglages : ouvrir quand même risquerait de les remplacer par des vides
  if (!e && !localStorage.getItem(cle('reglages'))) throw erreurReseau();
  Object.assign(session, { role: 'superviseur', uid: user.uid, email: user.email, acces: null, nom: null });
  if (e && e.exists() && e.data().reglages) {
    const locales = reglages();
    localStorage.setItem(cle('reglages'), JSON.stringify({ ...locales, ...e.data().reglages }));
  }
  await chargerChauffeurs();
  // fiches créées avant la v5.4 : complétées à l'ouverture (depuis la base, jamais depuis la copie du téléphone)
  if (e && e.exists() && e.data().reglages) publierIdentite(e.data().reglages.releve);
}

async function chargerChauffeurs() {
  const q = fb.query(fb.collection(fb.db, 'chauffeurs'), fb.where('owner', '==', session.uid));
  const s = await fb.getDocs(q);
  session.chauffeurs = s.docs.map((d) => ({ acces: d.id, ...d.data() })).sort((a, b) => a.nom.localeCompare(b.nom));
}

const SEPT_JOURS = 7 * 86400000;
const erreurInvitation = () => new Error('Code d\'invitation inconnu, expiré ou déjà utilisé. Demande un nouveau code.');

/** Connexion à l'espace de cette page, ou création d'un espace superviseur (sur invitation d'un superviseur existant). */
export async function connexion(email, mdp, { creer, codeSup }) {
  await chargerFirebase();
  if (!creer) {
    const { user } = await fb.signInWithEmailAndPassword(fb.auth, email.trim(), mdp);
    await verifierEspace(user);
    await ouvrirCompte(user);
    return;
  }
  const code = normaliserCode(codeSup);
  if (!fb.auth.currentUser) await fb.signInAnonymously(fb.auth);
  const i = await fb.getDoc(fb.doc(fb.db, 'invitationsSup', code)).catch(() => null);
  if (!i || !i.exists()) throw erreurInvitation();
  const cred = await fb.createUserWithEmailAndPassword(fb.auth, email.trim(), mdp);
  await fb.setDoc(fb.doc(fb.db, 'espaces', cred.user.uid), { invitationSup: code, creeLe: new Date().toISOString(), reglages: {} });
  localStorage.setItem(cle('compteVerifie'), cred.user.uid);
  await fb.deleteDoc(fb.doc(fb.db, 'invitationsSup', code)).catch(() => {});
  await ouvrirSuperviseur(cred.user);
}

/** Invitation à ouvrir un nouvel espace superviseur (8 caractères, 7 jours, usage unique). */
export async function inviterSuperviseur() {
  const code = nouvelleInvitation();
  await fb.setDoc(fb.doc(fb.db, 'invitationsSup', code), { owner: session.uid, creeLe: new Date().toISOString(), expire: new Date(Date.now() + SEPT_JOURS) });
  return code;
}

/** Chauffeur : supprime son compte. Sa fiche est détachée ; ses courses restent chez le superviseur
 *  (preuve des missions et des montants). Demande le mot de passe (sécurité de Firebase). */
export async function supprimerMonCompte(mdp) {
  const u = fb.auth.currentUser;
  await fb.reauthenticateWithCredential(u, fb.EmailAuthProvider.credential(u.email, mdp));
  if (session.acces) await fb.setDoc(fb.doc(fb.db, 'chauffeurs', session.acces), { compte: null, compteEmail: null, compteLe: null, compteSupprimeLe: new Date().toISOString() }, { merge: true });
  await fb.deleteDoc(fb.doc(fb.db, 'comptes', u.uid)).catch(() => {});
  await fb.deleteUser(u);
  for (const k of ['reglages', 'ik', 'codeChauffeur', 'lienChauffeur', 'compteVerifie']) localStorage.removeItem(cle(k)); // l'autre espace n'est pas touché
  location.hash = '';
  location.reload();
}

export async function motDePasseOublie(email) {
  await chargerFirebase();
  await fb.sendPasswordResetEmail(fb.auth, email.trim());
}

/** Quitter l'écran du code sans se connecter (ex. : le superviseur a ouvert un lien chauffeur). */
export function oublierLien() {
  session.role = 'deconnecte';
  session.lienEnAttente = null;
  delete session.invitation;
  history.replaceState(null, '', location.pathname + location.search);
}

export async function deconnexion() {
  await fb.signOut(fb.auth);
  localStorage.removeItem(cle('codeChauffeur'));
  localStorage.removeItem(cle('lienChauffeur'));
  location.hash = '';
  location.reload();
}

/** Chauffeur : lien secret + code à 4 chiffres. */
export async function ouvrirChauffeur(lien, code) {
  await chargerFirebase();
  if (!fb.auth.currentUser) await fb.signInAnonymously(fb.auth);
  const acces = `${lien}-${code}`;
  const d = await fb.getDoc(fb.doc(fb.db, 'chauffeurs', acces));
  if (!d.exists()) throw new Error('Code incorrect.');
  const f = d.data();
  if (!f.actif) throw new Error('Ce lien a été désactivé. Demande un nouveau lien.');
  Object.assign(session, { role: 'chauffeur', uid: fb.auth.currentUser.uid, acces, nom: f.nom, owner: f.owner, tva: !!f.tva, superviseur: identite(f.superviseur), chauffeurs: [] });
  localStorage.setItem(cle('codeChauffeur'), code);
  localStorage.setItem(cle('lienChauffeur'), lien);
  localStorage.setItem(cle('reglages'), JSON.stringify({ ...reglages(), centre: f.centre || DEFAUTS.centre, rayonPeriph: f.rayonPeriph || DEFAUTS.rayonPeriph, frere: f.frere || 'Moi', domicile: null }));
}

// ---------- Chauffeurs (superviseur) ----------

/** Code d'accès à 6 chiffres (les anciens codes à 4 chiffres restent valables). */
function nouveauCode() {
  return String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, '0');
}

export const chauffeurs = {
  liste: () => session.chauffeurs,
  async creer(nom) {
    const r = reglages();
    const lien = secret(), code = nouveauCode();
    const fiche = { owner: session.uid, nom: nom.trim(), actif: true, creeLe: new Date().toISOString(), centre: r.centre, rayonPeriph: r.rayonPeriph, frere: r.frere, superviseur: identite(r.releve) };
    await fb.setDoc(fb.doc(fb.db, 'chauffeurs', `${lien}-${code}`), fiche);
    await chauffeurs.invitation(`${lien}-${code}`).catch(() => {}); // règles pas encore publiées : l'ancien lien marche
    await chargerChauffeurs();
    return { lien, code };
  },
  /** Code d'invitation du chauffeur (créé au besoin). null si la fiche a déjà un compte. */
  async invitation(acces) {
    const d = await fb.getDoc(fb.doc(fb.db, 'chauffeurs', acces));
    const f = d.data();
    if (f.compte) return null;
    if (f.invitation) {
      const i = await fb.getDoc(fb.doc(fb.db, 'invitations', f.invitation)).catch(() => null);
      if (i && i.exists()) return f.invitation;
      await fb.deleteDoc(fb.doc(fb.db, 'invitations', f.invitation)).catch(() => {}); // expirée : on la retire
    }
    const code = nouvelleInvitation();
    await fb.setDoc(fb.doc(fb.db, 'invitations', code), { acces, owner: session.uid, creeLe: new Date().toISOString(), expire: new Date(Date.now() + SEPT_JOURS) });
    await fb.setDoc(fb.doc(fb.db, 'chauffeurs', acces), { invitation: code }, { merge: true });
    const ch = session.chauffeurs.find((x) => x.acces === acces); if (ch) ch.invitation = code;
    return code;
  },
  /** Détache le compte du chauffeur (ex. : changement d'e-mail) : il devra utiliser un nouveau code. */
  async detacher(acces) {
    await fb.setDoc(fb.doc(fb.db, 'chauffeurs', acces), { compte: null, compteEmail: null, compteLe: null }, { merge: true });
    await chargerChauffeurs();
  },
  async activer(acces, actif) {
    await fb.setDoc(fb.doc(fb.db, 'chauffeurs', acces), { actif }, { merge: true });
    await chargerChauffeurs();
  },
  /** Complète la fiche (identité, véhicule, société). Le nom affiché suit prénom + nom. */
  async maj(acces, champs) {
    await fb.setDoc(fb.doc(fb.db, 'chauffeurs', acces), JSON.parse(JSON.stringify(champs)), { merge: true });
    await chargerChauffeurs();
  },
  /**
   * Retire un chauffeur de l'appli. S'il a des courses, sa fiche est seulement masquée
   * (lien coupé, courses gardées et toujours comptées) ; sinon elle est effacée.
   * Renvoie 'masque' ou 'efface'.
   */
  async supprimer(acces) {
    const s = await fb.getDocs(fb.collection(fb.db, `chauffeurs/${acces}/courses`));
    if (s.empty) await fb.deleteDoc(fb.doc(fb.db, 'chauffeurs', acces));
    else await fb.setDoc(fb.doc(fb.db, 'chauffeurs', acces), { supprime: true, actif: false, supprimeLe: new Date().toISOString() }, { merge: true });
    await chargerChauffeurs();
    return s.empty ? 'efface' : 'masque';
  },
  async restaurer(acces) {
    await fb.setDoc(fb.doc(fb.db, 'chauffeurs', acces), { supprime: false, actif: true }, { merge: true });
    await chargerChauffeurs();
  },
  /**
   * Nouveau lien et nouveau code : la fiche et toutes ses courses passent sous le nouvel accès
   * (copiées d'abord, puis retirées de l'ancien), l'ancien lien ne marche plus. Rien n'est perdu.
   */
  async regenerer(acces) {
    const ancienne = await fb.getDoc(fb.doc(fb.db, 'chauffeurs', acces));
    if (!ancienne.exists()) throw new Error('fiche introuvable');
    const nouvel = `${secret()}-${nouveauCode()}`;
    // nouvel accès = nouveau départ : compte détaché, ancienne invitation retirée
    const { invitation: ancInv, ...donnees } = ancienne.data();
    if (ancInv) await fb.deleteDoc(fb.doc(fb.db, 'invitations', ancInv)).catch(() => {});
    await fb.setDoc(fb.doc(fb.db, 'chauffeurs', nouvel), { ...donnees, compte: null, compteEmail: null, compteLe: null, regenereLe: new Date().toISOString() });
    const s = await fb.getDocs(fb.collection(fb.db, `chauffeurs/${acces}/courses`));
    for (const d of s.docs) await fb.setDoc(fb.doc(fb.db, `chauffeurs/${nouvel}/courses`, d.id), d.data());
    const verif = await fb.getDocs(fb.collection(fb.db, `chauffeurs/${nouvel}/courses`));
    if (verif.size < s.size) throw new Error('copie des courses incomplète : ancien lien conservé');
    for (const d of s.docs) await justificatifs.rattacher(idsJustifs(d.data()), nouvel);
    for (const d of s.docs) await fb.deleteDoc(fb.doc(fb.db, `chauffeurs/${acces}/courses`, d.id));
    await fb.deleteDoc(fb.doc(fb.db, 'chauffeurs', acces));
    await chargerChauffeurs();
    await chauffeurs.invitation(nouvel).catch(() => {});
    return nouvel;
  },
  lienDe(acces) {
    const [lien, code] = acces.split('-');
    return { url: `${RACINE}chauffeur/#c=${lien}`, code };
  },
  lienInvitation(code) { return `${RACINE}chauffeur/#i=${code}`; },
};

// ---------- Courses ----------

const DB = 'releve-courses', VERSION = 1, T = 'courses';
let dbp;

function idb() {
  if (!dbp) {
    dbp = new Promise((ok, ko) => {
      const r = indexedDB.open(DB, VERSION);
      r.onupgradeneeded = () => r.result.createObjectStore(T, { keyPath: 'id' });
      r.onsuccess = () => ok(r.result);
      r.onerror = () => ko(r.error);
    });
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  }
  return dbp;
}

async function tx(mode, f) {
  const d = await idb();
  return new Promise((ok, ko) => {
    const t = d.transaction(T, mode);
    const res = f(t.objectStore(T));
    t.oncomplete = () => ok(res && 'result' in res ? res.result : res);
    t.onerror = () => ko(t.error);
  });
}

const chemins = new Map(); // id → chemin de la collection dans la base partagée

/** Collection où ranger une course selon son chauffeur. */
function collectionPour(c) {
  if (session.role === 'chauffeur') return `chauffeurs/${session.acces}/courses`;
  const r = reglages();
  const memes = session.chauffeurs.filter((x) => x.nom === c.chauffeur && c.chauffeur !== r.frere);
  const ch = memes.find((x) => x.actif && !x.supprime) || memes[0];
  return ch ? `chauffeurs/${ch.acces}/courses` : `espaces/${session.uid}/courses`;
}

const propre = (c) => JSON.parse(JSON.stringify(c, (k, v) => (k.startsWith('_') || v === undefined ? undefined : v)));

export const courses = {
  /** Courses visibles. plage = { de, a } (AAAA-MM-JJ) : ne lit que cette période, pour limiter les lectures
   *  (quota gratuit de 50 000 lectures par jour, et vitesse quand l'historique grossit). */
  async tout(plage = null) {
    const dansPlage = (c) => !plage || ((c.date || '') >= plage.de && (c.date || '') <= plage.a);
    if (session.role === 'local') return (await tx('readonly', (s) => s.getAll())).filter(dansPlage);
    const cols = session.role === 'chauffeur'
      ? [`chauffeurs/${session.acces}/courses`]
      : [`espaces/${session.uid}/courses`, ...session.chauffeurs.map((c) => `chauffeurs/${c.acces}/courses`)];
    const res = [];
    await Promise.all(cols.map(async (col) => {
      const ref = fb.collection(fb.db, col);
      const s = await fb.getDocs(plage ? fb.query(ref, fb.where('date', '>=', plage.de), fb.where('date', '<=', plage.a)) : ref);
      // Le dossier fait foi (pas le nom écrit dans la course) : une course rangée chez un chauffeur
      // ne peut jamais compter dans les IK du frère, quel que soit le nom saisi.
      const ch = session.chauffeurs.find((x) => col === `chauffeurs/${x.acces}/courses`);
      s.forEach((d) => {
        chemins.set(d.id, col);
        const c = d.data();
        if (session.role === 'superviseur') {
          c._frere = col.startsWith('espaces/');
          if (ch) c.chauffeur = ch.nom;
        }
        res.push(c);
      });
    }));
    return res;
  },
  /** Courses d'un seul chauffeur (superviseur) : une seule requête au lieu de tout recharger. */
  async duChauffeur(acces, aaaamm) {
    const ch = session.chauffeurs.find((x) => x.acces === acces);
    const col = `chauffeurs/${acces}/courses`;
    const ref = fb.collection(fb.db, col);
    const s = await fb.getDocs(aaaamm ? fb.query(ref, fb.where('date', '>=', `${aaaamm}-01`), fb.where('date', '<=', `${aaaamm}-31`)) : ref);
    return s.docs.map((d) => { chemins.set(d.id, col); return { ...d.data(), _frere: false, chauffeur: ch ? ch.nom : d.data().chauffeur }; });
  },
  async lire(id) {
    if (session.role === 'local') return tx('readonly', (s) => s.get(id));
    if (!chemins.has(id)) await courses.tout();
    const col = chemins.get(id);
    if (!col) return null;
    const d = await fb.getDoc(fb.doc(fb.db, col, id));
    if (!d.exists()) return null;
    const c = d.data();
    if (session.role === 'superviseur') {
      c._frere = col.startsWith('espaces/');
      const ch = session.chauffeurs.find((x) => col === `chauffeurs/${x.acces}/courses`);
      if (ch) c.chauffeur = ch.nom;
    }
    return c;
  },
  async ecrire(c) {
    if (session.role === 'local') return tx('readwrite', (s) => s.put(c));
    const owner = session.role === 'chauffeur' ? session.owner : session.uid;
    if (session.role === 'chauffeur') c.chauffeur = session.nom; // toujours au nom de sa fiche
    const col = collectionPour(c);
    const ancien = chemins.get(c.id);
    // Hors réseau, la base garde l'écriture dans le téléphone et l'envoie au retour du réseau :
    // on n'attend pas la confirmation du serveur au-delà de quelques secondes.
    const envoi = (async () => {
      await fb.setDoc(fb.doc(fb.db, col, c.id), propre({ ...c, owner }));
      // changement de chauffeur : la course change de dossier (son historique la suit)
      if (ancien && ancien !== col) {
        await fb.deleteDoc(fb.doc(fb.db, ancien, c.id));
        await justificatifs.rattacher(idsJustifs(c), col.startsWith('chauffeurs/') ? col.split('/')[1] : '');
      }
    })();
    chemins.set(c.id, col);
    const attente = await Promise.race([envoi.then(() => 'ok'), new Promise((ok) => setTimeout(() => ok('attente'), 2500))]);
    if (attente === 'attente') {
      envoi.catch((e) => window.dispatchEvent(new CustomEvent('erreur-envoi', { detail: e })));
      window.dispatchEvent(new CustomEvent('hors-ligne'));
    }
  },
  /** Restauration d'une sauvegarde : ajoute seulement les courses absentes (une course existante,
   *  peut-être modifiée depuis, n'est jamais remplacée par sa vieille copie). Renvoie { ajoutees, gardees }. */
  async importer(liste) {
    const deja = new Set((await courses.tout()).map((c) => c.id));
    let ajoutees = 0;
    for (const c of liste) {
      if (!c || !c.id || deja.has(c.id)) continue;
      await courses.ecrire(c); ajoutees++;
    }
    return { ajoutees, gardees: liste.length - ajoutees };
  },
};

// ---------- Justificatifs (photos des péages) ----------
// Rangés à part dans justificatifs/{id} (une photo par document, compressée) pour ne pas alourdir
// la liste des courses. La course garde seulement les références { id }. Rien ne s'efface.

const idJustif = () => 'j' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export const justificatifs = {
  /** Enregistre une photo (image JPEG en data URL) pour la course c. Renvoie la référence à garder dans la course. */
  async ajouter(c, data) {
    const id = idJustif();
    if (session.role === 'local') return { id, data };
    const owner = session.role === 'chauffeur' ? session.owner : session.uid;
    const col = collectionPour(c);
    const acces = col.startsWith('chauffeurs/') ? col.split('/')[1] : '';
    const envoi = fb.setDoc(fb.doc(fb.db, 'justificatifs', id), { owner, acces, course: c.id, data, creeLe: new Date().toISOString() });
    // hors réseau : l'écriture part au retour du réseau
    const r = await Promise.race([envoi.then(() => 'ok'), new Promise((ok) => setTimeout(() => ok('attente'), 4000))]);
    if (r === 'attente') envoi.catch((e) => window.dispatchEvent(new CustomEvent('erreur-envoi', { detail: e })));
    return { id };
  },
  /** Image d'un justificatif (data URL), ou null si illisible. */
  async lire(ref) {
    if (ref.data) return ref.data;
    if (session.role === 'local') return null;
    const d = await fb.getDoc(fb.doc(fb.db, 'justificatifs', ref.id)).catch(() => null);
    return d && d.exists() ? d.data().data : null;
  },
  /** Superviseur : rattache les justificatifs d'une course au dossier où elle se trouve (changement de chauffeur ou de lien). */
  async rattacher(ids, acces) {
    if (session.role !== 'superviseur') return;
    for (const id of ids) await fb.setDoc(fb.doc(fb.db, 'justificatifs', id), { acces }, { merge: true }).catch(() => {});
  },
};

const idsJustifs = (c) => (c.peages || []).flatMap((p) => (p.justifs || []).map((j) => j.id));

// ---------- Données IK (superviseur) ----------
// Rangées à côté des réglages, dans espaces/{uid} (champ « ik ») : ajout seul, rien d'existant n'est modifié.
// { uber: { 'AAAA-MM-JJ': km }, bolt: { 'AAAA-MM': km }, compteur: { 'AAAA-MM': { debut, fin } } }

export const ik = {
  async lire() {
    if (session.role === 'superviseur') {
      const e = await fb.getDoc(fb.doc(fb.db, 'espaces', session.uid));
      return (e.exists() && e.data().ik) || {};
    }
    try { return JSON.parse(localStorage.getItem(cle('ik')) || '{}'); } catch { return {}; }
  },
  /** Fusionne un complément, ex. { uber: { '2027-01-05': 24.1 } } (les autres jours restent). */
  async completer(patch) {
    if (session.role === 'superviseur') {
      await fb.setDoc(fb.doc(fb.db, 'espaces', session.uid), { ik: patch }, { merge: true });
      return;
    }
    const d = await ik.lire();
    for (const [k, v] of Object.entries(patch)) d[k] = { ...(d[k] || {}), ...v };
    localStorage.setItem(cle('ik'), JSON.stringify(d));
  },
};
