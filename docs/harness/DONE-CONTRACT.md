# DONE-CONTRACT — condition de « terminé »

> Contrat de la tâche en cours. Une fois la tâche livrée, ce fichier est remis à son modèle vierge
> (le contrat rempli part dans le message de commit).

<!-- Modèle vierge : `docs/harness/DONE-CONTRACT.modele.md`. Remettre le contrat à zéro, c'est
     copier ce fichier sur `DONE-CONTRACT.md` ; le reviewer juge alors le commit sur le contrat
     de HEAD, et `scripts/check-contract.sh` le voit vierge (JOURNAL J-022). -->

---

## Tâche

**Titre** : Délai de garde sur toute la jonction (F5, ERR-003)

**Demande d'origine** : « on suit tes recos » (lot `fix/garde-jonction` : item TODO « Délai de
garde sur toute la jonction », correction de l'entrée P2 périmée « `expiresAt` sans purge
automatique », ligne `indexMember` dans `expectNoPortWrite` ; conception validée : A refus immédiat
hors ligne via `ensureConnected()`, B délai global de 15 s dans le use case, C arrêt et
compensation après le délai, D même délai sur `checkEligibility`, pas de délai par appel dans
l'adapter). Revue 1 (CHANGES_REQUESTED), « on suit tes recos » : `ensureConnected` déplacé après
la première lecture (connexion inactive fermée par les SDK natifs), critère 1 reformulé, tests de
reprise tardive de chaque étape, garde après `updateMidpoint`, bruit Sentry reporté au TODO (P4).

**Branche** : `fix/garde-jonction`, issue de `develop` (`962efda`).

**Hors périmètre explicite** :

- Bouton « Réessayer » sur l'erreur POI (TODO, P3) : lot suivant.
- Déploiement de `purgeExpiredSessions` (plan Blaze) : Cédric.
- Le test sur appareil (jonction hors ligne, coupure en cours de jonction, inactivité) : Cédric.

---

## Conditions de fin

| #   | Condition                                                                                                                                                                                                    | Comment on le vérifie                                               |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------- |
| 1   | Hors ligne, la jonction échoue en `network` au plus tard au délai, sans aucune écriture (`ensureConnected()` après la première lecture, avant toute écriture) ; `deleteSharedSession` utilise le même helper | `JoinSessionUseCase.test.ts`, `FirebaseSessionShareService.test.ts` |
| 2   | Une jonction sans réponse échoue en `network` après `JOIN_TIMEOUT_MS` (15 s)                                                                                                                                 | `JoinSessionUseCase.test.ts` (fake timers)                          |
| 3   | Après le délai, aucune étape suivante n'écrit ; un nouveau membre dont l'écriture est partie est retiré (`removeMember`), jamais un membre déjà présent                                                      | `JoinSessionUseCase.test.ts`                                        |
| 4   | `checkEligibility` échoue en `network` après le même délai ; l'écran de jonction propose alors le choix du point de départ                                                                                   | `JoinSessionUseCase.test.ts`, tests de `useJoinEligibility`         |
| 5   | `expectNoPortWrite` vérifie aussi `indexMember`                                                                                                                                                              | `JoinSessionScreen.test.tsx`                                        |
| 6   | Item TODO coché, entrée P2 « purge » corrigée, PROGRESS et ARCHITECTURE à jour                                                                                                                               | relecture ; `docfacts`                                              |

---

## Socle systématique

- [x] `npm run check` vert.
- [x] Les trois états rendus (loading, error, empty) pour chaque écran touché. Aucun écran
      modifié : `JoinSessionScreen` reçoit `network` par ses chemins d'erreur existants.
- [x] Toute donnée externe validée par un schéma Zod. `.info/connected` est comparé à `true`
      strict ; aucune autre donnée externe nouvelle.
- [x] Toute string affichée passe par `useTranslation()`. Aucune nouvelle string affichée.
- [x] Docs de contexte mises à jour : `PROGRESS.md`, `TODO.md`, `ARCHITECTURE.md`.
- [x] ADR si décision d'architecture. Sans objet : méthode de port et délai dans le use case, sur
      le modèle de `deleteSharedSession`, sans nouvelle dépendance ni nouveau principe.
- [ ] Verdict `APPROVED` du subagent `reviewer`.

---

## Ce qui reste à Cédric

- [ ] Test sur appareil : jonction en mode avion, puis coupure du réseau pendant la jonction, puis
      70 s d'attente sur l'écran de choix avant « Rejoindre » (la jonction doit passer).
- [ ] Commit, push, PR vers `develop` et fusion.
