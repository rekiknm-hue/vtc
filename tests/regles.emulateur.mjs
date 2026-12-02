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
// Deux superviseurs
const A = await client('A'); const ua = (await createUserWithEmailAndPassword(A.auth, `a${t}@t.fr`, 'secret123')).user.uid;
const B = await client('B'); const ub = (await createUserWithEmailAndPassword(B.auth, `b${t}@t.fr`, 'secret123')).user.uid;
await setDoc(doc(A.db, 'espaces', ua), { reglages: { frere: 'Moi' }, ik: { bolt: { '2026-12': 100 } } });
await setDoc(doc(B.db, 'espaces', ub), { reglages: { frere: 'Naim' } });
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

console.log(`\n${res.filter(Boolean).length}/${res.length} vérifications OK`);
for (const c of [A, B, K, X]) await deleteApp(c.app);
process.exit(0);
