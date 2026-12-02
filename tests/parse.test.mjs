// Tests des règles de lecture. Exemples FICTIFS, construits sur le modèle des vrais formats
// (aucune donnée réelle de client dans le dépôt). Les lignes parasites imitent les erreurs de l'OCR.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyser } from '../docs/js/parse.js';

test('fiche Comet (adresse sur 2 lignes, icônes lues comme des lettres)', () => {
  const r = analyser(`17:32
Bénéficiaire
» DUPONT Jean
& +33600000000
22 1 passager À 0 bagage
Mission F61234567AB_452909F
| » Inter Mutuelles Assistance {
(D F61234567
® Le 4 novembre 2026 à 18:00
O 12 Rue de la Paix, 44800 SAINT-
HERBLAIN, FR |
Q 3 Allée des Tilleuls, 44400 REZE, FR |
@ 180 minutes
Information paiement (TTC)
Tarif préfectoral standard`);
  assert.equal(r.source, 'Comet');
  assert.equal(r.ref, 'F61234567AB');
  assert.equal(r.assisteur, 'IMA');
  assert.equal(r.date, '2026-11-04');
  assert.equal(r.heure, '18:00');
  assert.equal(r.depart, '12 Rue de la Paix, 44800 SAINT-HERBLAIN');
  assert.equal(r.arrivee, '3 Allée des Tilleuls, 44400 REZE');
  assert.equal(r.passagers, 1);
  assert.deepEqual(r.manquants, []);
});

test('fiche Comet : voie sur une ligne, complément sur la suivante', () => {
  const r = analyser(`Mission F60000001AD_452909F
» Inter Mutuelles Assistance
® Le 16 octobre 2026 à 15:59
O 8 RUE DES LILAS 1ER ETAGE |
Ÿ BELLEVUE 2, 44100 NANTES, FR |
Q 6 ALIEE DES ROSES, 44000 NANTES, FR ;
@ 180 minutes`);
  assert.equal(r.depart, '8 RUE DES LILAS, 44100 NANTES');
  assert.equal(r.arrivee, '6 ALIEE DES ROSES, 44000 NANTES');
  assert.equal(r.heure, '15:59');
});

test('SMS à libellés avec date et heure', () => {
  const r = analyser(`Numéro de
commande : F60000002AF
Votre code
prestataire : 452909F
Notre assuré : MARTIN
Claire
Bénéficiaire : Martin Claire
Nous vous confirmons que nous
prenons en charge le trajet
suivant :
Lieu de départ :
BAT LES PINS N 1 52 RUE DES CHENES
44200 NANTES
Lieu de destination :
GARAGE DU CENTRE
22 RUE DU MOULIN
35230 NOYAL-CHATILLON-S-
SEICHE
Téléphone : +33600000001
Date : 28/11/2026
Heure : 10:00
Information
complémentaire : néant`);
  assert.equal(r.source, 'SMS');
  assert.equal(r.ref, 'F60000002AF');
  assert.equal(r.assisteur, 'IMA');
  assert.equal(r.date, '2026-11-28');
  assert.equal(r.heure, '10:00');
  assert.equal(r.depart, '52 RUE DES CHENES, 44200 NANTES');
  assert.equal(r.arrivee, '22 RUE DU MOULIN, 35230 NOYAL-CHATILLON-S-SEICHE');
});

test('SMS sans date (heure « au domicile ») : date à compléter', () => {
  const r = analyser(`lun. 12 oct. à 22:23
F60000003AC
Votre code
prestataire : 452909F
Notre assuré : DURAND PAUL
MISSION
Nous vous confirmons que nous
prenons en charge le trajet
suivant en Conduit.Ecole-TAXI
Lieu de départ :
4 RUE DE LA LANDE
44840 LES-SORINIERES
Lieu de destination :
École JULES VERNE
101 RUE DU PORT
44400 REZE
Téléphone : +33600000002
Heure : 08:25 au domicile`);
  assert.equal(r.ref, 'F60000003AC');
  assert.equal(r.heure, '08:25');
  assert.equal(r.date, '');
  assert.deepEqual(r.manquants, ['date']);
  assert.equal(r.depart, '4 RUE DE LA LANDE, 44840 LES-SORINIERES');
  assert.equal(r.arrivee, '101 RUE DU PORT, 44400 REZE');
});

test('SMS trajet scolaire : date de naissance ignorée, adresses dans l\'ordre, km indicatifs', () => {
  const r = analyser(`Trajet scolaire
Nom & Prénom de l'enfant :
LEGRAND TOM
Date de naissance : 13/11/2017 (9
ans)
Observations :
Date du déplacement :
19/11/2026
(Foyer les Pins - 02 00 00 00 00 )
- 1 Avenue de la Gare, 49570
Mauges-sur-Loire
Lieu et heure de départ :
-
(IME les Chênes -
02.00.00.00.00 ) - 2 Chemin de
Rigné, 49150 Baugé-en-Anjou à
09:00
Lieu et heure de d'arrivée :
-
Observation du trajet :
Km en charge (à titre indicatif) :
67 km
Commande : 202600000 - LOT
5
Marché : E50000`);
  assert.equal(r.date, '2026-11-19');
  assert.equal(r.heure, '09:00');
  assert.equal(r.ref, '202600000');
  assert.equal(r.kmIndicatif, 67);
  assert.equal(r.depart, '1 Avenue de la Gare, 49570 Mauges-sur-Loire');
  assert.equal(r.arrivee, '2 Chemin de Rigné, 49150 Baugé-en-Anjou');
});

test('aucune donnée personnelle dans le résultat', () => {
  const r = analyser(`Bénéficiaire
» DUPONT Jean
& +33612345678
Mission F61234567AB_452909F
® Le 4 novembre 2026 à 18:00
O 12 Rue de la Paix, 44800 SAINT-HERBLAIN, FR
Q 3 Allée des Tilleuls, 44400 REZE, FR`);
  const s = JSON.stringify(r);
  assert.ok(!/DUPONT|Jean|612345678/.test(s));
});

test('texte vide', () => {
  const r = analyser('');
  assert.deepEqual(r.manquants, ['date', 'heure', 'depart', 'arrivee']);
});

test('SMS collé depuis WhatsApp : l\'horodatage du transfert n\'est pas la date de la course', () => {
  const r = analyser(`[14:02, 02/12/2026] Frère: F60000003AC
Lieu de départ :
4 RUE DE LA LANDE
44840 LES-SORINIERES
Lieu de destination :
101 RUE DU PORT
44400 REZE
Heure : 08:25 au domicile`);
  assert.equal(r.date, '');
  assert.equal(r.heure, '08:25');
  assert.equal(r.ref, 'F60000003AC');
});
