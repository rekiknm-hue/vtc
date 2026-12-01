# Décisions du projet Km VTC

| Date | Décision | Par |
|---|---|---|
| 24/11/2026 | Phase 1 validée (fiche besoin). | Naïm (PO) |
| 24/11/2026 | Méthode de calcul : domicile → 1re prise en charge, km en course, dépose → prise en charge suivante si < 1 h, sinon retour base ; dernière dépose → domicile. | Naïm |
| 29/11/2026 | Export RGPD Uber analysé : pas d'adresses de prise en charge / dépose → passage au suivi GPS. | Naïm |
| 29/11/2026 | Web app abandonnée : appli Android installée en local (APK), téléphone Android pour le frère. | Naïm |
| 29/11/2026 | 2 activités : VTC (Uber/Bolt) et missions d'assistance, faites par le frère sous la même SASU. | Naïm |
| 29/11/2026 | Mode Auto par défaut ; Assistance / Perso au choix ; clôture par le frère, hebdo ou mensuelle au choix (mensuelle conseillée). | Naïm |
| 29/11/2026 | Maquette v5 retenue comme base. | Naïm |
| 29/11/2026 | **Dérogation à la méthode** : code demandé avant le jalon de fin de phase 2. Choix retenu : coder uniquement la **preuve de concept (phase 3)** pour lever le risque n°1 (Android qui coupe le suivi, démarrage auto sur Bluetooth). La V1 attend le jalon. | Naïm |
| 29/11/2026 | Compilation de l'APK par GitHub Actions (le poste de dev cloud n'a pas accès au SDK Android). Clé de signature de test versionnée (aucune valeur de sécurité, sert à installer les mises à jour par-dessus). | Claude, accepté par Naïm |

## Points ouverts
- Un seul téléphone (Uber, Bolt et traceur) ou deux ? Conditionne la bulle flottante.
- Puissance fiscale (CV) de l'Auris : carte grise, case P.6.
- Validation par un comptable : trajets domicile, règle du retour base à 1 h, montant annuel d'IK.

## Décisions du 01/12/2026
| Date | Décision | Par |
|---|---|---|
| 01/12/2026 | Pas de validation par un comptable : les règles de calcul (trajets domicile, retour base à 1 h, km de pause en Perso) sont validées par Naïm et son frère. Risque accepté : contestation en contrôle, couvert par une note de méthode jointe au PDF. | Naïm |
| 01/12/2026 | Archivage : dossier mensuel (PDF IK, CSV, traces GPS compressées, photo compteur) envoyé automatiquement sur le Google Drive du frère à chaque clôture ; 3 derniers mois gardés sur le téléphone ; conservation ≥ 4 ans ; sauvegarde quotidienne légère sur le même Drive. Proposé, à confirmer en spécification. | Claude, accord de principe de Naïm |
