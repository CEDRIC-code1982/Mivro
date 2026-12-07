# DONE-CONTRACT — condition de « terminé »

> Contrat de la tâche en cours. Une fois la tâche livrée, ce fichier est remis à son modèle vierge
> (le contrat rempli part dans le message de commit).

<!-- Modèle vierge : `docs/harness/DONE-CONTRACT.modele.md`. Remettre le contrat à zéro, c'est
     copier ce fichier sur `DONE-CONTRACT.md` ; le reviewer juge alors le commit sur le contrat
     de HEAD, et `scripts/check-contract.sh` le voit vierge (JOURNAL J-022). -->

---

## Tâche

**Titre** : Finitions de docs obsolètes après le lot `memberUids`

**Demande d'origine** : « le 1 est fait le reste » (2026-12-04), sur les quatre points proposés :
(1) `CLAUDE.md` « ADR-001→016 » → « ADR-001→019 », fait par Cédric avec `harness:relock` ;
(2) piège « `onDisconnect` AVANT l'écriture » de PROGRESS, contredit par J-072 ; (3) ADR-018 qui
parle du lot `memberUids` au futur : note datée, sans réécrire la décision ; (4) sections ⏳ du
RUNBOOK : passer en ✅ ce qui est fait, garder ⏳ ce qui attend une confirmation de Cédric.
Ajout du 2026-12-07 (« C'est fusionné, on continue ») : consigner la politique Actions
`allow-harness-guard` créée par Cédric pour débloquer `harness-guard` sur la PR #11.

**Branche** : `docs/finitions-docs-obsoletes`, issue de `fix/index-member-uids` (8c463d2), pour
éviter les conflits sur PROGRESS et RUNBOOK tant que la PR n'est pas fusionnée ; avancée en
fast-forward sur `develop` (912b69a, fusion de la PR #11) le 2026-12-07, sans changement de contenu.

**Hors périmètre explicite** :

- Tout changement de code ou de règles.
- Marquer faites la vérification sur deux appareils, l'activation du fournisseur Anonyme et le
  vidage de `sessions` : non confirmés par Cédric, ils restent ⏳.

---

## Conditions de fin

| #   | Condition                                                                                                                                                                                                                                    | Comment on le vérifie          |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| 1   | `CLAUDE.md` cite ADR-001→019 ; `scripts/harness.lock` rescellé par Cédric.                                                                                                                                                                   | diff ; capteur `lock` vert.    |
| 2   | Le piège `onDisconnect` de PROGRESS décrit l'ordre actuel (position d'abord, puis armement avec `{ isOnline: false, uid }`) et renvoie à J-072.                                                                                              | relecture contre le code.      |
| 3   | ADR-018 porte une note datée qui renvoie à ADR-019 pour le trou du midpoint, décision inchangée.                                                                                                                                             | diff.                          |
| 4   | RUNBOOK : les deux redéploiements remplacés passent en ✅ ; Anonymous Auth et `memberUids` restent ⏳ avec l'état réel des étapes ; aucune étape non confirmée n'est déclarée faite.                                                         | relecture.                     |
| 5   | Entrée JOURNAL-ECHECS J-073 (plage d'ADR périmée dans `CLAUDE.md`, règle `docclaims` proposée), référencée dans l'index.                                                                                                                     | diff ; capteur `docrefs`.      |
| 6   | Politique Actions `allow-harness-guard` consignée : RUNBOOK « Mise en service » étape 6 (vérification, corps pour la recréer, piège de la liste d'autorisation) et JOURNAL J-074 ; encart `memberUids` du RUNBOOK à jour (PR #11 fusionnée). | relecture ; capteur `docrefs`. |
| 7   | `npm run check` vert.                                                                                                                                                                                                                        | `npm run check`.               |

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

- [x] `CLAUDE.md` et `npm run harness:relock` (fait le 2026-12-04).
- [ ] Pousser `docs/finitions-docs-obsoletes`.
