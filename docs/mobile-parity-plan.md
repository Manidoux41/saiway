# SAIWAY — matrice de parité Web / Mobile

Date de référence : 30 novembre 2026  
Branche de travail : `docs/mobile-parity-and-domain-plan`

## Décisions produit validées

- Domaine cible : `saiway.asia`.
- Achat du domaine : **en attente d'une confirmation explicite**. Ne pas acheter, réserver, transférer ou modifier les DNS avant cette confirmation.
- Application mobile : **client et chauffeur uniquement**.
- Application Web : conserve client, chauffeur et administration.
- Backend : API Next.js existante, PostgreSQL et Prisma uniques. Pas de backend mobile ni de seconde base.
- Domaine/API de production à conserver jusqu'à l'achat et la validation de `saiway.asia` : `https://saiway.vercel.app`.

## État de l'infrastructure

| Élément | État constaté | Décision |
|---|---|---|
| GitHub | `Manidoux41/saiway`, branche principale `main` | Travail sur branche dédiée puis PR |
| Vercel | Projet `saiway`, ID `prj_vWMFC95iTYaktmRfh10s65ASd2no` | Conserver |
| Domaine Web actuel | `saiway.vercel.app`, vérifié sur le projet | Ne pas retirer |
| Domaine cible | `saiway.asia`, disponibilité consultée le 30/11/2026 : disponible | Achat suspendu |
| Prix observé | 0,99 USD première année ; 14,50 USD/an renouvellement | Prix indicatif, à revérifier avant achat |
| EAS | `EXPO_PUBLIC_API_URL=https://saiway.vercel.app` en preview et production | Ne pas changer avant migration DNS/HTTPS |
| API / données | API Next.js + PostgreSQL / Prisma | Socle unique Web et Mobile |

Aucun domaine n'a été acheté, ajouté au projet Vercel, vérifié ou configuré en DNS. Le domaine cible n'est pas encore une URL de production utilisable.

## Inventaire Web observé

### Pages publiques et client
- `/` : accueil et découverte.
- `/booking` : réservation et devis.
- `/booking/track` : suivi autorisé d'une réservation.
- `/ride` : course immédiate sans compte.
- `/auth` : inscription et connexion.
- `/account` : compte client.
- `/professionals` : inscription et parcours des établissements.
- `/blog`, `/blog/[postId]` : contenu touristique.
- `/contact`, `/about`, `/help`, `/install`.
- `/terms`, `/privacy`, `/cancellation-policy`, `/mobile-privacy`, `/account-deletion`.

### Chauffeur
- `/driver` : disponibilité, courses, GPS, finances et documents.

### Administration — Web uniquement
- `/admin` : administration, dispatch, comptes, flotte, professionnels, blog, publicité, contrats, finances, paie et audit.
- L'administration reste pleinement accessible sur le Web.
- Aucune application d'administration native n'est prévue dans le périmètre mobile approuvé.

## Inventaire Mobile observé

Application Expo SDK 58 / React Native avec Expo Router dans `mobile/src/app`.

- `index.tsx` : écran d'accueil / ouverture.
- `auth.tsx` : connexion et inscription.
- `guest.tsx` : parcours invité.
- `(main)/book.tsx` : réservation client.
- `(main)/trips.tsx` : liste des trajets.
- `trip/[id].tsx` : détail / suivi d'un trajet.
- `(main)/account.tsx` : compte et profil.
- `(main)/walkup.tsx` : course immédiate chauffeur.
- `(main)/finance.tsx` : finances chauffeur.
- `(main)/documents.tsx` : documents chauffeur.
- `legal.tsx` : informations légales.
- `(main)/_layout.tsx` : navigation principale client/chauffeur.

Le mobile consomme l'API Next.js existante. Les contrats de rôle natifs actuels sont client (`customer`) et chauffeur (`driver`). Ne pas ajouter de rôle administrateur au mobile.

## Matrice initiale de parité

Statuts : **présent** = écran/parcours documenté dans la version mobile ; **partiel / à vérifier** = présence de certains éléments mais parité exhaustive à mesurer ; **à construire** = aucun écran mobile équivalent identifié dans l'inventaire.

| Domaine | Web | Mobile | Priorité / action |
|---|---|---|---|
| Identité SAIWAY, langues FR/EN/KM | Présent | Présent | Comparaison visuelle et complétude des textes |
| Connexion / inscription client | Présent | Présent | Comparer validations, erreurs, session et récupération |
| Parcours invité | Présent | Présent | Vérifier consentement GPS, session, annulation et reprise |
| Réservation et devis serveur | Présent | Présent | Comparer champs, suppléments, cas limites et résultat tarifaire |
| Paiement PayWay / KHQR / espèces | Présent | Présent selon configuration | Tester retours, vérification serveur, reçus et doublons |
| Historique / détail des courses | Présent | Présent | Vérifier filtres, statuts, annulation et historique |
| Suivi GPS client | Présent | Présent | Vérifier autorisations, fraîcheur, arrêt et reprise |
| Profil client | Présent | Présent | Aligner toutes les propriétés et actions disponibles |
| Professionnels / réservation hôtel | Présent | Partiel / à vérifier | Vérifier l'inscription, le statut et les réservations d'établissement |
| Aide, contact, pages légales | Présent | Présent via liens Web | Vérifier contenu, traductions et navigation externe |
| Notifications client | Web Push | Push natif préparé | Tester consentement, appareils et événements |
| Planning chauffeur / recherche | Présent | Présent | Comparer tous les filtres et états |
| Disponibilité / véhicule | Présent | Présent | Vérifier règles serveur et synchronisation |
| Acceptation et progression de course | Présent | Présent | Comparer chaque transition et refus |
| Course immédiate / compteur | Présent | Présent | Vérifier devis, GPS incomplet, confirmation et clôture |
| Navigation / GPS chauffeur | Présent | Présent, limites arrière-plan documentées | Valider permissions et états ; ne pas promettre un suivi arrière-plan non implémenté |
| Contacts passager / QR | Présent | Présent | Vérifier données, permissions et partage |
| Carburant / dépenses chauffeur | Présent | Présent | Comparer validation, anti-doublon et historique |
| Paie / bulletins | Présent | Consultation et partage documentés | Vérifier toutes les informations et autorisations |
| Permis / documents chauffeur | Présent | Présent | Vérifier upload, lecture, remplacement et accès |
| Publicités visibles dans parcours client/chauffeur | Présent | Présent selon emplacements | Vérifier fréquence, consentement d'ouverture et statuts de course |
| Administration | Présent | **Hors périmètre mobile** | Conserver exclusivement sur Web |

Cette matrice est une première cartographie issue de l'arborescence et des README, pas une certification de parité. Chaque ligne doit être validée en comparant l'implémentation et les tests.

## Architecture cible et règles de parité

1. Le serveur Next.js reste l'unique autorité pour les prix, réservations, paiements, statuts, rôles, permissions, dispatch et données.
2. Le mobile consomme les mêmes endpoints ; aucune règle métier sensible ne doit être recodée comme source de vérité dans React Native.
3. Mutualiser contrats TypeScript/Zod, traductions, formatage, validation et tokens de marque lorsqu'ils peuvent être partagés sans coupler les composants natifs au DOM.
4. Les composants natifs peuvent respecter les conventions iOS/Android ; la parité signifie mêmes fonctionnalités, textes, données, états, validations et résultats métier, pas une copie pixel à pixel.
5. Les écrans mobile doivent couvrir tous les parcours client et chauffeur disponibles sur le Web dans le périmètre validé.
6. Ne pas ajouter d'espace administrateur, de menu admin, de rôle admin ou de routes d'administration natives.
7. Les droits sont toujours vérifiés par le serveur ; masquer un écran ne remplace jamais l'autorisation API.
8. Les données privées et les secrets ne sont jamais mis en cache partagé ni exposés dans des variables `EXPO_PUBLIC_*`.

## Plan d'exécution

### Lot 1 — Audit et tests de référence
- [ ] Inventorier précisément les routes Web, écrans natifs, composants, contrats et appels API.
- [ ] Exécuter les tests racine, lint, build, tests mobile, typecheck et Expo Doctor.
- [ ] Documenter les résultats initiaux et les éventuelles erreurs préexistantes.
- [ ] Compléter la matrice avec les fichiers et tests associés à chaque ligne.
- [ ] Prendre des captures de référence des principaux parcours Web et Mobile.

### Lot 2 — Socle commun
- [ ] Comparer les contrats de session, rôles et réponses API.
- [ ] Comparer les traductions FR/EN/KM et repérer les clés ou textes manquants.
- [ ] Aligner les tokens de marque, typographie, espacements, boutons, cartes et formulaires.
- [ ] Vérifier connexion, déconnexion, session expirée et profil.
- [ ] Corriger les écarts de manière incrémentale sans casser le backend.

### Lot 3 — Client
- [ ] Aligner accueil, réservation, devis, passagers, bagages, vol, instructions et lieux.
- [ ] Aligner invité, paiement, historique, annulation, suivi, reçu et notifications.
- [ ] Aligner compte, professionnels, aide et pages légales.
- [ ] Tester réseau lent/absent, session expirée, devis modifié, doublon et paiement en attente.

### Lot 4 — Chauffeur
- [ ] Aligner planning, recherche, disponibilité, véhicule et détail de course.
- [ ] Aligner acceptation, arrivée, démarrage, clôture et compte-rendu.
- [ ] Aligner GPS, navigation, course immédiate et compteur.
- [ ] Aligner contacts, QR, carburant, dépenses, paie, permis et documents.
- [ ] Tester permissions, GPS périmé, perte réseau, reprise au premier plan et course active.

### Lot 5 — Qualité et livraison
- [ ] Tests unitaires des contrats et helpers partagés.
- [ ] Tests d'intégration API par rôle et permissions.
- [ ] Tests de parcours Web/Mobile sur les mêmes jeux de données.
- [ ] Tests iOS et Android sur simulateur et appareils réels.
- [ ] Comparaison visuelle écran par écran, accessibilité et traductions.
- [ ] Build interne iOS/Android ; aucune publication publique sans validation.
- [ ] Mise à jour de cette matrice à chaque commit et livraison.

Règle : une fonctionnalité n'est « complète » qu'après validation Web + Mobile, y compris ses états d'erreur et permissions.

## Domaine saiway.asia — migration en attente

### Avant achat
- [x] Choix du domaine confirmé par le propriétaire du projet.
- [x] Disponibilité consultée auprès de Vercel le 30/11/2026.
- [ ] Attendre l'autorisation explicite d'achat.
- [ ] Ne pas acheter ni modifier les DNS.
- [ ] Ne pas ajouter le domaine comme domaine de production Vercel avant acquisition et contrôle de propriété.

### Après achat et confirmation
- [ ] Vérifier à nouveau disponibilité, prix et renouvellement.
- [ ] Ajouter `saiway.asia` au projet Vercel `saiway`.
- [ ] Suivre exactement les instructions DNS/verification retournées par Vercel ou le registrar.
- [ ] Attendre vérification et certificat HTTPS valide.
- [ ] Tester accès public, protection de déploiement et redirections.
- [ ] Définir l'URL canonique et mettre à jour les URLs serveur nécessaires.
- [ ] Modifier `EXPO_PUBLIC_API_URL` dans `mobile/eas.json` pour preview et production, uniquement après HTTPS opérationnel.
- [ ] Reconstruire les binaires natifs après changement de l'URL embarquée.
- [ ] Faire autoriser les callbacks et domaines par ABA PayWay avant d'activer le paiement réel.
- [ ] Tester connexion, réservation, paiement sandbox, GPS, notifications, pages légales et liens profonds.
- [ ] Conserver `saiway.vercel.app` jusqu'à validation complète des clients Web et Mobile.

## Journal des décisions et travaux

| Date | Décision / travail | Statut |
|---|---|---|
| 30/11/2026 | Domaine `saiway.asia` choisi ; achat en attente | Confirmé |
| 30/11/2026 | Périmètre mobile limité à client et chauffeur | Confirmé |
| 30/11/2026 | Administration conservée uniquement sur Web | Confirmé |
| 30/11/2026 | Création de la matrice initiale et du plan de parité | En cours |

## Liens

- Dépôt : https://github.com/Manidoux41/saiway
- Application Web actuelle : https://saiway.vercel.app
- Projet Vercel : https://vercel.com/dashboard
- Page Notion centrale : https://app.notion.com/p/428f1b8814f081268dc1ea3469d82b51
