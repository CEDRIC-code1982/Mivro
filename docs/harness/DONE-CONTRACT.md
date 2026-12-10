# DONE-CONTRACT — condition de « terminé »

> Contrat de la tâche en cours. Une fois la tâche livrée, ce fichier est remis à son modèle vierge
> (le contrat rempli part dans le message de commit).

<!-- Modèle vierge : `docs/harness/DONE-CONTRACT.modele.md`. Remettre le contrat à zéro, c'est
     copier ce fichier sur `DONE-CONTRACT.md` ; le reviewer juge alors le commit sur le contrat
     de HEAD, et `scripts/check-contract.sh` le voit vierge (JOURNAL J-022). -->

---

## Tâche

**Titre** : intégration de `develop` dans `fix/a11y-003-hints`, hints reportés et complétés

**Demande d'origine** : « on continue l'implémentation » (suite du lot iOS : intégrer A11Y-003),
puis, sur les 3 sites sans hint venus de `develop` : « on suit tes recos ».

**Branche** : `fix/a11y-003-hints` (issue de `develop` le 2026-11-16), avec merge de `develop`
(05b89c9).

**Hors périmètre explicite** :

- Passer `react-native-a11y/has-accessibility-hint` en `error` : config de lint = harness, Cédric.
- Notice GPS de `CreateSessionScreen` non annoncée (P3, au TODO, venue de `develop`).
- Libellés de catégorie au singulier (P3, au TODO).
- Test sur appareil (lecteur d'écran) : Cédric, plus tard.

---

## Conditions de fin

| #   | Condition                                                                                                                                                                                                       | Comment on le vérifie                                                                      |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| 1   | Plus aucun conflit ni marqueur de conflit dans l'arbre.                                                                                                                                                         | `git diff --name-only --diff-filter=U` vide ; tsc sans TS1185.                             |
| 2   | L'ancien `features/Sharing/screens/JoinSessionScreen` est supprimé ; ses hints sont sur `features/Session/screens/JoinSessionScreen` (chargement, « Voir la carte »).                                           | `git status` (D) ; lecture du nouvel écran.                                                |
| 3   | La progressbar de vérification (née sur `develop`) a son hint `join.checkingAccessibilityHint`, en FR et en EN.                                                                                                 | Lecture de l'écran et des deux `share.json`.                                               |
| 4   | Les 3 sites sans hint venus de `develop` sont traités : hint sur le retry de l'abonnement (`share:sync.retryHint`) et le bandeau POI (`poi:mapView.statusHint`), libellé retiré de l'indicateur de fin (J-079). | `npx eslint src --rule 'react-native-a11y/has-accessibility-hint: error'` → 0 signalement. |
| 5   | `SessionMapView` garde la prop `accessibilityHint` de la branche et les commentaires de `develop` (J-067).                                                                                                      | Lecture du fichier.                                                                        |
| 6   | Le test de navigation utilise `createTestQueryClient` et garde les assertions D1 (icônes décoratives).                                                                                                          | `npm run check` (tests verts).                                                             |
| 7   | Docs : PROGRESS (section d'intégration), TODO (report des hints), JOURNAL (index J-013 en PARTIEL, entrée J-079).                                                                                               | Lecture des trois fichiers.                                                                |

---

## Socle systématique

- [x] `npm run check` vert (15 capteurs, 1944 tests).
- [x] Les trois états rendus (loading, error, empty) pour chaque écran touché : inchangés, seuls des hints sont ajoutés.
- [x] Toute donnée externe validée par un schéma Zod : sans objet (aucune donnée externe nouvelle).
- [x] Toute string affichée passe par `useTranslation()` : les hints passent par `t()`.
- [x] Docs de contexte mises à jour : `PROGRESS.md`, `TODO.md` ; `ARCHITECTURE.md` sans objet (aucun changement de structure propre au lot).
- [x] ADR si décision d'architecture : sans objet.
- [ ] Verdict `APPROVED` du subagent `reviewer`.

---

## Ce qui reste à Cédric

- [ ] Commit du merge, push, PR `fix/a11y-003-hints` → `develop`, fusion.
- [ ] Passer `react-native-a11y/has-accessibility-hint` en `error` (session déverrouillée), avec
      la règle proposée en J-079.
- [ ] Test au lecteur d'écran sur appareil (VoiceOver / TalkBack).
