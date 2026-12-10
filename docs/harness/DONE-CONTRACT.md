# DONE-CONTRACT — condition de « terminé »

> Contrat de la tâche en cours. Une fois la tâche livrée, ce fichier est remis à son modèle vierge
> (le contrat rempli part dans le message de commit).

<!-- Modèle vierge : `docs/harness/DONE-CONTRACT.modele.md`. Remettre le contrat à zéro, c'est
     copier ce fichier sur `DONE-CONTRACT.md` ; le reviewer juge alors le commit sur le contrat
     de HEAD, et `scripts/check-contract.sh` le voit vierge (JOURNAL J-022). -->

---

## Tâche

**Titre** : bouton « Réessayer » sur l'erreur de recherche POI

**Demande d'origine** : « on suit tes recos » — les cinq recos du lot POI « Réessayer » (item
TODO : l'état d'erreur POI n'offre aucun moyen de relancer la recherche, il faut changer de filtre
ou quitter l'écran).

**Branche** : `fix/poi-reessayer`, issue de `develop` (4966c38).

**Hors périmètre explicite** :

- Atome `Button` partagé : pas créé ici, le bouton reste un `Pressable` aux tokens du thème comme
  les autres boutons d'action de l'app.
- Relance automatique au retour du réseau : déjà assurée par `refetchOnReconnect` du
  `queryClient`, inchangée.
- Retry policy de `usePOIQuery` : inchangée.
- Test sur appareil (VoiceOver, TalkBack, mode avion) : à Cédric.

---

## Conditions de fin

| #   | Condition                                                                                                                                                                                                               | Comment on le vérifie                                                                            |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| 1   | `EmptyState` accepte une prop facultative `action` (libellé, `onPress`, `accessibilityHint`, `isLoading`) : `Pressable` aux tokens, zone tactile ≥ 44 pt, `accessibilityRole="button"` ; sans `action`, rendu inchangé. | `EmptyState.test.tsx` : cas avec et sans action, appui, état chargement ; tests existants verts. |
| 2   | Avec un bouton, le bouton reste atteignable au lecteur d'écran (le conteneur ne regroupe pas tout en un seul élément accessible).                                                                                       | Test : le bouton est trouvé par rôle et libellé ; lecture du code.                               |
| 3   | `POIListView` affiche « Réessayer » dans l'état d'erreur et appelle `onRetry`.                                                                                                                                          | `POIListView.test.tsx`.                                                                          |
| 4   | `POIMapView` affiche « Réessayer » dans le bandeau d'erreur, avec le même `onRetry` ; la carte reste utilisable.                                                                                                        | `POIMapView.test.tsx`.                                                                           |
| 5   | Le bouton s'affiche pour `network`, `server_error`, `query_timeout`, `parse_error`, `rate_limited` et les erreurs inconnues, jamais pour `invalid_input`.                                                               | Tests des deux vues et de l'utilitaire sur chaque code.                                          |
| 6   | Pendant la relance (`isFetching`), le bouton est désactivé et montre un indicateur ; le message d'erreur reste affiché.                                                                                                 | Tests des deux vues ; test d'intégration `POIScreen`.                                            |
| 7   | `POIScreen` câble `refetch` et `isFetching` de `usePOIQuery` vers les deux vues ; ses commentaires sont en anglais.                                                                                                     | `POIScreen.integration.test.tsx` : erreur puis succès après appui sur « Réessayer ».             |
| 8   | Clés `poi:errors.retry` et `poi:errors.retryHint` en FR et en EN.                                                                                                                                                       | `npm run check` (i18n), lecture des fichiers.                                                    |

---

## Socle systématique

- [x] `npm run check` vert.
- [x] Les trois états rendus (loading, error, empty) pour chaque écran touché.
- [x] Toute donnée externe validée par un schéma Zod (aucune nouvelle donnée externe).
- [x] Toute string affichée passe par `useTranslation()`.
- [x] Docs de contexte mises à jour : `PROGRESS.md`, `TODO.md`, `ARCHITECTURE.md`.
- [x] ADR si décision d'architecture (aucune : prop facultative d'une molecule existante).
- [ ] Verdict `APPROVED` du subagent `reviewer`.

---

## Ce qui reste à Cédric

- [ ] Test sur appareil : mode avion sur l'écran POI → erreur « Pas de connexion » avec
      « Réessayer » ; réseau rétabli puis appui → lieux affichés ; même chose en vue carte ;
      VoiceOver atteint le bouton.
