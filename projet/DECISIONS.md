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

## Décisions du 02/12/2026
| Date | Décision | Par |
|---|---|---|
| 02/12/2026 | Pivot : plus de suivi GPS. Web app de relevé de courses (capture → fiche → km et montant). La preuve de concept Android est mise de côté. | Naïm |
| 02/12/2026 | Km IK : domicile → prise en charge + km de course + dépose → domicile pour chaque mission. Risque URSSAF signalé et accepté. | Naïm |
| 02/12/2026 | Trajet scolaire = mission d'assistance (mêmes règles). | Naïm |
| 02/12/2026 | Sections 1 à 4 de la fiche v3 validées. **Dérogation** : pas de spec détaillée ni de PoC séparée, V1 utilisable par le frère au plus tard le vendredi 04/12. | Naïm |
| 02/12/2026 | Pas d'IA payante : lecture des captures par OCR gratuit dans le téléphone (Tesseract) + règles par format. Nouveau format = nouvelle règle. | Naïm |
| 02/12/2026 | Adresses et itinéraires : services publics de l'IGN (Géoplateforme), gratuits et sans clé. Clé OpenRouteService facultative en secours, saisie dans l'appli, jamais dans le dépôt. | Claude |
| 02/12/2026 | Hébergement GitHub Pages (dossier `docs/`). V1 : données stockées dans le téléphone du frère + sauvegarde à exporter. Base en ligne ajoutée avec les comptes chauffeurs. | Claude |
| 02/12/2026 | Données client : ni nom, ni téléphone, ni date de naissance, ni capture brute enregistrés. | Naïm |
| 02/12/2026 | « Dans le périphérique » approché par un rayon autour du point « Nantes centre » (4,5 km par défaut, réglable) ; frais d'approche modifiables sur chaque course. DPR : km IK = aller-retour domicile ↔ prise en charge. | Claude, à confirmer par Naïm |

## 02/12 17h : onglets
- 4 onglets : Courses (ajout par le bouton +), IK, Chauffeurs, Compte. Les chauffeurs voient Courses et Compte.
- Changement d’affichage uniquement : aucune donnée déplacée ni supprimée, base et règles inchangées.
- Supprimer un chauffeur (poubelle + confirmation) : effacé seulement s’il n’a aucune course ; sinon masqué (lien coupé), courses gardées, restaurable via « Voir les chauffeurs supprimés ».
- Km arrondis au km le plus proche (,0-,4 en dessous ; ,5-,9 au-dessus) pour montants, IK, affichage et exports. Distances brutes gardées en base. Paliers d’approche : distance exacte, sans arrondi (confirmé par le frère le 02/12 17h33).
- IK par période = barème(cumul fin) − barème(cumul début) : le taux suit la tranche du cumul annuel, total des mois = barème officiel (décision Naïm 02/12 17h41). Remplace le taux fixe 0,427.
- PDF IK : mise en page pro (bénéficiaire, société, SIRET, véhicule, détail aller/course/retour, calcul au barème, attestation signée) ; périodes Mois et Année (correction Naïm : pas de dates libres ni de semaine). Fiche superviseur (société, SIRET, véhicule, CV, immat) dans Compte.
- Attestation du PDF IK : « Fait à » = ville du domicile du superviseur, « Le » = date de génération, signature dessinée au doigt dans la fiche superviseur (reglages.releve.signature, PNG 600×200).
- Adresses (départ, arrivée, domicile, centre) : propositions pendant la frappe (BAN via IGN) ; « ✓ Adresse reconnue » au choix ; alerte avant enregistrement si une adresse est reconnue avec peu de certitude (non bloquant, pour garder les adresses lues sur les captures).
- Adresse hors liste (introuvable ou reconnue avec peu de certitude) : pas de km théoriques ; km de course (et aller/retour pour le superviseur) saisis à la main + case « Je confirme ces km » ; course enregistrée confirmée, tracée dans l’historique ; frais d’approche à saisir par le superviseur.
- Accès chauffeurs : lien + code (6 chiffres pour les nouveaux, anciens codes 4 chiffres valables), « Régénérer le lien » (fiche + courses déplacées vers le nouvel accès, ancien lien coupé). Pas de comptes à mot de passe.
- Fiche chauffeur : e-mail + téléphone. Récap mensuel PDF par chauffeur partagé via le menu du téléphone (WhatsApp, e-mail), envoi manuel gratuit.
- Montants chauffeurs affichés comme estimations (≈, mention « susceptible d’être revue ») dans l’appli et le récap.
- Onglet Compte du chauffeur : nom et société de son superviseur (demande Naïm 28/12, v5.4). Recopiés de la fiche superviseur vers chaque fiche chauffeur (champ `superviseur`) à l'enregistrement et à l'ouverture de l'appli par le superviseur ; ni e-mail, ni adresse, ni SIRET. Règles d'accès inchangées.
- Rue absente de la liste des adresses IGN (demande Naïm 30/12, v5.7, ex. boulevard de l'Europe à Nantes) : cherchée dans la carte des routes IGN (BD TOPO, gratuit), point au milieu de la rue. Rue trouvée d'un autre nom que la rue demandée : « ce n'est pas la même rue », km à confirmer. Courses déjà enregistrées inchangées.
- Recherche par lieu (demande Naïm 30/12, v5.8) : gares, aéroport, hôpitaux, cliniques… proposés avant les adresses (lieux IGN + liste intégrée `docs/js/lieux.js` : gare de Nantes nord / sud, gare routière, CHU, aérogare…). Parkings, trams et vélos écartés. Nom ambigu sur une capture (« CHU, Nantes ») : pas deviné, à choisir dans la liste.
