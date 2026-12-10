# ADR-018 : Tests des règles RTDB sur l'émulateur Firebase, hors `npm run check`

Date : 2026-12-03
Statut : Accepté
Auteur : Cédric Pineau

## Contexte

Les règles de la Realtime Database (`database.rules.json`) portent toute la sécurité du partage
(F5) et du suivi temps réel (F4) : identité anonyme (ADR-017), propriétaire de la session, champs
figés de `meta`, forme des positions. Jusqu'au 2026-12-03, seul `databaseRules.test.ts` les
testait, et seulement leur **texte** : il vérifie qu'une clause est présente, pas ce que le
serveur en déduit. Une règle peut donc être bien écrite et mal évaluée : cascade des `.write`
entre parents et enfants, mise à jour multi-chemins évaluée chemin par chemin, `.validate` ignoré
à la suppression, `onDisconnect` validé à l'armement. Plusieurs comportements « acceptés par les
règles, fermés par le client » n'étaient décrits que dans le TODO.

Exécuter les règles demande l'émulateur Firebase : un binaire Java lancé par `firebase-tools`, sur
un port local. Ni la CI GitHub Actions (bloquée par la facturation depuis le 2026-11-12) ni le
sandbox de l'agent (pas d'écriture dans `~/.config`, port local refusé) ne le font tourner
aujourd'hui.

## Décision

1. **Dépendance de dev** `@firebase/rules-unit-testing` 5.x. Sa dépendance pair `firebase` ^12 est
   satisfaite par le SDK JS `firebase` 12 déjà présent (via `@react-native-firebase/app`). La 6.x
   exige `firebase` ^13 : écartée tant que React Native Firebase ne le tire pas.
2. **Émulateur fourni par le `firebase-tools` global** de Cédric, pas en dépendance du projet.
3. **Commande à part** : `npm run test:rules` = `firebase emulators:exec --only database --project
demo-mivro "jest -c jest.rules.config.js --runInBand"`. Projet `demo-` : l'émulateur tourne
   hors ligne, sans projet Firebase réel.
4. **Config Jest dédiée** `jest.rules.config.js` : environnement Node, sans `jest.setup.js`, ne
   prend que `*.rules.test.ts`. La suite principale (`jest.config.js`, `test:unit`) ignore ces
   fichiers.
5. **Hors `npm run check`, du pre-push et de la CI** pour l'instant. Les y brancher sera une
   décision de Cédric, après le retour de GitHub Actions.
6. **Les deux suites cohabitent** : `databaseRules.test.ts` (structure, dans `check`) et
   `databaseRules.rules.test.ts` (évaluation, sur l'émulateur). La seconde reproduit les écritures
   réelles des adapters et fige les comportements connus, y compris les trous documentés (un
   inconnu connecté peut déplacer le midpoint : lot `memberUids`).
   _Mise à jour du 2026-12-04 : le lot `memberUids` a fermé ces trous (ADR-019) ; les tests
   correspondants sont passés en `assertFails`._

## Raisons

- **Seul moyen de vérifier ce que le serveur évalue.** Les écarts qui comptent (cascade,
  multi-chemins, `onDisconnect`) ne se voient pas dans le texte des règles.
- **Hors `check`** : `check` doit rester vert sans Java ni port local, dans le sandbox de l'agent
  comme dans le hook Stop. Une suite qui échoue faute d'environnement bloquerait chaque tour.
- **Config séparée** : le `jest.setup.js` principal simule React Native et Firebase. Les tests de
  règles parlent au vrai SDK JS, en Node.
- **Comportements connus figés** : quand le lot `memberUids` durcira les règles, le test du trou
  passera de `assertSucceeds` à `assertFails`. Le changement de comportement se verra donc dans le
  diff. _Mise à jour du 2026-12-04 : c'est ce qui s'est passé avec ADR-019._

## Compromis

- **Couverture des clauses non mesurée** : un cas peut passer par une autre clause que celle
  qu'il vise (vu en revue, 2026-12-03 : un retrait « par le propriétaire » passait par la clause
  « mon propre nœud »). Piste pour Cédric, quand `test:rules` sera branché : un test de mutation
  qui retire chaque disjonction `||` de `database.rules.json` une à une et exige qu'au moins un
  cas échoue.
- **Une étape manuelle** : rien ne force `npm run test:rules` avant un déploiement des règles. À
  faire par Cédric avant chaque `firebase deploy --only database`, en attendant la CI.
- **Java requis sur le poste** qui lance l'émulateur.
- **Deux suites à tenir** : toute règle modifiée touche les deux fichiers.

## Alternatives écartées

- **`firebase-tools` en dépendance de dev** : plusieurs centaines de paquets transitifs à
  auditer (capteur `audit`), pour un outil déjà installé globalement.
- **Brancher la suite dans `check`** : impossible dans le sandbox, et le hook Stop bloquerait
  chaque fin de tour.
- **Tester les règles contre le projet de production** : écritures réelles, et aucune remise à
  zéro entre les cas.
- **Garder le seul test structurel** : il laisse passer une règle bien écrite mais mal évaluée.
