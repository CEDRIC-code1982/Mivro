# DONE-CONTRACT — condition de « terminé »

> Contrat de la tâche en cours. Une fois la tâche livrée, ce fichier est remis à son modèle vierge
> (le contrat rempli part dans le message de commit).

<!-- Modèle vierge : `docs/harness/DONE-CONTRACT.modele.md`. Remettre le contrat à zéro, c'est
     copier ce fichier sur `DONE-CONTRACT.md` ; le reviewer juge alors le commit sur le contrat
     de HEAD, et `scripts/check-contract.sh` le voit vierge (JOURNAL J-022). -->

---

## Tâche

**Titre** : deux avis `domutils` (high) acceptés par leur identifiant, push de nouveau possible

**Demande d'origine** : push de `fix/sentry-bruit-hors-ligne` bloqué par le capteur `audit`
(GHSA-42h4-gpjh-8xhf, GHSA-67qx-9g9r-35qr) ; reco validée par Cédric : « oui, on suit ta reco,
j'édite le fichier moi-même ».

**Branche** : `fix/sentry-bruit-hors-ligne`, issue de `develop` (8455c89).

**Hors périmètre explicite** :

- Pas d'`overrides` vers `domutils` 4 : `css-select` 5 attend l'API de la version 3.
- Les avis `moderate` (`css-what`, quatre autres sur `domutils`) : le capteur ne retient que
  high et au-delà.
- La revue des quatre avis acceptés à leur échéance du 2027-01-05 : Cédric.

---

## Conditions de fin

| #   | Condition                                                                                                     | Comment on le vérifie                                   |
| --- | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| 1   | Les deux avis figurent dans `scripts/audit-accepted.json`, avec paquet, raison et échéance 2027-01-05         | relecture du diff                                       |
| 2   | Le capteur `audit` est vert                                                                                   | `npm run check -- --only audit`                         |
| 3   | Le verrou du harness est à jour                                                                               | capteur `lock` vert                                     |
| 4   | La raison tient : `css-select` n'est chargé que par `react-native-svg/css`, que ni `src/` ni lucide n'importe | `grep` sur `src/` et `node_modules/lucide-react-native` |
| 5   | Aucun fichier hors `scripts/audit-accepted.json`, `scripts/harness.lock` et ce contrat                        | `git diff --stat`                                       |

---

## Socle systématique

- [ ] `npm run check` vert.
- [x] Les trois états rendus (loading, error, empty) pour chaque écran touché : aucun écran touché.
- [x] Toute donnée externe validée par un schéma Zod : sans objet, aucun code touché.
- [x] Toute string affichée passe par `useTranslation()` : sans objet, aucun code touché.
- [x] Docs de contexte mises à jour : sans objet, l'état du projet ne change pas (la décision est
      tracée dans `scripts/audit-accepted.json`, comme les trois avis précédents).
- [x] ADR si décision d'architecture : pas de décision d'architecture.
- [ ] Verdict `APPROVED` du subagent `reviewer`.

---

## Ce qui reste à Cédric

- [ ] Éditer `scripts/audit-accepted.json` et lancer `npm run harness:relock`.
- [ ] Commit, push, PR et fusion.
