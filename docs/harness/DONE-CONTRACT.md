# DONE-CONTRACT — condition de « terminé »

> Contrat de la tâche en cours. Une fois la tâche livrée, ce fichier est remis à son modèle vierge
> (le contrat rempli part dans le message de commit).

<!-- Modèle vierge : `docs/harness/DONE-CONTRACT.modele.md`. Remettre le contrat à zéro, c'est
     copier ce fichier sur `DONE-CONTRACT.md` ; le reviewer juge alors le commit sur le contrat
     de HEAD, et `scripts/check-contract.sh` le voit vierge (JOURNAL J-022). -->

---

## Tâche

**Titre** : Tests des règles RTDB sur l'émulateur Firebase (`npm run test:rules`)

**Demande d'origine** : « on suit tes recos » (2026-12-03), sur les six points proposés : dépendance
de dev `@firebase/rules-unit-testing` ; émulateur fourni par le `firebase-tools` global de Cédric,
pas en dépendance ; commande à part `npm run test:rules` (`firebase emulators:exec --only
database`), hors `npm run check` et hors CI tant que GitHub Actions est bloqué ; config Jest
dédiée `jest.rules.config.js` (environnement Node, sans `jest.setup.js`, `*.rules.test.ts`), que
la suite principale ignore ; tests des règles déjà déployées ; premier lancement par Cédric.
Extension du 2026-12-03 (« on suit tes recos ») : le premier lancement a montré que
`publishLocation` armait `onDisconnect` sur un nœud absent, refusé à chaque envoi (J-072) ;
correctif option a (la position d'abord, puis `onDisconnect` armé), dans ce lot. Seconde
extension (« on suit tes recos », après la 3e revue) : `leaveSession` attend les envois en vol
du même nœud avant d'annuler l'armement (course envoi / départ).

**Branche** : `test/regles-rtdb-emulateur`, issue de `chore/audit-ws-websocket-driver` (78ba29b).

**Hors périmètre explicite** :

- Index `memberUids` (lot suivant, qui ajoutera ses cas à cette suite).
- Branchement de `test:rules` dans `npm run check`, le pre-push ou la CI : décision de Cédric,
  après le retour de GitHub Actions.
- Toute modification de `database.rules.json` : un écart trouvé par les tests est signalé, pas
  corrigé dans ce lot.
- Toute autre modification d'adapter que l'ordre de `publishLocation` et l'attente des envois
  en vol dans `leaveSession` (J-072).

---

## Conditions de fin

| #   | Condition                                                                                                                                                                                                                                                                                                                                                                 | Comment on le vérifie                                                                    |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| 1   | `@firebase/rules-unit-testing` 5.x (pair `firebase` ^12, satisfait par le `firebase` 12.15 hissé) est en dépendance de dev, autorisé dans `scripts/allowed-dependencies.json`.                                                                                                                                                                                            | `npm ls @firebase/rules-unit-testing` ; `npm run check -- --only deps`.                  |
| 2   | Une suite `*.rules.test.ts` couvre les règles déployées : refus hors connexion et hors `sessions` ; `meta` écrit par le créateur seulement, champs figés, `ownerUid` = `auth.uid` ; suppression de la session par le propriétaire seulement ; membre et participant écrits par leur `uid` seulement, retrait par le propriétaire ; formes de `midpoint` et des positions. | Relecture de la suite contre `database.rules.json`.                                      |
| 3   | La suite passe sur l'émulateur.                                                                                                                                                                                                                                                                                                                                           | `npm run test:rules` vert (lancé par Cédric si le sandbox refuse le port).               |
| 4   | La suite principale ne lance pas les tests de règles (seuls ajouts : les cas J-072).                                                                                                                                                                                                                                                                                      | `npm run check` vert, 1917 tests (1913 + 4).                                             |
| 5   | La décision « tests de règles sur l'émulateur, hors `check` » est tracée.                                                                                                                                                                                                                                                                                                 | ADR-018 ; `database.rules.README.md`, `ARCHITECTURE.md`.                                 |
| 6   | `publishLocation` écrit la position avant d'armer `onDisconnect`, et n'arme rien si l'écriture échoue ; la suite émulateur rejoue cet ordre (accepté) et l'ordre inverse (refusé) ; `leaveSession` attend les envois en vol du même nœud ; J-072 consigné.                                                                                                                | Tests de `FirebaseRealtimeService.test.ts` ; `npm run test:rules` ; `JOURNAL-ECHECS.md`. |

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

- [ ] Autoriser la dépendance, l'installer, ajouter le script `test:rules`, créer
      `jest.rules.config.js`, exclure `*.rules.test.ts` de `jest.config.js` et de `test:unit`,
      puis `npm run harness:relock` (fichiers du harness).
- [ ] Premier `npm run test:rules` si le sandbox de l'agent refuse le port local de l'émulateur.
- [ ] Pousser `test/regles-rtdb-emulateur`.
