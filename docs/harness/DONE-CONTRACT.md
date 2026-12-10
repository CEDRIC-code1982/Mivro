# DONE-CONTRACT — condition de « terminé »

> Contrat de la tâche en cours. Une fois la tâche livrée, ce fichier est remis à son modèle vierge
> (le contrat rempli part dans le message de commit).

<!-- Modèle vierge : `docs/harness/DONE-CONTRACT.modele.md`. Remettre le contrat à zéro, c'est
     copier ce fichier sur `DONE-CONTRACT.md` ; le reviewer juge alors le commit sur le contrat
     de HEAD, et `scripts/check-contract.sh` le voit vierge (JOURNAL J-022). -->

---

## Tâche

**Titre** : Robustesse F5 — re-jonction d'un membre non indexé, fin de session sans midpoint

**Demande d'origine** : « on suit tes recos » (lot `fix/robustesse-f5` : items TODO « Re-jonction
d'un membre non indexé » et « Propriétaire d'une session partagée vidée, sans `midpoint`
calculé »).

**Branche** : `fix/robustesse-f5`, issue de `develop` (`feb7302`).

**Hors périmètre explicite** :

- `removeMember` qui retire l'entrée d'index de l'appelant (TODO, P4) : à reprendre avec l'écran
  de retrait d'un membre.
- Purge des sessions expirées (`expiresAt`, RGPD) : décision d'infra à cadrer avec Cédric.
- Le passage de `npm run test:rules` (émulateur Firebase) : Cédric, ou la CI.
- Le test sur appareil : Cédric.

---

## Conditions de fin

| #   | Condition                                                                                                                                                                                        | Comment on le vérifie                                               |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------- |
| 1   | Un membre déjà présent qui rejoint à nouveau réécrit son entrée `memberUids/<uid>` seule (nouvelle méthode du port, best-effort, ne rejette jamais), avant la relecture et le calcul du midpoint | `JoinSessionUseCase.test.ts`, `FirebaseSessionShareService.test.ts` |
| 2   | Un échec de cette écriture ne change pas le déroulé de la jonction ; le rollback ne retire jamais un membre qui existait avant la jonction                                                       | `JoinSessionUseCase.test.ts`                                        |
| 3   | Les règles RTDB acceptent l'entrée seule pour un membre déjà présent, et la refusent sur une session supprimée                                                                                   | `databaseRules.rules.test.ts` (émulateur, `npm run test:rules`)     |
| 4   | Le propriétaire d'une session partagée sans midpoint calculé voit « Terminer la session » (et son message d'échec) sur l'écran « Calcul en attente »                                             | `MapScreen.integration.test.tsx`                                    |
| 5   | Les deux items TODO sont cochés, PROGRESS et ARCHITECTURE à jour                                                                                                                                 | relecture ; `docfacts`                                              |

---

## Socle systématique

- [x] `npm run check` vert.
- [x] Les trois états rendus (loading, error, empty) pour chaque écran touché : `MapScreen`, le
      bouton de fin garde son attente (`busy`) et son message d'échec sous « Calcul en attente ».
- [x] Toute donnée externe validée par un schéma Zod : aucune nouvelle lecture.
- [x] Toute string affichée passe par `useTranslation()` : aucune nouvelle string.
- [x] Docs de contexte mises à jour : `PROGRESS.md`, `TODO.md`, `ARCHITECTURE.md`.
- [x] ADR si décision d'architecture : aucune (application d'ADR-019).
- [ ] Verdict `APPROVED` du subagent `reviewer`.

---

## Ce qui reste à Cédric

- [ ] Lancer `npm run test:rules` (émulateur Firebase) pour la condition 3.
- [ ] Commit, push, PR vers `develop` et fusion.
