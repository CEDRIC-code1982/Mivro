# DONE-CONTRACT — condition de « terminé »

> Contrat de la tâche en cours. Une fois la tâche livrée, ce fichier est remis à son modèle vierge
> (le contrat rempli part dans le message de commit).

<!-- Modèle vierge : `docs/harness/DONE-CONTRACT.modele.md`. Remettre le contrat à zéro, c'est
     copier ce fichier sur `DONE-CONTRACT.md` ; le reviewer juge alors le commit sur le contrat
     de HEAD, et `scripts/check-contract.sh` le voit vierge (JOURNAL J-022). -->

---

## Tâche

**Titre** : deux tests trop faibles de `useBiometricLock`

**Demande d'origine** : « PR fusionnée, on enchaîne sur les deux tests faibles »

**Branche** : `test/renforcer-usebiometriclock`, issue de `develop`.

**Hors périmètre explicite** :

- Le hook `useBiometricLock.ts` : son comportement est correct.
- La règle de lint proposée dans J-080 : le harness est à Cédric.

---

## Conditions de fin

| #   | Condition                                                                                                                  | Comment on le vérifie                                                                |
| --- | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| 1   | « falls back to null when detection rejects » échoue si le hook ne traite plus un rejet de `getSupportedType` comme `null` | mutation : le `catch` de `detect` relance l'erreur ; ancien test vert, nouveau rouge |
| 2   | « does NOT auto-disable when the lock is not enabled » attend la fin de la détection de façon explicite                    | relecture du diff                                                                    |
| 3   | Ce second test échoue si le hook désactive le verrou sans vérifier qu'il est actif                                         | mutation : `biometricEnabled &&` retiré de `detect`, test rouge                      |
| 4   | Aucune vérification perdue                                                                                                 | relecture du diff                                                                    |
| 5   | Le fichier reste vert sous charge                                                                                          | 40 passages, 14 en parallèle, tous verts                                             |
| 6   | J-081 consigne le défaut, sa cause et la réponse                                                                           | `docs/harness/JOURNAL-ECHECS.md`, table et entrée                                    |
| 7   | Aucun code de production modifié                                                                                           | `git diff --stat`                                                                    |

---

## Socle systématique

- [x] `npm run check` vert.
- [x] Les trois états rendus (loading, error, empty) pour chaque écran touché : aucun écran touché.
- [x] Toute donnée externe validée par un schéma Zod : sans objet, seul un test change.
- [x] Toute string affichée passe par `useTranslation()` : sans objet, seul un test change.
- [x] Docs de contexte mises à jour : sans objet, même nombre de tests et aucun comportement
      modifié ; la trace est dans J-081.
- [x] ADR si décision d'architecture : pas de décision d'architecture.
- [ ] Verdict `APPROVED` du subagent `reviewer`.

---

## Ce qui reste à Cédric

- [ ] Arbitrer la règle proposée dans J-080.
- [ ] Commit, push, PR et fusion.
