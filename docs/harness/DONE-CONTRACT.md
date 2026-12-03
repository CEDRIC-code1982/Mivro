# DONE-CONTRACT — condition de « terminé »

> Contrat de la tâche en cours. Une fois la tâche livrée, ce fichier est remis à son modèle vierge
> (le contrat rempli part dans le message de commit).

<!-- Modèle vierge : `docs/harness/DONE-CONTRACT.modele.md`. Remettre le contrat à zéro, c'est
     copier ce fichier sur `DONE-CONTRACT.md` ; le reviewer juge alors le commit sur le contrat
     de HEAD, et `scripts/check-contract.sh` le voit vierge (JOURNAL J-022). -->

---

## Tâche

**Titre** : Audit npm — `ws`, `websocket-driver`, `cross-spawn` mis à jour dans leurs plages

**Demande d'origine** : « on suit tes recos » (2026-12-03), après le pre-push de
`fix/finitions-anonymous-auth` bloqué par le capteur `audit` (GHSA-37g9-w4hg-h9qr,
GHSA-7487-9gcw-9w8w, GHSA-9g4r-f5gq-qjrr, GHSA-c4gv-fww2-jp3r, GHSA-ghv9-86vm-4v8m,
GHSA-j7r2-xppq-m353, GHSA-v36f-rjg3-3v46, GHSA-v674-7268-hvqh) : mise à jour ciblée
`npm update ws websocket-driver cross-spawn` (lockfile seul), pas de `npm audit fix` complet, pas
d'acceptation dans `audit-accepted.json`, pas de build natif dédié.

**Branche** : `chore/audit-ws-websocket-driver`, issue de `fix/finitions-anonymous-auth` (7bb9193).

**Hors périmètre explicite** :

- `npm audit fix` complet (58 changements, dont `i18next` dans l'app) : écarté.
- Autres mises à jour de dépendances.
- Build natif : aucun paquet natif touché ; celui d'Anonymous Auth suffit (Cédric).

---

## Conditions de fin

| #   | Condition                                                                                                      | Comment on le vérifie                             |
| --- | -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| 1   | `ws` ≥ 7.5.14 / 6.2.7, `websocket-driver` ≥ 0.8.3, `cross-spawn` ≥ 7.1.2 dans le lockfile.                     | `npm ls ws websocket-driver cross-spawn --all`.   |
| 2   | Seul `package-lock.json` change, sur ces paquets (et `websocket-extensions`, tiré par `websocket-driver` 0.8). | `git diff --stat` ; `git diff package-lock.json`. |
| 3   | Le capteur `audit` est vert.                                                                                   | `npm run check -- --only audit`.                  |
| 4   | Comportement inchangé.                                                                                         | `npm run check` vert (suite Jest complète).       |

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

- [ ] Lancer `npm update ws websocket-driver cross-spawn` (lockfile protégé).
- [ ] Pousser `chore/audit-ws-websocket-driver` (contient aussi les commits du lot Finitions Anonymous Auth).
