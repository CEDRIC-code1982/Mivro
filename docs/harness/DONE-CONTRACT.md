# DONE-CONTRACT — condition de « terminé »

> Contrat de la tâche en cours. Une fois la tâche livrée, ce fichier est remis à son modèle vierge
> (le contrat rempli part dans le message de commit).

<!-- Modèle vierge : `docs/harness/DONE-CONTRACT.modele.md`. Remettre le contrat à zéro, c'est
     copier ce fichier sur `DONE-CONTRACT.md` ; le reviewer juge alors le commit sur le contrat
     de HEAD, et `scripts/check-contract.sh` le voit vierge (JOURNAL J-022). -->

---

## Tâche

**Titre** : Finitions Anonymous Auth — abonnements en erreur, codes de fin de session, forme de `meta/midpoint`

**Demande d'origine** : « on suit tes recos ! » puis « on suit tes recos, pas encore déployé »
(2026-12-03), sur l'option 1 (trois items P3 nés de `fix/anonymous-auth`) et les sept choix de
conception : `onError` optionnel sur les deux ports d'abonnement (échec de connexion anonyme et
écoute coupée par le serveur) ; reprise par « Réessayer », sans nouvel essai automatique ; session
partagée gardée affichée avec un message d'erreur ; suivi des positions via `trackingErrorCode` ;
clés `errors.<code>` réutilisées et une seule clé nouvelle FR + EN ; type `EndSessionErrorCode`
avec repli sur `unknown` ; `.validate` de `meta/midpoint` exigeant `latitude` et `longitude`.

**Branche** : `fix/finitions-anonymous-auth`, issue de `fix/anonymous-auth` (c7a29ce).

**Hors périmètre explicite** :

- Nouvel essai automatique de l'abonnement : écarté (choix 2).
- Index `memberUids`, purge des sessions expirées : items distincts du TODO.
- `firebase deploy --only database` (un seul déploiement avec Anonymous Auth), build natif, vérification sur appareil : Cédric.

---

## Conditions de fin

| #   | Condition                                                                                                                                                                                                                           | Comment on le vérifie                                  |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| 1   | `subscribeToSharedSession` et `subscribeToSession` acceptent un `onError` optionnel, appelé une seule fois avec une erreur typée quand la connexion anonyme échoue ou quand le serveur coupe l'écoute ; jamais après `unsubscribe`. | Tests des deux adapters.                               |
| 2   | Session partagée : l'échec d'abonnement est exposé par `useSharedSessionSync` (code d'erreur + `retry()`), la session reste affichée, la Carte montre le message et « Réessayer », qui relance l'abonnement.                        | Tests du hook et de `MapScreen`.                       |
| 3   | Suivi : l'échec d'abonnement passe par `trackingErrorCode`, affiché par la Carte, avec une reprise qui relance l'abonnement.                                                                                                        | Tests de `useRealtimeTracking` et de `MapScreen`.      |
| 4   | Textes : clés `errors.<code>` existantes réutilisées, une seule clé nouvelle, en FR et en EN.                                                                                                                                       | `npm run check` (i18n) ; `locales.errorCodes.test.ts`. |
| 5   | `EndSessionErrorCode` : tout code imprévu de la fin de session est ramené à `unknown` avant le store ; `locales.errorCodes.test.ts` vérifie `share.end.errors` sur `Record<EndSessionErrorCode, true>`.                             | Tests du hook ; `tsc`.                                 |
| 6   | `database.rules.json` : `meta/midpoint` exige `latitude` et `longitude` ; `updateMidpoint` reste accepté.                                                                                                                           | `databaseRules.test.ts` ; README des règles.           |
| 7   | Comportement existant inchangé hors de ces cas.                                                                                                                                                                                     | Suite Jest complète verte.                             |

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

- [ ] Un seul `firebase deploy --only database` après ce lot (règles Anonymous Auth + forme de `midpoint`), dans l'ordre du RUNBOOK : fournisseur Anonyme, build natif, vidage de `sessions`, déploiement.
- [ ] Vérifier sur appareil : créer, partager, rejoindre, suivre, terminer ; en mode avion, aucun message d'abonnement et la session reste affichée, puis tout se remet à jour au retour du réseau (RTDB garde l'écoute en attente hors ligne : le message ne vient que d'un vrai échec, couvert par les tests, cf. RUNBOOK).
