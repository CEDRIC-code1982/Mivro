# DONE-CONTRACT — condition de « terminé »

> Contrat de la tâche en cours. Une fois la tâche livrée, ce fichier est remis à son modèle vierge
> (le contrat rempli part dans le message de commit).

<!-- Modèle vierge : `docs/harness/DONE-CONTRACT.modele.md`. Remettre le contrat à zéro, c'est
     copier ce fichier sur `DONE-CONTRACT.md` ; le reviewer juge alors le commit sur le contrat
     de HEAD, et `scripts/check-contract.sh` le voit vierge (JOURNAL J-022). -->

---

## Tâche

**Titre** : avis d'audit acceptés, corriger `image-size` et renouveler les trois autres

**Demande d'origine** : « oui, crée la branche et renouvelle jusqu'au 2027-04-05 »

**Branche** : `fix/audit-metro-image-size`, issue de `develop`.

**Hors périmètre explicite** :

- Montée de React Native 0.86+ : item du TODO, à spécifier avec Cédric.
- Choix d'un fournisseur d'adresses et de lieux : étude séparée, aucun code dans ce lot.

---

## Conditions de fin

| #   | Condition                                                                                                                                 | Comment on le vérifie                                                                                     |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| 1   | `image-size` a disparu de l'arbre ; metro et ses paquets sont en 0.84.6 ; `package.json` ne change pas                                    | `npm ls image-size metro` ; `git diff --stat` sans `package.json`                                         |
| 2   | `scripts/audit-accepted.json` ne garde que GHSA-m9gg-hp2v-232j, GHSA-42h4-gpjh-8xhf et GHSA-67qx-9g9r-35qr, avec expiration au 2027-04-05 | lecture du fichier ; `npm run check -- --only audit` vert, sans entrée signalée inutile                   |
| 3   | Les raisons des trois avis renouvelés sont vraies : code jamais importé par `src/`, pas de version corrigée atteignable                   | `grep -rnE "firestore\|react-native-svg/css" src` vide ; `npm ls @firebase/firestore css-select domutils` |
| 4   | Le lockfile et la liste ont été posés par Cédric, puis le verrou refait                                                                   | `npm run check -- --only lock` vert                                                                       |
| 5   | Les docs ne donnent plus l'ancienne échéance comme valable, ni la montée de React Native comme moyen de fermer ces avis                   | J-040 (statut et entrée du lot 7), `INVENTAIRE.md`, `PROGRESS.md`, `TODO.md`                              |

---

## Socle systématique

- [x] `npm run check` vert.
- [x] Docs de contexte mises à jour : `PROGRESS.md`, `TODO.md` (`ARCHITECTURE.md` : sans objet, aucun code applicatif touché).
- [ ] Verdict `APPROVED` du subagent `reviewer`.

Sans objet : états d'écran, Zod, `useTranslation()` et ADR (ni écran, ni donnée, ni texte, ni
décision d'architecture).

---

## Ce qui reste à Cédric

- [ ] Démarrer Metro (`npm start`) et lancer l'app une fois avec metro 0.84.6.
- [ ] Commit, push, PR avec le label `harness-change`, fusion.
