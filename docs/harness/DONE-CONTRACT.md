# DONE-CONTRACT — condition de « terminé »

> Contrat de la tâche en cours. Une fois la tâche livrée, ce fichier est remis à son modèle vierge
> (le contrat rempli part dans le message de commit).

<!-- Modèle vierge : `docs/harness/DONE-CONTRACT.modele.md`. Remettre le contrat à zéro, c'est
     copier ce fichier sur `DONE-CONTRACT.md` ; le reviewer juge alors le commit sur le contrat
     de HEAD, et `scripts/check-contract.sh` le voit vierge (JOURNAL J-022). -->

---

## Tâche

**Titre** : test instable de `useBiometricLock`

**Demande d'origine** : « Ok commence par le test instable », puis « PR fusionnée, on passe au test
instable »

**Branche** : `test/stabiliser-usebiometriclock`, issue de `develop`.

**Hors périmètre explicite** :

- Le hook `useBiometricLock.ts` : son comportement est correct, seul le test lisait trop tôt.
- Les deux attentes faibles du même fichier (« falls back to null when detection rejects » et
  « does NOT auto-disable when the lock is not enabled ») : `null` est aussi la valeur initiale.
  Elles ne sont pas instables ; signalées à Cédric, qui décide.
- La règle de lint proposée dans J-080 : le harness est à Cédric.

---

## Conditions de fin

| #   | Condition                                                                                                    | Comment on le vérifie                                              |
| --- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------ |
| 1   | Les deux tests d'auto-désactivation attendent `result.current.isLocked`, puis vérifient les appels des mocks | relecture du diff                                                  |
| 2   | Aucune assertion retirée                                                                                     | relecture du diff                                                  |
| 3   | Les deux tests échouent si le hook ne déverrouille plus                                                      | mutation : `setIsLocked(false)` retiré de `detect`, 2 tests rouges |
| 4   | Le fichier reste vert sous charge                                                                            | 40 passages, 14 en parallèle, tous verts                           |
| 5   | Tous les commentaires du fichier sont en anglais, sans perte de contenu                                      | relecture du diff                                                  |
| 6   | J-080 consigne l'échec, sa cause, sa preuve et la règle proposée                                             | `docs/harness/JOURNAL-ECHECS.md`, table et entrée                  |
| 7   | Aucun code de production modifié                                                                             | `git diff --stat`                                                  |

---

## Socle systématique

- [ ] `npm run check` vert.
- [x] Les trois états rendus (loading, error, empty) pour chaque écran touché : aucun écran touché.
- [x] Toute donnée externe validée par un schéma Zod : sans objet, seul un test change.
- [x] Toute string affichée passe par `useTranslation()` : sans objet, seul un test change.
- [x] Docs de contexte mises à jour : sans objet, même nombre de tests et aucun comportement
      modifié ; la trace est dans J-080.
- [x] ADR si décision d'architecture : pas de décision d'architecture.
- [ ] Verdict `APPROVED` du subagent `reviewer`.

---

## Ce qui reste à Cédric

- [ ] Arbitrer la règle proposée dans J-080 et les deux attentes faibles.
- [ ] Commit, push, PR et fusion.
