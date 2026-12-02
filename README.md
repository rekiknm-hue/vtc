# Relevé de courses · web app (V1)

Adresse de l'appli : https://rekiknm-hue.github.io/vtc/ (iPhone : Safari → Partager → « Sur l'écran d'accueil »).

- Ajout d'une course par **capture d'écran** (fiche Comet, SMS d'assisteur) ou **texte collé** : lecture dans le téléphone, gratuite, sans IA.
- Calcul par la route (services publics IGN) : km domicile → prise en charge, km de course, km dépose → domicile, **km IK**, créneau jour / nuit, frais d'approche, **montant dû au chauffeur**.
- Liste du mois, confirmation des km réels, **DPR**, modification avec **historique** (rien ne s'efface), annulation, export tableur (CSV) et sauvegarde.
- Données sur le téléphone (V1). Aucune clé ni donnée client dans ce dépôt.

Code : `docs/` (HTML + JavaScript, sans compilation). Règles de lecture : `docs/js/parse.js`. Règles de calcul : `docs/js/calc.js`. Tests : `npm test`.

---

# Archive : Tracker · preuve de concept Android (mise de côté le 02/12/2026)

Appli Android de test. Objectif : vérifier sur un vrai téléphone que le suivi GPS tient une journée de VTC.
Ce n'est **pas** la V1 : pas de clôture, pas d'import Uber/Bolt, pas de calcul d'IK.

## Ce que fait la preuve de concept
- Démarrage automatique quand le téléphone se connecte au Bluetooth de la voiture, arrêt 5 min après la déconnexion.
- Bouton manuel Démarrer / Arrêter en secours (choix Auris ou autre véhicule, exclu des IK).
- Notification permanente avec 3 modes : Auto (VTC/Perso, tri à la clôture en V1), Assistance, Perso.
- Bulle flottante par-dessus Uber / Bolt / GPS : mode en cours + km du jour. Comme la bulle Uber : un toucher ouvre l'appli, glisser pour la déplacer (elle se colle au bord), glisser sur la croix en bas pour la fermer (elle revient au prochain démarrage du suivi). Appui long : menu rapide des modes. Contour vert = GPS OK, orange = pas de position depuis 2 min.
- Découpage en trajets (fin de trajet après 5 min à l'arrêt ou à chaque changement de mode).
- Liste des trajets du jour, changement de mode d'un trajet par un toucher (le mode d'origine est gardé).
- Journal des coupures par Android, trous GPS, GPS désactivé : c'est ce qu'on teste.
- Export CSV de tous les trajets dans Téléchargements.

## Installer sur le téléphone
1. Sur le téléphone, ouvrir la page **Releases** du dépôt GitHub (colonne de droite de la page d'accueil du dépôt).
2. Prendre la version la plus récente (« Preuve de concept n°… »), toucher le fichier `.apk`.
3. Ouvrir le fichier téléchargé. Android demande d'autoriser l'installation depuis le navigateur : accepter, puis **Installer**.
4. Si Play Protect avertit « appli inconnue » : « Installer quand même » (l'appli n'est pas sur le Play Store, c'est normal).
5. Les versions suivantes s'installent par-dessus, les données sont gardées.

## Réglages au premier lancement (section « Réglages » en bas de l'écran)
1. Localisation → Autoriser.
2. Localisation « Toujours autoriser » → choisir **Toujours autoriser**.
3. Notifications → Autoriser.
4. Bluetooth (appareils à proximité) → Autoriser.
5. Voiture Bluetooth → choisir la voiture dans la liste (elle doit être appairée avant).
6. Bulle flottante → autoriser « Afficher par-dessus les autres applis » pour Tracker.
7. Batterie « Non restreinte » → Autoriser.
8. Samsung / Xiaomi / Huawei : en plus, dans les réglages du téléphone, mettre l'appli en « Jamais en veille » / « Sans restriction ». Voir https://dontkillmyapp.com.

## Plan de test (5 jours de conduite)
| Test | Comment | Réussi si |
|---|---|---|
| Démarrage auto | Monter en voiture, démarrer | Notification « suivi actif » en moins d'1 min, sans toucher le téléphone |
| Arrêt auto | Couper le contact | Suivi arrêté ~5 min après |
| Journée complète | Une vraie journée VTC (13 h → minuit) | Aucune ligne « coupé par Android » dans le Journal |
| Km justes | Noter le compteur le matin et le soir | Écart appli / compteur < 3 % |
| Modes | Passer en Assistance puis Perso depuis la notification | Les trajets ont le bon mode |
| Bulle | Quitter l'appli pendant le suivi, ouvrir Uber | Bulle visible ; toucher = ouvre l'appli ; croix en bas = ferme ; appui long = modes |
| Batterie | Regarder la conso de l'appli le soir | < 10 % de la batterie sur la journée |

Envoyer en fin de test : capture du Journal, export CSV, relevés du compteur, modèle du téléphone.
