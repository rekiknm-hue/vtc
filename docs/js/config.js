// Configuration de la base partagée (Firebase).
// Ces valeurs ne sont pas secrètes : elles identifient le projet. Les données sont protégées
// par les règles d'accès (fichier firestore.rules à la racine du dépôt).
// null = mode « téléphone seul » (données gardées dans le téléphone, sans compte).
export const FIREBASE = {
  apiKey: 'AIzaSyCxjVcAIu7aGsno_KYl2S_n2NRg59BrZ_o',
  authDomain: 'releves-courses.firebaseapp.com',
  projectId: 'releves-courses',
  storageBucket: 'releves-courses.firebasestorage.app',
  messagingSenderId: '936945212453',
  appId: '1:936945212453:web:e937ddc10b9c3845c833cc',
};

// Tests locaux uniquement : émulateur Firebase (jamais activé en ligne).
export const EMULATEUR = new URLSearchParams(location.search).has('emulateur');

// App Check (reCAPTCHA v3) : clé de site publique, à renseigner une fois créée dans la console.
// '' = désactivé. Ne pas « appliquer » App Check dans la console avant que cette clé soit en ligne.
export const APPCHECK = '';
