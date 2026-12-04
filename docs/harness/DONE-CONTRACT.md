# DONE-CONTRACT — condition de « terminé »

> Contrat de la tâche en cours. Une fois la tâche livrée, ce fichier est remis à son modèle vierge
> (le contrat rempli part dans le message de commit).

<!-- Modèle vierge : `docs/harness/DONE-CONTRACT.modele.md`. Remettre le contrat à zéro, c'est
     copier ce fichier sur `DONE-CONTRACT.md` ; le reviewer juge alors le commit sur le contrat
     de HEAD, et `scripts/check-contract.sh` le voit vierge (JOURNAL J-022). -->

---

## Tâche

**Titre** : Index `memberUids` : midpoint réservé aux membres, `meta` au propriétaire

**Demande d'origine** : « on attaque memberUids » puis « on suit tes recos » (2026-12-03), sur les
huit points proposés : index `memberUids` (pas « midpoint écrit par le propriétaire seul ») ;
placé en `sessions/<id>/memberUids/<uid>`, à côté de `meta` (écart au TODO et à ADR-017, qui le
plaçaient dans `meta`) ; valeur = `memberId`, la règle du midpoint vérifie l'index ET
`members/<memberId>/uid` ; `meta` écrivable par son seul propriétaire une fois créée, `midpoint` et
`midpointRadius` ouverts au propriétaire ou à un membre indexé, `meta` existante ; jonction et
`removeMember` écrivent membre et index ensemble, le propriétaire n'a pas d'entrée ; rupture des
anciens builds acceptée sans migration (règles déployées après le nouveau build, RUNBOOK) ;
ADR-019 ; les deux mineurs repris du lot précédent (test « deux envois en vol », ligne
`leaveSession` d'ARCHITECTURE).

**Branche** : `fix/index-member-uids`, issue de `test/regles-rtdb-emulateur` (6167650).

**Hors périmètre explicite** :

- Lecture réservée aux membres, et jonction ouverte à quiconque a le lien (ADR-017) : un inconnu
  peut toujours rejoindre puis déplacer le midpoint, mais il apparaît alors dans les membres.
- Re-création d'une session sous un id supprimé, nœuds fantômes et écritures orphelines (risques
  ADR-017 inchangés).
- Écran de retrait d'un membre par le propriétaire.
- Migration des sessions existantes.
- Branchement de `test:rules` dans `npm run check` ou la CI.

---

## Conditions de fin

| #   | Condition                                                                                                                                                                                                                                                                                                                         | Comment on le vérifie                                  |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| 1   | `database.rules.json` : `memberUids/$uid` écrit par son seul titulaire (retrait aussi par le propriétaire), valeur = un `memberId` dont le nœud porte ce `uid` ; `meta` écrivable par son propriétaire une fois créée ; `midpoint` et `midpointRadius` écrivables par le propriétaire ou un membre indexé, `meta` existante.      | `databaseRules.test.ts` (structure) ; relecture.       |
| 2   | La suite émulateur prouve les règles : jonction avec index acceptée, index sans membre ou d'un autre `uid` refusé, midpoint refusé à l'inconnu et au membre non indexé ou retiré, accepté au membre indexé et au propriétaire ; réécriture de `meta` par un inconnu refusée ; les deux « trous connus » passent en `assertFails`. | `npm run test:rules` vert (lancé par Cédric).          |
| 3   | `joinSharedSession` écrit le membre et son entrée d'index en une écriture ; `removeMember` retire les deux.                                                                                                                                                                                                                       | `FirebaseSessionShareService.test.ts`.                 |
| 4   | Test « deux envois en vol, le départ attend les deux » ; ligne `leaveSession` d'ARCHITECTURE complétée.                                                                                                                                                                                                                           | `FirebaseRealtimeService.test.ts` ; `ARCHITECTURE.md`. |
| 5   | Décision tracée : ADR-019, renvoi depuis ADR-017, `database.rules.README.md`, RUNBOOK (ordre build puis déploiement), TODO et PROGRESS.                                                                                                                                                                                           | Relecture ; `npm run check` (docrefs, docclaims).      |
| 6   | `npm run check` vert.                                                                                                                                                                                                                                                                                                             | `npm run check`.                                       |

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

- [x] `npm run test:rules` (le sandbox de l'agent ne lance pas `firebase-tools`) : vert le 2026-12-04, code de sortie 0.
- [ ] Installer un build qui porte ce lot, PUIS `firebase deploy --only database`.
- [ ] Pousser `fix/index-member-uids`.
