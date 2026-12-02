// Tests d'intrusion des règles d'accès, à lancer sur l'émulateur Firebase :
//   npm i firebase firebase-tools && npx firebase emulators:start --project demo-releve --only auth,firestore
//   puis : node tests/regles.emulateur.mjs
import { initializeApp, deleteApp } from 'firebase/app';
import { getAuth, connectAuthEmulator, createUserWithEmailAndPassword, signInAnonymously } from 'firebase/auth';
import { getFirestore, connectFirestoreEmulator, doc, getDoc, setDoc, getDocs, collection, query, where, deleteDoc } from 'firebase/firestore';
let n = 0;
async function client(nom) {
  const app = initializeApp({ apiKey: 'demo', projectId: 'demo-releve' }, nom + (n++));
  const auth = getAuth(app); connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  const db = getFirestore(app); connectFirestoreEmulator(db, '127.0.0.1', 8080);
  return { app, auth, db };
}
const res = [];
async function attendu(lib, refuse, f) {
  let ok;
  try { await f(); ok = true; } catch (e) { ok = false; if (e.code !== 'permission-denied') console.log('  (erreur', e.code, e.message.slice(0, 80), ')'); }
  const bon = refuse ? !ok : ok;
  res.push(bon); console.log(bon ? '✓' : '✗ ÉCHEC', refuse ? 'REFUSÉ attendu :' : 'AUTORISÉ attendu :', lib, '→', ok ? 'autorisé' : 'refusé');
}
const t = Date.now();
// Écriture « administrateur » sur l'émulateur (passe outre les règles) : amorce les invitations superviseur
async function admin(chemin, champs) {
  const fields = Object.fromEntries(Object.entries(champs).map(([k, v]) => [k, v instanceof Date ? { timestampValue: v.toISOString() } : { stringValue: String(v) }]));
  const r = await fetch(`http://127.0.0.1:8080/v1/projects/demo-releve/databases/(default)/documents/${chemin}`, { method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: JSON.stringify({ fields }) });
  if (!r.ok) throw new Error('admin ' + r.status);
}
const expire = new Date(Date.now() + 7 * 86400000);
await admin(`invitationsSup/SUPA${String(t).slice(-4)}`, { owner: 'admin', expire });
await admin(`invitationsSup/SUPB${String(t).slice(-4)}`, { owner: 'admin', expire });
// Deux superviseurs
const A = await client('A'); const ua = (await createUserWithEmailAndPassword(A.auth, `a${t}@t.fr`, 'secret123')).user.uid;
const B = await client('B'); const ub = (await createUserWithEmailAndPassword(B.auth, `b${t}@t.fr`, 'secret123')).user.uid;
console.log('\n— Ouverture des espaces superviseur (sur invitation)');
await attendu('A ouvre son espace SANS invitation', true, () => setDoc(doc(A.db, 'espaces', ua), { reglages: {} }));
await attendu('A ouvre son espace avec un faux code', true, () => setDoc(doc(A.db, 'espaces', ua), { invitationSup: 'FAUXCODE', reglages: {} }));
await attendu('A ouvre son espace avec son invitation', false, () => setDoc(doc(A.db, 'espaces', ua), { invitationSup: `SUPA${String(t).slice(-4)}`, reglages: { frere: 'Moi' }, ik: { bolt: { '2026-12': 100 } } }));
await attendu('A efface l\'invitation utilisée', false, () => deleteDoc(doc(A.db, 'invitationsSup', `SUPA${String(t).slice(-4)}`)));
await setDoc(doc(B.db, 'espaces', ub), { invitationSup: `SUPB${String(t).slice(-4)}`, reglages: { frere: 'Naim' } });
await admin(`invitationsSup/VIEILLE${String(t).slice(-1)}`, { owner: 'admin', expire: new Date(Date.now() - 86400000) });
const Q = await client('Q'); await createUserWithEmailAndPassword(Q.auth, `q${t}@t.fr`, 'secret123');
await attendu('un inconnu ouvre un espace avec une invitation EXPIRÉE', true, () => setDoc(doc(Q.db, 'espaces', Q.auth.currentUser.uid), { invitationSup: `VIEILLE${String(t).slice(-1)}`, reglages: {} }));
await attendu('un inconnu sans espace crée un chauffeur', true, () => setDoc(doc(Q.db, 'chauffeurs', `q${t}-111111`), { owner: Q.auth.currentUser.uid, nom: 'X', actif: true }));
await attendu('A (superviseur) crée une invitation superviseur', false, () => setDoc(doc(A.db, 'invitationsSup', `NEW${String(t).slice(-5)}`), { owner: ua, creeLe: 'x', expire }));
await attendu('un inconnu crée une invitation superviseur', true, () => setDoc(doc(Q.db, 'invitationsSup', 'PIRATE99'), { owner: Q.auth.currentUser.uid, creeLe: 'x', expire }));
const accA = `lienA${t}-1234`, accB = `lienB${t}-5678`;
await setDoc(doc(A.db, 'chauffeurs', accA), { owner: ua, nom: 'Karim', actif: true });
await setDoc(doc(B.db, 'chauffeurs', accB), { owner: ub, nom: 'Yanis', actif: true });
await setDoc(doc(A.db, `espaces/${ua}/courses`, 'c1'), { owner: ua, chauffeur: 'Moi', kmIk: 50 });
await setDoc(doc(A.db, `chauffeurs/${accA}/courses`, 'k1'), { owner: ua, chauffeur: 'Karim', historique: [{ champ: 'Création' }] });
await setDoc(doc(B.db, `chauffeurs/${accB}/courses`, 'y1'), { owner: ub, chauffeur: 'Yanis' });

console.log('\n— Superviseurs entre eux');
await attendu('B lit l\'espace (réglages + IK) de A', true, () => getDoc(doc(B.db, 'espaces', ua)));
await attendu('B lit les courses du frère A', true, () => getDocs(collection(B.db, `espaces/${ua}/courses`)));
await attendu('B liste les chauffeurs de A', true, () => getDocs(query(collection(B.db, 'chauffeurs'), where('owner', '==', ua))));
await attendu('B liste TOUS les chauffeurs', true, () => getDocs(collection(B.db, 'chauffeurs')));
await attendu('B liste ses propres chauffeurs', false, () => getDocs(query(collection(B.db, 'chauffeurs'), where('owner', '==', ub))));
await attendu('B crée un chauffeur au nom de A', true, () => setDoc(doc(B.db, 'chauffeurs', 'x-0000'), { owner: ua, nom: 'pirate', actif: true }));
await attendu('B réactive / modifie le chauffeur de A', true, () => setDoc(doc(B.db, 'chauffeurs', accA), { owner: ub, nom: 'Karim', actif: true }));
const lb = (await getDocs(query(collection(B.db, 'chauffeurs'), where('owner', '==', ub)))).docs.map((d) => d.data().nom);
console.log('  B voit ses chauffeurs :', lb.join(', '));

console.log('\n— Chauffeur de A (lien + code)');
const K = await client('K'); await signInAnonymously(K.auth);
await attendu('Karim lit sa fiche', false, () => getDoc(doc(K.db, 'chauffeurs', accA)));
await attendu('Karim lit ses courses', false, () => getDocs(collection(K.db, `chauffeurs/${accA}/courses`)));
await attendu('Karim ajoute une course à son nom', false, () => setDoc(doc(K.db, `chauffeurs/${accA}/courses`, 'k2'), { owner: ua, chauffeur: 'Karim', historique: [{ champ: 'Création' }] }));
await attendu('Karim confirme ses km (ajout d\'historique)', false, () => setDoc(doc(K.db, `chauffeurs/${accA}/courses`, 'k1'), { owner: ua, chauffeur: 'Karim', kmConfirmes: 20, historique: [{ champ: 'Création' }, { champ: 'kmConfirmes' }] }));
await attendu('Karim écrit une course au nom du frère (IK)', true, () => setDoc(doc(K.db, `chauffeurs/${accA}/courses`, 'k3'), { owner: ua, chauffeur: 'Moi' }));
await attendu('Karim fixe lui-même ses frais d\'approche', true, () => setDoc(doc(K.db, `chauffeurs/${accA}/courses`, 'k1'), { owner: ua, chauffeur: 'Karim', approcheManuelle: 50, historique: [{ champ: 'Création' }, { champ: 'kmConfirmes' }] }));
await attendu('Karim efface l\'historique', true, () => setDoc(doc(K.db, `chauffeurs/${accA}/courses`, 'k1'), { owner: ua, chauffeur: 'Karim', historique: [] }));
await attendu('Karim supprime une course', true, () => deleteDoc(doc(K.db, `chauffeurs/${accA}/courses`, 'k1')));
await attendu('Karim envoie sa course chez le superviseur B', true, () => setDoc(doc(K.db, `chauffeurs/${accA}/courses`, 'k4'), { owner: ub, chauffeur: 'Karim' }));
await attendu('Karim lit l\'espace / les IK du frère', true, () => getDoc(doc(K.db, 'espaces', ua)));
await attendu('Karim lit les courses du frère', true, () => getDocs(collection(K.db, `espaces/${ua}/courses`)));
await attendu('Karim liste les chauffeurs', true, () => getDocs(collection(K.db, 'chauffeurs')));
await attendu('Karim se met actif / change sa fiche', true, () => setDoc(doc(K.db, 'chauffeurs', accA), { owner: ua, nom: 'Karim', actif: true }));
await attendu('Karim lit les courses de Yanis (chez B) sans son code', true, () => getDocs(collection(K.db, `chauffeurs/lienB${t}-0000/courses`)));

console.log('\n— Mauvais code / lien désactivé');
const X = await client('X'); await signInAnonymously(X.auth);
const fx = await getDoc(doc(X.db, 'chauffeurs', `lienA${t}-0000`));
console.log(fx.exists() ? '✗ ÉCHEC mauvais code accepté' : '✓ mauvais code : fiche introuvable'); res.push(!fx.exists());
// Vitesse d'une attaque par force brute du code (lien connu)
let t0 = Date.now(); for (let i = 0; i < 100; i++) await getDoc(doc(X.db, 'chauffeurs', `lienA${t}-${String(i).padStart(4, '0')}`));
console.log(`  100 codes testés en ${((Date.now() - t0) / 1000).toFixed(1)} s (émulateur local)`);
await setDoc(doc(A.db, 'chauffeurs', accA), { owner: ua, nom: 'Karim', actif: false });
await attendu('Karim désactivé lit ses courses', true, () => getDocs(collection(K.db, `chauffeurs/${accA}/courses`)));
await attendu('Karim désactivé ajoute une course', true, () => setDoc(doc(K.db, `chauffeurs/${accA}/courses`, 'k5'), { owner: ua, chauffeur: 'Karim' }));
await attendu('le frère voit toujours les courses de Karim désactivé', false, () => getDocs(collection(A.db, `chauffeurs/${accA}/courses`)));
await attendu('le frère corrige les frais d\'approche d\'une course de Karim', false, () => setDoc(doc(A.db, `chauffeurs/${accA}/courses`, 'k1'), { owner: ua, chauffeur: 'Karim', approcheManuelle: 7 }, { merge: true }));

console.log('\n— Comptes chauffeurs et invitations');
const accA2 = `lienC${t}-123456`;
await setDoc(doc(A.db, 'chauffeurs', accA2), { owner: ua, nom: 'Sami', actif: true });
await setDoc(doc(A.db, `chauffeurs/${accA2}/courses`, 's1'), { owner: ua, chauffeur: 'Sami', historique: [] });
const inv = `INV${String(t).slice(-5)}`;
await attendu('A crée une invitation pour son chauffeur', false, () => setDoc(doc(A.db, 'invitations', inv), { acces: accA2, owner: ua }));
await attendu('B crée une invitation vers le chauffeur de A', true, () => setDoc(doc(B.db, 'invitations', 'PIRATE01'), { acces: accA2, owner: ub }));
await attendu('B crée une invitation au nom de A', true, () => setDoc(doc(B.db, 'invitations', 'PIRATE02'), { acces: accA2, owner: ua }));
const S = await client('S'); const us = (await createUserWithEmailAndPassword(S.auth, `s${t}@t.fr`, 'secret123')).user.uid;
await attendu('Sami marque son compte « chauffeur »', false, () => setDoc(doc(S.db, 'comptes', us), { role: 'chauffeur', creeLe: 'x' }));
await attendu('Sami se donne un autre rôle', true, () => setDoc(doc(S.db, 'comptes', us), { role: 'superviseur' }));
await attendu('Sami liste toutes les invitations', true, () => getDocs(collection(S.db, 'invitations')));
await attendu('Sami lit son invitation (code exact)', false, () => getDoc(doc(S.db, 'invitations', inv)));
await attendu('Sami (compte chauffeur) liste les chauffeurs de A via owner', true, () => getDocs(query(collection(S.db, 'chauffeurs'), where('owner', '==', ua))));
await attendu('Sami crée un espace superviseur', true, () => setDoc(doc(S.db, 'espaces', us), { reglages: {} }));
await attendu('Sami rattache la fiche en modifiant aussi son nom', true, () => setDoc(doc(S.db, 'chauffeurs', accA2), { compte: us, nom: 'Moi' }, { merge: true }));
await attendu('Sami rattache la fiche à son compte', false, () => setDoc(doc(S.db, 'chauffeurs', accA2), { compte: us, compteEmail: 'x', compteLe: 'y' }, { merge: true }));
await attendu('Sami efface l\'invitation utilisée', false, () => deleteDoc(doc(S.db, 'invitations', inv)));
await attendu('Sami retrouve sa fiche par son compte', false, async () => { const q = await getDocs(query(collection(S.db, 'chauffeurs'), where('compte', '==', us))); if (q.size !== 1) throw new Error('fiche non trouvée'); });
await attendu('Sami lit et ajoute ses courses', false, async () => { await getDocs(collection(S.db, `chauffeurs/${accA2}/courses`)); await setDoc(doc(S.db, `chauffeurs/${accA2}/courses`, 's2'), { owner: ua, chauffeur: 'Sami', historique: [] }); });
await attendu('Sami change de chauffeur rattaché (vole la fiche de Karim)', true, () => setDoc(doc(S.db, 'chauffeurs', accA), { compte: us }, { merge: true }));
await attendu('Sami lit les courses de Yanis chez B (même en connaissant l\'identifiant)', true, () => getDocs(collection(S.db, `chauffeurs/${accB}/courses`)));
await attendu('superviseur B lit les courses de Yanis... de A (identifiant connu)', true, () => getDocs(collection(B.db, `chauffeurs/${accA2}/courses`)));
const Z = await client('Z'); const uz = (await createUserWithEmailAndPassword(Z.auth, `z${t}@t.fr`, 'secret123')).user.uid;
await setDoc(doc(Z.db, 'comptes', uz), { role: 'chauffeur', creeLe: 'x' });
await attendu('un autre compte re-rattache la fiche déjà prise de Sami', true, () => setDoc(doc(Z.db, 'chauffeurs', accA2), { compte: uz, compteEmail: 'z', compteLe: 'z' }, { merge: true }));
await attendu('ancien lien + code (anonyme) lit la fiche rattachée', true, () => getDoc(doc(K.db, 'chauffeurs', accA2)));
await attendu('ancien lien + code (anonyme) lit les courses rattachées', true, () => getDocs(collection(K.db, `chauffeurs/${accA2}/courses`)));
await attendu('ancien lien + code ajoute une course à la fiche rattachée', true, () => setDoc(doc(K.db, `chauffeurs/${accA2}/courses`, 's3'), { owner: ua, chauffeur: 'Sami', historique: [] }));
await attendu('le superviseur A voit les courses de Sami', false, () => getDocs(collection(A.db, `chauffeurs/${accA2}/courses`)));
await attendu('le superviseur A détache le compte de Sami', false, () => setDoc(doc(A.db, 'chauffeurs', accA2), { compte: null, compteEmail: null }, { merge: true }));
await setDoc(doc(A.db, 'chauffeurs', accA2), { actif: false }, { merge: true });
await attendu('compte chauffeur rattache une fiche désactivée', true, () => setDoc(doc(Z.db, 'chauffeurs', accA2), { compte: uz, compteEmail: 'z', compteLe: 'z' }, { merge: true }));
await attendu('le frère A garde ses droits superviseur (sans marque chauffeur)', false, () => getDoc(doc(A.db, 'espaces', ua)));
console.log('\n— Expiration des invitations chauffeur et suppression de compte');
await setDoc(doc(A.db, 'chauffeurs', accA2), { actif: true }, { merge: true });
await setDoc(doc(A.db, 'invitations', `EXP${String(t).slice(-5)}`), { acces: accA2, owner: ua, expire: new Date(Date.now() - 1000) });
await attendu('lire une invitation chauffeur expirée', true, () => getDoc(doc(Z.db, 'invitations', `EXP${String(t).slice(-5)}`)));
await attendu('Sami se rattache à nouveau à la fiche', false, () => setDoc(doc(S.db, 'chauffeurs', accA2), { compte: us, compteEmail: 's', compteLe: 's' }, { merge: true }));
await attendu('Sami se détache de sa fiche (suppression de son compte)', false, () => setDoc(doc(S.db, 'chauffeurs', accA2), { compte: null, compteEmail: null, compteLe: null, compteSupprimeLe: 'x' }, { merge: true }));
await attendu('Sami détaché lit encore les courses', true, () => getDocs(collection(S.db, `chauffeurs/${accA2}/courses`)));
await attendu('Sami efface sa marque chauffeur', false, () => deleteDoc(doc(S.db, 'comptes', us)));
await attendu('Sami (sans marque, sans espace) n\'est pas superviseur', true, () => getDocs(query(collection(S.db, 'chauffeurs'), where('owner', '==', us))));

console.log(`\n${res.filter(Boolean).length}/${res.length} vérifications OK`);
for (const c of [A, B, K, X, S, Z, Q]) await deleteApp(c.app);
process.exit(0);
