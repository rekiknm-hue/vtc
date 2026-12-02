// Configuration de la base partagée (Firebase).
// Ces valeurs ne sont pas secrètes : elles identifient le projet. Les données sont protégées
// par les règles d'accès (fichier firestore.rules à la racine du dépôt).
// null = mode « téléphone seul » (données gardées dans le téléphone, sans compte).
export const FIREBASE = null;

// Tests locaux uniquement : émulateur Firebase (jamais activé en ligne).
export const EMULATEUR = new URLSearchParams(location.search).has('emulateur');
