# DONE-CONTRACT — condition de « terminé »

> Contrat de la tâche en cours. Une fois la tâche livrée, ce fichier est remis à son modèle vierge
> (le contrat rempli part dans le message de commit).

<!-- Modèle vierge : `docs/harness/DONE-CONTRACT.modele.md`. Remettre le contrat à zéro, c'est
     copier ce fichier sur `DONE-CONTRACT.md` ; le reviewer juge alors le commit sur le contrat
     de HEAD, et `scripts/check-contract.sh` le voit vierge (JOURNAL J-022). -->

---

## Tâche

**Titre** : Finitions F5 — brouillon vide sur la Carte, langue du géocodage, jonction vérifiée avant le choix du point de départ

**Demande d'origine** : « Finitions F5 » (choix de Cédric le 2026-11-30, parmi les lots proposés),
avec, pour le point 1, « Carte : brouillon vide = aucune session » et, pour le point 3, « Vérifier
avant le choix » (erreur réseau à la vérification → on laisse choisir, `join` revérifie).

**Branche** : `fix/finitions-f5`, issue de `9be3d18` (`fix/fin-de-session-proprietaire`).

**Hors périmètre explicite** :

- Changer le moment où l'onglet Création crée son brouillon (`useCreateSessionFlow`) : le brouillon
  reste l'état de travail normal de l'onglet, seule la Carte change de lecture.
- La langue du géocodage direct (autocomplétion d'adresse), qui n'a pas de `'fr'` en dur.
- Faux `ISessionShareService` partagé, Anonymous Auth, purge des sessions expirées : lots à part
  (TODO).

---

## Conditions de fin

| #   | Condition                                                                                                                                                                                                                                                                                                                                                                                                          | Comment on le vérifie                                                                                                                                                                                      |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | La Carte affiche « Aucune session active » (`noSession`) pour une session sans participant, quel que soit son statut, sauf tant que le propriétaire peut encore terminer la session partagée (`canEndSession` ou `isEnding` : le bouton « Terminer la session » et son erreur restent visibles), et « Calcul en attente » (`notComputed`) dès qu'il y a au moins un participant sans point de rendez-vous calculé. | Test d'intégration `MapScreen` : session vide → `noSession` ; 1 participant → `notComputed` ; propriétaire avec session partagée vidée → bouton « Terminer la session » toujours présent.                  |
| 2   | Après une fin de session (invité via `useSharedSessionSync`, propriétaire via « Terminer la session »), l'onglet Création monté qui recrée un brouillon vide ne fait plus afficher « Calcul en attente » à la Carte.                                                                                                                                                                                               | Test d'intégration qui rend la Carte avec le brouillon vide recréé (`createSession()` après `resetSession`) → `noSession`.                                                                                 |
| 3   | Le géocodage inversé par GPS utilise la langue i18n courante, dans `useCreateSessionFlow` (ajout par GPS) et `useJoinStartPoint` (point de départ de la jonction) ; plus aucun `language: 'fr'` en dur dans `src/features`.                                                                                                                                                                                        | Tests des deux hooks avec i18n en `en` → `execute` appelé avec `language: 'en'` ; `grep -rn "language: 'fr'" src/features` vide (hors tests).                                                              |
| 4   | Les contrôles d'éligibilité de la jonction (introuvable, expirée, fermée, complète) sont dans une seule fonction pure du domaine, utilisée par `JoinSessionUseCase` et par la vérification préalable ; aucun contrôle dupliqué.                                                                                                                                                                                    | Tests unitaires de la fonction (chaque code + cas éligible, y compris le membre déjà présent s'il est traité aujourd'hui) ; tests existants de `JoinSessionUseCase` verts sans changement de comportement. |
| 5   | À l'ouverture de `JoinSessionScreen` avec un identifiant non vide, et hors cas « propriétaire qui ouvre son propre lien », l'écran affiche un état de vérification (chargement accessible), lit la session partagée et applique ces contrôles avant de proposer le choix du point de départ.                                                                                                                       | Test d'intégration : état « vérification » rendu, puis vue de choix une fois la session éligible.                                                                                                          |
| 6   | Une session introuvable, expirée, fermée ou complète à la vérification affiche directement la vue d'erreur avec le message `share:errors.*` existant correspondant, sans proposer le choix du point de départ.                                                                                                                                                                                                     | Tests d'intégration, un par code.                                                                                                                                                                          |
| 7   | Une erreur réseau ou inattendue pendant la vérification laisse l'utilisateur choisir son point de départ (`join` revérifie) ; aucune promesse rejetée non gérée.                                                                                                                                                                                                                                                   | Test d'intégration : `fetchSharedSession` rejette → vue de choix rendue.                                                                                                                                   |
| 8   | `join` garde tous ses contrôles : une session devenue inéligible entre la vérification et la jonction est toujours refusée avec son code.                                                                                                                                                                                                                                                                          | Test existant ou nouveau : vérification OK puis `join` → `expired`/`closed`/`not_found`.                                                                                                                   |
| 9   | Pas de mise à jour d'état après démontage pendant la vérification ; un changement d'identifiant de session relance la vérification et ignore la réponse de l'ancienne.                                                                                                                                                                                                                                             | Test du hook/écran : démontage avant résolution sans avertissement ; réponse périmée ignorée.                                                                                                              |
| 10  | Nouvelles strings (libellé de vérification, hint) en FR et EN, via `useTranslation()`.                                                                                                                                                                                                                                                                                                                             | `locales.parity.test.ts` et `locales.keys.test.ts` verts.                                                                                                                                                  |
| 11  | Les 3 items du TODO (brouillon vide, langue du géocodage, jonction vérifiée après le choix) sont cochés avec la décision retenue.                                                                                                                                                                                                                                                                                  | Relecture de `docs/context/TODO.md`.                                                                                                                                                                       |

---

## Socle systématique

- [ ] `npm run check` vert.
- [ ] Les trois états rendus (loading, error, empty) pour chaque écran touché.
- [ ] Toute donnée externe validée par un schéma Zod.
- [ ] Toute string affichée passe par `useTranslation()`.
- [ ] Docs de contexte mises à jour : `PROGRESS.md`, `TODO.md`, `ARCHITECTURE.md`.
- [ ] ADR si décision d'architecture.
- [ ] Verdict `APPROVED` du subagent `reviewer`.

---

## Ce qui reste à Cédric

- [ ] Sur appareil : ouvrir un lien de session terminée ou expirée → message d'erreur sans passer par le choix du point de départ.
- [ ] Sur appareil, téléphone en anglais : ajout par GPS et point de départ GPS → adresse en anglais.
- [ ] Sur appareil : après « Terminer la session » (ou fin vue par l'invité), la Carte affiche « Aucune session active ».
