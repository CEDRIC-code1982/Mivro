# DONE-CONTRACT — condition de « terminé »

> Contrat de la tâche en cours. Une fois la tâche livrée, ce fichier est remis à son modèle vierge
> (le contrat rempli part dans le message de commit).

<!-- Modèle vierge : `docs/harness/DONE-CONTRACT.modele.md`. Remettre le contrat à zéro, c'est
     copier ce fichier sur `DONE-CONTRACT.md` ; le reviewer juge alors le commit sur le contrat
     de HEAD, et `scripts/check-contract.sh` le voit vierge (JOURNAL J-022). -->

---

## Tâche

**Titre** : Fin de session côté propriétaire : bouton « Terminer la session » et propriétaire qui ouvre son propre lien

**Demande d'origine** : items TODO « Bouton « Terminer la session » côté propriétaire (F5) » (P2) et
« Propriétaire qui ouvre son propre lien d'invitation (F5, RGPD) » (P2), puis « on suit tes recos »
de Cédric le 2026-11-26 : bouton sur `MapScreen` près de « Partager », visible pour le propriétaire
d'une session partagée seulement ; confirmation par alerte native (« Terminer » destructif,
« Annuler ») ; session locale du propriétaire effacée ; échec de la suppression distante → erreur
affichée, session locale gardée pour réessayer, via une nouvelle méthode `endSession` qui attend la
suppression (sans modifier `reset`) ; propriétaire qui ouvre son propre lien → ouverture de sa
session locale, sans rejoindre et sans message ; strings `share:end.*` en FR et EN.

**Branche** : `fix/fin-de-session-proprietaire`, issue de `fix/jonction-session-supprimee` (b41db4c).

**Hors périmètre explicite** :

- `useCreateSessionFlow.reset` reste inchangé (suppression distante best-effort).
- Brouillon vide recréé par l'onglet Création après l'effacement de la session (item TODO P3
  existant) : si `MapScreen` affiche « Calcul en attente » après « Terminer », c'est cet item.
- Item TODO « `expiresAt` sans purge automatique » : à cocher seulement quand Cédric confirme le
  déploiement de `purgeExpiredSessions`.
- Vérification sur appareil (cas T9 du plan temps réel) : Cédric.

---

## Conditions de fin

| #   | Condition                                                                                                                                                                                                                                                                                                                                                 | Comment on le vérifie                                                                                   |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| 1   | `MapScreen` affiche « Terminer la session » seulement pour le propriétaire d'une session partagée (`isShared && isOwner`) ; touch target ≥ 44pt, libellé et hint a11y traduits                                                                                                                                                                            | Tests de `MapScreen` (visible propriétaire, absent invité et session non partagée)                      |
| 2   | L'appui ouvre une alerte native de confirmation ; « Annuler » ne fait rien ; « Terminer » arrête d'abord le suivi temps réel du propriétaire, puis appelle `endSession`                                                                                                                                                                                   | Tests de `MapScreen` (spy sur `Alert.alert`, boutons de l'alerte invoqués)                              |
| 3   | `endSession` attend `deleteSharedSession` ; en cas de succès, `clearShared` puis `resetSession` ; en cas d'échec, la session locale et le store partagé restent intacts, l'erreur est exposée (état de chargement pendant l'appel) et `MapScreen` l'affiche, traduite                                                                                     | Tests du hook qui porte `endSession` et de `MapScreen` (succès, échec, en cours)                        |
| 4   | L'événement `null` de RTDB qui arrive pendant ou après `endSession` ne déclenche ni alerte « Session terminée » ni `resetSession` en double côté propriétaire (chemin propriétaire de `useSharedSessionSync`)                                                                                                                                             | Test d'intégration ou test du hook avec l'événement `null` simulé                                       |
| 5   | Le propriétaire qui ouvre son propre lien (`sessionId` du store partagé identique et `isOwner`) arrive sur sa session (onglet Carte) sans choix de point de départ ni appel à `joinSessionUseCase`, et `isOwner` reste `true` ; garde aussi dans `useSessionShare.join`                                                                                   | Tests de `JoinSessionScreen` et de `useSessionShare`                                                    |
| 6   | Strings `share:end.*` en FR et EN, aucune string en dur (y compris en prop)                                                                                                                                                                                                                                                                               | Capteurs i18n, relecture                                                                                |
| 7   | TODO (deux items cochés), PROGRESS, ARCHITECTURE à jour ; plan T9 : plus besoin de la console RTDB                                                                                                                                                                                                                                                        | Relecture, capteurs docrefs, docclaims, docfacts, docmetrics                                            |
| 8   | Revue du 2026-11-27, validée par Cédric : un drapeau `ending` du store partagé, posé avant la suppression, fait ignorer au chemin propriétaire de `useSharedSessionSync` l'événement `null` local de RTDB ; en cas d'échec, le drapeau est retiré, le store et l'abonnement sont intacts ; le bouton reste affiché tant que `canEndSession \|\| isEnding` | Tests du hook et de `MapScreen` où la suppression émet d'abord `null`, puis rejette ou reste en attente |
| 9   | Hors ligne, l'adapter échoue tout de suite en `network` (`.info/connected`) sans mettre de suppression en file ; un délai maximal (constante nommée, 15 s) traduit une suppression qui ne répond pas en `network` ; la fenêtre résiduelle (suppression appliquée à la reconnexion après un échec affiché) est documentée                                  | Tests de `FirebaseSessionShareService`, relecture d'ARCHITECTURE                                        |
| 10  | TODO : item P3 « faux `ISessionShareService` partagé qui reproduit l'ordre des événements RTDB », qui republie sous l'id de la session locale (revue 4) ; pas d'entrée JOURNAL-ECHECS (défauts attrapés par le reviewer)                                                                                                                                  | Relecture                                                                                               |
| 11  | Revues 2 à 4, validées par Cédric : l'erreur de fin de session vit dans le store partagé, effacée par `clearShared` et `setShared` ; elle ne réapparaît ni sur une session purgée puis repartagée sous le même id, ni sans bouton pour réessayer ; `endSession` sans rien de partagé ne lève pas d'erreur                                                 | Tests du store, du hook et de `MapScreen` (repartage par le vrai bouton « Partager », même id)          |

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

- [ ] Pousser la branche ; pas de PR tant que le verrou de facturation GitHub tient.
- [ ] Vérifier sur appareil : cas T9 du plan temps réel avec le bouton (plus de suppression dans la
      console RTDB), et propriétaire qui ouvre son propre lien.
- [ ] Dire si `purgeExpiredSessions` est déployée, pour cocher l'item « `expiresAt` sans purge
      automatique ».
