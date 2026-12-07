# DONE-CONTRACT — condition de « terminé »

> Contrat de la tâche en cours. Une fois la tâche livrée, ce fichier est remis à son modèle vierge
> (le contrat rempli part dans le message de commit).

<!-- Modèle vierge : `docs/harness/DONE-CONTRACT.modele.md`. Remettre le contrat à zéro, c'est
     copier ce fichier sur `DONE-CONTRACT.md` ; le reviewer juge alors le commit sur le contrat
     de HEAD, et `scripts/check-contract.sh` le voit vierge (JOURNAL J-022). -->

---

## Tâche

**Titre** : Déclencheurs de `check.yml` : plus de `battery` relancé par un label ni en double

**Demande d'origine** : « oui fais les deux » (2026-12-07), sur les deux corrections proposées :
(1) retirer `labeled` et `unlabeled` des types `pull_request` de `check.yml` ; (2) limiter son
déclencheur `push` à `develop` et `main`.

**Branche** : `harness/check-triggers`, issue de `docs/finitions-docs-obsoletes` (134c6b7) pour
éviter un conflit sur l'index de JOURNAL-ECHECS ; avancée en fast-forward sur `develop` (0e37ab2,
fusion de la PR #12) le 2026-12-07, sans changement de contenu.

**Hors périmètre explicite** :

- Le relock : fait par Cédric (`npm run harness:relock`), hors session. L'édition de
  `check.yml` est appliquée par l'agent en session `MIVRO_HARNESS_UNLOCK=1` (EN-ATTENTE §9,
  retiré dans le même lot).
- `harness-guard.yml` : ses déclencheurs (`labeled`, `unlabeled`, `edited`) restent nécessaires
  (J-042).
- La règle du self-test proposée dans J-075 : à appliquer par Cédric.

---

## Conditions de fin

| #   | Condition                                                                                                                                              | Comment on le vérifie                                    |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------- |
| 1   | `check.yml` : `push` limité à `[develop, main]`, `pull_request` limité à `[opened, synchronize, reopened]`, commentaires en anglais renvoyant à J-075. | diff ; capteur `lock` vert après relock.                 |
| 2   | Entrée JOURNAL-ECHECS J-075 (observé, cause, correctif, règle du self-test proposée), référencée dans l'index.                                         | diff ; capteur `docrefs`.                                |
| 3   | Aucune doc ne décrit encore l'ancien comportement (`push` sur toutes les branches, relance sur label).                                                 | `grep` sur `docs/`, `docs-site/docs/`, `CLAUDE.md`.      |
| 4   | Rien dans les scripts ni le self-test ne dépend des déclencheurs retirés.                                                                              | `grep -n "check.yml"` dans `scripts/` ; `check:harness`. |
| 5   | `npm run check` vert.                                                                                                                                  | `npm run check`.                                         |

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

- [x] Appliquer le changement de `check.yml` (session `MIVRO_HARNESS_UNLOCK=1`) : fait le
      2026-12-07 par l'agent, EN-ATTENTE §9 retiré.
- [x] `npm run harness:relock`, hors session (fait le 2026-12-07).
- [ ] Pousser `harness/check-triggers`, ouvrir la PR vers `develop`, poser le label
      `harness-change`.
