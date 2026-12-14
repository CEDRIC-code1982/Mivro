# DONE-CONTRACT — condition de « terminé »

> Contrat de la tâche en cours. Une fois la tâche livrée, ce fichier est remis à son modèle vierge
> (le contrat rempli part dans le message de commit).

<!-- Modèle vierge : `docs/harness/DONE-CONTRACT.modele.md`. Remettre le contrat à zéro, c'est
     copier ce fichier sur `DONE-CONTRACT.md` ; le reviewer juge alors le commit sur le contrat
     de HEAD, et `scripts/check-contract.sh` le voit vierge (JOURNAL J-022). -->

---

## Tâche

**Titre** : échecs `network` attendus du partage de session : moins de bruit dans Sentry

**Demande d'origine** : item TODO P4 « Échecs `network` attendus envoyés à Sentry (F5, bruit) »,
recos validées par Cédric : « on suit tes recos, warning pour le point 3 ».

**Branche** : `fix/sentry-bruit-hors-ligne`, issue de `develop` (8455c89).

**Hors périmètre explicite** :

- `FirebaseRealtimeService` : il ne fabrique aucune erreur `network` lui-même, ses `network`
  viennent toutes de Firebase (anormales), donc rien à baisser.
- Overpass et Nominatim, qui envoient aussi le hors ligne en `error` : nouvel item TODO P4.
- Les erreurs Firebase brutes classées `network` par `mapError` restent reportées en `error`
  (hors ligne, RTDB ne rejette pas : une telle erreur est anormale).
- Le port `ISessionShareService` et le domaine ne changent pas.

---

## Conditions de fin

| #   | Condition                                                                                                      | Comment on le vérifie                                       |
| --- | -------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| 1   | `deleteSharedSession` hors ligne : un breadcrumb `share`, plus aucun `captureException`                        | test Jest de l'adaptateur                                   |
| 2   | `deleteSharedSession` après le délai de 15 s : `captureException` de niveau `warning`                          | test Jest (bloc `deadline`)                                 |
| 3   | `ensureConnected` hors ligne : `captureException` de niveau `warning`, une seule fois                          | test Jest                                                   |
| 4   | Erreur Firebase brute classée `network` (ex. « Client is offline ») : toujours reportée, sans niveau `warning` | test Jest                                                   |
| 5   | `invalid_data` lu par `fetchSharedSession` : reporté une seule fois (plus de double report)                    | test Jest                                                   |
| 6   | Le chemin `subscribeToSharedSession` garde le report de `invalid_data`                                         | test Jest                                                   |
| 7   | Le mécanisme reste privé à l'adaptateur (sous-classe non exportée), port et domaine inchangés                  | `git diff --stat` : seul l'adaptateur et son test côté code |
| 8   | Docs : item TODO fait, item P4 Overpass/Nominatim ajouté, POLICIES (Observabilité), ARCHITECTURE, PROGRESS     | relecture du diff                                           |

---

## Socle systématique

- [x] `npm run check` vert.
- [x] Les trois états rendus (loading, error, empty) pour chaque écran touché : aucun écran touché.
- [x] Toute donnée externe validée par un schéma Zod : inchangé (`parseSession`).
- [x] Toute string affichée passe par `useTranslation()` : aucune string affichée ajoutée.
- [x] Docs de contexte mises à jour : `PROGRESS.md`, `TODO.md`, `ARCHITECTURE.md`.
- [x] ADR si décision d'architecture : pas d'ADR, règle d'observabilité ajoutée à `POLICIES.md`.
- [ ] Verdict `APPROVED` du subagent `reviewer`.

---

## Ce qui reste à Cédric

- [ ] Vérifier dans Sentry, après une fin de session hors ligne, qu'un breadcrumb remplace
      l'événement, et que le refus de rejoindre hors ligne arrive en `warning`.
