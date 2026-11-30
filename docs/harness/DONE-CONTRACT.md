# DONE-CONTRACT — condition de « terminé »

> Contrat de la tâche en cours. Une fois la tâche livrée, ce fichier est remis à son modèle vierge
> (le contrat rempli part dans le message de commit).

<!-- Modèle vierge : `docs/harness/DONE-CONTRACT.modele.md`. Remettre le contrat à zéro, c'est
     copier ce fichier sur `DONE-CONTRACT.md` ; le reviewer juge alors le commit sur le contrat
     de HEAD, et `scripts/check-contract.sh` le voit vierge (JOURNAL J-022). -->

---

## Tâche

**Titre** : Firebase Anonymous Auth — identité anonyme et règles RTDB durcies

**Demande d'origine** : « on part sur le 1, Anonymous Auth » puis « on suit tes recos » (2026-11-30),
sur les dix décisions proposées : champ `uid` immuable dans chaque nœud membre et participant (clés
inchangées), membres ajoutés par le propriétaire portant son `uid`, `meta.ownerUid` fixé à la
création, suppression de session réservée au propriétaire, `meta.midpoint` écrivable par tout
utilisateur connecté, lecture réservée aux utilisateurs connectés, connexion anonyme paresseuse à la
première action de partage ou de suivi, sessions existantes vidées au déploiement, build natif avant
les règles, ADR-017.

**Branche** : `fix/anonymous-auth`, issue de `fix/finitions-f5` (d8deea9).

**Hors périmètre explicite** :

- Index `memberUids` pour réserver `meta.midpoint` aux membres : risque restant documenté (ADR-017, README des règles).
- Lecture réservée aux membres : impossible sans restructurer la jonction, risque restant documenté.
- Liaison du compte anonyme à Google ou Apple : F6.
- Purge des sessions expirées : item P2 distinct (Cloud Function).
- `firebase deploy --only database`, activation du fournisseur Anonyme, vidage de `sessions`, build natif : Cédric.

---

## Conditions de fin

| #   | Condition                                                                                                                                                                                                                                           | Comment on le vérifie                                                     |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| 1   | Port `IAnonymousAuthService` (domaine) + adapter Firebase (infra) : `ensureSignedIn()` renvoie l'`uid`, réutilise l'utilisateur courant, une seule connexion en vol, erreur typée si échec.                                                         | Tests unitaires de l'adapter (succès, réutilisation, concurrence, échec). |
| 2   | Connexion paresseuse : aucun appel d'authentification au démarrage ; appelée avant toute lecture ou écriture RTDB du partage et du suivi.                                                                                                           | Tests des adapters temps réel et partage ; grep des appels au démarrage.  |
| 3   | Chaque nœud membre et participant écrit porte `uid` = l'`uid` courant ; `meta` porte `ownerUid` à la création ; les schémas Zod de lecture acceptent ces champs.                                                                                    | Tests des adapters (payload écrit) et des schémas.                        |
| 4   | Échec de connexion : erreur `auth_unavailable` mappée dans le partage et le suivi, message FR + EN, écrans d'erreur existants avec « Réessayer ».                                                                                                   | Tests des hooks et des écrans touchés ; `npm run check` (i18n).           |
| 5   | `database.rules.json` : lecture `auth != null`, suppression de session par le seul `ownerUid`, nœuds membre/participant modifiables par leur `uid` ou le propriétaire, `uid`/`ownerUid` immuables, `meta.midpoint` seul champ modifiable de `meta`. | Relecture des règles contre la table du README ; JSON valide.             |
| 6   | `database.rules.README.md` à jour : table appel client → règle, risques restants (midpoint, lecture, nœuds orphelins).                                                                                                                              | Relecture.                                                                |
| 7   | ADR-017 rédigé (identité anonyme, champ `uid`, risques restants, ouverture vers F6).                                                                                                                                                                | Fichier `docs-site/docs/adr/ADR-017-*.md`.                                |
| 8   | RUNBOOK : activer le fournisseur Anonyme, ordre build natif puis règles, vidage de `sessions` au déploiement.                                                                                                                                       | Relecture.                                                                |
| 9   | Comportement existant inchangé hors identité : création, jonction, suivi, fin de session.                                                                                                                                                           | Suite Jest complète verte.                                                |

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

- [x] Ajouter `@react-native-firebase/auth` à la liste autorisée, `npm install`, `pod install`, relock (fait le 2026-11-30).
- [ ] Activer le fournisseur « Anonyme » dans la console Firebase (`mivro-40125`).
- [ ] Build natif iOS avec l'authentification, puis vider `sessions` dans la console et `firebase deploy --only database`.
- [ ] Vérifier sur appareil : créer, partager, rejoindre, suivre, terminer.
